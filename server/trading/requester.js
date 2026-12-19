// Núcleo do cliente HTTP da negociação, com as dependências recebidas (fetch, contexto, relógio): testável
// sem rede e sem .env. A instância usada pelo app é montada em client.js.
// Regras (todas cobertas por test/server/tradingRequester.test.js):
//   - só as chamadas da lista fechada (isAllowedCall) saem; parâmetros só texto/número/booleano;
//   - perto do limite de peso, ou depois de 429/418, RECUSA (não espera): ordem não fica em fila;
//   - só repete depois de -1021 (relógio), quando a Binance com certeza recusou;
//   - escrita com 5xx, -1007, timeout, falta de resposta ou resposta 200 ilegível = kind "unknown".
import { binanceErrorMessage, classifyFailure, isAllowedCall } from "./guards.js";
import { buildSignedQuery } from "./signing.js";
import { TradingError } from "./errors.js";

// cancelReplace que falhou em parte (-2021) ou por inteiro (-2022): o corpo diz o que aconteceu com cada metade
function cancelReplaceFailure(pathname, status, text) {
	if (pathname !== "/api/v3/order/cancelReplace" || status >= 500 || status === 408) return null;
	try {
		const json = JSON.parse(text);
		return (json.code === -2021 || json.code === -2022) && json.data && typeof json.data === "object" ? json.data : null;
	} catch {
		return null;
	}
}

const PARAM_TYPES = new Set(["string", "number", "boolean"]);

