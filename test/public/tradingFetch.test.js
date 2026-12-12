// Chamadas da negociação na página (public/api/binance.js): numa escrita, resposta incompleta = resultado
// desconhecido (a boleta avisa para conferir antes de reenviar), nunca um erro de rede "seco".
import { test } from "node:test";
import assert from "node:assert/strict";
import { cancelTradingOrder, fetchTradingTicket, postOrder } from "../../public/api/binance.js";

const withFetch = async (t, impl, fn) => {
  t.mock.method(globalThis, "fetch", impl);
  return fn();
};
const ORDER = { symbol: "BTCUSDT", side: "BUY", type: "LIMIT", price: "1", quantity: "1", clientOrderId: "app-abcdef12" };

test("escrita sem resposta do server local (conexão caiu): kind 'unknown', status 0", async (t) => {
  await withFetch(t, async () => { throw new TypeError("Failed to fetch"); }, async () => {
    await assert.rejects(postOrder(ORDER, "tok"), (e) => e.kind === "unknown" && e.status === 0 && /não dá para saber/.test(e.message));
    await assert.rejects(cancelTradingOrder({ symbol: "BTCUSDT", orderId: "1" }, "tok"), (e) => e.kind === "unknown");
  });
});

test("leitura sem resposta: 'rejected' (nada foi feito)", async (t) => {
  await withFetch(t, async () => { throw new TypeError("Failed to fetch"); }, async () => {
    await assert.rejects(fetchTradingTicket("BTC", "tok"), (e) => e.kind === "rejected" && e.status === 0);
  });
});

test("escrita com 5xx sem JSON (ex.: proxy) = 'unknown'; com JSON do server, vale o kind dele", async (t) => {
  await withFetch(t, async () => new Response("<html>502</html>", { status: 502, statusText: "Bad Gateway" }), async () => {
    await assert.rejects(postOrder(ORDER, "tok"), (e) => e.kind === "unknown" && e.status === 502);
  });
  await withFetch(t, async () => new Response(JSON.stringify({ error: "Saldo insuficiente", kind: "rejected", code: "-2010" }), { status: 400 }), async () => {
    await assert.rejects(postOrder(ORDER, "tok"), (e) => e.kind === "rejected" && e.code === "-2010" && e.message === "Saldo insuficiente");
  });
});

test("escrita com 200 ilegível = 'unknown' (nunca parece sucesso); leitura ilegível = 'rejected'", async (t) => {
  await withFetch(t, async () => new Response("ok", { status: 200 }), async () => {
    await assert.rejects(postOrder(ORDER, "tok"), (e) => e.kind === "unknown");
    await assert.rejects(fetchTradingTicket("BTC", "tok"), (e) => e.kind === "rejected");
  });
});

test("sucesso: devolve o JSON e manda o token e o corpo", async (t) => {
  let seen;
  await withFetch(t, async (url, opts) => ((seen = { url, opts }), new Response(JSON.stringify({ ok: true }), { status: 200 })), async () => {
    assert.deepEqual(await postOrder(ORDER, "tok"), { ok: true });
  });
  assert.equal(seen.url, "/trading/order");
  assert.equal(seen.opts.headers["X-App-Token"], "tok");
  assert.deepEqual(JSON.parse(seen.opts.body), ORDER);
});
