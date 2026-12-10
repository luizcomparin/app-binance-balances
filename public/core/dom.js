export function showLoading() {
  const overlay = document.getElementById("loading-overlay");
  if (overlay) {
    overlay.classList.remove("hidden");
  }
}

export function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.innerText = text;
}

export function setHtml(id, html) {
  const el = document.getElementById(id);
  if (el) el.innerHTML = html;
}

// Escapa texto vindo de fora (mensagens do servidor, nomes da API) antes de colocar em innerHTML
export const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/**
 * Lista com uma linha por item (tabela, pílulas, watchlist) que o tempo real redesenha a cada segundo.
 * Se as chaves dos itens (na ordem) são as mesmas das linhas na tela, troca só o conteúdo e a classe das partes
 * marcadas com data-cell que mudaram; senão, refaz o HTML todo. Assim, seleção de texto, hover, foco e campos
 * abertos sobrevivem às atualizações de preço.
 *   key(item): chave da linha (vai em data-key);  html(item): HTML da linha inteira (com data-key e data-cell);
 *   cells(item): { nomeDoDataCell: { html, cls? } } (cls = className completo do elemento, se ele muda);
 *   canRebuild(): se dá para refazer agora (ex.: não no meio de um arraste); se não, deixa para a próxima vez.
 * Devolve "patched" (só atualizou), "rebuilt" (refez) ou "skipped" (precisava refazer e canRebuild disse não).
 */
export function patchKeyedList(container, items, { key, html, cells, canRebuild = () => true }) {
  const keys = items.map(key);
  const rows = [...container.children];
  const same = rows.length === keys.length && rows.every((row, i) => row.dataset.key === String(keys[i]));
  if (!same) {
    if (!canRebuild()) return "skipped";
    container.innerHTML = items.map(html).join("");
    return "rebuilt";
  }
  items.forEach((item, i) => {
    const values = cells(item);
    for (const el of rows[i].querySelectorAll("[data-cell]")) {
      const v = values[el.dataset.cell];
      if (!v) continue;
      if (el.innerHTML !== v.html && el.dataset.html !== v.html) {
        el.innerHTML = v.html;
        el.dataset.html = v.html; // o navegador pode normalizar o HTML: compara também com o último escrito
      }
      if (v.cls !== undefined && el.className !== v.cls) el.className = v.cls;
    }
  });
  return "patched";
}

export function hideLoading() {
  const overlay = document.getElementById("loading-overlay");
  if (overlay) {
    overlay.classList.add("hidden");
  }
}
