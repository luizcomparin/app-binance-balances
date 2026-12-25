// Alertas: validação do que a página manda, sons disponíveis e textos (funções puras).
import { ACCOUNT_LABELS } from "../lib/accountScope.js";
import { isYahooId, parseYahooId } from "../lib/yahoo.js";
import { formatPrice, formatQty } from "../../public/core/format.js";
import { describeIndicator, parseIndicatorCondition, showIndicatorValue } from "./indicatorRule.js";

export const MAX_ALERTS = 100;
const NOTE_MAX = 80;
export const COOLDOWNS_MIN = [1, 5, 15, 60, 240, 1440];
const DIRECTIONS = { up: "subir até", down: "cair até", cross: "cruzar" };
const SIDES = { any: "compra ou venda", BUY: "compra", SELL: "venda" };

// Sons do próprio Windows. Os curtos tocam uma vez; os longos se repetem até a notificação ser fechada (insistente)
const looping = (name, label) => Array.from({ length: 10 }, (_, i) => ({ id: `Looping.${name}${i ? i + 1 : ""}`, label: `${label} ${i + 1}` }));
export const SOUNDS = {
	short: [
		{ id: "Reminder", label: "Lembrete" },
		{ id: "Default", label: "Padrão" },
		{ id: "IM", label: "Mensagem" },
		{ id: "Mail", label: "E-mail" },
		{ id: "SMS", label: "SMS" },
	],
	insistent: [...looping("Alarm", "Alarme"), ...looping("Call", "Toque")],
};

// erro que a rota devolve com este status e esta mensagem
export function alertError(message, status = 400) {
	const err = new Error(message);
	err.status = status;
	return err;
}

function oneOf(value, list, message) {
	if (!list.includes(value)) throw alertError(message);
	return value;
}

export function parseSound({ sound, insistent = false }) {
	oneOf(insistent, [true, false], "Opção \"Insistente\" inválida.");
	const ids = SOUNDS[insistent ? "insistent" : "short"].map((s) => s.id);
	return { insistent, sound: oneOf(sound ?? ids[0], ids, "Som inválido.") };
}

/** Corpo mandado pela página → campos do alerta, completos e válidos. Campo inválido = erro, nunca um valor trocado. */
export function parseAlertInput(body) {
	if (!body || typeof body !== "object") throw alertError("Alerta inválido.");
	const kind = oneOf(body.kind, ["price", "order", "indicator"], "Tipo de alerta inválido.");
	const allAssets = kind === "order" && body.asset === null; // ordem: null = qualquer moeda
	// ativo do Yahoo Finance ("Y:MSTR"): só alerta de preço (sem conta na Binance e sem as velas dos indicadores)
	if (kind !== "price" && isYahooId(body.asset)) throw alertError(`Alerta de ${kind === "order" ? "ordem executada" : "indicador"} só para moedas da Binance: ${parseYahooId(body.asset)} é do Yahoo Finance.`);
	const validAsset = typeof body.asset === "string" && (/^[A-Z0-9]{1,20}$/.test(body.asset) || isYahooId(body.asset));
	if (!allAssets && !validAsset) throw alertError("Moeda inválida.");
	const note = body.note ?? "";
	if (typeof note !== "string") throw alertError("Observação inválida.");
	const common = {
		kind,
		asset: body.asset,
		// sem caracteres de controle: o XML da notificação não os aceita
		note: note.replace(/[\u0000-\u001f\u007f￾￿]+/g, " ").trim().slice(0, NOTE_MAX),
		repeat: oneOf(body.repeat ?? kind !== "price", [true, false], "Opção de repetição inválida."),
		...parseSound(body),
	};
	if (kind === "order") return { ...common, side: oneOf(body.side ?? "any", Object.keys(SIDES), "Lado da ordem inválido.") };
	if (kind === "indicator") return { ...common, ...parseIndicatorCondition(body) };
	const { target } = body;
	if (typeof target !== "number" || !Number.isFinite(target) || target <= 0) throw alertError("Informe um preço maior que zero.");
	return {
		...common,
		target,
		direction: oneOf(body.direction, Object.keys(DIRECTIONS), "Condição de preço inválida."),
		cooldownMin: oneOf(body.cooldownMin ?? 5, COOLDOWNS_MIN, "Intervalo de repetição inválido."),
	};
}

// par como no gráfico; ativo do Yahoo na moeda dele (market.quote, de quando o alerta foi ligado): "MSTR/USD"
function pairLabel(asset, market) {
	if (isYahooId(asset)) return market?.quote ? `${parseYahooId(asset)}/${market.quote}` : parseYahooId(asset);
	return asset === "USDT" ? "USDT/BRL" : `${asset}/USDT`;
}

export const accountLabel = (account) => `Conta ${ACCOUNT_LABELS[account]}`;

/** O que o alerta vigia: "BTC/USDT cair até 60.000,00" / "Ordem executada: BTC, venda" / "BTC/USDT: RSI 14 cruzar acima de 70 · 1h" */
export function describeAlert(a) {
	if (a.kind === "indicator") return `${pairLabel(a.asset)}: ${describeIndicator(a)}`;
	if (a.kind === "price") return `${pairLabel(a.asset, a.market)} ${DIRECTIONS[a.direction]} ${formatPrice(a.target)}`;
	return `Ordem executada: ${a.asset ?? "todas as moedas"}, ${SIDES[a.side]}`;
}

/** Texto do disparo de preço: { title, text } */
export function priceEventText(alert, { fired, price }) {
	const verb = fired === "up" ? "subiu até" : "caiu até";
	return { title: `${pairLabel(alert.asset, alert.market)} ${verb} ${formatPrice(alert.target)}`, text: `Preço: ${formatPrice(price)}` };
}

/** Texto do disparo de indicador: { title, text }; value = valor do indicador, price = preço naquele momento */
export function indicatorEventText(alert, { value, price }) {
	return { title: `${pairLabel(alert.asset)}: ${describeIndicator(alert, true)}`, text: `${showIndicatorValue(alert, value)} · preço ${formatPrice(price)}` };
}

/** Texto do disparo de ordem executada: { title, text } */
export function orderEventText(order, { baseAsset, quoteAsset }) {
	const qty = Number(order.executedQty);
	const quote = Number(order.cummulativeQuoteQty); // negativo = a Binance não tem o total
	const partial = order.status === "FILLED" ? "" : " em parte e encerrada";
	const value = quote > 0 ? ` a ${formatPrice(quote / qty)} = ${formatPrice(quote)} ${quoteAsset}` : "";
	return {
		title: `${order.side === "BUY" ? "Compra" : "Venda"} de ${baseAsset} executada${partial}`,
		text: `${formatQty(qty)} ${baseAsset}${value}`,
	};
}
