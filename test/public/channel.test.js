// Canal paralelo (public/components/price-chart/chart/channel.js): estilo e forma com as extensões.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CHANNEL_DEFAULT, channelShape, normalizeChannelStyle } from "../../public/components/price-chart/chart/channel.js";

test("normalizeChannelStyle: Padrão é estável e lixo volta ao Padrão", () => {
  assert.equal(JSON.stringify(normalizeChannelStyle(CHANNEL_DEFAULT)), JSON.stringify(CHANNEL_DEFAULT));
  assert.deepEqual(normalizeChannelStyle(null), CHANNEL_DEFAULT);
  assert.deepEqual(
    normalizeChannelStyle({ color: "red", width: 9, lineStyle: "toString", fill: 1, fillColor: "#1", fillOpacity: "z", midline: "x" }),
    CHANNEL_DEFAULT
  );
  assert.deepEqual(normalizeChannelStyle({ midline: false, fillOpacity: 2, width: "1" }), { ...CHANNEL_DEFAULT, midline: false, fillOpacity: 1, width: 1 });
  assert.equal(normalizeChannelStyle({ lines: false }).lines, false);
  assert.equal(normalizeChannelStyle({ lines: "não" }).lines, true);
});

test("channelShape: sem extensão, base, paralela, fundo e linha do meio entre os pontos", () => {
  const a = { x: 100, y: 200 };
  const b = { x: 300, y: 100 };
  const a2 = { x: 100, y: 240 };
  const b2 = { x: 300, y: 140 };
  const g = channelShape(a, b, a2, b2, 1000, CHANNEL_DEFAULT);
  assert.deepEqual(g.segs, [[a, b], [a2, b2]]);
  assert.deepEqual(g.poly, [a, b, b2, a2]);
  assert.deepEqual(g.mid, [{ x: 100, y: 220 }, { x: 300, y: 120 }]);
});

test("channelShape: extensões prolongam as três linhas e o fundo, na mesma inclinação", () => {
  const a = { x: 300, y: 100 }; // pontos da direita para a esquerda: a forma sai da esquerda para a direita
  const b = { x: 100, y: 200 };
  const len = Math.hypot(200, 100);
  const g = channelShape(a, b, { x: 300, y: 140 }, { x: 100, y: 240 }, len, { ...CHANNEL_DEFAULT, extendLeft: true, extendRight: true });
  assert.deepEqual(g.segs[0], [{ x: -100, y: 300 }, { x: 500, y: 0 }]);
  assert.deepEqual(g.segs[1], [{ x: -100, y: 340 }, { x: 500, y: 40 }]);
  assert.deepEqual(g.mid, [{ x: -100, y: 320 }, { x: 500, y: 20 }]);
  assert.deepEqual(g.poly, [g.segs[0][0], g.segs[0][1], g.segs[1][1], g.segs[1][0]]);
});
