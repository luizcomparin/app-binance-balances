// Dados da conta (endpoints assinados): saldos, ordens abertas e histórico de trades.
// Tudo é da conta do escopo atual (server/lib/accountScope.js): caches e trades guardados são separados por conta
// ("main:..." / "trade:..."), e nada daqui funciona fora de um escopo de conta.
import { cached, SHORT_CACHE_MS } from "../lib/cache.js";
import { accountKey, currentAccount } from "../lib/accountScope.js";
import { signedGet } from "./client.js";
import { ordersSignature } from "../lib/accountSignature.js";

// Retorna dados crus da Binance (inclui balances, permissões, etc.)
export async function getRawBinanceAccount() {
	return cached(accountKey("account"), SHORT_CACHE_MS, () => signedGet("/api/v3/account"));
}

// Saldo da conta (para /balances)
export async function getAccountBalances() {
	const data = await getRawBinanceAccount();
	return data.balances;
}

// assinatura das últimas ordens abertas buscadas, por conta (o polling do tempo real compara com a seguinte)
const openOrdersSig = new Map(); // conta -> assinatura
export const lastOpenOrdersSignature = () => openOrdersSig.get(currentAccount()) ?? null;
// a chave da conta mudou: a assinatura era das ordens da outra conta
export function clearOpenOrdersSignature() {
	openOrdersSig.delete(currentAccount());
}

export async function getOpenOrders() {
	const account = currentAccount();
	return cached(accountKey("openOrders"), SHORT_CACHE_MS, async () => {
		const orders = await signedGet("/api/v3/openOrders");
		openOrdersSig.set(account, ordersSignature(orders));
		return orders;
	});
}

// Últimas 1000 ordens de um símbolo, de qualquer status (executadas, canceladas, expiradas, abertas)
const ALL_ORDERS_TTL_MS = 60 * 1000;
export async function getAllOrders(symbol) {
	return cached(accountKey(`allOrders:${symbol}`), ALL_ORDERS_TTL_MS, () => signedGet("/api/v3/allOrders", { symbol, limit: 1000 }));
}

// Cache incremental de trades por conta e símbolo: na 1ª vez baixa tudo (paginando por
// fromId), depois só busca trades com id maior que o último conhecido.
// Cada consulta pesa 20 e a carteira cruza centenas de pares, então o intervalo depende do par:
//   - par que não negocia mais (delistado/pausado): consultado uma única vez;
//   - par sem nenhum trade seu: a cada 30 min (é raro começar a negociar um par novo);
//   - par com trades: a cada 5 min.
const TRADES_TTL_MS = 5 * 60 * 1000;
const EMPTY_TRADES_TTL_MS = 30 * 60 * 1000;
const tradesCache = new Map(); // "conta:SÍMBOLO" -> { trades, lastSync }
// sincronização em andamento por conta e símbolo: chamadas simultâneas (P&L, histórico de trades, histórico de
// ordens) esperam a mesma em vez de buscar a mesma página duas vezes e duplicar os trades no cache
const syncing = new Map(); // "conta:SÍMBOLO" -> promise

const entriesOf = (account) => [...tradesCache].filter(([key]) => key.startsWith(`${account}:`));

// a chave da conta atual mudou: os trades guardados DELA eram de outra conta (os da outra conta ficam)
export function clearTradesCache() {
	for (const [key] of entriesOf(currentAccount())) tradesCache.delete(key);
}

// "Limpar cache" do topo (todas as contas): os pares com trades seus sincronizam de novo na próxima consulta (só
// os trades novos, a partir do último id). Os sem trades e os que não negociam mais mantêm o intervalo deles,
// para não refazer centenas de consultas de peso 20 a cada clique.
export function expireTradesCache() {
	for (const entry of tradesCache.values()) if (entry.trades.length) entry.lastSync = 0;
}

// Saldo de `assets` mudou na conta atual (tempo real): os pares delas (com a moeda como base) sincronizam na
// próxima consulta, para o P&L e as executadas pegarem o trade novo sem esperar os 5 min
export function expireTradesFor(assets) {
	const prefix = `${currentAccount()}:`;
	for (const [key, entry] of entriesOf(currentAccount())) {
		const symbol = key.slice(prefix.length);
		if (assets.some((a) => symbol.startsWith(a))) entry.lastSync = 0;
	}
}

export function getAllMyTrades(symbol, opts) {
	const key = accountKey(symbol);
	const running = syncing.get(key);
	if (running) return running;
	const promise = syncTrades(key, symbol, opts).finally(() => syncing.delete(key));
	syncing.set(key, promise);
	return promise;
}

async function syncTrades(key, symbol, { tradable = true } = {}) {
	const entry = tradesCache.get(key) || { trades: [], lastSync: 0 };
	if (entry.lastSync && !tradable) return entry.trades;
	const ttl = entry.trades.length ? TRADES_TTL_MS : EMPTY_TRADES_TTL_MS;
	if (Date.now() - entry.lastSync < ttl) return entry.trades;

	let fromId = entry.trades.length ? entry.trades.at(-1).id + 1 : 0;

	while (true) {
		const page = await signedGet("/api/v3/myTrades", { symbol, fromId, limit: 1000 });
		entry.trades.push(...page);
		if (page.length < 1000) break;
		fromId = page.at(-1).id + 1;
	}

	entry.lastSync = Date.now();
	tradesCache.set(key, entry);
	return entry.trades;
}
