// Polling da conta no tempo real: o que mudou entre duas buscas (server/lib/accountSignature.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { balancesSignature, changedAssets, ordersSignature } from "../../server/lib/accountSignature.js";

const bal = (asset, free, locked = "0.00000000") => ({ asset, free, locked });

test("balancesSignature: não depende da ordem nem da formatação do número", () => {
	const a = [bal("BTC", "0.50000000"), bal("XRP", "100.0")];
	const b = [bal("XRP", "100"), bal("BTC", "0.5")];
	assert.equal(balancesSignature(a), balancesSignature(b));
	assert.notEqual(balancesSignature(a), balancesSignature([bal("BTC", "0.5", "0.1"), bal("XRP", "100")]));
});

test("changedAssets: moedas com livre/bloqueado diferente, que entraram ou saíram", () => {
	const before = [bal("BTC", "1"), bal("XRP", "100"), bal("ETH", "2")];
	const after = [bal("BTC", "1.0"), bal("XRP", "50", "50"), bal("SOL", "3")];
	assert.deepEqual(changedAssets(before, after), ["ETH", "SOL", "XRP"]);
	assert.deepEqual(changedAssets(before, before), []);
});

test("ordersSignature: muda com ordem nova, execução parcial ou cancelamento", () => {
	const o = { symbol: "BTCUSDT", orderId: 1, status: "NEW", executedQty: "0", origQty: "1", price: "50000" };
	const base = ordersSignature([o]);
	assert.equal(ordersSignature([{ ...o }]), base);
	assert.notEqual(ordersSignature([{ ...o, status: "PARTIALLY_FILLED", executedQty: "0.3" }]), base);
	assert.notEqual(ordersSignature([o, { ...o, orderId: 2 }]), base);
	assert.notEqual(ordersSignature([]), base);
});
