// Moedas da lista do gráfico: adicionadas, excluídas, ordem e busca (public/components/price-chart/watchlistStore.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildWatchlist,
  buildYahooWatchlist,
  filterWatchlist,
  MAX_ADDED,
  MAX_YAHOO,
  mergeOrder,
  parseWatchlistAssets,
  searchCatalog,
  WATCHLIST_ASSETS_KEY,
  withAdded,
  withRemoved,
} from "../../public/components/price-chart/watchlistStore.js";
import { DEFAULT_TEMPLATE_PREFS, isTemplateKey } from "../../public/components/price-chart/chartTemplates.js";

const held = (asset, totalUSDT) => ({ asset, totalUSDT, pct: 1, priceUSDT: 10, change24hPct: 1 });
const names = (list) => list.map((a) => a.asset);

test("a lista entra nos layouts, e o Padrão traz as 7 moedas", () => {
  assert.ok(isTemplateKey(WATCHLIST_ASSETS_KEY));
  assert.deepEqual(parseWatchlistAssets(DEFAULT_TEMPLATE_PREFS[WATCHLIST_ASSETS_KEY]), {
    added: ["BTC", "XRP", "ETH", "SOL", "LTC", "BNB", "USDT"],
    hidden: [],
    yahoo: [],
  });
});

test("parseWatchlistAssets: tolera lixo, repetição e limite; excluída vence", () => {
  const empty = { added: [], hidden: [], yahoo: [] };
  for (const raw of [null, "", "{", "5", "[]", '{"added":"BTC"}']) assert.deepEqual(parseWatchlistAssets(raw), empty);
  assert.deepEqual(parseWatchlistAssets('{"added":["SOL","SOL",3,"<b>","XRP"],"hidden":["XRP","\\"><img","币安人生"]}'), {
    added: ["SOL"],
    hidden: ["XRP", "币安人生"],
    yahoo: [],
  });
  const many = JSON.stringify({ added: Array.from({ length: 80 }, (_, i) => `C${i}`) });
  assert.equal(parseWatchlistAssets(many).added.length, MAX_ADDED);
});

test("adicionar e excluir", () => {
  let s = withAdded({ added: [], hidden: [] }, "SOL");
  assert.deepEqual(s, { added: ["SOL"], hidden: [] });
  assert.deepEqual(withAdded(s, "SOL"), s);
  s = withRemoved(s, "SOL");
  assert.deepEqual(s, { added: [], hidden: ["SOL"] });
  assert.deepEqual(withRemoved(s, "SOL"), s);
  assert.deepEqual(withAdded(s, "SOL"), { added: ["SOL"], hidden: [] });
  // nome que o gráfico não abre: só volta a aparecer pela carteira
  assert.deepEqual(withAdded({ added: [], hidden: ["币安人生"] }, "币安人生"), { added: [], hidden: [] });
  const full = { added: Array.from({ length: MAX_ADDED }, (_, i) => `C${i}`), hidden: [] };
  assert.equal(withAdded(full, "SOL"), null);
  assert.deepEqual(withAdded(full, "C1"), full);
});

test("buildWatchlist: carteira por valor, depois as adicionadas, sem duplicar nem mostrar excluídas", () => {
  const wallet = [held("ADA", 5), held("BTC", 100), held("DOGE", 50)];
  const quotes = new Map([["SOL", { price: 58, change24hPct: 2 }]]);
  const list = buildWatchlist({ wallet, added: ["SOL", "BTC", "LTC"], hidden: ["DOGE"], order: [], quotes });
  assert.deepEqual(names(list), ["BTC", "ADA", "SOL", "LTC"]);
  assert.equal(list[0], wallet[1]); // com saldo: o item da carteira
  assert.deepEqual(list[2], { asset: "SOL", priceUSDT: 58, change24hPct: 2, inWallet: false });
  assert.equal(list[3].priceUSDT, null); // sem cotação ainda: aparece assim mesmo
  assert.deepEqual(names(wallet), ["ADA", "BTC", "DOGE"]); // a entrada não é alterada
});

test("buildWatchlist: ordem salva primeiro; sem carteira, só as adicionadas", () => {
  const base = { wallet: [held("BTC", 100), held("ADA", 5)], added: ["SOL"], hidden: [], quotes: new Map() };
  assert.deepEqual(names(buildWatchlist({ ...base, order: ["SOL", "SUMIU", "ADA"] })), ["SOL", "ADA", "BTC"]);
  assert.deepEqual(names(buildWatchlist({ ...base, wallet: [], order: [] })), ["SOL"]);
});

test("mergeOrder: guarda o lugar das moedas que só existem em outro layout", () => {
  assert.deepEqual(mergeOrder(["A", "X", "B", "C"], ["C", "A", "B"]), ["C", "A", "X", "B"]);
  assert.deepEqual(mergeOrder(["X", "Y", "A"], ["A", "B"]), ["X", "Y", "A", "B"]);
  assert.deepEqual(mergeOrder([], ["A", "B"]), ["A", "B"]);
});

