// Regras de negócio da negociação, com as dependências recebidas (request, contexto, estado): testável
// sem rede e sem .env. A instância usada pelo app é montada em services/trading.js.
// Tudo o que mexe com dinheiro está coberto por test/server/tradingService.test.js. Princípio: se algo sair do
// esperado, ERRO (nunca seguir em silêncio):
//   - modo "Negociável" desligado → nada passa;
//   - uma operação de escrita por vez (outra simultânea = erro 409);
//   - a ordem é REVALIDADA no server com os filtros do par, o preço, o livro, o saldo e o limite por ordem
//     (TRADING_MAX_ORDER_USDT); valor fora do passo do par é recusado, nunca arredondado em silêncio;
//   - a resposta da Binance tem de conferir com o que foi enviado (par, lado, tipo, id, quantidade, preço);
//   - nunca reenvia: resultado desconhecido → consulta pelo clientOrderId; sem confirmação, TRAVA novas ordens
//     até a ordem ser esclarecida (consulta seguinte que a encontre, ou que confirme que não existe);
//   - cancelamento confere o status CANCELED de cada ordem;
//   - CONTA REAL: ao ligar o modo e antes de cada ordem, confere as permissões da chave (só leitura + trading
//     Spot; saque, transferências, margem, futuros etc. = recusa) e que a conta NÃO é a principal (uid diferente).
import { TradingError } from "./errors.js";
import {
	binanceErrorMessage,
	bracketLegs,
	bracketSupport,
	buildBracketRequest,
	canTradeSymbol,
	checkTradingAccount,
	checkTradingKeyRestrictions,
	listClientIdOf,
	normalizeOrderInput,
} from "./guards.js";
import { parseFilters, validateOrder } from "../../public/components/order-ticket/orderFilters.js";
import { editBlocked, freedByCancel, isUnchanged, stopReached } from "../../public/components/order-edit/orderEdit.js";

const QUOTE = "USDT";
const ORDER_ID = /^\d{1,20}$/;
const SYMBOL = /^[A-Z0-9]{2,20}$/;
const EXCHANGE_INFO_TTL_MS = 10 * 60 * 1000;
const COMMISSION_TTL_MS = 10 * 60 * 1000;
const DEAD_STATUSES = new Set(["REJECTED", "EXPIRED", "EXPIRED_IN_MATCH", "CANCELED"]);
const REAL_CHECK_TTL_MS = 60 * 1000; // conferência da chave/conta real reaproveitada por 1 min entre ordens

const hintOf = (key) => (key ? `…${key.slice(-4)}` : null);
// resposta de LISTA de ordens (OCO etc.): tem listOrderStatus. Ordem comum também traz orderListId (-1), então
// orderListId NÃO serve para distinguir
const isListResponse = (o) => o?.listOrderStatus != null;
const positive = (v) => Number.isFinite(Number(v)) && Number(v) > 0;

