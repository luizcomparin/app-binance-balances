// Estilos de desenho salvos (public/components/price-chart/drawingStyleLibrary.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { FIB_DEFAULT } from "../../public/components/price-chart/chart/fibonacci.js";
import { countStyles, mergeLibrary, normalizeLibrary } from "../../public/components/price-chart/drawingStyleLibrary.js";
import { exportPayload, parseImport } from "../../public/components/price-chart/chartTemplates.js";

const thick = { ...FIB_DEFAULT, width: 3 };
const lib = (list, defaultId = null) => ({ measure: { defaultId: null, list: [] }, hline: { defaultId: null, list: [] }, channel: { defaultId: null, list: [] }, trend: { defaultId: null, list: [] }, ray: { defaultId: null, list: [] }, path: { defaultId: null, list: [] }, fib: { defaultId, list }, rect: { defaultId: null, list: [] }, long: { defaultId: null, list: [] }, short: { defaultId: null, list: [] }, orderavg: { defaultId: null, list: [] } });

test("normalizeLibrary: tolera lixo, completa o estilo e descarta ★ inexistente", () => {
  assert.deepEqual(normalizeLibrary(null), lib([]));
  assert.deepEqual(normalizeLibrary("x"), lib([]));
  const out = normalizeLibrary({ ...lib([{ id: "a", name: " Meu ", style: { width: 3 } }, { id: "b", name: "sem estilo" }, 5], "zzz"), outra: {} });
  assert.deepEqual(out, lib([{ id: "a", name: "Meu", style: thick }]));
});

test("normalizeLibrary: id que não serve para o HTML é trocado", () => {
  const [s] = normalizeLibrary(lib([{ id: '"><img>', name: "A", style: {} }])).fib.list;
  assert.match(s.id, /^\w+$/);
});

test("mergeLibrary: soma, numera nome repetido e não duplica o idêntico", () => {
  const mine = lib([{ id: "a", name: "Meu", style: thick }]);
  const file = lib([{ id: "x", name: "Meu", style: thick }, { id: "y", name: "Meu", style: FIB_DEFAULT }, { id: "z", name: "Outro", style: thick }], "z");
  const { lib: out, added } = mergeLibrary(mine, file);
  assert.deepEqual(added, ["Meu (2)", "Outro"]);
  assert.equal(countStyles(out), 3);
  assert.equal(out.fib.list.find((s) => s.id === out.fib.defaultId).name, "Outro"); // sem ★ aqui: vale o do arquivo
  assert.deepEqual(mergeLibrary(out, out).added, []); // importar o próprio backup não duplica
});

test("mergeLibrary: ★ escolhido aqui não é trocado pelo do arquivo", () => {
  const mine = lib([{ id: "a", name: "Meu", style: thick }], "a");
  const { lib: out } = mergeLibrary(mine, lib([{ id: "z", name: "Outro", style: FIB_DEFAULT }], "z"));
  assert.equal(out.fib.defaultId, "a");
});

test("exportar e importar: estilos vão no arquivo, com ou sem layouts", () => {
  const mine = lib([{ id: "a", name: "Meu", style: thick }], "a");
  const file = JSON.parse(JSON.stringify(exportPayload([], mine)));
  assert.deepEqual(parseImport(file, []), []);
  const { lib: out, added } = mergeLibrary(null, file.drawingStyles);
  assert.deepEqual(added, ["Meu"]);
  assert.deepEqual(out.fib.list[0].style, thick);
  assert.equal(out.fib.defaultId, out.fib.list[0].id);
});
