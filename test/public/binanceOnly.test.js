// Controles "só para moedas da Binance" com um ativo do Yahoo aberto (public/components/price-chart/binanceOnly.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { BINANCE_ONLY, binanceOnlyReason, binanceOnlyText, lockChip } from "../../public/components/price-chart/binanceOnly.js";

// elemento mínimo: classList, dataset, title, textContent, disabled
function fakeEl(props = {}) {
  const classes = new Set();
  return {
    dataset: {},
    title: "",
    textContent: "",
    disabled: false,
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      contains: (c) => classes.has(c),
      toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
    },
    ...props,
  };
}

test("textos: motivo curto e explicação com o símbolo sem o prefixo", () => {
  assert.equal(BINANCE_ONLY, "Só para moedas da Binance");
  assert.equal(binanceOnlyText("Ordens abertas"), "Ordens abertas: só para moedas da Binance");
  assert.match(binanceOnlyReason("Y:MSTR"), /^Só para moedas da Binance: MSTR é um ativo do Yahoo Finance/);
});

test("lockChip: trava com o motivo e destrava voltando ao texto e à dica originais", () => {
  const label = fakeEl({ title: "Linhas das suas ordens" });
  label.classList.add("is-loading");
  const input = fakeEl();
  const text = fakeEl({ textContent: "Ordens abertas" });
  const els = { label, input, text };

  assert.equal(lockChip(els, true, "Ordens abertas: só para moedas da Binance", "motivo"), true);
  assert.equal(input.disabled, true);
  assert.equal(text.textContent, "Ordens abertas: só para moedas da Binance");
  assert.equal(label.title, "motivo");
  assert.ok(label.classList.contains("disabled") && label.classList.contains("binance-only"));
  assert.equal(label.classList.contains("is-loading"), false, "sem spinner travado");

  // travar de novo (outro ativo do Yahoo) não perde o original
  lockChip(els, true, "x", "y");
  assert.equal(lockChip(els, false), false);
  assert.equal(input.disabled, false);
  assert.equal(text.textContent, "Ordens abertas");
  assert.equal(label.title, "Linhas das suas ordens");
  assert.equal(label.classList.contains("disabled") || label.classList.contains("binance-only"), false);
});

test("lockChip: destravar um checkbox que nunca foi travado não mexe nele", () => {
  const label = fakeEl({ title: "dica" });
  label.classList.add("disabled"); // ex.: indisponível por outro motivo (sem contrato perpétuo)
  const input = fakeEl({ disabled: true });
  assert.equal(lockChip({ label, input }, false), false);
  assert.equal(input.disabled, true);
  assert.equal(label.classList.contains("disabled"), true);
  assert.equal(label.title, "dica");
  assert.equal(lockChip({ label: null }, true), true, "sem o elemento: só devolve o estado");
});
