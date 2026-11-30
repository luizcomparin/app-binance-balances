// Custo de mineração do Bitcoin (rota /mining-cost): quanto custa, só em energia, minerar 1 BTC em cada dia.
//
//   energia por dia (kWh) = hashrate (TH/s) × eficiência média dos mineradores (J/TH) × 24 / 1000
//   custo por BTC (US$)   = energia por dia × preço da energia (US$/kWh) ÷ BTC emitidos no dia
//
// O hashrate diário e a altura dos blocos vêm da mempool.space; a eficiência e o preço da energia são
// premissas do modelo (tabela abaixo). Dois cenários de energia dão a faixa: barata (borda de baixo) e
// cara (borda de cima). Não inclui equipamento, refrigeração nem margem: é o custo de energia.
import { cached } from "../lib/cache.js";
import { mempoolGet } from "../mempool/client.js";

// o hashrate sai uma vez por dia; 6 h bastam e poupam a fonte (a resposta tem ~400 KB)
const CACHE_MS = 6 * 60 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;
const BLOCKS_PER_DAY = 144; // um bloco a cada ~10 min (a dificuldade se ajusta para isso)
const HALVING_INTERVAL = 210000; // blocos entre dois halvings
const INITIAL_SUBSIDY = 50; // BTC por bloco antes do primeiro halving

// preço da energia em cada cenário (US$/kWh)
export const KWH_LOW = 0.04;
export const KWH_HIGH = 0.06;
// média móvel do hashrate (o valor diário oscila muito por sorte na mineração dos blocos)
export const SMOOTH_DAYS = 14;

// Eficiência média estimada da frota de mineradores (J/TH) no início de cada ano: a mistura de máquinas
// novas e antigas ligadas na rede, não a da melhor máquina à venda. Entre dois anos, interpolada em escala
// log; antes do primeiro e depois do último, o valor da ponta. A série começa no primeiro ano da tabela.
export const EFFICIENCY = [
	["2014-01-01", 1500],
	["2015-01-01", 900],
	["2016-01-01", 450],
	["2017-01-01", 200],
	["2018-01-01", 120],
	["2019-01-01", 90],
	["2020-01-01", 70],
	["2021-01-01", 55],
	["2022-01-01", 45],
	["2023-01-01", 36],
	["2024-01-01", 29],
	["2025-01-01", 24],
	["2026-01-01", 21],
].map(([date, j]) => ({ t: Date.parse(`${date}T00:00:00Z`), j }));

/** Eficiência média da frota (J/TH) no instante t (ms) */
export function efficiencyAt(t, table = EFFICIENCY) {
	if (t <= table[0].t) return table[0].j;
	for (let i = 1; i < table.length; i++) {
		if (t > table[i].t) continue;
		const a = table[i - 1];
		const b = table[i];
		const f = (t - a.t) / (b.t - a.t);
		return Math.exp(Math.log(a.j) + f * (Math.log(b.j) - Math.log(a.j)));
	}
	return table.at(-1).j;
}

/**
 * Altura do bloco no instante t (ms), interpolada entre os ajustes de dificuldade (adjustments = [{ t (ms),
 * height }] em ordem de tempo). Antes do primeiro: 0; depois do último: segue a 144 blocos por dia.
 */
export function heightAt(t, adjustments) {
	if (!adjustments.length || t <= adjustments[0].t) return 0;
	let lo = 0;
	let hi = adjustments.length - 1;
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		if (adjustments[mid].t <= t) lo = mid;
		else hi = mid - 1;
	}
	const a = adjustments[lo];
	const b = adjustments[lo + 1];
	if (!b) return a.height + ((t - a.t) / DAY_MS) * BLOCKS_PER_DAY;
	return a.height + ((t - a.t) / (b.t - a.t)) * (b.height - a.height);
}

/** Recompensa por bloco (BTC) na altura `height` (sem as taxas) */
export function subsidyAt(height) {
	return INITIAL_SUBSIDY / 2 ** Math.floor(Math.max(0, height) / HALVING_INTERVAL);
}

/**
 * Resposta de /api/v1/mining/hashrate/all → [{ t (ms), low, high }] em ordem de tempo: custo de energia
 * por BTC (US$) com a energia barata (low) e cara (high). hashrate = média dos últimos SMOOTH_DAYS dias
 * com valor; começa no primeiro ano da tabela de eficiência. Linhas inválidas são descartadas.
 */
export function miningCostRows(raw, { kwhLow = KWH_LOW, kwhHigh = KWH_HIGH, smoothDays = SMOOTH_DAYS, table = EFFICIENCY } = {}) {
	const adjustments = (raw?.difficulty || [])
		.map((d) => ({ t: Number(d?.time) * 1000, height: Number(d?.height) }))
		.filter((d) => Number.isFinite(d.t) && Number.isFinite(d.height))
		.sort((a, b) => a.t - b.t);
	const days = (raw?.hashrates || [])
		.map((h) => ({ t: Number(h?.timestamp) * 1000, h: Number(h?.avgHashrate) }))
		.filter((d) => Number.isFinite(d.t) && d.t > 0 && Number.isFinite(d.h) && d.h > 0)
		.sort((a, b) => a.t - b.t);

	const rows = [];
	const windowVals = [];
	let sum = 0;
	for (const d of days) {
		windowVals.push(d.h);
		sum += d.h;
		if (windowVals.length > smoothDays) sum -= windowVals.shift();
		if (d.t < table[0].t) continue;
		const th = sum / windowVals.length / 1e12; // H/s → TH/s
		const kwhPerDay = (th * efficiencyAt(d.t, table) * 24) / 1000;
		const btcPerDay = BLOCKS_PER_DAY * subsidyAt(heightAt(d.t, adjustments));
		const round = (v) => Math.round(v * 100) / 100;
		rows.push({ t: d.t, low: round((kwhPerDay * kwhLow) / btcPerDay), high: round((kwhPerDay * kwhHigh) / btcPerDay) });
	}
	return rows;
}

export function buildMiningCost() {
	return cached("miningCost", CACHE_MS, computeMiningCost).catch((err) => ({ available: false, reason: "error", message: err.message }));
}

async function computeMiningCost() {
	const raw = await mempoolGet("/api/v1/mining/hashrate/all");
	const rows = miningCostRows(raw);
	if (!rows.length) return { available: false, reason: "no-data" };
	const last = rows.at(-1);
	return {
		available: true,
		source: "mempool.space",
		rows,
		assumptions: { kwhLow: KWH_LOW, kwhHigh: KWH_HIGH, smoothDays: SMOOTH_DAYS, efficiencyNow: Math.round(efficiencyAt(last.t) * 10) / 10 },
		generatedAt: Date.now(),
	};
}
