// Sinais de compra e venda no cabeçalho do gráfico de preço: campo resumido (tendência D/S e região)
// que abre uma janelinha flutuante com os detalhes. A conta fica em signals.js (pura); aqui ficam a
// carga das velas diárias e semanais (sempre essas, qualquer que seja a vela na tela), a do Fear & Greed
// Index, a das fontes opcionais dos futuros (funding e liquidações reais), o histórico de cada sinal
// ("o que aconteceu depois", em signalHistory.js) e o desenho.
// Documentação: docs/sinais/.

import { fetchFuturesData, fetchLiquidations } from "../../../api/binance.js";
import { loadFearGreed } from "../fearGreedData.js";
import { createClientCache } from "../../../core/clientCache.js";
import { escapeHtml } from "../../../core/dom.js";
import { COINALYZE_KEY_CHANGED, on } from "../../../core/events.js";
import { getKlines, KLINES_PAGE } from "../chartData.js";
import { isLiveEnabled } from "../../../core/live.js";
import { nextDailyCloseAt } from "../liveCandle.js";
import { pairLabel } from "../chartQuote.js";
import { isYahooAsset } from "../yahooAsset.js";
import { analyzeSignals, SIGNAL_FAMILIES } from "./signals.js";
import { baseText, daysUntil, inputAsOf, outcomeStats, outcomeText, REGION_KEY, signalHistory, STRONG_KEY } from "./signalHistory.js";

// velas diárias: até 3 páginas (cerca de 8 anos), para o percentil da esticagem ter histórico
const DAILY_PAGES = 3;

// asset: moeda mostrada; result: resposta de analyzeSignals; error: motivo da falha; loading: carga em andamento;
// history: estatística do passado dos sinais ({ stats } pronta, { loading: true } calculando, null sem ela)
const view = { asset: null, requestId: 0, result: null, error: null, loading: false, history: null };

// Replay do gráfico: o mesmo formato, mais `input` (tudo o que foi carregado), `days` (signalHistory; null = calculando) e
// `cutoff` (fim da última vela visível). `shown` é o que está na tela: view ou past
const emptyPast = () => ({ asset: null, requestId: 0, result: null, error: null, loading: false, history: null, input: null, days: null, cutoff: 0 });
let past = emptyPast();
let shown = view;

const el = (id) => document.getElementById(id);

async function loadDaily(asset, pages = DAILY_PAGES) {
  let points = [];
  let before = null;
  for (let page = 0; page < pages; page++) {
    const data = await getKlines(asset, "1d", before);
    const got = data.points || [];
    points = got.concat(points);
    if (got.length < KLINES_PAGE) break; // página incompleta: chegou ao início do histórico
    before = got[0].time;
  }
  return points;
}

// Fear & Greed Index: o mesmo cache do painel do gráfico (fearGreedData.js). Fonte fora do ar não derruba os
// outros sinais: sem dados, devolve null e o sinal fica "indisponível"; com dados antigos, o sinal confere se
// estão velhos.
async function loadFearGreedRows({ fresh = false } = {}) {
  const data = await loadFearGreed({ fresh });
  return data?.available ? data.rows || [] : null;
}

// Fontes opcionais, por moeda: funding (Binance Futures) e liquidações reais (Coinalyze), sempre em dias.
// Devolvem { rows } ou { reason } e nunca derrubam os outros sinais. Os dados são diários e mudam devagar,
// então o cache do cliente é longo: trocar de moeda várias vezes não gasta o limite da Coinalyze (cada
// moeda custa uma chamada por corretora). Só ficam em cache as respostas com dados e os "não existe"
// (sem contrato); sem chave ou com erro, tenta de novo na próxima vez.
const OPTIONAL_CACHE_MS = { funding: 10 * 60 * 1000, liquidations: 30 * 60 * 1000 };
const KEEP_REASONS = ["no-perpetual", "no-market"];
const optionalCache = createClientCache((key) => OPTIONAL_CACHE_MS[key.split("|")[0]]); // "tipo|MOEDA" -> data