export function createTradingClient({
	fetchImpl,
	getContext,
	now = () => Date.now(),
	timeoutMs = 15000,
	recvWindowMs = 5000,
	weightSafe = 5000, // de 6000 por minuto (por IP)
	// pausa compartilhada com outro cliente que fala com o MESMO host pelo mesmo IP (conta real: o cliente de leitura
	// do dashboard): um 429/418 recebido por qualquer um vale para os dois
	sharedPause = { until: () => 0, extend: () => {} },
}) {
	let usedWeight = 0;
	let weightMinute = -1;
	let pauseUntil = 0;
	let timeOffset = 0;
	let timeSynced = false;
	const orderCounts = {}; // último X-MBX-ORDER-COUNT-* recebido (ex.: { "10S": 3, "1D": 12 })

	const currentMinute = () => Math.floor(now() / 60000);

	function checkLimits() {
		const until = Math.max(pauseUntil, Number(sharedPause.until()) || 0);
		if (until > now()) {
			const s = Math.ceil((until - now()) / 1000);
			throw new TradingError(`A Binance pediu para esperar: tente de novo em ${s} s.`, { status: 429 });
		}
		if (currentMinute() === weightMinute && usedWeight >= weightSafe) {
			throw new TradingError("Limite de requisições do minuto quase no fim: aguarde alguns segundos.", { status: 429 });
		}
	}

	function track(res) {
		const weight = Number(res.headers.get("x-mbx-used-weight-1m"));
		if (weight > 0) {
			weightMinute = currentMinute();
			usedWeight = weight;
		}
		for (const [name, value] of res.headers) {
			const m = /^x-mbx-order-count-(\w+)$/i.exec(name);
			if (m) orderCounts[m[1].toUpperCase()] = Number(value);
		}
		if (res.status === 429 || res.status === 418) {
			const retryAfter = Number(res.headers.get("retry-after")) || 60;
			pauseUntil = Math.max(pauseUntil, now() + retryAfter * 1000);
			sharedPause.extend(pauseUntil);
		}
	}

	// Requisição + leitura do CORPO, tudo dentro do mesmo prazo: uma resposta que manda os cabeçalhos e trava no corpo
	// também estoura o tempo (senão a operação nunca terminaria e travaria todas as seguintes). Devolve { res, text }.
	async function timedFetch(url, options) {
		const ctrl = new AbortController();
		let timer;
		const timeout = new Promise((_, reject) => {
			timer = setTimeout(() => {
				ctrl.abort();
				reject(new Error("timeout"));
			}, timeoutMs);
		});
		const work = (async () => {
			const res = await fetchImpl(url, { ...options, signal: ctrl.signal });
			return { res, text: await res.text() };
		})();
		work.catch(() => {}); // se o prazo vencer antes, a rejeição tardia não fica "sem tratamento"
		try {
			return await Promise.race([work, timeout]);
		} finally {
			clearTimeout(timer);
		}
	}

	async function syncTime(ctx) {
		const sentAt = now();
		const { serverTime } = await send(ctx, "GET", "/api/v3/time", {}, false);
		if (!Number.isFinite(Number(serverTime))) throw new TradingError("Resposta inválida da Binance ao sincronizar o relógio.");
		timeOffset = Number(serverTime) - Math.round((sentAt + now()) / 2);
		timeSynced = true;
	}

	async function send(ctx, method, pathname, params, signed, retried = false) {
		let url = `${ctx.baseUrl}${pathname}`;
		const headers = {};
		if (signed) {
			const query = buildSignedQuery({ ...params, recvWindow: recvWindowMs, timestamp: now() + timeOffset }, ctx.signer);
			url += `?${query}`;
			headers["X-MBX-APIKEY"] = ctx.apiKey;
		} else if (Object.keys(params).length) {
			url += `?${new URLSearchParams(params)}`;
		}

		const clientOrderId = params.newClientOrderId ?? params.workingClientOrderId ?? params.origClientOrderId ?? null;
		const writes = method !== "GET";
		const unknownWrite = (message, extra = {}) =>
			new TradingError(message, { status: 502, kind: "unknown", clientOrderId, ...extra });

		let res;
		let text;
		try {
			({ res, text } = await timedFetch(url, { method, headers }));
		} catch {
			if (writes) {
				throw unknownWrite("Sem resposta da Binance: não dá para saber se a operação foi feita. Confira as ordens abertas antes de tentar de novo.", { status: 504 });
			}
			throw new TradingError("Sem resposta da Binance.", { status: 504, kind: "rejected" });
		}
		track(res);

		if (res.ok) {
			try {
				return JSON.parse(text);
			} catch {
				if (writes) throw unknownWrite("A Binance respondeu algo ilegível: não dá para saber se a operação foi feita. Confira antes de tentar de novo.");
				throw new TradingError("Resposta ilegível da Binance.", { status: 502, kind: "rejected" });
			}
		}

		// antes do -1021 e do -1007: aqui eles podem estar no resultado de UMA das metades, e a outra pode ter sido feita
		const data = cancelReplaceFailure(pathname, res.status, text);
		if (data) {
			const { code, message } = binanceErrorMessage(text);
			throw new TradingError(message, { status: 409, kind: "rejected", code, clientOrderId, data });
		}

		// -1021 (timestamp fora da janela): a Binance recusou. Ressincroniza o relógio; LEITURA repete uma vez sozinha,
		// ESCRITA nunca é reenviada automaticamente (regra: nada de reenviar ordem sem consultar) — a pessoa tenta de novo
		if (signed && !retried && String(text).includes("-1021")) {
			await syncTime(ctx);
			if (!writes) return send(ctx, method, pathname, params, signed, true);
			throw new TradingError("O relógio estava fora de sincronia com a Binance e a operação foi recusada (nada foi feito). O relógio foi corrigido: tente de novo.", { status: 409, kind: "rejected", code: "-1021", clientOrderId });
		}
		const kind = classifyFailure(res.status, text ?? "");
		const { code, message } = binanceErrorMessage(text ?? "");
		if (kind === "unknown" && writes) {
			throw unknownWrite(`Resultado desconhecido (a Binance não confirmou): confira as ordens abertas antes de tentar de novo. ${message}`, { code });
		}
		// leitura com falha do lado da Binance (5xx, -1007): 502 (indisponibilidade), não 400 (pedido errado do app)
		const status = res.status === 429 || res.status === 418 ? 429 : kind === "unknown" ? 502 : 400;
		throw new TradingError(message, { status, kind: "rejected", code, clientOrderId });
	}

	/** Chamada à Binance pela chave de negociação. signed=false para dados públicos do ambiente (ex.: exchangeInfo). */
	async function request(method, pathname, params = {}, { signed = true } = {}) {
		method = String(method).toUpperCase();
		if (!isAllowedCall(method, pathname)) {
			throw new TradingError(`Chamada não permitida para a negociação: ${method} ${pathname}`, { status: 403 });
		}
		for (const [k, v] of Object.entries(params)) {
			if (!PARAM_TYPES.has(typeof v) || (typeof v === "number" && !Number.isFinite(v))) {
				throw new TradingError(`Parâmetro inválido para a Binance: ${k}`, { status: 400 });
			}
		}
		if (method !== "GET" && !signed) throw new TradingError("Escrita sem assinatura não é permitida.", { status: 403 });
		const ctx = getContext();
		if (ctx.error || ctx.tradingError) throw new TradingError(ctx.error || ctx.tradingError, { status: 409 });
		if (signed && !ctx.configured) {
			throw new TradingError("Chave de negociação não configurada (TRADING_API_KEY no .env).", { status: 409 });
		}
		checkLimits();
		if (signed && !timeSynced) await syncTime(ctx);
		return send(ctx, method, pathname, params, signed);
	}

	return {
		request,
		lastOrderCounts: () => ({ ...orderCounts }),
		// hora da Binance (relógio local + diferença medida): para assinar fora do request (ex.: user data stream)
		serverNow: () => now() + timeOffset,
		// mede de novo a diferença de relógio (ex.: a Binance respondeu -1021 numa assinatura feita fora do request)
		resyncTime: async () => {
			const ctx = getContext();
			if (ctx.error || ctx.tradingError) throw new TradingError(ctx.error || ctx.tradingError, { status: 409 });
			await syncTime(ctx);
		},
	};
}
