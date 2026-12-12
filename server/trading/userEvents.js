// User data stream da conta de negociação (módulo puro): assinatura da inscrição e leitura dos eventos.
// Formato confirmado na testnet em 11/12/2026 (ver docs/funcionalidades/negociacao.md, "Tempo real da conta").
// Os eventos só DISPARAM releituras na página (os números exibidos vêm sempre da consulta REST, já validada).
// Evento com formato inesperado = erro (quem chama trata como "recarregar tudo"), nunca um dado aceito às cegas.

/**
 * Params de userDataStream.subscribe.signature: apiKey, recvWindow, timestamp e a assinatura do payload com os
 * parâmetros em ordem alfabética ("apiKey=...&recvWindow=...&timestamp=...").
 */
export function buildSubscribeParams({ apiKey, signer, timestamp, recvWindow = 5000 }) {
	if (!apiKey || !signer?.sign) throw new Error("Chave de negociação ausente para o tempo real da conta.");
	if (!Number.isInteger(timestamp) || timestamp <= 0) throw new Error("Timestamp inválido.");
	const params = { apiKey, recvWindow, timestamp };
	const payload = Object.keys(params)
		.sort()
		.map((k) => `${k}=${params[k]}`)
		.join("&");
	return { ...params, signature: signer.sign(payload) };
}

const num = (v, field) => {
	const n = Number(v);
	if (v === undefined || v === null || v === "" || !Number.isFinite(n)) throw new Error(`Evento da conta com ${field} inválido.`);
	return n;
};
const str = (v, field) => {
	if (typeof v !== "string" || !v) throw new Error(`Evento da conta sem ${field}.`);
	return v;
};

/**
 * Lê um evento (o `event` do envelope { subscriptionId, event }). Devolve:
 *   { kind: "execution", ... } — executionReport (ordem nova, executada, cancelada, expirada, rejeitada);
 *   { kind: "balances", balances: [{ asset, free, locked }] } — outboundAccountPosition;
 *   { kind: "balanceUpdate", asset, delta } — depósito, saque ou transferência;
 *   { kind: "listStatus", symbol } — ordens em lista (OCO etc.);
 *   { kind: "terminated" } — a inscrição acabou (eventStreamTerminated): é preciso se inscrever de novo;
 *   { kind: "shutdown" } — o servidor vai encerrar a conexão (serverShutdown): reconectar;
 *   { kind: "other", type } — tipo desconhecido (ignorado, mas registrado).
 * Lança erro se um tipo conhecido vier com campo faltando ou inválido.
 */
export function parseUserEvent(ev) {
	if (!ev || typeof ev !== "object" || typeof ev.e !== "string") throw new Error("Evento da conta sem tipo.");
	switch (ev.e) {
		case "executionReport": {
			const clientOrderId = str(ev.c, "identificador da ordem");
			return {
				kind: "execution",
				symbol: str(ev.s, "par"),
				orderId: String(num(ev.i, "orderId")),
				// no cancelamento, `c` é o id do PEDIDO de cancelamento e `C` o da ordem
				clientOrderId: ev.C ? String(ev.C) : clientOrderId,
				side: str(ev.S, "lado"),
				type: str(ev.o, "tipo"),
				execType: str(ev.x, "tipo de execução"),
				status: str(ev.X, "status"),
				rejectReason: ev.r && ev.r !== "NONE" ? String(ev.r) : null,
				price: num(ev.p, "preço"),
				// TP/SL esperando a compra: ainda não tem quantidade
				quantity: ev.X === "PENDING_NEW" && ev.q == null ? 0 : num(ev.q, "quantidade"),
				lastQty: num(ev.l, "quantidade executada"),
				lastPrice: num(ev.L, "preço executado"),
				filledQty: num(ev.z, "quantidade acumulada"),
				filledQuote: num(ev.Z, "valor acumulado"),
				time: num(ev.T, "horário"),
			};
		}
		case "outboundAccountPosition":
			if (!Array.isArray(ev.B)) throw new Error("Evento de saldos sem a lista de saldos.");
			return {
				kind: "balances",
				balances: ev.B.map((b) => ({ asset: str(b?.a, "moeda"), free: num(b?.f, "saldo livre"), locked: num(b?.l, "saldo bloqueado") })),
			};
		case "balanceUpdate":
			return { kind: "balanceUpdate", asset: str(ev.a, "moeda"), delta: num(ev.d, "variação") };
		case "listStatus":
			return { kind: "listStatus", symbol: str(ev.s, "par") };
		case "eventStreamTerminated":
			return { kind: "terminated" };
		case "serverShutdown":
			return { kind: "shutdown" };
		default:
			return { kind: "other", type: ev.e };
	}
}

// Erros da inscrição que não se resolvem tentando de novo (chave, assinatura, permissão): para e avisa
const FATAL_CODES = new Set([-2014, -2015, -1022, -1002]);
export const isFatalSubscribeError = (error) => FATAL_CODES.has(Number(error?.code));
