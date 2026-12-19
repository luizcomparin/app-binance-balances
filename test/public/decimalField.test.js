// Campos de número das ordens (core/decimalField.js): pt-BR na tela, formato da Binance por dentro. Nenhum valor pode mudar
// na conversão, e nada ambíguo pode ser adivinhado.
import { test } from "node:test";
import assert from "node:assert/strict";
import { attachDecimalField, formatDecimal, parseDecimal, pastedDecimal, regroup, trimZeros } from "../../public/core/decimalField.js";
import { floorToStep, parseFilters, validateOrder } from "../../public/components/order-ticket/orderFilters.js";
import { normalizeOrderInput } from "../../server/trading/guards.js";

test("formatDecimal / parseDecimal: exemplos", () => {
  for (const [binance, field] of [["0.00000273", "0,00000273"], ["556776", "556.776"], ["1663398.50", "1.663.398,50"], ["1.234", "1,234"], ["1234", "1.234"], ["100", "100"], ["0", "0"], ["35642.99", "35.642,99"], ["123456789012345678.12345678", "123.456.789.012.345.678,12345678"]]) {
    assert.equal(formatDecimal(binance), field);
    assert.equal(parseDecimal(field), binance);
  }
  assert.equal(parseDecimal("5,"), "5"); // ainda digitando
  assert.equal(parseDecimal("556776"), "556776");
});

test("fora do formato nunca vira outro valor: campo vazio na escrita, null na leitura", () => {
  for (const bad of ["1e-7", "NaN", "-1", "1,5", "", null, undefined, "1.2.3"]) assert.equal(formatDecimal(bad), "", String(bad));
  for (const bad of ["", "abc", "-1", "0.005", "556.77", "1.23.456", "1234.567", "1,2,3", "1,000.5", "1e5", ".", ",", "0.00000273", "1 000", null]) assert.equal(parseDecimal(bad), null, String(bad));
});

test("ida e volta exata, texto a texto, para 200 mil valores de 0 a 12 casas", () => {
  let seed = 42;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let i = 0; i < 200_000; i++) {
    const int = String(rnd(10 ** (1 + rnd(9))));
    const places = rnd(13);
    const text = places ? `${int}.${Array.from({ length: places }, () => rnd(1000) % 10).join("")}` : int;
    assert.equal(parseDecimal(formatDecimal(text)), text);
    assert.equal(pastedDecimal(text) ?? text, text); // colar o formato da Binance: exato ou recusado
    const field = formatDecimal(text);
    assert.equal(pastedDecimal(field) ?? text, text); // colar o do app: idem
  }
});

test("do campo até o server: a ordem sai com o valor do campo, em todos os passos de par", () => {
  for (let tick = 0; tick <= 8; tick++) {
    const tickSize = tick ? `0.${"0".repeat(tick - 1)}1` : "1";
    for (const n of [7, 273, 1234, 99999, 1234567]) {
      const price = floorToStep((n / 10 ** tick).toFixed(tick), tickSize);
      const filters = parseFilters([{ filterType: "PRICE_FILTER", tickSize }, { filterType: "LOT_SIZE", stepSize: tickSize }]);
      const typed = { price: parseDecimal(formatDecimal(price)), quantity: parseDecimal(formatDecimal(price)) };
      const { order } = validateOrder({ side: "BUY", type: "LIMIT", ...typed }, filters, {});
      const { params, error } = normalizeOrderInput({ symbol: "BTCUSDT", ...order });
      assert.equal(error, undefined);
      assert.deepEqual([params.price, params.quantity], [price, price]);
    }
  }
});

test("o server recusa o formato pt-BR (nunca o interpreta)", () => {
  const order = { symbol: "BTCUSDT", side: "BUY", type: "LIMIT", price: "1", quantity: "1" };
  for (const bad of ["1,5", "1.234,5", "1.663.398"]) {
    assert.match(normalizeOrderInput({ ...order, price: bad }).error, /Preço inválido/);
    assert.match(normalizeOrderInput({ ...order, quantity: bad }).error, /Quantidade inválida/);
  }
});

test("pastedDecimal: pt-BR ou site da Binance; ambíguo é recusado", () => {
  for (const [text, value] of [["0.00000273", "0.00000273"], ["0,00000273", "0.00000273"], ["0.005", "0.005"], ["1,234.56", "1234.56"], ["1.234,56", "1234.56"], ["1.663.398", "1663398"], ["1,663,398", "1663398"], ["35642.99", "35642.99"], ["1234.567", "1234.567"], [" 556776 ", "556776"], [",5", "0.5"]]) {
    assert.equal(pastedDecimal(text), value, text);
  }
  for (const bad of ["2.345", "2,345", "556.776", "100.250", "", "abc", "-5", "1e5", "5.", ".", "1.23.456", "1,2,3", "1.234.567,8,9", "0.123.456", "1,23.4", "5 USDT"]) assert.equal(pastedDecimal(bad), null, bad);
});

