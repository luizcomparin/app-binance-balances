// Varredura histórica dos sinais: refaz as tabelas de docs/sinais/calibracao.md.
// Uso (na raiz do projeto, com o server ligado e a chave da Coinalyze configurada):
//   node docs/sinais/calibrar.mjs [http://127.0.0.1:PORTA]
// Só lê dados de mercado do server local. Usa o código real dos sinais (public/components/price-chart/signals/).
import { signalHistory } from "../../public/components/price-chart/signals/signalHistory.js";
import { SIGNAL_DEFAULTS, SIGNAL_FAMILIES } from "../../public/components/price-chart/signals/signals.js";

const BASE = process.argv[2] || "http://127.0.0.1:3300";
const DAY = 24 * 60 * 60 * 1000;
const ASSETS = ["BTC", "ETH", "SOL", "XRP", "LINK"];
const END = Date.UTC(2026, 10, 26); // período da primeira calibração: dias fechados até aqui
const CANDLES = 3000; // velas diárias por moeda, as mesmas que a página carrega para os sinais
const WARMUP = 600; // velas antes do 1º dia avaliado (percentis e médias longas já com histórico)
const SPLIT = Date.UTC(2024, 0, 1); // ajuste até 2023, teste de 2024 em diante
const HORIZONS = [30, 90];
const GAP = 14; // "por vez": acendeu depois de mais de 14 dias apagado
const STRICT = { ...SIGNAL_DEFAULTS, fngFear: 15, fngGreed: 85, liqHigh: 95 };

async function get(path) {
  const res = await fetch(BASE + path);
  const json = await res.json();
  if (!res.ok || json.available === false) throw new Error(`${path}: ${json.error || json.message || json.reason || res.status}`);
  return json;
}

async function klines(asset, interval, pages) {
  let points = [];
  let before = null;
  for (let i = 0; i < pages; i++) {
    const page = (await get(`/price-chart/${asset}?interval=${interval}&limit=1000${before ? `&before=${before}` : ""}`)).points;
    points = [...page, ...points];
    if (page.length < 1000) break;
    before = page[0].time;
  }
  return points;
}

// [{ asset, t, on, strict, change: { 30, 90 } }], um por dia e por moeda
async function sweep() {
  const fearGreed = (await get("/fear-greed")).rows;
  // baixa tudo antes: a conta trava o processo por segundos, e a conexão com o server cairia no meio
  const data = [];
  for (const asset of ASSETS) {
    data.push({ asset, all: await klines(asset, "1d", 4), weekly: await klines(asset, "1w", 1), liquidations: { rows: (await get(`/liquidations/${asset}?interval=1d`)).rows } });
  }
  const rows = [];
  for (const { asset, all, weekly, liquidations } of data) {
    const daily = all.filter((p) => p.time < END).slice(-CANDLES);
    const input = { daily, weekly, fearGreed, funding: null, liquidations };
    const run = (cfg) => signalHistory(input, { now: END, cfg, opts: { firstDay: WARMUP, sliceMs: Infinity } });
    const [days, strict] = [await run(SIGNAL_DEFAULTS), await run(STRICT)];
    const closeAt = new Map(all.map((p) => [p.time, p.close]));
    const change = (d, h) => (closeAt.has(d.t + h * DAY) && d.t + h * DAY < END ? closeAt.get(d.t + h * DAY) / d.close - 1 : null);
    days.forEach((d, i) => rows.push({ asset, t: d.t, on: d.on, strict: strict[i].on, change: Object.fromEntries(HORIZONS.map((h) => [h, change(d, h)])) }));
    console.error(`${asset}: ${days.length} dias`);
  }
  return rows;
}

const median = (v) => {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : NaN;
};
const pct = (v, digits = 0) => `${(v * 100).toFixed(digits).replace(".", ",").replace(/^-0$/, "0")}%`;
const sign = (v) => (Math.round(v * 100) > 0 ? "+" : "") + pct(v);
const outcome = (list, h) => {
  const v = list.map((r) => r.change[h]).filter((x) => x !== null);
  return { n: v.length, med: median(v), up: v.filter((x) => x > 0).length / v.length };
};
const cell = (list, h) => {
  const o = outcome(list, h);
  return o.n ? `${sign(o.med)} / ${pct(o.up)}` : "–";
};

