// Negociação Spot (ver docs/funcionalidades/negociacao.md): instância do serviço usada pelas rotas.
// As regras ficam em server/trading/service.js (testadas sem rede); aqui só se ligam as dependências reais.
import { cached } from "../lib/cache.js";
import { lastOrderCounts, tradingRequest } from "../trading/client.js";
import { createTradingService } from "../trading/service.js";
import { getTradingContext } from "../trading/settings.js";
import { isTradingEnabled, setTradingEnabled } from "../trading/state.js";

const service = createTradingService({
	request: tradingRequest,
	lastOrderCounts,
	getContext: getTradingContext,
	isEnabled: isTradingEnabled,
	setEnabled: setTradingEnabled,
	cache: cached,
});

export const tradingStatus = service.status;
export const setTradingMode = service.setMode;
export const buildTicketContext = service.ticket;
export const testOrder = service.testOrder;
export const placeOrder = service.placeOrder;
export const listOpenOrders = service.openOrders;
export const cancelOrder = service.cancelOrder;
export const cancelAllOrders = service.cancelAll;
