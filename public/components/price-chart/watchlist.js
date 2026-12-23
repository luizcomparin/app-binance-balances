// Lista de moedas ao lado do gráfico (igual à watchlist do TradingView): moedas da carteira e as adicionadas
// pela pessoa, com preço e variação 24h. O "+" abre a busca (watchlistSearch.js) e o "×" da linha exclui. Clicar abre a moeda no gráfico; arrastar reorganiza (ordem salva no navegador).
// O botão ao lado de "Ajustar zoom" mostra/esconde a lista (também lembrado).
// A bolinha de cada moeda marca uma cor de indicação (seletor de cor do navegador); botão direito
// na bolinha tira a cor.
import { state } from "../../core/state.js";
import { formatPrice, formatSigned, signClass } from "../../core/format.js";
import { pairLabel, quoteOf } from "./chartQuote.js";
import { escapeHtml, patchKeyedList } from "../../core/dom.js";
import { on, WATCH_QUOTES_UPDATED } from "../../core/events.js";
import { setLiveWatch } from "../../core/live.js";
import { applyWatchQuotes, buildWatchlist, filterWatchlist, loadCatalog, mergeOrder, removeFromWatchlist, watchlistChoices, watchlistQuotes } from "./watchlistStore.js";
import { initWatchlistSearch } from "./watchlistSearch.js";

const ORDER_KEY = "priceChartWatchlistOrder";
const OPEN_KEY = "priceChartWatchlistOpen";
const COLORS_KEY = "priceChartWatchlistColors"; // { moeda: "#rrggbb" }
const DEFAULT_PICK = "#f23645"; // cor inicial do seletor quando a moeda ainda não tem cor

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // sem armazenamento: vale só até recarregar
  }
}

function readOrder() {
  try {
    const order = JSON.parse(read(ORDER_KEY) || "[]");
    return Array.isArray(order) ? order.filter((a) => typeof a === "string") : [];
  } catch {
    return [];
  }
}

function readColors() {
  try {
    const colors = JSON.parse(read(COLORS_KEY) || "{}");
    return colors && typeof colors === "object" ? colors : {};
  } catch {
    return {};
  }
}

// ordem e cores ficam em memória (compartilhadas com o seletor do título) e são salvas a cada mudança
let order = readOrder();
let colors = readColors();

// Entrada do USDT/BRL: preço do USDT em reais e variação de 24h do par; participação e valor em carteira
// vêm do saldo de USDT (ou do de BRL, se não houver USDT). Sem cotação USDT/BRL ou sem saldo, null (só entra se for adicionada).
function usdtBrlEntry() {
  if (!state.usdtBrlPrice) return null;
  const holding = state.currentAssets.find((a) => a.asset === "USDT") || state.currentAssets.find((a) => a.asset === "BRL");
  if (!holding) return null;
  return { ...holding, asset: "USDT", priceUSDT: state.usdtBrlPrice, change24hPct: state.usdtBrlChange24hPct };
}

/**
 * Moedas da lista na ordem definida (salva; as novas no fim: carteira por valor, depois as adicionadas), sem as
 * excluídas. As fora da carteira vêm com inWallet: false e sem valores de saldo. O USDT entra como USDT/BRL (no lugar do BRL/USDT); priceUSDT de cada item = preço na cotação do gráfico dele.
 */
export function watchlistAssets() {
  const usdt = usdtBrlEntry();
  const wallet = [...state.currentAssets.filter((a) => a.asset !== "USDT" && a.asset !== "BRL"), ...(usdt ? [usdt] : [])];
  return buildWatchlist({ wallet, ...watchlistChoices(), order, quotes: watchlistQuotes() });
}

/** Cor de indicação de cada moeda ({ moeda: "#rrggbb" }) */
export const watchlistColors = () => colors;

/**
 * Preço e variação 24h de um item, trocando o preço da carga de saldos por `live` (último preço do
 * gráfico, quando há): a variação é recalculada sobre a mesma abertura de 24h, para lista e gráfico
 * não mostrarem valores de momentos diferentes.
 */
export function withLivePrice(item, live) {
  if (!Number.isFinite(live) || live <= 0) return item;
  const { priceUSDT: price, change24hPct: pct } = item;
  const open = Number.isFinite(price) && Number.isFinite(pct) && pct > -100 ? price / (1 + pct / 100) : null;
  return { ...item, priceUSDT: live, change24hPct: open ? (live / open - 1) * 100 : pct };
}

