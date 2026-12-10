// Linha horizontal (public/components/price-chart/chart/horizontalLine.js): estilo, texto e posição do texto.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  HLINE_DEFAULT,
  HLINE_TEXT_MAX,
  cleanText,
  hlineTextBox,
  hlineTextPlace,
  normalizeHlineStyle,
} from "../../public/components/price-chart/chart/horizontalLine.js";

test("normalizeHlineStyle: Padrão é estável e lixo volta ao Padrão", () => {
  assert.equal(JSON.stringify(normalizeHlineStyle(HLINE_DEFAULT)), JSON.stringify(HLINE_DEFAULT));
  assert.deepEqual(normalizeHlineStyle(null), HLINE_DEFAULT);
  assert.deepEqual(
    normalizeHlineStyle({ color: "x", width: 9, showPrice: 1, text: 5, textColor: "#12", fontSize: 13, textAlign: "toString", textPosition: "middle" }),
    HLINE_DEFAULT
  );
});

test("normalizeHlineStyle: guarda texto, alinhamento e posição válidos", () => {
  const s = normalizeHlineStyle({ text: "Suporte ", textAlign: "center", textPosition: "below", fontSize: "16", showPrice: false });
  assert.deepEqual(s, { ...HLINE_DEFAULT, text: "Suporte ", textAlign: "center", textPosition: "below", fontSize: 16, showPrice: false });
});

test("cleanText: uma linha só, sem controle, com limite de tamanho e sem aparar espaços", () => {
  assert.equal(cleanText("a\nb\tc"), "a b c");
  assert.equal(cleanText("  topo "), "  topo ");
  assert.equal(cleanText("x".repeat(500)).length, HLINE_TEXT_MAX);
  assert.equal(cleanText(null), "");
});

test("hlineTextPlace: sem texto (ou só espaços), nada", () => {
  assert.equal(hlineTextPlace(100, 800, HLINE_DEFAULT), null);
  assert.equal(hlineTextPlace(100, 800, { ...HLINE_DEFAULT, text: "   " }), null);
});

test("hlineTextPlace: alinhamento ao longo da linha e acima/abaixo dela", () => {
  const s = { ...HLINE_DEFAULT, text: "Topo" }; // espessura 2: 1 px de meia linha + 4 px de folga
  assert.deepEqual(hlineTextPlace(100, 800, s), { x: 792, y: 95, align: "right", baseline: "bottom" });
  assert.deepEqual(hlineTextPlace(100, 800, { ...s, textAlign: "left", textPosition: "below" }), { x: 8, y: 105, align: "left", baseline: "top" });
  assert.equal(hlineTextPlace(100, 800, { ...s, textAlign: "center" }).x, 400);
});

test("hlineTextBox: área do texto do lado certo da linha", () => {
  const s = { ...HLINE_DEFAULT, text: "ab", fontSize: 10 }; // largura estimada: 2 × 10 × 0,6 = 12
  assert.deepEqual(hlineTextBox(100, 800, s), [{ x: 780, y: 85 }, { x: 792, y: 85 }, { x: 792, y: 95 }, { x: 780, y: 95 }]);
  const below = hlineTextBox(100, 800, { ...s, textAlign: "left", textPosition: "below" });
  assert.deepEqual(below[0], { x: 8, y: 105 });
  assert.equal(hlineTextBox(100, 800, HLINE_DEFAULT), null);
});
