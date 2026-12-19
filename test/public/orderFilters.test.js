// Filtros do par e validação da boleta (public/components/order-ticket/orderFilters.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { balancePercent, decimalsOf, fitTotal, floorToStep, parseFilters, roundToStep, sliderQuantity, sliderStep, stepBy, validateOrder } from "../../public/components/order-ticket/orderFilters.js";

// formato do exchangeInfo da Binance (BTCUSDT)
const FILTERS = parseFilters([
	{ filterType: "PRICE_FILTER", minPrice: "0.01000000", maxPrice: "1000000.00000000", tickSize: "0.01000000" },
	{ filterType: "LOT_SIZE", minQty: "0.00001000", maxQty: "9000.00000000", stepSize: "0.00001000" },
	{ filterType: "MARKET_LOT_SIZE", minQty: "0.00000000", maxQty: "100.00000000", stepSize: "0.00000000" },
	{ filterType: "NOTIONAL", minNotional: "5.00000000", applyMinToMarket: true, maxNotional: "9000000.00000000", applyMaxToMarket: false, avgPriceMins: 5 },
	{ filterType: "PERCENT_PRICE_BY_SIDE", bidMultiplierUp: "5", bidMultiplierDown: "0.2", askMultiplierUp: "5", askMultiplierDown: "0.2", avgPriceMins: 5 },
]);
const CTX = { refPrice: 50000, baseFree: 0.1, quoteFree: 1000 };

test("decimalsOf: casas do passo sem zeros à direita", () => {
	assert.equal(decimalsOf("0.01000000"), 2);
	assert.equal(decimalsOf("0.00001000"), 5);
	assert.equal(decimalsOf("1.00000000"), 0);
	assert.equal(decimalsOf("10"), 0);
});

test("floorToStep: arredonda para baixo ao passo, sem erro de ponto flutuante", () => {
	assert.equal(floorToStep(0.3, "0.1"), "0.3"); // 0.3*10 = 2.9999999999999996
	assert.equal(floorToStep(1.23456789, "0.00001000"), "1.23456");
	assert.equal(floorToStep(50000.129, "0.01000000"), "50000.12");
	assert.equal(floorToStep(7, "5"), "5");
	assert.equal(floorToStep(0.000009, "0.00001"), "0.00000");
	assert.equal(floorToStep(-1, "0.1"), "0");
	assert.equal(floorToStep("abc", "0.1"), "0");
	assert.equal(floorToStep(1.5, "0"), "1.5"); // passo 0 = sem regra
});

test("parseFilters: MARKET_LOT_SIZE com passo 0 usa o LOT_SIZE", () => {
	assert.equal(FILTERS.marketStepSize, "0.00001000");
	assert.equal(FILTERS.marketMaxQty, 100);
	assert.equal(FILTERS.minNotional, 5);
	assert.equal(FILTERS.bidUp, 5);
});

test("validateOrder: compra limite válida, arredondada aos passos", () => {
	const r = validateOrder({ side: "BUY", type: "LIMIT", price: "49000.129", quantity: "0.0012345" }, FILTERS, CTX);
	assert.deepEqual(r.errors, []);
	assert.deepEqual(r.order, { side: "BUY", type: "LIMIT", price: "49000.12", quantity: "0.00123" });
	assert.ok(Math.abs(r.notional - 49000.12 * 0.00123) < 1e-9);
	assert.deepEqual(r.warnings, []);
});

