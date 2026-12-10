// Dados de futuros do tempo real (core/live.js → FUTURES_UPDATED, LIQUIDATIONS_UPDATED) encaixados nos dados
// carregados por REST (/futures-data e /liquidations). Funções puras: devolvem arrays novos (o gráfico compara
// por referência para saber se precisa redesenhar).

/**
 * Sem chave da Coinalyze, com o tempo real ligado: dados de liquidações "só ao vivo" (mesmo formato de
 * /liquidations), montados com as liquidações da Binance já recebidas para a moeda (`events`, desde `since`)
 * no período da vela (`periodMs`); as que chegarem depois são somadas por addLiveLiquidations.
 * Mantém reason "no-key" (ligar o painel continua oferecendo as Configurações).
 */
export function liveOnlyLiquidations(asset, { since, events = [], periodMs }) {
  const rows = addLiveLiquidations([], events, periodMs, since - 1);
  return { asset, available: true, liveOnly: true, reason: "no-key", exchanges: ["Binance"], rows, generatedAt: since };
}

/**
 * Guarda as liquidações ao vivo de uma moeda (para remontar o painel "só ao vivo" ao trocar de vela ou voltar à
 * moeda). store = { since, events } ou undefined (cria, começando em `now`); guarda no máximo `max` eventos (os
 * mais antigos saem e `since` avança para o primeiro que ficou). Devolve o store.
 */
export function rememberLiquidations(store, events, now = Date.now(), max = 20000) {
  const s = store || { since: now, events: [] };
  s.events.push(...(events || []));
  if (s.events.length > max) {
    s.events.splice(0, s.events.length - max);
    s.since = s.events[0].t;
  }
  return s;
}

/** Tempo até a próxima cobrança de funding: "em 2h13", "em 7 min" ou "" (já passou / sem hora) */
export function fundingCountdownText(t, now = Date.now()) {
  const min = Math.ceil((t - now) / 60000);
  if (!Number.isFinite(min) || min <= 0) return "";
  if (min < 60) return `em ${min} min`;
  return `em ${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;
}

/**
 * Série de open interest ([{ t, v }], mais antigo primeiro) com o valor atual no fim, marcado `live`.
 * O ponto ao vivo anterior sai (só o último vale); point = { t, v } ou null (devolve a série sem ponto ao vivo).
 */
export function withLiveOi(oi, point) {
  const base = (oi || []).filter((p) => !p.live);
  if (!point || !(point.v > 0)) return base;
  if (base.length && point.t <= base.at(-1).t) return base;
  return [...base, { t: point.t, v: point.v, live: true }];
}

/**
 * Linhas de /liquidations ([{ t, long, short, by: { Binance: { long, short }, ... } }], por período) com as
 * liquidações da Binance ao vivo somadas no período de cada uma (periodMs: 1h, 4h ou 1 dia, alinhado em UTC).
 * Só entram as que aconteceram depois de `since` (generatedAt do REST): as anteriores já estão nas linhas.
 * events = [{ t, side: "long" | "short", usd }].
 */
export function addLiveLiquidations(rows, events, periodMs, since = 0) {
  const fresh = (events || []).filter((e) => e.t > since && e.usd > 0);
  if (!fresh.length) return rows;
  const byT = new Map((rows || []).map((r) => [r.t, r]));
  for (const e of fresh) {
    const t = Math.floor(e.t / periodMs) * periodMs;
    const old = byT.get(t) || { t, long: 0, short: 0, by: {} };
    const binance = old.by?.Binance || { long: 0, short: 0 };
    byT.set(t, {
      ...old,
      [e.side]: (old[e.side] || 0) + e.usd,
      by: { ...old.by, Binance: { ...binance, [e.side]: (binance[e.side] || 0) + e.usd } },
    });
  }
  return [...byT.values()].sort((a, b) => a.t - b.t);
}
