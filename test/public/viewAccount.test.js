// Conta exibida pelo dashboard (public/core/viewAccount.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readViewAccount, withAccountParam } from "../../public/core/viewAccount.js";

const fakeStorage = (value) => {
  const store = { accountView: value };
  return { getItem: (k) => (k in store && store[k] !== undefined ? store[k] : null), removeItem: (k) => delete store[k], store };
};

test("readViewAccount: ausente = main; main/trade; valor desconhecido é descartado", (t) => {
  t.mock.method(console, "warn", () => {});
  assert.equal(readViewAccount(() => fakeStorage(undefined)), "main");
  assert.equal(readViewAccount(() => fakeStorage("trade")), "trade");
  assert.equal(readViewAccount(() => fakeStorage("main")), "main");
  const bad = fakeStorage("Trade");
  assert.equal(readViewAccount(() => bad), "main");
  assert.equal("accountView" in bad.store, false);
  assert.equal(readViewAccount(() => ({ getItem: () => { throw new Error("bloqueado"); } })), "main");
  // navegador bloqueando o armazenamento: o próprio acesso ao localStorage lança SecurityError
  assert.equal(readViewAccount(() => { throw new Error("SecurityError"); }), "main");
});

test("withAccountParam: acrescenta a conta; conta desconhecida ou parâmetro repetido = erro", () => {
  assert.equal(withAccountParam("/balances", "trade"), "/balances?account=trade");
  assert.equal(withAccountParam("/price-chart/BTC?interval=1h", "main"), "/price-chart/BTC?interval=1h&account=main");
  assert.throws(() => withAccountParam("/balances", "outra"), /Conta inválida/);
  assert.throws(() => withAccountParam("/balances?account=main", "trade"), /já tem/);
});
