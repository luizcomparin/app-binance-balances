// Vela em andamento do tempo real (core/live.js → CANDLE_UPDATED) encaixada nas velas carregadas.
// (O server faz o mesmo na página mais recente de /price-chart: mergeLivePoint em server/services/priceChart.js.)

/**
 * Quando recalcular o que depende da vela diária (sinais): `delayMs` depois do próximo fechamento (00:00 UTC),
 * para o cache de velas da página (60 s) já ter vencido. Em ms.
 */
export function nextDailyCloseAt(now, delayMs = 90 * 1000) {
  const DAY = 24 * 60 * 60 * 1000;
  return Math.floor(now / DAY) * DAY + DAY + delayMs;
}

/**
 * points: velas carregadas (mais antiga primeiro); point: vela do stream; intervalMs: duração da vela.
 * Devolve o novo array (mesma abertura substitui a última; a seguinte entra no fim), "gap" se faltam velas entre
 * a última carregada e a do stream (conexão ficou fora: é preciso recarregar) ou null se não há o que fazer
 * (sem velas ou a do stream é mais antiga).
 */
export function mergeLivePoint(points, point, intervalMs) {
  if (!points?.length || !point) return null;
  const last = points.at(-1);
  if (point.time < last.time) return null;
  if (point.time === last.time) return [...points.slice(0, -1), point];
  // 1,5 vela de folga: a vela de 1 mês varia de 28 a 31 dias (INTERVAL_MS conta 30)
  if (point.time - last.time > intervalMs * 1.5) return "gap";
  return [...points, point];
}
