// Busca do "+" da lista de moedas. Na aba Binance Spot: todas as moedas que o gráfico abre (pares em USDT da Binance e
// USDT/BRL), por volume, filtradas a cada tecla. Na aba Yahoo: ações, ETFs, índices, futuros e câmbio do Yahoo
// Finance (/yahoo/search), por ticker ou nome, pedidos depois de uma pausa na digitação. Ocupa o lugar da lista
// enquanto aberta, para adicionar vários em seguida.
// Teclado: ↑ ↓ navegam, Enter adiciona, Esc fecha.
import { fetchYahooSearch } from "../../api/binance.js";
import { escapeHtml } from "../../core/dom.js";
import { formatPrice, formatSigned, signClass } from "../../core/format.js";
import { pairLabel, quoteOf } from "./chartQuote.js";
import { addToWatchlist, loadCatalog, MAX_ADDED, MAX_YAHOO, searchCatalog, watchlistCatalog } from "./watchlistStore.js";
import { rememberYahooMeta, yahooTypeLabel } from "./yahooAsset.js";

const YAHOO_DEBOUNCE_MS = 350;
const YAHOO_MIN_CHARS = 2;
const YAHOO_HINT = "Busque pelo ticker (ex.: MSTR, PETR4.SA, ^GSPC, GC=F, USDBRL=X) ou pelo nome atual da empresa";

/**
 * getTab(): aba da lista aberta ("binance" | "yahoo"); isListed(asset): o ativo já está na lista; onAdd(asset): um
 * ativo entrou; onToggle(open): a busca abriu ou fechou. Devolve { close() }
 */
export function initWatchlistSearch({ getTab = () => "binance", isListed, onAdd, onToggle }) {
  const button = document.getElementById("price-chart-watchlist-add-btn");
  const panel = document.getElementById("price-chart-watchlist-add");
  const search = document.getElementById("price-chart-watchlist-search");
  const results = document.getElementById("price-chart-watchlist-results");
  if (!button || !panel || !search || !results) return { close() {} };

  let items = [];
  let active = 0;
  let status = "loading"; // Binance: "loading" | "ready" | mensagem de erro
  // Yahoo: resultados do último termo pedido; status "idle" | "loading" | "ready" | mensagem de erro
  let yahoo = { term: "", results: [], status: "idle" };
  let yahooTimer = null;
  let yahooSeq = 0; // descarta a resposta de um termo que já não é o digitado

  const onYahoo = () => getTab() === "yahoo";

  function render() {
    if (onYahoo()) return renderYahoo();
    items = searchCatalog(watchlistCatalog(), search.value).map((item) => ({ ...item, id: item.asset }));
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

  function renderYahoo() {
    const term = search.value.trim();
    items = term === yahoo.term && yahoo.status === "ready" ? yahoo.results : [];
    active = Math.min(active, Math.max(0, items.length - 1));
    if (!items.length) {
      const text =
        term.length < YAHOO_MIN_CHARS
          ? YAHOO_HINT
          : yahoo.status === "loading" || term !== yahoo.term
            ? "Buscando no Yahoo Finance..."
            : yahoo.status === "ready"
              ? `Nada encontrado com "${term}". ${YAHOO_HINT}`
              : yahoo.status;
      results.innerHTML = `<li class="wl-empty">${escapeHtml(text)}</li>`;
      return;
    }
    results.innerHTML = items
      .map((item, i) => {
        const listed = isListed(item.id);
        const kind = [yahooTypeLabel(item.type), item.exchange].filter(Boolean).join(" · ");
        return `
          <li role="option" data-idx="${i}" class="wl-result wl-result-yahoo${i === active ? " active" : ""}${listed ? " listed" : ""}"
              aria-selected="${i === active}" title="${escapeHtml(listed ? "Já está na lista" : `Adicionar ${item.symbol}${item.name ? ` (${item.name})` : ""} à lista`)}">
            <span class="wl-mark" aria-hidden="true">${listed ? "✓" : "+"}</span>
            <span class="wl-symbol">${escapeHtml(item.symbol)}</span>
            <span class="wl-result-name">${escapeHtml(item.name || "")}</span>
            <span class="wl-result-kind">${escapeHtml(kind)}</span>
          </li>`;
      })
      .join("");
  }

  // pede ao Yahoo depois de uma pausa na digitação (o server guarda 10 min por termo)
  function scheduleYahoo() {
    clearTimeout(yahooTimer);
    const term = search.value.trim();
    if (term.length < YAHOO_MIN_CHARS || term === yahoo.term) return render();
    render(); // "Buscando..."
    yahooTimer = setTimeout(() => {
      const seq = ++yahooSeq;
      yahoo = { term, results: [], status: "loading" };
      fetchYahooSearch(term)
        .then((data) => (yahoo = { term, results: data.results || [], status: "ready" }))
        .catch((err) => (yahoo = { term, results: [], status: `Não foi possível buscar no Yahoo Finance: ${err.message}` }))
        .finally(() => seq === yahooSeq && !panel.hidden && onYahoo() && render());
    }, YAHOO_DEBOUNCE_MS);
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
    if (!item || isListed(item.id)) return;
    const yahooItem = onYahoo();
    // o que a busca sabe do ativo (nome, tipo) vai para o registro: a lista e o seletor mostram antes de abrir
    if (yahooItem) rememberYahooMeta(item.id, { name: item.name, type: item.type });
    if (!addToWatchlist(item.id)) {
      alert(
        yahooItem
          ? `A lista do Yahoo aceita até ${MAX_YAHOO} ativos. Exclua algum para adicionar ${item.symbol}.`
          : `A lista aceita até ${MAX_ADDED} moedas adicionadas. Exclua alguma para adicionar ${item.asset}.`
      );
      return;
    }
    active = idx;
    render();
    search.focus();
    onAdd(item.id);
  }

  function setOpen(open) {
    const onY = onYahoo();
    panel.hidden = !open;
    button.classList.toggle("is-open", open);
    button.setAttribute("aria-expanded", String(open));
    button.title = open ? "Fechar a busca e voltar à lista" : onY ? "Adicionar ativo do Yahoo Finance à lista" : "Adicionar moeda à lista";
    button.setAttribute("aria-label", button.title);
    onToggle(open);
    clearTimeout(yahooTimer);
    if (!open) return;
    search.value = "";
    search.placeholder = onY ? "Buscar no Yahoo Finance (ticker ou nome)..." : "Buscar moeda na Binance...";
    search.setAttribute("aria-label", onY ? "Buscar ativo no Yahoo Finance" : "Buscar moeda na Binance");
    active = 0;
    if (onY) {
      if (yahoo.status !== "ready") yahoo = { term: "", results: [], status: "idle" }; // erro de antes: tenta de novo
      render();
      search.focus();
      return;
    }
    status = "loading";
    render();
    search.focus();
    loadCatalog()
      .then(() => (status = "ready"))
      .catch((err) => (status = `Não foi possível buscar as moedas da Binance: ${err.message}`))
      .finally(() => !panel.hidden && !onYahoo() && render());
  }

  button.addEventListener("click", () => setOpen(panel.hidden));
  search.addEventListener("input", () => {
    active = 0;
    if (onYahoo()) scheduleYahoo();
    else render();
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
