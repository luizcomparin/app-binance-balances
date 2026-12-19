// Configurações dos painéis de Volume, CVD/Delta, RSI e MACD, que abrem pela engrenagem no título de cada painel
// (chart/futuresPanes.js cria a engrenagem e a caixa; aqui se preenche a caixa). Ligar/desligar cada
// painel fica nas Camadas ("Painéis abaixo do gráfico").
//   Volume: médias móveis do volume (lista de pílulas, como a dos indicadores do preço)
//   CVD:    { type: "CVD" (linha acumulada) | "DELTA" (histograma por vela), color, opacity }
//   RSI:    período, níveis, cor e opacidade; média móvel do RSI; aparência das linhas de nível
//           (campos e limites em chart/rsi.js → RSI_DEFAULT e normalizeRsiSettings)
//   MACD:   médias rápida/lenta/sinal e tipos, cores das linhas e do histograma
//           (campos e limites em chart/macd.js → MACD_DEFAULT e normalizeMacdSettings)
//   Liquidações: lados, corretoras, limite para destacar (US$ ou %), cores e opacidade
//           (campos e limites em chart/liquidationBubbles.js → LIQ_PANE_DEFAULT e normalizeLiqPaneSettings)
// Também o formulário da engrenagem do Mapa de liquidação (camada, não painel): lados, histórico, faixas
// fracas, opacidade, cores, perfil e rótulos (chart/liquidationOverlay.js → LIQ_MAP_DEFAULT).
// E o da engrenagem do Projetor de médias (camada): média de foco, cenário, prazo, ritmo e curva de
// encontro (maProjection.js → MAP_DEFAULT e normalizeMaProjection).
// E o da engrenagem de Ordens abertas (camada): cor, espessura e traço das linhas de compra e de venda e o
// conteúdo da etiqueta (chart/openOrderStyle.js → ORDER_LINE_DEFAULT e normalizeOrderLineSettings).
import { normalizeRsiSettings } from "./chart/rsi.js";
import { normalizeMacdSettings } from "./chart/macd.js";
import { normalizeLiqMapSettings } from "./chart/liquidationOverlay.js";
import { formatLiqLimit, normalizeLiqPaneSettings, parseBubblesLimit } from "./chart/liquidationBubbles.js";
import { clampOpacity, handleColorClick, initVolumeAverageControls, watchColorPickerClose } from "./indicatorControls.js";
import { formatUsdShort } from "../../core/format.js";
import { normalizeOrderLineSettings, ORDER_LINE_STYLES, ORDER_LINE_WIDTHS, ORDER_SIDE_TEXTS } from "./chart/openOrderStyle.js";
import { focusKey, MAX_HORIZON, normalizeMaProjection } from "./maProjection.js";

const CVD_STORAGE_KEY = "priceChartCvd";
const LIQPANE_STORAGE_KEY = "priceChartLiqPane";
const RSI_STORAGE_KEY = "priceChartRsi";
const MACD_STORAGE_KEY = "priceChartMacd";
const LIQMAP_STORAGE_KEY = "priceChartLiqMapSettings";
const MAPROJ_STORAGE_KEY = "priceChartMaProjectionSettings";
const ORDER_LINES_STORAGE_KEY = "priceChartOrderLines"; // entra nos layouts pelo prefixo priceChart
const LEGACY_INDICATORS_KEY = "priceChartIndicators"; // o CVD já foi um item da lista de indicadores
const CVD_DEFAULT = { type: "CVD", color: "#4dd4ff", opacity: 1 };

function normalizeCvd(c) {
  return {
    type: c?.type === "DELTA" ? "DELTA" : "CVD",
    color: /^#[0-9a-f]{6}$/i.test(c?.color) ? c.color : CVD_DEFAULT.color,
    opacity: clampOpacity(c?.opacity ?? 1),
  };
}

// o CVD que estava na lista de indicadores (antes de virar painel das Camadas), ou null
function legacyCvd() {
  try {
    const list = JSON.parse(localStorage.getItem(LEGACY_INDICATORS_KEY) || "[]");
    return Array.isArray(list) ? list.find((m) => m?.kind === "cvd") || null : null;
  } catch {
    return null;
  }
}

