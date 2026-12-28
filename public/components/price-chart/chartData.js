// Dados do gráfico de preço: velas (OHLC) e suas ordens executadas, com cache curto no cliente.
import { fetchKlines, fetchExecutedOrders, fetchOpenOrdersForAsset, fetchPositionHistory } from "../../api/binance.js";
import { state } from "../../core/state.js";
import { executedTotalOnChart } from "./chartQuote.js";
import { placedOpenOrder, splitOpenOrders, withOpenOrder, withoutOpenOrder } from "./openOrdersOnChart.js";
import { createClientCache } from "../../core/clientCache.js";
import { gridEnd } from "./candleGrid.js";

const CLIENT_CACHE_MS = 60 * 1000;
// páginas antigas não mudam mais: podem ficar mais tempo em cache
const OLDER_PAGE_CACHE_MS = 10 * 60 * 1000;
export const KLINES_PAGE = 1000;

// Cache por moeda + tamanho de vela + página ("ASSET|vela|before"; before vazio = a mais recente): trocar
// Linha/Velas nunca refaz requisição, e voltar a uma combinação já vista dentro do prazo também não.
const klinesCache = createClientCache((key) => (key.endsWith("|") ? CLIENT_CACHE_MS : OLDER_PAGE_CACHE_MS));

// Uma página de velas (as mais recentes, ou as anteriores a `before` em ms)
export function getKlines(asset, interval, before = null) {
  return klinesCache.load(`${asset}|${interval}|${before || ""}`, () => fetchKlines(asset, interval, { before, limit: KLINES_PAGE }));
}

// Suas ordens executadas (todas as moedas) — uma requisição por minuto no máximo.
// O servidor já tem o histórico de trades em cache (é o mesmo do cálculo do P&L).
// Falhou: fica com a lista que já tinha (ou nenhuma).
const myOrdersCache = createClientCache(CLIENT_CACHE_MS);
const MY_ORDERS = "all";
const myOrdersList = () => myOrdersCache.peek(MY_ORDERS)?.value || null;

export function loadMyOrders() {
  return myOrdersCache
    .load(MY_ORDERS, async () => (await fetchExecutedOrders()).orders || [])
    .catch(() => myOrdersList() || []);
}

// Ordens abertas por moeda, já convertidas para a cotação do gráfico (USDT; BRL no USDT/BRL, ver
// chartQuote.js): { buys, sells, all, error }, cada item de buys/sells = { priceUSDT (preço na cotação do
// gráfico), qty, order }; all = lista crua de todas as ordens (null se a requisição falhou, com o
// motivo em error). Falhas não entram no cache: chamar de novo tenta de novo.
const openOrdersCache = createClientCache(CLIENT_CACHE_MS);

export async function loadOpenOrders(asset) {
  const valid = openOrdersCache.get(asset);
  if (valid) return valid;
  const hit = openOrdersCache.peek(asset); // vencido: só para o aviso de dados antigos, se a busca falhar

  let error = null;
  const raw = await fetchOpenOrdersForAsset(asset).catch((err) => {
    error = err?.message || "erro desconhecido";
    return null;
  });
  // falhou: sem cache, all = null (a tabela mostra o erro); com cache, devolve os dados antigos marcados
  // como desatualizados (stale + horário + motivo), para a tabela avisar em vez de mostrá-los como atuais
  if (!raw) return hit ? { ...hit.value, stale: true, staleAt: hit.at, error } : { buys: [], sells: [], all: null, error };

  const data = splitOpenOrders(asset, raw, state.usdtBrlPrice);
  openOrdersCache.set(asset, data);
  return data;
}

/**
 * Ordem que a boleta acabou de criar (resposta da Binance): entra nas ordens abertas `current` (as que estão na tela)
 * sem esperar a releitura da conta, que depois a confirma. Devolve as novas, ou null se não há o que acrescentar.
 */
export function addPlacedOrder(asset, current, placed) {
  const order = placedOpenOrder(placed, asset);
  if (!order || !current?.all) return null; // lista ainda carregando ou com erro: a releitura traz a ordem
  const all = withOpenOrder(current.all, order);
  if (all === current.all) return null;
  return storeOpenOrders(asset, current, all);
}

/**
 * Ordem alterada pelo gráfico: a `oldId` sai e a nova (resposta da Binance; null = nenhuma entrou) entra, se ficou aberta.
 * Devolve as ordens abertas novas, ou null se a lista não está carregada.
 */