test("searchCatalog: igual, começa com, contém; par e BRL também", () => {
  const cat = ["USDT", "BTC", "SOLV", "SOL", "RESOLV", "ETH"].map((asset) => ({ asset }));
  assert.deepEqual(names(searchCatalog(cat, " sol")), ["SOL", "SOLV", "RESOLV"]);
  assert.deepEqual(names(searchCatalog(cat, "SOL/USDT")), ["SOL"]);
  assert.deepEqual(names(searchCatalog(cat, "brl")), ["USDT"]);
  assert.deepEqual(names(searchCatalog(cat, "", 2)), ["USDT", "BTC"]);
  assert.deepEqual(searchCatalog(cat, "zzz"), []);
});

test("filterWatchlist: contém a sigla, na ordem da lista; par e BRL também", () => {
  const list = ["BTC", "SOL", "USDT", "SOLV", "ETH"].map((asset) => ({ asset }));
  assert.deepEqual(names(filterWatchlist(list, " sol")), ["SOL", "SOLV"]);
  assert.deepEqual(names(filterWatchlist(list, "ol")), ["SOL", "SOLV"]);
  assert.deepEqual(names(filterWatchlist(list, "sol/usdt")), ["SOL"]);
  assert.deepEqual(names(filterWatchlist(list, "brl")), ["USDT"]);
  assert.deepEqual(names(filterWatchlist(list, "")), ["BTC", "SOL", "USDT", "SOLV", "ETH"]);
  assert.deepEqual(filterWatchlist(list, "zzz"), []);
});

test("parseWatchlistAssets: ativos do Yahoo no campo yahoo, só ids Y:<símbolo> válidos, sem repetir, até 50", () => {
  const raw = JSON.stringify({ added: ["BTC", "Y:MSTR"], hidden: [], yahoo: ["Y:MSTR", "Y:MSTR", "MSTR", "Y:mstr", "Y:../x", 3, "Y:PETR4.SA", "Y:^GSPC"] });
  assert.deepEqual(parseWatchlistAssets(raw), { added: ["BTC"], hidden: [], yahoo: ["Y:MSTR", "Y:PETR4.SA", "Y:^GSPC"] });
  const many = JSON.stringify({ yahoo: Array.from({ length: 80 }, (_, i) => `Y:A${i}`) });
  assert.equal(parseWatchlistAssets(many).yahoo.length, MAX_YAHOO);
});

test("adicionar e excluir ativo do Yahoo: só mexe em yahoo, com limite próprio; Binance continua igual", () => {
  const base = { added: ["BTC"], hidden: ["DOGE"], yahoo: [] };
  let s = withAdded(base, "Y:MSTR");
  assert.deepEqual(s, { added: ["BTC"], hidden: ["DOGE"], yahoo: ["Y:MSTR"] });
  assert.equal(withAdded(s, "Y:MSTR"), s);
  assert.deepEqual(withAdded(s, "SOL"), { added: ["BTC", "SOL"], hidden: ["DOGE"], yahoo: ["Y:MSTR"] }); // yahoo preservado
  assert.deepEqual(withRemoved(s, "BTC"), { added: [], hidden: ["DOGE", "BTC"], yahoo: ["Y:MSTR"] });
  s = withRemoved(s, "Y:MSTR");
  assert.deepEqual(s, base); // não vai para as excluídas
  const full = { added: [], hidden: [], yahoo: Array.from({ length: MAX_YAHOO }, (_, i) => `Y:A${i}`) };
  assert.equal(withAdded(full, "Y:MSTR"), null);
  assert.ok(withAdded(full, "SOL")); // o limite da Binance é outro
  assert.deepEqual(withAdded({ added: [], hidden: [] }, "Y:MSTR"), { added: [], hidden: [], yahoo: ["Y:MSTR"] }); // salvo antigo, sem yahoo
});

test("buildYahooWatchlist: ordem salva primeiro, novos no fim; cotação ou preço null", () => {
  const quotes = new Map([["Y:MSTR", { price: 65.9, change24hPct: 7.3 }]]);
  const list = buildYahooWatchlist({ yahoo: ["Y:MSTR", "Y:PETR4.SA", "Y:^GSPC"], order: ["BTC", "Y:^GSPC", "Y:SUMIU", "Y:MSTR"], quotes });
  assert.deepEqual(names(list), ["Y:^GSPC", "Y:MSTR", "Y:PETR4.SA"]);
  assert.deepEqual(list[1], { asset: "Y:MSTR", priceUSDT: 65.9, change24hPct: 7.3, inWallet: false });
  assert.equal(list[0].priceUSDT, null);
  assert.deepEqual(buildYahooWatchlist({ order: [], quotes }), []);
});

test("filterWatchlist: ativo do Yahoo pelo símbolo sem o prefixo (e o par na moeda nativa)", () => {
  const list = ["Y:MSTR", "Y:PETR4.SA", "Y:^GSPC", "Y:GC=F"].map((asset) => ({ asset }));
  assert.deepEqual(names(filterWatchlist(list, "petr")), ["Y:PETR4.SA"]);
  assert.deepEqual(names(filterWatchlist(list, "^gs")), ["Y:^GSPC"]);
  assert.deepEqual(names(filterWatchlist(list, "mstr/usd")), ["Y:MSTR"]);
  assert.deepEqual(filterWatchlist(list, "y:"), []); // o prefixo não conta
});

test("a aba da lista (Binance Spot | Yahoo) não entra nos layouts", () => {
  assert.equal(isTemplateKey("priceChartWatchlistTab"), false);
});
