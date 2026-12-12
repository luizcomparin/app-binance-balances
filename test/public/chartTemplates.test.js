// Templates do gráfico de preço (public/components/price-chart/chartTemplates.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addDefaultWatchlist,
  applyPrefs,
  DEFAULT_TEMPLATE_PREFS,
  isTemplateKey,
  normalizeStore,
  parseImport,
  samePrefs,
  seedDefaultTemplate,
  snapshotPrefs,
  templateForAccount,
  toggleAccount,
} from "../../public/components/price-chart/chartTemplates.js";
import { uniqueName } from "../../public/components/price-chart/uniqueName.js";

// localStorage de mentira (mesma interface usada pelo módulo)
function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    dump: () => Object.fromEntries(m),
  };
}

test("isTemplateKey: entra pelo prefixo do gráfico, fora as exclusões", () => {
  assert.ok(isTemplateKey("priceChartInterval"));
  assert.ok(isTemplateKey("priceChartRsi"));
  assert.ok(isTemplateKey("price-chart-drawings"));
  assert.ok(isTemplateKey("priceChartCamadaNovaQualquer")); // camada futura entra sozinha
  assert.ok(!isTemplateKey("priceChartAsset"));
  assert.ok(!isTemplateKey("priceChartTemplates"));
  assert.ok(!isTemplateKey("priceChartWatchlistOrder"));
  assert.ok(!isTemplateKey("priceChartOrdersTab"));
  assert.ok(!isTemplateKey("price-chart-draw-toolbar"));
  assert.ok(!isTemplateKey("priceChartDrawingStyles")); // estilos de desenho: globais
  assert.ok(!isTemplateKey("balances-simple-view"));
  assert.ok(!isTemplateKey("pnlChartSort"));
});

test("template Padrão: todas as chaves são aplicáveis e substituem as atuais", () => {
  const s = fakeStorage({ priceChartMode: "line", priceChartMacdPane: "1", priceChartAsset: "ETH" });
  applyPrefs(s, DEFAULT_TEMPLATE_PREFS);
  assert.deepEqual(s.dump(), { priceChartAsset: "ETH", ...DEFAULT_TEMPLATE_PREFS });
  assert.deepEqual(
    JSON.parse(DEFAULT_TEMPLATE_PREFS.priceChartIndicators).map((m) => [m.type, m.period, m.color, m.opacity]),
    [["EMA", 20, "#ff1f1f", 0.7], ["EMA", 50, "#ff7b00", 1], ["EMA", 200, "#ffdd00", 1]]
  );
});

test("seedDefaultTemplate: só num navegador sem configurações do gráfico nem templates", () => {
  const s = fakeStorage({ priceChartAsset: "ETH", pnlChartSort: "usdt" });
  assert.equal(seedDefaultTemplate(s), true);
  assert.deepEqual(snapshotPrefs(s), DEFAULT_TEMPLATE_PREFS);
  assert.equal(s.getItem("priceChartAsset"), "ETH");
  const store = normalizeStore(JSON.parse(s.getItem("priceChartTemplates")));
  assert.equal(store.active, "default");
  assert.equal(store.baselinePending, true);
  assert.equal(seedDefaultTemplate(s), false); // segunda carga: não mexe

  for (const init of [{ priceChartInterval: "4h" }, { priceChartTemplates: '{"active":null,"list":[]}' }]) {
    const used = fakeStorage(init);
    assert.equal(seedDefaultTemplate(used), false);
    assert.deepEqual(used.dump(), init);
  }
});

test("snapshotPrefs: só as chaves do gráfico", () => {
  const s = fakeStorage({
    priceChartInterval: "4h",
    "price-chart-drawings": '{"BTC":[]}',
    priceChartAsset: "BTC",
    pnlChartSort: "usdt",
  });
  assert.deepEqual(snapshotPrefs(s), { priceChartInterval: "4h", "price-chart-drawings": '{"BTC":[]}' });
});

test("applyPrefs: troca as chaves do gráfico e apaga as que o template não tem", () => {
  const s = fakeStorage({
    priceChartInterval: "4h",
    priceChartRsiPane: "1",
    priceChartAsset: "ETH",
    priceChartWatchlistOrder: '["BTC"]',
    pnlChartSort: "pctDesc",
  });
  applyPrefs(s, { priceChartInterval: "1w", priceChartAsset: "XRP", lixo: "x", priceChartMode: 3 });
  assert.deepEqual(s.dump(), {
    priceChartInterval: "1w",
    priceChartAsset: "ETH", // moeda não vem das prefs
    priceChartWatchlistOrder: '["BTC"]',
    pnlChartSort: "pctDesc",
  });
});

test("applyPrefs com {} = configurações de fábrica (template Padrão)", () => {
  const s = fakeStorage({ priceChartInterval: "4h", "price-chart-drawings": "{}", priceChartAsset: "BTC" });
  applyPrefs(s, {});
  assert.deepEqual(s.dump(), { priceChartAsset: "BTC" });
});

