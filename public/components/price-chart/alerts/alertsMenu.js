// Janela "Alertas (x)" da barra do gráfico: criar, editar, pausar e excluir alertas, e os últimos disparos. Quem vigia e
// notifica é o server (server/alerts/engine.js); aqui só entra o estado que ele manda (ALERTS_UPDATED). As linhas dos
// alertas no gráfico (chart/alertLines.js) chamam openEdit e move; o atalho Alt+A e o clique no gráfico, openNew.
import { fetchAlerts, sendAlert } from "../../../api/binance.js";
import { escapeHtml } from "../../../core/dom.js";
import { ALERTS_UPDATED, CHART_ASSET_CHANGED, emit, on } from "../../../core/events.js";
import { formatDateTime, formatPrice } from "../../../core/format.js";
import { VIEW_ACCOUNT_LABELS, viewAccount } from "../../../core/viewAccount.js";
import { pairLabel } from "../chartQuote.js";
import { assetLabel, isYahooAsset } from "../yahooAsset.js";
import { ALERT_LINE_STYLES, ALERT_LINE_WIDTHS, normalizeAlertLineStyle } from "../chart/alertLines.js";
import { alertBody, alertInput, alertStatus, INDICATOR_FIELDS, sideWarning, suggestedInterval, suggestedTarget, YAHOO_ALERT_KINDS, yahooAlertNote } from "./alertForm.js";

const $ = (id) => document.getElementById(`price-chart-alerts-${id}`);

/**
 * getAsset(): moeda do gráfico ou null; getPrice(): preço de agora dela ou null (no replay, null);
 * getInterval(): tempo gráfico aberto (sugestão do alerta de indicador);
 * pickPrice(onEnd): escolha de um preço com um clique no gráfico (false = não começou);
 * onLineStyle({ width, style }): estilo das linhas dos alertas no gráfico (chamado já no início, com o salvo).
 * Devolve { openNew(price), openEdit(id), move(id, price) }
 */
const LINE_STYLE_KEY = "alertLineStyle"; // global: fora dos layouts, como os estilos de desenho

function readLineStyle() {
  try {
    return normalizeAlertLineStyle(JSON.parse(localStorage.getItem(LINE_STYLE_KEY) || "null"));
  } catch {
    return normalizeAlertLineStyle(null);
  }
}

