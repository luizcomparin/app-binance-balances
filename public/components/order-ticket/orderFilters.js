// Filtros do par e validação da ordem na boleta (módulo puro: sem DOM e sem rede).
// Arredonda preço e quantidade para os passos do par e aponta, antes de enviar, o que a Binance recusaria.
// Ver docs/funcionalidades/negociacao.md e os filtros em developers.binance.com (Filters).

const num = (v) => (v === undefined || v === null || v === "" ? 0 : Number(v));

/** Lê os filtros do exchangeInfo do par num objeto simples (0 = regra desligada). */
export function parseFilters(filters = []) {
	const by = Object.fromEntries(filters.map((f) => [f.filterType, f]));
	const price = by.PRICE_FILTER || {};
	const lot = by.LOT_SIZE || {};
	const market = by.MARKET_LOT_SIZE || {};
	const notional = by.NOTIONAL || {};
	const minNotional = by.MIN_NOTIONAL || {};
	const pps = by.PERCENT_PRICE_BY_SIDE || {};
	return {
		tickSize: String(price.tickSize ?? "0"),
		minPrice: num(price.minPrice),
		maxPrice: num(price.maxPrice),
		stepSize: String(lot.stepSize ?? "0"),
		minQty: num(lot.minQty),
		maxQty: num(lot.maxQty),
		marketStepSize: num(market.stepSize) > 0 ? String(market.stepSize) : String(lot.stepSize ?? "0"),
		marketMinQty: num(market.minQty) || num(lot.minQty),
		marketMaxQty: num(market.maxQty) || num(lot.maxQty),
		minNotional: num(notional.minNotional ?? minNotional.minNotional),
		maxNotional: num(notional.maxNotional),
		applyMinToMarket: notional.applyMinToMarket ?? minNotional.applyToMarket ?? true,
		applyMaxToMarket: notional.applyMaxToMarket ?? false,
		bidUp: num(pps.bidMultiplierUp),
		bidDown: num(pps.bidMultiplierDown),
		askUp: num(pps.askMultiplierUp),
		askDown: num(pps.askMultiplierDown),
	};
}

/** Casas decimais de um passo ("0.00100000" → 3, "1.00000000" → 0). */
export function decimalsOf(step) {
	const s = String(step);
	const dot = s.indexOf(".");
	if (dot < 0) return 0;
	return s.slice(dot + 1).replace(/0+$/, "").length;
}

/** Arredonda PARA BAIXO ao múltiplo do passo, como texto sem notação científica ("0" se o passo for 0). */
export function floorToStep(value, step) {
	const v = Number(value);
	if (!Number.isFinite(v) || v <= 0) return "0";
	const d = decimalsOf(step);
	const scale = 10 ** d;
	const stepUnits = Math.round(Number(step) * scale);
	if (!(stepUnits > 0)) return String(Number(v.toFixed(8)));
	// arredonda o produto antes do floor: 0.3 * 10 = 2.9999999999999996 não pode virar 2
	const units = Math.floor(Math.round(v * scale * 1e6) / 1e6 / stepUnits) * stepUnits;
	return (units / scale).toFixed(d);
}

const LARGE_SHARE = 0.5; // acima disso do saldo disponível, a boleta avisa

const pct = (x) => `${(x * 100).toFixed(1).replace(".", ",")}%`;

/**
 * Valida a ordem da boleta.
 *   input: { side: "BUY"|"SELL", type: "LIMIT"|"MARKET"|"STOP_LOSS_LIMIT"|"LIMIT_MAKER",
 *            price?, stopPrice?, quantity?, quoteQty? } (números ou textos)
 *   f: parseFilters(...); ctx: { refPrice, bestBid?, bestAsk?, baseFree, quoteFree, maxNotional? }
 *   (bestBid/bestAsk: melhores ofertas do livro; sem elas, o "executa na hora" usa o último preço)
 * Devolve { order, notional, errors, warnings }. order vem no formato da rota /trading/order/test
 * (preço e quantidade já arredondados para os passos), ou null se houver erro.
 */
