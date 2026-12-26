// Listas de indicadores em pílulas: cada um tem cor (com opacidade), parâmetros, ocultar/exibir e remover,
// e a lista fica salva no navegador. Há duas listas (createIndicatorList):
//   - a do botão "Indicadores" do cabeçalho (lista vertical no menu que ele abre): médias móveis e Bandas de
//     Bollinger do preço. O olho no topo da lista exibe/oculta todos de uma vez, por cima da exibição de cada
//     um (sem alterá-la);
//   - a das configurações do painel de Volume (engrenagem no título do painel): médias móveis do volume.
// Nas duas, as pílulas podem ser reordenadas arrastando com o mouse (a ordem fica salva).
//   média móvel:  { kind: "ma", period, type: "SMA"|"EMA", interval (intervalo fixo, ex.: "1w"; null = o do gráfico),
//                   smooth (com intervalo fixo: true = suave, false = escada), color, opacity, visible }
//   média do volume (desenhada no painel de volume): { kind: "vma", period, type, color, opacity, visible }
//   Bollinger:    { kind: "bb", period, mult (desvios padrão), color, opacity, visible }
import { FIXED_MA_INTERVAL_NAMES, FIXED_MA_INTERVALS, maColor, maLabel, normalizeFixedInterval } from "./chart/movingAverage.js";

const STORAGE_KEY = "priceChartIndicators";
const LEGACY_MA_KEY = "priceChartMovingAverages"; // antes só havia médias móveis
const ALL_VISIBLE_KEY = "priceChartIndicatorsVisible"; // olho geral: "0" = todos ocultos
const VOLUME_STORAGE_KEY = "priceChartVolumeAverages"; // médias do volume (antes ficavam em priceChartIndicators)
const MIN_PERIOD = 2;
const MAX_PERIOD = 1000; // uma página de velas de aquecimento
const MIN_MULT = 0.5;
const MAX_MULT = 5;
const DEFAULT_PERIODS = [20, 50, 100, 200];
const PALETTE = ["#ffd166", "#ef476f", "#06d6a0", "#a78bfa", "#f78c6b", "#e5ecff"];
const BB_COLOR = "#4dabf7";

const EYE =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 19c-7 0-11-7-11-7a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 7 11 7a18.5 18.5 0 0 1-2.16 3.19"/><path d="M1 1l22 22"/></svg>';

function clampPeriod(n) {
  return Math.min(MAX_PERIOD, Math.max(MIN_PERIOD, Math.round(Number(n) || 0)));
}

function clampMult(n) {
  const v = Math.round((Number(n) || 2) * 10) / 10;
  return Math.min(MAX_MULT, Math.max(MIN_MULT, v));
}

export function clampOpacity(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(1, Math.max(0.05, n)) : 1;
}

/** item salvo → item válido (parâmetros nos limites, campos que faltam com o padrão) */
export function normalizeIndicator(m) {
  const base = {
    id: m.id,
    kind: ["bb", "vma"].includes(m.kind) ? m.kind : "ma",
    period: clampPeriod(m.period),
    color: /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : PALETTE[0],
    opacity: clampOpacity(m.opacity ?? 1),
    visible: m.visible !== false,
  };
  if (base.kind === "bb") return { ...base, mult: clampMult(m.mult) };
  const ma = { ...base, type: m.type === "EMA" ? "EMA" : "SMA" };
  // intervalo fixo: só nas médias do preço (ver fixedIntervalMa.js)
  return base.kind === "ma" ? { ...ma, interval: normalizeFixedInterval(m.interval), smooth: m.smooth !== false } : ma;
}

function readJson(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? "null");
    return Array.isArray(raw) ? raw : null;
  } catch {
    return null;
  }
}

