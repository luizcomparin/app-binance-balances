// Campos de número das ordens em pt-BR ("1.663.398", "0,00000273"). A Binance usa ponto decimal e sem milhar: a conversão
// é de TEXTO para TEXTO (nunca passa por ponto flutuante, nada se perde) e nunca adivinha:
//   - no campo, ponto é SEMPRE separador de milhar e só o app o põe (reagrupa a cada tecla); vírgula é a decimal;
//   - a tecla "." digitada vira vírgula;
//   - texto colado que dá para ler de dois jeitos ("2.345": 2345 ou 2,345?) é recusado, sem mexer no campo;
//   - qualquer outra coisa no campo é inválida (null), nunca um valor aproximado.

const PLAIN = /^\d+(\.\d+)?$/;
const FIELD = /^(?:\d+|[1-9]\d{0,2}(?:\.\d{3})+)(?:,\d*)?$/;
const group = (digits) => digits.replace(/\B(?=(\d{3})+$)/g, ".");

/** "1663398.5" (formato da Binance) → "1.663.398,5". Fora do formato (ex.: "1e-7") = "" (campo vazio, nunca valor errado). */
export function formatDecimal(text) {
  if (!PLAIN.test(String(text))) return "";
  const [int, frac] = String(text).split(".");
  return group(int.replace(/^0+(?=\d)/, "")) + (frac === undefined ? "" : `,${frac}`);
}

/** Texto do campo → texto no formato da Binance ("1.663.398,5" → "1663398.5"). Vazio ou inválido = null. */
export function parseDecimal(value) {
  const v = String(value ?? "").trim();
  if (!FIELD.test(v)) return null;
  const [int, frac] = v.split(",");
  return int.replace(/\./g, "") + (frac ? `.${frac}` : "");
}

/** Tira zeros sobrando à direita da vírgula: "663398.00" → "663398". */
export const trimZeros = (text) => (String(text).includes(".") ? String(text).replace(/\.?0+$/, "") : String(text));

/** Texto colado, em pt-BR ou no formato do site da Binance → formato da Binance. Ambíguo ou inválido = null. */
export function pastedDecimal(text) {
  const v = String(text ?? "").replace(/\s/g, "");
  if (/^\d+$/.test(v)) return v;
  const seps = v.replace(/\d/g, "");
  if (!/^\d*(?:[.,]\d*)+$/.test(v)) return null;
  const decimal = seps.at(-1);
  if (seps.length === 1) {
    const [int, frac] = v.split(decimal);
    if (!frac || (/^[1-9]\d{0,2}$/.test(int) && frac.length === 3)) return null; // "2.345" / "2,345": dois jeitos de ler
    return `${int || "0"}.${frac}`;
  }
  // um tipo só de separador, repetido = milhares; os dois = o último é o decimal
  const other = decimal === "." ? "," : ".";
  const [int, frac] = seps.includes(other) ? [v.slice(0, v.lastIndexOf(decimal)), v.slice(v.lastIndexOf(decimal) + 1)] : [v, null];
  const thousand = frac === null ? decimal : other;
  const groups = int.split(thousand);
  if (frac === "" || !/^[1-9]\d{0,2}$/.test(groups[0]) || !groups.slice(1).every((g) => /^\d{3}$/.test(g))) return null;
  return groups.join("") + (frac === null ? "" : `.${frac}`);
}

/**
 * Depois de digitar ou apagar: refaz os pontos de milhar mantendo o cursor. Os pontos que sobraram são todos do app.
 * Devolve { value, caret }, ou null se há algo além de dígitos e uma vírgula.
 */
export function regroup(value, caret) {
  const clean = value.replace(/\./g, "");
  if (!/^\d*(,\d*)?$/.test(clean)) return null;
  let before = value.slice(0, caret).replace(/\./g, "").length; // caracteres antes do cursor, sem contar os pontos
  let [int, frac] = clean.split(",");
  const zeros = /^0+(?=\d)/.exec(int)?.[0].length ?? 0;
  int = int.slice(zeros);
  before = Math.max(0, before - zeros);
  if (!int && frac !== undefined) {
    int = "0";
    before++;
  }
  const out = group(int) + (frac === undefined ? "" : `,${frac}`);
  let pos = 0;
  while (before > 0) if (out[pos++] !== ".") before--;
  return { value: out, caret: pos };
}

/**
 * Liga o comportamento a um <input type="text">. onReject(texto): colagem recusada (o campo não muda) ou
 * inserção que o app não controla (o campo fica vazio).
 * Ligar ANTES dos outros listeners de "input" do campo: eles já leem o valor reagrupado.
 */
export function attachDecimalField(input, onReject = () => {}) {
  let edited = false; // falta o "change": o navegador não o dispara quando o valor foi reescrito pelo app
  const change = () => {
    if (!edited) return;
    edited = false;
    input.dispatchEvent(new Event("change"));
  };
  const apply = (value, caret) => {
    input.value = value;
    input.setSelectionRange(caret, caret);
  };
  const replaceAll = (text) => {
    const value = pastedDecimal(text);
    if (value === null) return onReject(text);
    const shown = formatDecimal(value);
    apply(shown, shown.length);
    edited = true;
    input.dispatchEvent(new Event("input"));
  };
  // edição feita aqui, no lugar do navegador
  const splice = (start, end, text) => {
    const r = regroup(input.value.slice(0, start) + text + input.value.slice(end), start + text.length);
    if (!r) return;
    apply(r.value, r.caret);
    edited = true;
    input.dispatchEvent(new Event("input"));
  };

  input.addEventListener("beforeinput", (e) => {
    const { selectionStart: start, selectionEnd: end } = input;
    if (e.inputType === "insertFromPaste" || e.inputType === "insertFromDrop") {
      e.preventDefault();
      replaceAll(e.data ?? e.dataTransfer?.getData("text/plain") ?? ""); // o colado substitui o campo inteiro
    } else if (e.inputType === "insertText") {
      e.preventDefault();
      if (/^\d+$/.test(e.data ?? "")) splice(start, end, e.data);
      else if (e.data === "," || e.data === ".") splice(start, end, ","); // segunda vírgula: regroup recusa
      else if (e.data?.length > 1) replaceAll(e.data); // de uma vez só (ditado, emoji): como colar
    } else if (start === end && e.inputType === "deleteContentBackward" && input.value[start - 1] === ".") {
      e.preventDefault(); // apagar "por cima" do ponto apaga o dígito vizinho
      splice(start - 2, start, "");
    } else if (start === end && e.inputType === "deleteContentForward" && input.value[start] === ".") {
      e.preventDefault();
      splice(start, start + 2, "");
    }
  });
  input.addEventListener("input", (e) => {
    if (!e.inputType) return; // valor posto pelo app (setas, mira, livro, splice): já no formato
    edited = true;
    // só apagar chega aqui. Inserção por outro caminho (IME, preenchimento automático, extensão) não dá para interpretar com
    // certeza: o campo fica VAZIO, que nunca vira ordem (restaurar um valor anterior poderia passar despercebido)
    const r = e.inputType.startsWith("delete") ? regroup(input.value, input.selectionStart) : null;
    if (r) return apply(r.value, r.caret);
    const text = input.value;
    input.value = "";
    queueMicrotask(() => onReject(text)); // depois da validação dos outros listeners, que limparia o aviso
  });
  input.addEventListener("change", () => (edited = false));
  input.addEventListener("blur", change);
  input.addEventListener("keydown", (e) => e.key === "Enter" && change());
}
