// Regras de segurança da negociação (server/trading/guards.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	binanceErrorMessage,
	classifyFailure,
	isAllowedCall,
	isAllowedHost,
	isAllowedOrigin,
	normalizeOrderInput,
	canTradeSymbol,
	checkTradingAccount,
	checkTradingKeyRestrictions,
	parseMaxOrderUsdt,
	unknownTradingVars,
	parseTradingEnv,
	tokensMatch,
} from "../../server/trading/guards.js";

test("parseTradingEnv: testnet por padrão; 'real' só se escrito; o resto é erro", () => {
	assert.deepEqual(parseTradingEnv(""), { env: "testnet" });
	assert.deepEqual(parseTradingEnv(undefined), { env: "testnet" });
	assert.deepEqual(parseTradingEnv(" TestNet "), { env: "testnet" });
	assert.deepEqual(parseTradingEnv("REAL"), { env: "real" });
	for (const bad of ["prod", "mainnet", "live", "1"]) assert.match(parseTradingEnv(bad).error, /inválido/);
});

test("isAllowedCall: só a lista fechada (nada de saque, transferência, margem ou futuros)", () => {
	assert.ok(isAllowedCall("POST", "/api/v3/order"));
	assert.ok(isAllowedCall("post", "/api/v3/order/test"));
	assert.ok(isAllowedCall("DELETE", "/api/v3/order"));
	assert.ok(isAllowedCall("GET", "/api/v3/account"));
	assert.ok(isAllowedCall("POST", "/api/v3/orderList/opo"));
	assert.ok(isAllowedCall("POST", "/api/v3/orderList/opoco"));
	assert.ok(!isAllowedCall("POST", "/api/v3/orderList/oto"));
	assert.ok(!isAllowedCall("DELETE", "/api/v3/orderList"));
	assert.ok(!isAllowedCall("POST", "/sapi/v1/capital/withdraw/apply"));
	assert.ok(!isAllowedCall("POST", "/sapi/v1/asset/transfer"));
	assert.ok(!isAllowedCall("POST", "/sapi/v1/margin/order"));
	assert.ok(!isAllowedCall("POST", "/fapi/v1/order"));
	assert.ok(!isAllowedCall("PUT", "/api/v3/order"));
	assert.ok(!isAllowedCall("GET", "/api/v3/order/../../sapi/v1/capital/withdraw/apply"));
});

test("isAllowedHost / isAllowedOrigin: só o próprio dashboard", () => {
	assert.ok(isAllowedHost("localhost:3000", 3000));
	assert.ok(isAllowedHost("127.0.0.1:3000", 3000));
	assert.ok(isAllowedHost("[::1]:3000", 3000));
	assert.ok(!isAllowedHost("evil.com:3000", 3000)); // DNS rebinding
	assert.ok(!isAllowedHost("localhost:4000", 3000));
	assert.ok(!isAllowedHost(undefined, 3000));
	assert.ok(isAllowedOrigin(undefined, 3000));
	assert.ok(isAllowedOrigin("http://localhost:3000", 3000));
	assert.ok(!isAllowedOrigin("http://evil.com", 3000));
	assert.ok(!isAllowedOrigin("http://localhost:3001", 3000));
});

test("tokensMatch: igualdade exata; vazio nunca vale", () => {
	assert.ok(tokensMatch("abc123", "abc123"));
	assert.ok(!tokensMatch("abc123", "abc124"));
	assert.ok(!tokensMatch("abc123", "abc12"));
	assert.ok(!tokensMatch("abc123", undefined));
	assert.ok(!tokensMatch("", ""));
});

test("classifyFailure: 4xx recusada; 5xx, -1007 e sem resposta = resultado desconhecido", () => {
	assert.equal(classifyFailure(400, '{"code":-2010,"msg":"insufficient balance"}'), "rejected");
	assert.equal(classifyFailure(429, ""), "rejected");
	assert.equal(classifyFailure(418, ""), "rejected");
	assert.equal(classifyFailure(500, ""), "unknown");
	assert.equal(classifyFailure(503, ""), "unknown");
	assert.equal(classifyFailure(408, '{"code":-1007,"msg":"Timeout waiting for response from backend server."}'), "unknown");
	assert.equal(classifyFailure(0), "unknown");
	assert.equal(classifyFailure(undefined), "unknown");
});

