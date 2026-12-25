// Moedas da lista do gráfico de preço: as da carteira entram sozinhas; aqui ficam as adicionadas pela pessoa e as
// excluídas (chave priceChartWatchlistAssets, que entra nos layouts) e as cotações das que não estão na carteira.
// Estas NÃO entram em state.currentAssets: saldos, cards, gráficos de distribuição e simulações não mudam.
// A aba Yahoo da lista guarda os ativos do Yahoo Finance ("Y:MSTR") no campo `yahoo` da mesma chave; as cotações
// deles vêm de /yahoo/quotes (a lista pede a cada 60 s), nunca do /live.
import { fetchMarketAssets, fetchYahooQuotes } from "../../api/binance.js";
import { setLiveWatch } from "../../core/live.js";
import { pairLabel } from "./chartQuote.js";
import { assetLabel, isYahooAsset, rememberYahooMeta } from "./yahooAsset.js";

export const WATCHLIST_ASSETS_KEY = "priceChartWatchlistAssets"; // { added: [moeda], hidden: [moeda], yahoo: ["Y:…"] }
export const MAX_ADDED = 50; // mesmo limite do server (MAX_WATCH em server/lib/marketAssets.js)
export const MAX_YAHOO = 50; // mesmo limite do server (MAX_QUOTE_IDS em server/lib/yahoo.js)
const CATALOG_MIN_GAP_MS = 5000; // boot: a carteira chega logo depois da primeira busca

