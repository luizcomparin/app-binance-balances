import test from "node:test";
import assert from "node:assert/strict";
import { createLiveTradingRule } from "../../public/core/liveTrading.js";

// live/trading = estado na página; server = estado real da negociação no server
function setup({ live = true, trading = false, server = trading, onSet } = {}) {
  const s = { live, trading, server, calls: [] };
  const rule = createLiveTradingRule({
    isLiveEnabled: () => s.live,
    setLiveEnabled: (on) => {
      s.calls.push(`live:${on}`);
      s.live = on;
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
  on.rule.keepLiveWhileTrading();
  assert.equal(on.s.live, true);
  for (const state of [{ live: false }, { live: true }, { live: true, trading: true }]) {
    const { s, rule } = setup(state);
    rule.keepLiveWhileTrading();
    assert.deepEqual(s.calls, []);
  }
});