test("binanceErrorMessage: traduz códigos conhecidos e mantém a mensagem original", () => {
	const r = binanceErrorMessage('{"code":-2010,"msg":"Account has insufficient balance for requested action."}');
	assert.equal(r.code, "-2010");
	assert.match(r.message, /^Saldo insuficiente/);
	assert.match(r.message, /insufficient balance/);
	assert.match(binanceErrorMessage('{"code":-2010,"msg":"Duplicate order sent."}').message, /^Ordem duplicada/);
	assert.match(binanceErrorMessage('{"code":-2010,"msg":"Order would immediately match and take."}').message, /^Ordem só-maker/);
	assert.match(binanceErrorMessage('{"code":-2010,"msg":"Something new"}').message, /^A Binance rejeitou a ordem\. \(Binance -2010: Something new\)/);
	assert.match(binanceErrorMessage('{"code":-1013,"msg":"Filter failure: PERCENT_PRICE_BY_SIDE"}').message, /^Preço longe demais do atual.*PERCENT_PRICE_BY_SIDE\)$/);
	assert.match(binanceErrorMessage('{"code":-1013,"msg":"Filter failure: NOTIONAL"}').message, /^A ordem não passou nos filtros/);
	const unknown = binanceErrorMessage('{"code":-9999,"msg":"x"}');
	assert.equal(unknown.message, "Binance -9999: x");
	assert.equal(binanceErrorMessage("texto qualquer").code, null);
});

test("normalizeOrderInput: LIMIT com GTC, id do app e resposta FULL", () => {
	const { params, error } = normalizeOrderInput({ symbol: "btcusdt", side: "buy", type: "limit", quantity: "0.001", price: "50000" });
	assert.equal(error, undefined);
	assert.equal(params.symbol, "BTCUSDT");
	assert.equal(params.side, "BUY");
	assert.equal(params.timeInForce, "GTC");
	assert.equal(params.newOrderRespType, "FULL");
	assert.match(params.newClientOrderId, /^app-[A-Za-z0-9_-]{6,32}$/);
});

test("normalizeOrderInput: MARKET por quantidade OU valor; LIMIT_MAKER sem timeInForce; STOP_LOSS_LIMIT com stop", () => {
	assert.equal(normalizeOrderInput({ symbol: "BTCUSDT", side: "BUY", type: "MARKET", quoteOrderQty: "25" }).params.quoteOrderQty, "25");
	assert.match(normalizeOrderInput({ symbol: "BTCUSDT", side: "BUY", type: "MARKET" }).error, /OU/);
	assert.match(normalizeOrderInput({ symbol: "BTCUSDT", side: "BUY", type: "MARKET", quantity: "1", quoteOrderQty: "2" }).error, /OU/);
	const maker = normalizeOrderInput({ symbol: "BTCUSDT", side: "SELL", type: "LIMIT_MAKER", quantity: "1", price: "2" }).params;
	assert.equal(maker.timeInForce, undefined);
	assert.match(normalizeOrderInput({ symbol: "BTCUSDT", side: "SELL", type: "STOP_LOSS_LIMIT", quantity: "1", price: "2" }).error, /stop/);
	assert.equal(
		normalizeOrderInput({ symbol: "BTCUSDT", side: "SELL", type: "STOP_LOSS_LIMIT", quantity: "1", price: "2", stopPrice: "2.1" }).params.stopPrice,
		"2.1"
	);
});

test("normalizeOrderInput: recusa entradas inválidas", () => {
	const base = { symbol: "BTCUSDT", side: "BUY", type: "LIMIT", quantity: "1", price: "1" };
	assert.match(normalizeOrderInput({ ...base, symbol: "BTC&USDT" }).error, /Par/);
	assert.match(normalizeOrderInput({ ...base, side: "HOLD" }).error, /Lado/);
	assert.match(normalizeOrderInput({ ...base, type: "STOP_LOSS" }).error, /Tipo/);
	assert.match(normalizeOrderInput({ ...base, quantity: "-1" }).error, /Quantidade/);
	assert.match(normalizeOrderInput({ ...base, quantity: "1e3" }).error, /Quantidade/);
	assert.match(normalizeOrderInput({ ...base, price: "0" }).error, /Preço/);
	assert.match(normalizeOrderInput({ ...base, clientOrderId: "x&signature=1" }).error, /Identificador/);
	assert.equal(normalizeOrderInput({ ...base, clientOrderId: "app-abcdef123" }).params.newClientOrderId, "app-abcdef123");
});

test("parseMaxOrderUsdt: vazio = 1000; inválido é erro (nunca 'sem limite')", () => {
	assert.deepEqual(parseMaxOrderUsdt(""), { value: 1000 });
	assert.deepEqual(parseMaxOrderUsdt(undefined), { value: 1000 });
	assert.deepEqual(parseMaxOrderUsdt(" 250.5 "), { value: 250.5 });
	for (const bad of ["0", "-5", "abc", "1e9", "Infinity", "100 USDT", "1,5"]) {
		assert.match(parseMaxOrderUsdt(bad).error, /TRADING_MAX_ORDER_USDT/, bad);
	}
});

