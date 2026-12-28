// Ativos do Yahoo Finance no gráfico de preço: id "Y:<símbolo>", velas disponíveis e registro de metadados
// (public/components/price-chart/yahooAsset.js), e a cotação/título deles (chartQuote.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  YAHOO_CHART_INTERVALS,
  YAHOO_META_LIMIT,
  YAHOO_META_STORAGE_KEY,
  assetLabel,
  currencyIn,
  hasVolume,
  isYahooAsset,
  isYahooInterval,
  loadYahooMeta,
  nearestYahooInterval,
  normalizeYahooMeta,
  parseYahooMeta,
  rememberYahooMeta,
  withYahooMeta,
  yahooChange,
  yahooCurrency,
  yahooSymbol,
  yahooTypeLabel,
} from "../../public/components/price-chart/yahooAsset.js";
import { pairLabel, quoteOf } from "../../public/components/price-chart/chartQuote.js";
import { INTERVAL_MS } from "../../public/components/price-chart/timeframe.js";
import { isTemplateKey } from "../../public/components/price-chart/chartTemplates.js";

test("isYahooAsset / yahooSymbol / assetLabel: só ids Y:<símbolo> válidos, como no server", () => {
  for (const id of ["Y:MSTR", "Y:PETR4.SA", "Y:^GSPC", "Y:GC=F", "Y:USDBRL=X", "Y:BRK-B"]) assert.ok(isYahooAsset(id), id);
  for (const id of ["MSTR", "BTC", "Y:", "Y:mstr", "Y:../x", "Y:A B", 'Y:"x"', "Y:<b>", `Y:${"A".repeat(21)}`, null, undefined, 5]) {
    assert.equal(isYahooAsset(id), false, String(id));
  }
  assert.equal(yahooSymbol("Y:^GSPC"), "^GSPC");
  assert.equal(yahooSymbol("BTC"), null);
  assert.equal(assetLabel("Y:PETR4.SA"), "PETR4.SA");
  assert.equal(assetLabel("BTC"), "BTC");
});

test("isYahooInterval: só as 9 velas que o Yahoo dá prontas", () => {
  assert.deepEqual(YAHOO_CHART_INTERVALS, ["1m", "5m", "15m", "30m", "1h", "4h", "1d", "1w", "2w", "3w", "1M", "2M", "3M", "6M", "12M"]);
  for (const i of ["1s", "3m", "2h", "6h", "8h", "12h", "3d"]) assert.equal(isYahooInterval(i), false, i);
});

test("nearestYahooInterval: vela do Yahoo fica; as outras vão para a mais próxima (empate: a menor)", () => {
  for (const i of YAHOO_CHART_INTERVALS) assert.equal(nearestYahooInterval(i), i);
  assert.equal(nearestYahooInterval("1s"), "1m");
  assert.equal(nearestYahooInterval("3m"), "5m");
  assert.equal(nearestYahooInterval("2h"), "1h"); // 1h e 4h a 2× de distância
  assert.equal(nearestYahooInterval("6h"), "4h");
  assert.equal(nearestYahooInterval("8h"), "4h");
  assert.equal(nearestYahooInterval("12h"), "1d");
  assert.equal(nearestYahooInterval("3d"), "1w");
  assert.equal(nearestYahooInterval("xyz"), "1d");
  // toda vela do app tem uma correspondente
  for (const i of Object.keys(INTERVAL_MS)) assert.ok(isYahooInterval(nearestYahooInterval(i)), i);
});

test("normalizeYahooMeta / parseYahooMeta: só campos e ids válidos; JSON quebrado vira registro vazio", () => {
  assert.deepEqual(normalizeYahooMeta({ currency: "BRL", name: "  Petrobras PN ", type: "EQUITY" }), {
    currency: "BRL",
    name: "Petrobras PN",
    type: "EQUITY",
  });
  assert.deepEqual(normalizeYahooMeta({ currency: "GBp" }), { currency: "GBp", name: null, type: null }); // pence
  assert.equal(normalizeYahooMeta({ currency: "dólar", name: "", type: 3 }), null);
  assert.equal(normalizeYahooMeta(null), null);
  assert.equal(normalizeYahooMeta({ name: "x".repeat(300) }).name.length, 100);

  assert.deepEqual(parseYahooMeta("{quebrado"), {});
  assert.deepEqual(parseYahooMeta(null), {});
  assert.deepEqual(parseYahooMeta("[1,2]"), {});
  assert.deepEqual(
    parseYahooMeta(JSON.stringify({ "Y:MSTR": { currency: "USD" }, BTC: { currency: "USD" }, "Y:X": { currency: "?" } })),
    { "Y:MSTR": { currency: "USD", name: null, type: null } }
  );
});