test("validateOrder: valor mínimo, quantidade mínima e saldo", () => {
	assert.match(validateOrder({ side: "BUY", type: "LIMIT", price: "50000", quantity: "0.00005" }, FILTERS, CTX).errors.join(), /mínimo do par \(5 USDT\)/);
	assert.match(validateOrder({ side: "BUY", type: "LIMIT", price: "50000", quantity: "0.000001" }, FILTERS, CTX).errors.join(), /ficou zero/);
	assert.match(validateOrder({ side: "BUY", type: "LIMIT", price: "50000", quantity: "0.05" }, FILTERS, CTX).errors.join(), /USDT insuficiente/);
	assert.match(validateOrder({ side: "SELL", type: "LIMIT", price: "50000", quantity: "0.2" }, FILTERS, CTX).errors.join(), /moeda insuficiente/);
	assert.equal(validateOrder({ side: "BUY", type: "LIMIT", price: "50000", quantity: "0.05" }, FILTERS, CTX).order, null);
});

test("validateOrder: avisos de preço que executa na hora, distância e faixa da média", () => {
	const buyAbove = validateOrder({ side: "BUY", type: "LIMIT", price: "51000", quantity: "0.001" }, FILTERS, CTX);
	assert.match(buyAbove.warnings.join(), /preço atual \(50000\) ou acima: executa na hora/);
	assert.ok(buyAbove.order);
	const far = validateOrder({ side: "SELL", type: "LIMIT", price: "60000", quantity: "0.001" }, FILTERS, CTX);
	assert.match(far.warnings.join(), /20,0% distante/);
	const outOfBand = validateOrder({ side: "BUY", type: "LIMIT", price: "9000", quantity: "0.001" }, FILTERS, CTX);
	assert.match(outOfBand.warnings.join(), /faixa permitida/);
});

test("validateOrder: só-maker que cruzaria o preço é erro", () => {
	const r = validateOrder({ side: "SELL", type: "LIMIT_MAKER", price: "49000", quantity: "0.001" }, FILTERS, CTX);
	assert.match(r.errors.join(), /só-maker/);
	assert.equal(r.order, null);
});

test("validateOrder: a mercado por valor em USDT ou por quantidade", () => {
	const byQuote = validateOrder({ side: "BUY", type: "MARKET", quoteQty: "25" }, FILTERS, CTX);
	assert.deepEqual(byQuote.order, { side: "BUY", type: "MARKET", quoteOrderQty: "25" });
	assert.equal(byQuote.notional, 25);
	const byQty = validateOrder({ side: "SELL", type: "MARKET", quantity: "0.01" }, FILTERS, CTX);
	assert.deepEqual(byQty.order, { side: "SELL", type: "MARKET", quantity: "0.01000" });
	assert.equal(byQty.notional, 500);
	assert.match(validateOrder({ side: "BUY", type: "MARKET", quoteQty: "2" }, FILTERS, CTX).errors.join(), /mínimo/);
});

test("validateOrder: stop-limite exige disparo e avisa disparo imediato", () => {
	assert.match(validateOrder({ side: "SELL", type: "STOP_LOSS_LIMIT", price: "45000", quantity: "0.001" }, FILTERS, CTX).errors.join(), /disparo/);
	const ok = validateOrder({ side: "SELL", type: "STOP_LOSS_LIMIT", price: "44900", stopPrice: "45000", quantity: "0.001" }, FILTERS, CTX);
	assert.deepEqual(ok.order, { side: "SELL", type: "STOP_LOSS_LIMIT", price: "44900.00", stopPrice: "45000.00", quantity: "0.00100" });
	const now = validateOrder({ side: "SELL", type: "STOP_LOSS_LIMIT", price: "50900", stopPrice: "51000", quantity: "0.001" }, FILTERS, CTX);
	assert.match(now.warnings.join(), /dispara na hora/);
});

