import { formatSigned, signClass } from "../../core/format.js";
import { BALANCES_UPDATED, on, PRICES_UPDATED } from "../../core/events.js";
import { formatBrl } from "../../core/wallet.js";
import { patchKeyedList } from "../../core/dom.js";

export function initAssetStrip() {
  on(BALANCES_UPDATED, (data) => renderAssetStrip(data.assets));
  // tempo real: mantém a ordem da tela (por valor, da última carga) e troca só os números
  on(PRICES_UPDATED, ({ wallet }) => wallet && renderAssetStrip(wallet.assets, { keepOrder: true }));
}

let shownOrder = []; // moedas na ordem em que estão na tela

// keepOrder: com as mesmas moedas, não reordena (os valores mudam a cada segundo e as pílulas trocariam de lugar)
export function renderAssetStrip(assets, { keepOrder = false } = {}) {
  const list = document.getElementById("asset-strip-list");
  if (!list) return;

  if (!assets || !assets.length) {
    list.innerHTML = '<div class="asset-pill empty">Sem ativos.</div>';
    shownOrder = [];
    return;
  }

  const byValue = [...assets].sort((a, b) => b.totalUSDT - a.totalUSDT);
  const index = new Map(shownOrder.map((asset, i) => [asset, i]));
  const sameSet = assets.length === shownOrder.length && assets.every((a) => index.has(a.asset));
  const sortedAssets = keepOrder && sameSet ? [...assets].sort((a, b) => index.get(a.asset) - index.get(b.asset)) : byValue;
  shownOrder = sortedAssets.map((a) => a.asset);

  patchKeyedList(list, sortedAssets, { key: (a) => a.asset, cells: pillCells, html: pillHtml });
}

function pillCells(asset) {
  const usdtValue = asset.totalUSDT ?? 0;
  const pct = asset.change24hPct;
  const hasChange = pct !== null && pct !== undefined;
  return {
    pct: { html: `${(asset.pct ?? 0).toFixed(2)}%` },
    usdt: { html: `${usdtValue.toFixed(2).formatCurrency()} USDT` },
    brl: { html: formatBrl(usdtValue) },
    change: { html: hasChange ? `${formatSigned(pct)}% 24h` : "", cls: `asset-change ${hasChange ? signClass(pct) : ""}`.trim() },
  };
}

function pillHtml(asset) {
  const c = pillCells(asset);
  return `
    <div class="asset-pill" data-key="${asset.asset}">
      <div class="asset-pill-head">
        <span class="asset-symbol">${asset.asset}</span>
        <span class="asset-percent" data-cell="pct">${c.pct.html}</span>
      </div>
      <div class="asset-values">
        <span class="asset-usdt" data-cell="usdt">${c.usdt.html}</span>
        <span class="asset-brl" data-cell="brl">${c.brl.html}</span>
        <span class="${c.change.cls}" data-cell="change">${c.change.html}</span>
      </div>
    </div>`;
}
