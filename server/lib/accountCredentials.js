// Qual chave o dashboard usa para LER cada conta (módulo puro: recebe os dados, não lê o .env).
//   - "main" (Acumulação): a chave só leitura da conta principal (BINANCE_API_KEY/SECRET, HMAC);
//   - "trade": a chave da subconta de Trade (TRADING_*), que tem leitura; só com TRADING_ENV=real (a carteira da
//     testnet é fictícia e não faz sentido como visão do dashboard).
// Sem chave ou com configuração inválida = erro com o motivo (nunca troca uma conta pela outra).
// Testado em test/server/accountScope.test.js.

export class AccountUnavailableError extends Error {
	constructor(message, { status = 409, code = "ACCOUNT_UNAVAILABLE" } = {}) {
		super(message);
		this.status = status;
		this.code = code;
	}
}

/**
 * main: { key, secret, baseUrl, hmacSigner(secret) } ; trading: contexto da negociação (getTradingContext)
 * Devolve { key, sign(payload), baseUrl }.
 */
export function readCredentialsFor(account, { main, trading }) {
	if (account === "main") {
		if (!main?.key || !main?.secret) {
			const err = new AccountUnavailableError("Chaves da API da Binance não configuradas. Abra Configurações no dashboard.", { status: 401, code: "API_KEY_MISSING" });
			throw err;
		}
		let signer;
		try {
			signer = main.hmacSigner(main.secret);
		} catch (err) {
			// secret fora do formato (ex.: editado à mão no .env): erro claro que leva às Configurações
			throw new AccountUnavailableError(`Chave da conta principal inválida no .env (${err.message}). Troque-a nas Configurações.`, { status: 401, code: "API_KEY_MISSING" });
		}
		return { key: main.key, sign: signer.sign, baseUrl: main.baseUrl };
	}
	if (account === "trade") {
		const reason = tradeUnavailableReason(trading);
		if (reason) throw new AccountUnavailableError(`Conta de Trade indisponível: ${reason}`);
		return { key: trading.apiKey, sign: trading.signer.sign, baseUrl: trading.baseUrl };
	}
	throw new AccountUnavailableError(`Conta desconhecida: ${account}`, { status: 400, code: "ACCOUNT_INVALID" });
}

/** Motivo de a conta de Trade não poder ser vista (null = pode). */
export function tradeUnavailableReason(trading) {
	if (!trading) return "configuração da negociação ausente.";
	if (trading.error) return trading.error;
	if (trading.env !== "real") return "só existe com TRADING_ENV=real (na testnet a carteira é fictícia).";
	if (!trading.configured || !trading.apiKey || !trading.signer?.sign || !trading.baseUrl) return "chave da subconta de Trade não configurada (TRADING_* no .env).";
	return null;
}

/** Contas que o dashboard pode mostrar (seletor do topo): [{ id, label, available, reason }]. */
export function accountsStatus({ mainConfigured, trading, labels }) {
	const trade = tradeUnavailableReason(trading);
	return [
		{ id: "main", label: labels.main, available: Boolean(mainConfigured), reason: mainConfigured ? null : "chave da conta principal não configurada (Configurações)." },
		{ id: "trade", label: labels.trade, available: trade === null, reason: trade },
	];
}
