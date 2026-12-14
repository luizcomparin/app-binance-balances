// Regra dos alertas de ordem executada (funções puras). A conta é lida de tempos em tempos (a chave principal só lê):
// uma ordem que sumiu das abertas, ou saldos que mudaram, dizem em quais pares procurar ordens executadas.
import { changedAssets } from "../lib/accountSignature.js";

const OPEN_STATUSES = new Set(["NEW", "PARTIALLY_FILLED", "PENDING_NEW", "PENDING_CANCEL"]);
// pares consultados por leitura (cada um pesa 20): saldo de muitas moedas mudando de uma vez não é uma ordem
export const MAX_SYMBOLS = 20;

export const orderKey = (o) => `${o.symbol}:${o.orderId}`;

/** Ordem encerrada com alguma quantidade executada (inclusive cancelada ou expirada depois de executar em parte) */
export const isExecuted = (o) => !OPEN_STATUSES.has(o.status) && Number(o.executedQty) > 0;

/**
 * Pares a consultar: os das ordens que saíram das abertas e os formados por duas moedas cujo saldo mudou (pega também
 * ordens a mercado, que nunca aparecem como abertas). prev e next: { open: [{ symbol, orderId }], balances }.
 */
export function symbolsToCheck(prev, next, symbolInfo) {
	const open = new Set(next.open.map(orderKey));
	const symbols = new Set(prev.open.filter((o) => !open.has(orderKey(o))).map((o) => o.symbol));
	const changed = changedAssets(prev.balances, next.balances);
	for (const base of changed) for (const quote of changed) if (Object.hasOwn(symbolInfo, base + quote)) symbols.add(base + quote);
	return [...symbols].slice(0, MAX_SYMBOLS);
}

/** O alerta vale para esta ordem? baseAsset = moeda da ordem; só ordens executadas depois que o alerta foi ligado */
export function matchesOrder(alert, order, baseAsset) {
	if (alert.asset && alert.asset !== baseAsset) return false;
	if (alert.side !== "any" && alert.side !== order.side) return false;
	return Number(order.updateTime) >= alert.since;
}
