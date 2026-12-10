// Fear & Greed Index (/fear-greed, Alternative.me): um só cache para o painel do gráfico e para os sinais.
// É do mercado, não da moeda: uma carga serve a todas as moedas e velas (10 min, como o server).
import { fetchFearGreed } from "../../api/binance.js";
import { createClientCache } from "../../core/clientCache.js";

export const FNG_CACHE_MS = 10 * 60 * 1000;
const cache = createClientCache(FNG_CACHE_MS);
const KEY = "fng";

/**
 * Resposta de /fear-greed ({ available, rows, ... }). fresh: busca de novo mesmo com o cache válido (Atualizar).
 * Se a busca falhar (ou vier available: false), devolve a última resposta boa, se houver; senão, a falha.
 */
export async function loadFearGreed({ fresh = false } = {}) {
  let data;
  try {
    data = await cache.load(KEY, fetchFearGreed, { fresh, keep: (d) => !!d?.available });
  } catch (err) {
    data = { available: false, reason: "error", message: err?.message };
  }
  return data?.available ? data : cache.peek(KEY)?.value || data;
}
