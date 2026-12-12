// Assinatura da negociação (server/trading/signing.js): HMAC, Ed25519 e RSA.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { buildSignedQuery, createSigner } from "../../server/trading/signing.js";

test("HMAC: confere com o exemplo da documentação da Binance", () => {
	const signer = createSigner("NhqPtmdSJYdKjVHjA7PZj4Mge3R5YNiP1e3UZjInClVN65XAbvqqM6A7H5fATj0j");
	assert.equal(signer.type, "hmac");
	const payload = "symbol=LTCBTC&side=BUY&type=LIMIT&timeInForce=GTC&quantity=1&price=0.1&recvWindow=5000&timestamp=1499827319559";
	assert.equal(signer.sign(payload), "c8db56825ae71d6d79447849e617115f4a920fa2acdcab2b053c4b2838bd6b71");
});

test("Ed25519: assinatura base64 que a chave pública confirma", () => {
	const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
	const pem = privateKey.export({ type: "pkcs8", format: "pem" });
	const signer = createSigner(pem);
	assert.equal(signer.type, "ed25519");
	const payload = "symbol=BTCUSDT&side=SELL&timestamp=1";
	const sig = signer.sign(payload);
	assert.ok(crypto.verify(null, Buffer.from(payload), publicKey, Buffer.from(sig, "base64")));
});

test("RSA: assinatura SHA-256 base64", () => {
	const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
	const signer = createSigner(privateKey.export({ type: "pkcs8", format: "pem" }));
	assert.equal(signer.type, "rsa");
	const sig = signer.sign("a=1");
	assert.ok(crypto.verify("sha256", Buffer.from("a=1"), publicKey, Buffer.from(sig, "base64")));
});

test("createSigner: recusa chave pública, secret com caracteres inválidos e outros tipos", () => {
	const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
	assert.throws(() => createSigner(publicKey.export({ type: "spki", format: "pem" })), /PRIVADA/);
	assert.throws(() => createSigner("abc"), /Secret Key inválida/);
	assert.throws(() => createSigner("secret com espaço e muitos caracteres"), /Secret Key inválida/);
	const ec = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" });
	assert.throws(() => createSigner(ec), /não suportado/);
	assert.ok(privateKey); // (gerada só para o par)
});

test("buildSignedQuery: assina a query na ordem dada e codifica a assinatura para URL", () => {
	const signer = { type: "fake", sign: (p) => `${p.length}+/=` };
	const q = buildSignedQuery({ symbol: "BTCUSDT", timestamp: 5 }, signer);
	assert.equal(q, "symbol=BTCUSDT&timestamp=5&signature=26%2B%2F%3D"); // 26 = tamanho de "symbol=BTCUSDT&timestamp=5"
});
