// "Limpar cache" do topo: descarta o cache curto (conta, ordens, cotações, velas, futuros, liquidações,
// Fear & Greed, custo de mineração...) e faz os pares com trades sincronizarem de novo.
// Ficam os dados de mercado que não mudam (exchangeInfo e fechamentos diários de conversão).
import { clearCache } from "../lib/cache.js";
import { expireTradesCache } from "../binance/account.js";

export function clearAllCaches() {
	clearCache();
	expireTradesCache();
}
