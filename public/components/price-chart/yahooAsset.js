// Ativos do Yahoo Finance no gráfico de preço (ações, ETFs, índices, futuros, câmbio). O id tem o prefixo "Y:"
// (ex.: "Y:MSTR", "Y:PETR4.SA", "Y:^GSPC"), que nunca aparece numa moeda da Binance: desenhos, caches e listas
// guardados por moeda não se misturam. A validação é a mesma do server (server/lib/yahoo.js).
//
// Registro de metadados por id ({ currency, name, type }): vem da resposta das velas, da busca e das cotações e fica
// em localStorage (priceChartYahooMeta), para o título e a lista mostrarem "PETR4 / BRL" antes de abrir o gráfico.
// As funções de leitura/escrita do registro são puras; só loadYahooMeta/rememberYahooMeta tocam o localStorage.
// (sem importar timeframe.js: ele depende de chartData.js, que depende de chartQuote.js, que depende deste arquivo)

const YAHOO_ID = /^Y:[A-Z0-9.^=-]{1,20}$/;
export const YAHOO_META_STORAGE_KEY = "priceChartYahooMeta";
// moeda quando o registro ainda não tem o ativo (a maioria dos ativos do Yahoo é cotada em dólar)
export const DEFAULT_YAHOO_CURRENCY = "USD";
// no máximo tantos ativos no registro (os mais antigos saem primeiro)
export const YAHOO_META_LIMIT = 200;

// Tamanhos de vela que o Yahoo dá prontos e os montados a partir deles (os outros dão 400 na rota /price-chart)
export const YAHOO_CHART_INTERVALS = ["1m", "5m", "15m", "30m", "1h", "4h", "1d", "1w", "2w", "3w", "1M", "2M", "3M", "6M", "12M"];

// duração de cada vela da Binance em minutos (mês ≈ 30 dias), só para achar a vela do Yahoo mais próxima
const INTERVAL_MINUTES = {
  "1s": 1 / 60, "1m": 1, "3m": 3, "5m": 5, "15m": 15, "30m": 30, "1h": 60, "2h": 120, "4h": 240, "6h": 360,
  "8h": 480, "12h": 720, "1d": 1440, "3d": 4320, "1w": 10080, "2w": 20160, "3w": 30240,
  "1M": 43200, "2M": 86400, "3M": 129600, "6M": 259200, "12M": 525600,
};

/** É um id de ativo do Yahoo ("Y:<símbolo>")? */
export const isYahooAsset = (id) => typeof id === "string" && YAHOO_ID.test(id);

/** Símbolo do Yahoo sem o prefixo ("Y:MSTR" → "MSTR"); null se não for id do Yahoo */
export const yahooSymbol = (id) => (isYahooAsset(id) ? id.slice(2) : null);

/** Nome para mostrar: sem o prefixo nos ativos do Yahoo; as moedas da Binance ficam como estão */
export const assetLabel = (id) => yahooSymbol(id) ?? id;

// Tipo do ativo (quoteType/instrumentType do Yahoo) em PT-BR, para a busca e o seletor
const TYPE_LABELS = { EQUITY: "Ação", ETF: "ETF", INDEX: "Índice", FUTURE: "Futuro", CURRENCY: "Câmbio", MUTUALFUND: "Fundo" };

/** "EQUITY" → "Ação"; tipo desconhecido volta como veio (null/vazio → "") */
export const yahooTypeLabel = (type) => TYPE_LABELS[type] ?? (typeof type === "string" ? type : "");

/** A vela existe para ativos do Yahoo? */
export const isYahooInterval = (interval) => YAHOO_CHART_INTERVALS.includes(interval);

/**
 * Vela do Yahoo mais próxima de `interval` (em proporção da duração; empate fica com a menor). Uma vela do Yahoo
 * volta igual; uma desconhecida vira o diário.
 */
export function nearestYahooInterval(interval) {
  if (isYahooInterval(interval)) return interval;
  const minutes = INTERVAL_MINUTES[interval];
  if (!minutes) return "1d";
  const distance = (i) => Math.abs(Math.log(INTERVAL_MINUTES[i] / minutes));
  return YAHOO_CHART_INTERVALS.reduce((best, i) => (distance(i) < distance(best) ? i : best));
}

// ---------------------------------------------------------------------------
// registro de metadados
// ---------------------------------------------------------------------------

const text = (v, max) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
// moeda do Yahoo: 3 letras (há "GBp", pence, em ações de Londres)
const currencyOf = (v) => (typeof v === "string" && /^[A-Za-z]{3}$/.test(v) ? v : null);

