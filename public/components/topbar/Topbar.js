// Topbar: botão "Atualizar" (recarrega tudo o que a tela mostra), botão "Limpar cache" (apaga o cache
// do server e recarrega a página, o que zera o cache da página) e o "Atualizado há X min".
import { on, BALANCES_UPDATED } from "../../core/events.js";
import { loadBalances } from "../balances/BalancesPanel.js";
import { loadOrders } from "../orders/OrdersPanel.js";
import { refreshExecutedOrders } from "../executed/ExecutedOrdersPanel.js";
import { refreshPriceChart } from "../price-chart/PriceChartPanel.js";
import { clearServerCache } from "../../api/binance.js";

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

function renderLastUpdate() {
  const el = document.getElementById("last-update");
  if (!el || !lastUpdate) return;
  el.hidden = false;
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