// dias em que `test` vale, e em que começou um período (gapDays = dias apagados que separam dois períodos)
function pick(rows, test, gapDays = 0) {
  const last = {};
  const active = [];
  const starts = [];
  for (const r of rows) {
    if (!test(r)) continue;
    active.push(r);
    if (last[r.asset] === undefined || r.t - last[r.asset] > (gapDays || 1) * DAY) starts.push(r);
    last[r.asset] = r.t;
  }
  return { active, starts };
}
const table = (head, lines) => console.log(`| ${head.join(" | ")} |\n|${head.map(() => "---").join("|")}|\n${lines.map((l) => `| ${l.join(" | ")} |`).join("\n")}\n`);
const row = (rows, name, test) => {
  const { active, starts } = pick(rows, test);
  return [name, pct(active.length / rows.length, 1), starts.length, cell(active, 30), cell(active, 90)];
};

const IDS = SIGNAL_FAMILIES.flatMap((f) => f.ids);
const other = { bottom: "top", top: "bottom" };
const loose = (on, side) => IDS.filter((id) => on[id] === side).length;
const families = (on, side) => SIGNAL_FAMILIES.filter((f) => f.ids.some((id) => on[id] === side)).length;
const wins = (count, side, min, key = "on") => (r) => count(r[key], side) >= min && count(r[key], other[side]) <= 1;
const weekly = (r) => r.on["rsi-w"] === "bottom" || r.on["rsi-div-w"] === "bottom";

const NAMES = {
  bottom: { "rsi-w": "RSI semanal sobrevendido", "rsi-div-w": "Divergência de alta semanal", "rsi-d": "RSI diário sobrevendido", "rsi-div-d": "Divergência de alta diária", "stretch-d": "Esticagem diária para baixo", "stretch-w": "Esticagem semanal para baixo", liq: "Cascata de longs", fng: "Fear & Greed em medo extremo" },
  top: { "rsi-d": "RSI diário sobrecomprado", "rsi-w": "RSI semanal sobrecomprado", "rsi-div-d": "Divergência de baixa diária", "rsi-div-w": "Divergência de baixa semanal", "stretch-d": "Esticagem diária para cima", "stretch-w": "Esticagem semanal para cima", liq: "Cascata de shorts", fng: "Fear & Greed em ganância extrema" },
};

const rows = await sweep();
const fit = rows.filter((r) => r.t < SPLIT);
const later = rows.filter((r) => r.t >= SPLIT);
console.log(`Dias-moeda: ${rows.length}, de ${new Date(Math.min(...rows.map((r) => r.t))).toISOString().slice(0, 10)} a ${new Date(Math.max(...rows.map((r) => r.t))).toISOString().slice(0, 10)}`);
console.log(`Linha de base: 30 dias ${cell(rows, 30)}; 90 dias ${cell(rows, 90)}`);
console.log(`  até 2023: ${cell(fit, 30)}; ${cell(fit, 90)} · 2024 em diante: ${cell(later, 30)}; ${cell(later, 90)}\n`);

const HEAD = ["Sinal", "Dias ativos", "Episódios", "30 dias: mediana / em alta", "90 dias: mediana / em alta"];
for (const side of ["bottom", "top"]) table(HEAD, Object.entries(NAMES[side]).map(([id, name]) => row(rows, name, (r) => r.on[id] === side)));

table(["Regra", ...HEAD.slice(1)], [
  row(rows, "Fundo: 3 ou mais **sinais**", wins(loose, "bottom", 3)),
  row(rows, "Fundo: 4 ou mais sinais", wins(loose, "bottom", 4)),
  row(rows, "Fundo: 3 ou mais **famílias**", wins(families, "bottom", 3)),
  row(rows, "Fundo provável (famílias e RSI semanal a favor)", (r) => r.on["region-strong"] === "bottom"),
  row(rows, "Topo: 3 ou mais sinais", wins(loose, "top", 3)),
  row(rows, "Topo: 3 ou mais famílias", wins(families, "top", 3)),
]);
console.log("Região de fundo por moeda:", ASSETS.map((a) => {
  const mine = rows.filter((r) => r.asset === a);
  const share = (test) => pct(mine.filter(test).length / mine.length, 1);
  return `${a} ${share(wins(families, "bottom", 3))} (sinais soltos ${share(wins(loose, "bottom", 3))})`;
}).join(" · "), "\n");

