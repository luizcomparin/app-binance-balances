// Regra dos alertas de indicador (funções puras). Usa as mesmas contas do gráfico (public/.../chart/*), então o valor
// do alerta é o do painel. A condição é avaliada também na vela em formação: o alerta dispara quando ela PASSA a valer
// (estava falsa e ficou verdadeira), no máximo uma vez por vela. Uma condição que já vale ao ligar o alerta não dispara.
import { movingAverage } from "../../public/components/price-chart/chart/movingAverage.js";
import { rsi } from "../../public/components/price-chart/chart/rsi.js";
import { MACD_DEFAULT, macd } from "../../public/components/price-chart/chart/macd.js";
import { bollinger } from "../../public/components/price-chart/chart/bollinger.js";
import { formatPrice } from "../../public/core/format.js";

export const INDICATOR_INTERVALS = { "15m": "15 min", "1h": "1h", "4h": "4h", "1d": "Diário", "1w": "Semanal" };
export const INTERVAL_MS = { "15m": 15 * 60_000, "1h": 3_600_000, "4h": 4 * 3_600_000, "1d": 86_400_000, "1w": 7 * 86_400_000 };
const MA_TYPES = ["SMA", "EMA"];
const fmt = (v, digits = 1) => v.toLocaleString("pt-BR", { maximumFractionDigits: digits });

function badInput(message) {
	const err = new Error(message);
	err.status = 400;
	return err;
}
function int(value, min, max, name) {
	if (!Number.isInteger(value) || value < min || value > max) throw badInput(`${name}: use um número inteiro de ${min} a ${max}.`);
	return value;
}
function num(value, min, max, name) {
	if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) throw badInput(`${name}: use um número de ${min} a ${max}.`);
	return value;
}
const maType = (v) => {
	if (!MA_TYPES.includes(v)) throw badInput("Tipo de média inválido.");
	return v;
};

/**
 * Cada indicador: parse(corpo) → parâmetros válidos; name(c) → "RSI 14"; cond(c, passado) → "acima de 70";
 * states(c, points) → por vela, { on, value } ou null (sem histórico suficiente).
 */
const INDICATORS = {
	rsi: {
		label: "RSI",
		parse: (b) => ({ period: int(b.period ?? 14, 2, 100, "Período do RSI"), level: num(b.level ?? 70, 1, 99, "Nível do RSI") }),
		name: (c) => `RSI ${c.period}`,
		cond: (c, past) => `${past ? "cruzou" : "cruzar"} ${c.direction === "above" ? "acima" : "abaixo"} de ${fmt(c.level)}`,
		show: (v) => `RSI ${fmt(v)}`,
		states(c, points) {
			return rsi(points, c.period).map((v) => (v === null ? null : { on: c.direction === "above" ? v > c.level : v < c.level, value: v }));
		},
	},
	"price-ma": {
		label: "Preço × média móvel",
		parse: (b) => ({ maType: maType(b.maType ?? "EMA"), period: int(b.period ?? 200, 2, 500, "Período da média") }),
		name: () => "Preço",
		cond: (c, past) => `${past ? "cruzou" : "cruzar"} a ${c.maType} ${c.period} ${c.direction === "above" ? "para cima" : "para baixo"}`,
		show: (v) => `média em ${formatPrice(v)}`,
		states(c, points) {
			return movingAverage(points, c.period, c.maType).map((ma, i) =>
				ma === null ? null : { on: c.direction === "above" ? points[i].close > ma : points[i].close < ma, value: ma }
			);
		},
	},
	"ma-cross": {
		label: "Cruzamento de médias",
		parse(b) {
			const c = { maType: maType(b.maType ?? "EMA"), fast: int(b.fast ?? 50, 2, 499, "Média rápida"), slow: int(b.slow ?? 200, 3, 500, "Média lenta") };
			if (c.fast >= c.slow) throw badInput("A média rápida precisa ter período menor que a lenta.");
			return c;
		},
		name: (c) => `${c.maType} ${c.fast}`,
		cond: (c, past) => `${past ? "cruzou" : "cruzar"} a ${c.maType} ${c.slow} ${c.direction === "above" ? "para cima" : "para baixo"}`,
		show: (v) => `diferença ${fmt(v, 2)}%`,
		states(c, points) {
			const fast = movingAverage(points, c.fast, c.maType);
			const slow = movingAverage(points, c.slow, c.maType);
			return fast.map((f, i) => {
				const s = slow[i];
				if (f === null || s === null) return null;
				return { on: c.direction === "above" ? f > s : f < s, value: (f / s - 1) * 100 };
			});
		},
	},
	"macd-signal": {
		label: "MACD × sinal",
		parse: () => ({}),
		name: () => `MACD ${MACD_DEFAULT.fast}/${MACD_DEFAULT.slow}/${MACD_DEFAULT.signal}`,
		cond: (c, past) => `${past ? "cruzou" : "cruzar"} o sinal ${c.direction === "above" ? "para cima" : "para baixo"}`,
		show: (v) => `histograma ${fmt(v, 4)}`,
		states(c, points) {
			const { hist } = macd(points, MACD_DEFAULT);
			return hist.map((h) => (h === null ? null : { on: c.direction === "above" ? h > 0 : h < 0, value: h }));
		},
	},
	"macd-zero": {
		label: "MACD × zero",
		parse: () => ({}),
		name: () => `MACD ${MACD_DEFAULT.fast}/${MACD_DEFAULT.slow}`,
		cond: (c, past) => `${past ? "cruzou" : "cruzar"} o zero ${c.direction === "above" ? "para cima" : "para baixo"}`,
		show: (v) => `MACD ${fmt(v, 4)}`,
		states(c, points) {
			return macd(points, MACD_DEFAULT).macd.map((m) => (m === null ? null : { on: c.direction === "above" ? m > 0 : m < 0, value: m }));
		},
	},
	bollinger: {
		label: "Bandas de Bollinger",
		parse: (b) => ({ period: int(b.period ?? 20, 2, 200, "Período do Bollinger"), mult: num(b.mult ?? 2, 0.5, 5, "Desvios do Bollinger") }),
		name: () => "Preço",
		cond: (c, past) => `${past ? "saiu" : "sair"} ${c.direction === "above" ? "acima da banda superior" : "abaixo da banda inferior"} (Bollinger ${c.period}, ${fmt(c.mult)})`,
		show: (v) => `banda em ${formatPrice(v)}`,
		states(c, points) {
			const { upper, lower } = bollinger(points, c.period, c.mult);
			return points.map((p, i) => {
				const band = c.direction === "above" ? upper[i] : lower[i];
				if (band === null) return null;
				return { on: c.direction === "above" ? p.close > band : p.close < band, value: band };
			});
		},
	},
	volume: {
		label: "Volume",
		parse: (b) => ({ period: int(b.period ?? 20, 2, 200, "Período da média do volume"), factor: num(b.factor ?? 2, 1.1, 50, "Múltiplo do volume") }),
		name: () => "Volume",
		cond: (c, past) => `${past ? "passou de" : "passar de"} ${fmt(c.factor)}× a média de ${c.period} velas`,
		show: (v) => `${fmt(v)}× a média`,
		// média das velas ANTERIORES: a vela que está crescendo não puxa a própria referência
		states(c, points) {
			const avg = movingAverage(points, c.period, "SMA", "volume");
			return points.map((p, i) => {
				const ref = i > 0 ? avg[i - 1] : null;
				if (!(ref > 0)) return null;
				const ratio = p.volume / ref;
				return { on: ratio >= c.factor, value: ratio };
			});
		},
	},
};