function loadOptional(kind, asset, fetcher, pick, fresh) {
  const fetchOne = async () => {
    try {
      const res = await fetcher();
      return res?.available ? { rows: pick(res) || [] } : { reason: res?.reason || "error", message: res?.message };
    } catch (err) {
      return { reason: "error", message: err?.message };
    }
  };
  return optionalCache.load(`${kind}|${asset}`, fetchOne, { fresh, keep: (data) => !!data.rows || KEEP_REASONS.includes(data.reason) });
}

// Ativo do Yahoo (ações, índices...): sem futuros, liquidações nem o Fear & Greed (cripto). Nenhum pedido sai; os três
// sinais ficam "só para moedas da Binance" e os outros (tendência, RSI, MACD, divergência, esticagem) usam as velas
// diárias e semanais dele, de pregão
const BINANCE_ONLY_SOURCE = Object.freeze({ reason: "binance-only" });

const loadFunding = (asset, fresh) =>
  isYahooAsset(asset) ? BINANCE_ONLY_SOURCE : loadOptional("funding", asset, () => fetchFuturesData(asset, "1d"), (res) => res.funding, fresh);
const loadLiquidations = (asset, fresh) =>
  isYahooAsset(asset) ? BINANCE_ONLY_SOURCE : loadOptional("liquidations", asset, () => fetchLiquidations(asset, "1d"), (res) => res.rows, fresh);
const loadMarketSentiment = (asset, fresh) => (isYahooAsset(asset) ? BINANCE_ONLY_SOURCE : loadFearGreedRows({ fresh }));

// Histórico dos sinais ("o que aconteceu depois"): a conta percorre anos de velas e leva alguns segundos,
// então roda em fatias, depois que os sinais já estão na tela. O passado muda pouco: fica 6 h em cache por
// moeda, e o Atualizar do topo não o refaz.
const HISTORY_CACHE_MS = 6 * 60 * 60 * 1000;
const historyCache = createClientCache(HISTORY_CACHE_MS); // asset -> stats

async function loadHistory(asset, input, requestId) {
  const hit = historyCache.get(asset);
  if (hit) {
    view.history = { stats: hit };
    return render();
  }
  // numa recarga da mesma moeda, a estatística que já está na tela continua até a nova chegar
  if (!view.history?.stats) view.history = { loading: true };
  render();
  let stats = null;
  try {
    const days = await signalHistory(input, { now: Date.now(), shouldStop: () => requestId !== view.requestId });
    if (!days) return; // trocou de moeda no meio
    stats = outcomeStats(days);
    historyCache.set(asset, stats);
  } catch {}
  if (requestId !== view.requestId) return;
  view.history = stats ? { stats } : null;
  render();
}

/**
 * Carrega as velas D e S da moeda, o Fear & Greed, o funding e as liquidações e calcula os sinais. Chamada
 * na troca de moeda e no Atualizar do topo (fresh: busca tudo de novo, sem usar os caches deste módulo).
 */
export async function loadSignals(asset, { fresh = false } = {}) {
  const requestId = ++view.requestId;
  // na troca de moeda some o resultado anterior; no Atualizar ele continua na tela até o novo chegar
  if (view.asset !== asset) {
    view.result = null;
    view.history = null;
  }
  view.asset = asset;
  view.error = null;
  view.loading = true;
  render();
  try {
    const [daily, weekly, fearGreed, funding, liquidations] = await Promise.all([
      loadDaily(asset),
      getKlines(asset, "1w").then((d) => d.points || []),
      loadMarketSentiment(asset, fresh),
      loadFunding(asset, fresh),
      loadLiquidations(asset, fresh),
    ]);
    if (requestId !== view.requestId) return;
    view.result = analyzeSignals({ asset, daily, weekly, fearGreed, funding, liquidations, now: Date.now() });
    view.loading = false;
    render();
    loadHistory(asset, { daily, weekly, fearGreed, funding, liquidations }, requestId);
  } catch (err) {
    if (requestId !== view.requestId) return;
    view.result = null;
    view.error = err?.message || "erro desconhecido";
    view.loading = false;
    render();
  }
}

