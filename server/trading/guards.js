// Regras de segurança da negociação (módulo puro: sem rede e sem .env). Ver docs/backlog/negociacao-spot.md.
import crypto from "node:crypto";

// ---- Ambiente ----
export const TRADING_BASE_URLS = {
	testnet: "https://testnet.binance.vision",
	real: "https://api.binance.com", // conta real: a subconta de Trade (nunca a principal: ver checkTradingAccount)
};

// WebSocket API (user data stream da conta de negociação)
export const TRADING_WS_URLS = {
	testnet: "wss://ws-api.testnet.binance.vision/ws-api/v3",
	real: "wss://ws-api.binance.com:443/ws-api/v3",
};

/** Lê TRADING_ENV: vazio = testnet; "real" = conta real (dinheiro de verdade). Devolve { env } ou { error }. */
export function parseTradingEnv(value) {
	const env = String(value ?? "").trim().toLowerCase() || "testnet";
	if (env === "testnet" || env === "real") return { env };
	return { error: `TRADING_ENV inválido ("${value}"): use testnet ou real.` };
}

// ---- Variáveis TRADING_* do .env ----
export const KNOWN_TRADING_VARS = ["TRADING_ENV", "TRADING_API_KEY", "TRADING_PRIVATE_KEY_PATH", "TRADING_API_SECRET", "TRADING_MAX_ORDER_USDT"];

/** Erro se houver variável TRADING_* com nome desconhecido (ex.: erro de digitação), em vez de ignorá-la. */
export function unknownTradingVars(names) {
	const unknown = names.filter((n) => n.startsWith("TRADING_") && !KNOWN_TRADING_VARS.includes(n)).sort();
	if (!unknown.length) return null;
	return `Variável desconhecida no .env: ${unknown.join(", ")}. As da negociação são: ${KNOWN_TRADING_VARS.join(", ")}.`;
}

// ---- Limite por ordem (TRADING_MAX_ORDER_USDT) ----
export const DEFAULT_MAX_ORDER_USDT = 1000; // só na testnet (dinheiro fictício)

/**
 * Testnet: vazio = 1000 USDT. Conta real: OBRIGATÓRIO (sem valor padrão). Qualquer coisa que não seja um número
 * positivo é erro (nunca "sem limite").
 */
export function parseMaxOrderUsdt(value, env = "testnet") {
	const text = String(value ?? "").trim();
	if (!text) {
		if (env === "real") return { error: "Na conta real, defina TRADING_MAX_ORDER_USDT (valor máximo de uma ordem em USDT) no .env." };
		return { value: DEFAULT_MAX_ORDER_USDT };
	}
	const n = Number(text);
	if (!/^\d+(\.\d+)?$/.test(text) || !(n > 0)) {
		return { error: `TRADING_MAX_ORDER_USDT inválido ("${value}"): use um valor positivo em USDT, ex.: 1000.` };
	}
	return { value: n };
}

// ---- Lista fechada de chamadas à Binance que a negociação pode fazer ----
// Qualquer outro caminho (saque, transferência, margem, futuros...) é recusado no próprio cliente.
const ALLOWED_CALLS = new Set([
	"GET /api/v3/time",
	"GET /api/v3/exchangeInfo",
	"GET /api/v3/ticker/price",
	"GET /api/v3/ticker/bookTicker",
	"GET /api/v3/avgPrice",
	"GET /api/v3/account",
	"GET /api/v3/account/commission", // taxas da conta no par (só leitura)
	"GET /api/v3/order",
	"GET /api/v3/openOrders",
	"GET /sapi/v1/account/apiRestrictions", // permissões da chave (só na conta real; a testnet não tem /sapi)
	"POST /api/v3/order/test",
	"POST /api/v3/order",
	"POST /api/v3/order/cancelReplace", // altera uma ordem: cancela e cria outra numa chamada só
	"POST /api/v3/orderList/opo", // compra + TP ou SL (a venda usa só o que a compra recebeu)
	"POST /api/v3/orderList/opoco", // compra + TP e SL (um cancela o outro)
	"DELETE /api/v3/order",
	"DELETE /api/v3/openOrders",
]);

