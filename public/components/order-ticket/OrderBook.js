// Livro de ordens da boleta: botão que abre a coluna entre o formulário e as ordens abertas. Uma conexão SSE própria
// (GET /order-book/:asset) só enquanto a coluna está aberta e visível. Clicar num preço o entrega à boleta (pick),
// que só preenche o campo: nada é enviado. Ver docs/funcionalidades/livro-de-ordens.md.
import { bookSteps, depthWidths, formatBookPrice, formatBookQty, formatBookTotal, parseBookPrefs } from "./orderBookView.js";

const ROWS = 40; // o mesmo máximo por lado do server (services/orderBook.js)
const STORAGE_KEY = "orderBook"; // { open, mode, steps: { PAR: passo } }
const $ = (id) => document.getElementById(id);

const prefs = readPrefs(); // aberto/fechado, visão e agrupamento de cada par, lembrados no navegador
const book = {
  collapsed: false, // boleta recolhida
  pair: null, // { asset, symbol, tickSize, stepSize, price }
  step: null,
  source: null,
  sourceKey: null, // "asset|step" da conexão aberta
  last: null,
};
const rows = { bids: [], asks: [] }; // linhas fixas no DOM, só o conteúdo muda
let onPick = () => {};
let pressed = null; // preço da linha no instante em que o botão do mouse desceu

export function initOrderBook({ pick }) {
  onPick = pick;
  for (const side of ["bids", "asks"]) {
    rows[side] = Array.from({ length: ROWS }, createRow);
    $(`ob-${side}`).replaceChildren(...rows[side].map((r) => r.el));
  }
  $("ot-book-toggle").addEventListener("click", () => {
    prefs.open = !prefs.open;
    savePrefs();
    renderToggle();
    reconcile();
  });
  document.querySelectorAll("#ot-book [data-book-mode]").forEach((btn) => btn.addEventListener("click", () => {
    prefs.mode = btn.dataset.bookMode;
    savePrefs();
    renderMode();
  }));
  $("ob-step").addEventListener("change", (e) => {
    book.step = e.target.value;
    if (book.pair) prefs.steps[book.pair.symbol] = book.step;
    savePrefs();
    reconcile();
  });
  // o livro se mexe entre apertar e soltar o botão: vale o preço que estava na linha ao apertar
  const panel = $("ot-book-panel");
  panel.addEventListener("pointerdown", (e) => {
    pressed = priceAt(e.target);
  });
  panel.addEventListener("click", (e) => {
    if (pressed !== null && priceAt(e.target) !== null && book.pair) onPick(book.pair.symbol, pressed);
    pressed = null;
  });
  document.addEventListener("visibilitychange", reconcile);
  renderMode();
  renderToggle();
}

function readPrefs() {
  try {
    return parseBookPrefs(localStorage.getItem(STORAGE_KEY));
  } catch {
    return parseBookPrefs(null);
  }
}

function savePrefs() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // sem armazenamento: vale só até recarregar
  }
}

/** Par da boleta (null = sem par carregado). Chamado a cada recarga da boleta: só reabre se o par mudou. */
export function setOrderBookPair(pair) {
  if (pair?.symbol !== book.pair?.symbol || pair?.tickSize !== book.pair?.tickSize) {
    const steps = pair ? bookSteps(pair.tickSize, pair.price) : [];
    const saved = prefs.steps[pair?.symbol];
    book.step = steps.includes(saved) ? saved : steps[0] ?? null; // o passo guardado pode não valer mais para o par
    $("ob-step").replaceChildren(...steps.map((s) => new Option(s.replace(".", ","), s)));
    if (book.step) $("ob-step").value = book.step;
    $("ob-qty-head").textContent = pair ? `Qtd. (${pair.asset})` : "Qtd.";
  }
  book.pair = pair;
  reconcile();
}

/** Boleta recolhida: o livro some e a conexão fecha. */
export function setOrderBookCollapsed(collapsed) {
  book.collapsed = collapsed;
  reconcile();
}

function priceAt(target) {
  const value = target.closest?.("[data-price]")?.dataset.price;
  return value ? Number(value) : null;
}

