// Regra dos alertas de preço (funções puras). O preço vem de velas de 1 minuto, para os pavios também contarem.
// `position` = de que lado do alvo o preço está: "below", "above" ou "at" (exatamente nele). O alerta dispara na
// PASSAGEM de um lado para o outro: um preço que já estava além do alvo quando o alerta nasceu não dispara.

export function positionOf(price, target) {
	if (price === target) return "at";
	return price > target ? "above" : "below";
}

/**
 * Trecho { high, low, close } percorrido desde a última leitura → { fired: "up" | "down" | null, position }.
 * direction: "up" (subir até o alvo), "down" (cair até) ou "cross" (qualquer um dos dois).
 */
export function evaluatePrice(position, target, direction, { high, low, close }) {
	const next = positionOf(close, target);
	const wants = (dir) => direction === dir || direction === "cross";
	let fired = null;
	if (position === "below" && high >= target) {
		if (wants("up")) fired = "up";
		else if (next === "below" && high > target) fired = "down"; // passou do alvo e já voltou: também caiu até ele
	} else if (position === "above" && low <= target) {
		if (wants("down")) fired = "down";
		else if (next === "above" && low < target) fired = "up";
	}
	return { fired, position: next };
}

/**
 * O que é NOVO numa vela em relação à última leitura dela. Máxima e mínima da vela são acumuladas desde o começo do
 * minuto: se não mudaram, são de antes e não contam de novo (vale só o caminho entre os dois últimos preços).
 * Sem leitura anterior, só o preço de agora conta. null = vela mais velha que a última lida.
 */
export function newRange(prev, { time, high, low, close }) {
	if (!prev) return { high: close, low: close, close };
	if (time < prev.time) return null;
	if (time > prev.time) return { high, low, close };
	return {
		high: high > prev.high ? high : Math.max(close, prev.close),
		low: low < prev.low ? low : Math.min(close, prev.close),
		close,
	};
}

/** Última leitura a guardar. Na mesma vela, o REST pode vir atrás do stream: máxima e mínima nunca encolhem. */
export function mergeCandle(prev, { time, high, low, close }, closed) {
	if (prev?.time !== time) return { time, high, low, close, closed };
	return { time, high: Math.max(high, prev.high), low: Math.min(low, prev.low), close, closed };
}

/** A vela `point` vem logo depois da última lida, sem nada perdido no meio? Senão, é preciso buscar o intervalo. */
export function isContiguous(prev, point, barMs = 60_000) {
	if (!prev || point.time <= prev.time) return true;
	return prev.closed && point.time === prev.time + barMs;
}
