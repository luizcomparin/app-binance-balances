// Layouts do gráfico de preço (na tela, "Layout"; no código e no localStorage, "template"): perfis com todas as configurações do gráfico (tempo gráfico, camadas,
// indicadores, painéis, engrenagens e desenhos), salvos no localStorage. Aplicar um template grava as
// chaves dele e recarrega a página: cada módulo do gráfico lê as próprias chaves ao carregar.
//
// Captura por prefixo: entra toda chave `priceChart*` / `price-chart-*`, menos as de EXCLUDED_KEYS
// (moeda aberta, aba de ordens, watchlist, posição da barra de desenho, estilos de desenho e os próprios templates).
// Assim, uma camada nova entra nos templates sem precisar ser registrada aqui.

import { cleanPosition, parsePosition, POSITION_STORAGE_KEY } from "./chartPosition.js";
import { countStyles, importLibrary, readLibrary, STYLES_STORAGE_KEY } from "./drawingStyleLibrary.js";
import { keepPopInWindow } from "./popPlacement.js";
import { FACTORY_NAME, uniqueName } from "./uniqueName.js";
import { assetLabel, isYahooAsset, YAHOO_META_STORAGE_KEY } from "./yahooAsset.js";
import { VIEW_ACCOUNT_LABELS, VIEW_ACCOUNTS } from "../../core/viewAccount.js";

export const TEMPLATES_STORAGE_KEY = "priceChartTemplates";
export const ASSET_STORAGE_KEY = "priceChartAsset";
export const DEFAULT_TEMPLATE_ID = "default"; // "Padrão": fixo, com as configurações de DEFAULT_TEMPLATE_PREFS
const DEFAULT_TEMPLATE_NAME = FACTORY_NAME;
const EXPORT_VERSION = 1;

// configurações do template "Padrão"; as chaves que não estão aqui ficam no padrão de cada módulo
// (demais camadas desligadas, sem desenhos)
export const DEFAULT_TEMPLATE_PREFS = {
  priceChartMode: "candle",
  priceChartScale: "linear",
  priceChartInterval: "1d",
  priceChartRange: "1y",
  priceChartDynamicAvg: "1",
  priceChartOpenOrders: "1",
  priceChartMyOrders: "1",
  priceChartVolumePane: "1",
  priceChartRsiPane: "1",
  priceChartRealLiquidations: "1", // painel "Liquidações"
  priceChartFearGreed: "1",
  // lista de moedas ao lado do gráfico: estas entram mesmo sem saldo (watchlistStore.js); USDT = USDT/BRL
  priceChartWatchlistAssets: JSON.stringify({ added: ["BTC", "XRP", "ETH", "SOL", "LTC", "BNB", "USDT"], hidden: [] }),
  priceChartIndicators: JSON.stringify([
    { id: "ma-default-20", kind: "ma", period: 20, type: "EMA", color: "#ff1f1f", opacity: 0.7, visible: true },
    { id: "ma-default-50", kind: "ma", period: 50, type: "EMA", color: "#ff7b00", opacity: 1, visible: true },
    { id: "ma-default-200", kind: "ma", period: 200, type: "EMA", color: "#ffdd00", opacity: 1, visible: true },
  ]),
};

const TEMPLATE_PREFIXES = ["priceChart", "price-chart-"];
const WATCHLIST_TAB_KEY = "priceChartWatchlistTab"; // a mesma de watchlist.js (TAB_KEY)
export const EXCLUDED_KEYS = new Set([
  TEMPLATES_STORAGE_KEY,
  ASSET_STORAGE_KEY,
  POSITION_STORAGE_KEY, // muda a cada arrasto: entra pelo campo `position` do template, sem contar como "modificado"
  "priceChartOrdersTab",
  "priceChartWatchlistOrder",
  "priceChartWatchlistOpen",
  "priceChartWatchlistColors",
  WATCHLIST_TAB_KEY, // aba Binance Spot | Yahoo da lista: segue a moeda aberta, não o layout
  "price-chart-draw-toolbar",
  STYLES_STORAGE_KEY, // estilos de desenho: globais, os mesmos em todos os layouts
  YAHOO_META_STORAGE_KEY, // moeda/nome dos ativos do Yahoo: cache da resposta das velas, não preferência
]);

