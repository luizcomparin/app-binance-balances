// Controles do replay: o menu do botão "Replay" (onde começar), a barra (voltar, play, avançar, velocidade, sair) e os
// atalhos do teclado. Só DOM: as ações vêm de PriceChartPanel.js e as regras, de replay.js.
import { keepPopInWindow } from "./popPlacement.js";
import { REPLAY_DEFAULT_SPEED, REPLAY_SPEEDS } from "./replay.js";

const $ = (id) => document.getElementById(id);
const speedLabel = (v) => (v < 1 ? `1 vela a cada ${1 / v} s` : `${v} vela${v > 1 ? "s" : ""}/s`);
// menus abertos e campos: o teclado é deles
const OPEN_POPS = [".pc-pop", ".pcm-pop", ".fp-settings", ".asset-picker"].map((s) => `#price-chart-panel ${s}:not([hidden])`).join(", ");
const FIELDS = "input, textarea, select, [contenteditable]";

/**
 * handlers: {
 *   onPick(), onDate(texto do campo), onRandom(),          // onde começar (ou recomeçar)
 *   onStep(+1 | -1), onTogglePlay(), onSpeed(velas/s), onExit(),
 *   isActive(): replay em andamento com a aba na tela,
 *   isChartBusy(): o Esc é do gráfico (ferramenta de desenho, régua, escolha de vela),
 * }
 * Devolve { update(estado | null), message(texto), setBusy(bool) }; estado = { date, playing, atStart, atEnd, ready }
 */
export function initReplayBar(handlers) {
  const btn = $("price-chart-replay-btn");
  const pop = $("price-chart-replay-pop");
  const dateInput = $("price-chart-replay-date-input");
  const speed = $("price-chart-replay-speed");
  const place = keepPopInWindow(pop);

  function setOpen(open) {
    pop.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    if (open) dateInput.max = new Date().toISOString().slice(0, 10);
    place();
  }
  btn.addEventListener("click", () => setOpen(pop.hidden));
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#price-chart-replay-wrap")) setOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") setOpen(false);
  });

  $("price-chart-replay-pick").addEventListener("click", () => {
    setOpen(false);
    handlers.onPick();
  });
  for (const id of ["price-chart-replay-random", "price-chart-replay-again"]) {
    $(id).addEventListener("click", () => {
      setOpen(false);
      handlers.onRandom();
    });
  }
  $("price-chart-replay-form").addEventListener("submit", (e) => {
    e.preventDefault();
    setOpen(false);
    handlers.onDate(dateInput.value);
  });

  speed.innerHTML = REPLAY_SPEEDS.map((v) => `<option value="${v}">${speedLabel(v)}</option>`).join("");
  speed.value = String(REPLAY_DEFAULT_SPEED);
  speed.addEventListener("change", () => {
    handlers.onSpeed(Number(speed.value));
    speed.blur(); // as setas voltam a ser do replay
  });
  $("price-chart-replay-back").addEventListener("click", () => handlers.onStep(-1));
  $("price-chart-replay-next").addEventListener("click", () => handlers.onStep(1));
  $("price-chart-replay-play").addEventListener("click", () => handlers.onTogglePlay());
  $("price-chart-replay-exit").addEventListener("click", () => handlers.onExit());

  // Captura: roda antes dos outros Esc da página, quando ainda dá para ver se há um menu ou desenho para fechar
  window.addEventListener(
    "keydown",
    (e) => {
      if (!handlers.isActive() || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      // só com o foco na página ou no painel do gráfico (não numa janela como a de Configurações)
      if (e.target !== document.body && !e.target.closest?.("#price-chart-panel")) return;
      if ([...document.querySelectorAll(".modal")].some((m) => m.getClientRects().length)) return;
      if (e.target.closest?.(FIELDS) || document.querySelector(OPEN_POPS)) return;
      if (e.key === "Escape") {
        if (!handlers.isChartBusy() && !e.repeat) handlers.onExit();
        return;
      }
      const action = {
        " ": () => !e.repeat && handlers.onTogglePlay(),
        ArrowRight: () => handlers.onStep(1),
        ArrowLeft: () => handlers.onStep(-1),
      }[e.key];
      if (!action) return;
      e.preventDefault(); // o espaço rolaria a página ou clicaria no botão com foco
      action();
    },
    true
  );

  return {
    update(s) {
      $("price-chart-panel").classList.toggle("is-replay", !!s);
      $("price-chart-replay-bar").hidden = !s;
      btn.classList.toggle("active", !!s);
      if (!s) return;
      $("price-chart-replay-date").textContent = s.date;
      const play = $("price-chart-replay-play");
      play.textContent = s.playing ? "❚❚ Pausar" : "▶ Reproduzir";
      play.setAttribute("aria-pressed", String(s.playing));
      play.disabled = !s.ready || s.atEnd;
      $("price-chart-replay-next").disabled = !s.ready || s.atEnd;
      $("price-chart-replay-back").disabled = !s.ready || s.atStart;
      $("price-chart-replay-end").hidden = !s.atEnd;
    },
    /** aviso abaixo da barra de controles ("" = tira) */
    message(text) {
      const el = $("price-chart-replay-msg");
      el.textContent = text || "";
      el.hidden = !text;
    },
    setBusy(busy) {
      btn.disabled = busy;
      for (const id of ["price-chart-replay-again", "price-chart-replay-exit"]) $(id).disabled = busy;
    },
  };
}
