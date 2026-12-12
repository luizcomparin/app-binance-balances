// Estado da negociação na página: status vindo do server (que sempre sobe em "Somente leitura"),
// o token da sessão (exigido em toda rota de negociação), a troca do modo e o canal SSE do tempo real da conta
// de negociação (GET /trading/events, aberto só com o modo ligado). Nada é guardado no navegador.
import { emit, TRADING_ACCOUNT_EVENT, TRADING_MODE_CHANGED, TRADING_STREAM_CHANGED } from "./events.js";
import { fetchTradingStatus, postTradingMode } from "../api/binance.js";

let status = { env: null, configured: false, keyType: null, keyHint: null, enabled: false, error: null, userStream: { status: "off", error: null } };
let token = null;
let source = null; // EventSource do tempo real da conta
// canal recusado/fechado pelo server: reabre com espera crescente e, depois de EVENTS_MAX_FAILURES seguidas, para e
// mostra o erro (nunca um laço reabrindo sem parar)
const EVENTS_MAX_FAILURES = 3;
const EVENTS_RETRY_MS = 2000;
let eventsFailures = 0;
let reopenTimer = null;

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
    update({ ...s, readError: null });
  } catch (err) {
    // falha ao LER o status não diz nada sobre o modo no server: mantém o último estado conhecido e mostra o erro
    // (assumir "Somente leitura" esconderia uma boleta que o server ainda aceita)
    update({ readError: `Não foi possível ler o status da negociação: ${err.message}` });
  }
  return status;
}

/** Liga/desliga o modo Negociável. Ligar testa a chave no server (precisa poder negociar). */
export async function setTradingEnabled(enabled) {
  try {
    update({ ...(await postTradingMode(enabled, token)), readError: null }); // o server respondeu: o estado é conhecido
  } catch (err) {
    // 403 de sessão: o server reiniciou (token novo e modo desligado) — relê o status
    if (err.status === 403) await refreshTradingStatus();
    throw err;
  }
  return status;
}

// Canal SSE aberto exatamente enquanto o modo está ligado
function syncEvents() {
  if (!status.enabled) {
    // modo desligado: zera tudo, inclusive o contador de falhas (ligar de novo tenta o canal do zero)
    if (source || reopenTimer || eventsFailures) closeEvents();
    return;
  }
  if (!token || source || reopenTimer || eventsFailures >= EVENTS_MAX_FAILURES) return;
  if (!eventsFailures) return openEvents();
  reopenTimer = setTimeout(() => {
    reopenTimer = null;
    if (status.enabled && token && !source) openEvents(); // abre de fato (syncEvents reagendaria de novo)
  }, EVENTS_RETRY_MS * eventsFailures);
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
    if (source !== es || !s?.status) return;
    eventsFailures = 0; // o canal está funcionando
    setStream(s);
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
      eventsFailures++;
      if (eventsFailures >= EVENTS_MAX_FAILURES) {
        setStream({ status: "error", error: "O server recusou o canal da conta ao vivo várias vezes seguidas. Recarregue a página." });
        return;
      }
      setStream({ status: "reconnecting", error: "O canal da conta ao vivo foi fechado; conferindo o status." });
      refreshTradingStatus();
    } else {
      setStream({ status: "reconnecting", error: "Canal com o server caiu; reconectando." });
    }
  };
}

function closeEvents() {
  source?.close();
  source = null;
  clearTimeout(reopenTimer);
  reopenTimer = null;
  eventsFailures = 0;
  setStream({ status: "off", error: null });
}

export function initTrading() {
  return refreshTradingStatus();
}
