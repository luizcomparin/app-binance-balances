// Diálogo de configurações do desenho selecionado (botão da barra de desenhos ou duplo clique no desenho).
// Os campos vêm de chart/drawingStyles.js e o desenho muda enquanto se edita. Ok, Enter ou clicar fora
// confirmam (um passo do Ctrl+Z); Cancelar, ✕ ou Esc voltam ao que era. O menu "Estilo" aplica e gerencia os
// estilos salvos (drawingStyleLibrary.js), que são gravados na hora, mesmo se a edição for cancelada.
import { escapeHtml } from "../../core/dom.js";
import { DRAWING_STYLES, sameStyle } from "./chart/drawingStyles.js";
import { formatLevel, parseLevel } from "./chart/fibonacci.js";
import { addStyle, readLibrary, removeStyle, setDefaultStyle, updateStyle } from "./drawingStyleLibrary.js";
import { fieldBuilders, mountKeyedForm } from "./paneSettings.js";
import { FACTORY_NAME } from "./uniqueName.js";

const MARGIN = 12; // px entre o diálogo e as bordas da janela

function levelsHtml(levels) {
  return `<div class="ds-levels">${levels
    .map(
      (l, i) => `<div class="ds-level">
        <input type="checkbox" data-level="${i}" data-prop="on"${l.on ? " checked" : ""} aria-label="Mostrar o nível" title="Mostrar este nível" />
        <input type="text" inputmode="decimal" data-level="${i}" data-prop="value" value="${formatLevel(l.value)}" aria-label="Valor do nível" title="Valor do nível. Acima de 1 ou abaixo de 0 = projeção" autocomplete="off" />
        <input type="color" class="pcm-color" data-level="${i}" data-prop="color" value="${l.color}" aria-label="Cor do nível" title="Cor do nível (clique de novo para fechar)" />
      </div>`
    )
    .join("")}</div>`;
}

function fieldsHtml(fields, style) {
  const build = fieldBuilders(style);
  const row = (f, control, cls = "") => `<label class="pcm-field${cls}"><span>${f.label}</span>${control}</label>`;
  const html = {
    section: (f) => `<span class="fps-section">${f.label}</span>`,
    levels: (f) => levelsHtml(style[f.k]),
    check: (f) => build.check(f.k, f.label, f.title),
    color: (f) => row(f, build.color(f.k, f.title), " ds-color"),
    range: (f) => build.range(f.k, f.label),
    select: (f) => row(f, build.select(f.k, f.options, f.title)),
    num: (f) =>
      row(f, `<input type="number" data-k="${f.k}" min="${f.min}" max="${f.max}" step="${f.step}" value="${style[f.k]}" title="${f.title}" />`),
    text: (f) =>
      row(f, `<input type="text" data-k="${f.k}" data-live maxlength="${f.max}" value="${escapeHtml(style[f.k])}" title="${f.title}" placeholder="Sem texto" autocomplete="off" />`, " ds-text"),
  };
  return fields.map((f) => html[f.kind](f)).join("");
}

/**
 * wrap: área do gráfico (para posicionar).
 * Devolve { open(edit), commit(), selectionChanged(id), isOpen() }; edit vem de drawings.editStyle():
 * { id, type, label, x, style, set(style), commit(), cancel() }
 */
