// Cliente HTTP da negociação usado pelo app: a ÚNICA porta de escrita do app na Binance.
// A lógica (lista fechada, limites, sem reenvio às cegas) fica em requester.js, testada sem rede.
// Separado de binance/client.js (só leitura, conta principal), que continua sem nenhuma chamada de escrita.
import fetch from "node-fetch";
import { createTradingClient } from "./requester.js";
import { getTradingContext } from "./settings.js";

export { TradingError } from "./errors.js";

const client = createTradingClient({ fetchImpl: fetch, getContext: getTradingContext });

export const tradingRequest = client.request;
export const lastOrderCounts = client.lastOrderCounts;
export const tradingServerNow = client.serverNow;
export const resyncTradingTime = client.resyncTime;
