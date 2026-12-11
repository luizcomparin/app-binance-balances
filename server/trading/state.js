// Estado da negociação em memória. NUNCA é gravado: o server sempre sobe em "Somente leitura".
import crypto from "node:crypto";

let enabled = false;

export const isTradingEnabled = () => enabled;
export function setTradingEnabled(value) {
	enabled = Boolean(value);
}

// Token da sessão: novo a cada vez que o server sobe; a página o lê em GET /trading/status (outro site não
// consegue ler: o CORS bloqueia) e o manda no cabeçalho X-App-Token em toda rota de negociação.
export const SESSION_TOKEN = crypto.randomBytes(32).toString("hex");
