// Assinatura das requisições de negociação (módulo puro: sem rede e sem .env).
// A Binance aceita três tipos de chave:
//   - HMAC (gerada pela Binance; descontinuada): secret em texto, assinatura hex;
//   - Ed25519 (recomendada) e RSA (geradas por você): chave privada em PEM, assinatura base64.
// O tipo é deduzido do segredo: PEM = chave assimétrica (Ed25519 ou RSA, pelo próprio arquivo); senão, HMAC.
import crypto from "node:crypto";

const HMAC_SECRET_PATTERN = /^[A-Za-z0-9]{16,128}$/;

/** Cria o assinante a partir do segredo (secret HMAC ou chave privada PEM). Lança erro em PT-BR se inválido. */
export function createSigner(secret) {
	const text = String(secret ?? "").trim();
	if (text.includes("-----BEGIN")) {
		let key;
		try {
			key = crypto.createPrivateKey(text);
		} catch {
			throw new Error("Chave privada inválida: confira o arquivo .pem (precisa ser a chave PRIVADA, não a pública).");
		}
		const type = key.asymmetricKeyType;
		if (type === "ed25519") {
			return { type: "ed25519", sign: (payload) => crypto.sign(null, Buffer.from(payload), key).toString("base64") };
		}
		if (type === "rsa") {
			return { type: "rsa", sign: (payload) => crypto.sign("sha256", Buffer.from(payload), key).toString("base64") };
		}
		throw new Error(`Tipo de chave não suportado (${type}): use Ed25519 (recomendado) ou RSA.`);
	}
	if (!HMAC_SECRET_PATTERN.test(text)) throw new Error("Secret Key inválida: deve ter só letras e números.");
	return { type: "hmac", sign: (payload) => crypto.createHmac("sha256", text).update(payload).digest("hex") };
}

/** Monta a query assinada: os parâmetros (na ordem dada) + signature, com a assinatura codificada para URL. */
export function buildSignedQuery(params, signer) {
	const query = new URLSearchParams(params);
	const signature = signer.sign(query.toString());
	query.append("signature", signature); // URLSearchParams codifica o base64 ("+", "/", "=")
	return query.toString();
}