function readCvd() {
  try {
    const raw = localStorage.getItem(CVD_STORAGE_KEY);
    if (raw) return normalizeCvd(JSON.parse(raw));
  } catch {}
  return normalizeCvd(legacyCvd() || CVD_DEFAULT);
}

function saveCvd() {
  try {
    localStorage.setItem(CVD_STORAGE_KEY, JSON.stringify(cvd));
  } catch {}
}

let cvd = readCvd();
// herdou do indicador antigo: grava já na chave nova (a lista de indicadores pode ser regravada sem ele)
try {
  if (!localStorage.getItem(CVD_STORAGE_KEY) && legacyCvd()) saveCvd();
} catch {}

/** configurações do painel de CVD ({ type, color, opacity }) */
export const getCvdSettings = () => cvd;

/** o CVD estava ligado como indicador (versão anterior)? Vale como padrão do checkbox nas Camadas */
export const legacyCvdOn = () => legacyCvd()?.visible === true;

function cvdHtml() {
  const pct = Math.round(cvd.opacity * 100);
  return `<span class="pcm-pop-title">CVD / Delta de volume</span>
    <div class="price-chart-mas fps-form">
      <label class="pcm-field"><span>Mostrar</span><select class="fps-cvd-type" title="Acumulado (CVD) ou o saldo de cada vela (Delta)">
        <option value="CVD"${cvd.type === "CVD" ? " selected" : ""}>CVD (acumulado)</option>
        <option value="DELTA"${cvd.type === "DELTA" ? " selected" : ""}>Delta por vela</option>
      </select></label>
      <label class="pcm-opacity-row">
        <span>Opacidade</span>
        <input type="range" class="pcm-opacity fps-cvd-opacity" min="5" max="100" step="5" value="${pct}" />
        <b class="pcm-opacity-value">${pct}%</b>
      </label>
      <label class="pcm-field fps-color-field" title="Cor da linha do CVD (no Delta, as barras são verdes/vermelhas)">
        <span>Cor da linha</span>
        <input type="color" class="pcm-color fps-cvd-color" value="${cvd.color}" title="Clique para escolher a cor (clique de novo para fechar)" />
      </label>
    </div>`;
}

function mountCvd(el, onChange) {
  el.innerHTML = cvdHtml();
  const set = (changes) => {
    cvd = normalizeCvd({ ...cvd, ...changes });
    saveCvd();
    onChange();
  };
  el.addEventListener("click", (e) => handleColorClick(e, ".fps-cvd-color"));
  watchColorPickerClose(el, "fps-cvd-color");
  el.addEventListener("input", (e) => {
    if (e.target.classList.contains("fps-cvd-color")) set({ color: e.target.value });
    else if (e.target.classList.contains("fps-cvd-opacity")) {
      set({ opacity: Number(e.target.value) / 100 });
      el.querySelector(".pcm-opacity-value").textContent = `${e.target.value}%`;
    }
  });
  el.addEventListener("change", (e) => {
    if (e.target.classList.contains("fps-cvd-type")) set({ type: e.target.value });
  });
}

// ---- formulários com campos data-k (RSI e MACD) ----
// Cada controle tem data-k = chave das configurações. Número: vale ao confirmar (Enter/sair do campo);
// select e checkbox: ao mudar; cor e faixas de opacidade: enquanto escolhe.

/** construtores de campos sobre as configurações atuais (values); usados também por drawingSettings.js */
export function fieldBuilders(values) {
  return {
    num: (k, min, max, title) =>
      `<input type="number" data-k="${k}" min="${min}" max="${max}" step="1" value="${values[k]}" title="${title}" />`,
    color: (k, title) =>
      `<input type="color" class="pcm-color" data-k="${k}" value="${values[k]}" title="${title} (clique de novo para fechar)" />`,
    range: (k, label, min = 5, max = 100, step = 5) => {
      const pct = Math.round(values[k] * 100);
      return `<label class="pcm-opacity-row">
        <span>${label}</span>
        <input type="range" class="pcm-opacity" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${pct}" />
        <b class="pcm-opacity-value">${pct}%</b>
      </label>`;
    },
    select: (k, options, title) =>
      `<select data-k="${k}" title="${title}">${options
        .map(([v, label]) => `<option value="${v}"${String(values[k]) === String(v) ? " selected" : ""}>${label}</option>`)
        .join("")}</select>`,
    check: (k, label, title) =>
      `<label class="fps-check" title="${title}"><input type="checkbox" data-k="${k}"${values[k] ? " checked" : ""} /><span>${label}</span></label>`,
  };
}

