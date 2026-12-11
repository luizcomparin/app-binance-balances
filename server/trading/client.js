// Cliente HTTP da negociação usado pelo app: a ÚNICA porta de escrita do app na Binance.
// A lógica (lista fechada, limites, sem reenvio às cegas) fica em requester.js, testada sem rede.
// Separado de binance/client.js (só leitura, conta exibida), que continua sem nenhuma chamada de escrita.
// Na conta real os dois falam com api.binance.com pelo mesmo IP: a pausa por 429/418 é compartilhada.
import fetch from "node-fetch";
import { createTradingClient } from "./requester.js";
import { getTradingContext } from "./settings.js";
import { extendReadClientPause, readClientPauseUntil } from "../binance/client.js";

export { TradingError } from "./errors.js";

const sameHostAsReads = () => getTradingContext().env === "real";

const client = createTradingClient({
	fetchImpl: fetch,
	getContext: getTradingContext,
	sharedPause: {
		until: () => (sameHostAsReads() ? readClientPauseUntil() : 0),
		extend: (until) => sameHostAsReads() && extendReadClientPause(until),
	},
});

export const tradingRequest = client.request;
export const lastOrderCounts = client.lastOrderCounts;
export const tradingServerNow = client.serverNow;
export const resyncTradingTime = client.resyncTime;