const newId = (kind) => `${kind}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// "SMA 20" / "EMA 50" / "EMA 50 · S" (intervalo fixo semanal) / "BB 20 · 2σ" / "Vol SMA 20"
export function indicatorLabel(m) {
  if (m.kind === "bb") return `BB ${m.period} · ${String(m.mult).replace(".", ",")}σ`;
  return `${m.kind === "vma" ? "Vol " : ""}${maLabel(m)}`;
}

const POP_TITLE = { ma: "Média móvel", vma: "Média móvel do volume", bb: "Bandas de Bollinger" };
const MENU_LABEL = { ma: "Média móvel", bb: "Bandas de Bollinger", vma: "Média móvel" };

// intervalos fixos que o ativo aberto tem (null = todos); os outros aparecem desativados (ex.: 3 dias no Yahoo)
let fixedChoices = null;
const fixedChoicesNote = () => (fixedChoices ? " (só Binance)" : ""); // hoje a lista só é limitada no Yahoo

// intervalo fixo da média do preço e, com ele, suave ou escada (ver fixedIntervalMa.js)
function fixedIntervalHtml(m) {
  const options = FIXED_MA_INTERVALS.map((i) => {
    const off = fixedChoices && !fixedChoices.includes(i);
    return `<option value="${i}"${m.interval === i ? " selected" : ""}${off ? " disabled" : ""}>${FIXED_MA_INTERVAL_NAMES[i]}${off ? fixedChoicesNote() : ""}</option>`;
  }).join("");
  return `<label class="pcm-field" title="Calcular a média sempre nas velas deste intervalo: ela fica no mesmo lugar em qualquer tempo gráfico">
      <span>Intervalo</span>
      <select class="pcm-interval"><option value=""${m.interval ? "" : " selected"}>Do gráfico</option>${options}</select>
    </label>
    <label class="pcm-check"${m.interval ? "" : " hidden"} title="Ligado: sem degraus, com o valor que a média tinha a cada vela. Desligado: um degrau por vela do intervalo fixo">
      <input type="checkbox" class="pcm-smooth"${m.smooth ? " checked" : ""} /><span>Suavizar (sem degraus)</span>
    </label>`;
}

// painel de edição (abre ao clicar no nome): parâmetros, opacidade e cor
function editorHtml(m) {
  const period = `<label class="pcm-field"><span>Período</span><input type="number" class="pcm-period" min="${MIN_PERIOD}" max="${MAX_PERIOD}" step="1" value="${m.period}" title="Quantidade de velas" /></label>`;
  const params =
    m.kind === "bb"
      ? `${period}<label class="pcm-field" title="Largura das bandas, em desvios padrão"><span>Desvios (σ)</span><input type="number" class="pcm-mult" min="${MIN_MULT}" max="${MAX_MULT}" step="0.1" value="${m.mult}" /></label>`
      : `<label class="pcm-field"><span>Tipo</span><select class="pcm-type" title="Simples (SMA) ou exponencial (EMA)">
          <option value="SMA"${m.type === "SMA" ? " selected" : ""}>SMA (simples)</option>
          <option value="EMA"${m.type === "EMA" ? " selected" : ""}>EMA (exponencial)</option>
        </select></label>${period}${m.kind === "ma" ? fixedIntervalHtml(m) : ""}`;
  return `<div class="pcm-pop" hidden>
      <span class="pcm-pop-title">${POP_TITLE[m.kind]}</span>
      ${params}
      <label class="pcm-opacity-row">
        <span>Opacidade</span>
        <input type="range" class="pcm-opacity" min="5" max="100" step="5" value="${Math.round(m.opacity * 100)}" />
        <b class="pcm-opacity-value">${Math.round(m.opacity * 100)}%</b>
      </label>
      <input type="color" class="pcm-color" value="${m.color}" title="Clique para escolher a cor (clique de novo para fechar)" />
    </div>`;
}

/**
 * Barra de cor (input type=color) como liga/desliga do seletor do navegador: com ele aberto, o clique só fecha
 * (o navegador fecha o seletor no mousedown e, sem isso, o click o abriria de novo). Devolve true se tratou o clique.
 */
export function handleColorClick(e, selector) {
  const input = e.target.closest(selector);
  if (!input) return false;
  if (input.dataset.open === "1") {
    e.preventDefault();
    input.dataset.open = "";
  } else {
    input.dataset.open = "1";
  }
  return true;
}

/** O seletor de cor fechou por outro caminho (clicou fora da barra, Esc): o próximo clique abre. */
export function watchColorPickerClose(container, className) {
  // (não usa "change": o Chrome o dispara no mousedown que fecha o seletor, antes do click)
  const closed = (e) => {
    if (e.target.classList?.contains(className)) e.target.dataset.open = "";
  };
  container.addEventListener("focusout", closed);
  container.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closed(e);
  });
}

/**
 * Reordena list pela ordem dos ids (a ordem das pílulas na tela depois de um arraste). Itens que não
 * estão em ids ficam no fim, na ordem em que estavam; ids desconhecidos são ignorados.
 */
export function reorderByIds(list, ids) {
  const pos = new Map(ids.map((id, i) => [id, i]));
  const at = (m) => pos.get(m.id) ?? Infinity;
  return list
    .map((m, i) => ({ m, i }))
    .sort((a, b) => at(a.m) - at(b.m) || a.i - b.i)
    .map(({ m }) => m);
}

// px que o mouse precisa andar com o botão apertado para virar arraste (menos que isso é clique)
const DRAG_THRESHOLD = 5;

// alça de arraste (6 pontos) no início de cada pílula: só indica que dá para arrastar (a pílula inteira arrasta)
const GRIP =
  '<svg viewBox="0 0 10 16" width="8" height="13" fill="currentColor"><circle cx="2.5" cy="3" r="1.5"/><circle cx="7.5" cy="3" r="1.5"/><circle cx="2.5" cy="8" r="1.5"/><circle cx="7.5" cy="8" r="1.5"/><circle cx="2.5" cy="13" r="1.5"/><circle cx="7.5" cy="13" r="1.5"/></svg>';

/**
 * Uma lista de indicadores. cfg = { kinds, storageKey, legacy?: () => lista antiga | null,
 * legacyKey?: chave apagada no primeiro save, allVisibleKey?: chave do olho geral (sem ela, não há olho geral),
 * addLabel?: texto do botão quando há um tipo só }. Devolve { get(), mount(container, onChange) }.
 */
export function createIndicatorList(cfg) {
  const kinds = cfg.kinds;
  let list = readList();
  let allVisible = readAllVisible();
  let el = null;
  let onChange = () => {};

  // sem lista salva, herda a antiga e já a grava na chave nova (a lista de onde veio pode ser regravada sem ela)
  function readList() {
    const own = readJson(cfg.storageKey);
    const raw = own ?? cfg.legacy?.() ?? [];
    const out = raw.filter((m) => m && typeof m.id === "string" && kinds.includes(m.kind ?? "ma")).map(normalizeIndicator);
    if (!own && out.length) {
      try {
        localStorage.setItem(cfg.storageKey, JSON.stringify(out));
      } catch {}
    }
    return out;
  }

  function readAllVisible() {
    if (!cfg.allVisibleKey) return true;
    try {
      return localStorage.getItem(cfg.allVisibleKey) !== "0";
    } catch {
      return true;
    }
  }

  function saveAllVisible() {
    try {
      localStorage.setItem(cfg.allVisibleKey, allVisible ? "1" : "0");
    } catch {}
  }

  function save() {
    try {
      localStorage.setItem(cfg.storageKey, JSON.stringify(list));
      if (cfg.legacyKey) localStorage.removeItem(cfg.legacyKey);
    } catch {}
  }

  // indicadores configurados (inclusive os ocultos); com o olho geral desligado, todos vêm ocultos
  // (o "visible" de cada um fica guardado e volta a valer ao religar)
  function get() {
    return allVisible ? list : list.map((m) => ({ ...m, visible: false }));
  }

  function render() {
    if (!el) return;
    const items = list
      .map(
        (m) => `<div class="pcm-item${m.visible ? "" : " off"}" data-id="${m.id}">
        <span class="pcm-grip" title="Arraste para reordenar" aria-hidden="true">${GRIP}</span>
        <button type="button" class="pcm-edit" title="Editar"><i class="pcm-dot" style="background:${maColor(m)}"></i><b class="pcm-name">${indicatorLabel(m)}</b></button>
        ${editorHtml(m)}
        <button type="button" class="pcm-btn pcm-eye" title="${m.visible ? "Ocultar" : "Exibir"}">${m.visible ? EYE : EYE_OFF}</button>
        <button type="button" class="pcm-btn pcm-remove" title="Remover">×</button>
      </div>`
      )
      .join("");
    el.classList.toggle("all-off", !allVisible);
    const allBtn = cfg.allVisibleKey
      ? `<button type="button" class="pcm-all" aria-pressed="${!allVisible}" title="${allVisible ? "Ocultar todos os indicadores" : "Exibir os indicadores"}">${allVisible ? EYE : EYE_OFF}<span class="pcm-all-text">${allVisible ? "Ocultar todos" : "Exibir todos"}</span></button>`
      : "";
    // um tipo só: o botão já adiciona; vários: abre o menu
    const add =
      kinds.length === 1
        ? `<button type="button" class="pcm-add-btn pcm-add" data-kind="${kinds[0]}">${cfg.addLabel || "+ Adicionar"}</button>`
        : `<button type="button" class="pcm-add-btn" aria-haspopup="true">+ Adicionar <span class="pc-caret">▾</span></button>
      <div class="pcm-menu" hidden>
        ${kinds.map((k) => `<button type="button" class="pcm-add" data-kind="${k}">${MENU_LABEL[k]}</button>`).join("")}
      </div>`;
    el.innerHTML = `${allBtn}${items}<div class="pcm-add-wrap">${add}</div>`;
  }

  function update(id, changes) {
    list = list.map((m) => (m.id === id ? { ...m, ...changes } : m));
    save();
    onChange();
  }

  function add(kind) {
    const usedColors = new Set(list.map((m) => m.color));
    const freeColor = PALETTE.find((c) => !usedColors.has(c));
    if (kind === "bb") {
      list = [...list, { id: newId("bb"), kind: "bb", period: 20, mult: 2, color: BB_COLOR, opacity: 1, visible: true }];
    } else if (kind === "vma") {
      list = [...list, { id: newId("vma"), kind: "vma", period: 20, type: "SMA", color: freeColor || PALETTE[0], opacity: 1, visible: true }];
    } else {
      const mas = list.filter((m) => m.kind === "ma");
      const used = new Set(mas.map((m) => m.period));
      list = [
        ...list,
        {
          id: newId("ma"),
          kind: "ma",
          period: DEFAULT_PERIODS.find((p) => !used.has(p)) || 20,
          type: "SMA",
          color: freeColor || PALETTE[mas.length % PALETTE.length],
          opacity: 1,
          visible: true,
        },
      ];
    }
    save();
    render();
    onChange();
    [...el.querySelectorAll(".pcm-item")].at(-1)?.querySelector(".pcm-pop")?.removeAttribute("hidden");
  }

  function closePopovers() {
    el?.querySelectorAll(".pcm-pop, .pcm-menu").forEach((p) => (p.hidden = true));
  }

  /** Liga a lista ao elemento. changed() é chamado a cada mudança. */
  function mount(container, changed) {
    el = container;
    onChange = changed || onChange;
    if (!el) return;
    render();

    el.addEventListener("click", (e) => {
      // olho geral: exibe/oculta todos sem mexer na exibição de cada um
      if (e.target.closest(".pcm-all")) {
        allVisible = !allVisible;
        saveAllVisible();
        render();
        return onChange();
      }
      const addBtn = e.target.closest(".pcm-add");
      if (addBtn) {
        closePopovers();
        return add(addBtn.dataset.kind);
      }
      // "+ Adicionar": abre/fecha o menu
      if (e.target.closest(".pcm-add-btn")) {
        const menu = el.querySelector(".pcm-menu");
        const open = menu.hidden;
        closePopovers();
        menu.hidden = !open;
        return;
      }
      const item = e.target.closest(".pcm-item");
      if (!item) return;
      const id = item.dataset.id;
      if (handleColorClick(e, ".pcm-color")) return;
      // nome do indicador: abre/fecha o painel de edição (só um aberto por vez)
      if (e.target.closest(".pcm-edit")) {
        const pop = item.querySelector(".pcm-pop");
        const open = pop.hidden;
        closePopovers();
        pop.hidden = !open;
        return;
      }
      if (e.target.closest(".pcm-remove")) {
        list = list.filter((m) => m.id !== id);
        save();
        render();
        return onChange();
      }
      if (e.target.closest(".pcm-eye")) {
        const visible = !list.find((m) => m.id === id)?.visible;
        update(id, { visible });
        render();
      }
    });

    // cor e opacidade: atualizam enquanto escolhe (sem redesenhar a lista, para o painel continuar aberto)
    el.addEventListener("input", (e) => {
      const item = e.target.closest(".pcm-item");
      if (!item) return;
      if (e.target.classList.contains("pcm-color")) update(item.dataset.id, { color: e.target.value });
      else if (e.target.classList.contains("pcm-opacity")) {
        update(item.dataset.id, { opacity: clampOpacity(Number(e.target.value) / 100) });
        item.querySelector(".pcm-opacity-value").textContent = `${e.target.value}%`;
      } else return;
      const m = list.find((x) => x.id === item.dataset.id);
      if (m) item.querySelector(".pcm-dot").style.background = maColor(m);
    });

    watchColorPickerClose(el, "pcm-color");

    // arrastar uma pílula reordena a lista: a pílula muda de lugar na tela enquanto o mouse anda e, ao
    // soltar, a ordem nova é salva. Não começa dentro do editor (inputs, slider de opacidade, cor).
    let drag = null; // { item, startX, startY, active }
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const item = e.target.closest(".pcm-item");
      if (!item || e.target.closest(".pcm-pop")) return;
      drag = { item, startX: e.clientX, startY: e.clientY, active: false };
    });
    window.addEventListener("pointermove", (e) => {
      if (!drag) return;
      if (!drag.active) {
        if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < DRAG_THRESHOLD) return;
        drag.active = true;
        closePopovers();
        drag.item.classList.add("is-dragging");
        el.classList.add("pcm-reordering");
      }
      e.preventDefault();
      // pílula sob o mouse: em linha (as pílulas quebram linha), compara pela metade horizontal da que está
      // embaixo; na lista vertical (menu "Indicadores"), pela metade vertical
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest(".pcm-item");
      if (!over || over === drag.item || over.parentElement !== el) return;
      const r = over.getBoundingClientRect();
      const vertical = getComputedStyle(el).flexDirection === "column";
      const after = vertical ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2;
      const ref = after ? over.nextElementSibling : over; // nunca null: o "+ Adicionar" vem depois
      if (ref !== drag.item) el.insertBefore(drag.item, ref);
    });
    const swallowClick = (ev) => ev.stopPropagation();
    window.addEventListener("pointerup", () => {
      if (!drag) return;
      const { item, active } = drag;
      drag = null;
      if (!active) return; // foi clique: segue o tratamento normal
      item.classList.remove("is-dragging");
      el.classList.remove("pcm-reordering");
      // o clique que o navegador pode disparar ao soltar não deve abrir o editor nem ocultar/remover
      // (se ele não vier, o bloqueio sai logo depois e não engole o próximo clique)
      el.addEventListener("click", swallowClick, { capture: true, once: true });
      setTimeout(() => el.removeEventListener("click", swallowClick, { capture: true }), 0);
      const ids = [...el.querySelectorAll(".pcm-item")].map((x) => x.dataset.id);
      const next = reorderByIds(list, ids);
      if (next.some((m, i) => m !== list[i])) {
        list = next;
        save();
        onChange();
      }
    });

    // clique fora ou Esc fecha o painel de edição
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".pcm-edit, .pcm-pop, .pcm-add-wrap")) closePopovers();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closePopovers();
    });

    // tipo, período e desvios: ao confirmar (Enter/sair do campo)
    el.addEventListener("change", (e) => {
      const item = e.target.closest(".pcm-item");
      const id = item?.dataset.id;
      if (!id) return;
      if (e.target.classList.contains("pcm-type")) update(id, { type: e.target.value });
      if (e.target.classList.contains("pcm-interval")) {
        const interval = normalizeFixedInterval(e.target.value);
        update(id, { interval });
        item.querySelector(".pcm-check")?.toggleAttribute("hidden", !interval);
      }
      if (e.target.classList.contains("pcm-smooth")) update(id, { smooth: e.target.checked });
      if (e.target.classList.contains("pcm-period")) {
        const period = clampPeriod(e.target.value);
        e.target.value = period;
        update(id, { period });
      }
      if (e.target.classList.contains("pcm-mult")) {
        const mult = clampMult(e.target.value);
        e.target.value = mult;
        update(id, { mult });
      }
      // o nome da pílula acompanha tipo/período/desvios/intervalo fixo
      const m = list.find((x) => x.id === id);
      if (m) item.querySelector(".pcm-name").textContent = indicatorLabel(m);
    });
  }

  return { get, mount, rerender: render };
}

// lista do botão "Indicadores" do cabeçalho (preço). Lê a chave antiga de quando só havia médias móveis.
const priceList = createIndicatorList({
  kinds: ["ma", "bb"],
  storageKey: STORAGE_KEY,
  legacy: () => readJson(LEGACY_MA_KEY),
  legacyKey: LEGACY_MA_KEY,
  allVisibleKey: ALL_VISIBLE_KEY,
});

// médias móveis do volume (configurações do painel de Volume). Sem lista salva, herda as que estavam
// junto dos indicadores do preço.
const volumeList = createIndicatorList({
  kinds: ["vma"],
  storageKey: VOLUME_STORAGE_KEY,
  legacy: () => readJson(STORAGE_KEY)?.filter((m) => m?.kind === "vma") ?? null,
  addLabel: "+ Média móvel",
});

/** indicadores do preço (médias móveis e Bollinger), inclusive os ocultos */
export const getIndicators = () => priceList.get();

/** médias móveis do volume, inclusive as ocultas */
export const getVolumeAverages = () => volumeList.get();

/**
 * Intervalos fixos que o ativo aberto tem (null = todos os de FIXED_MA_INTERVALS). Os outros ficam desativados no
 * editor; uma média salva com um deles continua salva e, neste ativo, é desenhada no intervalo do gráfico.
 */
export function setFixedIntervalChoices(allowed) {
  const next = allowed ? FIXED_MA_INTERVALS.filter((i) => allowed.includes(i)) : null;
  if (JSON.stringify(next) === JSON.stringify(fixedChoices)) return;
  fixedChoices = next;
  priceList.rerender();
}

/** Liga a lista do botão "Indicadores" ao elemento. handlers.onChange() é chamado a cada mudança. */
export function initIndicatorControls(container, handlers = {}) {
  priceList.mount(container, handlers.onChange);
}

/** Liga a lista das médias do volume (configurações do painel de Volume). */
export function initVolumeAverageControls(container, handlers = {}) {
  volumeList.mount(container, handlers.onChange);
}