function renderToggle() {
  const btn = $("ot-book-toggle");
  const label = prefs.open ? "Fechar Livro de Ordens" : "Abrir Livro de Ordens";
  btn.title = label;
  btn.setAttribute("aria-label", label);
  btn.setAttribute("aria-expanded", String(prefs.open));
  $("ot-book").classList.toggle("is-open", prefs.open);
  $("ot-book-panel").hidden = !prefs.open;
}

function renderMode() {
  $("ot-book-panel").dataset.mode = prefs.mode;
  document.querySelectorAll("#ot-book [data-book-mode]").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.bookMode === prefs.mode));
  });
}

function reconcile() {
  const want = prefs.open && !book.collapsed && book.pair && book.step && document.visibilityState === "visible";
  const key = want ? `${book.pair.asset}|${book.step}` : null;
  if (key !== null && key === book.sourceKey) return;
  book.source?.close();
  book.source = null;
  book.sourceKey = key;
  clearRows(); // nunca mostrar ofertas de outro par ou de outro agrupamento
  if (key) connect();
  else setStatus(book.pair ? "" : "Aguardando os dados do par…");
}

function connect() {
  const { asset, symbol } = book.pair;
  const es = new EventSource(`/order-book/${encodeURIComponent(asset)}?step=${encodeURIComponent(book.step)}`);
  book.source = es;
  setStatus("Carregando o livro…");
  const listen = (name, fn) =>
    es.addEventListener(name, (e) => {
      if (book.source !== es) return;
      let data;
      try {
        data = JSON.parse(e.data);
      } catch {
        setStatus("Resposta ilegível do server.", true);
        return;
      }
      fn(data);
    });
  listen("book", (data) => data.symbol === symbol && render(data));
  listen("status", ({ status, message }) => {
    if (status === "live") setStatus("");
    else if (status === "error") setStatus(message || "Livro de ordens indisponível.", true);
    else setStatus(status === "reconnecting" ? "Reconectando: ofertas paradas…" : "Carregando o livro…");
  });
  es.onerror = () => {
    if (book.source !== es) return;
    // CLOSED = o server recusou (ex.: versão antiga, sem esta rota): o navegador não tenta de novo
    if (es.readyState === EventSource.CLOSED) setStatus("Livro de ordens indisponível: reinicie o server e recarregue a página.", true);
    else setStatus("Reconectando: ofertas paradas…");
  };
}

function setStatus(text, error = false) {
  const el = $("ob-status");
  el.textContent = text;
  el.hidden = !text;
  el.classList.toggle("is-error", error);
  $("ot-book-panel").classList.toggle("is-stale", Boolean(text));
}

function createRow() {
  const el = document.createElement("div");
  el.className = "ob-row";
  el.hidden = true;
  const cells = [0, 1, 2].map(() => document.createElement("span"));
  el.append(...cells);
  return { el, cells };
}

function clearRows() {
  for (const { el } of [...rows.bids, ...rows.asks]) {
    el.hidden = true;
    delete el.dataset.price;
  }
  book.last = null;
  renderLast(null);
}

function render({ bids, asks, last }) {
  renderSide(rows.bids, bids);
  renderSide(rows.asks, asks);
  renderLast(last);
}

function renderSide(els, data) {
  const widths = depthWidths(data);
  els.forEach(({ el, cells }, i) => {
    const row = data[i];
    el.hidden = !row;
    if (!row) {
      delete el.dataset.price;
      return;
    }
    el.dataset.price = row[0];
    cells[0].textContent = formatBookPrice(row[0], book.step);
    cells[1].textContent = formatBookQty(row[1], book.pair.stepSize);
    cells[2].textContent = formatBookTotal(row[2]);
    el.style.setProperty("--depth", `${widths[i].toFixed(1)}%`);
  });
}

// último preço negociado, com a seta do movimento (a última direção fica enquanto o preço não muda)
function renderLast(price) {
  const el = $("ob-last");
  if (!(price > 0)) {
    el.textContent = "--";
    el.className = "ob-last";
    delete el.dataset.price;
    return;
  }
  if (book.last !== null && price !== book.last) {
    el.classList.toggle("is-up", price > book.last);
    el.classList.toggle("is-down", price < book.last);
  }
  book.last = price;
  el.dataset.price = price;
  el.textContent = formatBookPrice(price, book.pair.tickSize);
}