export function createTradingService({
	request,
	lastOrderCounts = () => ({}),
	getContext,
	isEnabled,
	setEnabled,
	cache = (key, ttl, fn) => fn(),
	sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
	now = () => Date.now(),
	getMainAccountUid = async () => {
		throw new Error("conta principal não informada");
	},
	reconcileTries = 3,
	reconcileWaitMs = 1000,
	unresolvedGraceMs = 10000, // "não existe" só vale depois desse tempo (a Binance pode demorar a registrar)
}) {
	let busy = false;
	// ordem com resultado desconhecido: { symbol, clientOrderId, params e bracket (o que foi enviado), at, reason, needsAck }
	// needsAck = só sai com a confirmação explícita da pessoa (acknowledgeUnresolved), nunca sozinha
	let unresolved = null;

	// ---- status e modo ----

	function status() {
		const ctx = getContext();
		return {
			env: ctx.env,
			configured: ctx.configured,
			keyType: ctx.keyType,
			keyHint: hintOf(ctx.apiKey),
			enabled: isEnabled(),
			maxOrderUsdt: ctx.maxOrderUsdt ?? null,
			unresolved: unresolved && {
				symbol: unresolved.symbol,
				clientOrderId: unresolved.clientOrderId,
				reason: unresolved.reason,
				needsAck: unresolved.needsAck,
			},
			error: ctx.error ?? ctx.tradingError ?? null, // qualquer um impede negociar
		};
	}

	// cada pedido de troca de modo ganha um número; um "ligar" que terminou as conferências depois de outro pedido
	// (ex.: um "desligar" no meio) não liga: o último pedido vale
	let modeRequest = 0;
	// número do pedido mais recente que "bloqueia" ligar: um desligar, ou um ligar que FALHOU nas conferências.
	// Um "ligar" só vale se nenhum desses veio depois dele (dois "ligar" bem-sucedidos no meio não se anulam)
	let lastBlockingRequest = 0;

	async function setMode(body) {
		if (typeof body?.enabled !== "boolean") throw new TradingError("Informe enabled: true ou false.");
		const mine = ++modeRequest;
		if (!body.enabled) {
			lastBlockingRequest = mine;
			setEnabled(false);
			return status();
		}
		try {
			const account = await request("GET", "/api/v3/account", { omitZeroBalances: true });
			if (account?.canTrade !== true) {
				throw new TradingError("Esta chave não pode negociar: ligue a permissão de trading Spot no gerenciamento de API.", { status: 409 });
			}
			if (getContext().env === "real") await checkRealAccount(account);
		} catch (err) {
			lastBlockingRequest = Math.max(lastBlockingRequest, mine);
			// a conferência falhou: se o modo já estava ligado (outra aba), ele DESLIGA (a chave/conta não passou agora)
			if (isEnabled()) {
				setEnabled(false);
				err.message = `${err.message} O modo Negociável foi desligado.`;
			}
			throw err;
		}
		if (lastBlockingRequest > mine) {
			throw new TradingError("O modo foi alterado enquanto a chave era conferida: nada foi ligado. Tente de novo.", { status: 409 });
		}
		setEnabled(true);
		return status();
	}

	// Conta real: permissões da chave + conta diferente da principal. Qualquer problema (ou falha ao conferir) = erro.
	async function checkRealAccount(account) {
		const [restrictions, mainUid] = await Promise.all([
			request("GET", "/sapi/v1/account/apiRestrictions"),
			getMainAccountUid().catch((err) => {
				throw new TradingError(`Não foi possível ler a conta principal para conferir a conta de negociação: ${err.message}`, { status: 409 });
			}),
		]);
		const problems = [...checkTradingKeyRestrictions(restrictions), ...checkTradingAccount(account, mainUid)];
		if (problems.length) throw new TradingError(`Negociação na conta real recusada: ${problems.join("; ")}.`, { status: 409 });
	}

	function requireEnabled() {
		if (!isEnabled()) {
			throw new TradingError("A negociação está desligada (\"Negociação off\"). Ligue o modo Negociável no topo para continuar.", { status: 403 });
		}
	}

	async function exclusive(fn) {
		if (busy) throw new TradingError("Outra operação de negociação está em andamento: aguarde a resposta dela.", { status: 409 });
		busy = true;
		try {
			return await fn();
		} finally {
			busy = false;
		}
	}

	// ---- dados do par, do mercado e da conta (cada um conferido: dado estranho = erro) ----

	function symbolOf(asset) {
		const a = String(asset ?? "").toUpperCase();
		if (!/^[A-Z0-9]{1,20}$/.test(a)) throw new TradingError("Moeda inválida.");
		return `${a}${QUOTE}`;
	}

	function assetOfSymbol(symbol) {
		if (!SYMBOL.test(symbol) || !symbol.endsWith(QUOTE) || symbol.length <= QUOTE.length) {
			throw new TradingError(`Só pares em ${QUOTE} são aceitos.`);
		}
		return symbol.slice(0, -QUOTE.length);
	}

	async function symbolInfo(symbol) {
		const { env } = getContext();
		const info = await cache(`trading:${env}:exchangeInfo:${symbol}`, EXCHANGE_INFO_TTL_MS, () =>
			request("GET", "/api/v3/exchangeInfo", { symbol }, { signed: false })
		).catch((err) => {
			if (err.binanceCode === "-1121") throw new TradingError(`O par ${symbol} não existe no ambiente ${env}.`, { status: 404 });
			throw err;
		});
		const sym = info?.symbols?.[0];
		if (!sym || sym.symbol !== symbol) throw new TradingError(`O par ${symbol} não existe no ambiente ${env}.`, { status: 404 });
		if (sym.quoteAsset !== QUOTE) throw new TradingError(`O par ${symbol} não é cotado em ${QUOTE}.`);
		if (!Array.isArray(sym.filters)) throw new TradingError(`Resposta inválida da Binance para os filtros de ${symbol}.`, { status: 502 });
		return sym;
	}

	async function marketOf(symbol) {
		const [ticker, book] = await Promise.all([
			request("GET", "/api/v3/ticker/price", { symbol }, { signed: false }),
			request("GET", "/api/v3/ticker/bookTicker", { symbol }, { signed: false }),
		]);
		if (!positive(ticker?.price)) throw new TradingError(`Preço inválido recebido da Binance para ${symbol}.`, { status: 502 });
		return {
			price: Number(ticker.price),
			bestBid: positive(book?.bidPrice) ? Number(book.bidPrice) : null,
			bestAsk: positive(book?.askPrice) ? Number(book.askPrice) : null,
		};
	}

	async function accountOf() {
		const account = await request("GET", "/api/v3/account", { omitZeroBalances: true });
		if (!Array.isArray(account?.balances)) throw new TradingError("Resposta inválida da Binance para os saldos da conta.", { status: 502 });
		const balanceOf = (a) => {
			const b = account.balances.find((x) => x.asset === a);
			const free = Number(b?.free ?? 0);
			const locked = Number(b?.locked ?? 0);
			if (!Number.isFinite(free) || !Number.isFinite(locked)) throw new TradingError(`Saldo inválido recebido da Binance para ${a}.`, { status: 502 });
			return { free, locked };
		};
		return { canTrade: account.canTrade === true, balanceOf, raw: account };
	}

	// A conta pode negociar o par (grupos de negociação)? Dado ausente ou malformado = erro
	function symbolAllowed(account, sym) {
		try {
			return canTradeSymbol(account?.permissions, sym.permissionSets);
		} catch (err) {
			throw new TradingError(`Não foi possível conferir a permissão para ${sym.symbol}: ${err.message}.`, { status: 502 });
		}
	}

	// Taxas da conta no par, só para a ESTIMATIVA da boleta: falhar aqui não impede negociar (a boleta mostra o motivo)
	async function commissionOf(symbol) {
		const { env } = getContext();
		try {
			const c = await cache(`trading:${env}:commission:${symbol}`, COMMISSION_TTL_MS, () => request("GET", "/api/v3/account/commission", { symbol }));
			if (c?.symbol !== symbol) throw new Error("resposta de outro par");
			return { commission: c, commissionError: null };
		} catch (err) {
			return { commission: null, commissionError: err.message };
		}
	}

	// ---- boleta ----

	async function ticket(asset) {
		requireEnabled();
		const { env, maxOrderUsdt } = getContext();
		const symbol = symbolOf(asset);
		const sym = await symbolInfo(symbol);
		const [market, account, fees] = await Promise.all([marketOf(symbol), accountOf(), commissionOf(symbol)]);
		return {
			env,
			symbol,
			status: sym.status,
			baseAsset: sym.baseAsset,
			quoteAsset: sym.quoteAsset,
			orderTypes: sym.orderTypes,
			filters: sym.filters,
			...market,
			...fees,
			bnbFree: account.balanceOf("BNB").free, // com BNB e o desconto ligado, a taxa sai em BNB
			bracketSupport: bracketSupport(sym),
			canTrade: account.canTrade,
			symbolAllowed: symbolAllowed(account.raw, sym),
			maxOrderUsdt: maxOrderUsdt ?? null,
			balances: { [sym.baseAsset]: account.balanceOf(sym.baseAsset), [sym.quoteAsset]: account.balanceOf(sym.quoteAsset) },
		};
	}

	// ---- validação no server (a mesma da boleta, com dados buscados aqui) ----

	// replaces = ordem que esta vai substituir: o saldo preso nela conta como livre
	async function validateOnServer(params, bracket = null, replaces = null) {
		assetOfSymbol(params.symbol);
		const sym = await symbolInfo(params.symbol);
		if (sym.status !== "TRADING") throw new TradingError(`O par ${params.symbol} não está negociando agora (status ${sym.status}).`, { status: 409 });
		if (Array.isArray(sym.orderTypes) && !sym.orderTypes.includes(params.type)) {
			throw new TradingError(`O par ${params.symbol} não aceita ordens do tipo ${params.type}.`);
		}
		if (bracket) {
			const support = bracketSupport(sym);
			if (!(bracket.takeProfit && bracket.stopLoss ? support.both : support.single)) {
				throw new TradingError(`O par ${params.symbol} não aceita compra com TP/SL.`);
			}
		}
		const [market, account] = await Promise.all([marketOf(params.symbol), accountOf()]);
		if (!account.canTrade) throw new TradingError("A conta de negociação não pode negociar agora (canTrade = false).", { status: 409 });
		if (!symbolAllowed(account.raw, sym)) {
			throw new TradingError(`A conta de negociação não tem permissão para negociar ${params.symbol}.`, { status: 409 });
		}
		// conta real: a chave pode ter ganhado uma permissão no site depois de o modo ser ligado
		if (getContext().env === "real") await cache(`trading:real:check`, REAL_CHECK_TTL_MS, () => checkRealAccount(account.raw));
		const { maxOrderUsdt } = getContext();
		if (!positive(maxOrderUsdt)) throw new TradingError("Limite por ordem (TRADING_MAX_ORDER_USDT) não configurado.", { status: 409 });

		const input = {
			side: params.side,
			type: params.type,
			price: params.price ?? null,
			stopPrice: params.stopPrice ?? null,
			quantity: params.quantity ?? null,
			quoteQty: params.quoteOrderQty ?? null,
			bracket,
		};
		const freed = replaces ? freedByCancel(replaces) : { base: 0, quote: 0 };
		const r = validateOrder(input, parseFilters(sym.filters), {
			refPrice: market.price,
			bestBid: market.bestBid,
			bestAsk: market.bestAsk,
			baseFree: account.balanceOf(sym.baseAsset).free + freed.base,
			quoteFree: account.balanceOf(sym.quoteAsset).free + freed.quote,
			maxNotional: maxOrderUsdt,
		});
		const stopError = replaces && stopReached(params, market.price);
		const errors = stopError ? [...r.errors, stopError] : r.errors;
		if (errors.length) throw new TradingError(errors.join(" "));
		// o arredondamento ao passo do par tem de ser neutro: se mudou algo, o valor estava fora do passo
		for (const field of ["price", "stopPrice", "quantity", "quoteOrderQty"]) {
			if (params[field] != null && Number(r.order?.[field]) !== Number(params[field])) {
				throw new TradingError(`Valor fora do passo do par em "${field}" (${params[field]}): atualize a boleta e tente de novo.`);
			}
		}
		for (const field of ["takeProfit", "stopLoss"]) {
			if (bracket?.[field] != null && Number(r.order?.[field]) !== Number(bracket[field])) {
				throw new TradingError(`Valor fora do passo do par em "${field}" (${bracket[field]}): atualize a boleta e tente de novo.`);
			}
		}
		return r;
	}

	// ---- ordens ----

	async function testOrder(body) {
		requireEnabled();
		const { params, bracket, error } = normalizeOrderInput(body);
		if (error) throw new TradingError(error);
		await validateOnServer(params, bracket);
		requireEnabled(); // o modo pode ter sido desligado durante a validação
		const commission = await request("POST", "/api/v3/order/test", { ...params, computeCommissionRates: true });
		// entryOnly: a Binance não tem ordem de teste para listas (TP/SL); só a compra foi testada por ela
		return { ok: true, env: getContext().env, order: params, commission, entryOnly: Boolean(bracket), orderCounts: lastOrderCounts() };
	}

	// O que a Binance devolveu tem de ser a ordem que mandamos
	function orderMismatches(o, params) {
		if (!o || typeof o !== "object") return ["resposta vazia"];
		const problems = [];
		if (o.symbol !== params.symbol) problems.push("par");
		if (o.clientOrderId !== params.newClientOrderId) problems.push("identificador");
		if (o.side !== params.side) problems.push("lado");
		if (o.type !== params.type) problems.push("tipo");
		if (!ORDER_ID.test(String(o.orderId ?? ""))) problems.push("orderId");
		if (params.quantity != null && Number(o.origQty) !== Number(params.quantity)) problems.push("quantidade");
		if (params.price != null && Number(o.price) !== Number(params.price)) problems.push("preço");
		if (params.stopPrice != null && Number(o.stopPrice) !== Number(params.stopPrice)) problems.push("disparo");
		return problems;
	}

	// O mesmo para as vendas (TP/SL) do conjunto: todas presentes, com o disparo pedido
	function legMismatches(legs, params, bracket) {
		return bracketLegs(params, bracket).flatMap((want) => {
			const o = legs.find((l) => l?.clientOrderId === want.clientOrderId);
			if (!o) return [`${want.kind} ausente`];
			const problems = [];
			if (o.symbol !== params.symbol) problems.push(`par do ${want.kind}`);
			if (o.side !== "SELL") problems.push(`lado do ${want.kind}`);
			if (o.type !== want.type) problems.push(`tipo do ${want.kind}`);
			if (Number(o.stopPrice) !== Number(want.stopPrice)) problems.push(`disparo do ${want.kind}`);
			if (!ORDER_ID.test(String(o.orderId ?? ""))) problems.push(`orderId do ${want.kind}`);
			return problems;
		});
	}

	const submissionMismatches = ({ order, legs }, params, bracket) => [...orderMismatches(order, params), ...legMismatches(legs, params, bracket)];

	// Resposta de POST orderList/opo(co) → { order: a compra, legs: as outras }. Formato estranho vira "não confere"
	function splitList(res, params) {
		const reports = Array.isArray(res?.orderReports) ? res.orderReports : [];
		const sameList = res?.symbol === params.symbol && res?.listClientOrderId === listClientIdOf(params);
		const order = (sameList && reports.find((o) => o?.clientOrderId === params.newClientOrderId)) || null;
		return { order, legs: reports.filter((o) => o !== order) };
	}

	function lock(params, bracket, reason, { needsAck }) {
		unresolved = { symbol: params.symbol, clientOrderId: params.newClientOrderId, params, bracket, at: now(), reason, needsAck };
	}

	// Procura a ordem pelo clientOrderId (ou pelo orderId, se informado): { found: ordem } | { missing: true } (-2013) | { failed: erro }
	async function lookup(symbol, clientOrderId, orderId = null) {
		try {
			return { found: await request("GET", "/api/v3/order", orderId ? { symbol, orderId } : { symbol, origClientOrderId: clientOrderId }) };
		} catch (err) {
			return err.binanceCode === "-2013" ? { missing: true } : { failed: err };
		}
	}

	// Procura o que foi enviado: { found: { order, legs } } | { missing } | { failed }. A lista é criada inteira ou não é
	// criada: sem a compra, não há conjunto. Com a compra e sem alguma das vendas, nada se conclui (failed).
	async function lookupSubmission(params, bracket) {
		const r = await lookup(params.symbol, params.newClientOrderId);
		if (!r.found) return r;
		const legs = [];
		for (const want of bracketLegs(params, bracket)) {
			const l = await lookup(params.symbol, want.clientOrderId);
			if (!l.found) return { failed: l.failed ?? new Error(`${want.kind} não encontrado`) };
			legs.push(l.found);
		}
		return { found: { order: r.found, legs } };
	}

	/**
	 * Tenta esclarecer a ordem travada sozinho. Só libera quando há CERTEZA: a ordem encontrada é exatamente a
	 * enviada, ou a Binance confirma (passado o prazo) que ela não existe. Ordem encontrada que não confere passa a
	 * exigir a confirmação da pessoa. Devolve true se não há mais trava.
	 */
	async function resolveUnresolved() {
		if (!unresolved) return true;
		if (unresolved.needsAck) return false;
		const snapshot = unresolved;
		const { params, bracket, at } = snapshot;
		const r = await lookupSubmission(params, bracket);
		// durante a consulta a trava pode ter mudado ("Já conferi", ou outra ordem travou): a conclusão desta consulta
		// só vale para a trava que ela consultou
		if (unresolved !== snapshot) return !unresolved;
		if (r.found) {
			const problems = submissionMismatches(r.found, params, bracket);
			if (!problems.length) unresolved = null; // é a ordem enviada: aparece nas ordens/histórico
			else unresolved = { ...unresolved, needsAck: true, reason: `a ordem existe, mas não confere (${problems.join(", ")})` };
		} else if (r.missing && now() - at >= unresolvedGraceMs) unresolved = null; // confirmado que não existe
		return !unresolved;
	}

	/** A pessoa conferiu a ordem travada (na Binance/na lista) e libera novas ordens. Só para a ordem travada atual. */
	function acknowledgeUnresolved(body) {
		requireEnabled();
		if (!unresolved) throw new TradingError("Não há ordem travada para liberar.", { status: 409 });
		if (String(body?.clientOrderId ?? "") !== unresolved.clientOrderId) {
			throw new TradingError("Identificador diferente da ordem travada: recarregue a lista e confira de novo.", { status: 409 });
		}
		unresolved = null;
		return status();
	}

	async function requireResolved() {
		if (await resolveUnresolved()) return;
		throw new TradingError(
			unresolved.needsAck
				? `Há uma ordem travada (${unresolved.clientOrderId}: ${unresolved.reason}). Confira-a e clique em "Já conferi" no aviso da boleta antes de enviar outra.`
				: `Há uma ordem com resultado desconhecido (${unresolved.clientOrderId}). Confira as ordens abertas (↻ na lista) antes de enviar outra.`,
			{ status: 409, clientOrderId: unresolved.clientOrderId }
		);
	}

	// Resultado desconhecido: consulta o que foi enviado (nunca reenvia). { order, legs } ou null se não apareceu
	async function reconcile(params, bracket) {
		for (let i = 0; i < reconcileTries; i++) {
			await sleep(reconcileWaitMs);
			const r = await lookupSubmission(params, bracket);
			if (r.found) return r.found;
			if (r.failed) return null;
		}
		return null;
	}

	async function placeOrder(body) {
		requireEnabled();
		return exclusive(async () => {
			await requireResolved();
			if (body?.clientOrderId == null) throw new TradingError("Falta o identificador da ordem (clientOrderId).");
			const { params, bracket = null, error } = normalizeOrderInput(body);
			if (error) throw new TradingError(error);
			await validateOnServer(params, bracket);
			const call = bracket ? buildBracketRequest(params, bracket) : { path: "/api/v3/order", params };

			const { env } = getContext();
			const id = params.newClientOrderId;
			let result; // { order, legs }
			let reconciled = false;
			try {
				requireEnabled(); // o modo pode ter sido desligado durante a validação (várias consultas): aí nada sai
				const res = await request("POST", call.path, call.params);
				result = bracket ? splitList(res, params) : { order: res, legs: [] };
			} catch (err) {
				if (err.kind !== "unknown") throw err;
				// resultado desconhecido: consulta (nunca reenvia)
				result = await reconcile(params, bracket);
				if (!result) {
					lock(params, bracket, "sem confirmação da Binance", { needsAck: false });
					throw new TradingError(
						"A Binance não confirmou a ordem e ela não apareceu na consulta: talvez não tenha sido criada. Novas ordens ficam travadas até ela ser conferida (↻ na lista de ordens abertas).",
						{ status: 502, kind: "unknown", clientOrderId: id }
					);
				}
				reconciled = true;
			}
			const problems = submissionMismatches(result, params, bracket);
			if (problems.length) {
				lock(params, bracket, `resposta não confere (${problems.join(", ")})`, { needsAck: true });
				throw new TradingError(
					`A resposta da Binance não confere com a ordem enviada (${problems.join(", ")}). Novas ordens ficam travadas até você conferir a ordem e clicar em "Já conferi" no aviso da boleta.`,
					{ status: 502, kind: "unknown", clientOrderId: id }
				);
			}
			const { order } = result;
			const placed = { ok: true, env, order, reconciled, orderCounts: lastOrderCounts() };
			if (!bracket) return placed;
			const legs = bracketLegs(params, bracket).map((want) => {
				const o = result.legs.find((l) => l.clientOrderId === want.clientOrderId);
				return { kind: want.kind, orderId: String(o.orderId), stopPrice: Number(want.stopPrice), status: o.status };
			});
			return { ...placed, legs, legsWarning: await checkProtection(order, params, bracket) };
		});
	}

	/**
	 * Altera preço e/ou quantidade de uma ordem aberta (linha do gráfico): a Binance cancela a original e cria a nova numa
	 * chamada só (cancelReplace). body = { symbol, orderId, original: { price, quantity } (o que a pessoa viu na tela),
	 * price, quantity, clientOrderId (da ordem nova) }. O resto (lado, tipo, disparo) vem da ordem lida agora na Binance.
	 * STOP_ON_FAILURE: sem cancelar, não cria. ONLY_NEW: se ela começou a executar, não cancela (senão compraria a mais).
	 */
	async function replaceOrder(body) {
		requireEnabled();
		const symbol = String(body?.symbol ?? "").toUpperCase();
		assetOfSymbol(symbol);
		const orderId = String(body?.orderId ?? "");
		if (!ORDER_ID.test(orderId)) throw new TradingError("Identificador da ordem inválido.");
		if (body?.clientOrderId == null) throw new TradingError("Falta o identificador da ordem nova (clientOrderId).");
		if (!positive(body?.original?.price) || !positive(body?.original?.quantity)) throw new TradingError("Faltam o preço e a quantidade originais da ordem.");
		return exclusive(async () => {
			await requireResolved();
			const current = await request("GET", "/api/v3/order", { symbol, orderId });
			if (current?.symbol !== symbol || String(current?.orderId) !== orderId || (current.side !== "BUY" && current.side !== "SELL")) {
				throw new TradingError("A Binance devolveu outra ordem na consulta: nada foi alterado.", { status: 502 });
			}
			const blocked = editBlocked(current);
			if (blocked) throw new TradingError(`${blocked} Nada foi alterado.`, { status: 409 });
			if (!isUnchanged(current, body.original)) {
				throw new TradingError("A ordem mudou desde que a tela foi carregada: nada foi alterado. Abra-a de novo e confira.", { status: 409 });
			}
			const { params, error } = normalizeOrderInput({
				symbol,
				side: current.side,
				type: current.type,
				price: body.price,
				quantity: body.quantity,
				stopPrice: current.type === "STOP_LOSS_LIMIT" ? current.stopPrice : null,
				clientOrderId: body.clientOrderId,
			});
			if (error) throw new TradingError(error);
			if (isUnchanged(current, params)) throw new TradingError("O preço e a quantidade são os mesmos da ordem original: nada a alterar.");
			await validateOnServer(params, null, current);

			const id = params.newClientOrderId;
			const unknownResult = (message) => new TradingError(message, { status: 502, kind: "unknown", clientOrderId: id });
			let order;
			let cancelProblem = false;
			let reconciled = false;
			try {
				requireEnabled(); // o modo pode ter sido desligado durante a validação: aí nada sai
				const res = await request("POST", "/api/v3/order/cancelReplace", {
					...params,
					cancelReplaceMode: "STOP_ON_FAILURE",
					cancelOrderId: orderId,
					cancelRestrictions: "ONLY_NEW",
				});
				order = res?.newOrderResponse;
				const c = res?.cancelResponse;
				cancelProblem = res?.cancelResult !== "SUCCESS" || c?.symbol !== symbol || String(c?.orderId) !== orderId || c?.status !== "CANCELED";
			} catch (err) {
				const outcome = replaceOutcome(err);
				if (outcome) throw outcome;
				if (err.kind !== "unknown" && !err.data) throw err; // recusada por inteiro: a original continua como estava
				order = (await reconcile(params, null))?.order;
				if (!order) {
					lock(params, null, "alteração sem confirmação da Binance", { needsAck: false });
					const old = await lookup(symbol, null, orderId);
					const state = old.found?.status === "NEW" ? " A ordem original ainda aparece aberta." : old.found?.status === "CANCELED" ? " A ordem original aparece CANCELADA." : "";
					throw unknownResult(
						`A Binance não confirmou a alteração e a ordem nova não apareceu na consulta.${state} Confira as ordens abertas (↻ na lista): novas ordens ficam travadas até isso ser esclarecido.`
					);
				}
				reconciled = true; // a nova existe: com STOP_ON_FAILURE, a original foi cancelada antes
			}
			const problems = orderMismatches(order, params);
			if (cancelProblem) problems.push("cancelamento da original");
			if (problems.length) {
				lock(params, null, `resposta da alteração não confere (${problems.join(", ")})`, { needsAck: true });
				throw unknownResult(
					`A resposta da Binance não confere com a alteração pedida (${problems.join(", ")}). Novas ordens ficam travadas até você conferir as ordens e clicar em "Já conferi" no aviso da boleta.`
				);
			}
			return { ok: true, env: getContext().env, order, replacedOrderId: orderId, reconciled, orderCounts: lastOrderCounts() };
		});
	}

	// Erro do cancelReplace com o resultado das duas metades → o erro para a pessoa, ou null se não dá para concluir
	function replaceOutcome({ data, binanceCode }) {
		if (!data) return null;
		const reasonOf = (r) => binanceErrorMessage(JSON.stringify(r ?? {}));
		const isSure = (r) => r?.code != null && !["-1006", "-1007"].includes(String(r.code)); // timeout interno não é certeza
		if (data.cancelResult === "FAILURE" && data.newOrderResult === "NOT_ATTEMPTED" && isSure(data.cancelResponse)) {
			return new TradingError(
				`A ordem não foi alterada: a Binance não a cancelou (ela pode ter começado a executar ou já ter sido cancelada), e nenhuma ordem nova foi criada. ${reasonOf(data.cancelResponse).message}`,
				{ status: 409, kind: "rejected", code: binanceCode }
			);
		}
		if (data.cancelResult === "SUCCESS" && data.newOrderResult === "FAILURE" && isSure(data.newOrderResponse)) {
			return new TradingError(
				`ATENÇÃO: a ordem original foi CANCELADA, mas a nova NÃO foi criada. Se ainda quiser a ordem, crie-a pela boleta. Motivo: ${reasonOf(data.newOrderResponse).message}`,
				{ status: 409, kind: "rejected", code: binanceCode }
			);
		}
		return null;
	}

	// Compra que já executou inteira: o TP/SL entra logo depois e a Binance ainda pode recusá-lo (ex.: o preço já passou
	// do disparo). Confere uma vez e devolve o aviso, ou null. Nunca lança: a compra já foi feita.
	async function checkProtection(order, params, bracket) {
		if (order.status !== "FILLED") return null;
		await sleep(reconcileWaitMs);
		const found = await Promise.all(bracketLegs(params, bracket).map((l) => lookup(params.symbol, l.clientOrderId)));
		if (found.some((r) => !r.found)) return "A compra executou, mas não deu para conferir se o TP/SL ficou ativo: confira as ordens abertas.";
		// com os dois, quando um executa o outro expira: só é problema se NENHUM está ativo ou executado
		if (found.every((r) => DEAD_STATUSES.has(r.found.status))) {
			return "A compra executou, mas a Binance NÃO ativou o TP/SL: a posição está SEM proteção. Crie uma ordem de venda ou stop agora.";
		}
		if (found.some((r) => r.found.status === "PENDING_NEW")) return "A compra executou, mas o TP/SL ainda não aparece como ativo: confira as ordens abertas.";
		return null;
	}

	// ---- ordens abertas e cancelamento ----

	function toOpenOrder(o) {
		return {
			orderId: String(o.orderId),
			clientOrderId: o.clientOrderId,
			fromApp: String(o.clientOrderId ?? "").startsWith("app-"),
			symbol: o.symbol,
			side: o.side,
			type: o.type,
			status: o.status,
			inList: Number(o.orderListId ?? -1) >= 0, // parte de um conjunto (TP/SL, OCO): cancelar uma cancela todas
			price: Number(o.price),
			stopPrice: Number(o.stopPrice) || null,
			origQty: Number(o.origQty ?? 0), // venda do TP/SL: sem quantidade até a compra executar
			executedQty: Number(o.executedQty),
			time: Number(o.time),
			updateTime: Number(o.updateTime) || null, // a resposta do cancelamento não traz
		};
	}

	async function openOrders(asset) {
		requireEnabled();
		const symbol = symbolOf(asset);
		await resolveUnresolved().catch(() => {});
		const list = await request("GET", "/api/v3/openOrders", { symbol });
		if (!Array.isArray(list)) throw new TradingError("Resposta inválida da Binance para as ordens abertas.", { status: 502 });
		if (list.some((o) => o?.symbol !== symbol || !ORDER_ID.test(String(o?.orderId ?? "")))) {
			throw new TradingError("A Binance devolveu ordens que não são deste par.", { status: 502 });
		}
		const orders = list.map(toOpenOrder).sort((a, b) => b.time - a.time);
		return { env: getContext().env, symbol, orders, unresolved: status().unresolved };
	}

	async function cancelOrder(body) {
		requireEnabled();
		const symbol = String(body?.symbol ?? "").toUpperCase();
		assetOfSymbol(symbol);
		const orderId = String(body?.orderId ?? "");
		if (!ORDER_ID.test(orderId)) throw new TradingError("Identificador da ordem inválido.");
		return exclusive(async () => {
			let res;
			let reconciled = false;
			try {
				requireEnabled(); // o modo pode ter sido desligado enquanto esperava a vez
				res = await request("DELETE", "/api/v3/order", { symbol, orderId });
			} catch (err) {
				if (err.kind !== "unknown") throw err;
				await sleep(reconcileWaitMs);
				const current = await request("GET", "/api/v3/order", { symbol, orderId }).catch(() => null);
				if (current?.status !== "CANCELED") {
					throw new TradingError(
						`A Binance não confirmou o cancelamento${current ? ` (a ordem está ${current.status})` : ""}. Confira as ordens abertas.`,
						{ status: 502, kind: "unknown" }
					);
				}
				res = current;
				reconciled = true;
			}
			// perna de uma lista (OCO etc.): a Binance cancela a lista inteira e responde no formato de lista; vale se a
			// lista acabou (ALL_DONE) e a ordem pedida está entre as canceladas
			const report =
				isListResponse(res) && Array.isArray(res?.orderReports)
					? res.listOrderStatus === "ALL_DONE" && res.symbol === symbol
						? res.orderReports.find((r) => String(r?.orderId) === orderId && r?.status === "CANCELED" && r?.symbol === symbol)
						: null
					: res?.symbol === symbol && String(res?.orderId) === orderId && res?.status === "CANCELED"
						? res
						: null;
			if (!report) {
				throw new TradingError("A resposta da Binance ao cancelamento não confere com a ordem pedida. Confira as ordens abertas.", { status: 502, kind: "unknown" });
			}
			// na resposta do cancelamento, clientOrderId é o do PEDIDO de cancelamento; o da ordem vem em origClientOrderId
			const order = toOpenOrder({ ...report, clientOrderId: report.origClientOrderId ?? report.clientOrderId });
			return { ok: true, env: getContext().env, order, reconciled };
		});
	}

	/**
	 * Cancela TODAS as ordens abertas do par. expectedOrderIds = as ordens que a pessoa viu ao confirmar: o server
	 * confere que são exatamente as abertas agora; se a lista mudou (ordem nova, executada...), recusa sem cancelar.
	 */
	async function cancelAll(asset, body) {
		requireEnabled();
		const symbol = symbolOf(asset);
		const expected = body?.expectedOrderIds;
		if (!Array.isArray(expected) || !expected.length || expected.length > 1000 || !expected.every((id) => ORDER_ID.test(String(id)))) {
			throw new TradingError("Informe as ordens vistas na lista (expectedOrderIds).");
		}
		return exclusive(async () => {
			const open = await request("GET", "/api/v3/openOrders", { symbol });
			if (!Array.isArray(open)) throw new TradingError("Resposta inválida da Binance para as ordens abertas.", { status: 502 });
			const openIds = new Set(open.map((o) => String(o?.orderId)));
			const seen = new Set(expected.map(String));
			if (openIds.size !== seen.size || [...seen].some((id) => !openIds.has(id))) {
				throw new TradingError(
					`A lista de ordens abertas mudou desde que você confirmou (agora ${openIds.size}, na tela ${seen.size}): nada foi cancelado. Confira e tente de novo.`,
					{ status: 409 }
				);
			}
			let res;
			try {
				requireEnabled(); // o modo pode ter sido desligado durante a conferência da lista
				res = await request("DELETE", "/api/v3/openOrders", { symbol });
			} catch (err) {
				if (err.binanceCode === "-2011") throw new TradingError("Não há ordens abertas neste par para cancelar.", { status: 409, kind: "rejected" });
				if (err.kind !== "unknown") throw err;
				await sleep(reconcileWaitMs);
				const left = await request("GET", "/api/v3/openOrders", { symbol }).catch(() => null);
				if (!Array.isArray(left) || left.length) {
					throw new TradingError(
						`A Binance não confirmou o cancelamento${Array.isArray(left) ? ` (ainda há ${left.length} ordem(ns) aberta(s))` : ""}. Confira as ordens abertas.`,
						{ status: 502, kind: "unknown" }
					);
				}
				// não sobrou nenhuma aberta, mas sem a resposta não dá para saber se foram SÓ as da tela (uma ordem criada no
				// intervalo também teria sido cancelada): isso não passa como "ok"
				throw new TradingError(
					"A Binance não confirmou o cancelamento. Não há mais ordens abertas no par, mas não dá para saber se só as da tela foram canceladas: confira o histórico de ordens.",
					{ status: 502, kind: "unknown" }
				);
			}
			if (!Array.isArray(res)) throw new TradingError("Resposta inválida da Binance ao cancelamento.", { status: 502, kind: "unknown" });
			// ordens simples voltam com status CANCELED; listas (OCO...) com listOrderStatus ALL_DONE
			const bad = res.filter((o) =>
				isListResponse(o)
					? o.listOrderStatus !== "ALL_DONE" || o.symbol !== symbol
					: o?.status !== "CANCELED" || o?.symbol !== symbol
			);
			if (bad.length) {
				throw new TradingError(`A Binance não confirmou o cancelamento de ${bad.length} ordem(ns). Confira as ordens abertas.`, { status: 502, kind: "unknown" });
			}
			// o que foi cancelado de fato x o que a pessoa viu: uma ordem criada entre a conferência e o cancelamento (no
			// site, por outro programa) também é cancelada pela Binance; isso não pode passar como "ok"
			if (res.some((o) => isListResponse(o) && !Array.isArray(o?.orderReports))) {
				throw new TradingError("A Binance cancelou uma lista de ordens sem informar quais: confira as ordens.", { status: 502, kind: "unknown" });
			}
			const canceledIds = res.flatMap((o) => (isListResponse(o) ? o.orderReports.map((r) => String(r?.orderId)) : [String(o?.orderId)]));
			// TP/SL feito pelo app (id da compra + "-tp"/"-sl") sai junto com a compra que estava na tela: não é "extra"
			const ownId = (r) => String(r?.origClientOrderId ?? r?.clientOrderId ?? "");
			const linked = new Set(
				res.filter(isListResponse).flatMap((o) => {
					const entries = o.orderReports.filter((r) => seen.has(String(r?.orderId))).map(ownId).filter((id) => id.startsWith("app-"));
					return o.orderReports.filter((r) => entries.some((id) => ownId(r) === `${id}-tp` || ownId(r) === `${id}-sl`)).map((r) => String(r.orderId));
				})
			);
			const extras = canceledIds.filter((id) => !seen.has(id) && !linked.has(id));
			if (extras.length) {
				throw new TradingError(
					`Cancelamento feito, mas a Binance também cancelou ${extras.length} ordem(ns) que não estava(m) na tela (${extras.join(", ")}): confira as ordens.`,
					{ status: 502, kind: "unknown" }
				);
			}
			return { ok: true, env: getContext().env, canceled: canceledIds.length, reconciled: false }; // pernas de OCO contam uma a uma
		});
	}

	return { status, setMode, requireEnabled, ticket, testOrder, placeOrder, replaceOrder, openOrders, cancelOrder, cancelAll, acknowledgeUnresolved };
}
