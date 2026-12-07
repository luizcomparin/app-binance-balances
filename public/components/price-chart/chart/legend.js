// Legenda acima do gráfico: valores do preço médio e liga/desliga dos médios dinâmicos, do empate do ciclo e das ordens.
import { formatPrice } from "../../../core/format.js";
import { AVG_HELP } from "./overlays.js";
import { miningCostHelp } from "./miningCost.js";

/**
 * Liga a legenda ao elemento. handlers = { onToggle(key), onFit() }
 * Devolve render(opts, hidden) para redesenhar quando os dados mudam.
 */
export function createLegend(el, { onToggle, onFit }) {
  el?.addEventListener("click", (e) => {
    if (e.target.closest('[data-action="fit"]')) return onFit();
    const key = e.target.closest("[data-toggle]")?.dataset.toggle;
    if (key) onToggle(key);
  });

  return function render({ avg, avgSell, breakeven, projectedAvg, projectedSellAvg, fixedAvg, dcaAvg, orders, openOrders, miningCost }, hidden) {
    if (!el) return;
    // help = texto explicativo mostrado no hover (nos itens com liga/desliga, junto do aviso de clique)
    const item = (swatch, text, key, help) => {
      const off = key && hidden[key];
      const click = `Clique para ${off ? "mostrar" : "esconder"}`;
      const toggle = key ? ` data-toggle="${key}"` : "";
      const tip = help ? ` data-tip="${key ? `${help} ${click}.` : help}"` : key ? ` title="${click}"` : "";
      const attrs = toggle + tip;
      return `<span class="lg-item${key ? " toggle" : ""}${off ? " off" : ""}"${attrs}><i class="sw ${swatch}"></i>${text}</span>`;
    };
    const items = [];
    if (avg) items.push(item("sw-avg", `${AVG_HELP.avg.title}: ${formatPrice(avg)}`, "avg", AVG_HELP.avg.text));
    if (avgSell) items.push(item("sw-avg-sell", `${AVG_HELP.avgSell.title}: ${formatPrice(avgSell)}`, "avgSell", AVG_HELP.avgSell.text));
    if (breakeven) items.push(item("sw-breakeven", `${AVG_HELP.breakeven.title}: ${formatPrice(breakeven)}`, "breakeven", AVG_HELP.breakeven.text));
    if (projectedAvg) items.push(item("sw-projected", `Médio após compras abertas: ${formatPrice(projectedAvg)}`, null, "Preço médio de compra após as ordens de compra abertas serem realizadas."));
    if (projectedSellAvg) items.push(item("sw-projected-sell", `Médio após vendas abertas: ${formatPrice(projectedSellAvg)}`, null, "Preço médio de venda após as ordens de venda abertas serem realizadas."));
    if (fixedAvg) items.push(item("sw-fixed-avg", `${AVG_HELP.fixedAvg.title}: ${formatPrice(fixedAvg)}`, null, AVG_HELP.fixedAvg.text));
    if (dcaAvg) items.push(item("sw-dca", `Médio mensal fixo: ${formatPrice(dcaAvg)}`, null, "Preço médio que você teria se o mesmo total investido nas suas compras fosse dividido em parcelas mensais iguais, entre a sua primeira e a sua última compra."));
    const mc = miningCost?.rows?.at(-1);
    if (mc) items.push(item("sw-mining", `Custo de mineração: ${formatPrice(mc.low)} – ${formatPrice(mc.high)}`, null, miningCostHelp(miningCost.assumptions)));
    if (orders.buys.length) items.push(item("sw-buy", `Compras realizadas (${orders.buys.length})`, "myBuys"));
    if (orders.sells.length) items.push(item("sw-sell", `Vendas realizadas (${orders.sells.length})`, "mySells"));
    if (orders.buys.length + orders.sells.length >= 4) {
      items.push(`<span class="lg-note" title="Bolinhas maiores = ordens de maior valor em USDT (por faixa, comparando as ordens desta moeda)">● tamanho = valor</span>`);
    }
    if (openOrders?.buys.length) items.push(item("sw-open-buy", `Compras abertas (${openOrders.buys.length})`, "openBuys"));
    if (openOrders?.sells.length) items.push(item("sw-open-sell", `Vendas abertas (${openOrders.sells.length})`, "openSells"));
    el.innerHTML = items.join("");
  };
}
