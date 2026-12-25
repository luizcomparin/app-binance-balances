// Requisições à API local. Se o servidor estiver fora do ar por um instante (o nodemon reiniciando
// depois de salvar um arquivo do servidor), tenta de novo por alguns segundos em vez de falhar na hora.
import { viewAccount, withAccountParam } from "../core/viewAccount.js";

const RETRY_FOR_MS = 15000;
const RETRY_EVERY_MS = 500;

// GET da API local com a conta exibida (?account=main|trade): os dados de conta vêm da conta escolhida no topo
async function apiFetch(url) {
  url = withAccountParam(url, viewAccount());
  const start = Date.now();
  for (;;) {
    try {
      return await fetch(url);
    } catch (err) {
      // só erro de rede (servidor não respondeu); respostas de erro da API voltam normalmente
      if (!(err instanceof TypeError) || Date.now() - start >= RETRY_FOR_MS) throw err;
      await new Promise((r) => setTimeout(r, RETRY_EVERY_MS));
    }
  }
}

// ---- Configurações: chave da API da Binance (o secret vai para o servidor e nunca volta) ----
export async function fetchApiKeyStatus() {
  const res = await apiFetch("/settings/api-key");
  return res.json();
}

export async function saveApiKey(apiKey, apiSecret) {
  const res = await fetch("/settings/api-key", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ apiKey, apiSecret }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || res.statusText);
  return json;
}

// ---- Configurações: chave da Coinalyze (opcional; liquidações reais no gráfico de preço) ----
export async function fetchCoinalyzeKeyStatus() {
  const res = await apiFetch("/settings/coinalyze-key");
  return res.json();
}

// apiKey vazia = remove a chave
export async function saveCoinalyzeKey(apiKey) {
  const res = await fetch("/settings/coinalyze-key", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ apiKey }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || res.statusText);
  return json;
}

// ---- Negociação (desligada por padrão): toda chamada leva o token da sessão (X-App-Token) ----
// Erros carregam status, kind ("local" | "rejected" | "unknown") e code (código da Binance)
// Numa ESCRITA (POST/DELETE), qualquer resposta incompleta é "resultado desconhecido" (kind "unknown"): o server
// pode ter mandado a operação para a Binance antes de a conexão cair (ex.: o nodemon reiniciando). A boleta então
// mostra o identificador da ordem e o aviso para conferir antes de mandar de novo (nunca um "Failed to fetch" seco).
const tradingError = (message, status, kind, code) => Object.assign(new Error(message), { status, kind, code });

