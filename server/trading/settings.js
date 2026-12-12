// Contexto da negociação lido do .env uma vez (ambiente, URL, API Key e assinante).
// Trocar a chave de negociação = editar o .env e reiniciar o server (em `npm run dev` o nodemon reinicia sozinho).
import fs from "node:fs";
import { getTradingSettings } from "../config.js";
import { parseMaxOrderUsdt, parseTradingEnv, TRADING_BASE_URLS, TRADING_WS_URLS, unknownTradingVars } from "./guards.js";
import { createSigner } from "./signing.js";

let context = null;

/** { env, baseUrl, wsUrl, apiKey, signer, keyType, configured, maxOrderUsdt, error, tradingError } — error em PT-BR quando a configuração é inválida */
export function getTradingContext() {
	if (!context) context = loadContext();
	return context;
}

function loadContext() {
	const s = getTradingSettings();
	const parsed = parseTradingEnv(s.env);
	const max = parseMaxOrderUsdt(s.maxOrderUsdt, parsed.env);
	const base = {
		env: parsed.env ?? null,
		baseUrl: parsed.env ? TRADING_BASE_URLS[parsed.env] : null,
		wsUrl: parsed.env ? TRADING_WS_URLS[parsed.env] : null,
		apiKey: s.apiKey,
		signer: null,
		keyType: null,
		configured: false,
		maxOrderUsdt: max.value ?? null,
		// error: impede TUDO (ler a conta de Trade e negociar). tradingError: impede só NEGOCIAR (ex.: limite por ordem
		// faltando na conta real), sem bloquear a visão da Trade no dashboard
		error: unknownTradingVars(s.names) ?? parsed.error ?? null,
		tradingError: max.error ?? null,
	};
	if (base.error || !s.apiKey) return base; // ambiente inválido ou chave não configurada
	if (!/^[A-Za-z0-9]{16,128}$/.test(s.apiKey)) return { ...base, error: "TRADING_API_KEY inválida: deve ter só letras e números." };

	let secret = s.secret;
	if (s.privateKeyPath) {
		try {
			secret = fs.readFileSync(s.privateKeyPath, "utf8");
		} catch {
			return { ...base, error: "Não foi possível ler o arquivo da chave privada (TRADING_PRIVATE_KEY_PATH)." };
		}
	}
	if (!secret) {
		return { ...base, error: "Falta a chave privada: TRADING_PRIVATE_KEY_PATH (Ed25519/RSA) ou TRADING_API_SECRET (HMAC)." };
	}
	try {
		const signer = createSigner(secret);
		return { ...base, signer, keyType: signer.type, configured: true };
	} catch (err) {
		return { ...base, error: err.message };
	}
}
