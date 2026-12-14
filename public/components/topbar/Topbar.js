// Topbar: botão "Atualizar" (recarrega tudo o que a tela mostra), botão "Limpar cache" (apaga o cache
// do server e recarrega a página, o que zera o cache da página), o "Atualizado há X min" e o interruptor
// "Ao vivo" (tempo real, core/live.js) e o interruptor "Negociação off" ⇄ "Negociável" (core/trading.js).
// Os botões (TopbarActions.html) aparecem duas vezes, no topo e na barra do rodapé (StatusBar.html): tudo aqui é
// achado pela classe e vale para as duas cópias.
import { on, BALANCES_UPDATED, LIVE_STATUS, REPLAY_CHANGED, TRADING_MODE_CHANGED } from "../../core/events.js";
import { isLiveEnabled, liveStatus, setLiveEnabled } from "../../core/live.js";
import { isTradingEnabled, refreshTradingStatus, setTradingEnabled, tradingStatus } from "../../core/trading.js";
import { createLiveTradingRule } from "../../core/liveTrading.js";
import { loadBalances } from "../balances/BalancesPanel.js";
import { loadOrders } from "../orders/OrdersPanel.js";
import { refreshExecutedOrders } from "../executed/ExecutedOrdersPanel.js";
import { refreshPriceChart, setReplayGuard } from "../price-chart/PriceChartPanel.js";
import { applyAccountTemplate } from "../price-chart/chartTemplates.js";
import { clearServerCache, fetchAccounts } from "../../api/binance.js";
import { setViewAccount, viewAccount } from "../../core/viewAccount.js";

const TICK_MS = 30 * 1000; // de quanto em quanto tempo o texto "há X min" é refeito

let lastUpdate = null; // ms da última carteira recebida com sucesso
let refreshing = null; // atualização em andamento (cliques repetidos esperam a mesma)

// para negociar, sempre ao vivo
const liveTrading = createLiveTradingRule({
  isLiveEnabled,
  setLiveEnabled,
  liveStatus,
  isTradingEnabled,
  setTradingEnabled,
  refreshTradingStatus,
  onDropped: () => {
    tradingDropped = true;
    renderTradingToggle(tradingStatus());
  },
});
let tradingDropped = false; // a negociação foi desligada porque a conexão caiu (o botão diz, até ligar de novo)

let inReplay = false; // replay do gráfico: Ao vivo e Negociação ficam desligados e travados até ele terminar
const REPLAY_TITLE = "Desligado durante o replay do gráfico. Volta a como estava ao sair do replay.";

const all = (selector) => [...document.querySelectorAll(selector)];
const onClick = (selector, fn) => all(selector).forEach((el) => el.addEventListener("click", fn));

export function initTopbar() {
  onClick(".refresh-all-btn", refreshAll);
  onClick(".clear-cache-btn", clearCacheAndReload);

  // a carteira chegou (boot, botão Atualizar ou recarga depois de salvar a chave)
  on(BALANCES_UPDATED, () => {
    lastUpdate = Date.now();
    renderLastUpdate();
  });
  setInterval(renderLastUpdate, TICK_MS);

  onClick(".live-toggle", toggleLive);
  on(LIVE_STATUS, (status) => {
    renderLiveToggle(status);
    renderLastUpdate();
    liveTrading.enforce();
  });
  renderLiveToggle(liveStatus());

  onClick(".trading-toggle", toggleTrading);
  on(TRADING_MODE_CHANGED, (s) => {
    if (s.enabled) tradingDropped = false;
    renderTradingToggle(s);
    liveTrading.enforce();
  });
  renderTradingToggle(tradingStatus());

  setReplayGuard({ suspend: liveTrading.suspend, resume: liveTrading.resume });
  on(REPLAY_CHANGED, (active) => {
    inReplay = active;
    renderLiveToggle(liveStatus());
    renderTradingToggle(tradingStatus());
  });

  initAccountSwitch();
}

