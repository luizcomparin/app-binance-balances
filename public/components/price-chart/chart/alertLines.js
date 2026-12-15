// Linhas dos alertas de preço no gráfico: uma linha de preço nativa por alerta ativo da moeda (etiqueta no eixo).
// Arrastar a linha muda o preço do alerta; clicar nela sem arrastar abre a edição. Quem grava é o menu dos alertas
// (onMove/onOpen); se a gravação falhar, a lista que volta do server põe a linha onde estava.

const HIT_PX = 5; // distância da linha, em px, que ainda pega (mais a metade da espessura)
const MOVE_PX = 3; // menos que isso é clique, não arraste
export const ALERT_COLOR = "#f0b90b";

// Estilo das linhas (janela Alertas; vale para todas): espessura em px e tipo do traço
export const ALERT_LINE_WIDTHS = [1, 2, 3, 4];
export const ALERT_LINE_STYLES = { solid: "Contínua", dashed: "Tracejada", largeDashed: "Tracejada longa", dotted: "Pontilhada" };
export const ALERT_LINE_DEFAULT = { width: 1, style: "dashed" };
const LWC_STYLE = { solid: "Solid", dashed: "Dashed", largeDashed: "LargeDashed", dotted: "Dotted" };

/** Estilo salvo (ou qualquer coisa) → estilo válido; o que faltar ou for inválido vem do padrão */
export function normalizeAlertLineStyle(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  return {
    width: ALERT_LINE_WIDTHS.includes(s.width) ? s.width : ALERT_LINE_DEFAULT.width,
    style: Object.hasOwn(ALERT_LINE_STYLES, s.style) ? s.style : ALERT_LINE_DEFAULT.style,
  };
}

/**
 * Qual linha está sob o y do mouse: a mais próxima até HIT_PX, ou null. lines: [{ id, y }] (y null = fora da tela)
 */
export function lineAt(lines, y, hit = HIT_PX) {
  let best = null;
  for (const l of lines) {
    if (l.y === null) continue;
    const d = Math.abs(l.y - y);
    if (d <= hit && (!best || d < best.d)) best = { id: l.id, d };
  }
  return best?.id ?? null;
}

/**
 * container: elemento do gráfico; getSeries(): série principal; inPane(pt): ponto no painel de preço;
 * isBusy(): ferramenta, régua ou escolha de preço em andamento (o clique é delas); round(price): preço no passo do eixo;
 * onMove(id, price): soltou a linha em outro preço; onOpen(id): clique na linha.
 * Devolve { set(lines), setStyle(estilo), reattach(), isDragging() }; lines: [{ id, price, title }]
 */
export function createAlertLines({ container, getSeries, inPane, isBusy, round, onMove, onOpen }) {
  let wanted = [];
  let drawn = new Map(); // id -> { line, series }
  let drag = null; // { id, startY, price, moved }
  let look = ALERT_LINE_DEFAULT;

  const local = (e) => {
    const r = container.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const positions = () => {
    const series = getSeries();
    return wanted.map((l) => ({ id: l.id, y: series?.priceToCoordinate(l.price) ?? null }));
  };
  const hitAt = (y) => lineAt(positions(), y, HIT_PX + look.width / 2);

  function render() {
    const series = getSeries();
    for (const [id, d] of drawn) {
      if (d.series === series && wanted.some((l) => l.id === id)) continue;
      if (d.series === series) series.removePriceLine(d.line); // linha da série antiga foi embora com ela
      drawn.delete(id);
    }
    if (!series) return;
    for (const l of wanted) {
      const price = drag?.id === l.id ? drag.price : l.price;
      const lineStyle = window.LightweightCharts.LineStyle[LWC_STYLE[look.style]];
      const options = { price, title: l.title, color: ALERT_COLOR, lineWidth: look.width, lineStyle, axisLabelVisible: true, axisLabelTextColor: "#0b1024" };
      const d = drawn.get(l.id);
      if (d) d.line.applyOptions(options);
      else drawn.set(l.id, { line: series.createPriceLine(options), series });
    }
  }

  // Captura, antes dos desenhos e do próprio gráfico: em cima de uma linha de alerta, o arraste é dela
  container.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0 || e.shiftKey || isBusy()) return;
      const pt = local(e);
      if (!inPane(pt)) return;
      const id = hitAt(pt.y);
      if (!id) return;
      e.stopImmediatePropagation();
      drag = { id, startY: pt.y, price: wanted.find((l) => l.id === id).price, moved: false };
    },
    { capture: true }
  );
  container.addEventListener(
    "mousedown",
    (e) => {
      if (!drag) return;
      e.preventDefault(); // o gráfico não arrasta junto
      e.stopImmediatePropagation();
    },
    { capture: true }
  );
  window.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const pt = local(e);
    if (!drag.moved && Math.abs(pt.y - drag.startY) < MOVE_PX) return;
    const price = getSeries()?.coordinateToPrice(pt.y);
    if (!(price > 0)) return;
    drag.moved = true;
    drag.price = round(price);
    render();
  });
  window.addEventListener("pointerup", () => {
    if (!drag) return;
    const { id, moved, price } = drag;
    drag = null;
    const line = wanted.find((l) => l.id === id);
    if (!line) return render();
    if (!moved) return onOpen(id);
    if (price === line.price) return render();
    line.price = price; // fica onde foi solta enquanto o server confirma
    render();
    onMove(id, price);
  });
  // cursor de arrastar em cima da linha
  container.addEventListener("pointermove", (e) => {
    const pt = local(e);
    const over = !!drag || (!isBusy() && inPane(pt) && hitAt(pt.y) !== null);
    container.classList.toggle("is-alert-hover", over);
  });
  container.addEventListener("pointerleave", () => !drag && container.classList.remove("is-alert-hover"));

  return {
    set(lines) {
      wanted = lines.map((l) => ({ ...l }));
      render();
    },
    setStyle(style) {
      look = normalizeAlertLineStyle(style);
      render();
    },
    /** a série principal foi trocada (linha ↔ velas): as linhas vão para a nova */
    reattach: render,
    isDragging: () => !!drag,
  };
}
