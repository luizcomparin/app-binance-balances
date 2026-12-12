// Topbar: botão "Atualizar" (recarrega tudo o que a tela mostra), botão "Limpar cache" (apaga o cache
// do server e recarrega a página, o que zera o cache da página), o "Atualizado há X min" e o interruptor
// "Ao vivo" (tempo real, core/live.js) e o interruptor "Somente leitura" ⇄ "Negociável" (core/trading.js).
import { on, BALANCES_UPDATED, LIVE_STATUS, TRADING_MODE_CHANGED } from "../../core/events.js";
import { isLiveEnabled, liveStatus, setLiveEnabled } from "../../core/live.js";
import { isTradingEnabled, setTradingEnabled, tradingStatus } from "../../core/trading.js";
import { loadBalances } from "../balances/BalancesPanel.js";
import { loadOrders } from "../orders/OrdersPanel.js";
import { refreshExecutedOrders } from "../executed/ExecutedOrdersPanel.js";
import { refreshPriceChart } from "../price-chart/PriceChartPanel.js";
import { applyAccountTemplate } from "../price-chart/chartTemplates.js";
import { clearServerCache, fetchAccounts } from "../../api/binance.js";
import { setViewAccount, viewAccount } from "../../core/viewAccount.js";

const TICK_MS = 30 * 1000; // de quanto em quanto tempo o texto "há X min" é refeito

let lastUpdate = null; // ms da última carteira recebida com sucesso
let refreshing = null; // atualização em andamento (cliques repetidos esperam a mesma)

export function initTopbar() {
  document.getElementById("refresh-all-btn")?.addEventListener("click", refreshAll);
  document.getElementById("clear-cache-btn")?.addEventListener("click", clearCacheAndReload);

  // a carteira chegou (boot, botão Atualizar ou recarga depois de salvar a chave)
  on(BALANCES_UPDATED, () => {
    lastUpdate = Date.now();
    renderLastUpdate();
  });
  setInterval(renderLastUpdate, TICK_MS);

  document.getElementById("live-toggle")?.addEventListener("click", () => setLiveEnabled(!isLiveEnabled()));
  on(LIVE_STATUS, (status) => {
    renderLiveToggle(status);
    renderLastUpdate();
  });
  renderLiveToggle(liveStatus());

  document.getElementById("trading-toggle")?.addEventListener("click", toggleTrading);
  on(TRADING_MODE_CHANGED, renderTradingToggle);
  renderTradingToggle(tradingStatus());

  initAccountSwitch();
}