export function replaceOpenOrder(asset, current, oldId, placed) {
  if (!current?.all) return null;
  const order = placed && placedOpenOrder(placed, asset);
  const rest = withoutOpenOrder(current.all, oldId);
  return storeOpenOrders(asset, current, order ? withOpenOrder(rest, order) : rest);
}

function storeOpenOrders(asset, current, all) {
  const data = splitOpenOrders(asset, all, state.usdtBrlPrice);
  // dados desatualizados (última busca falhou) continuam com o aviso, e fora do cache
  if (current.stale) return { ...current, ...data };
  openOrdersCache.set(asset, data);
  return data;
}

// Posição da moeda depois de cada trade (replay). Erros não ficam em cache
const positionHistoryCache = createClientCache(CLIENT_CACHE_MS);
export const loadPositionHistory = (asset) => positionHistoryCache.load(asset, () => fetchPositionHistory(asset));

// Botão Atualizar do topo: descarta o cache do cliente da moeda (velas mais recentes e ordens abertas)
// e das suas ordens executadas. Páginas antigas de velas ficam, porque não mudam mais.
// Só a página mais recente de velas de uma moeda + vela (tempo real: faltaram velas, recarrega)
export function invalidateLatestKlines(asset, interval) {
  klinesCache.delete(`${asset}|${interval}|`);
}

export function invalidateAssetCache(asset) {
  klinesCache.deleteWhere((key) => key.startsWith(`${asset}|`) && key.endsWith("|"));
  openOrdersCache.delete(asset);
  positionHistoryCache.delete(asset);
  myOrdersCache.expire(MY_ORDERS);
}

/**
 * Suas ordens executadas da moeda com o preço na cotação do gráfico (sem cotação ficam de fora), para o desenho
 * "Preço médio das ordens": [{ time, side, qty, price }]. Vazio enquanto as ordens não carregaram. Guarda a última
 * conta (o desenho pede a lista a cada pintura); refaz quando a lista, a moeda ou a cotação USDT/BRL mudam.
 */
let executedMemo = { list: null, asset: null, usdtBrl: null, value: [] };
export function executedOrdersOnChart(asset) {
  const list = myOrdersList();
  if (!list || !asset) return [];
  const usdtBrl = state.usdtBrlPrice;
  const m = executedMemo;
  if (m.list === list && m.asset === asset && m.usdtBrl === usdtBrl) return m.value;
  const value = [];
  for (const o of list) {
    if (o.baseAsset !== asset || !(o.qty > 0)) continue;
    const total = executedTotalOnChart(asset, o, usdtBrl);
    if (!(total > 0)) continue;
    value.push({ time: o.time, side: o.side, qty: o.qty, price: total / o.qty });
  }
  executedMemo = { list, asset, usdtBrl, value };
  return value;
}

/**
 * Encaixa cada ordem da moeda na vela/ponto do gráfico em que ela aconteceu.
 * Retorna { buys, sells, totals }, cada item de buys/sells = { idx (índice da vela), y (preço na cotação do
 * gráfico), order }; totals = valores em USDT de todas as ordens da moeda, inclusive as fora do período
 * carregado (referência do tamanho das bolinhas, ver markerSizeScale). until (ms): só ordens antes desse instante (replay).
 */
export function ordersOnChart(points, asset, interval, until = Infinity) {
  const list = myOrdersList();
  if (!list || !points.length) return { buys: [], sells: [], totals: [] };
  const buys = [];
  const sells = [];
  const totals = [];
  const first = points[0].time;
  const step = points.length > 1 ? points[1].time - points[0].time : 0;
  // velas de semanas e meses: o fim de calendário (a duração da primeira pode ser menor que a da última)
  const last = gridEnd(points.at(-1).time, interval) ?? points.at(-1).time + step;

  for (const o of list) {
    if (o.baseAsset !== asset || !o.qty) continue;
    if (o.totalUSDT > 0) totals.push(o.totalUSDT);
    if (o.time < first || o.time > last || o.time >= until) continue;
    // sem valor na cotação do gráfico (sem cotação) não há preço para posicionar o marcador
    const total = executedTotalOnChart(asset, o, state.usdtBrlPrice);
    if (total == null) continue;
    // busca binária: última vela com time <= o.time
    let lo = 0;
    let hi = points.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (points[mid].time <= o.time) lo = mid;
      else hi = mid - 1;
    }
    (o.side === "BUY" ? buys : sells).push({ idx: lo, y: total / o.qty, order: o });
  }
  return { buys, sells, totals };
}