/** Corpo da página → parâmetros do alerta de indicador ({ interval, indicator, direction, ...do indicador }) */
export function parseIndicatorCondition(body) {
	const def = Object.hasOwn(INDICATORS, body.indicator) ? INDICATORS[body.indicator] : null;
	if (!def) throw badInput("Indicador inválido.");
	if (!Object.hasOwn(INDICATOR_INTERVALS, body.interval)) throw badInput("Tempo gráfico inválido.");
	const direction = body.indicator === "volume" ? "above" : body.direction;
	if (direction !== "above" && direction !== "below") throw badInput("Direção inválida.");
	return { interval: body.interval, indicator: body.indicator, direction, ...def.parse(body) };
}

/** "RSI 14 cruzar acima de 70 · 1h" */
export function describeIndicator(c, past = false) {
	const def = INDICATORS[c.indicator];
	return `${def.name(c)} ${def.cond(c, past)} · ${INDICATOR_INTERVALS[c.interval]}`;
}

export const showIndicatorValue = (c, value) => INDICATORS[c.indicator].show(value);

/** Estado da condição em cada vela: [{ on, value } | null] */
export const indicatorStates = (c, points) => INDICATORS[c.indicator].states(c, points);

/**
 * Passa pelas velas novas e devolve o estado seguinte e os disparos.
 * st = { on (true | false | null = ainda não conhecido), checkedBar (última vela fechada avaliada), lastBar (vela do
 * último disparo) }. catchUp: avalia também as velas FECHADAS depois de checkedBar (o que passou com a conexão caída
 * ou o server desligado; nelas só o fechamento é conhecido). A última vela é a em formação.
 * Devolve { on, checkedBar, lastBar, events: [{ index }] }.
 */
export function scanIndicator(st, points, states, { catchUp = false } = {}) {
	let { on, checkedBar, lastBar } = st;
	const events = [];
	const last = points.length - 1;
	const step = (i) => {
		const s = states[i];
		if (!s) return;
		if (s.on && on === false && points[i].time !== lastBar) {
			events.push({ index: i });
			lastBar = points[i].time;
		}
		on = s.on;
	};
	if (catchUp && checkedBar !== null) for (let i = 0; i < last; i++) if (points[i].time > checkedBar) step(i);
	if (last >= 0) step(last);
	if (last >= 1) checkedBar = points[last - 1].time;
	return { on, checkedBar, lastBar, events };
}
