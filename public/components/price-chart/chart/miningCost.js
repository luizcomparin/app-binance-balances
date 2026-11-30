// Custo de mineração do Bitcoin no gráfico: cor da faixa, texto de ajuda e encaixe do valor diário nas velas.

export const MINING_COLOR = "rgba(176, 96, 255, 0.9)"; // bordas da faixa
export const MINING_FILL = "rgba(176, 96, 255, 0.22)"; // preenchimento entre as bordas

/** Explicação da faixa (legenda); a = assumptions da resposta de /mining-cost */
export function miningCostHelp(a) {
  const kwh = (v) => `US$ ${String(v).replace(".", ",")}/kWh`;
  return (
    "Estimativa do custo de energia para minerar 1 BTC (fonte do hashrate: mempool.space): hashrate da rede " +
    `(média de ${a?.smoothDays ?? 14} dias) × eficiência média estimada dos mineradores ` +
    `(${a?.efficiencyNow ?? "?"} J/TH hoje) × preço da energia ÷ BTC emitidos no dia. ` +
    `Borda de baixo: energia a ${kwh(a?.kwhLow ?? 0.04)}; de cima: ${kwh(a?.kwhHigh ?? 0.06)}. ` +
    "Não inclui equipamento nem outros custos. Historicamente, o preço abaixo da faixa marcou fundos de ciclo (não é garantia)."
  );
}

// o valor do dia vale até sair o próximo; sem valor novo há mais que isso, a fonte parou: não repete
const STALE_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Encaixa a série diária (rows = [{ t, low, high }], em ordem de tempo) nas velas (points = [{ time }]).
 * Cada vela fica com o último valor até o fim dela (em S e M, o do último dia; em 1h/4h, o do dia se
 * repete). Devolve { low, high } alinhados às velas (null antes do primeiro valor ou com a fonte parada).
 */
export function alignMiningCost(points, rows) {
  const n = points?.length || 0;
  const low = new Array(n).fill(null);
  const high = new Array(n).fill(null);
  if (!n || !rows?.length) return { low, high };
  const lastT = rows.at(-1).t;
  let next = 0;
  let cur = null;
  for (let i = 0; i < n; i++) {
    const end = i + 1 < n ? points[i + 1].time : Infinity;
    while (next < rows.length && rows[next].t < end) cur = rows[next++];
    if (!cur || points[i].time - lastT > STALE_MS) continue;
    low[i] = cur.low;
    high[i] = cur.high;
  }
  return { low, high };
}