export function validateOrder(input, f, ctx) {
	const errors = [];
	const warnings = [];
	const side = input.side === "SELL" ? "SELL" : "BUY";
	const type = input.type;
	const ref = Number(ctx.refPrice) || 0;
	const isMarket = type === "MARKET";
	const order = { side, type };

	// preço (ordens com preço)
	let price = 0;
	if (!isMarket) {
		const p = floorToStep(input.price, f.tickSize);
		price = Number(p);
		if (!(price > 0)) errors.push("Informe o preço.");
		else {
			if (f.minPrice && price < f.minPrice) errors.push(`Preço abaixo do mínimo do par (${f.minPrice}).`);
			if (f.maxPrice && price > f.maxPrice) errors.push(`Preço acima do máximo do par (${f.maxPrice}).`);
			order.price = p;
		}
	}

	// disparo (stop-limite)
	if (type === "STOP_LOSS_LIMIT") {
		const s = floorToStep(input.stopPrice, f.tickSize);
		const stop = Number(s);
		if (!(stop > 0)) errors.push("Informe o preço de disparo (stop).");
		else {
			order.stopPrice = s;
			if (ref > 0 && side === "SELL" && stop >= ref) warnings.push("Stop de venda acima do preço atual: a ordem dispara na hora.");
			if (ref > 0 && side === "BUY" && stop <= ref) warnings.push("Stop de compra abaixo do preço atual: a ordem dispara na hora.");
		}
	}

	// quantidade (ou valor em USDT, só a mercado)
	let qty = 0;
	let notional = 0;
	// compra a mercado só pelo valor em USDT: por quantidade, o gasto real depende da execução (livro raso, deslize) e
	// poderia passar do limite por ordem conferido com o preço de referência
	if (isMarket && side === "BUY" && Number(input.quantity) > 0) {
		errors.push("Compra a mercado: informe o valor em USDT (Total); assim o gasto fica limitado exatamente.");
	}
	const useQuote = isMarket && Number(input.quoteQty) > 0 && !(Number(input.quantity) > 0);
	if (useQuote) {
		const q = Number(Number(input.quoteQty).toFixed(8));
		order.quoteOrderQty = String(q);
		notional = q;
		qty = ref > 0 ? q / ref : 0;
	} else {
		const step = isMarket ? f.marketStepSize : f.stepSize;
		const qText = floorToStep(input.quantity, step);
		qty = Number(qText);
		const minQ = isMarket ? f.marketMinQty : f.minQty;
		const maxQ = isMarket ? f.marketMaxQty : f.maxQty;
		if (!(qty > 0)) errors.push("Informe a quantidade (depois de arredondar ao passo do par, ela ficou zero).");
		else {
			if (minQ && qty < minQ) errors.push(`Quantidade abaixo do mínimo do par (${minQ}).`);
			if (maxQ && qty > maxQ) errors.push(`Quantidade acima do máximo do par (${maxQ}).`);
			order.quantity = qText;
		}
		notional = qty * (isMarket ? ref : price);
	}

	// valor mínimo/máximo da ordem
	if (notional > 0) {
		const minApplies = !isMarket || f.applyMinToMarket;
		const maxApplies = !isMarket || f.applyMaxToMarket;
		if (minApplies && f.minNotional && notional < f.minNotional) errors.push(`Valor da ordem abaixo do mínimo do par (${f.minNotional} USDT).`);
		if (maxApplies && f.maxNotional && notional > f.maxNotional) errors.push(`Valor da ordem acima do máximo do par (${f.maxNotional} USDT).`);
		// limite do app (TRADING_MAX_ORDER_USDT): vale para todo tipo de ordem. Na VENDA com preço (limite, stop-limite),
		// o valor real pode ser maior que quantidade × preço digitado: um preço abaixo do mercado executa na hora pelo
		// melhor preço de compra. Por isso o teto usa o maior entre o preço digitado, o atual e a melhor oferta de compra.
		const capNotional = side === "SELL" && !isMarket ? qty * Math.max(price, ref, Number(ctx.bestBid) || 0) : notional;
		if (ctx.maxNotional && capNotional > ctx.maxNotional) {
			errors.push(`Valor da ordem acima do limite por ordem configurado (${ctx.maxNotional} USDT)${capNotional > notional ? `: vendendo abaixo do mercado, ela executa pelo preço atual (≈ ${capNotional.toFixed(2)} USDT)` : ""}.`);
		}
	}

	// saldo disponível (e aviso de ordem grande: mais da metade do saldo)
	const available = side === "BUY" ? Number(ctx.quoteFree) : Number(ctx.baseFree);
	const used = side === "BUY" ? notional : qty;
	if (ctx[side === "BUY" ? "quoteFree" : "baseFree"] != null && used > 0) {
		if (used > available * 1.000001) {
			errors.push(side === "BUY" ? "Saldo em USDT insuficiente para esta compra." : "Saldo da moeda insuficiente para esta venda.");
		} else if (available > 0 && used / available > LARGE_SHARE) {
			warnings.push(`Esta ordem usa ${pct(used / available)} do saldo ${side === "BUY" ? "em USDT" : "da moeda"}.`);
		}
	}

	// preço em relação ao preço atual
	if (!isMarket && price > 0 && ref > 0) {
		// cruza o livro: compra no preço da melhor oferta de venda ou acima (venda: da melhor de compra ou abaixo)
		const opposite = side === "BUY" ? Number(ctx.bestAsk) || ref : Number(ctx.bestBid) || ref;
		const crosses = (side === "BUY" && price >= opposite) || (side === "SELL" && price <= opposite);
		const bookName = ctx.bestAsk || ctx.bestBid ? (side === "BUY" ? "a melhor oferta de venda" : "a melhor oferta de compra") : "o preço atual";
		if (type === "LIMIT_MAKER" && crosses) errors.push(`Ordem só-maker que cruza ${bookName} (${opposite}): a Binance recusaria.`);
		else if (type === "LIMIT" && crosses) {
			warnings.push(
				side === "BUY"
					? `Compra no preço d${bookName.slice(1)} (${opposite}) ou acima: executa na hora, como taker.`
					: `Venda no preço d${bookName.slice(1)} (${opposite}) ou abaixo: executa na hora, como taker.`
			);
		}
		const dist = Math.abs(price / ref - 1);
		if (dist > 0.1) warnings.push(`Preço ${pct(dist)} distante do preço atual.`);
		const [up, down] = side === "BUY" ? [f.bidUp, f.bidDown] : [f.askUp, f.askDown];
		if ((up && price > ref * up) || (down && price < ref * down)) {
			warnings.push("Preço fora da faixa permitida em torno da média recente: a Binance deve recusar.");
		}
	}

	return { order: errors.length ? null : order, notional, errors, warnings };
}
