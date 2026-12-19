// Negociação Spot (ver docs/funcionalidades/negociacao.md): instâncias usadas pelas rotas.
// As regras ficam em server/trading/* (testadas sem rede); aqui só se ligam as dependências reais.
import { getRawBinanceAccount } from "../binance/account.js";
import { withAccount } from "../lib/accountScope.js";
import { createNudge } from "../lib/nudge.js";
import { cached } from "../lib/cache.js";
import { lastOrderCounts, resyncTradingTime, tradingRequest, tradingServerNow } from "../trading/client.js";
import { createEventHub } from "../trading/eventHub.js";
import { createTradingService } from "../trading/service.js";
import { getTradingContext } from "../trading/settings.js";
import { isTradingEnabled, setTradingEnabled } from "../trading/state.js";
import { createUserStream } from "../trading/userStream.js";
import { refreshAccount } from "./live.js";

// evento da conta de negociação: o dashboard (linhas do gráfico, saldos, ordens) relê a subconta logo, sem esperar o
// polling de 45 s. Ordem e saldos chegam em rajada (uma releitura só); o intervalo mínimo protege o limite de peso
const nudgeTradeAccount = createNudge(() => refreshAccount("trade"), { delayMs: 200, minGapMs: 3000 });

// Canal SSE das páginas + tempo real da conta de negociação (user data stream): só existe com o modo ligado
const hub = createEventHub();
const userStream = createUserStream({
	getContext: getTradingContext,
	now: tradingServerNow, // a inscrição é assinada com a hora da Binance (como as requisições)
	resyncClock: resyncTradingTime,
	onEvent: (event) => {
		hub.broadcast("account", event);
		nudgeTradeAccount();
	},
	onStatus: (status) => hub.broadcast("stream", status),
});

function setEnabled(on) {
	setTradingEnabled(on);
	if (on) userStream.start();
	else {
		userStream.stop();
		hub.closeAll("stream", { status: "off", error: null });
	}
}

const service = createTradingService({
	request: tradingRequest,
	lastOrderCounts,
	getContext: getTradingContext,
	isEnabled: isTradingEnabled,
	setEnabled,
	cache: cached,
	// conta real: o uid da conta PRINCIPAL (chave de leitura) para garantir que a negociação não é nela
	getMainAccountUid: async () => {
		const account = await withAccount("main", getRawBinanceAccount);
		if (!Number.isSafeInteger(account?.uid)) throw new Error("a conta principal veio sem identificador (uid)");
		return account.uid;
	},
});

export const tradingStatus = () => ({ ...service.status(), userStream: userStream.status() });
export const setTradingMode = async (body) => ({ ...(await service.setMode(body)), userStream: userStream.status() });
export const buildTicketContext = service.ticket;
export const testOrder = service.testOrder;
export const placeOrder = service.placeOrder;
export const replaceOrder = service.replaceOrder;
export const listOpenOrders = service.openOrders;
export const cancelOrder = service.cancelOrder;
export const cancelAllOrders = service.cancelAll;
export const acknowledgeUnresolved = service.acknowledgeUnresolved;

/** GET /trading/events: só com o modo ligado (senão 403, sem abrir o canal). */
export function openTradingEvents(res) {
	service.requireEnabled();
	hub.add(res, [["stream", userStream.status()]]);
}