test("parseMaxOrderUsdt: na conta real é obrigatório (sem valor padrão)", () => {
	assert.match(parseMaxOrderUsdt("", "real").error, /Na conta real, defina TRADING_MAX_ORDER_USDT/);
	assert.match(parseMaxOrderUsdt(undefined, "real").error, /TRADING_MAX_ORDER_USDT/);
	assert.deepEqual(parseMaxOrderUsdt("50", "real"), { value: 50 });
	assert.match(parseMaxOrderUsdt("0", "real").error, /inválido/);
	assert.deepEqual(parseMaxOrderUsdt("", "testnet"), { value: 1000 });
});

// resposta real de /sapi/v1/account/apiRestrictions de uma chave só leitura + trading Spot
const GOOD_KEY = {
	ipRestrict: false,
	createTime: 1700000000000,
	enableReading: true,
	enableWithdrawals: false,
	enableInternalTransfer: false,
	enableMargin: false,
	enableFutures: false,
	permitsUniversalTransfer: false,
	enableVanillaOptions: false,
	enableFixApiTrade: false,
	enableFixReadOnly: false,
	enableSpotAndMarginTrading: true,
	enablePortfolioMarginTrading: false,
};

test("checkTradingKeyRestrictions: só leitura + trading Spot passa", () => {
	assert.deepEqual(checkTradingKeyRestrictions(GOOD_KEY), []);
	assert.deepEqual(checkTradingKeyRestrictions({ ...GOOD_KEY, ipRestrict: true, enableFixReadOnly: true }), []);
});

test("checkTradingKeyRestrictions: qualquer permissão perigosa (ou desconhecida) ligada = recusa", () => {
	const cases = {
		enableWithdrawals: /saque/,
		enableInternalTransfer: /transferência interna/,
		permitsUniversalTransfer: /transferência universal/,
		enableMargin: /margem/,
		enableFutures: /futuros/,
		enablePortfolioMarginTrading: /portfolio/,
		enableVanillaOptions: /opções/,
		enableFixApiTrade: /FIX/,
		enableAlgoNova: /enableAlgoNova/, // permissão que a Binance venha a criar
	};
	for (const [field, pattern] of Object.entries(cases)) {
		const problems = checkTradingKeyRestrictions({ ...GOOD_KEY, [field]: true });
		assert.equal(problems.length, 1, field);
		assert.match(problems[0], pattern, field);
	}
});

test("checkTradingKeyRestrictions: sem leitura, sem trading ou resposta vazia = recusa", () => {
	assert.match(checkTradingKeyRestrictions({ ...GOOD_KEY, enableSpotAndMarginTrading: false }).join(), /trading Spot/);
	assert.match(checkTradingKeyRestrictions({ ...GOOD_KEY, enableReading: false }).join(), /leitura/);
	assert.match(checkTradingKeyRestrictions(null).join(), /não devolveu/);
	assert.match(checkTradingKeyRestrictions("ok").join(), /não devolveu/);
});

// formato real (dez/2026): a conta traz grupos de negociação, não "SPOT"
const TRADE_ACCOUNT = { uid: 222, canTrade: true, accountType: "SPOT", permissions: ["TRD_GRP_066"] };

test("checkTradingAccount: subconta (uid diferente da principal), Spot e podendo negociar = ok", () => {
	assert.deepEqual(checkTradingAccount(TRADE_ACCOUNT, 111), []);
});

test("checkTradingAccount: chave da conta PRINCIPAL é recusada", () => {
	assert.match(checkTradingAccount({ ...TRADE_ACCOUNT, uid: 111 }, 111).join(), /conta PRINCIPAL/);
});

test("checkTradingAccount: sem uid (de qualquer lado), sem canTrade, tipo ou permissão errados = recusa", () => {
	assert.match(checkTradingAccount({ ...TRADE_ACCOUNT, uid: undefined }, 111).join(), /sem identificador/);
	assert.match(checkTradingAccount({ ...TRADE_ACCOUNT, uid: "222" }, 111).join(), /sem identificador/);
	assert.match(checkTradingAccount(TRADE_ACCOUNT, undefined).join(), /conta principal/);
	assert.match(checkTradingAccount({ ...TRADE_ACCOUNT, canTrade: false }, 111).join(), /canTrade/);
	assert.match(checkTradingAccount({ ...TRADE_ACCOUNT, accountType: "MARGIN" }, 111).join(), /tipo de conta/);
	assert.match(checkTradingAccount({ ...TRADE_ACCOUNT, permissions: [] }, 111).join(), /lista de permissões/);
	assert.match(checkTradingAccount({ ...TRADE_ACCOUNT, permissions: undefined }, 111).join(), /lista de permissões/);
	assert.deepEqual(checkTradingAccount({ ...TRADE_ACCOUNT, permissions: ["SPOT"] }, 111), []); // formato da testnet
	assert.match(checkTradingAccount(null, 111).join(), /não devolveu/);
});

