import "./core/alertLink.js"; // primeiro: a moeda e a conta da notificação clicada valem antes de qualquer leitura
import "./core/format.js";
import { showLoading, hideLoading } from "./core/dom.js";
import { initTooltip } from "./core/tooltip.js";
import { initAppShell } from "./components/app/AppShell.js";
import { initTabs } from "./components/tabs/Tabs.js";
import { initTopbar } from "./components/topbar/Topbar.js";
import { initBalancesPanel, loadBalances, sortBalances } from "./components/balances/BalancesPanel.js";
import { initOrdersPanel, loadOrders, applyOrderFilters, sortOrders } from "./components/orders/OrdersPanel.js";
import { initOrderSimulation } from "./components/orders/orderSimulation.js";
import { initStatGrid } from "./components/stats/StatGrid.js";
import { initChartsPanel } from "./components/charts/ChartsPanel.js";
import { initAssetStrip } from "./components/asset-strip/AssetStrip.js";
import { initSimulationModal, openSimulationDialog, closeSimulationDialog } from "./components/simulation/SimulationModal.js";
import {
  initExecutedOrdersPanel,
  loadExecutedOrders,
  applyExecutedFilters,
  sortExecutedOrders,
} from "./components/executed/ExecutedOrdersPanel.js";
import { initPriceChartPanel, openPriceChart } from "./components/price-chart/PriceChartPanel.js";
import { initSettings } from "./components/settings/SettingsModal.js";
import { initLive } from "./core/live.js";
import { initTrading } from "./core/trading.js";
import { viewAccount } from "./core/viewAccount.js";
import { initOrderTicket } from "./components/order-ticket/OrderTicket.js";
import { initOrderEdit } from "./components/order-edit/OrderEditModal.js";

async function boot() {
  showLoading();
  initTooltip();
  await initAppShell();

  window.loadOrders = loadOrders;
  window.applyOrderFilters = applyOrderFilters;
  window.sortOrders = sortOrders;
  window.sortBalances = sortBalances;
  window.openSimulationDialog = openSimulationDialog;
  window.closeSimulationDialog = closeSimulationDialog;
  window.loadExecutedOrders = loadExecutedOrders;
  window.applyExecutedFilters = applyExecutedFilters;
  window.sortExecutedOrders = sortExecutedOrders;
  window.openPriceChart = openPriceChart;

  // componentes passam a escutar os eventos de dados antes do primeiro carregamento
  initTopbar();
  initBalancesPanel();
  initOrdersPanel();
  initStatGrid();
  initChartsPanel();
  initAssetStrip();
  initOrderSimulation();
  initSimulationModal();
  initExecutedOrdersPanel();
  initPriceChartPanel();
  initOrderTicket();
  initOrderEdit();

  // por último: a aba da URL já encontra todos os componentes ouvindo TAB_CHANGED
  initTabs();
  // tempo real (preços e vela do gráfico), com todos os componentes já ouvindo os eventos
  initLive();
  // negociação: só lê o status (o server sempre sobe em "Negociação off"); não bloqueia o boot
  initTrading();

  // a carga depende da chave DA CONTA EXIBIDA: vendo a principal, sem a chave dela abre as Configurações e para;
  // vendo a Trade, quem responde é o server (409 com o motivo, nos painéis, se ela estiver indisponível)
  const viewingMain = viewAccount() === "main";
  const hasMainKey = await initSettings({ openIfMissing: viewingMain });
  if (viewingMain && !hasMainKey) {
    hideLoading();
    return;
  }
  Promise.all([loadBalances(), loadOrders()]).finally(() => hideLoading());
}

boot();
