// Velas dos intervalos fixos das médias móveis (ex.: as semanais de uma EMA 50 · S): carrega a página mais recente de
// cada intervalo em uso e, se a média ainda não tiver valor na primeira vela do gráfico, as anteriores, uma página
// por vez. Quando abre uma vela maior nova (a última vela do gráfico passou do fim da última vela maior), recarrega a
// página mais recente, sem cache. Sem DOM: quem usa chama sync() a cada render e redesenha em onLoaded().
// Plano: docs/specs/media-movel-intervalo-fixo.md
import { htfIsStale, htfNeedsOlder } from "./chart/fixedIntervalMa.js";

/**
 * load(asset, interval, before|null, { fresh }) → Promise<velas> (as anteriores a `before`, ou as mais recentes;
 * fresh = sem o cache do cliente, para pegar a vela maior que acabou de abrir).
 * onLoaded(): chamada quando chegam velas novas (ou falha) para o ativo que ainda está aberto.
 * pageSize: velas por página (menos que isso = começo do histórico). maxPages: teto de páginas por intervalo (uma média
 * de 1h fixo num gráfico diário de anos pediria dezenas; passando dele, a média começa mais tarde). retryMs: espera
 * para tentar de novo após erro. freshGapMs: intervalo mínimo entre recargas da vela maior nova (o server pode
 * responder do cache dele por até 60 s; enquanto isso, a vela maior nova é calculada como "virtual", ver
 * alignToHigherTimeframe, então não há buraco na linha).
 */
export function createFixedIntervalLoader({
  load,
  onLoaded = () => {},
  pageSize = 1000,
  maxPages = 10,
  retryMs = 60 * 1000,
  freshGapMs = 30 * 1000,
  now = Date.now,
}) {
  let asset = null;
  let entries = new Map(); // interval → { points, pages, reachedStart, loading, errorAt, freshAt }

  // before: página anterior a esse instante; null: a mais recente (fresh: recarga da vela maior nova, que mantém as
  // páginas anteriores já carregadas)
  async function fetchPage(entry, interval, before, fresh = false) {
    const forAsset = asset;
    entry.loading = true;
    if (fresh) entry.freshAt = now();
    try {
      const page = (await load(forAsset, interval, before, { fresh })) || [];
      if (forAsset !== asset || entries.get(interval) !== entry) return; // trocou de ativo ou recarregou no meio
      if (fresh) {
        if (page.length) entry.points = [...entry.points.filter((p) => p.time < page[0].time), ...page];
      } else {
        const older = before ? page.filter((p) => p.time < before) : page;
        entry.points = before ? [...older, ...entry.points] : older;
        entry.pages++;
        entry.reachedStart = older.length < pageSize;
      }
      entry.errorAt = null;
    } catch {
      if (forAsset !== asset || entries.get(interval) !== entry) return;
      entry.errorAt = now();
    } finally {
      if (forAsset === asset && entries.get(interval) === entry) {
        entry.loading = false;
        onLoaded();
      }
    }
  }

  /**
   * Velas maiores já carregadas para as necessidades (`needs`: [{ interval, period }] de fixedIntervalNeeds), em
   * { [interval]: velas }. Começa a carregar o que falta. `points`: velas do gráfico (para saber até onde voltar).
   */
  function sync({ asset: wanted, points, needs }) {
    if (wanted !== asset) {
      asset = wanted;
      entries = new Map();
    }
    const out = {};
    for (const { interval, period } of needs || []) {
      let entry = entries.get(interval);
      if (!entry) {
        entry = { points: null, pages: 0, reachedStart: false, loading: false, errorAt: null, freshAt: null };
        entries.set(interval, entry);
      }
      if (entry.points) out[interval] = entry.points;
      if (!asset || entry.loading) continue;
      if (entry.errorAt !== null && now() - entry.errorAt < retryMs) continue;
      if (!entry.points) fetchPage(entry, interval, null);
      else if (htfIsStale(points, entry.points, interval) && (entry.freshAt === null || now() - entry.freshAt >= freshGapMs))
        fetchPage(entry, interval, null, true);
      else if (!entry.reachedStart && entry.pages < maxPages && htfNeedsOlder(points, entry.points, period)) fetchPage(entry, interval, entry.points[0].time);
    }
    return out;
  }

  // esquece as velas carregadas (Atualizar): o próximo sync() busca de novo
  function reset() {
    entries = new Map();
  }

  return { sync, reset };
}