test("validateOrder: com o livro, 'executa na hora' só quando cruza a melhor oferta", () => {
	const book = { ...CTX, bestBid: 49999, bestAsk: 50001 };
	const atLast = validateOrder({ side: "BUY", type: "LIMIT", price: "50000", quantity: "0.001" }, FILTERS, book);
	assert.ok(!atLast.warnings.join().includes("executa na hora")); // fica no livro como maker
	const atAsk = validateOrder({ side: "BUY", type: "LIMIT", price: "50001", quantity: "0.001" }, FILTERS, book);
	assert.match(atAsk.warnings.join(), /melhor oferta de venda \(50001\) ou acima/);
	const sellAtBid = validateOrder({ side: "SELL", type: "LIMIT", price: "49999", quantity: "0.001" }, FILTERS, book);
	assert.match(sellAtBid.warnings.join(), /melhor oferta de compra \(49999\) ou abaixo/);
	const maker = validateOrder({ side: "BUY", type: "LIMIT_MAKER", price: "50000", quantity: "0.001" }, FILTERS, book);
	assert.deepEqual(maker.errors, []);
	assert.match(validateOrder({ side: "BUY", type: "LIMIT_MAKER", price: "50001", quantity: "0.001" }, FILTERS, book).errors.join(), /só-maker/);
});

test("validateOrder: texto do aviso de ordem que executa na hora", () => {
	const order = (side, ctx) => validateOrder({ side, type: "LIMIT", price: 50000, quantity: 0.001 }, FILTERS, { refPrice: 50000, baseFree: 1, quoteFree: 1000, ...ctx }).warnings.join(" ");
	const book = { bestBid: 50000, bestAsk: 50000 };
	assert.match(order("SELL", book), /Venda no preço da melhor oferta de compra \(50000\)/);
	assert.match(order("BUY", book), /Compra no preço da melhor oferta de venda \(50000\)/);
	assert.match(order("SELL", {}), /Venda no preço atual \(50000\)/);
});

test("validateOrder: avisa ordem que usa mais da metade do saldo", () => {
	assert.match(validateOrder({ side: "BUY", type: "LIMIT", price: "50000", quantity: "0.012" }, FILTERS, CTX).warnings.join(), /usa 60,0% do saldo em USDT/);
	assert.match(validateOrder({ side: "SELL", type: "LIMIT", price: "50000", quantity: "0.08" }, FILTERS, CTX).warnings.join(), /usa 80,0% do saldo da moeda/);
	assert.ok(!validateOrder({ side: "SELL", type: "LIMIT", price: "50000", quantity: "0.05" }, FILTERS, CTX).warnings.join().includes("do saldo"));
});

test("validateOrder: limite por ordem do app (maxNotional) vale para limite e mercado", () => {
	const ctx = { ...CTX, maxNotional: 100 };
	assert.match(validateOrder({ side: "BUY", type: "LIMIT", price: "50000", quantity: "0.003" }, FILTERS, ctx).errors.join(), /limite por ordem configurado \(100 USDT\)/);
	assert.match(validateOrder({ side: "BUY", type: "MARKET", quoteQty: "150" }, FILTERS, ctx).errors.join(), /limite por ordem/);
	assert.match(validateOrder({ side: "SELL", type: "MARKET", quantity: "0.003" }, FILTERS, ctx).errors.join(), /limite por ordem/);
	assert.deepEqual(validateOrder({ side: "BUY", type: "LIMIT", price: "50000", quantity: "0.001" }, FILTERS, ctx).errors, []);
});

test("validateOrder: compra a mercado por QUANTIDADE é erro (só pelo valor em USDT); venda por quantidade segue valendo", () => {
	assert.match(validateOrder({ side: "BUY", type: "MARKET", quantity: "0.001" }, FILTERS, CTX).errors.join(), /Compra a mercado: informe o valor em USDT/);
	assert.equal(validateOrder({ side: "BUY", type: "MARKET", quantity: "0.001" }, FILTERS, CTX).order, null);
	assert.deepEqual(validateOrder({ side: "BUY", type: "MARKET", quoteQty: "25" }, FILTERS, CTX).errors, []);
	assert.deepEqual(validateOrder({ side: "SELL", type: "MARKET", quantity: "0.001" }, FILTERS, CTX).errors, []);
});

