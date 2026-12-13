import test from "node:test";
import assert from "node:assert/strict";
import { createLiveTradingRule } from "../../public/core/liveTrading.js";

// live/trading = estado na página; server = estado real da negociação no server
function setup({ live = true, status = "live", trading = false, server = trading, onSet } = {}) {
  const s = { live, status, dropped: 0, waits: 0, trading, server, calls: [] };
  const rule = createLiveTradingRule({
    isLiveEnabled: () => s.live,
    setLiveEnabled: (on) => {
      s.calls.push(`live:${on}`);
      s.live = on;
    },
    liveStatus: () => s.status,
    onDropped: () => s.dropped++,
    wait: async () => {
      s.waits++;
    },
    isTradingEnabled: () => s.trading,
    setTradingEnabled: async (on) => {
      s.calls.push(`trading:${on}`);
      if (onSet) return onSet(s);
      s.server = s.trading = on;
    },
    refreshTradingStatus: async () => {
      s.trading = s.server;
    },
  });
  return { s, rule };
}

test("desligar o Ao vivo desliga a negociação antes", async () => {
  const { s, rule } = setup({ trading: true });
  await rule.turnLiveOff();
  assert.deepEqual(s.calls, ["trading:false", "live:false"]);
  assert.equal(s.server, false);
});

test("sem negociação ligada, só o Ao vivo é desligado", async () => {
  const { s, rule } = setup();
  await rule.turnLiveOff();
  assert.deepEqual(s.calls, ["live:false"]);
});

test("negociação ligada por outra aba também é desligada", async () => {
  const { s, rule } = setup({ trading: false, server: true });
  await rule.turnLiveOff();
  assert.deepEqual(s.calls, ["trading:false", "live:false"]);
});

test("se a negociação não desliga, o Ao vivo continua ligado e o erro sobe", async () => {
  const fail = setup({ trading: true, onSet: () => Promise.reject(new Error("sem resposta")) });
  await assert.rejects(fail.rule.turnLiveOff(), /sem resposta/);
  assert.equal(fail.s.live, true);

  const ignored = setup({ trading: true, onSet: () => {} });
  await assert.rejects(ignored.rule.turnLiveOff(), /continua ligada/);
  assert.equal(ignored.s.live, true);
});

test("server reiniciado (pedido recusado, negociação já desligada): o Ao vivo desliga", async () => {
  const { s, rule } = setup({
    trading: true,
    onSet: (st) => {
      st.server = st.trading = false;
      throw new Error("sessão nova");
    },
  });
  await rule.turnLiveOff();
  assert.equal(s.live, false);
});

test("negociação ligada com o Ao vivo desligado liga o Ao vivo; nos outros casos não mexe", () => {
  const on = setup({ live: false, trading: true });
  on.rule.enforce();
  assert.equal(on.s.live, true);
  for (const state of [{ live: false }, { live: true }, { live: true, trading: true }]) {
    const { s, rule } = setup(state);
    rule.enforce();
    assert.deepEqual(s.calls, []);
  }
});

test("conexão caiu: desliga a negociação e avisa, sem mexer no Ao vivo", async () => {
  const { s, rule } = setup({ trading: true, status: "reconnecting" });
  await rule.enforce();
  assert.deepEqual(s.calls, ["trading:false"]);
  assert.equal(s.dropped, 1);
  assert.equal(s.live, true);
});

test("só reconnecting é queda; sem negociação ligada, a queda não faz nada", async () => {
  for (const status of ["live", "connecting", "idle", "paused"]) {
    const { s, rule } = setup({ trading: true, status });
    await rule.enforce();
    assert.deepEqual(s.calls, [], status);
  }
  const { s, rule } = setup({ status: "reconnecting" });
  await rule.enforce();
  assert.deepEqual(s.calls, []);
  assert.equal(s.dropped, 0);
});

test("queda sem resposta do server: insiste até desligar, mesmo que a conexão volte, com uma tentativa por vez", async () => {
  let tries = 0;
  const { s, rule } = setup({
    trading: true,
    status: "reconnecting",
    onSet: async (st) => {
      rule.enforce(); // status novo no meio da tentativa não abre outra
      st.status = "live";
      if (++tries < 3) throw new Error("sem resposta");
      st.server = st.trading = false;
    },
  });
  await rule.enforce();
  assert.equal(tries, 3);
  assert.equal(s.waits, 2);
  assert.equal(s.dropped, 1);
  assert.equal(s.trading, false);
});
