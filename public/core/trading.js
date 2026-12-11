// Estado da negociação na página: status vindo do server (que sempre sobe em "Somente leitura"),
// o token da sessão (exigido em toda rota de negociação) e a troca do modo. Nada é guardado no navegador.
import { emit, TRADING_MODE_CHANGED } from "./events.js";
import { fetchTradingStatus, postTradingMode } from "../api/binance.js";

let status = { env: null, configured: false, keyType: null, keyHint: null, enabled: false, error: null };
let token = null;

export const tradingStatus = () => status;
export const tradingToken = () => token;
export const isTradingEnabled = () => Boolean(status.enabled);

function update(next) {
  status = { ...status, ...next };
  emit(TRADING_MODE_CHANGED, status);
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

export function initTrading() {
  return refreshTradingStatus();
}
