// Textos e contas do livro de ordens da boleta (módulo puro: sem DOM e sem rede). Ver docs/funcionalidades/livro-de-ordens.md.
import { decimalsOf } from "./orderFilters.js";

const MAX_STEPS = 6;
export const BOOK_MODES = ["both", "bids", "asks"];

/** Configuração guardada no navegador (texto JSON) → { open, mode, steps: { PAR: passo } }; ilegível = padrão. */
export function parseBookPrefs(text) {
  let saved = null;
  try {
    saved = JSON.parse(text);
  } catch {
    // ilegível: fica o padrão
  }
  const steps = saved?.steps && typeof saved.steps === "object" && !Array.isArray(saved.steps) ? saved.steps : {};
  return { open: saved?.open === true, mode: BOOK_MODES.includes(saved?.mode) ? saved.mode : "both", steps: { ...steps } };
}

/** Agrupamentos oferecidos: o passo do par e ×10, ×100... até 1% do preço ("0.01", "0.1", "1"...). */
export function bookSteps(tickSize, price) {
  const tick = Number(tickSize);
  if (!(tick > 0)) return [];
  const decimals = decimalsOf(tickSize);
  const steps = [];
  for (let i = 0; i < MAX_STEPS; i++) {
    const step = tick * 10 ** i;
    if (i > 0 && !(step <= price / 100)) break;
    steps.push(step.toFixed(Math.max(0, decimals - i)));
  }
  return steps;
}

const fixed = (value, decimals) =>
  Number(value).toLocaleString("pt-BR", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

export const formatBookPrice = (price, step) => fixed(price, decimalsOf(step));
export const formatBookQty = (qty, stepSize) => fixed(qty, decimalsOf(stepSize));

/** Total da linha em USDT: "5,27", "304,95", "120,57K", "1,41M". */
export function formatBookTotal(total) {
  if (total >= 999_995) return `${fixed(total / 1e6, 2)}M`;
  if (total >= 999.995) return `${fixed(total / 1e3, 2)}K`;
  return fixed(total, 2);
}

/** Largura (%) da barra de fundo de cada linha, pela maior das linhas mostradas. */
export function depthWidths(rows) {
  const max = Math.max(0, ...rows.map((r) => r[2]));
  return rows.map((r) => (max > 0 ? (r[2] / max) * 100 : 0));
}