// ---------------------------------------------------------------------------
// funções puras (recebem um "storage" com length/key/getItem/setItem/removeItem)
// ---------------------------------------------------------------------------

export function isTemplateKey(key) {
  return typeof key === "string" && !EXCLUDED_KEYS.has(key) && TEMPLATE_PREFIXES.some((p) => key.startsWith(p));
}

function templateKeysIn(storage) {
  const keys = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (isTemplateKey(k)) keys.push(k);
  }
  return keys.sort();
}

// { chave: valor } de todas as configurações do gráfico salvas agora
export function snapshotPrefs(storage) {
  const prefs = {};
  for (const k of templateKeysIn(storage)) prefs[k] = storage.getItem(k);
  return prefs;
}

// troca as configurações do gráfico pelas do template: as que o template não tem voltam ao padrão
export function applyPrefs(storage, prefs) {
  for (const k of templateKeysIn(storage)) storage.removeItem(k);
  for (const [k, v] of Object.entries(prefs || {})) {
    if (isTemplateKey(k) && typeof v === "string") storage.setItem(k, v);
  }
}

// navegador sem nenhuma configuração do gráfico nem templates: começa com o "Padrão" ativo
export function seedDefaultTemplate(storage) {
  if (storage.getItem(TEMPLATES_STORAGE_KEY) !== null || templateKeysIn(storage).length) return false;
  applyPrefs(storage, DEFAULT_TEMPLATE_PREFS);
  storage.setItem(
    TEMPLATES_STORAGE_KEY,
    JSON.stringify({ active: DEFAULT_TEMPLATE_ID, baseline: null, baselinePending: true, list: [] })
  );
  return true;
}

// Quem já usava o "Padrão" antes de a lista de moedas entrar nele: grava a lista do Padrão uma única vez, também no
// estado de referência, para não aparecer como "modificado". Os outros layouts não mudam.
export function addDefaultWatchlist(storage) {
  const key = "priceChartWatchlistAssets";
  if (storage.getItem(key) !== null) return false;
  const saved = JSON.parse(storage.getItem(TEMPLATES_STORAGE_KEY) || "null");
  if (saved?.active !== DEFAULT_TEMPLATE_ID || saved.baseline?.[key] !== undefined) return false;
  storage.setItem(key, DEFAULT_TEMPLATE_PREFS[key]);
  if (saved.baseline) {
    saved.baseline[key] = DEFAULT_TEMPLATE_PREFS[key];
    storage.setItem(TEMPLATES_STORAGE_KEY, JSON.stringify(saved));
  }
  return true;
}

export function samePrefs(a, b) {
  const ka = Object.keys(a || {}).sort();
  const kb = Object.keys(b || {}).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k]);
}

// só as chaves válidas com valor texto (template importado ou de versão antiga)
function cleanPrefs(prefs) {
  const out = {};
  if (prefs && typeof prefs === "object") {
    for (const [k, v] of Object.entries(prefs)) if (isTemplateKey(k) && typeof v === "string") out[k] = v;
  }
  return out;
}

function cleanTemplate(t) {
  if (!t || typeof t !== "object" || typeof t.name !== "string" || !t.name.trim()) return null;
  return {
    id: typeof t.id === "string" && t.id && t.id !== DEFAULT_TEMPLATE_ID ? t.id : newId(),
    name: t.name.trim().slice(0, 60),
    asset: typeof t.asset === "string" && t.asset ? t.asset : null,
    accounts: VIEW_ACCOUNTS.filter((a) => Array.isArray(t.accounts) && t.accounts.includes(a)), // contas em que está fixado
    position: cleanPosition(t.position),
    prefs: cleanPrefs(t.prefs),
    savedAt: Number.isFinite(t.savedAt) ? t.savedAt : Date.now(),
  };
}

// layout fixado na conta ("main"/"trade"), ou null
export function templateForAccount(list, account) {
  return list.find((t) => t.accounts.includes(account)) ?? null;
}

// fixa o layout na conta, ou solta se já estava. Cada conta tem no máximo um: fixar aqui solta o anterior
export function toggleAccount(list, id, account) {
  return list.map((t) => {
    const on = t.id === id && !t.accounts.includes(account);
    return { ...t, accounts: VIEW_ACCOUNTS.filter((a) => (a === account ? on : t.accounts.includes(a))) };
  });
}

