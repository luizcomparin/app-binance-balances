// Cliente HTTP da negociação: a ÚNICA porta de escrita do app na Binance.
//   - só aceita as chamadas da lista fechada (guards.js: isAllowedCall);
//   - fala com o ambiente do .env (hoje só a testnet; settings.js);
//   - NUNCA reenvia uma ordem às cegas: só repete quando a Binance com certeza recusou (-1021, relógio);
//     em 5xx, timeout (-1007) ou queda de rede o erro sai com kind "unknown" e a ordem tem de ser consultada.
// Separado de binance/client.js (só leitura, conta principal), que continua sem nenhuma chamada de escrita.
import fetch from "node-fetch";
import { binanceErrorMessage, classifyFailure, isAllowedCall } from "./guards.js";
import { buildSignedQuery } from "./signing.js";
import { getTradingContext } from "./settings.js";

const REQUEST_TIMEOUT_MS = 15000;
const RECV_WINDOW_MS = 5000;
const WEIGHT_SAFE = 5000; // de 6000 por minuto (por IP)

let usedWeight = 0;
let weightMinute = 0;
let pauseUntil = 0;
let timeOffset = 0;
let timeSynced = false;
const orderCounts = {}; // último X-MBX-ORDER-COUNT-* recebido (ex.: { "10S": 3, "1D": 12 })

export const lastOrderCounts = () => ({ ...orderCounts });

export class TradingError extends Error {
	/** kind: "rejected" (a Binance recusou) | "unknown" (não dá para saber se a ordem foi aceita) | "local" */
	constructor(message, { status = 400, kind = "local", code = null, clientOrderId = null } = {}) {
		super(message);
		this.status = status;
		this.kind = kind;
		this.binanceCode = code;
		this.clientOrderId = clientOrderId;
	}
}

const currentMinute = () => Math.floor(Date.now() / 60000);

function checkLimits() {
	if (pauseUntil > Date.now()) {
		const s = Math.ceil((pauseUntil - Date.now()) / 1000);
		throw new TradingError(`A Binance pediu para esperar: tente de novo em ${s} s.`, { status: 429 });
	}
	if (currentMinute() === weightMinute && usedWeight >= WEIGHT_SAFE) {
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
		pauseUntil = Math.max(pauseUntil, Date.now() + retryAfter * 1000);
	}
}

async function timedFetch(url, options) {
	const ctrl = new AbortController();
	const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
	try {
		return await fetch(url, { ...options, signal: ctrl.signal });
	} finally {
		clearTimeout(timer);
	}
}

async function syncTime(ctx) {
	const sentAt = Date.now();
	const { serverTime } = await send(ctx, "GET", "/api/v3/time", {}, false);
	timeOffset = serverTime - Math.round((sentAt + Date.now()) / 2);
	timeSynced = true;
}

async function send(ctx, method, pathname, params, signed, retried = false) {
	let url = `${ctx.baseUrl}${pathname}`;
	const headers = {};
	if (signed) {
		const query = buildSignedQuery({ ...params, recvWindow: RECV_WINDOW_MS, timestamp: Date.now() + timeOffset }, ctx.signer);
		url += `?${query}`;
		headers["X-MBX-APIKEY"] = ctx.apiKey;
	} else if (Object.keys(params).length) {
		url += `?${new URLSearchParams(params)}`;
	}

	const clientOrderId = params.newClientOrderId ?? params.origClientOrderId ?? null;
	const writes = method !== "GET";
	let res;
	try {
		res = await timedFetch(url, { method, headers });
	} catch {
		throw new TradingError(
			writes
				? "Sem resposta da Binance: não dá para saber se a operação foi feita. Confira as ordens abertas antes de tentar de novo."
				: "Sem resposta da Binance.",
			{ status: 504, kind: writes ? "unknown" : "rejected", clientOrderId }
		);
	}
	track(res);
	if (res.ok) return res.json();

	const text = await res.text();
	// -1021 (timestamp fora da janela): a Binance recusou com certeza, então ressincronizar e repetir é seguro
	if (signed && !retried && text.includes("-1021")) {
		await syncTime(ctx);
		return send(ctx, method, pathname, params, signed, true);
	}
	const kind = classifyFailure(res.status, text);
	const { code, message } = binanceErrorMessage(text);
	if (kind === "unknown" && writes) {
		throw new TradingError(
			`Resultado desconhecido (a Binance não confirmou): confira as ordens abertas antes de tentar de novo. ${message}`,
			{ status: 502, kind, code, clientOrderId }
		);
	}
	throw new TradingError(message, { status: res.status === 429 || res.status === 418 ? 429 : 400, kind: "rejected", code, clientOrderId });
}

/** Chamada à Binance pela chave de negociação. signed=false para dados públicos do ambiente (ex.: exchangeInfo). */
export async function tradingRequest(method, pathname, params = {}, { signed = true } = {}) {
	method = String(method).toUpperCase();
	if (!isAllowedCall(method, pathname)) {
		throw new TradingError(`Chamada não permitida para a negociação: ${method} ${pathname}`, { status: 403 });
	}
	const ctx = getTradingContext();
	if (ctx.error) throw new TradingError(ctx.error, { status: 409 });
	if (signed && !ctx.configured) {
		throw new TradingError("Chave de negociação não configurada (TRADING_API_KEY no .env).", { status: 409 });
	}
	checkLimits();
	if (signed && !timeSynced) await syncTime(ctx);
	return send(ctx, method, pathname, params, signed);
}
