// Busca do "+" da lista de moedas: todas as moedas que o gráfico abre (pares em USDT da Binance e USDT/BRL), por
// volume. Ocupa o lugar da lista enquanto aberta, para adicionar várias em seguida.
// Teclado: ↑ ↓ navegam, Enter adiciona, Esc fecha.
import { escapeHtml } from "../../core/dom.js";
import { formatPrice, formatSigned, signClass } from "../../core/format.js";
import { pairLabel, quoteOf } from "./chartQuote.js";
import { addToWatchlist, loadCatalog, MAX_ADDED, searchCatalog, watchlistCatalog } from "./watchlistStore.js";

/**
 * isListed(asset): a moeda já está na lista; onAdd(): uma moeda entrou; onToggle(open): a busca abriu ou fechou.
 * Devolve { close() }
 */
export function initWatchlistSearch({ isListed, onAdd, onToggle }) {
  const button = document.getElementById("price-chart-watchlist-add-btn");
  const panel = document.getElementById("price-chart-watchlist-add");
  const search = document.getElementById("price-chart-watchlist-search");
  const results = document.getElementById("price-chart-watchlist-results");
  if (!button || !panel || !search || !results) return { close() {} };

  let items = [];
  let active = 0;
  let status = "loading"; // "loading" | "ready" | mensagem de erro

  function render() {
    items = searchCatalog(watchlistCatalog(), search.value);
    active = Math.min(active, Math.max(0, items.length - 1));
    if (!items.length) {
      const text = status === "loading" ? "Carregando moedas da Binance..." : status === "ready" ? "Nenhuma moeda encontrada com par em USDT" : status;
      results.innerHTML = `<li class="wl-empty">${escapeHtml(text)}</li>`;
      return;
    }
    results.innerHTML = items
      .map((item, i) => {
        const listed = isListed(item.asset);
        const change = item.change24hPct === null ? "--" : `${formatSigned(item.change24hPct)}%`;
        return `
          <li role="option" data-idx="${i}" class="wl-result${i === active ? " active" : ""}${listed ? " listed" : ""}"
              aria-selected="${i === active}" title="${listed ? "Já está na lista" : `Adicionar ${pairLabel(item.asset)} à lista`}">
            <span class="wl-mark" aria-hidden="true">${listed ? "✓" : "+"}</span>
            <span class="wl-symbol">${item.asset}<span class="wl-quote">${quoteOf(item.asset)}</span></span>
            <span class="wl-price">${formatPrice(item.price)}</span>
            <span class="wl-change ${signClass(item.change24hPct)}">${change}</span>
          </li>`;
      })
      .join("");
  }

  function highlight(idx) {
    active = Math.max(0, Math.min(items.length - 1, idx));
    results.querySelectorAll(".wl-result").forEach((li, i) => {
      li.classList.toggle("active", i === active);
      li.setAttribute("aria-selected", String(i === active));
    });
  }

  function choose(idx) {
    const item = items[idx];
    if (!item || isListed(item.asset)) return;
    if (!addToWatchlist(item.asset)) {
      alert(`A lista aceita até ${MAX_ADDED} moedas adicionadas. Exclua alguma para adicionar ${item.asset}.`);
      return;
    }
    active = idx;
    render();
    search.focus();
    onAdd();
  }

  function setOpen(open) {
    panel.hidden = !open;
    button.classList.toggle("is-open", open);
    button.setAttribute("aria-expanded", String(open));
    button.title = open ? "Fechar a busca e voltar à lista" : "Adicionar moeda à lista";
    button.setAttribute("aria-label", button.title);
    onToggle(open);
    if (!open) return;
    search.value = "";
    active = 0;
    status = "loading";
    render();
    search.focus();
    loadCatalog()
      .then(() => (status = "ready"))
      .catch((err) => (status = `Não foi possível buscar as moedas da Binance: ${err.message}`))
      .finally(() => !panel.hidden && render());
  }

  button.addEventListener("click", () => setOpen(panel.hidden));
  search.addEventListener("input", () => {
    active = 0;
    render();
    results.scrollTop = 0;
  });
  search.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      highlight(active + (e.key === "ArrowDown" ? 1 : -1));
      results.querySelector(".active")?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") choose(active);
    else if (e.key === "Escape") {
      setOpen(false);
      button.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  });
  const indexOf = (e) => Number(e.target.closest(".wl-result")?.dataset.idx ?? NaN);
  results.addEventListener("mousemove", (e) => {
    const idx = indexOf(e);
    if (Number.isInteger(idx) && idx !== active) highlight(idx);
  });
  results.addEventListener("click", (e) => choose(indexOf(e)));

  return { close: () => !panel.hidden && setOpen(false) };
}