// ---------------------------------------------------------------------------
// replay do gráfico: os sinais como estavam na data
// ---------------------------------------------------------------------------

/** Mostra os sinais de `asset` no fim do último dia fechado até `cutoff` (ms), só com o que existia até lá. */
export function showSignalsAt(asset, cutoff) {
  if (past.asset !== asset) {
    past = { ...emptyPast(), asset, requestId: past.requestId };
    loadPast();
  }
  past.cutoff = cutoff;
  shown = past;
  updatePast();
}

/** Fim do replay: volta aos sinais de agora */
export function endSignalsReplay() {
  past = { ...emptyPast(), requestId: past.requestId + 1 };
  shown = view;
  render();
}

// A moeda inteira de uma vez (todas as páginas diárias: o replay pode estar antes das que os sinais de agora usam);
// cada data só recorta
async function loadPast() {
  const p = past;
  const requestId = ++p.requestId;
  const stale = () => past !== p || requestId !== p.requestId;
  p.loading = true;
  p.error = null;
  try {
    const [daily, weekly, fearGreed, funding, liquidations] = await Promise.all([
      loadDaily(p.asset, Infinity),
      getKlines(p.asset, "1w").then((d) => d.points || []),
      loadMarketSentiment(p.asset),
      loadFunding(p.asset),
      loadLiquidations(p.asset),
    ]);
    if (stale()) return;
    p.input = { daily, weekly, fearGreed, funding, liquidations };
    p.loading = false;
    updatePast();
    const days = await signalHistory(p.input, { now: Date.now(), shouldStop: stale });
    if (!days || stale()) return;
    p.days = days;
    updatePast({ force: true });
  } catch (err) {
    if (stale()) return;
    p.loading = false;
    p.error = err?.message || "erro desconhecido";
    render();
  }
}

// Recalcula para a data atual; no mesmo dia (velas de 1h), não há o que mudar
function updatePast({ force = false } = {}) {
  if (!past.input) return render();
  const asOf = inputAsOf(past.input, past.cutoff);
  if (!asOf) past.result = past.history = null;
  else if (force || past.result?.generatedAt !== asOf.now) {
    past.result = analyzeSignals({ asset: past.asset, ...asOf });
    past.history = past.days ? { stats: outcomeStats(daysUntil(past.days, asOf.now)) } : { loading: true };
  } else return;
  past.error = asOf ? null : "a moeda ainda não tinha um dia de histórico nessa data";
  render();
}

const TREND = {
  up: { arrow: "▲", name: "alta", cls: "pos" },
  down: { arrow: "▼", name: "baixa", cls: "neg" },
  side: { arrow: "▬", name: "lateral", cls: "flat" },
};

const trendChip = (label, title, side) => {
  const t = TREND[side];
  if (!t) return `<span class="pcs-chip off" title="Tendência ${title}: histórico insuficiente">${label} –</span>`;
  return `<span class="pcs-chip ${t.cls}" title="Tendência ${title}: ${t.name}">${label} ${t.arrow}</span>`;
};

// Nome da região na tela. Fundo: "Sobrevendido" e, com o RSI semanal a favor (region.strong), "Fundo provável".
// Topo: "Sobrecomprado" (e não "topo provável": no histórico, esses sinais não vieram antes de quedas).
const regionName = (region) =>
  region.side === "bottom" ? (region.strong ? "Fundo provável" : "Sobrevendido") : region.side === "top" ? "Sobrecomprado" : null;