// ---- Conta exibida: Acumulação (principal) | Trade (subconta) ----
// A disponibilidade vem do server (GET /accounts). Conta indisponível fica desabilitada com o motivo; se a conta
// exibida estiver indisponível, o botão dela fica em erro (os painéis mostram o erro do server).
async function initAccountSwitch() {
  const current = viewAccount();
  document.body.classList.toggle("view-trade", current === "trade");
  const buttons = all(".account-switch button[data-account]");
  for (const btn of buttons) {
    const active = btn.dataset.account === current;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", String(active));
    btn.disabled = !active; // até /accounts dizer se a outra conta está disponível
    btn.addEventListener("click", () => {
      if (btn.dataset.account === viewAccount()) return;
      // layout do gráfico fixado na conta de destino; false = a pessoa preferiu não descartar mudanças não salvas
      if (!applyAccountTemplate(btn.dataset.account)) return;
      try {
        setViewAccount(btn.dataset.account);
      } catch (err) {
        alert(`Não foi possível trocar de conta: ${err.message}`); // ex.: armazenamento do navegador bloqueado
      }
    });
  }
  let accounts;
  try {
    accounts = await fetchAccounts();
  } catch (err) {
    for (const box of all(".account-switch")) box.title = `Não foi possível ler as contas: ${err.message}`;
    return;
  }
  for (const btn of buttons) {
    const info = accounts.find((a) => a.id === btn.dataset.account);
    if (!info) {
      // resposta incompleta do server: o botão fica desabilitado com o motivo (nunca habilitado sem saber)
      btn.disabled = btn.dataset.account !== current;
      btn.classList.toggle("is-error", true);
      btn.title = `Conta ${btn.dataset.account} ausente na resposta do server (/accounts).`;
      continue;
    }
    const active = info.id === current;
    btn.disabled = !info.available && !active;
    btn.classList.toggle("is-error", active && !info.available);
    btn.title = info.available
      ? active
        ? `Mostrando a conta ${info.label}.`
        : `Mostrar a conta ${info.label} (recarrega a página).`
      : `Conta ${info.label} indisponível: ${info.reason}`;
  }
}

const ENV_LABELS = { testnet: "testnet", real: "conta real" };

// Negociação off (padrão) ⇄ Negociável. Ligar pede confirmação; desligar é imediato.
async function toggleTrading() {
  const s = tradingStatus();
  const enabling = !isTradingEnabled();
  if (enabling && liveTrading.isConnectionDown()) {
    alert("Para negociar, o app precisa estar ao vivo, e a conexão caiu. Espere o \"Ao vivo\" reconectar e tente de novo.");
    return;
  }
  if (enabling) {
    const env = ENV_LABELS[s.env] || s.env;
    const ok = confirm(
      `Ligar o modo Negociável (${env})?\n\n` +
        (s.env === "real" ? "ATENÇÃO: CONTA REAL. As ordens usam DINHEIRO DE VERDADE da subconta de negociação.\n\n" : "") +
        "A boleta de compra e venda aparece na parte de baixo da tela e o app passa a poder enviar ordens com a chave de negociação. " +
        "O modo desliga sozinho quando o server reinicia."
    );
    if (!ok) return;
  }
  for (const btn of all(".trading-toggle")) btn.disabled = true;
  try {
    await setTradingEnabled(enabling); // ligar liga o "Ao vivo" junto (liveTrading.enforce); desligar não mexe nele
  } catch (err) {
    alert(`Não foi possível ${enabling ? "ligar" : "desligar"} o modo Negociável: ${err.message}`);
  } finally {
    renderTradingToggle(tradingStatus());
  }
}

function renderTradingToggle(s) {
  for (const btn of all(".trading-toggle")) renderTradingButton(btn, s);
}

function renderTradingButton(btn, s) {
  const on = Boolean(s.enabled);
  const env = ENV_LABELS[s.env] || s.env || "";
  btn.setAttribute("aria-pressed", String(on));
  btn.classList.toggle("is-trading", on);
  btn.classList.toggle("is-real", on && s.env === "real");
  btn.querySelector(".refresh-label").textContent = on ? `Negociável${env ? ` (${env})` : ""}` : `Negociação off${tradingDropped ? " (conexão caiu)" : ""}`;
  btn.disabled = !on && (!s.configured || Boolean(s.error));
  if (on) btn.title = `Modo Negociável ligado (${env}): a boleta está aberta embaixo. Clique para voltar a Negociação off.`;
  else if (s.error) btn.title = `Negociação off. Negociação indisponível: ${s.error}`;
  else if (!s.configured) btn.title = "Negociação off. Para negociar, configure a chave de negociação (TRADING_* no .env; ver docs/funcionalidades/negociacao.md).";
  else btn.title = `Negociação off. Clique para ligar o modo Negociável (${env}).`;
  if (!on && tradingDropped) btn.title = `A conexão do "Ao vivo" caiu e a negociação foi desligada. ${btn.title}`;
  // (ligada por outra aba no meio do replay, continua podendo ser desligada aqui)
  if (inReplay && !on) {
    btn.disabled = true;
    btn.title = REPLAY_TITLE;
  }
  btn.classList.toggle("is-read-error", Boolean(s.readError));
  if (s.readError) btn.title = `${s.readError}. Estado mostrado: o último conhecido (${on ? "Negociável" : "Negociação off"}); recarregue a página.`;
}