export function isAllowedCall(method, pathname) {
	return ALLOWED_CALLS.has(`${String(method).toUpperCase()} ${pathname}`);
}

// ---- Conta real: a chave e a conta de negociação ----

// Permissões que a chave de negociação PODE ter ligadas; qualquer outra permissão ligada (inclusive uma nova,
// que a Binance venha a criar) faz o app recusar
const ALLOWED_KEY_PERMISSIONS = new Set(["enableReading", "enableSpotAndMarginTrading", "enableFixReadOnly"]);
const PERMISSION_LABELS = {
	enableWithdrawals: "saque",
	enableInternalTransfer: "transferência interna",
	permitsUniversalTransfer: "transferência universal",
	enableMargin: "margem",
	enableFutures: "futuros",
	enablePortfolioMarginTrading: "portfolio margin",
	enableVanillaOptions: "opções",
	enableFixApiTrade: "negociação via FIX",
};

/** Problemas da resposta de /sapi/v1/account/apiRestrictions para a chave de negociação ([] = ok). */
export function checkTradingKeyRestrictions(r) {
	if (!r || typeof r !== "object") return ["a Binance não devolveu as permissões da chave"];
	const problems = [];
	if (r.enableReading !== true) problems.push("a chave precisa ter leitura ligada");
	if (r.enableSpotAndMarginTrading !== true) problems.push("a chave precisa ter trading Spot ligado");
	for (const [k, v] of Object.entries(r)) {
		if (v === true && (k.startsWith("enable") || k.startsWith("permits")) && !ALLOWED_KEY_PERMISSIONS.has(k)) {
			problems.push(`a chave tem a permissão "${PERMISSION_LABELS[k] || k}" ligada: desligue-a no gerenciamento de API`);
		}
	}
	return problems;
}

/** Problemas da conta da chave de negociação (resposta de /api/v3/account) em relação à conta principal ([] = ok). */
export function checkTradingAccount(account, mainUid) {
	if (!account || typeof account !== "object") return ["a Binance não devolveu os dados da conta de negociação"];
	const problems = [];
	if (!Number.isSafeInteger(account.uid)) problems.push("a conta de negociação veio sem identificador (uid)");
	if (!Number.isSafeInteger(mainUid)) problems.push("não foi possível ler o identificador (uid) da conta principal");
	if (Number.isSafeInteger(account.uid) && account.uid === mainUid) {
		problems.push("a chave de negociação é da conta PRINCIPAL (Acumulação): use a chave da subconta de Trade");
	}
	if (account.canTrade !== true) problems.push("a conta de negociação não pode negociar (canTrade)");
	if (account.accountType !== "SPOT") problems.push(`tipo de conta inesperado (${account.accountType})`);
	// a Binance devolve grupos de negociação (ex.: "TRD_GRP_066"; na testnet, "SPOT"): o par é conferido em canTradeSymbol
	if (!isPermissionList(account.permissions)) problems.push("a conta veio sem a lista de permissões");
	return problems;
}

const isPermissionList = (list) => Array.isArray(list) && list.length > 0 && list.every((p) => typeof p === "string" && p);

/**
 * A conta pode negociar o par? Regra da Binance: precisa ter ao menos uma permissão em CADA conjunto de
 * `permissionSets` do exchangeInfo (ex.: [["SPOT", "TRD_GRP_004", ...]]). Dado ausente ou malformado = erro.
 */
export function canTradeSymbol(accountPermissions, permissionSets) {
	if (!isPermissionList(accountPermissions)) throw new Error("a conta veio sem a lista de permissões");
	if (!Array.isArray(permissionSets) || !permissionSets.length || !permissionSets.every(isPermissionList)) {
		throw new Error("o par veio sem as permissões exigidas (permissionSets)");
	}
	const mine = new Set(accountPermissions);
	return permissionSets.every((set) => set.some((p) => mine.has(p)));
}