/**
 * getCurrent(): moeda aberta agora; onSelect(asset): abrir `asset` no gráfico; getLivePrice(asset):
 * último preço que o gráfico mostra da moeda (ou null). Devolve { refresh(), reloadQuotes() }
 */
export function initWatchlist({ getCurrent, onSelect, getLivePrice = () => null }) {
  const toggle = document.getElementById("price-chart-watchlist-btn");
  const panel = document.getElementById("price-chart-watchlist");
  const list = document.getElementById("price-chart-watchlist-list");
  const filter = document.getElementById("price-chart-watchlist-filter"); // barra de pesquisa (filtra a lista)
  if (!toggle || !panel || !list) return { refresh() {}, reloadQuotes() {} };

  const saveColors = () => write(COLORS_KEY, JSON.stringify(colors));
  let dragged = null; // moeda sendo arrastada

  // moedas na ordem salva (a mesma do seletor do título)
  const items = watchlistAssets;

  // Tempo real redesenha a cada segundo: com as mesmas moedas, na mesma ordem e com a mesma moeda aberta, troca só
  // preço e 24h (arraste, foco e seletor de cor aberto não são interrompidos). Refazer a lista inteira espera o fim
  // de um arraste e o seletor de cor fechar.
  function render() {
    if (panel.hidden) return;
    const all = items();
    if (!all.length) {
      list.innerHTML = `<li class="wl-empty">${state.currentAssets.length ? "Lista vazia: use o + para adicionar moedas" : "Saldos ainda carregando..."}</li>`;
      return;
    }
    const term = filter?.value.trim() ?? "";
    const list_ = filterWatchlist(all, term);
    if (!list_.length) {
      list.innerHTML = `<li class="wl-empty">Nenhuma moeda da lista com "${escapeHtml(term)}". Para adicionar, use o +</li>`;
      return;
    }
    const current = getCurrent();
    const shown = list_.map((item) => withLivePrice(item, getLivePrice(item.asset)));
    patchKeyedList(list, shown, {
      // a moeda aberta entra na chave: trocar de moeda refaz a lista (muda o destaque)
      key: (a) => (a.asset === current ? `${a.asset}*` : a.asset),
      cells: itemCells,
      canRebuild: () => !dragged && !list.contains(document.activeElement),
      html: (a) => {
        const color = colors[a.asset];
        const c = itemCells(a);
        return `
          <li class="wl-item${a.asset === current ? " current" : ""}" draggable="true" data-asset="${a.asset}"
              data-key="${a.asset === current ? `${a.asset}*` : a.asset}" title="Abrir ${pairLabel(a.asset)} · arraste para reorganizar">
            <label class="wl-flag${color ? " has-color" : ""}"${color ? ` style="--flag: ${color}"` : ""}
                   title="Cor de indicação (botão direito tira a cor)">
              <input type="color" class="wl-color" value="${color || DEFAULT_PICK}" aria-label="Cor de indicação de ${a.asset}" />
            </label>
            <span class="wl-symbol">${a.asset}<span class="wl-quote">${quoteOf(a.asset)}</span></span>
            <span class="wl-price" data-cell="price">${c.price.html}</span>
            <span class="${c.change.cls}" data-cell="change">${c.change.html}</span>
            <button type="button" class="wl-remove" title="Excluir ${pairLabel(a.asset)} da lista" aria-label="Excluir ${pairLabel(a.asset)} da lista">×</button>
          </li>`;
      },
    });
  }

  function itemCells(a) {
    const change = a.change24hPct === null || a.change24hPct === undefined ? "--" : `${formatSigned(a.change24hPct)}%`;
    return {
      price: { html: formatPrice(a.priceUSDT) },
      change: { html: change, cls: `wl-change ${signClass(a.change24hPct)}`.trim() },
    };
  }

  function setOpen(open) {
    panel.hidden = !open;
    toggle.classList.toggle("is-active", open);
    toggle.setAttribute("aria-expanded", String(open));
    if (!open) adder.close();
    write(OPEN_KEY, open ? "1" : "0");
    render();
  }

  toggle.addEventListener("click", () => setOpen(panel.hidden));

  list.addEventListener("click", (e) => {
    if (e.target.closest(".wl-flag")) return; // a bolinha só abre o seletor de cor
    const asset = e.target.closest(".wl-item")?.dataset.asset;
    if (e.target.closest(".wl-remove")) {
      askRemove(asset);
      return;
    }
    if (asset && asset !== getCurrent()) onSelect(asset);
  });

  function askRemove(asset) {
    document.activeElement?.blur(); // com o foco no "×", a lista não seria refeita
    if (!confirm(`Excluir ${pairLabel(asset)} da lista de moedas? Seu saldo e as outras telas não mudam. Para trazer de volta, use o +.`)) return;
    removeFromWatchlist(asset);
    render();
  }

  // ---- cor de indicação: a bolinha muda enquanto escolhe; salva ao escolher
  list.addEventListener("input", (e) => {
    if (!e.target.matches(".wl-color")) return;
    const flag = e.target.closest(".wl-flag");
    flag.style.setProperty("--flag", e.target.value);
    flag.classList.add("has-color");
  });
  list.addEventListener("change", (e) => {
    if (!e.target.matches(".wl-color")) return;
    colors[e.target.closest(".wl-item").dataset.asset] = e.target.value;
    saveColors();
    e.target.blur(); // cor escolhida: a lista pode voltar a ser refeita (ex.: troca de moeda)
  });
  list.addEventListener("contextmenu", (e) => {
    const flag = e.target.closest(".wl-flag");
    if (!flag) return;
    e.preventDefault();
    delete colors[flag.closest(".wl-item").dataset.asset];
    saveColors();
    flag.classList.remove("has-color");
    flag.style.removeProperty("--flag");
  });

  // ---- arrastar para reorganizar: linha indica onde a moeda vai entrar (acima ou abaixo do item)
  const clearMarks = () => list.querySelectorAll(".drop-before, .drop-after").forEach((li) => li.classList.remove("drop-before", "drop-after"));

  list.addEventListener("dragstart", (e) => {
    const li = e.target.closest(".wl-item");
    if (!li) return;
    dragged = li.dataset.asset;
    li.classList.add("dragging");
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", dragged);
  });

  list.addEventListener("dragover", (e) => {
    const li = e.target.closest(".wl-item");
    if (!dragged || !li) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const after = e.clientY > li.getBoundingClientRect().top + li.offsetHeight / 2;
    clearMarks();
    if (li.dataset.asset !== dragged) li.classList.add(after ? "drop-after" : "drop-before");
  });

  list.addEventListener("drop", (e) => {
    const li = e.target.closest(".wl-item");
    if (!dragged || !li) return;
    e.preventDefault();
    const target = li.dataset.asset;
    const after = li.classList.contains("drop-after");
    clearMarks();
    if (target === dragged) return;
    const assets = items().map((a) => a.asset).filter((a) => a !== dragged);
    assets.splice(assets.indexOf(target) + (after ? 1 : 0), 0, dragged);
    order = mergeOrder(order, assets);
    write(ORDER_KEY, JSON.stringify(order));
    dragged = null; // antes do render, que não refaz a lista no meio de um arraste
    render();
  });

  list.addEventListener("dragend", () => {
    dragged = null;
    clearMarks();
    list.querySelector(".dragging")?.classList.remove("dragging");
  });

  // busca do "+": ocupa o lugar da lista enquanto aberta
  const adder = initWatchlistSearch({
    isListed: (asset) => items().some((a) => a.asset === asset),
    onAdd: render,
    onToggle: (open) => {
      list.hidden = open;
      if (filter) filter.parentElement.hidden = open;
    },
  });

  // barra de pesquisa: filtra a cada tecla; Esc limpa (com o campo vazio, sai dele)
  filter?.addEventListener("input", () => {
    render();
    list.scrollTop = 0;
  });
  filter?.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    if (!filter.value) return filter.blur();
    filter.value = "";
    render();
  });

  // cotações das moedas fora da carteira: uma foto agora e a cada carga dos saldos; ao vivo pelo /live
  const reloadQuotes = () =>
    loadCatalog()
      .then(render)
      .catch((err) => console.warn(`[lista de moedas] cotações não carregaram: ${err.message}`));
  on(WATCH_QUOTES_UPDATED, (quotes) => {
    applyWatchQuotes(quotes);
    render();
  });
  setLiveWatch(watchlistChoices().added);
  reloadQuotes();

  setOpen(read(OPEN_KEY) === "1");

  return { refresh: render, reloadQuotes };
}
