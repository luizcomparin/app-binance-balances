// Gráficos de resultado na aba "Gráficos de Distribuição" (dados de /positions, os mesmos de Saldos):
//   - P&L por moeda: barras para a direita (lucro, verde) e para a esquerda (prejuízo, vermelho);
//   - Custo vs. valor atual: quanto cada moeda custou e quanto vale hoje, lado a lado.
// Só entram moedas com preço médio conhecido (sem o USDT).
import { state } from "../../core/state.js";
import { on, POSITIONS_UPDATED } from "../../core/events.js";
import { AXIS_TICKS, brlOf, createTopToggle, drawSignedLabel, fitBarHeight, fmt2, GRID, LABEL_TICKS, openOnClick, pct1, TOOLTIP_STYLE } from "./chartUtils.js";

const TOP = 15;
const GAIN = "rgba(82, 255, 168, 0.75)";
const LOSS = "rgba(255, 114, 114, 0.75)";
const COST = "rgba(155, 176, 214, 0.45)";
export const PCT_TICKS = { ...AXIS_TICKS, callback: (v) => `${v}%` };

let pnlChart = null;
let costChart = null;
let pnlTop = null;
let costTop = null;

let pnlSort = null;
let costSort = null;

// ordem dos gráficos: "usdt" (valor em USDT), "pctDesc" ou "pctAsc" (% de valorização)
const SORT_OPTIONS = ["usdt", "pctDesc", "pctAsc"];

export function initPnlCharts() {
  pnlTop = createTopToggle("pnlChartToggle", TOP, renderPnlChart);
  costTop = createTopToggle("costChartToggle", TOP, renderCostChart);
  pnlSort = createSortButtons("pnlChartSort", whenLoaded(renderPnlChart));
  costSort = createSortButtons("costChartSort", whenLoaded(renderCostChart));
  on(POSITIONS_UPDATED, () => {
    renderStatus();
    if (state.positionsLoading || state.positionsError) return;
    renderPnlChart();
    renderCostChart();
  });
}

// os dois gráficos de P&L, se as posições estão carregadas (redesenho do tempo real)
export function renderPnlCharts() {
  if (state.positionsLoading || state.positionsError) return;
  renderPnlChart();
  renderCostChart();
}

// só redesenha com as posições carregadas (antes disso, quem desenha é o POSITIONS_UPDATED)
const whenLoaded = (render) => () => {
  if (!state.positionsLoading && !state.positionsError) render();
};

/**
 * Botões "Ordenar por: Valor (USDT) | % ↓ | % ↑" de um gráfico. O id do grupo é também a chave de localStorage.
 * Devolve { value } — a ordem escolhida.
 */
export function createSortButtons(id, onChange) {
  const sort = { value: "usdt" };
  try {
    const saved = localStorage.getItem(id);
    if (SORT_OPTIONS.includes(saved)) sort.value = saved;
  } catch {}
  const seg = document.getElementById(id);
  const paint = () => seg?.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset.sort === sort.value));
  paint();
  seg?.addEventListener("click", (e) => {
    const value = e.target.closest("button")?.dataset.sort;
    if (!SORT_OPTIONS.includes(value) || value === sort.value) return;
    sort.value = value;
    try {
      localStorage.setItem(id, value);
    } catch {}
    paint();
    onChange();
  });
  return sort;
}

// moedas por % de valorização ("pctAsc" = da menor para a maior)
export function positionsByPct(sort) {
  const dir = sort === "pctAsc" ? 1 : -1;
  return positionsWithCost().sort((a, b) => dir * ((a.unrealizedPnlPct ?? 0) - (b.unrealizedPnlPct ?? 0)));
}

// moedas com custo conhecido e valor de mercado (o P&L delas é calculável)
function positionsWithCost() {
  return Object.values(state.positions || {}).filter(
    (p) => p.asset !== "USDT" && p.costBasisUSDT && p.marketValueUSDT !== null && p.unrealizedPnlUSDT !== null
  );
}

// "Calculando P&L..." / erro, no lugar dos gráficos (ids dos avisos)
export function renderStatus(ids = ["pnlChartStatus", "costChartStatus"]) {
  const msg = state.positionsLoading
    ? "Calculando P&L... (busca o histórico de trades)"
    : state.positionsError
      ? `Não foi possível calcular o P&L: ${state.positionsError}`
      : "";
  for (const id of ids) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.textContent = msg;
    el.hidden = !msg;
    el.classList.toggle("error", !!state.positionsError && !state.positionsLoading);
  }
}

// escreve o valor no fim de cada barra
const pnlLabels = {
  id: "pnlLabels",
  afterDatasetsDraw(chart, _args, opts) {
    const { ctx } = chart;
    ctx.save();
    ctx.font = "600 12px Manrope, sans-serif";
    ctx.textBaseline = "middle";
    chart.getDatasetMeta(0).data.forEach((bar, i) => {
      const p = opts.items[i];
      if (!p) return;
      const text = `${p.unrealizedPnlUSDT >= 0 ? "+" : ""}${fmt2(p.unrealizedPnlUSDT)} (${pct1(p.unrealizedPnlPct ?? 0)})`;
      drawSignedLabel(chart, text, chart.data.datasets[0].data[i], bar.y); // ponta da barra: USDT ou %
    });
    ctx.restore();
  },
};

