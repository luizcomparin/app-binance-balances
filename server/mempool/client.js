// API pública da mempool.space (dados da rede Bitcoin: hashrate, dificuldade): sem chave, só leitura.
// Eles não publicam um limite fixo; o app faz pouquíssimas chamadas (uma a cada várias horas), então
// ficamos em 10 por minuto.
import { createRateLimiter, limitedFetch } from "../lib/rateLimit.js";

const BASE_URL = "https://mempool.space";

const limiter = createRateLimiter({ name: "mempool.space", maxRequests: 10, windowMs: 60000 });

export async function mempoolGet(pathAndQuery) {
	const res = await limitedFetch([limiter], `${BASE_URL}${pathAndQuery}`);
	if (!res.ok) {
		const err = new Error(`mempool.space respondeu ${res.status}: ${(await res.text()).slice(0, 200)}`);
		err.status = res.status;
		throw err;
	}
	return res.json();
}