/**
 * Liga um formulário de campos data-k: el recebe html; set(changes) aplica e devolve as configurações
 * normalizadas (o campo numérico mostra o valor já dentro dos limites).
 */
export function mountKeyedForm(el, html, set) {
  el.innerHTML = html;
  el.addEventListener("click", (e) => handleColorClick(e, ".pcm-color"));
  watchColorPickerClose(el, "pcm-color");
  el.addEventListener("input", (e) => {
    const k = e.target.dataset.k;
    if (!k) return;
    if (e.target.type === "color") set({ [k]: e.target.value });
    else if (e.target.type === "range") {
      set({ [k]: Number(e.target.value) / 100 });
      e.target.closest(".pcm-opacity-row").querySelector(".pcm-opacity-value").textContent = `${e.target.value}%`;
    }
  });
  el.addEventListener("change", (e) => {
    const k = e.target.dataset.k;
    if (!k || e.target.type === "color" || e.target.type === "range") return;
    const values = set({ [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
    if (e.target.type === "number") e.target.value = values[k];
  });
}

const MA_TYPES = [["SMA", "SMA (simples)"], ["EMA", "EMA (exponencial)"]];

/** configurações guardadas em key, normalizadas (sem nada salvo ou com erro: o padrão) */
function readSettings(key, normalize) {
  try {
    return normalize(JSON.parse(localStorage.getItem(key) || "null"));
  } catch {
    return normalize(null);
  }
}

function writeSettings(key, values) {
  try {
    localStorage.setItem(key, JSON.stringify(values));
  } catch {}
}

// ---- RSI ----

let rsiSettings = readSettings(RSI_STORAGE_KEY, normalizeRsiSettings);

/** configurações do painel do RSI (chart/rsi.js → RSI_DEFAULT) */
export const getRsiSettings = () => rsiSettings;

function rsiHtml() {
  const { num, color, range, select, check } = fieldBuilders(rsiSettings);
  return `<span class="pcm-pop-title">RSI (Índice de Força Relativa)</span>
    <div class="price-chart-mas fps-form">
      <label class="pcm-field"><span>Período</span>${num("period", 2, 100, "Quantidade de velas (2 a 100; o padrão é 14)")}</label>
      ${range("opacity", "Opacidade")}
      <label class="pcm-field fps-color-field"><span>Cor da linha</span>${color("color", "Cor da linha do RSI")}</label>

      <span class="fps-section">Média móvel do RSI</span>
      ${check("maOn", "Mostrar a média móvel", "Linha com a média dos valores do RSI (suaviza o RSI; cruzamentos indicam mudança de força)")}
      <label class="pcm-field"><span>Tipo</span>${select("maType", MA_TYPES, "Simples (SMA) ou exponencial (EMA)")}</label>
      <label class="pcm-field"><span>Período</span>${num("maPeriod", 2, 100, "Quantidade de valores do RSI na média (2 a 100; o padrão é 14)")}</label>
      <label class="pcm-field fps-color-field"><span>Cor</span>${color("maColor", "Cor da média móvel do RSI")}</label>

      <span class="fps-section">Linhas de sobrecompra e sobrevenda</span>
      <label class="pcm-field"><span>Sobrecompra</span><span class="fps-pair">${num("overbought", 51, 99, "Nível da linha de cima (51 a 99; o padrão é 70)")}${color("overboughtColor", "Cor da linha de sobrecompra")}</span></label>
      <label class="pcm-field"><span>Sobrevenda</span><span class="fps-pair">${num("oversold", 1, 49, "Nível da linha de baixo (1 a 49; o padrão é 30)")}${color("oversoldColor", "Cor da linha de sobrevenda")}</span></label>
      <label class="pcm-field"><span>Estilo</span>${select("lineStyle", [["dashed", "Tracejada"], ["dotted", "Pontilhada"], ["solid", "Sólida"]], "Estilo das linhas de nível")}</label>
      <label class="pcm-field"><span>Espessura</span>${select("lineWidth", [[1, "1 px"], [2, "2 px"], [3, "3 px"], [4, "4 px"]], "Espessura das linhas de nível")}</label>
      ${range("levelOpacity", "Opacidade")}
      ${check("showMid", "Linha do meio (50)", "Linha pontilhada em 50: acima, altas mais fortes; abaixo, baixas mais fortes")}
    </div>`;
}

function mountRsi(el, onChange) {
  mountKeyedForm(el, rsiHtml(), (changes) => {
    rsiSettings = normalizeRsiSettings({ ...rsiSettings, ...changes });
    writeSettings(RSI_STORAGE_KEY, rsiSettings);
    onChange();
    return rsiSettings;
  });
}

// ---- MACD ----

let macdSettings = readSettings(MACD_STORAGE_KEY, normalizeMacdSettings);

/** configurações do painel do MACD (chart/macd.js → MACD_DEFAULT) */
export const getMacdSettings = () => macdSettings;

function macdHtml() {
  const { num, color, range, select, check } = fieldBuilders(macdSettings);
  return `<span class="pcm-pop-title">MACD</span>
    <div class="price-chart-mas fps-form">
      <label class="pcm-field"><span>Média rápida</span>${num("fast", 2, 100, "Velas da média rápida (2 a 100; o padrão é 12)")}</label>
      <label class="pcm-field"><span>Média lenta</span>${num("slow", 2, 200, "Velas da média lenta (2 a 200; o padrão é 26)")}</label>
      <label class="pcm-field"><span>Tipo das médias</span>${select("oscType", MA_TYPES, "Médias rápida e lenta: exponencial (EMA, o padrão) ou simples (SMA)")}</label>
      <label class="pcm-field"><span>Sinal</span>${num("signal", 1, 100, "Valores do MACD na média da linha de sinal (1 a 100; o padrão é 9)")}</label>
      <label class="pcm-field"><span>Tipo do sinal</span>${select("signalType", MA_TYPES, "Linha de sinal: exponencial (EMA, o padrão) ou simples (SMA)")}</label>

      <span class="fps-section">Linhas</span>
      <label class="pcm-field fps-color-field"><span>Cor do MACD</span>${color("macdColor", "Cor da linha MACD")}</label>
      <label class="pcm-field fps-color-field"><span>Cor do sinal</span>${color("signalColor", "Cor da linha de sinal")}</label>

      <span class="fps-section">Histograma</span>
      ${check("showHist", "Mostrar o histograma", "Barras com MACD − sinal (tom mais claro quando a força diminui)")}
      <label class="pcm-field fps-color-field"><span>Cor acima de zero</span>${color("histUpColor", "Cor das barras acima de zero")}</label>
      <label class="pcm-field fps-color-field"><span>Cor abaixo de zero</span>${color("histDownColor", "Cor das barras abaixo de zero")}</label>
      ${range("histOpacity", "Opacidade")}
    </div>`;
}

function mountMacd(el, onChange) {
  mountKeyedForm(el, macdHtml(), (changes) => {
    macdSettings = normalizeMacdSettings({ ...macdSettings, ...changes });
    writeSettings(MACD_STORAGE_KEY, macdSettings);
    onChange();
    return macdSettings;
  });
}

// ---- Liquidações (painel) ----

let liqPaneSettings = readSettings(LIQPANE_STORAGE_KEY, normalizeLiqPaneSettings);

/** configurações do painel de liquidações (chart/liquidationBubbles.js → LIQ_PANE_DEFAULT) */
export const getLiqPaneSettings = () => liqPaneSettings;

function liqPaneHtml() {
  const { color, range, select } = fieldBuilders(liqPaneSettings);
  const limit = formatLiqLimit(liqPaneSettings, formatUsdShort);
  return `<span class="pcm-pop-title">Liquidações</span>
    <div class="price-chart-mas fps-form">
      <label class="pcm-field"><span>Mostrar</span>${select("sides", [["both", "Longs e shorts"], ["long", "Só longs"], ["short", "Só shorts"]], "Quais liquidações aparecem no painel")}</label>
      <label class="pcm-field"><span>Corretoras</span>${select("source", [["all", "Binance + Bybit + OKX"], ["binance", "Só Binance"]], "Somar as 3 corretoras ou usar só a Binance")}</label>

      <span class="fps-section">Limite</span>
      <label class="pcm-field" title="Destaca só as barras a partir deste valor liquidado na vela: 5M, 500K, 1,5M ou um número. Em %: só as N% maiores do histórico carregado (20%). Vazio: sem limite"><span>Destacar acima de</span><input type="text" data-k="limit" class="fps-liq-limit" placeholder="ex.: 5M ou 20%" value="${limit}" /></label>
      <label class="pcm-field"><span>Abaixo do limite</span>${select("below", [["dim", "Apagadas"], ["hide", "Escondidas"]], "O que fazer com as barras menores que o limite")}</label>

      <span class="fps-section">Aparência</span>
      <label class="pcm-field fps-color-field"><span>Cor dos longs</span>${color("longColor", "Cor dos longs liquidados (também nas liquidações sobre o gráfico)")}</label>
      <label class="pcm-field fps-color-field"><span>Cor dos shorts</span>${color("shortColor", "Cor dos shorts liquidados (também nas liquidações sobre o gráfico)")}</label>
      ${range("opacity", "Opacidade")}
    </div>`;
}

function mountLiqPane(el, onChange) {
  mountKeyedForm(el, liqPaneHtml(), (changes) => {
    if ("limit" in changes) {
      // texto inválido volta ao limite anterior; o campo mostra o limite já formatado
      const parsed = parseBubblesLimit(changes.limit);
      changes = parsed ? { min: parsed.usd, pct: parsed.pct } : {};
    }
    liqPaneSettings = normalizeLiqPaneSettings({ ...liqPaneSettings, ...changes });
    writeSettings(LIQPANE_STORAGE_KEY, liqPaneSettings);
    el.querySelector(".fps-liq-limit").value = formatLiqLimit(liqPaneSettings, formatUsdShort);
    onChange();
    return liqPaneSettings;
  });
}

// ---- Mapa de liquidação (engrenagem do checkbox nas Camadas) ----

let liqMapSettings = readSettings(LIQMAP_STORAGE_KEY, normalizeLiqMapSettings);

/** opções do desenho do mapa de liquidação (chart/liquidationOverlay.js → LIQ_MAP_DEFAULT) */
export const getLiqMapSettings = () => liqMapSettings;

function liqMapHtml() {
  const { color, range, select, check } = fieldBuilders(liqMapSettings);
  return `<div class="price-chart-mas fps-form">
      <label class="pcm-field"><span>Mostrar</span>${select("sides", [["both", "Longs e shorts"], ["long", "Só longs (abaixo)"], ["short", "Só shorts (acima)"]], "Quais posições estimadas aparecem no mapa e no perfil")}</label>
      ${check("history", "Faixas já liquidadas (histórico)", "Desligado: só os níveis que ainda estão pendentes, sem o rastro do que já foi liquidado ou mudou")}
      ${range("minIntensity", "Esconder fracas", 0, 50, 2)}
      ${range("opacity", "Opacidade", 10, 100, 5)}
      <label class="pcm-field fps-color-field"><span>Cor fraca</span>${color("lowColor", "Cor das faixas com pouco dinheiro")}</label>
      <label class="pcm-field fps-color-field"><span>Cor forte</span>${color("highColor", "Cor das faixas com muito dinheiro (e dos rótulos)")}</label>
      ${check("profile", "Perfil à direita", "Barras com o que ainda está pendente em cada nível, na borda direita do gráfico")}
      <label class="pcm-field"><span>Rótulos</span>${select("labels", [[0, "Nenhum"], [1, "1 por lado"], [3, "3 por lado"], [5, "5 por lado"]], "Valor das maiores concentrações acima e abaixo do preço")}</label>
    </div>`;
}

/** Preenche a caixa da engrenagem do mapa de liquidação; onChange() a cada mudança */
export function mountLiqMapSettings(el, onChange) {
  mountKeyedForm(el, liqMapHtml(), (changes) => {
    liqMapSettings = normalizeLiqMapSettings({ ...liqMapSettings, ...changes });
    writeSettings(LIQMAP_STORAGE_KEY, liqMapSettings);
    onChange();
    return liqMapSettings;
  });
}

// ---- Projetor de médias (engrenagem do checkbox nas Camadas) ----

let maProjSettings = readSettings(MAPROJ_STORAGE_KEY, normalizeMaProjection);
let maProjForm = null; // caixa do formulário (para atualizar a lista de médias de foco)

/** configurações do projetor de médias (maProjection.js → MAP_DEFAULT) */
export const getMaProjectionSettings = () => maProjSettings;

// opções da média de foco: as médias móveis visíveis + a escolhida (se não estiver visível agora)
function focusOptions(mas) {
  const opts = mas.map((m) => [focusKey(m), `${m.type} ${m.period}`]);
  if (!opts.some(([v]) => v === maProjSettings.focus)) {
    opts.unshift([maProjSettings.focus, `${maProjSettings.focus.replace("|", " ")} (desligada)`]);
  }
  return opts;
}

function maProjHtml(mas) {
  const { num, select, check } = fieldBuilders(maProjSettings);
  return `<div class="price-chart-mas fps-form">
      <label class="pcm-field"><span>Média de foco</span>${select("focus", focusOptions(mas), "Média que o preço vai encontrar. Desligada nos Indicadores: usa a de mesmo período do outro tipo ou a de maior período")}</label>
      <label class="pcm-field"><span>Cenário</span>${select("mode", [["deadline", "Prazo + ritmo atual"], ["flat", "Preço lateral"]], "Prazo + ritmo atual: o preço segue o ritmo das últimas velas e acelera (ou freia) por igual até encontrar a média no prazo. Preço lateral: o preço fica parado e as médias vêm até ele")}</label>
      <label class="pcm-field" data-maproj-deadline><span>Prazo (velas)</span>${num("horizon", 1, MAX_HORIZON, `Em quantas velas o preço encontra a média de foco (1 a ${MAX_HORIZON})`)}</label>
      <label class="pcm-field" data-maproj-deadline><span>Ritmo das últimas (velas)</span>${num("lookback", 2, 500, "Velas usadas para medir o ritmo atual do preço (% por vela, pela regressão do log do fechamento; 2 a 500)")}</label>
      <span data-maproj-deadline>${check("curve", "Curva de encontro", "Linha com o ponto de encontro para cada prazo, de 1 vela até o dobro do prazo")}</span>
    </div>`;
}

// campos só do cenário "Prazo + ritmo atual"
function syncMaProjFields() {
  maProjForm?.querySelectorAll("[data-maproj-deadline]").forEach((el) => {
    el.hidden = maProjSettings.mode !== "deadline";
  });
}

/** Preenche a caixa da engrenagem do projetor; mas = médias móveis visíveis; onChange() a cada mudança */
export function mountMaProjectionSettings(el, mas, onChange) {
  maProjForm = el;
  mountKeyedForm(el, maProjHtml(mas), (changes) => {
    maProjSettings = normalizeMaProjection({ ...maProjSettings, ...changes });
    writeSettings(MAPROJ_STORAGE_KEY, maProjSettings);
    syncMaProjFields();
    onChange();
    return maProjSettings;
  });
  syncMaProjFields();
}

/** Atualiza a lista de médias de foco (as médias visíveis mudaram nos Indicadores) */
export function refreshMaProjectionFocus(mas) {
  const sel = maProjForm?.querySelector('select[data-k="focus"]');
  if (!sel) return;
  sel.innerHTML = focusOptions(mas)
    .map(([v, label]) => `<option value="${v}"${v === maProjSettings.focus ? " selected" : ""}>${label}</option>`)
    .join("");
}

// ---- Linhas das ordens abertas (engrenagem do checkbox nas Camadas) ----

let orderLineSettings = readSettings(ORDER_LINES_STORAGE_KEY, normalizeOrderLineSettings);

/** aparência das linhas das ordens abertas (chart/openOrderStyle.js → ORDER_LINE_DEFAULT) */
export const getOrderLineSettings = () => orderLineSettings;

function orderLineHtml() {
  const { color, range, select, check } = fieldBuilders(orderLineSettings);
  const side = (p, title, what) => `<span class="fps-section">${title}</span>
      <label class="pcm-field fps-color-field"><span>Cor</span>${color(`${p}Color`, `Cor da linha das ordens de ${what}`)}</label>
      ${range(`${p}Opacity`, "Opacidade")}
      <label class="pcm-field"><span>Espessura</span>${select(`${p}Width`, ORDER_LINE_WIDTHS.map((w) => [w, `${w} px`]), `Espessura da linha das ordens de ${what}`)}</label>
      <label class="pcm-field"><span>Traço</span>${select(`${p}Style`, Object.entries(ORDER_LINE_STYLES), `Traço da linha das ordens de ${what}`)}</label>
      ${check(`${p}LabelCustom`, "Cor própria na etiqueta", "Desligado: a etiqueta usa a cor da linha")}
      <label class="pcm-field fps-color-field" data-order-label="${p}LabelCustom"><span>Fundo da etiqueta</span>${color(`${p}LabelColor`, `Cor de fundo da etiqueta das ordens de ${what}`)}</label>
      <label class="pcm-field fps-color-field" data-order-label="${p}LabelCustom"><span>Texto da etiqueta</span>${color(`${p}LabelTextColor`, `Cor do texto da etiqueta das ordens de ${what}`)}</label>`;
  return `<div class="price-chart-mas fps-form">
      ${side("buy", "Compras", "compra")}
      ${side("sell", "Vendas", "venda")}
      <span class="fps-section">Etiqueta</span>
      ${check("showLabel", "Mostrar a etiqueta", "Etiqueta à direita, com o preço no eixo. A linha selecionada sempre mostra a dela")}
      <label class="pcm-field"><span>Tipo da ordem</span>${select("sideText", Object.entries(ORDER_SIDE_TEXTS), "Como a etiqueta diz se a ordem é de compra ou de venda")}</label>
      ${check("showQty", "Quantidade", "Quantidade que falta executar")}
      ${check("showTotal", "Valor total", "Total da ordem na moeda de cotação do par")}
    </div>`;
}

/** Preenche a caixa da engrenagem de Ordens abertas; onChange() a cada mudança */
export function mountOrderLineSettings(el, onChange) {
  const syncLabelColors = () =>
    el.querySelectorAll("[data-order-label]").forEach((f) => {
      f.hidden = !orderLineSettings[f.dataset.orderLabel];
    });
  mountKeyedForm(el, orderLineHtml(), (changes) => {
    orderLineSettings = normalizeOrderLineSettings({ ...orderLineSettings, ...changes });
    writeSettings(ORDER_LINES_STORAGE_KEY, orderLineSettings);
    syncLabelColors();
    onChange();
    return orderLineSettings;
  });
  syncLabelColors();
}

function mountVolume(el, onChange) {
  el.innerHTML = `<span class="pcm-pop-title">Volume</span>
    <span class="fps-label">Médias móveis do volume</span>
    <div class="price-chart-mas fps-list"></div>`;
  initVolumeAverageControls(el.querySelector(".fps-list"), { onChange });
}

/** Preenche a caixa de configurações do painel key ("volume" | "cvd" | "rsi" | "macd" | "liq"); onChange() a cada mudança */
export function mountPaneSettings(key, el, onChange) {
  if (key === "volume") mountVolume(el, onChange);
  else if (key === "cvd") mountCvd(el, onChange);
  else if (key === "rsi") mountRsi(el, onChange);
  else if (key === "macd") mountMacd(el, onChange);
  else if (key === "liq") mountLiqPane(el, onChange);
}