function renderPnlChart() {
  const canvas = document.getElementById("pnlChart");
  if (!canvas || !pnlTop) return;
  let items;
  if (pnlSort.value === "usdt") {
    // maiores resultados (em módulo) primeiro no corte; exibidos do maior lucro ao maior prejuízo
    const byImpact = positionsWithCost().sort((a, b) => Math.abs(b.unrealizedPnlUSDT) - Math.abs(a.unrealizedPnlUSDT));
    items = pnlTop.slice(byImpact).sort((a, b) => b.unrealizedPnlUSDT - a.unrealizedPnlUSDT);
  } else {
    // por % de valorização: o corte segue a própria ordem (as 15 que mais subiram ou as 15 que mais caíram)
    items = pnlTop.slice(positionsByPct(pnlSort.value));
  }
  fitBarHeight("pnlChartWrap", items.length);
  // tamanho da barra: P&L em USDT ou % de valorização, conforme a ordem escolhida
  const byPct = pnlSort.value !== "usdt";
  const valueOf = (p) => (byPct ? (p.unrealizedPnlPct ?? 0) : p.unrealizedPnlUSDT);
  const oneSided = items.every((p) => valueOf(p) >= 0) || items.every((p) => valueOf(p) <= 0);

  pnlChart?.destroy();
  pnlChart = new Chart(canvas, {
    type: "bar",
    data: {
      labels: items.map((p) => p.asset),
      datasets: [
        {
          data: items.map(valueOf),
          backgroundColor: items.map((p) => (p.unrealizedPnlUSDT >= 0 ? GAIN : LOSS)),
          borderRadius: 5,
          borderSkipped: false,
        },
      ],
    },
    plugins: [pnlLabels],
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false, axis: "y" }, // clique/dica em qualquer ponto da linha
      ...openOnClick((i) => items[i]?.asset),
      plugins: {
        legend: { display: false },
        pnlLabels: { items },
        tooltip: {
          ...TOOLTIP_STYLE,
          displayColors: false,
          callbacks: {
            label: (context) => {
              const p = items[context.dataIndex];
              return [
                ` P&L: ${p.unrealizedPnlUSDT >= 0 ? "+" : ""}${fmt2(p.unrealizedPnlUSDT)} USDT (${pct1(p.unrealizedPnlPct ?? 0)})`,
                ` Custo: ${fmt2(p.costBasisUSDT)} USDT`,
                ` Valor hoje: ${fmt2(p.marketValueUSDT)} USDT`,
                ` BRL: ${brlOf(p.unrealizedPnlUSDT)}`,
              ];
            },
          },
        },
      },
      scales: {
        x: {
          grace: oneSided ? "45%" : "30%", // espaço para o valor escrito nas pontas (maior se todas vão para o mesmo lado)
          grid: { ...GRID, color: (c) => (c.tick.value === 0 ? "rgba(255, 255, 255, 0.25)" : GRID.color) },
          ticks: byPct ? PCT_TICKS : AXIS_TICKS,
        },
        y: { grid: { display: false }, ticks: LABEL_TICKS },
      },
    },
  });
}

function renderCostChart() {
  const canvas = document.getElementById("costChart");
  if (!canvas || !costTop) return;
  // por USDT: do maior custo ao menor; por %: custo = 100% e valor hoje em % do custo (o corte segue a ordem)
  const byPct = costSort.value !== "usdt";
  const items = costTop.slice(
    byPct ? positionsByPct(costSort.value) : positionsWithCost().sort((a, b) => b.costBasisUSDT - a.costBasisUSDT)
  );
  fitBarHeight("costChartWrap", items.length, 40);

  costChart?.destroy();
  costChart = new Chart(canvas, {
    type: "bar",
    data: {
      labels: items.map((p) => p.asset),
      datasets: [
        { label: "Custo", data: items.map((p) => (byPct ? 100 : p.costBasisUSDT)), backgroundColor: COST, borderRadius: 4, borderSkipped: false },
        {
          label: "Valor hoje",
          data: items.map((p) => (byPct ? 100 + (p.unrealizedPnlPct ?? 0) : p.marketValueUSDT)),
          backgroundColor: items.map((p) => (p.marketValueUSDT >= p.costBasisUSDT ? GAIN : LOSS)),
          borderRadius: 4,
          borderSkipped: false,
        },
      ],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false, axis: "y" },
      ...openOnClick((i) => items[i]?.asset),
      plugins: {
        legend: { display: false }, // legenda própria acima do gráfico
        tooltip: {
          ...TOOLTIP_STYLE,
          displayColors: false,
          filter: (item) => item.datasetIndex === 0, // um bloco só por moeda
          callbacks: {
            label: (context) => {
              const p = items[context.dataIndex];
              return [
                ` Custo: ${fmt2(p.costBasisUSDT)} USDT`,
                ` Valor hoje: ${fmt2(p.marketValueUSDT)} USDT`,
                ` P&L: ${p.unrealizedPnlUSDT >= 0 ? "+" : ""}${fmt2(p.unrealizedPnlUSDT)} USDT (${pct1(p.unrealizedPnlPct ?? 0)})`,
              ];
            },
          },
        },
      },
      scales: {
        x: { grid: GRID, ticks: byPct ? PCT_TICKS : AXIS_TICKS },
        y: { grid: { display: false }, ticks: LABEL_TICKS },
      },
    },
  });
}
