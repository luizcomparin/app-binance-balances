// Atualização periódica da última vela de um ativo do Yahoo Finance (o Yahoo não tem stream; ver
// docs/funcionalidades/tempo-real.md, seção "Ativo do Yahoo Finance"). Funções puras: quando recarregar a página mais
// recente e como encaixá-la nas velas carregadas. O timer fica no PriceChartPanel.js.

export const YAHOO_REFRESH_MS = 60 * 1000;
// pregão conhecido já encerrado: no mesmo horário dos dias seguintes, confere de vez em quando se começou outro
export const YAHOO_PROBE_MS = 15 * 60 * 1000;
const SLACK_MS = 5000; // o timer de 60 s pode disparar um pouco antes do minuto cheio
const DAY = 24 * 60 * 60 * 1000;

/**
 * Situação do pregão regular `session` ({ startMs, endMs }, da resposta das velas) em `nowMs`:
 * "before" (ainda não abriu), "open", "after" (encerrado) ou null (sem informação).
 */
export function sessionState(session, nowMs) {
  if (!session || !Number.isFinite(session.startMs) || !Number.isFinite(session.endMs) || session.endMs <= session.startMs) return null;
  if (nowMs < session.startMs) return "before";
  return nowMs < session.endMs ? "open" : "after";
}

/**
 * Hora de recarregar a página mais recente? `lastMs` = quando ela foi buscada pela última vez.
 *   - pregão aberto: a cada YAHOO_REFRESH_MS;
 *   - encerrado: uma última vez um minuto depois do fim (a vela final), e depois só no horário do pregão dos dias seguintes,
 *     a cada YAHOO_PROBE_MS, para descobrir o pregão novo (o Yahoo mantém o do último dia até o próximo começar;
 *     fim de semana e feriado dão algumas conferências sem velas novas);
 *   - ainda não abriu ou sem informação: não.
 */
export function yahooRefreshDue(session, nowMs, lastMs) {
  const state = sessionState(session, nowMs);
  const last = Number.isFinite(lastMs) ? lastMs : -Infinity;
  const since = nowMs - last;
  if (state === "open") return since >= YAHOO_REFRESH_MS - SLACK_MS;
  if (state !== "after") return false;
  // a vela final do pregão, um minuto depois do fim (o server guarda a cauda por 60 s: antes disso viria a mesma)
  if (last < session.endMs) return nowMs >= session.endMs + YAHOO_REFRESH_MS;
  const days = Math.floor((nowMs - session.startMs) / DAY);
  const inWindow = days >= 1 && nowMs - days * DAY < session.endMs;
  return inWindow && since >= YAHOO_PROBE_MS;
}

/**
 * Página mais recente recarregada (`page`, mais antiga primeiro) encaixada nas velas carregadas (`points`): as
 * anteriores a ela ficam, o resto vem dela (o Yahoo consolida as velas recentes). Devolve o novo array, o mesmo
 * `points` se nada mudou, ou null se a página não emenda nas carregadas (faltam velas entre elas: recarregar tudo).
 */
export function mergeLatestPage(points, page) {
  if (!points?.length || !page?.length) return points;
  const first = page[0].time;
  if (first > points.at(-1).time) return null;
  const kept = points.filter((p) => p.time < first);
  const merged = [...kept, ...page];
  const same = merged.length === points.length && merged.every((p, i) => samePoint(p, points[i]));
  return same ? points : merged;
}

const samePoint = (a, b) => a.time === b.time && a.open === b.open && a.high === b.high && a.low === b.low && a.close === b.close && a.volume === b.volume;