// ---- Conta exibida: Acumulação (principal) | Trade (subconta) ----
// A disponibilidade vem do server (GET /accounts). Conta indisponível fica desabilitada com o motivo; se a conta
// exibida estiver indisponível, o botão dela fica em erro (os painéis mostram o erro do server).
async function initAccountSwitch() {
  const box = document.getElementById("account-switch");
  if (!box) return;
  const current = viewAccount();
  document.body.classList.toggle("view-trade", current === "trade");
  const buttons = [...box.querySelectorAll("button[data-account]")];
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
    box.title = `Não foi possível ler as contas: ${err.message}`;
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

// Somente leitura (padrão) ⇄ Negociável. Ligar pede confirmação; desligar é imediato.
async function toggleTrading() {
  const btn = document.getElementById("trading-toggle");
  const s = tradingStatus();
  const enabling = !isTradingEnabled();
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
  if (btn) btn.disabled = true;
  try {
    await setTradingEnabled(enabling);
    // negociando, os preços e a vela do gráfico também precisam estar ao vivo: liga o "Ao vivo" junto (desligar o
    // Negociável não mexe nele)
    if (enabling && isTradingEnabled() && !isLiveEnabled()) setLiveEnabled(true);
  } catch (err) {
    alert(`Não foi possível ${enabling ? "ligar" : "desligar"} o modo Negociável: ${err.message}`);
  } finally {
    renderTradingToggle(tradingStatus());
  }
}

function renderTradingToggle(s) {
  const btn = document.getElementById("trading-toggle");
  if (!btn) return;
  const on = Boolean(s.enabled);
  const env = ENV_LABELS[s.env] || s.env || "";
  btn.setAttribute("aria-pressed", String(on));
  btn.classList.toggle("is-trading", on);
  btn.classList.toggle("is-real", on && s.env === "real");
  btn.querySelector(".refresh-label").textContent = on ? `Negociável${env ? ` (${env})` : ""}` : "Somente leitura";
  btn.disabled = !on && (!s.configured || Boolean(s.error));
  if (on) btn.title = `Modo Negociável ligado (${env}): a boleta está aberta embaixo. Clique para voltar a Somente leitura.`;
  else if (s.error) btn.title = `Somente leitura. Negociação indisponível: ${s.error}`;
  else if (!s.configured) btn.title = "Somente leitura. Para negociar, configure a chave de negociação (TRADING_* no .env; ver docs/funcionalidades/negociacao.md).";
  else btn.title = `Somente leitura. Clique para ligar o modo Negociável (${env}).`;
  btn.classList.toggle("is-read-error", Boolean(s.readError));
  if (s.readError) btn.title = `${s.readError}. Estado mostrado: o último conhecido (${on ? "Negociável" : "Somente leitura"}); recarregue a página.`;
}

const LIVE_TITLES = {
  live: "Ao vivo: preços, P&L e a vela do gráfico se atualizam sozinhos. Clique para desligar.",
  connecting: "Conectando ao tempo real... Clique para desligar.",
  reconnecting: "Conexão do tempo real caiu, reconectando... Clique para desligar.",
  idle: "Tempo real ligado, esperando a carteira carregar. Clique para desligar.",
  paused: "Tempo real pausado enquanto a aba do navegador está escondida.",
  off: "Tempo real desligado: os dados só mudam no Atualizar. Clique para ligar.",
};

function renderLiveToggle(status) {
  const btn = document.getElementById("live-toggle");
  if (!btn) return;
  const on = isLiveEnabled();
  btn.setAttribute("aria-pressed", String(on));
  btn.classList.toggle("is-live", on && status === "live");
  btn.classList.toggle("is-waiting", on && ["connecting", "reconnecting", "idle"].includes(status));
  btn.title = LIVE_TITLES[status] || LIVE_TITLES.off;
}

// Recarrega carteira + P&L, ordens abertas, ordens executadas (se a aba já foi aberta)
// e os dados da moeda aberta no gráfico de preço. O server ainda pode responder do cache curto dele.
export function refreshAll() {
  if (refreshing) return refreshing;
  setLoading(true);
  refreshing = Promise.allSettled([
    loadBalances(),
    loadOrders(),
    refreshExecutedOrders(),
    refreshPriceChart(),
  ]).finally(() => {
    refreshing = null;
    setLoading(false);
  });
  return refreshing;
}

// Apaga o cache do server e recarrega a página: os caches da página (velas, camadas, sinais...)
// somem com ela, e tudo volta a ser buscado. Aba, moeda e camadas ficam (URL e localStorage).
async function clearCacheAndReload() {
  const btn = document.getElementById("clear-cache-btn");
  if (btn) {
    btn.disabled = true;
    btn.classList.add("is-loading");
    btn.querySelector(".refresh-label").textContent = "Limpando...";
  }
  try {
    await clearServerCache();
    location.reload();
  } catch (err) {
    console.error("Erro ao limpar o cache:", err);
    alert(`Não foi possível limpar o cache: ${err.message}`);
    if (btn) {
      btn.disabled = false;
      btn.classList.remove("is-loading");
      btn.querySelector(".refresh-label").textContent = "Limpar cache";
    }
  }
}

function setLoading(loading) {
  const btn = document.getElementById("refresh-all-btn");
  if (!btn) return;
  btn.disabled = loading;
  btn.classList.toggle("is-loading", loading);
  const label = btn.querySelector(".refresh-label");
  if (label) label.textContent = loading ? "Atualizando..." : "Atualizar";
}

// Com o tempo real conectado, o texto some: a carteira se atualiza sozinha (a bolinha do "Ao vivo" diz o estado)
function renderLastUpdate() {
  const el = document.getElementById("last-update");
  if (!el || !lastUpdate) return;
  el.hidden = isLiveEnabled() && liveStatus() === "live";
  if (el.hidden) return;
  el.textContent = `Atualizado ${relativeTime(Date.now() - lastUpdate)}`;
  el.title = `Carteira recebida em ${new Date(lastUpdate).toLocaleString("pt-BR")}`;
}

function relativeTime(ms) {
  const min = Math.floor(ms / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  return `há ${h} h${min % 60 ? ` ${min % 60} min` : ""}`;
}