// conta repetida (arquivo importado ou dado editado à mão): vale o primeiro layout
function dropTakenAccounts(t, list) {
  t.accounts = t.accounts.filter((a) => !templateForAccount(list, a));
}

// estado salvo → { active, baseline, baselinePending, list }, tolerante a JSON quebrado
export function normalizeStore(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const list = (Array.isArray(s.list) ? s.list : []).map(cleanTemplate).filter(Boolean);
  list.forEach((t, i) => dropTakenAccounts(t, list.slice(0, i)));
  const ids = new Set(list.map((t) => t.id));
  const active = s.active === DEFAULT_TEMPLATE_ID || ids.has(s.active) ? s.active : null;
  return {
    active,
    baseline: active && s.baseline && typeof s.baseline === "object" ? cleanPrefs(s.baseline) : null,
    baselinePending: Boolean(active && s.baselinePending),
    list,
  };
}

// templates de um arquivo exportado (ou um template solto) → lista pronta para somar à atual
export function parseImport(json, list) {
  const data = typeof json === "string" ? JSON.parse(json) : json;
  const items = Array.isArray(data?.templates) ? data.templates : Array.isArray(data) ? data : [data];
  const out = [];
  for (const raw of items) {
    const t = cleanTemplate({ ...raw, id: null });
    if (!t) continue;
    t.name = uniqueName(t.name, list.concat(out));
    dropTakenAccounts(t, list.concat(out));
    out.push(t);
  }
  return out;
}

// drawingStyles = biblioteca de estilos de desenho (drawingStyleLibrary.js)
export function exportPayload(list, drawingStyles) {
  return { app: "binance-balances", kind: "price-chart-templates", version: EXPORT_VERSION, templates: list, drawingStyles };
}

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ---------------------------------------------------------------------------
// leitura e gravação no localStorage
// ---------------------------------------------------------------------------

function readStore() {
  try {
    return normalizeStore(JSON.parse(localStorage.getItem(TEMPLATES_STORAGE_KEY) || "null"));
  } catch {
    return normalizeStore(null);
  }
}