test("validateOrder: venda limite abaixo do mercado conta pelo preço de mercado no limite por ordem", () => {
	const ctx = { ...CTX, refPrice: 60000, bestBid: 59999, baseFree: 1, maxNotional: 1000 };
	// 0.08 × 12000 = 960 (passaria), mas executa a ~60000 = ~4800 USDT
	const cheap = validateOrder({ side: "SELL", type: "LIMIT", price: "12000", quantity: "0.08" }, FILTERS, ctx);
	assert.match(cheap.errors.join(), /limite por ordem configurado \(1000 USDT\): vendendo abaixo do mercado.*≈ 4800\.00 USDT/);
	assert.equal(cheap.order, null);
	const stop = validateOrder({ side: "SELL", type: "STOP_LOSS_LIMIT", price: "12000", stopPrice: "12100", quantity: "0.08" }, FILTERS, ctx);
	assert.match(stop.errors.join(), /limite por ordem/);
	// venda acima do mercado: conta o preço digitado (o maior)
	assert.match(validateOrder({ side: "SELL", type: "LIMIT", price: "70000", quantity: "0.015" }, FILTERS, ctx).errors.join(), /limite por ordem configurado \(1000 USDT\)\./);
	assert.deepEqual(validateOrder({ side: "SELL", type: "LIMIT", price: "61000", quantity: "0.01" }, FILTERS, ctx).errors, []);
});

test("floorToStep: valor que já está no passo nunca perde um passo (aritmética exata), inclusive com 8 casas", () => {
	assert.equal(floorToStep("685.74905279", "0.00000001"), "685.74905279"); // caso achado na revisão
	assert.equal(floorToStep(685.74905279, "0.00000001"), "685.74905279");
	assert.equal(floorToStep("123456789.12345678", "0.00000001"), "123456789.12345678");
	assert.equal(floorToStep("0.1", "0.00000001"), "0.10000000");
	// varredura: k × passo, como texto e como número, tem de voltar igual
	let seed = 12345;
	const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
	for (const [step, d] of [["0.00000001", 8], ["0.00001000", 5], ["0.01000000", 2], ["1.00000000", 0]]) {
		for (let i = 0; i < 2000; i++) {
			const k = BigInt(Math.floor(rand() * 1e11));
			const units = k * BigInt(10 ** d === 1 ? 1 : Number(BigInt(Math.round(Number(step) * 10 ** d))));
			const s = units.toString().padStart(d + 1, "0");
			const text = d ? `${s.slice(0, -d)}.${s.slice(-d)}` : s;
			if (Number(text) <= 0) continue;
			assert.equal(floorToStep(text, step), text, `${text} / ${step}`);
		}
	}
});

test("roundToStep: múltiplo mais próximo do passo, nunca zero", () => {
	assert.equal(roundToStep(47751.1689, "0.01000000"), "47751.17");
	assert.equal(roundToStep(47751.1612, "0.01000000"), "47751.16");
	assert.equal(roundToStep(47751.17, "0.01000000"), "47751.17");
	assert.equal(roundToStep(0.00001234, "0.00000100"), "0.000012");
	assert.equal(roundToStep(0.001, "0.01"), "0.01");
	assert.equal(roundToStep(0, "0.01"), "0");
	assert.equal(roundToStep(-5, "0.01"), "0");
	assert.equal(roundToStep(1.5, "0"), "1.5");
});

test("stepBy: anda um passo exato do par, sem ficar negativo", () => {
	assert.equal(stepBy(47464.73, "0.01000000", 1), "47464.74");
	assert.equal(stepBy(47464.73, "0.01000000", -1), "47464.72");
	assert.equal(stepBy(0.2, "0.1", 1), "0.3"); // 0.2 + 0.1 = 0.30000000000000004
	assert.equal(stepBy(0, "0.00001000", 1), "0.00001");
	assert.equal(stepBy(0, "0.00001000", -1), "0.00000");
	assert.equal(stepBy(7, "5", -1), "5"); // fora do passo: desce ao múltiplo logo abaixo
	assert.equal(stepBy(7, "5", 1), "10");
	assert.equal(stepBy(1.5, "0", 1), "1.5"); // passo 0 = sem regra
});