function regionChip(region) {
  if (!region.of) return `<span class="pcs-chip off" title="Nenhum sinal de fundo ou topo disponível">sem dados</span>`;
  // o placar conta grupos de sinais (RSI, divergência, esticagem, sentimento, futuros), não sinais soltos
  const title = `Grupos de sinais apontando fundo: ${region.bottom} · topo: ${region.top} · disponíveis: ${region.of}`;
  if (region.side === "bottom") {
    const strong = region.strong ? " strong" : "";
    const why = region.strong ? " · com o RSI semanal a favor" : "";
    return `<span class="pcs-chip pos${strong}" title="${title}${why}">${regionName(region)} ${region.bottom}/${region.of}</span>`;
  }
  if (region.side === "top") return `<span class="pcs-chip neg" title="${title}">${regionName(region)} ${region.top}/${region.of}</span>`;
  return `<span class="pcs-chip flat" title="${title}">Região neutra</span>`;
}

function summaryHtml() {
  if (shown.result) {
    const { trend, region } = shown.result;
    const busy = shown.loading ? `<span class="mini-spinner"></span>` : "";
    return trendChip("D", "diária", trend.d) + trendChip("S", "semanal", trend.w) + regionChip(region) + busy;
  }
  if (shown.loading) return `<span class="pcs-pending"><span class="mini-spinner"></span> analisando...</span>`;
  if (shown.error) return `<span class="pcs-chip off" title="${escapeHtml(shown.error)}">indisponíveis</span>`;
  return "";
}

// bolinha do sinal: verde = fundo/alta, vermelha = topo/baixa, apagada = inativo, vazada = indisponível
function dotClass(s) {
  if (!s.available) return "none";
  if (!s.active) return "off";
  return s.side === "bottom" || s.side === "up" ? "pos" : "neg";
}

// sinal de fundo/topo ativo: embaixo do texto, o que o preço fez nas vezes anteriores em que ele ativou
function outcomeHtml(s) {
  if (s.group !== "extreme" || !s.available || !s.active) return "";
  if (shown.history?.loading) return `<span class="pcs-outcome">Calculando o que aconteceu nas vezes anteriores...</span>`;
  const stats = shown.history?.stats;
  if (!stats) return "";
  return `<span class="pcs-outcome">${escapeHtml(outcomeText(stats.signals[s.id]?.[s.side]))}</span>`;
}

const lowerFirst = (text) => text.charAt(0).toLowerCase() + text.slice(1);

const signalRow = (s) =>
  `<li class="pcs-row${s.available ? "" : " unavailable"}"><span class="pcs-dot ${dotClass(s)}"></span><span>${escapeHtml(s.text)}${outcomeHtml(s)}</span></li>`;