test("samePrefs: ignora a ordem das chaves", () => {
  assert.ok(samePrefs({ a: "1", b: "2" }, { b: "2", a: "1" }));
  assert.ok(!samePrefs({ a: "1" }, { a: "2" }));
  assert.ok(!samePrefs({ a: "1" }, { a: "1", b: "2" }));
  assert.ok(samePrefs({}, null));
});

test("normalizeStore: tolera lixo e descarta ativo inexistente", () => {
  assert.deepEqual(normalizeStore(null), { active: null, baseline: null, baselinePending: false, list: [] });
  const s = normalizeStore({
    active: "zzz",
    list: [{ id: "a", name: " Swing ", prefs: { priceChartInterval: "1d", priceChartAsset: "BTC", x: "1" } }, { name: "" }, 5],
  });
  assert.equal(s.active, null);
  assert.equal(s.list.length, 1);
  assert.equal(s.list[0].name, "Swing");
  assert.equal(s.list[0].asset, null);
  assert.deepEqual(s.list[0].prefs, { priceChartInterval: "1d" });
  assert.equal(normalizeStore({ active: "default", baselinePending: true }).active, "default");
});

test("uniqueName: numera nomes repetidos e reserva Padrão", () => {
  const list = [{ id: "1", name: "Swing" }, { id: "2", name: "Swing (2)" }];
  assert.equal(uniqueName("Swing", list), "Swing (3)");
  assert.equal(uniqueName("swing", list, "1"), "swing"); // renomear o próprio
  assert.equal(uniqueName("Padrão", []), "Padrão (2)");
  assert.equal(uniqueName("  ", []), "Layout");
});

test("parseImport: arquivo exportado, ids novos e nomes sem colisão", () => {
  const file = JSON.stringify({
    templates: [
      { id: "x", name: "Swing", asset: "BTC", prefs: { priceChartInterval: "1w" } },
      { id: "y", name: "Swing", prefs: {} },
      { nome: "inválido" },
    ],
  });
  const out = parseImport(file, [{ id: "1", name: "Swing" }]);
  assert.deepEqual(out.map((t) => t.name), ["Swing (2)", "Swing (3)"]);
  assert.equal(out[0].asset, "BTC");
  assert.notEqual(out[0].id, "x");
  assert.throws(() => parseImport("não é json", []));
});

test("addDefaultWatchlist: quem já usa o Padrão ganha a lista uma vez, sem ficar modificado", () => {
  const key = "priceChartWatchlistAssets";
  const { [key]: list, ...oldPrefs } = DEFAULT_TEMPLATE_PREFS;
  const oldStore = (active, baseline) => JSON.stringify({ active, baseline, baselinePending: false, list: [] });

  const s = fakeStorage({ ...oldPrefs, priceChartTemplates: oldStore("default", oldPrefs) });
  assert.equal(addDefaultWatchlist(s), true);
  assert.equal(s.getItem(key), list);
  assert.ok(samePrefs(snapshotPrefs(s), JSON.parse(s.getItem("priceChartTemplates")).baseline));
  // a lista da pessoa não é sobrescrita nas próximas cargas
  s.setItem(key, '{"added":[],"hidden":["BTC"]}');
  assert.equal(addDefaultWatchlist(s), false);
  assert.equal(s.getItem(key), '{"added":[],"hidden":["BTC"]}');

  // outro layout ativo, nenhum, ou nada salvo: não mexe
  for (const init of [{ priceChartTemplates: oldStore("abc", {}) }, { priceChartTemplates: oldStore(null, null) }, {}]) {
    const other = fakeStorage(init);
    assert.equal(addDefaultWatchlist(other), false);
    assert.deepEqual(other.dump(), init);
  }
});

test("layout fixado na conta: um por conta, um layout pode ficar nas duas", () => {
  let { list } = normalizeStore({ list: [{ id: "a", name: "A" }, { id: "b", name: "B" }] });
  assert.equal(templateForAccount(list, "main"), null); // layouts antigos, sem o campo
  list = toggleAccount(list, "a", "trade");
  list = toggleAccount(list, "a", "main");
  assert.deepEqual(list.map((t) => t.accounts), [["main", "trade"], []]);
  list = toggleAccount(list, "b", "trade"); // toma o lugar do A só na Trade
  assert.deepEqual(list.map((t) => t.accounts), [["main"], ["trade"]]);
  assert.equal(templateForAccount(list, "trade").id, "b");
  list = toggleAccount(list, "b", "trade"); // solta
  assert.equal(templateForAccount(list, "trade"), null);
});

test("layout fixado na conta: descarta conta desconhecida ou repetida e respeita as já fixadas ao importar", () => {
  const { list } = normalizeStore({
    list: [{ id: "a", name: "A", accounts: ["main", "xyz"] }, { id: "b", name: "B", accounts: ["main"] }, { id: "c", name: "C", accounts: "trade" }],
  });
  assert.deepEqual(list.map((t) => t.accounts), [["main"], [], []]);
  const added = parseImport({ templates: [{ name: "D", accounts: ["main", "trade"] }, { name: "E", accounts: ["trade"] }] }, list);
  assert.deepEqual(added.map((t) => t.accounts), [["trade"], []]);
});