test("balancePercent: parte do saldo usada, entre 0 e 100", () => {
	assert.equal(balancePercent(250, 1000), 25);
	assert.equal(balancePercent(2000, 1000), 100);
	assert.equal(balancePercent(null, 1000), 0);
	assert.equal(balancePercent(10, 0), 0);
});

test("sliderStep/sliderQuantity: a barra para só em quantidades possíveis", () => {
	const step = "0.00001000";
	const price = 35566.66;
	const lot = sliderStep(8.13, price, step);
	assert.ok(Math.abs(lot - 4.3747) < 0.001);
	// cada posição dá a própria quantidade, e o total dela volta à mesma quantidade (não perde um passo)
	for (let n = 1; n <= Math.floor(100 / lot); n++) {
		const quantity = sliderQuantity(Number((n * lot).toFixed(10)), lot, step);
		assert.equal(Number(quantity), Number((n * 0.00001).toFixed(5)));
		assert.equal(fitTotal(Number(quantity) * price, price, step).quantity, quantity);
	}
	assert.equal(sliderStep(1000, price, step), 1); // passo pequeno perto do saldo: de 1 em 1%
	assert.ok(Math.abs(sliderStep(0.0002, 1, step) - 5) < 1e-9); // venda: saldo na moeda
	assert.equal(sliderStep(0, price, step), 1);
	assert.equal(sliderStep(8.13, price, "0"), 1);
});

test("fitTotal: quantidade no passo do par e o total real dela", () => {
	assert.deepEqual(fitTotal(5.28, 35642.99, "0.00001000"), { quantity: "0.00014", total: "4.99" });
	assert.deepEqual(fitTotal(8.13, 35642.99, "0.00001000"), { quantity: "0.00022", total: "7.84" });
	assert.deepEqual(fitTotal(5, 50000, "0.00001000"), { quantity: "0.00010", total: "5.00" });
	assert.deepEqual(fitTotal(0.1, 35642.99, "0.00001000"), { quantity: "0.00000", total: null });
	assert.deepEqual(fitTotal(null, 35642.99, "0.00001000"), { quantity: "", total: null });
	assert.deepEqual(fitTotal(5, 0, "0.00001000"), { quantity: "", total: null });
});

const BUY = { side: "BUY", type: "LIMIT", price: 49000, quantity: 0.001 };
const BOOK = { ...CTX, bestBid: 49999, bestAsk: 50001 };

test("TP/SL: disparos válidos entram na ordem, arredondados ao passo, com o aviso", () => {
	const r = validateOrder({ ...BUY, bracket: { takeProfit: 52000.019, stopLoss: 47000 } }, FILTERS, BOOK);
	assert.deepEqual(r.errors, []);
	assert.equal(r.order.takeProfit, "52000.01");
	assert.equal(r.order.stopLoss, "47000.00");
	assert.ok(r.warnings.some((w) => /executar por inteiro/.test(w)));
	const onlySl = validateOrder({ ...BUY, bracket: { takeProfit: null, stopLoss: 47000 } }, FILTERS, BOOK);
	assert.ok(!("takeProfit" in onlySl.order));
});

