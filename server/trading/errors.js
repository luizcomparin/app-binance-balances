// Erro da negociação (módulo puro).
//   kind: "local"    — o app recusou antes de falar com a Binance;
//         "rejected" — a Binance recusou: com certeza nada foi feito;
//         "unknown"  — não dá para saber se a operação foi feita (5xx, timeout, rede, resposta estranha):
//                      conferir antes de tentar de novo.
export class TradingError extends Error {
	constructor(message, { status = 400, kind = "local", code = null, clientOrderId = null, data = null } = {}) {
		super(message);
		this.status = status;
		this.kind = kind;
		this.binanceCode = code;
		this.clientOrderId = clientOrderId;
		this.data = data; // cancelReplace que falhou: { cancelResult, newOrderResult, cancelResponse, newOrderResponse }
	}
}
