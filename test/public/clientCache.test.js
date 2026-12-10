// Cache da página (public/core/clientCache.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createClientCache } from "../../public/core/clientCache.js";

test("get: valor válido até o TTL; peek continua com o vencido", () => {
  const c = createClientCache(1000);
  c.set("a", 1, 0);
  assert.equal(c.get("a", 999), 1);
  assert.equal(c.get("a", 1000), undefined);
  assert.deepEqual(c.peek("a"), { at: 0, value: 1 });
});

test("TTL por chave", () => {
  const c = createClientCache((key) => (key.endsWith("|") ? 10 : 100));
  c.set("x|", 1, 0);
  c.set("x|5", 2, 0);
  assert.equal(c.get("x|", 50), undefined);
  assert.equal(c.get("x|5", 50), 2);
});

test("load: reaproveita, compartilha a promise e não guarda erro", async () => {
  const c = createClientCache(60000);
  let calls = 0;
  const fn = () => new Promise((r) => setTimeout(() => r(++calls), 5));
  const [a, b] = await Promise.all([c.load("k", fn), c.load("k", fn)]);
  assert.equal(a, 1);
  assert.equal(b, 1);
  assert.equal(await c.load("k", fn), 1);
  assert.equal(await c.load("k", fn, { fresh: true }), 2);
  await assert.rejects(c.load("e", () => Promise.reject(new Error("x"))));
  assert.equal(c.peek("e"), undefined);
});

test("load com keep: só guarda o que passa", async () => {
  const c = createClientCache(60000);
  await c.load("k", () => ({ available: false }), { keep: (v) => v.available });
  assert.equal(c.peek("k"), undefined);
  await c.load("k", () => ({ available: true }), { keep: (v) => v.available });
  assert.deepEqual(c.get("k"), { available: true });
});

test("update mantém a validade; expire vence mas mantém o valor; deleteWhere", () => {
  const c = createClientCache(1000);
  c.set("a|1", 1, 0);
  c.set("b|1", 2, 0);
  c.update("a|1", 9);
  assert.deepEqual(c.peek("a|1"), { at: 0, value: 9 });
  c.expire("b|1");
  assert.equal(c.get("b|1", 1), undefined);
  assert.equal(c.peek("b|1").value, 2);
  c.deleteWhere((k) => k.startsWith("a|"));
  assert.equal(c.peek("a|1"), undefined);
});
