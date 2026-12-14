// Barra de ferramentas de desenho (sobre o gráfico). Arrastável pela alça; a posição fica salva.
import { TOOLS } from "./drawings.js";

const POSITION_KEY = "price-chart-draw-toolbar";

const dot = (x, y) => `<circle cx="${x}" cy="${y}" r="2.5"/>`;
const ICONS = {
  trend: `<path d="M9.8 18.2 18.2 9.8"/>${dot(8, 20)}${dot(20, 8)}`,
  ray: `<path d="M8.8 19.2 13.2 14.8M16.8 11.2 24 4"/>${dot(7, 21)}${dot(15, 13)}`,
  hline: `<path d="M4 14h7.5M16.5 14H24"/>${dot(14, 14)}`,
  rect: `<path d="M9.5 7h9M21 9.5v9M18.5 21h-9M7 18.5v-9"/>${dot(7, 7)}${dot(21, 7)}${dot(21, 21)}${dot(7, 21)}`,
  channel: `<path d="M4 16 9.2 10.8M12.8 7.2 16 4M12 24l3.2-3.2M18.8 17.2 24 12"/>${dot(11, 9)}${dot(17, 19)}`,
  fib: `<path d="M4 6h20M4 12h20M4 17h20M4 23h13.5"/>${dot(20, 23)}`,
  measure: `<path d="M4.5 18.5 18.5 4.5l5 5-14 14zM9 14l2 2M12 11l3 3M15 8l2 2"/>`,
  // posições: alvo, entrada e stop (com a letra L ou S entre eles)
  long: `<path d="M4 5h20M4 23h20M4 14h5M19 14h5M12 10v8h4"/>${dot(4, 14)}`,
  short: `<path d="M4 5h20M4 23h20M4 14h5M19 14h5M16.5 10.8c-.4-.6-1.2-.9-2.2-.9-1.4 0-2.3.6-2.3 1.6 0 2.4 4.7 1.4 4.7 3.9 0 1.1-1 1.8-2.5 1.8-1.1 0-2-.4-2.4-1.1"/>${dot(4, 14)}`,
  path: `<path d="M6.7 17.3 10 11.8M13.2 11.6l3 4.8M19.3 16.7 25 8M20.5 8.5 25 8l.8 4.4"/>${dot(5.4, 19.5)}${dot(11.6, 9.4)}${dot(17.8, 18.6)}`,
  // preço médio das ordens: as duas pontas do período, as ordens (bolinhas) e a linha da média entre elas
  orderavg: `<path d="M5 4v20M23 4v20M8 14h12"/>${dot(11, 8.5)}${dot(17, 19.5)}${dot(14, 14)}`,
};

const UNDO_SVG = '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>';
const REDO_SVG = '<svg viewBox="0 0 24 24" width="20" height="20"><path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></svg>';

const GEAR_SVG = '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-2.8 1.17V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-2.9-1.08l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 3.2 14H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.18-2.8l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 10 3.2V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 2.8 1.18l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 20.8 10H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/><circle cx="12" cy="12" r="3"/></svg>';

const TRASH_SVG = '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5.5M14 11v5.5"/></svg>';

const EYE_SVG = (on) =>
  `<svg class="lwc-draw-eye-icon" viewBox="0 0 24 24" width="20" height="20">${
    on
      ? '<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>'
      : '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 19c-7 0-11-7-11-7a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 7 11 7a18.5 18.5 0 0 1-2.16 3.19"/><path d="M1 1l22 22"/>'
  }</svg>`;

/**
 * onSelect(tool): botão clicado (o mesmo de novo = desligar). onToggleVisible(): olho clicado.
 * onUndo() / onRedo(): botões ↶ ↷ clicados.
 * onSettings(): engrenagem clicada (configurações do desenho selecionado).
 * onDelete(): lixeira clicada (exclui o desenho selecionado).
 * Devolve { setActive(tool|null), setVisible(visible), setHistory({ canUndo, canRedo }), setConfigurable(on), setDeletable(on) }
 */
