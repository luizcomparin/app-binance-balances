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

const PLAIN_DECIMAL = /^\d+(\.\d+)?$/;

// Texto decimal exato do valor: texto já decimal vem como está; número é lido com 15 algarismos, a
// precisão garantida do ponto flutuante (0.30000000000000004 → "0.3"; casas fixas não servem: 47464.74 com 12 casas
// vira "47464.739999999998" e perderia um passo). Inválido, negativo ou enorme = null.
export function decimalText(value) {
	if (typeof value === "string" && PLAIN_DECIMAL.test(value.trim())) return value.trim();
	const v = Number(value);
	if (!Number.isFinite(v) || v <= 0) return null;
	const short = String(Number(v.toPrecision(15)));
	const text = PLAIN_DECIMAL.test(short) ? short : v.toFixed(12); // muito pequeno: "1e-7" → casas fixas
	return PLAIN_DECIMAL.test(text) ? text : null;
}

// "685.74905279" com 8 casas → 68574905279n (corta o que passa de `d` casas: para positivos, é arredondar para baixo)
function toUnits(text, d) {
	const [int, frac = ""] = text.split(".");
	return BigInt(int + frac.padEnd(d, "0").slice(0, d));
}

/**
 * Arredonda PARA BAIXO ao múltiplo do passo, como texto sem notação científica ("0" se o valor não for positivo).
 * Conta em inteiros exatos (BigInt) sobre o texto decimal: nada de erro de ponto flutuante tirando um passo de um
 * valor que já está nele (o server usa esta função para conferir que o arredondamento é neutro).
 */
export function floorToStep(value, step) {
	const text = decimalText(value);
	if (!text || !(Number(text) > 0)) return "0";
	const d = decimalsOf(step);
	const stepUnits = PLAIN_DECIMAL.test(String(step).trim()) ? toUnits(String(step).trim(), d) : 0n;
	if (stepUnits <= 0n) return String(Number(Number(text).toFixed(8))); // passo 0 = sem regra
	const units = (toUnits(text, d) / stepUnits) * stepUnits;
	const digits = units.toString().padStart(d + 1, "0");
	return d ? `${digits.slice(0, -d)}.${digits.slice(-d)}` : digits;
}

/**
 * Um passo acima (dir > 0) ou abaixo do valor, sempre num múltiplo do passo e nunca negativo (setas dos campos).
 * Valor fora do passo: descer vai ao múltiplo logo abaixo. Passo 0 (sem regra) devolve o próprio valor.
 */
export function stepBy(value, step, dir) {
	const base = floorToStep(value, step);
	if (!(Number(step) > 0)) return base;
	const d = decimalsOf(step);
	const stepUnits = toUnits(String(step).trim(), d);
	const units = toUnits(base, d);
	let next = units + stepUnits;
	if (!(dir > 0)) next = Number(value) > Number(base) ? units : units - stepUnits;
	if (next < 0n) next = 0n;
	const digits = next.toString().padStart(d + 1, "0");
	return d ? `${digits.slice(0, -d)}.${digits.slice(-d)}` : digits;
}

/** Múltiplo do passo mais PRÓXIMO do valor, nunca zero (preço clicado no gráfico, que cai entre dois passos). */
export function roundToStep(value, step) {
	const below = floorToStep(value, step);
	if (!(Number(value) > 0) || !(Number(step) > 0)) return below;
	const above = stepBy(below, step, 1);
	return Number(below) > 0 && Number(value) - Number(below) < Number(above) - Number(value) ? below : above;
}

/** Quanto do saldo disponível a ordem usa, de 0 a 100 (posição da barra de %). */
export function balancePercent(used, available) {
	if (!(used > 0) || !(available > 0)) return 0;
	return Math.min(100, (used / available) * 100);
}

/**
 * Passo da barra de %: quanto do saldo vale UM passo de quantidade do par (0,00001 BTC a 35.566,66 com 8,13 USDT =
 * 4,37%), para o marcador só parar em quantidades que existem. Passo abaixo de 0,5% do saldo = 1 (de 1 em 1%: o
 * arredondamento da quantidade nem muda a % mostrada). `unitPrice` = preço na compra, 1 na venda (saldo já na moeda).
 */
export function sliderStep(available, unitPrice, qtyStep) {
	const lot = ((Number(qtyStep) * unitPrice) / available) * 100;
	return available > 0 && Number.isFinite(lot) && lot >= 0.5 ? lot : 1;
}

/** Quantidade da posição `percent` de uma barra com passo `lot` (sliderStep): nº inteiro de passos do par. */
export const sliderQuantity = (percent, lot, qtyStep) => floorToStep(Math.round(percent / lot) * Number(qtyStep), qtyStep);

/**
 * Quantidade que um total em USDT compra/vende no passo do par e o total REAL dela (o que a ordem vai usar):
 * 5,28 USDT a 35.642,99 → 0,00014 BTC = 4,99 USDT. total = null se nem um passo cabe no valor.
 */
export function fitTotal(total, price, step) {
	if (!(total > 0) || !(price > 0)) return { quantity: "", total: null };
	const quantity = floorToStep(total / price, step);
	return { quantity, total: Number(quantity) > 0 ? (Number(quantity) * price).toFixed(2) : null };
}

// margem para a taxa ao conferir se a venda do TP/SL passa nos mínimos do par (ela vende o que a compra recebeu)
const FEE_MARGIN = 0.002;