function writeStore(store) {
  try {
    localStorage.setItem(TEMPLATES_STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch {
    alert("Não foi possível salvar os layouts (armazenamento do navegador cheio ou bloqueado).");
    return false;
  }
}

function currentPrefs() {
  try {
    return snapshotPrefs(localStorage);
  } catch {
    return {};
  }
}

function currentPosition() {
  try {
    return parsePosition(localStorage.getItem(POSITION_STORAGE_KEY));
  } catch {
    return null;
  }
}

function currentAsset() {
  try {
    return localStorage.getItem(ASSET_STORAGE_KEY);
  } catch {
    return null;
  }
}

// roda ao carregar o módulo: os demais módulos do gráfico leem as próprias chaves ao serem importados,
// por isso este é o primeiro import do PriceChartPanel.js
try {
  seedDefaultTemplate(localStorage);
  addDefaultWatchlist(localStorage);
} catch {} // armazenamento bloqueado (ou testes no Node): segue com o padrão de cada módulo

// ---------------------------------------------------------------------------
// menu "Template" na barra do gráfico
// ---------------------------------------------------------------------------

let store = null;
let els = null;
let placePop = null;
let settingsId = null; // layout com o dropdown da engrenagem aberto
const GEAR =
  '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';

// período mudado pela rolagem do gráfico: não fica no localStorage (nem conta como "modificado"),
// mas entra no layout ao salvar
// beforeSave grava o período e a posição atuais; beforeApply para de gravar a posição (a página vai recarregar)
let chartHooks = { hasUnsavedRange: () => false, beforeSave() {}, beforeApply() {} };

function activeName() {
  if (store.active === DEFAULT_TEMPLATE_ID) return DEFAULT_TEMPLATE_NAME;
  return store.list.find((t) => t.id === store.active)?.name ?? null;
}

// estado atual difere do template ativo? (comparado com o que ficou salvo logo após aplicar/salvar)
function isModified() {
  return Boolean(store.active && !store.baselinePending && store.baseline && !samePrefs(currentPrefs(), store.baseline));
}

// posição ou período na tela diferentes dos do template ativo (dá para salvar, mas não é "modificado")
function hasMoved() {
  const t = store.list.find((x) => x.id === store.active);
  return Boolean(t) && (chartHooks.hasUnsavedRange() || JSON.stringify(currentPosition()) !== JSON.stringify(t.position));
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function renderButton() {
  const name = activeName();
  const modified = isModified();
  els.label.textContent = name ?? "Layouts";
  els.dot.hidden = !modified;
  els.btn.title = name
    ? `Layout ativo: ${name}${modified ? " (modificado, não salvo)" : ""}`
    : "Layouts do gráfico: salvar e trocar conjuntos de configurações";
  // atalho de salvar: só com um template salvo ativo (o Padrão não pode ser sobrescrito)
  els.quickSave.hidden = !store.list.some((t) => t.id === store.active);
  const canSave = modified || hasMoved();
  els.quickSave.disabled = !canSave;
  els.quickSave.title = canSave ? `Salvar mudanças em "${name}"` : "Nenhuma mudança para salvar";
}

function renderMenu() {
  const modified = isModified();
  const asset = currentAsset();
  const item = (t, fixed) => {
    const active = t.id === store.active;
    const pinned = t.asset ? `<span class="pc-tpl-pinned" title="Abre sempre em ${escapeHtml(assetLabel(t.asset))}">📌 ${escapeHtml(assetLabel(t.asset))}</span>` : "";
    const accounts = (t.accounts ?? [])
      .map((a) => `<span class="pc-tpl-account" title="Abre ao trocar para a conta ${VIEW_ACCOUNT_LABELS[a]}">${VIEW_ACCOUNT_LABELS[a]}</span>`)
      .join("");
    const gear = fixed
      ? ""
      : `<button type="button" class="pc-tpl-gear" data-act="settings" data-id="${t.id}" title="Configurações" aria-label="Configurações do layout ${escapeHtml(t.name)}" aria-haspopup="menu" aria-controls="price-chart-templates-settings" aria-expanded="${t.id === settingsId}">${GEAR}</button>`;
    return `<li class="pc-tpl-item${active ? " active" : ""}">
      <button type="button" class="pc-tpl-apply" data-act="apply" data-id="${t.id}" title="${
        active ? "Layout ativo: clique para reaplicar (descarta as mudanças)" : "Aplicar (recarrega a página)"
      }">
        <span class="pc-tpl-check" aria-hidden="true">${active ? "✓" : ""}</span>
        <span class="pc-tpl-name">${escapeHtml(t.name)}</span>
        ${active && modified ? '<span class="pc-tpl-mod">modificado</span>' : ""}
        ${pinned}${accounts}
      </button>
      ${gear}
    </li>`;
  };
  els.list.innerHTML =
    item({ id: DEFAULT_TEMPLATE_ID, name: `${DEFAULT_TEMPLATE_NAME} (fábrica)` }, true) + store.list.map((t) => item(t, false)).join("");
  els.saveAsset.textContent = asset ? `Abrir sempre em ${assetLabel(asset)}` : "Abrir sempre na moeda atual";
  els.saveAssetWrap.hidden = !asset;
  renderButton();
}

function gearOf(id) {
  return [...els.list.querySelectorAll(".pc-tpl-gear")].find((b) => b.dataset.id === id);
}

// abaixo da engrenagem, alinhado à direita dela; sem espaço embaixo, abre acima
function placeSettings(gear) {
  const margin = 4;
  const box = els.settings;
  const g = gear.getBoundingClientRect();
  const wrap = els.wrap.getBoundingClientRect();
  const { clientWidth, clientHeight } = document.documentElement;
  const below = g.bottom + margin;
  const top = below + box.offsetHeight + margin > clientHeight ? g.top - margin - box.offsetHeight : below;
  const left = Math.max(margin, Math.min(g.right, clientWidth - margin) - box.offsetWidth);
  box.style.top = `${Math.max(margin, top) - wrap.top}px`;
  box.style.left = `${left - wrap.left}px`;
}

function closeSettings() {
  if (!settingsId) return;
  gearOf(settingsId)?.setAttribute("aria-expanded", "false");
  settingsId = null;
  els.settings.hidden = true;
}

function openSettings(t, gear) {
  closeSettings();
  settingsId = t.id;
  gear.setAttribute("aria-expanded", "true");
  const asset = currentAsset();
  const pin = els.settings.querySelector('[data-act="pin"]');
  pin.hidden = !t.asset && !asset;
  pin.textContent = t.asset ? `📌 Não abrir sempre em ${assetLabel(t.asset)}` : `📌 Abrir sempre em ${assetLabel(asset)}`;
  pin.title = t.asset ? "Aplicar este layout deixa de trocar a moeda" : "Aplicar este layout passa a trocar para esta moeda";
  renderAccountItems();
  els.settings.hidden = false;
  placeSettings(gear);
}

function renderAccountItems() {
  for (const btn of els.settings.querySelectorAll('[data-act="account"]')) {
    const { account } = btn.dataset;
    const current = templateForAccount(store.list, account);
    const on = current?.id === settingsId;
    btn.setAttribute("aria-checked", String(on));
    btn.title = on
      ? `Trocar para a conta ${VIEW_ACCOUNT_LABELS[account]} abre este layout. Clique para soltar`
      : `Abrir este layout sempre que trocar para a conta ${VIEW_ACCOUNT_LABELS[account]}${current ? ` (no lugar de "${current.name}")` : ""}`;
  }
}

function setOpen(open) {
  closeSettings();
  els.pop.hidden = !open;
  els.btn.setAttribute("aria-expanded", String(open));
  if (open) {
    store = readStore();
    els.form.hidden = true;
    renderMenu();
    placePop();
  }
}

function persist() {
  const ok = writeStore(store);
  renderMenu();
  return ok;
}

function applyTemplate(id) {
  const t = id === DEFAULT_TEMPLATE_ID ? { name: DEFAULT_TEMPLATE_NAME, prefs: DEFAULT_TEMPLATE_PREFS, asset: null } : store.list.find((x) => x.id === id);
  if (!t) return;
  if (isModified() && !confirm(`O layout "${activeName()}" tem mudanças não salvas. Aplicar "${t.name}" e descartá-las?`)) return;
  if (writeTemplate(id, t)) location.reload();
}

// grava as configurações do layout como as atuais; quem chama recarrega a página. false = falhou (já avisou)
function writeTemplate(id, t) {
  chartHooks.beforeApply();
  try {
    applyPrefs(localStorage, t.prefs);
    if (t.position) localStorage.setItem(POSITION_STORAGE_KEY, JSON.stringify(t.position));
    else localStorage.removeItem(POSITION_STORAGE_KEY);
    if (t.asset) {
      localStorage.setItem(ASSET_STORAGE_KEY, t.asset);
      // a lista de moedas abre na aba do ativo fixado (Binance Spot ou Yahoo; a aba não faz parte do layout)
      localStorage.setItem(WATCHLIST_TAB_KEY, isYahooAsset(t.asset) ? "yahoo" : "binance");
    }
  } catch {
    alert("Não foi possível aplicar o layout (armazenamento do navegador bloqueado).");
    return false;
  }
  // o "estado salvo" para o aviso de modificado é tirado depois da recarga, quando os módulos já
  // gravaram os próprios padrões (ver chartTimeframeSettled)
  store.active = id;
  store.baseline = null;
  store.baselinePending = true;
  return writeStore(store);
}

// Chamado pelo seletor de conta do topo, antes de trocar (a troca recarrega a página): aplica o layout fixado na
// conta de destino, se houver. Se ele já é o ativo, nada muda (as mudanças não salvas continuam).
// Devolve false se a pessoa cancelou para não perder mudanças: a conta não deve ser trocada.
// Falha ao gravar o layout (já avisada) não impede a troca de conta.
export function applyAccountTemplate(account) {
  store = readStore(); // outra aba do navegador pode ter mudado os layouts
  const t = templateForAccount(store.list, account);
  if (!t || t.id === store.active) return true;
  const unsaved = !store.active
    ? "As configurações atuais do gráfico não estão salvas em nenhum layout."
    : isModified()
      ? `O layout "${activeName()}" tem mudanças não salvas.`
      : null;
  if (unsaved && !confirm(`${unsaved} A conta ${VIEW_ACCOUNT_LABELS[account]} abre no layout "${t.name}". Trocar de conta e descartá-las?`)) return false;
  writeTemplate(t.id, t);
  return true;
}

function saveNew(name, withAsset) {
  chartHooks.beforeSave();
  const prefs = currentPrefs();
  const t = {
    id: newId(),
    name: uniqueName(name, store.list),
    asset: withAsset ? currentAsset() : null,
    accounts: [],
    position: currentPosition(),
    prefs,
    savedAt: Date.now(),
  };
  store.list.push(t);
  store.active = t.id;
  store.baseline = prefs;
  store.baselinePending = false;
  persist();
}

function overwriteActive() {
  const t = store.list.find((x) => x.id === store.active);
  if (!t) return;
  t.prefs = currentPrefs();
  t.position = currentPosition();
  t.savedAt = Date.now();
  store.baseline = t.prefs;
  persist();
}

// atalho ao lado do botão: relê os templates antes, para não apagar os salvos em outra aba do navegador.
// Se o template ativo mudou na outra aba, só atualiza o botão (não salva num template que não estava à vista)
function quickSave() {
  const shownId = store.active;
  store = readStore();
  if (store.active === shownId) chartHooks.beforeSave();
  if (store.active === shownId && (isModified() || hasMoved())) overwriteActive();
  else renderMenu();
}

// o período ou a posição do gráfico mudou (não há clique para o recheck perceber)
export function refreshTemplateButton() {
  if (els) renderButton();
}

function onListClick(e) {
  const btn = e.target.closest("button[data-act]");
  if (!btn) return;
  const { act, id } = btn.dataset;
  if (act === "apply") applyTemplate(id);
  else if (act === "settings") {
    const t = store.list.find((x) => x.id === id);
    if (settingsId === id) closeSettings();
    else if (t) openSettings(t, btn);
  }
}

function onSettingsClick(e) {
  const btn = e.target.closest("button[data-act]");
  if (!btn) return;
  const { act, account } = btn.dataset;
  const id = settingsId;
  // segue aberto: dá para marcar as duas contas
  if (act === "account") {
    store.list = toggleAccount(store.list, id, account);
    persist();
    renderAccountItems();
    return;
  }
  const t = store.list.find((x) => x.id === id);
  closeSettings();
  if (!t) return;
  if (act === "pin") {
    t.asset = t.asset ? null : currentAsset();
    persist();
  } else if (act === "rename") {
    const name = prompt("Novo nome do layout:", t.name);
    if (name && name.trim()) {
      t.name = uniqueName(name, store.list, t.id);
      persist();
    }
  } else if (act === "delete") {
    if (!confirm(`Excluir o layout "${t.name}"? As configurações atuais do gráfico não mudam.`)) return;
    store.list = store.list.filter((x) => x.id !== id);
    if (store.active === id) {
      store.active = null;
      store.baseline = null;
    }
    persist();
  }
}

function exportAll() {
  const styles = readLibrary();
  if (!store.list.length && !countStyles(styles)) {
    alert("Nenhum layout nem estilo de desenho salvo para exportar.");
    return;
  }
  const blob = new Blob([JSON.stringify(exportPayload(store.list, styles), null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `layouts-grafico-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function importFile(file) {
  try {
    const data = JSON.parse(await file.text());
    const added = parseImport(data, store.list);
    if (!added.length && !data?.drawingStyles) {
      alert("O arquivo não tem layouts nem estilos de desenho válidos.");
      return;
    }
    const lines = [];
    if (added.length) {
      store.list.push(...added);
      if (persist()) lines.push(`${added.length} layout(s) importado(s): ${added.map((t) => t.name).join(", ")}.`);
    }
    const styles = data.drawingStyles ? importLibrary(data.drawingStyles) : null;
    if (styles?.length) lines.push(`${styles.length} estilo(s) de desenho importado(s): ${styles.join(", ")}.`);
    else if (styles && !added.length) lines.push("Nada novo para importar.");
    if (lines.length) alert(lines.join("\n"));
  } catch {
    alert("Não foi possível ler o arquivo (não é um JSON de layouts).");
  }
}

// depois de aplicar um template e recarregar, o que está salvo quando o gráfico termina de se ajustar
// é o "estado do template". Chamado pelo loadChart, depois que os módulos gravaram os próprios padrões.
let settledEarly = false; // o gráfico carregou antes do menu existir

export function chartTimeframeSettled() {
  if (!els) {
    settledEarly = true;
    return;
  }
  if (!store.baselinePending) return;
  store.baseline = currentPrefs();
  store.baselinePending = false;
  writeStore(store);
  renderButton();
}

// chamado no fim do init do gráfico de preço
// hooks = { hasUnsavedRange(), beforeSave(), beforeApply() } (ver chartHooks)
export function initChartTemplates(hooks) {
  const wrap = document.getElementById("price-chart-templates-wrap");
  if (!wrap) return;
  if (hooks) chartHooks = hooks;
  els = {
    wrap,
    settings: document.getElementById("price-chart-templates-settings"),
    btn: document.getElementById("price-chart-templates-btn"),
    label: document.getElementById("price-chart-templates-label"),
    dot: document.getElementById("price-chart-templates-dot"),
    quickSave: document.getElementById("price-chart-templates-quick-save"),
    pop: document.getElementById("price-chart-templates"),
    list: document.getElementById("price-chart-templates-list"),
    newBtn: document.getElementById("price-chart-templates-new"),
    form: document.getElementById("price-chart-templates-form"),
    name: document.getElementById("price-chart-templates-name"),
    saveAssetWrap: document.getElementById("price-chart-templates-asset-wrap"),
    saveAssetInput: document.getElementById("price-chart-templates-asset"),
    saveAsset: document.getElementById("price-chart-templates-asset-text"),
    cancel: document.getElementById("price-chart-templates-cancel"),
    exportBtn: document.getElementById("price-chart-templates-export"),
    importBtn: document.getElementById("price-chart-templates-import"),
    file: document.getElementById("price-chart-templates-file"),
  };
  placePop = keepPopInWindow(els.pop);
  store = readStore();
  if (settledEarly) chartTimeframeSettled();
  renderButton();

  els.btn.addEventListener("click", () => setOpen(els.pop.hidden));
  document.addEventListener("click", (e) => {
    if (!els.pop.hidden && !e.target.closest("#price-chart-templates-wrap")) setOpen(false);
    else if (!e.target.closest("#price-chart-templates-settings, .pc-tpl-gear")) closeSettings();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || els.pop.hidden) return;
    // primeiro fecha só o dropdown da engrenagem
    if (settingsId) {
      const gear = gearOf(settingsId);
      closeSettings();
      gear?.focus();
    } else setOpen(false);
  });
  els.list.addEventListener("click", onListClick);
  els.settings.addEventListener("click", onSettingsClick);
  // o dropdown não acompanha a engrenagem: fecha quando ela sai do lugar
  els.list.addEventListener("scroll", closeSettings, { passive: true });
  els.pop.addEventListener("scroll", closeSettings, { passive: true });
  window.addEventListener("resize", closeSettings);
  els.quickSave.addEventListener("click", quickSave);
  els.newBtn.addEventListener("click", () => {
    els.form.hidden = false;
    els.name.value = "";
    els.saveAssetInput.checked = false;
    els.name.focus();
  });
  els.cancel.addEventListener("click", () => (els.form.hidden = true));
  els.form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!els.name.value.trim()) return els.name.focus();
    saveNew(els.name.value, els.saveAssetInput.checked);
    els.form.hidden = true;
  });
  els.exportBtn.addEventListener("click", exportAll);
  els.importBtn.addEventListener("click", () => els.file.click());
  els.file.addEventListener("change", () => {
    const f = els.file.files?.[0];
    els.file.value = "";
    if (f) importFile(f);
  });

  // aviso de "modificado": as configurações mudam em vários módulos sem um evento comum, então
  // confere de novo (barato: ~50 chaves) logo depois de qualquer interação na página
  let timer = null;
  const recheck = () => {
    clearTimeout(timer);
    timer = setTimeout(() => (els.pop.hidden ? renderButton() : renderMenu()), 300);
  };
  for (const type of ["change", "input", "click", "pointerup", "keyup"]) document.addEventListener(type, recheck, true);
}