test("TP/SL: erros", () => {
	const errorsOf = (bracket, extra = {}) => {
		const r = validateOrder({ ...BUY, ...extra, bracket }, FILTERS, BOOK);
		assert.equal(r.order, null);
		return r.errors.join(" ");
	};
	assert.match(errorsOf({ takeProfit: null, stopLoss: null }), /informe o take profit/);
	assert.match(errorsOf({ takeProfit: NaN, stopLoss: 47000 }), /take profit inválido/);
	assert.match(errorsOf({ takeProfit: 52000, stopLoss: NaN }), /stop loss inválido/);
	assert.match(errorsOf({ takeProfit: 49000, stopLoss: null }), /acima do preço da compra/);
	assert.match(errorsOf({ takeProfit: null, stopLoss: 49000 }), /abaixo do preço da compra/);
	// compra a 52.000 com o mercado em 50.001: executa em ~50.001, então um stop em 51.000 dispararia na hora
	assert.match(errorsOf({ takeProfit: null, stopLoss: 51000 }, { price: 52000 }), /abaixo do preço da compra/);
	assert.match(errorsOf({ takeProfit: null, stopLoss: 47000 }, { side: "SELL", price: 51000 }), /só vale para compra/);
	assert.match(errorsOf({ takeProfit: null, stopLoss: 47000 }, { type: "MARKET", quantity: null, quoteQty: 50 }), /só vale para compra/);
	// compra de 5,39 USDT passa no mínimo, mas a venda no stop ficaria abaixo de 5
	assert.match(errorsOf({ takeProfit: null, stopLoss: 40000 }, { quantity: 0.00011 }), /pequeno demais para TP\/SL/);
});

test("floorToStep: número que já está no passo nunca perde um passo (47464.74 virava 47464.73)", () => {
	assert.equal(floorToStep(47464.74, "0.01000000"), "47464.74");
	for (let i = 4_700_000; i < 4_720_000; i++) {
		const text = (i / 100).toFixed(2);
		assert.equal(floorToStep(Number(text), "0.01000000"), text);
	}
	for (let i = 1; i < 2000; i++) {
		const text = (i / 1e5).toFixed(5);
		assert.equal(floorToStep(Number(text), "0.00001000"), text);
	}
	assert.equal(floorToStep(0.1 * 3, "0.1"), "0.3");
	assert.equal(floorToStep(0.8 - 1e-16, "0.1"), "0.8"); // ruído para baixo
	assert.equal(floorToStep(1e-7, "0.00000001"), "0.00000010");
});

test("validateOrder: TP/SL fora da faixa de venda do par avisa, com o limite (caso real do PEPE, compra dentro da faixa)", () => {
	const pepe = parseFilters([
		{ filterType: "PRICE_FILTER", minPrice: "0.00000001", maxPrice: "0.10000000", tickSize: "0.00000001" },
		{ filterType: "LOT_SIZE", minQty: "1.00", maxQty: "92233720368.00", stepSize: "1.00" },
		{ filterType: "NOTIONAL", minNotional: "1.00000000", applyMinToMarket: true, maxNotional: "9000000.00000000", applyMaxToMarket: false, avgPriceMins: 5 },
		{ filterType: "PERCENT_PRICE_BY_SIDE", bidMultiplierUp: "1.2", bidMultiplierDown: "0.5", askMultiplierUp: "2", askMultiplierDown: "0.8", avgPriceMins: 5 },
	]);
	const rangeOf = (price, bracket) => {
		const r = validateOrder({ side: "BUY", type: "LIMIT", price, quantity: 426415, bracket }, pepe, { refPrice: 0.00000416, baseFree: 0, quoteFree: 4.52 });
		assert.ok(r.order, r.errors.join(" ")); // aviso, não bloqueio
		return r.warnings.filter((w) => /faixa|longe demais/.test(w));
	};
	const both = rangeOf("0.00000265", { takeProfit: "0.00000313", stopLoss: "0.00000237" });
	assert.equal(both.length, 2);
	assert.match(both[0], /^Take profit longe demais.*a partir de ≈ 0,00000333 /);
	assert.match(both[1], /^Stop loss longe demais/);
	assert.deepEqual(rangeOf("0.00000400", { takeProfit: "0.00000450", stopLoss: "0.00000333" }), []);
	assert.match(rangeOf("0.00000400", { takeProfit: "0.00000833" })[0], /vendas até ≈ 0,00000832 /);
});
