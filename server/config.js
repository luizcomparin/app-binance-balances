// Configuração lida do .env. Este módulo é importado primeiro pelo server.js,
// então o .env já está carregado quando os outros módulos usam as chaves.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// .env na raiz do projeto (ao lado do server.js), qualquer que seja a pasta de onde o server foi iniciado
const ENV_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", ".env");

if (!fs.existsSync(ENV_PATH)) {
	console.error(
		`Erro: arquivo .env não encontrado em ${ENV_PATH}\n` +
			"Copie o .env.example para .env (na raiz do projeto) e defina PORT. As chaves da API podem ficar " +
			"vazias e ser informadas depois em Configurações, no dashboard."
	);
	process.exit(1);
}

process.loadEnvFile(ENV_PATH);

export const PORT = Number(process.env.PORT);

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
	console.error("Erro: defina PORT no .env com uma porta entre 1 e 65535");
	process.exit(1);
}

// ---- Chaves da API da Binance ----
// Podem faltar (o painel de Configurações do dashboard pede) e mudar sem reiniciar o servidor.
const credentials = {
	key: process.env.BINANCE_API_KEY || "",
	secret: process.env.BINANCE_API_SECRET || "",
};

export const getApiKey = () => credentials.key;
export const getApiSecret = () => credentials.secret;
export const hasCredentials = () => Boolean(credentials.key && credentials.secret);

if (!hasCredentials()) {
	console.warn("Aviso: chaves da API da Binance não configuradas. Informe-as no dashboard (Configurações).");
}

// chave/secret da Binance: só letras e números (também impede quebrar linhas do .env)
export const CREDENTIAL_PATTERN = /^[A-Za-z0-9]{16,128}$/;

// Troca as chaves em memória (vale na hora) e grava no .env (vale ao reiniciar)
export function setCredentials(key, secret) {
	credentials.key = key;
	credentials.secret = secret;
	process.env.BINANCE_API_KEY = key;
	process.env.BINANCE_API_SECRET = secret;
}

// Grava/atualiza as linhas no .env mantendo o resto do arquivo como está
export function saveCredentialsToEnv(key, secret) {
	saveEnvVars([
		["BINANCE_API_KEY", key],
		["BINANCE_API_SECRET", secret],
	]);
}

// Grava/atualiza linhas NOME=valor no .env mantendo o resto do arquivo como está
function saveEnvVars(entries) {
	let text = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, "utf8") : "";
	const eol = text.includes("\r\n") ? "\r\n" : "\n";
	for (const [name, value] of entries) {
		const line = `${name}=${value}`;
		const re = new RegExp(`^${name}=.*$`, "m");
		if (re.test(text)) text = text.replace(re, () => line);
		else text += (text && !text.endsWith("\n") ? eol : "") + line + eol;
	}
	fs.writeFileSync(ENV_PATH, text);
}

// ---- Chave da API da Coinalyze (opcional: histórico de liquidações reais no gráfico de preço) ----
let coinalyzeKey = process.env.COINALYZE_API_KEY || "";

export const getCoinalyzeKey = () => coinalyzeKey;

// letras, números e hífen (o formato da Coinalyze é parecido com um UUID); impede quebrar linhas do .env
export const COINALYZE_KEY_PATTERN = /^[A-Za-z0-9-]{16,128}$/;

export function setCoinalyzeKey(key) {
	coinalyzeKey = key;
	process.env.COINALYZE_API_KEY = key;
}

export function saveCoinalyzeKeyToEnv(key) {
	saveEnvVars([["COINALYZE_API_KEY", key]]);
}

// Nomes das variáveis definidas no .env (só os NOMES; linhas comentadas não contam). Variáveis do sistema (ex.: uma
// TRADING_HOME do Windows) não entram: a checagem de nomes desconhecidos é sobre o que está no .env.
function envFileNames() {
	const text = fs.readFileSync(ENV_PATH, "utf8");
	return [...text.matchAll(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/gm)].map((m) => m[1]);
}

// ---- Negociação (opcional; o app sempre sobe em "Somente leitura") ----
// Ver docs/backlog/negociacao-spot.md. Chave SEPARADA da de leitura acima, que continua só leitura.
//   TRADING_ENV: testnet (padrão; dinheiro fictício) ou real (subconta de Trade; dinheiro de verdade).
//   TRADING_API_KEY: API Key da chave de negociação.
//   TRADING_PRIVATE_KEY_PATH: arquivo .pem da chave privada Ed25519 (recomendada) ou RSA; OU
//   TRADING_API_SECRET: secret de uma chave HMAC (descontinuada pela Binance).
//   TRADING_MAX_ORDER_USDT: valor máximo de UMA ordem em USDT (obrigatório na conta real; na testnet, vazio = 1000);
//     o server recusa acima disso.
export function getTradingSettings() {
	return {
		names: envFileNames(), // para recusar variáveis TRADING_* com nome desconhecido (só as do .env)
		maxOrderUsdt: (process.env.TRADING_MAX_ORDER_USDT || "").trim(),
		env: process.env.TRADING_ENV || "",
		apiKey: (process.env.TRADING_API_KEY || "").trim(),
		secret: (process.env.TRADING_API_SECRET || "").trim(),
		privateKeyPath: (process.env.TRADING_PRIVATE_KEY_PATH || "").trim(),
	};
}

export const BASE_URL = "https://api.binance.com";

export const DAY_MS = 24 * 60 * 60 * 1000;