/** Metadados válidos de um ativo, ou null se não sobrar nada */
export function normalizeYahooMeta(data) {
  if (!data || typeof data !== "object") return null;
  const meta = { currency: currencyOf(data.currency), name: text(data.name, 100), type: text(data.type, 20) };
  return meta.currency || meta.name || meta.type ? meta : null;
}

/** Valor salvo (JSON) → registro { id: meta } só com ids e metadados válidos */
export function parseYahooMeta(raw) {
  let saved = null;
  try {
    saved = JSON.parse(raw);
  } catch {}
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
  const out = {};
  for (const [id, data] of Object.entries(saved)) {
    const meta = isYahooAsset(id) && normalizeYahooMeta(data);
    if (meta) out[id] = meta;
  }
  return out;
}

/**
 * Registro com os metadados de `id` atualizados (campos ausentes mantêm o valor anterior). Devolve o mesmo
 * objeto se nada mudou, para quem chama não gravar à toa. O ativo atualizado vai para o fim (o mais recente).
 */
export function withYahooMeta(registry, id, data) {
  const meta = isYahooAsset(id) && normalizeYahooMeta(data);
  if (!meta) return registry;
  const old = registry[id] || {};
  const merged = {
    currency: meta.currency ?? old.currency ?? null,
    name: meta.name ?? old.name ?? null,
    type: meta.type ?? old.type ?? null,
  };
  if (merged.currency === old.currency && merged.name === old.name && merged.type === old.type) return registry;
  const { [id]: _, ...rest } = registry;
  const ids = Object.keys(rest);
  const keep = ids.slice(Math.max(0, ids.length - (YAHOO_META_LIMIT - 1)));
  return { ...Object.fromEntries(keep.map((k) => [k, rest[k]])), [id]: merged };
}

/** Moeda de cotação de `id` no registro (padrão USD) */
export const currencyIn = (registry, id) => registry?.[id]?.currency || DEFAULT_YAHOO_CURRENCY;

// cópia em memória do registro (lida do localStorage na primeira vez)
let registry = null;

/** Registro atual (lido do localStorage uma vez; sem localStorage, começa vazio) */
export function loadYahooMeta() {
  if (registry) return registry;
  let raw = null;
  try {
    raw = localStorage.getItem(YAHOO_META_STORAGE_KEY);
  } catch {}
  registry = parseYahooMeta(raw);
  return registry;
}

/** Guarda os metadados de `id` (memória + localStorage). true se algo mudou */
export function rememberYahooMeta(id, data) {
  const current = loadYahooMeta();
  const next = withYahooMeta(current, id, data);
  if (next === current) return false;
  registry = next;
  try {
    localStorage.setItem(YAHOO_META_STORAGE_KEY, JSON.stringify(next));
  } catch {}
  return true;
}

/** Moeda de cotação do ativo do Yahoo `id` (a do registro; USD se ainda não se sabe) */
export const yahooCurrency = (id) => currencyIn(loadYahooMeta(), id);

// ---------------------------------------------------------------------------
// painel de informações e volume (E3)
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;
const LONG_CANDLES = {
  "1d": "no dia", "1w": "na semana", "2w": "em 2 semanas", "3w": "em 3 semanas", "1M": "no mês", "2M": "em 2 meses",
  "3M": "no trimestre", "6M": "no semestre", "12M": "no ano",
};

/**
 * Variação do último fechamento sobre a referência anterior: do diário para cima, a vela anterior; nas velas
 * intraday, a última vela de um dia (UTC) anterior ao da última vela (o fechamento do pregão anterior).
 * Devolve { pct, label: "no dia" | "na semana" | "no mês"… (LONG_CANDLES), ref } ou null sem referência.
 */
export function yahooChange(points, interval) {
  if (!points?.length) return null;
  const last = points.at(-1);
  let ref = null;
  if (LONG_CANDLES[interval]) ref = points.at(-2) ?? null;
  else {
    const dayStart = last.time - (((last.time % DAY_MS) + DAY_MS) % DAY_MS); // velas antes de 1970 têm time negativo
    ref = points.findLast((p) => p.time < dayStart) ?? null;
  }
  if (!(ref?.close > 0) || !(last.close > 0)) return null;
  return { pct: (last.close / ref.close - 1) * 100, label: LONG_CANDLES[interval] ?? "no dia", ref: ref.close };
}

/** As velas têm volume? (índices e câmbio do Yahoo vêm com volume 0 em todas) */
export const hasVolume = (points) => (points || []).some((p) => p.volume > 0);
