// Escopo de conta por requisição (Node AsyncLocalStorage, sem dependência): o dashboard pode mostrar a conta
// principal ("main", Acumulação) ou a subconta de Trade ("trade"). Tudo o que é DA CONTA (chave usada em
// signedGet, caches, fotos de saldos/posições, polling do tempo real) é separado por este id.
// Código que toca dados de conta fora de um escopo é um bug: currentAccount() LANÇA erro, nunca supõe a principal.
// Testado em test/server/accountScope.test.js. Ver docs/backlog/subcontas.md.
import { AsyncLocalStorage } from "node:async_hooks";

export const ACCOUNTS = Object.freeze(["main", "trade"]);
export const ACCOUNT_LABELS = Object.freeze({ main: "Acumulação", trade: "Trade" });

const storage = new AsyncLocalStorage();

export class InvalidAccountError extends Error {
	constructor(value) {
		super(`Conta inválida ("${value}"): use ${ACCOUNTS.join(" ou ")}.`);
		this.status = 400;
	}
}

/** Lê o parâmetro ?account= da página. Ausente = "main" (o dashboard antes das subcontas); outro valor = erro. */
export function parseAccount(value) {
	if (value === undefined || value === null || value === "") return "main";
	if (typeof value !== "string" || !ACCOUNTS.includes(value)) throw new InvalidAccountError(value);
	return value;
}

/** Roda fn (e tudo o que ela disparar, inclusive assíncrono) no escopo da conta. */
export function withAccount(account, fn) {
	if (!ACCOUNTS.includes(account)) throw new InvalidAccountError(account);
	return storage.run(account, fn);
}

/** Conta do escopo atual. Fora de um escopo = erro (bug): nunca cai na conta principal por acaso. */
export function currentAccount() {
	const account = storage.getStore();
	if (!account) throw new Error("Dado de conta acessado fora de um escopo de conta (withAccount): bug no app.");
	return account;
}

/** Chave de cache da conta atual (ex.: "trade:account"). */
export const accountKey = (key) => `${currentAccount()}:${key}`;
