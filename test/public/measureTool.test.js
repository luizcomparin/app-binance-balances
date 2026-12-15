// Texto da régua de medição (public/components/price-chart/chart/measureTool.js), usado também pela
// ferramenta "Medição de preço" da barra de desenhos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MEASURE_DEFAULT, measureLabel, measureLines, normalizeMeasureStyle } from "../../public/components/price-chart/chart/measureTool.js";

const DAY = 24 * 3600 * 1000;
const pts = [1, 2, 3, 4, 5].map((v, i) => ({ time: i * DAY, volume: v * 1e9 }));

test("measureLines: alta entre duas velas soma o volume das velas cobertas", () => {
  const r = measureLines(pts, 1, 3, 100, 110, "1d");
  assert.equal(r.diff, 10);
  assert.equal(r.lines[0], "10,00 (10,00%)");
  assert.equal(r.lines[1], "2 barras, 2d");
  assert.equal(r.lines[2], "Vol 9,0B"); // velas 1..3: 2 + 3 + 4
});

test("measureLines: queda, sentido invertido e pontas além dos dados", () => {
  const r = measureLines(pts, 6, 3, 100, 80, "1d");
  assert.equal(r.diff, -20);
  assert.match(r.lines[0], /\(-20,00%\)$/);
  assert.equal(r.lines[1], "-3 barras, 3d");
  assert.equal(r.lines[2], "Vol 9,0B"); // só as velas que existem: 3 e 4
});

test("measureLines: 1 barra no singular e vela mensal em meses", () => {
  assert.equal(measureLines(pts, 0, 1, 1, 2, "1M").lines[1], "1 barra, 1 mês");
});

test("normalizeMeasureStyle: Padrão é estável e lixo volta ao Padrão", () => {
  assert.equal(JSON.stringify(normalizeMeasureStyle(MEASURE_DEFAULT)), JSON.stringify(MEASURE_DEFAULT));
  assert.deepEqual(normalizeMeasureStyle(null), MEASURE_DEFAULT);
  assert.deepEqual(normalizeMeasureStyle({ upColor: "blue", fillOpacity: "z", arrows: 0, fontSize: 13 }), MEASURE_DEFAULT);
  assert.deepEqual(normalizeMeasureStyle({ downColor: "#00ff00", fillOpacity: 0, showVolume: false, fontSize: "16" }), {
    ...MEASURE_DEFAULT,
    downColor: "#00ff00",
    fillOpacity: 0.05,
    showVolume: false,
    fontSize: 16,
  });
});

test("measureLabel: só as linhas ligadas, na ordem; tudo desligado = sem etiqueta", () => {
  const lines = ["variação", "barras", "volume"];
  assert.deepEqual(measureLabel(lines, MEASURE_DEFAULT), lines);
  assert.deepEqual(measureLabel(lines, { ...MEASURE_DEFAULT, showBars: false }), ["variação", "volume"]);
  assert.deepEqual(measureLabel(lines, { ...MEASURE_DEFAULT, showChange: false, showBars: false, showVolume: false }), []);
});

test("measureLines: tempo em segundos e minutos nas velas curtas", () => {
  assert.equal(measureLines(pts, 0, 3, 1, 2, "15m").lines[1], "3 barras, 45min");
  assert.equal(measureLines(pts, 0, 5, 1, 2, "1s").lines[1], "5 barras, 5s");
  assert.equal(measureLines(pts, 0, 2, 1, 2, "3d").lines[1], "2 barras, 6d");
});