export function createDrawingToolbar(wrap, onSelect, onToggleVisible, { onUndo, onRedo, onSettings, onDelete } = {}) {
  const bar = document.createElement("div");
  bar.className = "lwc-draw-toolbar";
  bar.innerHTML =
    `<span class="lwc-draw-grip" title="Arraste para mover · Del apaga o desenho selecionado · Esc cancela · Ctrl+C copia · Ctrl+V cola · Ctrl+Z desfaz · Ctrl+Y refaz"></span>` +
    `<button type="button" class="lwc-draw-eye" aria-pressed="false"></button>` +
    `<button type="button" class="lwc-draw-undo" title="Desfazer (Ctrl+Z)" aria-label="Desfazer" disabled>${UNDO_SVG}</button>` +
    `<button type="button" class="lwc-draw-redo" title="Refazer (Ctrl+Y)" aria-label="Refazer" disabled>${REDO_SVG}</button>` +
    `<button type="button" class="lwc-draw-settings" aria-label="Configurações do desenho" disabled>${GEAR_SVG}</button>` +
    `<button type="button" class="lwc-draw-delete" aria-label="Excluir desenho" disabled>${TRASH_SVG}</button>` +
    `<span class="lwc-draw-sep" aria-hidden="true"></span>` +
    Object.entries(TOOLS)
      .map(
        ([key, t]) =>
          `<button type="button" data-tool="${key}" title="${t.label}${t.hint ? ` (${t.hint})` : ""}" aria-label="${t.label}" aria-pressed="false">` +
          `<svg viewBox="0 0 28 28" width="24" height="24">${ICONS[key]}</svg></button>`
      )
      .join("");
  wrap.append(bar);

  let active = null;
  bar.addEventListener("click", (e) => {
    if (e.target.closest(".lwc-draw-eye")) return onToggleVisible?.();
    if (e.target.closest(".lwc-draw-undo")) return onUndo?.();
    if (e.target.closest(".lwc-draw-redo")) return onRedo?.();
    if (e.target.closest(".lwc-draw-settings")) return onSettings?.();
    if (e.target.closest(".lwc-draw-delete")) return onDelete?.();
    const btn = e.target.closest("button[data-tool]");
    if (btn) onSelect(btn.dataset.tool === active ? null : btn.dataset.tool);
  });

  // posição salva (relativa à área do gráfico), ajustada para não sair dela
  function place(left, top) {
    const maxLeft = Math.max(0, wrap.clientWidth - bar.offsetWidth);
    const maxTop = Math.max(0, wrap.clientHeight - bar.offsetHeight);
    bar.style.left = `${Math.min(Math.max(0, left), maxLeft)}px`;
    bar.style.top = `${Math.min(Math.max(0, top), maxTop)}px`;
  }
  try {
    const pos = JSON.parse(localStorage.getItem(POSITION_KEY) || "null");
    if (Number.isFinite(pos?.left) && Number.isFinite(pos?.top)) requestAnimationFrame(() => place(pos.left, pos.top));
  } catch {
    // sem posição salva: fica no lugar padrão (CSS)
  }

  const grip = bar.querySelector(".lwc-draw-grip");
  grip.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const startX = e.clientX - bar.offsetLeft;
    const startY = e.clientY - bar.offsetTop;
    grip.setPointerCapture(e.pointerId);
    const move = (ev) => place(ev.clientX - startX, ev.clientY - startY);
    const up = () => {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      try {
        localStorage.setItem(POSITION_KEY, JSON.stringify({ left: bar.offsetLeft, top: bar.offsetTop }));
      } catch {
        // sem armazenamento: a posição vale só até recarregar
      }
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
  });

  const eye = bar.querySelector(".lwc-draw-eye");
  const undoBtn = bar.querySelector(".lwc-draw-undo");
  const redoBtn = bar.querySelector(".lwc-draw-redo");
  const settingsBtn = bar.querySelector(".lwc-draw-settings");
  const deleteBtn = bar.querySelector(".lwc-draw-delete");
  // engrenagem: só com um desenho configurável selecionado
  const setConfigurable = (on) => {
    settingsBtn.disabled = !on;
    settingsBtn.title = on ? "Configurações do desenho" : "Configurações do desenho (selecione um desenho)";
  };
  setConfigurable(false);
  // lixeira: só com um desenho selecionado
  const setDeletable = (on) => {
    deleteBtn.disabled = !on;
    deleteBtn.title = on ? "Excluir desenho (Del)" : "Excluir desenho (selecione um desenho)";
  };
  setDeletable(false);

  return {
    setConfigurable,
    setDeletable,
    setVisible(visible) {
      eye.innerHTML = EYE_SVG(visible);
      eye.title = visible ? "Ocultar todos os desenhos" : "Exibir os desenhos";
      eye.setAttribute("aria-label", eye.title);
      eye.setAttribute("aria-pressed", String(!visible));
      eye.classList.toggle("is-off", !visible);
    },
    setHistory({ canUndo, canRedo }) {
      undoBtn.disabled = !canUndo;
      redoBtn.disabled = !canRedo;
    },
    setActive(tool) {
      active = tool;
      for (const btn of bar.querySelectorAll("button[data-tool]")) {
        const on = btn.dataset.tool === tool;
        btn.classList.toggle("is-active", on);
        btn.setAttribute("aria-pressed", String(on));
      }
    },
  };
}
