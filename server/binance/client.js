// Cliente HTTP da Binance: GET público e GET assinado (recvWindow, relógio sincronizado). SÓ LEITURA.
// O GET assinado usa a chave da conta do escopo atual (server/lib/accountScope.js): a principal (HMAC, só
// leitura) ou a subconta de Trade (a chave de negociação, que também lê). A negociação tem o próprio cliente.
import fetch from "node-fetch";
import { BASE_URL, getApiKey, getApiSecret } from "../config.js";
import { currentAccount } from "../lib/accountScope.js";
import { readCredentialsFor } from "../lib/accountCredentials.js";
import { createSigner } from "../trading/signing.js";
import { getTradingContext } from "../trading/settings.js";

// ---- Limite de peso da Binance (6000 por minuto, por IP) ----
// Cada resposta informa o peso já usado no minuto (X-MBX-USED-WEIGHT-1M). Perto do limite, as
// próximas requisições esperam o minuto virar em vez de estourar; em 429/418 respeita o Retry-After.
const WEIGHT_SAFE = 5000;
let usedWeight = 0;
let weightMinute = 0;
let pauseUntil = 0;

// Pausa compartilhada com o cliente da negociação na conta real (mesmo host, mesmo IP): ver trading/client.js
export const readClientPauseUntil = () => pauseUntil;
export function extendReadClientPause(until) {
	if (Number.isFinite(until)) pauseUntil = Math.max(pauseUntil, until);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const currentMinute = () => Math.floor(Date.now() / 60000);

async function throttle() {
	while (true) {
		const now = Date.now();
		if (pauseUntil > now) {
			await sleep(pauseUntil - now);
			continue;
		}
		if (currentMinute() !== weightMinute) {
			weightMinute = currentMinute();
			usedWeight = 0;
		}
		if (usedWeight < WEIGHT_SAFE) return;
		await sleep((weightMinute + 1) * 60000 - now + 250);
	}
}

// fetch que anota o peso usado e, se a Binance pedir para esperar, pausa as próximas requisições
async function trackedFetch(url, options) {
	const res = await fetch(url, options);
	const weight = Number(res.headers.get("x-mbx-used-weight-1m"));
	if (weight > 0) {
		weightMinute = currentMinute();
		usedWeight = weight;
	}
	if (res.status === 429 || res.status === 418) {
		const retryAfter = Number(res.headers.get("retry-after")) || 60;
		pauseUntil = Math.max(pauseUntil, Date.now() + retryAfter * 1000);
	}
	return res;
}

// GET público (sem assinatura): `pathAndQuery` como "/api/v3/ticker/price"
export async function publicGet(pathAndQuery, retried = false) {
	await throttle();
	const res = await trackedFetch(`${BASE_URL}${pathAndQuery}`);
	if (res.status === 429 && !retried) return publicGet(pathAndQuery, true); // espera o Retry-After e tenta de novo
	if (!res.ok) throw new Error(await res.text());
	return res.json();
}


// ---- Sincronização de relógio (evita erro -1021 "Timestamp outside of recvWindow") ----
const RECV_WINDOW_MS = 10000;
const TIME_SYNC_INTERVAL_MS = 30 * 60 * 1000;
let serverTimeOffset = 0;

async function syncServerTime() {
	const sentAt = Date.now();
	const { serverTime } = await publicGet("/api/v3/time");
	const receivedAt = Date.now();
	// compensa metade da latência da ida e volta
	serverTimeOffset = serverTime - Math.round((sentAt + receivedAt) / 2);
}

syncServerTime().catch((err) =>
	console.warn("Aviso: não foi possível sincronizar o relógio com a Binance:", err.message)
);
setInterval(() => syncServerTime().catch(() => {}), TIME_SYNC_INTERVAL_MS).unref();

// GET assinado com a chave da conta do escopo atual (sem chave / Trade indisponível = erro com o motivo:
// as rotas respondem 401 API_KEY_MISSING ou 409 ACCOUNT_UNAVAILABLE)
export function signedGet(pathname, params = {}) {
	let creds;
	try {
		creds = readCredentialsFor(currentAccount(), {
			main: { key: getApiKey(), secret: getApiSecret(), baseUrl: BASE_URL, hmacSigner: createSigner },
			trading: getTradingContext(),
		});
	} catch (err) {
		return Promise.reject(err);
	}
	return signedRequest(creds, pathname, params);
}

// GET assinado com uma chave HMAC informada (Configurações: testar a chave nova da conta principal antes de salvar)
export function signedGetWith({ key, secret }, pathname, params = {}) {
	return signedRequest({ key, sign: createSigner(secret).sign, baseUrl: BASE_URL }, pathname, params);
}

// recvWindow e timestamp corrigido; em -1021 ressincroniza e tenta de novo
async function signedRequest(creds, pathname, params = {}, retried = false) {
	await throttle(); // antes de montar o timestamp (a espera não pode vencer o recvWindow)
	const query = new URLSearchParams({
		...params,
		recvWindow: RECV_WINDOW_MS,
		timestamp: Date.now() + serverTimeOffset,
	}).toString();
	const signature = encodeURIComponent(creds.sign(query)); // base64 (Ed25519) precisa ser codificado; hex não muda

	const res = await trackedFetch(`${creds.baseUrl}${pathname}?${query}&signature=${signature}`, {
		headers: { "X-MBX-APIKEY": creds.key },
	});

	if (!res.ok) {
		if (res.status === 429 && !retried) return signedRequest(creds, pathname, params, true); // espera o Retry-After
		const text = await res.text();
		if (!retried && text.includes("-1021")) {
			await syncServerTime();
			return signedRequest(creds, pathname, params, true);
		}
		const err = new Error(text);
		err.status = res.status;
		throw err;
	}
	return res.json();
}