test("withYahooMeta: junta com o que já havia, devolve o mesmo objeto sem mudança e respeita o limite", () => {
  const a = withYahooMeta({}, "Y:PETR4.SA", { currency: "BRL", name: "Petrobras" });
  assert.deepEqual(a, { "Y:PETR4.SA": { currency: "BRL", name: "Petrobras", type: null } });
  const b = withYahooMeta(a, "Y:PETR4.SA", { type: "EQUITY" }); // campos ausentes ficam
  assert.deepEqual(b["Y:PETR4.SA"], { currency: "BRL", name: "Petrobras", type: "EQUITY" });
  assert.equal(withYahooMeta(b, "Y:PETR4.SA", { currency: "BRL" }), b); // nada mudou
  assert.equal(withYahooMeta(b, "BTC", { currency: "USD" }), b); // id inválido
  assert.equal(withYahooMeta(b, "Y:MSTR", {}), b); // nada válido

  let reg = {};
  for (let i = 0; i < YAHOO_META_LIMIT + 5; i++) reg = withYahooMeta(reg, `Y:A${i}`, { currency: "USD" });
  const ids = Object.keys(reg);
  assert.equal(ids.length, YAHOO_META_LIMIT);
  assert.equal(ids[0], "Y:A5"); // os mais antigos saíram
  assert.equal(ids.at(-1), `Y:A${YAHOO_META_LIMIT + 4}`);
});

test("currencyIn: moeda do registro, USD se o ativo ainda não está lá", () => {
  assert.equal(currencyIn({ "Y:PETR4.SA": { currency: "BRL" } }, "Y:PETR4.SA"), "BRL");
  assert.equal(currencyIn({}, "Y:MSTR"), "USD");
  assert.equal(currencyIn(null, "Y:MSTR"), "USD");
});

test("quoteOf / pairLabel: ativo do Yahoo na moeda do registro e sem o prefixo; Binance sem mudança", () => {
  // sem localStorage (node), o registro fica em memória
  assert.deepEqual(loadYahooMeta(), {});
  assert.equal(quoteOf("Y:VALE3.SA"), "USD"); // ainda desconhecido
  assert.equal(rememberYahooMeta("Y:VALE3.SA", { currency: "BRL", name: "Vale", type: "EQUITY" }), true);
  assert.equal(rememberYahooMeta("Y:VALE3.SA", { currency: "BRL" }), false); // nada mudou
  assert.equal(yahooCurrency("Y:VALE3.SA"), "BRL");
  assert.equal(quoteOf("Y:VALE3.SA"), "BRL");
  assert.equal(pairLabel("Y:VALE3.SA", " / "), "VALE3.SA / BRL");
  assert.equal(pairLabel("Y:MSTR", " / "), "MSTR / USD");
  assert.equal(quoteOf("BTC"), "USDT");
  assert.equal(quoteOf("USDT"), "BRL");
  assert.equal(pairLabel("ETH"), "ETH/USDT");
});

test("registro de metadados fica fora dos layouts (é cache, não preferência)", () => {
  assert.equal(YAHOO_META_STORAGE_KEY, "priceChartYahooMeta");
  assert.equal(isTemplateKey(YAHOO_META_STORAGE_KEY), false);
});

test("yahooChange: variação sobre a vela anterior (1d/1w/1M) ou o fechamento do dia anterior (intraday)", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const H = 60 * 60 * 1000;
  const daily = [{ time: 0, close: 100 }, { time: DAY, close: 110 }];
  assert.deepEqual(yahooChange(daily, "1d"), { pct: 10.000000000000009, label: "no dia", ref: 100 });
  assert.equal(yahooChange(daily, "1w").label, "na semana");
  assert.equal(yahooChange(daily, "1M").label, "no mês");
  // intraday: a referência é a última vela do dia anterior, não a vela anterior
  const hourly = [
    { time: 2 * DAY + 14 * H, close: 50 },
    { time: 2 * DAY + 20 * H, close: 40 },
    { time: 3 * DAY + 14 * H, close: 42 },
    { time: 3 * DAY + 15 * H, close: 44 },
  ];
  const c = yahooChange(hourly, "1h");
  assert.equal(c.ref, 40);
  assert.equal(c.label, "no dia");
  assert.ok(Math.abs(c.pct - 10) < 1e-9);
  // velas antes de 1970 (time negativo)
  assert.equal(yahooChange([{ time: -2 * DAY + H, close: 10 }, { time: -DAY + H, close: 20 }], "15m").ref, 10);
  assert.equal(yahooChange([{ time: 0, close: 1 }], "1d"), null, "sem referência");
  assert.equal(yahooChange([{ time: DAY, close: 1 }, { time: DAY + H, close: 2 }], "1h"), null, "só um dia carregado");
  assert.equal(yahooChange([], "1d"), null);
});

test("hasVolume: índices e câmbio do Yahoo vêm com volume 0", () => {
  assert.equal(hasVolume([{ volume: 0 }, { volume: 0 }]), false);
  assert.equal(hasVolume([{ volume: 0 }, { volume: 5 }]), true);
  assert.equal(hasVolume(null), false);
});

test("yahooTypeLabel: tipo do Yahoo em PT-BR; desconhecido volta como veio", () => {
  assert.equal(yahooTypeLabel("EQUITY"), "Ação");
  assert.equal(yahooTypeLabel("INDEX"), "Índice");
  assert.equal(yahooTypeLabel("CURRENCY"), "Câmbio");
  assert.equal(yahooTypeLabel("WARRANT"), "WARRANT");
  assert.equal(yahooTypeLabel(null), "");
});
