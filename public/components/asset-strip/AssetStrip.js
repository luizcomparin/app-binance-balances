import { formatSigned, signClass } from "../../core/format.js";
import { BALANCES_UPDATED, on, PRICES_UPDATED } from "../../core/events.js";
import { formatBrl } from "../../core/wallet.js";

export function initAssetStrip() {
  on(BALANCES_UPDATED, (data) => renderAssetStrip(data.assets));
  on(PRICES_UPDATED, ({ wallet }) => wallet && renderAssetStrip(wallet.assets)); // tempo real
}

export function renderAssetStrip(assets) {
  const list = document.getElementById("asset-strip-list");
  if (!list) return;

  if (!assets || !assets.length) {
    list.innerHTML = '<div class="asset-pill empty">Sem ativos.</div>';
    return;
  }

  const sortedAssets = [...assets].sort((a, b) => b.totalUSDT - a.totalUSDT);

  list.innerHTML = sortedAssets
    .map((asset) => {
      const pct = asset.pct ?? 0;
      const usdtValue = asset.totalUSDT ?? 0;
      const brlText = formatBrl(usdtValue);

      return `
        <div class="asset-pill">
          <div class="asset-pill-head">
            <span class="asset-symbol">${asset.asset}</span>
            <span class="asset-percent">${pct.toFixed(2)}%</span>
          </div>
          <div class="asset-values">
            <span class="asset-usdt">${usdtValue
              .toFixed(2)
              .formatCurrency()} USDT</span>
            <span class="asset-brl">${brlText}</span>
            ${
              asset.change24hPct === null || asset.change24hPct === undefined
                ? ""
                : `<span class="asset-change ${signClass(asset.change24hPct)}">${formatSigned(asset.change24hPct)}% 24h</span>`
            }
          </div>
        </div>
      `;
    })
    .join("");
}