export function createDrawingSettings(wrap) {
  let edit = null;
  let def = null;
  let style = null;

  const root = document.createElement("div");
  root.className = "ds-dialog";
  root.hidden = true;
  root.tabIndex = -1; // clicar numa área vazia mantém o foco aqui
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-labelledby", "drawing-settings-title");
  root.innerHTML = `
    <div class="ds-head"><span id="drawing-settings-title"></span><button type="button" data-act="cancel" title="Cancelar (Esc)" aria-label="Cancelar">✕</button></div>
    <div class="ds-body"></div>
    <div class="ds-foot">
      <div class="ds-styles">
        <button type="button" class="pc-btn" data-act="menu" aria-haspopup="true" aria-expanded="false"><span class="ds-style-name"></span><span class="pc-caret" aria-hidden="true">▾</span></button>
        <div class="ds-menu" hidden>
          <span class="pc-label">Estilos salvos</span>
          <ul class="pc-tpl-list"></ul>
          <button type="button" class="pc-btn" data-act="new">+ Salvar como novo estilo</button>
          <p class="pc-tpl-hint">Valem para todas as moedas e todos os layouts. ★ = usado nos próximos desenhos.</p>
        </div>
      </div>
      <button type="button" class="pc-btn" data-act="cancel">Cancelar</button>
      <button type="button" class="pc-btn pc-btn-accent" data-act="ok">Ok</button>
    </div>`;
  document.body.append(root);
  const $ = (sel) => root.querySelector(sel);
  const menu = $(".ds-menu");

  function renderStyles() {
    const { defaultId, list } = readLibrary()[edit.type];
    const items = [{ id: "", name: FACTORY_NAME, style: def.defaults, fixed: true }, ...list];
    const current = items.find((s) => sameStyle(s.style, style));
    const name = current?.name ?? "Personalizado";
    $(".ds-style-name").textContent = `Estilo: ${name}`;
    $('[data-act="menu"]').title = `Estilo: ${name}`;
    menu.querySelector("ul").innerHTML = items
      .map((s) => {
        const star = s.id === (defaultId ?? "");
        const btn = (act, icon, title, cls = "pc-tpl-tool") =>
          `<button type="button" class="${cls}" data-act="${act}" data-id="${s.id}" title="${title}" aria-label="${title}">${icon}</button>`;
        return `<li class="pc-tpl-item${s === current ? " active" : ""}">
          <button type="button" class="pc-tpl-apply" data-act="apply" data-id="${s.id}" title="Aplicar a este desenho">
            <span class="pc-tpl-check" aria-hidden="true">${s === current ? "✓" : ""}</span>
            <span class="pc-tpl-name">${escapeHtml(s.name)}</span>
          </button>
          ${btn("default", star ? "★" : "☆", star ? "Usado nos próximos desenhos" : "Usar nos próximos desenhos", `pc-tpl-pin${star ? " on" : ""}`)}
          ${s.fixed ? "" : btn("overwrite", "⟳", "Regravar com as configurações atuais") + btn("rename", "✎", "Renomear") + btn("delete", "✕", "Excluir")}
        </li>`;
      })
      .join("");
  }

  function setMenu(open) {
    menu.hidden = !open;
    $('[data-act="menu"]').setAttribute("aria-expanded", String(open));
  }

  function apply(next) {
    style = def.normalize(next);
    edit.set(style);
    renderStyles();
    return style;
  }

  // formulário novo a cada estilo aplicado (mountKeyedForm liga os eventos no elemento)
  function renderForm() {
    const form = document.createElement("div");
    form.className = "price-chart-mas ds-form";
    mountKeyedForm(form, fieldsHtml(def.fields, style), (changes) => apply({ ...style, ...changes }));
    const setLevel = (el, value) => {
      const levels = style.levels.map((l, i) => (i === Number(el.dataset.level) ? { ...l, [el.dataset.prop]: value } : l));
      return apply({ ...style, levels }).levels[el.dataset.level];
    };
    form.addEventListener("input", (e) => {
      if (e.target.dataset.prop === "color") setLevel(e.target, e.target.value);
      // texto livre: o desenho muda a cada tecla (o change de mountKeyedForm aplica de novo ao sair do campo)
      else if ("live" in e.target.dataset) apply({ ...style, [e.target.dataset.k]: e.target.value });
    });
    form.addEventListener("change", (e) => {
      const { prop, level } = e.target.dataset;
      if (prop === "on") setLevel(e.target, e.target.checked);
      else if (prop === "value") {
        // texto inválido volta ao valor anterior
        const value = parseLevel(e.target.value) ?? style.levels[level].value;
        e.target.value = formatLevel(setLevel(e.target, value).value);
      }
    });
    $(".ds-body").replaceChildren(form);
  }

  function place(left, top) {
    const max = (size, own) => Math.max(MARGIN, size - own - MARGIN);
    const bottom = window.innerHeight - (document.getElementById("statusbar")?.offsetHeight ?? 0); // não cobre a barra de status
    root.style.left = `${Math.min(Math.max(MARGIN, left), max(window.innerWidth, root.offsetWidth))}px`;
    root.style.top = `${Math.min(Math.max(MARGIN, top), max(bottom, root.offsetHeight))}px`;
  }

  function finish(how) {
    if (!edit) return;
    // campo de texto ainda em edição: o blur dispara o change dele antes de confirmar
    if (how === "commit" && root.contains(document.activeElement)) document.activeElement.blur();
    const done = edit;
    edit = null;
    root.hidden = true;
    setMenu(false);
    done[how]();
  }

  function open(next) {
    if (!next) return;
    finish("commit");
    edit = next;
    def = DRAWING_STYLES[edit.type];
    style = def.normalize(edit.style);
    $("#drawing-settings-title").textContent = edit.label;
    renderForm();
    renderStyles();
    root.hidden = false;
    // do lado do gráfico oposto ao desenho, para não cobri-lo
    const r = wrap.getBoundingClientRect();
    place(edit.x > r.width / 2 ? r.left + MARGIN : r.right - root.offsetWidth - 80, r.top + 80);
    root.focus({ preventScroll: true });
  }

  const actions = {
    ok: () => finish("commit"),
    cancel: () => finish("cancel"),
    menu: () => setMenu(menu.hidden),
    new() {
      const name = prompt("Nome do novo estilo:");
      if (name?.trim()) addStyle(edit.type, name, style);
    },
    apply(s) {
      apply(s ? s.style : def.defaults);
      renderForm();
      setMenu(false);
    },
    default: (s) => setDefaultStyle(edit.type, s?.id ?? null),
    overwrite(s) {
      if (confirm(`Regravar o estilo "${s.name}" com as configurações atuais?`)) updateStyle(edit.type, s.id, { style });
    },
    rename(s) {
      const name = prompt("Novo nome do estilo:", s.name);
      if (name?.trim()) updateStyle(edit.type, s.id, { name });
    },
    delete(s) {
      if (confirm(`Excluir o estilo "${s.name}"? Os desenhos já feitos não mudam.`)) removeStyle(edit.type, s.id);
    },
  };

  root.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-act]");
    if (!btn) {
      if (!e.target.closest(".ds-styles")) setMenu(false);
      return;
    }
    const { act, id } = btn.dataset;
    const saved = id ? readLibrary()[edit.type].list.find((s) => s.id === id) : null;
    if (!id || saved) actions[act](saved); // com id e sem estilo: excluído em outra aba, só atualiza a lista
    if (edit) renderStyles();
  });

  // clicar fora confirma, antes de o gráfico receber o clique (o botão da barra abre e fecha sozinho)
  window.addEventListener(
    "pointerdown",
    (e) => {
      if (edit && !root.contains(e.target) && !e.target.closest?.(".lwc-draw-settings")) finish("commit");
    },
    true
  );

  // com o diálogo aberto, as teclas são dele: Del, Ctrl+Z e Esc não chegam aos desenhos nem aos outros menus
  window.addEventListener(
    "keydown",
    (e) => {
      if (!edit) return;
      e.stopPropagation();
      if (e.key === "Escape") {
        if (menu.hidden) finish("cancel");
        else setMenu(false);
      } else if (e.key === "Enter" && !e.target.closest?.("button, select, input[type=color]")) {
        e.preventDefault();
        finish("commit");
      }
    },
    true
  );

  // arrastar pelo título
  $(".ds-head").addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest("button")) return;
    const head = e.currentTarget;
    const dx = e.clientX - root.offsetLeft;
    const dy = e.clientY - root.offsetTop;
    head.setPointerCapture(e.pointerId);
    const move = (ev) => place(ev.clientX - dx, ev.clientY - dy);
    head.addEventListener("pointermove", move);
    head.addEventListener("lostpointercapture", () => head.removeEventListener("pointermove", move), { once: true });
  });

  return {
    open,
    commit: () => finish("commit"),
    isOpen: () => !!edit,
    /** o desenho em edição deixou de estar selecionado (trocou de moeda, por exemplo): cancela */
    selectionChanged(id) {
      if (edit && edit.id !== id) finish("cancel");
    },
  };
}
