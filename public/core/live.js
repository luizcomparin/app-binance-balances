// Tempo real: uma conexão SSE com o server (GET /live) que traz os preços da carteira (com P&L), a vela em
// andamento do gráfico aberto, o aviso de conta mudada (polling de saldos e ordens no server) e, do contrato
// perpétuo da moeda do gráfico, funding, open interest e liquidações. Liga/desliga pelo interruptor "Ao vivo" do topo (lembrado no navegador) e fica
// pausada com a aba do navegador escondida (ao voltar, o server manda o estado atual), a não ser que haja alerta
// ativo: aí continua em tempo real também escondida. Sem ela, o app volta ao
// modo foto: só o botão Atualizar busca de novo.
import { applyLivePrices } from "./wallet.js";
import { viewAccount, withAccountParam } from "./viewAccount.js";
import { ACCOUNT_CHANGED, ALERTS_UPDATED, CANDLE_UPDATED, emit, FUTURES_UPDATED, LIQUIDATIONS_UPDATED, LIVE_STATUS, on, PRICES_UPDATED, WATCH_QUOTES_UPDATED } from "./events.js";

const STORAGE_KEY = "liveMode"; // "0" = desligado; ausente ou "1" = ligado

let enabled = readEnabled();
let hasAlerts = false; // há alerta ativo (em qualquer conta): não pausa com a aba escondida
let source = null;
let chart = null; // { asset, interval } do gráfico aberto
let watch = ""; // "LTC,SOL": moedas adicionadas à lista do gráfico
let openedWatch = ""; // as que a conexão aberta acompanha
let watchTimer = null;
let status = "off";
// recarregar ou sair da página corta a conexão e dispara "error" antes de a página sumir: não é queda (uma queda
// desliga a negociação, core/liveTrading.js). Se a saída for cancelada, volta a valer depois de LEAVING_MS
const LEAVING_MS = 3000;
let leaving = false;

function readEnabled() {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "0";
  } catch {
    return true;
  }
}

export function initLive() {
  document.addEventListener("visibilitychange", reconcile);
  on(ALERTS_UPDATED, ({ activeCount }) => {
    if (hasAlerts === activeCount > 0) return;
    hasAlerts = activeCount > 0;
    reconcile();
  });
  window.addEventListener("beforeunload", () => {
    leaving = true;
    setTimeout(() => {
      leaving = false;
      if (source && source.readyState !== EventSource.OPEN) setStatus("reconnecting"); // caiu nesse meio tempo
    }, LEAVING_MS);
  });
  reconcile();
}

export const isLiveEnabled = () => enabled;
export const liveStatus = () => status;

// persist: false = pausa temporária (replay do gráfico): a escolha salva não muda, e recarregar a página volta a ela
export function setLiveEnabled(on, { persist = true } = {}) {
  enabled = !!on;
  try {
    if (persist) localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    // sem armazenamento: vale só até recarregar
  }
  reconcile();
}

// Gráfico aberto mudou (moeda ou vela): reabre a conexão pedindo a vela do novo par
export function setLiveChart(asset, interval) {
  if (chart?.asset === asset && chart?.interval === interval) return;
  chart = asset && interval ? { asset, interval } : null;
  if (source) close();
  reconcile();
}

// Moedas adicionadas à lista do gráfico mudaram: reabre a conexão com elas (espera um pouco: quem adiciona várias
// em seguida reabre uma vez só). Sem conexão aberta, entram na próxima.
const WATCH_DELAY_MS = 800;
export function setLiveWatch(assets) {
  watch = [...assets].sort().join(",");
  clearTimeout(watchTimer);
  watchTimer = setTimeout(() => {
    if (!source || watch === openedWatch) return;
    close();
    reconcile();
  }, WATCH_DELAY_MS);
}

function reconcile() {
  const want = enabled && (document.visibilityState === "visible" || hasAlerts);
  if (!want) {
    close();
    setStatus(enabled ? "paused" : "off");
    return;
  }
  if (!source) open();
}

function open() {
  const params = new URLSearchParams(chart ? { chart: chart.asset, interval: chart.interval } : {});
  if (watch) params.set("watch", watch);
  openedWatch = watch;
  const query = String(params) ? `?${params}` : "";
  const es = new EventSource(withAccountParam(`/live${query}`, viewAccount())); // carteira da conta exibida
  source = es;
  setStatus("connecting");
  const parse = (e) => {
    try {
      return JSON.parse(e.data);
    } catch {
      return null;
    }
  };
  es.addEventListener("status", (e) => {
    const s = parse(e)?.status;
    // "off" do server = nada a acompanhar ainda (sem carteira): conectado, esperando
    if (s) setStatus(s === "off" ? "idle" : s);
  });
  es.addEventListener("prices", (e) => {
    const payload = parse(e);
    if (!payload || source !== es) return;
    applyLivePrices(payload);
    emit(PRICES_UPDATED, payload);
  });
  // eventos repassados como vêm
  for (const [name, event] of [
    ["candle", CANDLE_UPDATED],
    ["quotes", WATCH_QUOTES_UPDATED],
    ["account", ACCOUNT_CHANGED],
    ["alerts", ALERTS_UPDATED],
    ["futures", FUTURES_UPDATED],
    ["liquidations", LIQUIDATIONS_UPDATED],
  ]) {
    es.addEventListener(name, (e) => {
      const payload = parse(e);
      if (payload && source === es) emit(event, payload);
    });
  }
  // o EventSource reconecta sozinho (retry do server); até lá, mostra "reconectando"
  es.onerror = () => {
    if (source === es && !leaving) setStatus("reconnecting");
  };
}

function close() {
  source?.close();
  source = null;
}

function setStatus(next) {
  if (next === status) return;
  status = next;
  emit(LIVE_STATUS, status);
}
