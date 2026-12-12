// Taxa estimada da boleta (public/components/order-ticket/orderFees.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateFee, feeRole } from "../../public/components/order-ticket/orderFees.js";

const zero = { maker: "0", taker: "0", buyer: "0", seller: "0" };
const CTX = {
	price: 50000,
	bestBid: 49999,
	bestAsk: 50001,
	baseAsset: "BTC",
	quoteAsset: "USDT",
	bnbFree: 0,
	commission: {
		standardCommission: { maker: "0.001", taker: "0.002", buyer: "0", seller: "0.0005" },
		specialCommission: zero,
		taxCommission: zero,
		discount: { enabledForAccount: true, enabledForSymbol: true, discountAsset: "BNB", discount: "0.75" },
	},
};
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);

test("feeRole: maker espera no livro, taker executa na hora", () => {
	assert.equal(feeRole({ side: "BUY", type: "LIMIT", price: 49000 }, CTX), "maker");
	assert.equal(feeRole({ side: "BUY", type: "LIMIT", price: 50001 }, CTX), "taker");
	assert.equal(feeRole({ side: "SELL", type: "LIMIT", price: 51000 }, CTX), "maker");
	assert.equal(feeRole({ side: "SELL", type: "LIMIT", price: 49999 }, CTX), "taker");
	assert.equal(feeRole({ side: "BUY", type: "LIMIT_MAKER", price: 49000 }, CTX), "maker");
	assert.equal(feeRole({ side: "BUY", type: "MARKET" }, CTX), "taker");
	assert.equal(feeRole({ side: "SELL", type: "STOP_LOSS_LIMIT", price: 60000 }, CTX), "taker");
});

test("estimateFee: soma maker/taker com comprador/vendedor; paga na moeda recebida", () => {
	const buy = estimateFee({ side: "BUY", type: "LIMIT", price: 49000 }, CTX, 100);
	near(buy.value, 0.1);
	assert.equal(buy.paidIn, "BTC");
	const sell = estimateFee({ side: "SELL", type: "MARKET" }, CTX, 100);
	near(sell.rate, 0.0025);
	assert.equal(sell.paidIn, "USDT");
	assert.equal(estimateFee({ side: "BUY", type: "MARKET" }, CTX, 0).value, 0);
});

test("estimateFee: desconto do BNB só com saldo em BNB, e só na taxa padrão", () => {
	const commission = { ...CTX.commission, taxCommission: { ...zero, taker: "0.001" } };
	const fee = estimateFee({ side: "BUY", type: "MARKET" }, { ...CTX, commission, bnbFree: 0.1 }, 100);
	near(fee.rate, 0.002 * 0.75 + 0.001);
	assert.equal(fee.paidIn, "BNB");
});

test("estimateFee: sem taxas = null; taxa ilegível = erro (nunca zero)", () => {
	assert.equal(estimateFee({ side: "BUY", type: "MARKET" }, { ...CTX, commission: null }, 100), null);
	for (const bad of [undefined, "", "abc", "-1"]) {
		const commission = { ...CTX.commission, standardCommission: { ...zero, taker: bad } };
		assert.throws(() => estimateFee({ side: "BUY", type: "MARKET" }, { ...CTX, commission }, 100), /inválida/);
	}
});
