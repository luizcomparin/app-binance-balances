// Utilitários dos gráficos da aba "Gráficos de Distribuição" (Chart.js)

export const fmt2 = (v) => v.toFixed(2).formatCurrency();
export { formatBrl as brlOf } from "../../core/wallet.js";
// Desenha sem a animação de entrada do Chart.js (redesenho do tempo real: sem as barras "crescendo" de novo).
// Os gráficos são recriados a cada render e leem o padrão ao serem criados.
export function withoutAnimation(render) {
  const previous = Chart.defaults.animation;
  Chart.defaults.animation = false;
  try {
    render();
  } finally {
    Chart.defaults.animation = previous;
  }
}

export const pct1 = (v) => `${v >= 0 ? "+" : ""}${v.toFixed(1).replace(".", ",")}%`;

// balão das dicas (mesmo visual em todos os gráficos)
export const TOOLTIP_STYLE = {
  backgroundColor: "#11172e",
  titleColor: "#4dd4ff",
  bodyColor: "#e5ecff",
  borderColor: "rgba(255, 255, 255, 0.08)",
  borderWidth: 1,
  padding: 12,
};

export const AXIS_TICKS = { color: "#9bb0d6", font: { size: 11, family: "Manrope" } };
export const LABEL_TICKS = { color: "#e5ecff", font: { size: 12, family: "Manrope", weight: "600" } };
export const GRID = { color: "rgba(255, 255, 255, 0.05)" };

/**
 * Escreve o texto depois da ponta de uma barra que sai do zero (lucro à direita, verde; prejuízo à esquerda,
 * vermelho). Se não couber ali, vai para o outro lado do zero, vazio naquela linha (se couber lá).
 */
export function drawSignedLabel(chart, text, value, y) {
  const { ctx, scales, chartArea } = chart;
  const up = value >= 0;
  const end = scales.x.getPixelForValue(value);
  const zero = scales.x.getPixelForValue(0);
  const need = ctx.measureText(text).width + 8;
  const room = up ? chartArea.right - end : end - chartArea.left;
  const otherSide = up ? zero - chartArea.left : chartArea.right - zero;
  const fits = room >= need || otherSide < need;
  const toRight = up === fits;
  ctx.fillStyle = up ? "#52ffa8" : "#ff7272";
  ctx.textAlign = toRight ? "left" : "right";
  ctx.fillText(text, (fits ? end : zero) + (toRight ? 8 : -8), y);
}

// altura do gráfico de barras horizontais conforme a quantidade de barras (~28px cada)
export function fitBarHeight(wrapId, count, perBar = 28) {
  const wrap = document.getElementById(wrapId);
  if (wrap) wrap.style.height = `${Math.max(200, count * perBar + 40)}px`;
}

/**
 * Botão "Mostrar todas (N) / Mostrar só as N maiores" de um gráfico.
 * Devolve { slice(list) } — a lista cortada conforme o botão.
 */
export function createTopToggle(buttonId, limit, onChange) {
  let showAll = false;
  const btn = document.getElementById(buttonId);
  btn?.addEventListener("click", () => {
    showAll = !showAll;
    onChange();
  });
  return {
    slice(list) {
      if (btn) {
        btn.hidden = list.length <= limit;
        btn.textContent = showAll ? `Mostrar só as ${limit} maiores` : `Mostrar todas (${list.length})`;
      }
      return showAll ? list : list.slice(0, limit);
    },
  };
}

// moeda que abre no gráfico de preço (o próprio USDT e "Outros" não têm gráfico)
const chartable = (asset) => !!asset && asset !== "USDT" && asset !== "Outros";

/**
 * Opções de clique de um gráfico: clicar na fatia/barra abre a moeda no gráfico de preço
 * (cursor de mão em cima das que abrem). assetAt(i) = moeda do item i.
 */
export function openOnClick(assetAt) {
  const assetOf = (elements) => (elements.length ? assetAt(elements[0].index) : null);
  return {
    onClick: (_event, elements) => {
      const asset = assetOf(elements);
      if (chartable(asset)) window.openPriceChart?.(asset);
    },
    onHover: (event, elements) => {
      const target = event.native?.target;
      if (target) target.style.cursor = chartable(assetOf(elements)) ? "pointer" : "default";
    },
  };
}