async function tradingFetch(url, token, { method = "GET", body } = {}) {
  const writes = method !== "GET";
  const headers = { "X-App-Token": token || "" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res;
  try {
    res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (cause) {
    throw writes
      ? tradingError("Sem resposta do server local: não dá para saber se a operação foi feita. Confira as ordens abertas antes de tentar de novo.", 0, "unknown")
      : tradingError(`Sem resposta do server local (${cause.message}).`, 0, "rejected");
  }
  let json;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  if (!res.ok) {
    const kind = json?.kind ?? (writes && (res.status >= 500 || !json) ? "unknown" : "rejected");
    throw tradingError(json?.error || `${res.status} ${res.statusText}`, res.status, kind, json?.code);
  }
  if (!json) {
    throw writes
      ? tradingError("Resposta ilegível do server local: não dá para saber se a operação foi feita. Confira as ordens abertas.", res.status, "unknown")
      : tradingError("Resposta ilegível do server local.", res.status, "rejected");
  }
  return json;
}

// { env, configured, keyType, keyHint, enabled, error, token }
export async function fetchTradingStatus() {
  const res = await apiFetch("/trading/status");
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || res.statusText);
  return json;
}

export const postTradingMode = (enabled, token) => tradingFetch("/trading/mode", token, { method: "POST", body: { enabled } });

export const fetchTradingTicket = (asset, token) => tradingFetch(`/trading/ticket/${encodeURIComponent(asset)}`, token);

export const postTestOrder = (order, token) => tradingFetch("/trading/order/test", token, { method: "POST", body: order });

// cria a ordem de verdade (order inclui clientOrderId, gerado pela boleta a cada confirmação)
export const postOrder = (order, token) => tradingFetch("/trading/order", token, { method: "POST", body: order });

// altera uma ordem aberta: { symbol, orderId, original: { price, quantity }, price, quantity, clientOrderId (da nova) }
export const replaceTradingOrder = (body, token) => tradingFetch("/trading/order/replace", token, { method: "POST", body });

// ordens abertas da conta de negociação no par: { env, symbol, orders, unresolved }
export const fetchTradingOpenOrders = (asset, token) => tradingFetch(`/trading/open-orders/${encodeURIComponent(asset)}`, token);

// cancela UMA ordem ({ symbol, orderId }) / TODAS as ordens abertas do par
export const cancelTradingOrder = (order, token) => tradingFetch("/trading/order", token, { method: "DELETE", body: order });
// a pessoa conferiu a ordem travada (resultado desconhecido / resposta que não confere): libera novas ordens
export const ackUnresolvedOrder = (clientOrderId, token) => tradingFetch("/trading/unresolved/ack", token, { method: "POST", body: { clientOrderId } });

// expectedOrderIds: as ordens que a pessoa viu na lista (o server confere antes de cancelar)
export const cancelAllTradingOrders = (asset, expectedOrderIds, token) =>
  tradingFetch(`/trading/open-orders/${encodeURIComponent(asset)}`, token, { method: "DELETE", body: { expectedOrderIds } });

// ---- "Limpar cache" do topo: apaga o cache do server (a página recarrega em seguida) ----
export async function clearServerCache() {
  const res = await fetch("/cache/clear", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || res.statusText);
  return json;
}

// contas que o dashboard pode mostrar: [{ id, label, available, reason }] (seletor do topo)
export async function fetchAccounts() {
  return getJson("/accounts");
}

// erro da API (sem chave, falha na Binance) vira exceção com a mensagem do servidor, como nas demais
export async function fetchBalances() {
  return getJson("/balances");
}

export async function fetchRaw() {
  return getJson("/raw");
}

export async function fetchPositions() {
  return getJson("/positions");
}

async function getJson(url) {
  const res = await apiFetch(url);
  const json = await res.json();
  if (!res.ok || json.error) throw new Error(json.error || res.statusText);
  return json;
}

export async function fetchExecutedOrders() {
  return getJson("/executed-orders");
}

// Velas de um tamanho específico (os da Binance, 1s a 1M: INTERVAL_MS em timeframe.js); before (ms) = página anterior a esse instante
export async function fetchKlines(asset, interval, { before = null, limit = 1000 } = {}) {
  const extra = before ? `&before=${before}` : "";
  return getJson(
    `/price-chart/${encodeURIComponent(asset)}?interval=${encodeURIComponent(interval)}&limit=${limit}${extra}`
  );
}

// Histórico de ordens de uma moeda: { orders, errors } (ordens encerradas, com as execuções)
export async function fetchOrderHistory(asset) {
  return getJson(`/order-history/${encodeURIComponent(asset)}`);
}

// Mapa de liquidação estimado (futuros perpétuos): { available, levels, segments, ratios, ... }
export async function fetchLiquidationMap(asset) {
  return getJson(`/liquidation-map/${encodeURIComponent(asset)}`);
}

// Dados de futuros (open interest, long/short, funding) no período 1h|4h|1d
export async function fetchFuturesData(asset, period) {
  return getJson(`/futures-data/${encodeURIComponent(asset)}?period=${period}`);
}

// Liquidações reais (Binance + Bybit + OKX via Coinalyze) no intervalo 1h|4h|1d|1w|1M:
// { available, exchanges, rows: [{ t, long, short, by }] } ou { available: false, reason }
export async function fetchLiquidations(asset, interval) {
  return getJson(`/liquidations/${encodeURIComponent(asset)}?interval=${encodeURIComponent(interval)}`);
}

// Crypto Fear & Greed Index (Alternative.me), histórico diário do mercado:
// { available, rows: [{ t, v, c }] } ou { available: false, reason }
export async function fetchFearGreed() {
  return getJson("/fear-greed");
}

// Custo de mineração do Bitcoin (só energia), por dia, com energia barata (low) e cara (high):
// { available, rows: [{ t, low, high }], assumptions } ou { available: false, reason }
export async function fetchMiningCost() {
  return getJson("/mining-cost");
}

// Moedas que o gráfico abre, por volume: { assets: [{ asset, price, change24hPct, volumeUSDT }] }
export async function fetchMarketAssets() {
  return getJson("/market-assets");
}

// ---- Yahoo Finance (aba Yahoo da lista de moedas do gráfico) ----
// Busca por ticker ou nome: { results: [{ id: "Y:MSTR", symbol, name, type, exchange }] }
export async function fetchYahooSearch(term) {
  return getJson(`/yahoo/search?q=${encodeURIComponent(term)}`);
}

// Cotação de hoje de até 50 ids "Y:…": { quotes: { id: { price, change24hPct, currency, name } } }
export async function fetchYahooQuotes(ids) {
  return getJson(`/yahoo/quotes?ids=${ids.map(encodeURIComponent).join(",")}`);
}

// ---- Alertas: toda mudança devolve o estado completo { alerts, activeCount, history, muted, sounds, problems } ----
export async function fetchAlerts() {
  return getJson("/alerts");
}

/** method + caminho depois de /alerts ("", "/<id>", "/<id>/active", "/test", "/muted", "/history"). Nunca repete sozinho. */
export async function sendAlert(method, path = "", body = {}) {
  const res = await fetch(withAccountParam(`/alerts${path}`, viewAccount()), {
    method,
    headers: { "Content-Type": "application/json" },
    body: method === "DELETE" ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || res.statusText);
  return json;
}

// Histórico de trades (execuções) de uma moeda: { trades, errors }
export async function fetchAssetTrades(asset) {
  return getJson(`/trade-history/${encodeURIComponent(asset)}`);
}

// Posição da moeda logo depois de cada trade: { steps: [{ t, qty, avgBuyPriceUSDT, ... }], errors } (replay)
export async function fetchPositionHistory(asset) {
  return getJson(`/position-history/${encodeURIComponent(asset)}`);
}

export async function fetchOpenOrdersForAsset(asset) {
  const json = await getJson(`/orders/${encodeURIComponent(asset)}`);
  return Array.isArray(json) ? json : [];
}

// erro da API (sem chave, falha na Binance) vira exceção com a mensagem do servidor
export async function fetchOrders() {
  return getJson("/orders");
}
