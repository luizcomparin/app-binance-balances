// Link aberto ao clicar na notificação de um alerta: /site/grafico-de-preco?moeda=BTC&conta=trade (ou moeda=Y:MSTR,
// ativo do Yahoo Finance). Guarda a moeda e a conta como as últimas vistas, que o resto da página já sabe abrir, e
// limpa a URL (um F5 não volta a elas).
import { VIEW_ACCOUNTS } from "./viewAccount.js";
import { isYahooAsset } from "../components/price-chart/yahooAsset.js";

/** ?moeda=...&conta=... → { asset, account }; o que faltar ou for inválido vem null */
export function parseAlertLink(search) {
  const params = new URLSearchParams(search);
  const asset = params.get("moeda");
  const account = params.get("conta");
  return {
    asset: /^[A-Z0-9]{1,20}$/.test(asset ?? "") || isYahooAsset(asset) ? asset : null,
    account: VIEW_ACCOUNTS.includes(account) ? account : null,
  };
}

if (typeof location !== "undefined") {
  const { asset, account } = parseAlertLink(location.search);
  if (asset || account) {
    try {
      if (asset) localStorage.setItem("priceChartAsset", asset);
      if (account) localStorage.setItem("accountView", account);
    } catch {
      // sem armazenamento: abre no gráfico de sempre
    }
    history.replaceState(history.state, "", location.pathname);
  }
}
