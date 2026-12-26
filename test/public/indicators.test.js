// Médias móveis e Bandas de Bollinger (public/components/price-chart/chart/movingAverage.js e bollinger.js) e o
// formato dos indicadores salvos (normalizeIndicator e indicatorLabel em indicatorControls.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  fixedIntervalSuffix,
  maColor,
  maLabel,
  maLabelColor,
  movingAverage,
  normalizeFixedInterval,
} from "../../public/components/price-chart/chart/movingAverage.js";
import { indicatorLabel, normalizeIndicator } from "../../public/components/price-chart/indicatorControls.js";
import { bollinger } from "../../public/components/price-chart/chart/bollinger.js";

const closes = (values) => values.map((close, i) => ({ time: i, close, volume: close * 10 }));
const near = (arr, expected) =>
  expected.forEach((v, i) => (v === null ? assert.equal(arr[i], null) : assert.ok(Math.abs(arr[i] - v) < 1e-9, `[${i}] esperado ${v}, veio ${arr[i]}`)));

test("SMA: alinhada às velas, null no aquecimento", () => {
  near(movingAverage(closes([1, 2, 3, 4, 5]), 3, "SMA"), [null, null, 2, 3, 4]);
});

test("EMA: começa pela SMA e pesa mais as velas recentes", () => {
  // k = 2 / (3 + 1) = 0,5: idx 2 = SMA (2); idx 3 = 10 × 0,5 + 2 × 0,5 = 6
  near(movingAverage(closes([1, 2, 3, 10]), 3, "EMA"), [null, null, 2, 6]);
  near(movingAverage(closes([1, 2, 3, 10]), 3, "SMA"), [null, null, 2, 5]);
});

test("média do volume (field)", () => {
  near(movingAverage(closes([1, 2, 3]), 2, "SMA", "volume"), [null, 15, 25]);
});

test("período maior que as velas: tudo null", () => {
  assert.deepEqual(movingAverage(closes([1, 2]), 5), [null, null]);
});

test("maColor e maLabel", () => {
  assert.equal(maColor({ color: "#ffd166", opacity: 0.5 }), "rgba(255, 209, 102, 0.5)");
  assert.equal(maColor({ color: "#000000" }), "rgba(0, 0, 0, 1)");
  assert.equal(maLabel({ type: "EMA", period: 50 }), "EMA 50");
});

test("maLabelColor: mistura a cor com o fundo do gráfico conforme a opacidade", () => {
  assert.equal(maLabelColor({ color: "#ffd166" }), "rgb(255, 209, 102)");
  assert.equal(maLabelColor({ color: "#ffffff", opacity: 0.5 }), "rgb(136, 139, 151)");
  assert.equal(maLabelColor({ color: "#ffffff", opacity: 0 }), "rgb(17, 23, 46)");
});

test("Bollinger: média simples ± k desvios padrão populacionais", () => {
  const { basis, upper, lower } = bollinger(closes([1, 2, 3, 4]), 2, 2);
  near(basis, [null, 1.5, 2.5, 3.5]);
  near(upper, [null, 2.5, 3.5, 4.5], "desvio de 0,5 × 2");
  near(lower, [null, 0.5, 1.5, 2.5]);
});

test("Bollinger: preço constante fecha as bandas; parâmetros inválidos dão null", () => {
  const { basis, upper, lower } = bollinger(closes([7, 7, 7]), 3, 2);
  near(basis, [null, null, 7]);
  near(upper, [null, null, 7]);
  near(lower, [null, null, 7]);
  assert.deepEqual(bollinger(closes([1, 2, 3]), 1, 2).basis, [null, null, null], "período < 2");
});

test("intervalo fixo: rótulo com o sufixo curto e intervalo salvo validado", () => {
  assert.equal(maLabel({ type: "EMA", period: 50, interval: "1w" }), "EMA 50 · S");
  assert.equal(maLabel({ type: "SMA", period: 200, interval: "1d" }), "SMA 200 · D");
  assert.equal(maLabel({ type: "SMA", period: 20, interval: null }), "SMA 20");
  assert.equal(normalizeFixedInterval("4h"), "4h");
  assert.equal(normalizeFixedInterval("2h"), null, "fora da lista");
  assert.equal(normalizeFixedInterval(undefined), null);
  assert.equal(fixedIntervalSuffix("1M"), " · M");
});

test("normalizeIndicator: média do preço ganha intervalo fixo e suavizar; volume e Bollinger não", () => {
  const old = normalizeIndicator({ id: "a", kind: "ma", period: 50, type: "EMA", color: "#ff0000", opacity: 1, visible: true });
  assert.equal(old.interval, null, "item antigo: o intervalo do gráfico");
  assert.equal(old.smooth, true, "suave por padrão");
  const fixed = normalizeIndicator({ id: "b", kind: "ma", period: 50, type: "EMA", interval: "1w", smooth: false });
  assert.equal(fixed.interval, "1w");
  assert.equal(fixed.smooth, false);
  assert.equal(normalizeIndicator({ id: "c", kind: "ma", period: 20, interval: "7x" }).interval, null);
  const vol = normalizeIndicator({ id: "d", kind: "vma", period: 20, type: "SMA", interval: "1w" });
  assert.ok(!("interval" in vol) && !("smooth" in vol));
  const bb = normalizeIndicator({ id: "e", kind: "bb", period: 20, mult: 2, interval: "1w" });
  assert.ok(!("interval" in bb));
});

test("indicatorLabel: nome da pílula", () => {
  assert.equal(indicatorLabel({ kind: "ma", type: "EMA", period: 50, interval: "1w" }), "EMA 50 · S");
  assert.equal(indicatorLabel({ kind: "ma", type: "SMA", period: 20, interval: null }), "SMA 20");
  assert.equal(indicatorLabel({ kind: "vma", type: "SMA", period: 20 }), "Vol SMA 20");
  assert.equal(indicatorLabel({ kind: "bb", period: 20, mult: 2.5 }), "BB 20 · 2,5σ");
});