function popHtml() {
  const title = `<div class="pcs-title">Sinais · ${escapeHtml(pairLabel(shown.asset, " / "))}</div>`;
  if (!shown.result) {
    if (shown.error) {
      return `${title}<p class="pcs-note">Não foi possível calcular os sinais (${escapeHtml(shown.error)}).</p>
        <button type="button" class="pc-btn" id="price-chart-signals-retry">Tentar de novo</button>`;
    }
    return `${title}<p class="pcs-note"><span class="mini-spinner"></span> Carregando as velas diárias e semanais...</p>`;
  }

  const { signals, region, generatedAt } = shown.result;
  const group = (name) => signals.filter((s) => s.group === name).map(signalRow).join("");
  const score = region.of
    ? `grupos: fundo ${region.bottom} · topo ${region.top} · de ${region.of} ${region.of === 1 ? "disponível" : "disponíveis"}`
    : "nenhum sinal disponível";
  // sinais de fundo/topo separados por família: cada uma conta uma vez só no placar
  const families = SIGNAL_FAMILIES.map((f) => {
    const rows = signals.filter((s) => s.family === f.key);
    const side = ["bottom", "top"].find((x) => rows.some((s) => s.available && s.active && s.side === x));
    const mark = side ? `<span class="pcs-family-mark ${side === "bottom" ? "pos" : "neg"}">${side === "bottom" ? "fundo" : "topo"}</span>` : "";
    return `<li class="pcs-family">${f.label}${mark}</li>${rows.map(signalRow).join("")}`;
  }).join("");
  const time = new Date(generatedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  // no replay, generatedAt é o fim do dia analisado (00:00 UTC do seguinte)
  const day = new Date(generatedAt - 1).toLocaleDateString("pt-BR", { timeZone: "UTC" });
  const when =
    shown === past
      ? `Como estavam no fim de ${day} (UTC), só com os dados que existiam até ali, inclusive nas "vezes anteriores"`
      : `Calculado às ${time} com as velas diárias e semanais`;
  const base = shown.history?.stats ? baseText(shown.history.stats.base) : "";
  // região ativa: o que aconteceu nas vezes anteriores em que o placar chegou nela (no nível em que está agora)
  const name = regionName(region);
  const regionStats = shown.history?.stats?.signals[region.strong ? STRONG_KEY : REGION_KEY]?.[region.side];
  const regionPast =
    name && shown.history?.stats
      ? `<p class="pcs-outcome pcs-region-past">${name}: ${escapeHtml(lowerFirst(outcomeText(regionStats)))}</p>`
      : "";
  return `${title}
    <div class="pcs-group">Tendência</div>
    <ul class="pcs-list">${group("trend")}</ul>
    <div class="pcs-group">Fundo ou topo <span class="pcs-score">${score}</span></div>
    ${regionPast}
    <ul class="pcs-list">${families}</ul>
    ${base ? `<p class="pcs-note">${escapeHtml(base)} As "vezes anteriores" de cada sinal contam os dias em que ele ativou depois de ficar apagado por mais de 14 dias.</p>` : ""}
    <p class="pcs-note">"Sobrevendido" ou "Sobrecomprado" aparece quando 3 ou mais grupos apontam o mesmo lado
      (fundo ou topo) e no máximo 1 aponta o contrário. "Sobrevendido" vira "Fundo provável" quando o RSI semanal
      está a favor: sobrevendido ou com divergência de alta. ${when},
      qualquer que seja a vela do gráfico. Não é previsão nem recomendação: mostra só quais sinais estão
      presentes ${shown === past ? "nessa data" : "agora"} e o que aconteceu no passado desta moeda.</p>`;
}

function render() {
  const wrap = el("price-chart-signals");
  const summary = el("price-chart-signals-summary");
  const pop = el("price-chart-signals-pop");
  if (!wrap || !summary || !pop) return;
  wrap.hidden = !shown.asset;
  summary.innerHTML = summaryHtml();
  const scroll = pop.scrollTop; // a janela é redesenhada quando o histórico chega: mantém a rolagem
  pop.innerHTML = shown.asset ? popHtml() : "";
  pop.scrollTop = scroll;
}

/** Liga o campo do cabeçalho: clique abre/fecha a janela; clique fora ou Esc fecha. */
// Tempo real: os sinais saem das velas diárias e semanais. Com o Ao vivo ligado, recalculam logo depois de cada
// fechamento da vela diária (00:00 UTC), sem esperar o Atualizar ou a troca de moeda
function scheduleDailyRecalc() {
  const now = Date.now();
  setTimeout(() => {
    if (isLiveEnabled() && view.asset) loadSignals(view.asset);
    scheduleDailyRecalc();
  }, nextDailyCloseAt(now) - now);
}

export function initSignalsPanel() {
  scheduleDailyRecalc();
  const wrap = el("price-chart-signals");
  const btn = el("price-chart-signals-btn");
  const pop = el("price-chart-signals-pop");
  if (!wrap || !btn || !pop) return;

  const setOpen = (open) => {
    pop.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
  };
  btn.addEventListener("click", () => setOpen(pop.hidden));
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#price-chart-signals")) setOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") setOpen(false);
  });
  pop.addEventListener("click", (e) => {
    if (!e.target.closest("#price-chart-signals-retry")) return;
    if (shown === past) {
      loadPast();
      render();
    } else if (view.asset) loadSignals(view.asset);
  });
  // chave da Coinalyze salva ou removida: o sinal de liquidações muda (o cache dele só guarda respostas boas)
  on(COINALYZE_KEY_CHANGED, () => {
    optionalCache.deleteWhere((key) => key.startsWith("liquidations|"));
    if (view.asset) loadSignals(view.asset);
  });
}
