// Textos e contas do livro de ordens da boleta (public/components/order-ticket/orderBookView.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { bookSteps, depthWidths, formatBookPrice, formatBookQty, formatBookTotal, parseBookPrefs } from "../../public/components/order-ticket/orderBookView.js";

test("bookSteps: do passo do par até 1% do preço", () => {
	assert.deepEqual(bookSteps("0.01000000", 47948), ["0.01", "0.1", "1", "10", "100"]);
	assert.deepEqual(bookSteps("0.00010000", 0.785), ["0.0001", "0.001"]);
	assert.deepEqual(bookSteps("0.00000001", 0.00000357), ["0.00000001"]);
	assert.deepEqual(bookSteps("0", 10), []);
});

test("parseBookPrefs: lê o que foi guardado; ausente, ilegível ou inválido = padrão", () => {
	const saved = { open: true, mode: "bids", steps: { BTCUSDT: "10" } };
	assert.deepEqual(parseBookPrefs(JSON.stringify(saved)), saved);
	for (const bad of [null, "", "{x", "5", '{"open":"sim","mode":"zzz","steps":[1]}']) {
		assert.deepEqual(parseBookPrefs(bad), { open: false, mode: "both", steps: {} });
	}
});

test("preço e quantidade com as casas do passo", () => {
	assert.equal(formatBookPrice(47948.9, "0.01"), "47.948,90");
	assert.equal(formatBookPrice(47900, "100"), "47.900");
	assert.equal(formatBookPrice(0.00000357, "0.00000001"), "0,00000357");
	assert.equal(formatBookQty(2.5, "0.00001000"), "2,50000");
});

test("total abreviado, sem '1000,00' na virada", () => {
	assert.equal(formatBookTotal(5.27435), "5,27");
	assert.equal(formatBookTotal(999.999), "1,00K");
	assert.equal(formatBookTotal(120570), "120,57K");
	assert.equal(formatBookTotal(999999), "1,00M");
});

test("depthWidths: proporcional à maior linha", () => {
	assert.deepEqual(depthWidths([[1, 1, 50], [1, 1, 100]]), [50, 100]);
	assert.deepEqual(depthWidths([]), []);
});