// ---- Proteções das rotas locais ----

/** Cabeçalho Host da requisição: só o próprio dashboard (barra DNS rebinding). */
// na porta 80 o navegador não põe a porta no Host/Origin ("localhost" em vez de "localhost:80")
const withPort = (hostname, port) => (Number(port) === 80 ? [hostname, `${hostname}:80`] : [`${hostname}:${port}`]);
const LOCAL_HOSTNAMES = ["localhost", "127.0.0.1", "[::1]"];

export function isAllowedHost(host, port) {
	return LOCAL_HOSTNAMES.flatMap((h) => withPort(h, port)).includes(String(host ?? "").toLowerCase());
}

/** Origin, quando vem, tem de ser o próprio dashboard. */
export function isAllowedOrigin(origin, port) {
	if (!origin) return true;
	return LOCAL_HOSTNAMES.flatMap((h) => withPort(h, port)).map((h) => `http://${h}`).includes(origin);
}

/** Compara o token da sessão em tempo constante. */
export function tokensMatch(expected, received) {
	const a = Buffer.from(String(expected ?? ""));
	const b = Buffer.from(String(received ?? ""));
	return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---- Resultado de uma chamada que falhou ----

/**
 * "rejected": a Binance recusou e a ordem com certeza NÃO existe (4xx, inclusive 429/418);
 * "unknown": não dá para saber (5xx, timeout -1007, queda de rede): consultar antes de tentar de novo.
 */
export function classifyFailure(status, bodyText = "") {
	if (!status) return "unknown"; // sem resposta HTTP (rede, timeout local)
	if (status === 408) return "unknown"; // timeout do backend da Binance: o resultado é desconhecido, com ou sem -1007
	if (String(bodyText).includes("-1007")) return "unknown";
	if (status >= 500) return "unknown";
	return "rejected";
}

// ---- Erros comuns da Binance em PT-BR ----
const BINANCE_ERRORS = {
	"-1013": "A ordem não passou nos filtros do par (preço, quantidade ou valor mínimo).",
	"-1021": "O relógio do computador está fora de sincronia com a Binance.",
	"-1022": "Assinatura inválida: confira a chave privada / Secret Key.",
	"-1100": "Parâmetro com caractere inválido.",
	"-1102": "Faltou um parâmetro obrigatório.",
	"-1111": "Casas decimais demais no preço ou na quantidade.",
	"-1121": "Par inválido.",
	"-2010": "A Binance rejeitou a ordem.",
	"-2011": "Ordem não encontrada para cancelar (talvez já tenha sido executada ou cancelada).",
	"-2013": "Ordem não encontrada.",
	"-2021": "A ordem original foi cancelada, mas a nova não foi criada.",
	"-2022": "A ordem não foi alterada.",
	"-2014": "Formato da API Key inválido.",
	"-2015": "A Binance recusou a chave: confira a API Key, a permissão de trading e, se houver, a restrição de IP.",
};

// O -2010 (ordem rejeitada) cobre vários motivos: a mensagem da Binance diz qual
const REJECTION_REASONS = [
	[/insufficient balance/i, "Saldo insuficiente para esta ordem."],
	[/immediately match/i, "Ordem só-maker que executaria na hora: a Binance recusou."],
	[/duplicate order/i, "Ordem duplicada: já existe uma ordem aberta com o mesmo identificador (nada foi criado de novo)."],
	[/market is closed/i, "O mercado deste par está fechado."],
	[/(OPO|OTO|OCO) orders are not supported/i, "Este par não aceita compra com TP/SL."],
	[/(stop price|order) would trigger immediately/i, "O preço de disparo seria atingido na hora."],
];

const PRICE_OUT_OF_RANGE =
	"Preço longe demais do atual: a Binance só aceita preços, e disparos de TP/SL, dentro de uma faixa em torno da média recente do par.";

/** Traduz a resposta de erro da Binance ({"code":-2010,"msg":"..."}) para uma mensagem em PT-BR. */
export function binanceErrorMessage(bodyText) {
	let code = null;
	let msg = String(bodyText ?? "");
	try {
		const json = JSON.parse(msg);
		code = json.code != null ? String(json.code) : null;
		msg = json.msg || msg;
	} catch {
		const m = /"code"\s*:\s*(-\d+)/.exec(msg);
		if (m) code = m[1];
	}
	const reason = code === "-2010" && REJECTION_REASONS.find(([re]) => re.test(msg));
	const outOfRange = code === "-1013" && /PERCENT_PRICE/.test(msg);
	const known = outOfRange ? PRICE_OUT_OF_RANGE : reason ? reason[1] : code && BINANCE_ERRORS[code];
	return { code, message: known ? `${known} (Binance ${code}: ${msg})` : `Binance${code ? ` ${code}` : ""}: ${msg}` };
}

// ---- Entrada de uma ordem vinda da página ----
export const ORDER_TYPES = new Set(["LIMIT", "MARKET", "STOP_LOSS_LIMIT", "LIMIT_MAKER"]);
const DECIMAL = /^(?:\d{1,20})(?:\.\d{1,20})?$/;
const CLIENT_ORDER_ID = /^app-[A-Za-z0-9_-]{6,32}$/;

const positiveDecimal = (v) => {
	const s = String(v ?? "").trim();
	return DECIMAL.test(s) && Number(s) > 0 ? s : null;
};

export const newClientOrderId = () => `app-${crypto.randomBytes(9).toString("base64url")}`;

/**
 * Valida e normaliza a ordem (formato, não os filtros do par: esses a boleta arredonda e a Binance confere).
 * Devolve { params } prontos para a Binance ou { error } em PT-BR.
 */
export function normalizeOrderInput(body) {
	const symbol = String(body?.symbol ?? "").toUpperCase();
	if (!/^[A-Z0-9]{2,20}$/.test(symbol)) return { error: "Par inválido." };
	const side = String(body?.side ?? "").toUpperCase();
	if (side !== "BUY" && side !== "SELL") return { error: "Lado inválido: use compra ou venda." };
	const type = String(body?.type ?? "").toUpperCase();
	if (!ORDER_TYPES.has(type)) return { error: "Tipo de ordem não suportado." };

	const params = { symbol, side, type };
	const quantity = positiveDecimal(body?.quantity);
	const quoteOrderQty = positiveDecimal(body?.quoteOrderQty);
	const price = positiveDecimal(body?.price);
	const stopPrice = positiveDecimal(body?.stopPrice);

	if (type === "MARKET") {
		if (!quantity === !quoteOrderQty) return { error: "Ordem a mercado: informe a quantidade OU o valor em USDT." };
		// compra a mercado só pelo valor: com quantidade, o gasto real depende da execução e pode passar do limite por ordem
		if (side === "BUY" && quantity) return { error: "Compra a mercado: informe o valor em USDT (o gasto fica limitado exatamente)." };
		if (quantity) params.quantity = quantity;
		else params.quoteOrderQty = quoteOrderQty;
	} else {
		if (!quantity) return { error: "Quantidade inválida." };
		if (!price) return { error: "Preço inválido." };
		params.quantity = quantity;
		params.price = price;
		if (type !== "LIMIT_MAKER") params.timeInForce = "GTC";
		if (type === "STOP_LOSS_LIMIT") {
			if (!stopPrice) return { error: "Preço de disparo (stop) inválido." };
			params.stopPrice = stopPrice;
		}
	}

	const clientId = body?.clientOrderId == null ? newClientOrderId() : String(body.clientOrderId);
	if (!CLIENT_ORDER_ID.test(clientId)) return { error: "Identificador da ordem inválido." };
	params.newClientOrderId = clientId;
	params.newOrderRespType = "FULL";

	// TP/SL: campo presente e inválido é ERRO (nunca vira uma compra sem a proteção pedida)
	const wantsTp = body?.takeProfit != null;
	const wantsSl = body?.stopLoss != null;
	if (!wantsTp && !wantsSl) return { params };
	if (side !== "BUY" || (type !== "LIMIT" && type !== "LIMIT_MAKER")) return { error: "TP/SL só vale para compra com preço limite." };
	const bracket = {};
	if (wantsTp && !(bracket.takeProfit = positiveDecimal(body.takeProfit))) return { error: "Preço de take profit inválido." };
	if (wantsSl && !(bracket.stopLoss = positiveDecimal(body.stopLoss))) return { error: "Preço de stop loss inválido." };
	if (clientId.length > MAX_BRACKET_ID) return { error: "Identificador da ordem longo demais para TP/SL." };
	return { params, bracket };
}

// ---- Compra com TP/SL (lista de ordens OPO/OPOCO da Binance) ----
const MAX_BRACKET_ID = 33; // a Binance aceita 36 caracteres; os ids das outras ordens do conjunto somam até 3

/** O par aceita compra com TP/SL? { single: só um dos dois, both: os dois juntos } (exchangeInfo do par). */
export function bracketSupport(sym) {
	const types = Array.isArray(sym?.orderTypes) ? sym.orderTypes : [];
	const single = sym?.otoAllowed === true && sym?.opoAllowed === true && types.includes("TAKE_PROFIT") && types.includes("STOP_LOSS");
	return { single, both: single && sym?.ocoAllowed === true };
}

/** As vendas do conjunto: TP e/ou SL, a mercado quando o disparo é atingido. Ids derivados do id da compra. */
export function bracketLegs(params, bracket) {
	const legs = [];
	if (bracket?.takeProfit) legs.push({ kind: "TP", type: "TAKE_PROFIT", stopPrice: bracket.takeProfit, clientOrderId: `${params.newClientOrderId}-tp` });
	if (bracket?.stopLoss) legs.push({ kind: "SL", type: "STOP_LOSS", stopPrice: bracket.stopLoss, clientOrderId: `${params.newClientOrderId}-sl` });
	return legs;
}

export const listClientIdOf = (params) => `${params.newClientOrderId}-l`;

/**
 * Chamada da compra com TP/SL: { path, params }. Um só = OPO; os dois = OPOCO. Nessas listas as vendas não levam
 * quantidade: a Binance usa o que a compra recebeu (já sem a taxa), quando ela executa POR INTEIRO.
 */
export function buildBracketRequest(params, bracket) {
	const legs = bracketLegs(params, bracket);
	if (!legs.length) throw new Error("Conjunto TP/SL sem TP nem SL.");
	const req = {
		symbol: params.symbol,
		listClientOrderId: listClientIdOf(params),
		newOrderRespType: "FULL",
		workingType: params.type,
		workingSide: params.side,
		workingClientOrderId: params.newClientOrderId,
		workingPrice: params.price,
		workingQuantity: params.quantity,
		...(params.timeInForce ? { workingTimeInForce: params.timeInForce } : {}),
		pendingSide: "SELL",
	};
	const add = (prefix, leg) => {
		req[`${prefix}Type`] = leg.type;
		req[`${prefix}ClientOrderId`] = leg.clientOrderId;
		req[`${prefix}StopPrice`] = leg.stopPrice;
	};
	if (legs.length === 1) {
		add("pending", legs[0]);
		return { path: "/api/v3/orderList/opo", params: req };
	}
	add("pendingAbove", legs[0]); // venda: o TP fica acima e o SL abaixo
	add("pendingBelow", legs[1]);
	return { path: "/api/v3/orderList/opoco", params: req };
}
