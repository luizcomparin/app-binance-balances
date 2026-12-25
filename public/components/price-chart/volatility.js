// Estatística de oscilação a partir da volatilidade histórica (funções puras, sem DOM).
// NÃO é previsão: assume que a moeda continua oscilando como no último ano e sem tendência
// (passeio aleatório lognormal). Serve para ter noção de "quanto costuma andar".

// Velas diárias por ano: cripto negocia todos os dias; ações, índices, futuros e câmbio (ativos do Yahoo), ~252
// pregões. É também quantas velas entram no cálculo (o último ano). O mínimo para ter algum sentido é de 30 velas.
export const CRYPTO_DAYS_PER_YEAR = 365;
export const TRADING_DAYS_PER_YEAR = 252;
const MIN_DAYS = 30;

// Distribuição normal acumulada Φ(x) (aproximação de Abramowitz-Stegun, erro < 1e-7)
function normCdf(x) {
  const t = 1 / (1 + 0.3275911 * (Math.abs(x) / Math.SQRT2));
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - poly * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

/**
 * Volatilidade diária (desvio padrão dos retornos log diários) a partir de velas diárias, no último ano
 * (daysPerYear velas: 365 em cripto, 252 pregões nos ativos do Yahoo). "Diária" = por vela diária: num ativo do
 * Yahoo, por pregão.
 * Retorna { sigmaDaily, days, price, daysPerYear } ou null se o histórico for curto demais.
 */
export function dailyVolatility(dailyPoints, daysPerYear = CRYPTO_DAYS_PER_YEAR) {
  const closes = dailyPoints.map((p) => p.close).filter((c) => c > 0).slice(-(daysPerYear + 1));
  if (closes.length < MIN_DAYS + 1) return null;

  const returns = [];
  for (let i = 1; i < closes.length; i++) returns.push(Math.log(closes[i] / closes[i - 1]));
  const mean = returns.reduce((a, r) => a + r, 0) / returns.length;
  const variance = returns.reduce((a, r) => a + (r - mean) ** 2, 0) / (returns.length - 1);

  return { sigmaDaily: Math.sqrt(variance), days: returns.length, price: closes.at(-1), daysPerYear };
}

// Volatilidade anualizada (%), a forma mais comum de comparar ativos: σ por vela diária × √(velas por ano)
// (cripto opera 365 dias; ações e afins, ~252 pregões)
export function annualizedPct(sigmaDaily, daysPerYear = CRYPTO_DAYS_PER_YEAR) {
  return sigmaDaily * Math.sqrt(daysPerYear) * 100;
}

// Faixa de preço em `days` velas diárias (dias em cripto, pregões nos ativos do Yahoo) para z desvios:
// z=1 ≈ 68% dos casos, z=1.96 ≈ 95%
export function priceBand(price, sigmaDaily, days, z = 1) {
  const s = sigmaDaily * Math.sqrt(days) * z;
  return { low: price * Math.exp(-s), high: price * Math.exp(s) };
}

// Chance (0–1) de o preço *tocar* `target` em algum momento dos próximos `days` dias (pregões nos ativos do Yahoo)
// (princípio da reflexão, sem tendência): 2 · (1 − Φ(|ln(alvo/atual)| / (σ·√dias)))
export function touchProbability(price, target, sigmaDaily, days) {
  if (!price || !target || !sigmaDaily || !days) return null;
  const distance = Math.abs(Math.log(target / price));
  if (distance === 0) return 1;
  return Math.min(1, 2 * (1 - normCdf(distance / (sigmaDaily * Math.sqrt(days)))));
}
