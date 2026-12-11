// Estado da negociação na página: status vindo do server (que sempre sobe em "Somente leitura"),
// o token da sessão (exigido em toda rota de negociação), a troca do modo e o canal SSE do tempo real da conta
// de negociação (GET /trading/events, aberto só com o modo ligado). Nada é guardado no navegador.
import { emit, TRADING_ACCOUNT_EVENT, TRADING_MODE_CHANGED, TRADING_STREAM_CHANGED } from "./events.js";
import { fetchTradingStatus, postTradingMode } from "../api/binance.js";

let status = { env: null, configured: false, keyType: null, keyHint: null, enabled: false, error: null, userStream: { status: "off", error: null } };
let token = null;
let source = null; // EventSource do tempo real da conta

export const tradingStatus = () => status;
export const tradingToken = () => token;
export const isTradingEnabled = () => Boolean(status.enabled);

function update(next) {
  status = { ...status, ...next };
  syncEvents();
  emit(TRADING_MODE_CHANGED, status);
}

function setStream(next) {
  status = { ...status, userStream: next };
  emit(TRADING_STREAM_CHANGED, next);
}

/** Busca o status (e o token) no server. Chamado no boot e quando uma operação vê que o server reiniciou. */
export async function refreshTradingStatus() {
  try {
    const { token: t, ...s } = await fetchTradingStatus();
    token = t;
    update(s);
  } catch (err) {
    update({ enabled: false, error: `Não foi possível ler o status da negociação: ${err.message}` });
  }
  return status;
}

/** Liga/desliga o modo Negociável. Ligar testa a chave no server (precisa poder negociar). */
export async function setTradingEnabled(enabled) {
  try {
    update(await postTradingMode(enabled, token));
  } catch (err) {
    // 403 de sessão: o server reiniciou (token novo e modo desligado) — relê o status
    if (err.status === 403) await refreshTradingStatus();
    throw err;
  }
  return status;
}

// Canal SSE aberto exatamente enquanto o modo está ligado
function syncEvents() {
  if (status.enabled && token && !source) openEvents();
  else if (!status.enabled && source) closeEvents();
}

function openEvents() {
  const es = new EventSource(`/trading/events?token=${encodeURIComponent(token)}`);
  source = es;
  const parse = (e) => {
    try {
      return JSON.parse(e.data);
    } catch {
      return null;
    }
  };
  es.addEventListener("stream", (e) => {
    const s = parse(e);
    if (source === es && s?.status) setStream(s);
  });
  es.addEventListener("account", (e) => {
    if (source !== es) return;
    const ev = parse(e);
    // evento ilegível também vira "recarregar tudo" (nunca é ignorado em silêncio)
    emit(TRADING_ACCOUNT_EVENT, ev && typeof ev.kind === "string" ? ev : { kind: "invalid" });
  });
  es.onerror = () => {
    if (source !== es) return;
    if (es.readyState === EventSource.CLOSED) {
      // o server recusou (403: reiniciou, token novo, modo desligado) ou fechou o canal: relê o status
      source = null;
      setStream({ status: "off", error: null });
      refreshTradingStatus();
    } else {
      setStream({ status: "reconnecting", error: "Canal com o server caiu; reconectando." });
    }
  };
}

function closeEvents() {
  source?.close();
  source = null;
  setStream({ status: "off", error: null });
}

export function initTrading() {
  return refreshTradingStatus();
}
