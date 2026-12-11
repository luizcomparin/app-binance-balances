// Escopo de conta (server/lib/accountScope.js) e escolha da chave de leitura (server/lib/accountCredentials.js):
// as duas contas nunca se misturam, e o que sai do esperado é erro.
import { test } from "node:test";
import assert from "node:assert/strict";
import { accountKey, currentAccount, parseAccount, withAccount } from "../../server/lib/accountScope.js";
import { readCredentialsFor, tradeUnavailableReason } from "../../server/lib/accountCredentials.js";
import { createSigner } from "../../server/trading/signing.js";

test("parseAccount: ausente = main (dashboard de sempre); main/trade; o resto é erro 400", () => {
	assert.equal(parseAccount(undefined), "main");
	assert.equal(parseAccount(""), "main");
	assert.equal(parseAccount("main"), "main");
	assert.equal(parseAccount("trade"), "trade");
	for (const bad of ["Trade", "MAIN", "acumulacao", "trade ", ["trade"], 1]) {
		assert.throws(() => parseAccount(bad), (e) => e.status === 400 && /Conta inválida/.test(e.message));
	}
});

test("currentAccount fora de um escopo é erro (nunca supõe a principal)", () => {
	assert.throws(() => currentAccount(), /fora de um escopo de conta/);
	assert.throws(() => accountKey("account"), /fora de um escopo/);
});

test("withAccount: escopo vale dentro de código assíncrono e não vaza entre requisições simultâneas", async () => {
	const seen = [];
	const job = (account, delay) =>
		withAccount(account, async () => {
			await new Promise((r) => setTimeout(r, delay));
			seen.push([account, currentAccount(), accountKey("account")]);
		});
	await Promise.all([job("trade", 20), job("main", 5), job("trade", 1)]);
	for (const [expected, got, key] of seen) {
		assert.equal(got, expected);
		assert.equal(key, `${expected}:account`);
	}
	assert.throws(() => currentAccount(), /fora de um escopo/); // e acabou ao sair
});

test("withAccount: conta desconhecida é erro", () => {
	assert.throws(() => withAccount("outra", () => {}), /Conta inválida/);
});

const MAIN = { key: "MAINKEY", secret: "s".repeat(32), baseUrl: "https://api.binance.com", hmacSigner: createSigner };
const TRADING_REAL = { env: "real", configured: true, error: null, apiKey: "TRADEKEY", signer: { sign: () => "sig" }, baseUrl: "https://api.binance.com" };

test("readCredentialsFor: cada conta usa a SUA chave", () => {
	const m = readCredentialsFor("main", { main: MAIN, trading: TRADING_REAL });
	assert.equal(m.key, "MAINKEY");
	assert.equal(m.sign("a=1").length, 64); // HMAC hex
	const t = readCredentialsFor("trade", { main: MAIN, trading: TRADING_REAL });
	assert.equal(t.key, "TRADEKEY");
	assert.equal(t.sign("a=1"), "sig");
});

test("readCredentialsFor: principal sem chave = 401 API_KEY_MISSING (não usa a da Trade)", () => {
	assert.throws(
		() => readCredentialsFor("main", { main: { ...MAIN, key: "" }, trading: TRADING_REAL }),
		(e) => e.status === 401 && e.code === "API_KEY_MISSING"
	);
});

test("readCredentialsFor: Trade indisponível = 409 com o motivo (não usa a principal)", () => {
	const cases = [
		[{ ...TRADING_REAL, env: "testnet" }, /TRADING_ENV=real/],
		[{ ...TRADING_REAL, configured: false }, /não configurada/],
		[{ ...TRADING_REAL, error: "TRADING_ENV inválido" }, /TRADING_ENV inválido/],
		[{ ...TRADING_REAL, signer: null }, /não configurada/],
		[null, /ausente/],
	];
	for (const [trading, pattern] of cases) {
		assert.throws(() => readCredentialsFor("trade", { main: MAIN, trading }), (e) => e.status === 409 && pattern.test(e.message));
	}
	assert.equal(tradeUnavailableReason(TRADING_REAL), null);
});

test("readCredentialsFor: conta desconhecida = erro", () => {
	assert.throws(() => readCredentialsFor("outra", { main: MAIN, trading: TRADING_REAL }), (e) => e.status === 400 && e.code === "ACCOUNT_INVALID");
});

test("accountsStatus: disponibilidade e motivo de cada conta", async () => {
	const { accountsStatus } = await import("../../server/lib/accountCredentials.js");
	const labels = { main: "Acumulação", trade: "Trade" };
	assert.deepEqual(accountsStatus({ mainConfigured: true, trading: TRADING_REAL, labels }), [
		{ id: "main", label: "Acumulação", available: true, reason: null },
		{ id: "trade", label: "Trade", available: true, reason: null },
	]);
	const off = accountsStatus({ mainConfigured: false, trading: { ...TRADING_REAL, env: "testnet" }, labels });
	assert.equal(off[0].available, false);
	assert.match(off[0].reason, /principal/);
	assert.equal(off[1].available, false);
	assert.match(off[1].reason, /TRADING_ENV=real/);
});

test("readCredentialsFor: secret da principal fora do formato = 401 API_KEY_MISSING (abre Configurações), não 500 genérico", () => {
	assert.throws(
		() => readCredentialsFor("main", { main: { ...MAIN, secret: "curta!" }, trading: TRADING_REAL }),
		(e) => e.status === 401 && e.code === "API_KEY_MISSING" && /inválida no \.env/.test(e.message)
	);
});

test("tradeUnavailableReason: erro só da negociação (tradingError) NÃO bloqueia a visão da Trade", () => {
	assert.equal(tradeUnavailableReason({ ...TRADING_REAL, tradingError: "Na conta real, defina TRADING_MAX_ORDER_USDT" }), null);
	assert.equal(readCredentialsFor("trade", { main: MAIN, trading: { ...TRADING_REAL, tradingError: "x" } }).key, "TRADEKEY");
});