// moeda que o gráfico abre (a mesma regra do :asset no server)
const CHART_ASSET = /^[A-Z0-9]{1,20}$/;
// a carteira pode ter moeda com outros caracteres no nome: dá para excluir, mas não para adicionar
const ANY_ASSET = /^[^\s<>"'&]{1,20}$/;

// ---------------------------------------------------------------------------
// funções puras
// ---------------------------------------------------------------------------

/** Conteúdo salvo (texto JSON) → { added, hidden, yahoo }, tolerante a lixo; excluída vence adicionada */
export function parseWatchlistAssets(raw) {
  let data = null;
  try {
    data = JSON.parse(raw || "null");
  } catch {
    // JSON quebrado: lista só da carteira
  }
  const clean = (list, regex) => [...new Set((Array.isArray(list) ? list : []).filter((a) => typeof a === "string" && regex.test(a)))];
  const hidden = clean(data?.hidden, ANY_ASSET);
  const added = clean(data?.added, CHART_ASSET).filter((a) => !hidden.includes(a)).slice(0, MAX_ADDED);
  const yahoo = [...new Set((Array.isArray(data?.yahoo) ? data.yahoo : []).filter(isYahooAsset))].slice(0, MAX_YAHOO);
  return { added, hidden, yahoo };
}

/**
 * Adicionar `asset`: sai das excluídas e entra nas adicionadas (ativo do Yahoo: entra em `yahoo`, com limite
 * próprio). null se o limite já foi atingido
 */
export function withAdded(choices, asset) {
  if (isYahooAsset(asset)) {
    const yahoo = choices.yahoo ?? [];
    if (yahoo.includes(asset)) return choices;
    if (yahoo.length >= MAX_YAHOO) return null;
    return { ...choices, yahoo: [...yahoo, asset] };
  }
  const { added, hidden } = choices;
  const next = { ...choices, added, hidden: hidden.filter((a) => a !== asset) };
  if (added.includes(asset) || !CHART_ASSET.test(asset)) return next;
  if (added.length >= MAX_ADDED) return null;
  return { ...next, added: [...added, asset] };
}

/**
 * Excluir `asset`: fica fora mesmo que esteja (ou venha a entrar) na carteira, até ser adicionada de novo. Ativo do
 * Yahoo só sai de `yahoo` (não há carteira que o traga de volta)
 */
export function withRemoved(choices, asset) {
  if (isYahooAsset(asset)) return { ...choices, yahoo: (choices.yahoo ?? []).filter((a) => a !== asset) };
  const { added, hidden } = choices;
  return { ...choices, added: added.filter((a) => a !== asset), hidden: hidden.includes(asset) ? hidden : [...hidden, asset] };
}

/**
 * Itens da lista. wallet: itens da carteira ({ asset, priceUSDT, change24hPct, totalUSDT, pct... }); quotes:
 * Map moeda → { price, change24hPct }. Ordem: a salva; depois as da carteira por valor; depois as adicionadas.
 * Moeda fora da carteira vem com inWallet: false e, sem cotação, com preço null.
 */
export function buildWatchlist({ wallet, added, hidden, order, quotes }) {
  const held = wallet.filter((a) => !hidden.includes(a.asset)).sort((a, b) => b.totalUSDT - a.totalUSDT);
  const heldNames = new Set(held.map((a) => a.asset));
  const extra = added
    .filter((a) => !heldNames.has(a) && !hidden.includes(a))
    .map((asset) => {
      const q = quotes.get(asset);
      return { asset, priceUSDT: q?.price ?? null, change24hPct: q?.change24hPct ?? null, inWallet: false };
    });
  const all = [...held, ...extra];
  const byAsset = new Map(all.map((a) => [a.asset, a]));
  return [...order.filter((a) => byAsset.has(a)).map((a) => byAsset.get(a)), ...all.filter((a) => !order.includes(a.asset))];
}

/**
 * Itens da aba Yahoo: os ids de `yahoo` na ordem salva (os novos no fim, na ordem em que entraram), cada um com a
 * cotação de `quotes` (Map id → { price, change24hPct }) ou preço null enquanto não chega. Sempre inWallet: false.
 */
export function buildYahooWatchlist({ yahoo = [], order, quotes }) {
  const items = yahoo.map((asset) => {
    const q = quotes.get(asset);
    return { asset, priceUSDT: q?.price ?? null, change24hPct: q?.change24hPct ?? null, inWallet: false };
  });
  const byAsset = new Map(items.map((a) => [a.asset, a]));
  return [...order.filter((a) => byAsset.has(a)).map((a) => byAsset.get(a)), ...items.filter((a) => !order.includes(a.asset))];
}

/**
 * Ordem a salvar depois de arrastar: `visible` (a lista na tela, já na ordem nova) e as moedas da ordem antiga que não
 * estão nela (lista de outro layout), que seguem logo depois da vizinha de antes.
 */
export function mergeOrder(old, visible) {
  const out = [...visible];
  old.forEach((asset, i) => {
    if (out.includes(asset)) return;
    out.splice(i === 0 ? 0 : out.indexOf(old[i - 1]) + 1, 0, asset);
  });
  return out;
}

/**
 * Busca no catálogo (já ordenado por volume): sigla igual, depois as que começam com o termo, depois as que o contêm.
 * Aceita também o par ("SOL/USDT", "SOLUSDT"). O USDT (USDT/BRL) é encontrado por "BRL".
 */
export function searchCatalog(catalog, term, limit = 50) {
  const t = String(term).toUpperCase().replace(/[\s/]/g, "");
  if (!t) return catalog.slice(0, limit);
  const rank = ({ asset }) => {
    const pair = pairLabel(asset, "");
    if (asset === t || pair === t) return 0;
    if (asset.startsWith(t)) return 1;
    return asset.includes(t) || (asset === "USDT" && pair.includes(t)) ? 2 : -1;
  };
  const found = [[], [], []];
  for (const item of catalog) found[rank(item)]?.push(item);
  return found.flat().slice(0, limit);
}

/**
 * Filtro da barra de pesquisa da lista: as moedas da lista (`items`, com `asset`) cuja sigla contém o termo, na mesma
 * ordem. Aceita também o par ("SOL/USDT", "SOLUSDT"); o USDT (USDT/BRL) é encontrado por "BRL". Ativo do Yahoo é
 * procurado pelo símbolo sem o prefixo ("MSTR", "PETR4", "^GSPC"). Termo vazio: todas.
 */
export function filterWatchlist(items, term) {
  const t = String(term).toUpperCase().replace(/[\s/]/g, "");
  if (!t) return items;
  return items.filter(({ asset }) => {
    const pair = pairLabel(asset, "");
    return assetLabel(asset).includes(t) || pair.startsWith(t) || (asset === "USDT" && pair.includes(t));
  });
}

// ---------------------------------------------------------------------------
// estado (localStorage, cotações e catálogo)
// ---------------------------------------------------------------------------

function readAssets() {
  try {
    return parseWatchlistAssets(localStorage.getItem(WATCHLIST_ASSETS_KEY));
  } catch {
    return parseWatchlistAssets(null);
  }
}

let assets = readAssets();
let catalog = []; // [{ asset, price, change24hPct, volumeUSDT }], por volume
const quotes = new Map(); // moeda → { price, change24hPct }
let loading = null;
let loadedAt = 0;

export const watchlistChoices = () => assets;
export const watchlistQuotes = () => quotes;

function save(next) {
  assets = next;
  try {
    localStorage.setItem(WATCHLIST_ASSETS_KEY, JSON.stringify(assets));
  } catch {
    // sem armazenamento: vale só até recarregar
  }
  setLiveWatch(assets.added); // só as da Binance: id do Yahoo nunca vai para o /live
}

/** Adiciona a moeda (ou ativo do Yahoo) à lista; false se o limite de adicionadas foi atingido */
export function addToWatchlist(asset) {
  const next = withAdded(assets, asset);
  if (!next) return false;
  save(next);
  return true;
}

export function removeFromWatchlist(asset) {
  save(withRemoved(assets, asset));
}

/** Preços ao vivo (evento WATCH_QUOTES_UPDATED) */
export function applyWatchQuotes(update) {
  for (const [asset, quote] of Object.entries(update)) quotes.set(asset, quote);
}

/**
 * Cotações dos ativos da aba Yahoo (/yahoo/quotes, que guarda 60 s em cache): preço e variação do dia no `quotes`, e
 * moeda/nome no registro de metadados (a lista mostra "PETR4 BRL" antes de abrir o gráfico). Rejeita se falhar.
 */
export async function loadYahooQuotes() {
  const ids = assets.yahoo;
  if (!ids.length) return;
  const data = await fetchYahooQuotes(ids);
  for (const [id, { price, change24hPct, currency, name }] of Object.entries(data.quotes || {})) {
    quotes.set(id, { price, change24hPct });
    rememberYahooMeta(id, { currency, name });
  }
}

/** Catálogo para a busca: as moedas da Binance e, no fim, as excluídas que não estão nele (ex.: LDBTC, moeda sem par) */
export function watchlistCatalog() {
  const known = new Set(catalog.map((c) => c.asset));
  const rest = assets.hidden.filter((a) => !known.has(a)).map((asset) => ({ asset, price: null, change24hPct: null }));
  return [...catalog, ...rest];
}

/** Busca o catálogo, com os preços de agora. Rejeita se a busca falhar */
export function loadCatalog() {
  if (loading) return loading;
  if (Date.now() - loadedAt < CATALOG_MIN_GAP_MS) return Promise.resolve();
  loading = fetchMarketAssets()
    .then((data) => {
      catalog = data.assets;
      for (const { asset, price, change24hPct } of catalog) quotes.set(asset, { price, change24hPct });
      loadedAt = Date.now();
    })
    .finally(() => (loading = null));
  return loading;
}