table(["Mais exigente (15/85 e percentil 95)", ...HEAD.slice(1)], [
  row(rows, "Medo extremo até 15", (r) => r.strict.fng === "bottom"),
  row(rows, "Cascata de longs no percentil 95", (r) => r.strict.liq === "bottom"),
  row(rows, "Fundo: 3 ou mais famílias", wins(families, "bottom", 3, "strict")),
]);

// ---- por vez e formas de pontuar: ajuste até 2023, teste de 2024 em diante
const perTime = (part, test) => {
  const starts = pick(rows, test, GAP).starts.filter((r) => part.includes(r));
  return `${pct(outcome(starts, 30).up)} / ${pct(outcome(starts, 90).up)} (${starts.length})`;
};
const perDay = (part, test) => `${pct(outcome(part.filter(test), 30).up)} / ${pct(outcome(part.filter(test), 90).up)}`;
const rule = wins(families, "bottom", 3);
const BOTTOM = Object.keys(NAMES.bottom);
// pesos tirados só do período de ajuste
const freq = Object.fromEntries(BOTTOM.map((id) => [id, fit.filter((r) => r.on[id] === "bottom").length / fit.length]));
const baseUp = outcome(fit, 90).up;
const WEIGHTS = {
  "Peso pela raridade do sinal": Object.fromEntries(BOTTOM.map((id) => [id, -Math.log(freq[id])])),
  "Peso pelo resultado passado de cada sinal": Object.fromEntries(BOTTOM.map((id) => [id, Math.max(0, outcome(fit.filter((r) => r.on[id] === "bottom"), 90).up - baseUp)])),
  "Peso pelo prazo (semanal vale 2, diário vale 1)": Object.fromEntries(BOTTOM.map((id) => [id, id.endsWith("-w") ? 2 : 1])),
};
const scoreOf = (weights) => (r) =>
  families(r.on, "top") > 1 ? 0 : SIGNAL_FAMILIES.reduce((sum, f) => sum + Math.max(0, ...f.ids.map((id) => (r.on[id] === "bottom" ? weights[id] || 0 : 0))), 0);
// corte: o mais alto que acende em ao menos tantos dias quanto a regra atual, no período de ajuste
const cutFor = (score) => {
  const target = fit.filter(rule).length;
  const scores = fit.map(score);
  return [...new Set(scores)].sort((a, b) => b - a).find((s) => scores.filter((x) => x >= s).length >= target);
};
const line = (name, test) => [name, perTime(fit, test), perTime(later, test)];
table(["Forma de pontuar (por vez: 30 / 90 dias em alta)", "Ajuste (até 2023)", "Teste (2024 em diante)"], [
  line("Regra atual: 3 ou mais famílias", rule),
  ...Object.entries(WEIGHTS).map(([name, weights]) => {
    const score = scoreOf(weights);
    const cut = cutFor(score);
    return line(name, (r) => score(r) >= cut);
  }),
  line("3 ou mais famílias **e** algum sinal semanal", (r) => rule(r) && BOTTOM.some((id) => id.endsWith("-w") && r.on[id] === "bottom")),
  line("3 ou mais famílias **e** RSI semanal a favor (Fundo provável)", (r) => rule(r) && weekly(r)),
  line("Só RSI semanal sobrevendido ou divergência de alta semanal", weekly),
]);
console.log(`Por dia, região de fundo: até 2023 ${perDay(fit, rule)} · depois ${perDay(later, rule)}`);
console.log(`Por dia, RSI semanal a favor: até 2023 ${perDay(fit, weekly)} · depois ${perDay(later, weekly)}`);