/** Erros do TP/SL de uma compra limite. Escreve em `order` os disparos arredondados ao passo. */
function validateBracket(bracket, { order, price, qty, f, opposite }) {
	if (bracket.takeProfit == null && bracket.stopLoss == null) return ["TP/SL ligado: informe o take profit, o stop loss ou os dois (ou desmarque)."];
	const errors = [];
	const read = (field, label) => {
		if (bracket[field] == null) return 0;
		const text = floorToStep(bracket[field], f.tickSize);
		const v = Number(text);
		if (!(v > 0)) errors.push(`Preço de ${label} inválido.`);
		else if (f.minPrice && v < f.minPrice) errors.push(`Preço de ${label} abaixo do mínimo do par (${f.minPrice}).`);
		else if (f.maxPrice && v > f.maxPrice) errors.push(`Preço de ${label} acima do máximo do par (${f.maxPrice}).`);
		else order[field] = text;
		return v;
	};
	const tp = read("takeProfit", "take profit");
	const sl = read("stopLoss", "stop loss");
	if (tp > 0 && price > 0 && tp <= price) errors.push("Take profit precisa ficar acima do preço da compra.");
	// compra acima do mercado executa pelo preço do mercado: o stop tem de ficar abaixo DELE, senão dispara na hora
	const entry = opposite > 0 ? Math.min(price, opposite) : price;
	if (sl > 0 && entry > 0 && sl >= entry) errors.push("Stop loss precisa ficar abaixo do preço da compra (e do preço atual, se ela executar na hora).");
	// a Binance só confere a venda depois da compra: se ela não passar nos filtros, a posição fica sem proteção
	if (qty > 0) {
		const net = Number(floorToStep(qty * (1 - FEE_MARGIN), f.marketStepSize));
		const lowest = sl > 0 ? sl : tp;
		if (net < f.marketMinQty || (f.applyMinToMarket && f.minNotional && lowest > 0 && net * lowest < f.minNotional)) {
			errors.push(`Valor pequeno demais para TP/SL: a venda, já sem a taxa, ficaria abaixo do mínimo do par (${f.minNotional} USDT).`);
		}
		if (f.marketMaxQty && net > f.marketMaxQty) errors.push(`Quantidade acima do máximo do par para o TP/SL, que vende a mercado (${f.marketMaxQty}).`);
	}
	return errors;
}

// TP e SL são vendas: o disparo também precisa caber na faixa de venda do par (PERCENT_PRICE_BY_SIDE), que é em torno do
// preço ATUAL, não do preço da compra. Só aviso, porque a Binance usa a média recente e aqui só há o último preço
function bracketRangeWarnings(order, f, ref) {
	if (!(ref > 0)) return [];
	const text = (v) => Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 8 });
	const lowest = ref * f.askDown;
	const floor = floorToStep(lowest, f.tickSize);
	const min = Number(floor) < lowest ? stepBy(floor, f.tickSize, 1) : floor;
	const max = floorToStep(ref * f.askUp, f.tickSize);
	return [["Take profit", order.takeProfit], ["Stop loss", order.stopLoss]].flatMap(([label, trigger]) => {
		if (!trigger) return [];
		if (f.askDown && Number(trigger) < Number(min)) return [`${label} longe demais do preço atual: neste par, a Binance só aceita vendas a partir de ≈ ${text(min)} agora e deve recusar a ordem inteira.`];
		if (f.askUp && Number(trigger) > Number(max)) return [`${label} longe demais do preço atual: neste par, a Binance só aceita vendas até ≈ ${text(max)} agora e deve recusar a ordem inteira.`];
		return [];
	});
}

const LARGE_SHARE = 0.5; // acima disso do saldo disponível, a boleta avisa

const pct = (x) => `${(x * 100).toFixed(1).replace(".", ",")}%`;

/**
 * Valida a ordem da boleta.
 *   input: { side: "BUY"|"SELL", type: "LIMIT"|"MARKET"|"STOP_LOSS_LIMIT"|"LIMIT_MAKER",
 *            price?, stopPrice?, quantity?, quoteQty?, bracket?: { takeProfit?, stopLoss? } } (números ou textos)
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

	// TP/SL (só compra limite)
	if (input.bracket) {
		if (side !== "BUY" || (type !== "LIMIT" && type !== "LIMIT_MAKER")) errors.push("TP/SL só vale para compra com preço limite.");
		else {
			errors.push(...validateBracket(input.bracket, { order, price, qty, f, opposite: Number(ctx.bestAsk) || ref }));
			warnings.push(...bracketRangeWarnings(order, f, ref));
			warnings.push("O TP/SL só entra quando a compra executar por inteiro, e vende a mercado: o preço final pode ser diferente do disparo.");
		}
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
		const atPrice = ctx.bestAsk || ctx.bestBid ? `no preço d${bookName}` : "no preço atual";
		if (type === "LIMIT_MAKER" && crosses) errors.push(`Ordem só-maker que cruza ${bookName} (${opposite}): a Binance recusaria.`);
		else if (type === "LIMIT" && crosses) {
			warnings.push(
				side === "BUY"
					? `Compra ${atPrice} (${opposite}) ou acima: executa na hora, como taker.`
					: `Venda ${atPrice} (${opposite}) ou abaixo: executa na hora, como taker.`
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