test("trimZeros só tira zeros depois da vírgula", () => {
  assert.deepEqual(["663398.00", "0.00000300", "100", "1.0500"].map(trimZeros), ["663398", "0.000003", "100", "1.05"]);
});

test("regroup: pontos e cursor", () => {
  assert.deepEqual(regroup("1234", 4), { value: "1.234", caret: 5 });
  assert.deepEqual(regroup("556.77", 6), { value: "55.677", caret: 6 });
  assert.deepEqual(regroup("05", 2), { value: "5", caret: 1 });
  assert.deepEqual(regroup(",5", 1), { value: "0,5", caret: 2 });
  assert.deepEqual(regroup("", 0), { value: "", caret: 0 });
  assert.equal(regroup("1,2,", 4), null);
  assert.equal(regroup("1a", 2), null);
});

// campo falso: aplica a edição como o navegador, se ninguém a impediu
function field(value = "") {
  const handlers = {};
  const rejected = [];
  const events = [];
  const el = {
    value, selectionStart: value.length, selectionEnd: value.length,
    addEventListener: (t, fn) => (handlers[t] ??= []).push(fn),
    setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; },
    dispatchEvent(e) { for (const h of handlers[e.type] ?? []) h(e); },
  };
  attachDecimalField(el, (t) => rejected.push(t));
  for (const t of ["input", "change"]) el.addEventListener(t, () => events.push([t, el.value]));
  const edit = (inputType, data, native) => {
    const e = { type: "beforeinput", inputType, data, prevented: false, preventDefault() { this.prevented = true; } };
    el.dispatchEvent(e);
    if (e.prevented) return;
    native?.();
    el.dispatchEvent({ type: "input", inputType });
  };
  const remove = (a, b) => { el.value = el.value.slice(0, a) + el.value.slice(b); el.setSelectionRange(a, a); };
  return {
    el, rejected, events,
    type: (text) => [...text].forEach((c) => edit("insertText", c)),
    dictate: (text) => edit("insertText", text),
    paste: (text) => edit("insertFromPaste", text),
    backspace: () => edit("deleteContentBackward", null, () => remove(el.selectionStart - 1, el.selectionStart)),
    del: () => edit("deleteContentForward", null, () => remove(el.selectionStart, el.selectionStart + 1)),
    other: (type, result) => edit(type, null, () => (el.value = result)),
  };
}

test("campo: digitar, com vírgula ou ponto do teclado, e apagar nunca muda a grandeza do número", () => {
  const f = field();
  f.type("556776");
  assert.equal(f.el.value, "556.776");
  f.backspace();
  assert.equal(parseDecimal(f.el.value), "55677"); // nunca 556.77
  const p = field();
  p.type("2.345");
  assert.equal(p.el.value, "2,345");
  assert.equal(parseDecimal(p.el.value), "2.345");
  p.type(".");
  p.type("x-e");
  assert.equal(p.el.value, "2,345");
  // apagar em cima do ponto apaga o dígito vizinho
  const g = field("1.234");
  g.el.setSelectionRange(2, 2);
  g.backspace();
  assert.equal(g.el.value, "234");
  const h = field("1.234");
  h.el.setSelectionRange(1, 1);
  h.del();
  assert.equal(h.el.value, "134");
});

test("campo: colar ambíguo não mexe no valor; inserção por outro caminho esvazia o campo e avisa", async () => {
  const f = field("10");
  f.paste("2.345");
  assert.deepEqual([f.el.value, f.rejected, f.events], ["10", ["2.345"], []]);
  f.paste("0.00000273");
  assert.equal(f.el.value, "0,00000273");
  f.type(""); // nada
  f.dictate("556.776");
  assert.equal(f.el.value, "0,00000273");
  f.dictate("0.00000273");
  assert.deepEqual(f.rejected.splice(1), ["556.776"]);
  f.other("insertReplacementText", "2.345");
  assert.equal(f.el.value, ""); // vazio não vira ordem; um valor anterior poderia passar despercebido
  await null;
  assert.deepEqual(f.rejected, ["2.345", "2.345"]);
});

test("campo: avisa 'change' uma vez ao sair, mesmo com o valor reescrito pelo app", () => {
  const f = field();
  f.type("1234");
  f.el.dispatchEvent({ type: "blur" });
  f.el.dispatchEvent({ type: "blur" });
  assert.deepEqual(f.events.filter(([t]) => t === "change"), [["change", "1.234"]]);
});
