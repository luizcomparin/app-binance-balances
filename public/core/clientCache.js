// Cache da página (memória; some ao recarregar), espelhando o cached() do server (server/lib/cache.js):
//   - cada valor vale `ttl` ms (número, ou função da chave para TTLs diferentes por chave);
//   - load() reaproveita o valor válido e faz chamadas simultâneas com a mesma chave compartilharem a mesma
//     promise; erros não ficam em cache, e `keep(valor)` decide o que fica (ex.: só respostas com dados);
//   - o último valor continua disponível depois de vencer (peek), para quem prefere mostrar o antigo a nada.
// Um cache por tipo de dado; as durações estão em docs/referencia/cache.md.

export function createClientCache(ttl) {
  const entries = new Map(); // key -> { at, value }
  const running = new Map(); // key -> promise em andamento
  const ttlOf = (key) => (typeof ttl === "function" ? ttl(key) : ttl);

  const cache = {
    /** valor ainda válido, ou undefined */
    get(key, now = Date.now()) {
      const e = entries.get(key);
      return e && now - e.at < ttlOf(key) ? e.value : undefined;
    },
    /** último valor guardado, válido ou vencido: { at, value } ou undefined */
    peek(key) {
      return entries.get(key);
    },
    set(key, value, now = Date.now()) {
      entries.set(key, { at: now, value });
    },
    /** troca o valor sem renovar a validade (dado ao vivo encaixado num dado do REST) */
    update(key, value) {
      const e = entries.get(key);
      if (e) e.value = value;
    },
    /** vence o valor mas o mantém para peek() (a próxima load() busca de novo) */
    expire(key) {
      const e = entries.get(key);
      if (e) e.at = -Infinity;
    },
    delete(key) {
      entries.delete(key);
    },
    /** apaga as chaves para as quais pred(chave) é verdadeiro */
    deleteWhere(pred) {
      for (const key of [...entries.keys()]) if (pred(key)) entries.delete(key);
    },
    clear() {
      entries.clear();
    },
    /** valor válido, ou fn() (uma chamada por vez por chave). fresh: ignora o valor válido */
    load(key, fn, { fresh = false, keep = () => true } = {}) {
      if (!fresh) {
        const hit = cache.get(key);
        if (hit !== undefined) return Promise.resolve(hit);
      }
      if (running.has(key)) return running.get(key);
      const promise = Promise.resolve()
        .then(fn)
        .then((value) => {
          if (keep(value)) cache.set(key, value);
          return value;
        })
        .finally(() => running.delete(key));
      running.set(key, promise);
      return promise;
    },
  };
  return cache;
}