// Ligar é imediato; desligar desliga a negociação antes (se ela não desligar, o "Ao vivo" continua ligado)
async function toggleLive() {
  if (!isLiveEnabled()) return setLiveEnabled(true);
  for (const btn of all(".live-toggle")) btn.disabled = true;
  try {
    await liveTrading.turnLiveOff();
  } catch (err) {
    alert(`O "Ao vivo" continua ligado porque não foi possível desligar a negociação: ${err.message}`);
  } finally {
    for (const btn of all(".live-toggle")) btn.disabled = false;
  }
}

const LIVE_TITLES = {
  live: "Ao vivo: preços, P&L e a vela do gráfico se atualizam sozinhos. Clique para desligar (a negociação desliga junto).",
  connecting: "Conectando ao tempo real... Clique para desligar.",
  reconnecting: "Conexão do tempo real caiu, reconectando... Clique para desligar.",
  idle: "Tempo real ligado, esperando a carteira carregar. Clique para desligar.",
  paused: "Tempo real pausado enquanto a aba do navegador está escondida.",
  off: "Tempo real desligado: os dados só mudam no Atualizar. Clique para ligar.",
};

function renderLiveToggle(status) {
  const on = isLiveEnabled();
  for (const btn of all(".live-toggle")) {
    btn.setAttribute("aria-pressed", String(on));
    btn.classList.toggle("is-live", on && status === "live");
    btn.classList.toggle("is-waiting", on && ["connecting", "reconnecting", "idle"].includes(status));
    btn.disabled = inReplay && !on;
    btn.title = btn.disabled ? REPLAY_TITLE : LIVE_TITLES[status] || LIVE_TITLES.off;
  }
}

// Recarrega carteira + P&L, ordens abertas, ordens executadas (se a aba já foi aberta)
// e os dados da moeda aberta no gráfico de preço. O server ainda pode responder do cache curto dele.
export function refreshAll() {
  if (refreshing) return refreshing;
  setLoading(".refresh-all-btn", true, "Atualizando...");
  refreshing = Promise.allSettled([
    loadBalances(),
    loadOrders(),
    refreshExecutedOrders(),
    refreshPriceChart(),
  ]).finally(() => {
    refreshing = null;
    setLoading(".refresh-all-btn", false, "Atualizar");
  });
  return refreshing;
}

// Apaga o cache do server e recarrega a página: os caches da página (velas, camadas, sinais...)
// somem com ela, e tudo volta a ser buscado. Aba, moeda e camadas ficam (URL e localStorage).
async function clearCacheAndReload() {
  setLoading(".clear-cache-btn", true, "Limpando...");
  try {
    await clearServerCache();
    location.reload();
  } catch (err) {
    console.error("Erro ao limpar o cache:", err);
    alert(`Não foi possível limpar o cache: ${err.message}`);
    setLoading(".clear-cache-btn", false, "Limpar cache");
  }
}

function setLoading(selector, loading, label) {
  for (const btn of all(selector)) {
    btn.disabled = loading;
    btn.classList.toggle("is-loading", loading);
    btn.querySelector(".refresh-label").textContent = label;
  }
}

// Com o tempo real conectado, o texto some: a carteira se atualiza sozinha (a bolinha do "Ao vivo" diz o estado)
function renderLastUpdate() {
  if (!lastUpdate) return;
  const hidden = isLiveEnabled() && liveStatus() === "live";
  for (const el of all(".last-update")) {
    el.hidden = hidden;
    if (hidden) continue;
    el.textContent = `Atualizado ${relativeTime(Date.now() - lastUpdate)}`;
    el.title = `Carteira recebida em ${new Date(lastUpdate).toLocaleString("pt-BR")}`;
  }
}

function relativeTime(ms) {
  const min = Math.floor(ms / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  return `há ${h} h${min % 60 ? ` ${min % 60} min` : ""}`;
}