test("unknownTradingVars: variável TRADING_* com nome desconhecido é erro (não é ignorada)", () => {
	assert.equal(unknownTradingVars(["PATH", "PORT", "TRADING_ENV", "TRADING_API_KEY", "TRADING_PRIVATE_KEY_PATH", "TRADING_MAX_ORDER_USDT", "TRADING_API_SECRET"]), null);
	const msg = unknownTradingVars(["TRADING_ENV", "TRADING_BINANCE_API_KEY", "TRADING_MAX_ORDERS"]);
	assert.match(msg, /^Variável desconhecida no \.env: TRADING_BINANCE_API_KEY, TRADING_MAX_ORDERS\./);
	assert.match(msg, /TRADING_API_KEY/);
	assert.equal(unknownTradingVars(["BINANCE_API_KEY", "TRADINGVIEW_X"]), null); // só o prefixo TRADING_
});

test("canTradeSymbol: ao menos uma permissão da conta em CADA conjunto do par", () => {
	const REAL_SETS = [["SPOT", "MARGIN", "TRD_GRP_004", "TRD_GRP_066"]];
	assert.equal(canTradeSymbol(["TRD_GRP_066"], REAL_SETS), true);
	assert.equal(canTradeSymbol(["SPOT"], [["SPOT"]]), true); // testnet
	assert.equal(canTradeSymbol(["TRD_GRP_999"], REAL_SETS), false);
	assert.equal(canTradeSymbol(["SPOT"], [["SPOT"], ["TRD_GRP_001"]]), false); // falta o segundo conjunto
	assert.equal(canTradeSymbol(["SPOT", "TRD_GRP_001"], [["SPOT"], ["TRD_GRP_001"]]), true);
});

test("canTradeSymbol: dado ausente ou malformado = erro (nunca supõe que pode)", () => {
	assert.throws(() => canTradeSymbol([], [["SPOT"]]), /lista de permissões/);
	assert.throws(() => canTradeSymbol(undefined, [["SPOT"]]), /lista de permissões/);
	assert.throws(() => canTradeSymbol(["SPOT"], undefined), /permissionSets/);
	assert.throws(() => canTradeSymbol(["SPOT"], []), /permissionSets/);
	assert.throws(() => canTradeSymbol(["SPOT"], [[]]), /permissionSets/);
	assert.throws(() => canTradeSymbol(["SPOT"], [["SPOT", 3]]), /permissionSets/);
});

test("normalizeOrderInput: compra a mercado por quantidade é recusada (segunda barreira no server)", () => {
	assert.match(normalizeOrderInput({ symbol: "BTCUSDT", side: "BUY", type: "MARKET", quantity: "0.001" }).error, /valor em USDT/);
	assert.equal(normalizeOrderInput({ symbol: "BTCUSDT", side: "SELL", type: "MARKET", quantity: "0.001" }).params.quantity, "0.001");
	assert.equal(normalizeOrderInput({ symbol: "BTCUSDT", side: "BUY", type: "MARKET", quoteOrderQty: "25" }).params.quoteOrderQty, "25");
});

test("isAllowedHost / isAllowedOrigin na porta 80: aceita sem a porta (o navegador a omite)", () => {
	assert.ok(isAllowedHost("localhost", 80));
	assert.ok(isAllowedHost("localhost:80", 80));
	assert.ok(isAllowedHost("127.0.0.1", 80));
	assert.ok(!isAllowedHost("evil.com", 80));
	assert.ok(!isAllowedHost("localhost", 3000)); // fora da porta 80, a porta é obrigatória
	assert.ok(isAllowedOrigin("http://localhost", 80));
	assert.ok(!isAllowedOrigin("http://localhost", 3000));
	assert.ok(!isAllowedOrigin("http://evil.com", 80));
});

test("classifyFailure: HTTP 408 é desconhecido, com ou sem -1007", () => {
	assert.equal(classifyFailure(408, "<html>timeout</html>"), "unknown");
	assert.equal(classifyFailure(408, ""), "unknown");
});