export function initAlertsMenu({ getAsset, getPrice, getInterval = () => null, pickPrice, onLineStyle = () => {} }) {
  const btn = $("btn");
  const pop = $("pop");
  const form = $("form");
  const f = form.elements;
  let data = null; // estado do server; null = ainda não chegou
  let editing = null; // alerta em edição
  let busy = false;

  // ---- janela ----
  const isOpen = () => pop.open;
  function show() {
    pop.hidden = false;
    if (!pop.open) pop.showModal();
    refresh();
    if (yahooPriceOnly()) message(yahooAlertNote(getAsset()));
  }
  btn.addEventListener("click", () => {
    resetForm();
    message("");
    show();
  });
  pop.addEventListener("close", () => (pop.hidden = true)); // botão, Esc ou clique fora
  $("close").addEventListener("click", () => pop.close());
  // clique no fundo: o alvo é o próprio dialog, fora do retângulo dele
  pop.addEventListener("mousedown", (e) => {
    const r = pop.getBoundingClientRect();
    if (e.target === pop && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) pop.close();
  });

  function message(text, isError = false) {
    const el = $("msg");
    el.textContent = text;
    el.hidden = !text;
    el.classList.toggle("is-error", isError);
    if (text) el.scrollIntoView({ block: "nearest" });
  }

  function refresh() {
    fetchAlerts()
      .then((state) => emit(ALERTS_UPDATED, state))
      .catch((err) => message(`Não foi possível ler os alertas: ${err.message}`, true));
  }

  // uma ação por vez: o server responde com o estado novo
  async function act(request, success = "") {
    if (busy) return false;
    busy = true;
    pop.setAttribute("aria-busy", "true");
    message("");
    try {
      const state = await request();
      if (state.alerts) emit(ALERTS_UPDATED, state);
      message(success);
      return true;
    } catch (err) {
      message(err.message, true);
      refresh(); // a lista volta ao que vale no server
      return false;
    } finally {
      busy = false;
      pop.removeAttribute("aria-busy");
    }
  }

  // ---- formulário ----
  const formAsset = () => editing?.asset ?? getAsset();
  // ativo do Yahoo aberto no gráfico: só alerta de preço (o server lê as velas de 1 min do Yahoo a cada minuto, com o
  // pregão aberto); indicador e ordem executada são só das moedas da Binance. Editar os que já existem segue normal.
  const yahooPriceOnly = () => !editing && isYahooAsset(getAsset());

  function syncForm() {
    const priceOnly = yahooPriceOnly();
    for (const opt of f.kind.options) opt.disabled = priceOnly && !YAHOO_ALERT_KINDS.includes(opt.value);
    if (priceOnly && !YAHOO_ALERT_KINDS.includes(f.kind.value)) f.kind.value = "price";
    const kind = f.kind.value;
    for (const el of form.querySelectorAll("[data-kind]")) el.hidden = el.dataset.kind !== kind;
    syncIndicator();
    f.target.disabled = kind !== "price"; // campo escondido não pode barrar o envio
    f.kind.disabled = !!editing;
    $("cooldown").hidden = kind !== "price" || !f.repeat.checked;
    const asset = formAsset();
    $("target-label").textContent = `Preço${asset ? ` de ${pairLabel(asset)}` : ""}`;
    f.allAssets.disabled = !asset;
    f.allAssets.parentElement.lastChild.textContent = ` Todas as moedas${asset ? ` (desmarque para só ${assetLabel(asset)})` : ""}`;
    const account = VIEW_ACCOUNT_LABELS[editing?.account ?? viewAccount()];
    $("form-title").textContent = `${editing ? "Editar alerta" : priceOnly ? "Novo alerta de preço" : "Novo alerta"} · conta ${account}`;
    $("save").textContent = editing ? "Salvar e ligar" : "Criar alerta";
    $("cancel").hidden = !editing;
    syncSounds();
  }

  // só os parâmetros do indicador escolhido, desabilitados os outros (campo escondido não barra o envio)
  const DIRECTION_TEXT = {
    rsi: ["Cruzar acima do nível", "Cruzar abaixo do nível"],
    "price-ma": ["Preço cruzar a média para cima", "Preço cruzar a média para baixo"],
    "ma-cross": ["Rápida cruzar a lenta para cima", "Rápida cruzar a lenta para baixo"],
    "macd-signal": ["MACD cruzar o sinal para cima", "MACD cruzar o sinal para baixo"],
    "macd-zero": ["MACD cruzar o zero para cima", "MACD cruzar o zero para baixo"],
    bollinger: ["Preço sair acima da banda superior", "Preço sair abaixo da banda inferior"],
  };
  function syncIndicator() {
    const on = f.kind.value === "indicator";
    const ind = f.indicator.value;
    for (const el of form.querySelectorAll("[data-ind]")) {
      const shown = el.dataset.ind.split(" ").includes(ind);
      el.hidden = !shown;
      for (const input of el.matches("select, input") ? [el] : el.querySelectorAll("select, input")) input.disabled = !on || !shown;
    }
    const [up, down] = DIRECTION_TEXT[ind] ?? ["Para cima", "Para baixo"];
    f.indDirection.options[0].textContent = up;
    f.indDirection.options[1].textContent = down;
    $("ind-hint").textContent =
      "Conta também a vela em formação: avisa quando a condição passa a valer, no máximo uma vez por vela (se já vale agora, espera deixar de valer e voltar)." +
      (ind.startsWith("macd") ? " MACD 12/26/9, como no painel." : "");
  }

  function indicatorDefaults() {
    for (const [k, v] of Object.entries(INDICATOR_FIELDS[f.indicator.value])) f[k].value = v;
  }

  function syncSounds(selected = f.sound.value) {
    const list = data?.sounds[f.insistent.checked ? "insistent" : "short"] ?? [];
    f.sound.innerHTML = list.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.label)}</option>`).join("");
    f.sound.value = list.some((s) => s.id === selected) ? selected : (list[0]?.id ?? "");
  }

  function resetForm() {
    editing = null;
    form.reset();
    f.target.value = suggestedTarget(getPrice());
    f.interval.value = suggestedInterval(getInterval());
    indicatorDefaults();
    syncForm();
  }

  function startEdit(alert) {
    editing = alert;
    form.reset();
    const keys = alert.kind === "indicator" ? ["kind", "interval", "indicator", "note", ...Object.keys(INDICATOR_FIELDS[alert.indicator] ?? {})] : ["kind", "direction", "side", "target", "note", "cooldownMin"];
    for (const key of keys) if (key in alert) f[key].value = alert[key];
    if (alert.kind === "indicator") f.indDirection.value = alert.direction;
    f.repeat.checked = alert.repeat;
    f.insistent.checked = alert.insistent;
    f.allAssets.checked = alert.asset === null;
    syncForm();
    syncSounds(alert.sound);
    message("");
    pop.scrollTop = 0;
  }

  f.kind.addEventListener("change", () => {
    f.repeat.checked = f.kind.value !== "price"; // padrão de cada tipo
    syncForm();
  });
  f.indicator.addEventListener("change", () => {
    indicatorDefaults();
    syncForm();
  });
  f.repeat.addEventListener("change", syncForm);
  f.insistent.addEventListener("change", syncForm);
  $("cancel").addEventListener("click", () => {
    resetForm();
    message("");
  });
  // a janela fecha para o clique chegar ao gráfico e volta com o preço escolhido (o resto do formulário fica)
  $("pick").addEventListener("click", () => {
    pop.close();
    const started = pickPrice((price) => {
      if (price !== null) f.target.value = suggestedTarget(price);
      show();
      if (price !== null) f.target.focus();
    });
    if (!started) {
      show();
      message("O gráfico ainda não tem velas (ou está no replay): digite o preço.", true);
    }
  });
  $("test").addEventListener("click", () =>
    act(() => sendAlert("POST", "/test", { sound: f.sound.value, insistent: f.insistent.checked }), "Notificação enviada ao Windows.")
  );
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const asset = formAsset();
    if (yahooPriceOnly() && !YAHOO_ALERT_KINDS.includes(f.kind.value)) return message(yahooAlertNote(asset), true);
    if (!asset && f.kind.value !== "order") return message("Abra uma moeda no gráfico antes de criar o alerta.", true);
    const fields = Object.fromEntries(
      ["kind", "direction", "side", "target", "note", "cooldownMin", "sound", "interval", "indicator", "indDirection", "maType", "period", "level", "fast", "slow", "mult", "factor"].map((k) => [k, f[k].value]).concat(["allAssets", "repeat", "insistent"].map((k) => [k, f[k].checked]))
    );
    const body = alertBody(fields, asset);
    const target = editing;
    const ok = await act(() => (target ? sendAlert("PUT", `/${target.id}`, body) : sendAlert("POST", "", body)), target ? "Alerta salvo e ligado." : "Alerta criado.");
    if (ok) resetForm();
  });
  on(CHART_ASSET_CHANGED, () => {
    if (editing || !isOpen()) return;
    f.target.value = ""; // o preço digitado era da outra moeda
    syncForm();
  });

  // ---- listas ----
  const accountTag = (account) => `<span class="al-account">${escapeHtml(VIEW_ACCOUNT_LABELS[account] ?? account)}</span>`;
  const noteHtml = (note) => (note ? `<span class="al-note">${escapeHtml(note)}</span>` : "");

  function alertHtml(a) {
    const status = alertStatus(a, formatDateTime);
    return `
      <li class="al-item ${status.cls}" data-id="${escapeHtml(a.id)}">
        <div class="al-text">
          <b>${escapeHtml(a.label)}</b>
          ${noteHtml(a.note)}
          <span class="al-meta">${accountTag(a.account)}${a.insistent ? `<span title="Toca até você fechar">🔔</span>` : ""}${escapeHtml(status.text)}</span>
        </div>
        <button type="button" data-act="toggle">${a.active ? "Pausar" : "Ligar"}</button>
        <button type="button" data-act="edit" title="Editar" aria-label="Editar ${escapeHtml(a.label)}">✎</button>
        <button type="button" data-act="delete" title="Excluir" aria-label="Excluir ${escapeHtml(a.label)}">✕</button>
      </li>`;
  }

  const historyHtml = (h) => `
      <li class="al-item">
        <div class="al-text">
          <b>${escapeHtml(h.title)}</b>
          <span>${escapeHtml(h.text)}</span>
          ${noteHtml(h.note)}
          <span class="al-meta">${accountTag(h.account)}${formatDateTime(h.at)}${h.late ? " · avisado com atraso" : ""}</span>
        </div>
      </li>`;

  $("list").addEventListener("click", (e) => {
    const action = e.target.closest("button")?.dataset.act;
    const alert = data?.alerts.find((a) => a.id === e.target.closest("[data-id]")?.dataset.id);
    if (!action || !alert) return;
    if (action === "edit") return startEdit(alert);
    if (editing?.id === alert.id) resetForm();
    if (action === "toggle") act(() => sendAlert("POST", `/${alert.id}/active`, { active: !alert.active }));
    else act(() => sendAlert("DELETE", `/${alert.id}`));
  });
  $("muted").addEventListener("change", (e) => act(() => sendAlert("POST", "/muted", { muted: e.target.checked })));
  $("clear").addEventListener("click", () => act(() => sendAlert("DELETE", "/history")));

  on(ALERTS_UPDATED, (state) => {
    const first = !data;
    data = state;
    $("label").textContent = `Alertas (${state.activeCount})`;
    btn.classList.toggle("active", state.activeCount > 0);
    btn.classList.toggle("has-problem", state.problems.length > 0);
    $("problems").hidden = !state.problems.length;
    $("problems").innerHTML = state.problems.map((p) => `<li>${escapeHtml(p)}</li>`).join("");
    $("muted").checked = state.muted;
    $("list").innerHTML = state.alerts.map(alertHtml).join("") || `<li class="al-empty">Nenhum alerta ainda.</li>`;
    $("history").innerHTML = state.history.map(historyHtml).join("") || `<li class="al-empty">Nenhum disparo ainda.</li>`;
    $("clear").hidden = !state.history.length;
    if (first) syncSounds();
  });

  // estilo das linhas no gráfico: só no navegador (é aparência, não muda o alerta)
  const widthSelect = $("line-width");
  const styleSelect = $("line-style");
  widthSelect.innerHTML = ALERT_LINE_WIDTHS.map((w) => `<option value="${w}">${w} px</option>`).join("");
  styleSelect.innerHTML = Object.entries(ALERT_LINE_STYLES).map(([id, label]) => `<option value="${id}">${label}</option>`).join("");
  function applyLineStyle(style) {
    widthSelect.value = String(style.width);
    styleSelect.value = style.style;
    const preview = $("line-preview");
    preview.style.borderTopWidth = `${style.width}px`;
    preview.dataset.style = style.style;
    onLineStyle(style);
  }
  function changeLineStyle() {
    const style = normalizeAlertLineStyle({ width: Number(widthSelect.value), style: styleSelect.value });
    try {
      localStorage.setItem(LINE_STYLE_KEY, JSON.stringify(style));
    } catch {
      // sem armazenamento: vale até recarregar a página
    }
    applyLineStyle(style);
  }
  widthSelect.addEventListener("change", changeLineStyle);
  styleSelect.addEventListener("change", changeLineStyle);
  applyLineStyle(readLineStyle());

  // aviso rápido sob o botão (mover uma linha no gráfico, com a janela fechada)
  let flashTimer = null;
  function flash(text, isError = false) {
    const el = $("flash");
    el.textContent = text;
    el.classList.toggle("is-error", isError);
    el.hidden = false;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => (el.hidden = true), isError ? 8000 : 5000);
  }

  // o tempo real avisa as mudanças; com ele desligado, confere ao abrir a janela e ao voltar para a aba
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && refresh());
  syncForm();
  refresh();

  return {
    /** janela aberta num alerta de preço novo, no preço dado */
    openNew(price) {
      resetForm();
      if (price > 0) f.target.value = suggestedTarget(price);
      message("");
      show();
      f.target.focus();
    },
    openEdit(id) {
      const alert = data?.alerts.find((a) => a.id === id);
      if (!alert) return;
      show();
      startEdit(alert);
    },
    /** linha do gráfico solta em outro preço: grava (e liga de novo) com o resto igual */
    async move(id, price) {
      const alert = data?.alerts.find((a) => a.id === id);
      if (!alert) return;
      try {
        emit(ALERTS_UPDATED, await sendAlert("PUT", `/${id}`, alertInput(alert, price)));
        const warning = sideWarning(alert.direction, price, getPrice());
        flash(warning ? `Alerta movido para ${formatPrice(price)}. ${warning}` : `Alerta movido para ${formatPrice(price)}.`, !!warning);
      } catch (err) {
        flash(`O alerta não foi movido: ${err.message}`, true);
        refresh(); // a linha volta para onde o server diz
      }
    },
  };
}
