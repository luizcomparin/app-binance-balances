// Livro de ordens ao vivo (rota GET /order-book/:asset, Server-Sent Events): a boleta abre uma conexão e recebe
//   - "book": { symbol, step, bids, asks, last }: ofertas agrupadas pelo passo pedido, no máximo 2 vezes por segundo;
//   - "status": { status, message }: "connecting" | "live" | "reconnecting" | "error".
// Dados públicos do mercado real (sem chave). O livro completo fica no server (server/lib/orderBook.js): foto REST
// (peso 250) + stream de diferenças. UMA conexão WebSocket própria, só enquanto houver livro aberto em alguma página.
// createOrderBookHub recebe as dependências: testado sem rede em test/server/orderBook.test.js.
import { createOrderBook } from "../lib/orderBook.js";
import { parseMiniTicker } from "../stream/marketStore.js";
import { createStreamClient, reconnectDelay } from "../stream/streamClient.js";

const SPOT_STREAM_URL = "wss://stream.binance.com:9443/stream";
const DEPTH = 5000; // máximo da Binance: permite agrupar em passos grandes
const ROWS = 40; // linhas por lado mandadas à página
const FLUSH_MS = 500;
const KEEPALIVE_MS = 15 * 1000;
const FIRST_EVENT_WAIT_MS = 1500; // par parado: sem evento nesse tempo, busca a foto assim mesmo
const RELEASE_MS = 10 * 1000; // sem página: espera antes de descartar (trocar o agrupamento reabre a conexão)
const STABLE_MS = 60 * 1000; // sincronizado por esse tempo: a espera entre fotos volta ao início

/** createStream({ onMessage, onStatus }) → { setStreams }; getSnapshot(symbol, limit) → resposta de
 * /api/v3/depth, mais `last` (último preço: o miniTicker só chega quando sai um negócio). */
export function createOrderBookHub({ createStream, getSnapshot, depth = DEPTH }) {
	const entries = new Map(); // SYMBOL -> livro acompanhado (ver acquire)
	let streamStatus = "off";
	let flushTimer = null;
	let keepAliveTimer = null;

	const stream = createStream({
		onMessage(data) {
			const entry = entries.get(data?.s);
			if (!entry) return;
			const ticker = parseMiniTicker(data);
			if (ticker) {
				entry.last = ticker.price;
				entry.dirty = true;
			} else if (data.e === "depthUpdate") onDepth(entry, data);
		},
		onStatus(next) {
			streamStatus = next;
			for (const entry of entries.values()) sendStatus(entry);
		},
	});

	function write(res, text) {
		if (!res.writableEnded && !res.destroyed) res.write(text);
	}
	const send = (res, event, data) => write(res, `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

	function statusOf(entry) {
		if (entry.error) return { status: "error", message: entry.error };
		if (streamStatus === "reconnecting") return { status: "reconnecting" };
		return { status: entry.synced && streamStatus === "live" ? "live" : "connecting" };
	}
	function sendStatus(entry) {
		for (const c of entry.clients) send(c.res, "status", statusOf(entry));
	}

	function onDepth(entry, event) {
		if (!entry.synced) {
			entry.buffer.push(event);
			if (!entry.loading && !entry.retryTimer) load(entry);
			return;
		}
		if (entry.book.applyEvent(event)) entry.dirty = true;
		else resync(entry);
	}

	// outra foto, com espera crescente (cada uma pesa 250); os eventos que chegam até lá ficam no buffer
	function resync(entry) {
		if (entry.synced && Date.now() - entry.syncedAt > STABLE_MS) entry.attempt = 0;
		entry.synced = false;
		entry.buffer = [];
		clearTimeout(entry.retryTimer);
		entry.retryTimer = setTimeout(() => {
			entry.retryTimer = null;
			load(entry);
		}, reconnectDelay(entry.attempt++));
		sendStatus(entry);
	}

	async function load(entry) {
		entry.loading = true;
		try {
			const snapshot = await getSnapshot(entry.symbol, depth);
			if (entries.get(entry.symbol) !== entry) return; // descartado enquanto buscava
			entry.book.applySnapshot(snapshot);
			entry.last ??= snapshot.last ?? null;
			entry.error = null;
			if (!entry.buffer.every((e) => entry.book.applyEvent(e))) return resync(entry);
			entry.buffer = [];
			entry.synced = true;
			entry.syncedAt = Date.now();
			entry.dirty = true;
			sendStatus(entry);
			flush();
		} catch (err) {
			if (entries.get(entry.symbol) !== entry) return;
			entry.error = `Livro de ordens indisponível: ${bookErrorMessage(err)}`;
			resync(entry);
		} finally {
			entry.loading = false;
		}
	}

	function sendBook(entry, client) {
		const top = entry.book.top(client.step, ROWS);
		send(client.res, "book", { symbol: entry.symbol, step: client.step, ...top, last: entry.last });
	}

	function flush() {
		for (const entry of entries.values()) {
			if (!entry.synced || !entry.dirty) continue;
			entry.dirty = false;
			for (const c of entry.clients) sendBook(entry, c);
			if (entry.book.isThin()) resync(entry);
		}
	}

	function sync() {
		stream.setStreams([...entries.keys()].flatMap((s) => [`${s.toLowerCase()}@depth@100ms`, `${s.toLowerCase()}@miniTicker`]));
		if (entries.size) {
			flushTimer ??= setInterval(flush, FLUSH_MS);
			keepAliveTimer ??= setInterval(() => {
				for (const entry of entries.values()) for (const c of entry.clients) write(c.res, ": ping\n\n");
			}, KEEPALIVE_MS);
		} else {
			clearInterval(flushTimer);
			clearInterval(keepAliveTimer);
			flushTimer = keepAliveTimer = null;
		}
	}

	function release(entry) {
		clearTimeout(entry.retryTimer);
		clearTimeout(entry.firstTimer);
		entries.delete(entry.symbol);
		sync();
	}

	function acquire(symbol) {
		const existing = entries.get(symbol);
		if (existing) return existing;
		const entry = {
			symbol,
			book: createOrderBook(depth),
			synced: false, // foto aplicada e eventos em sequência
			syncedAt: 0,
			loading: false,
			attempt: 0,
			firstTimer: null,
			retryTimer: null,
			releaseTimer: null,
			buffer: [], // eventos que chegaram antes da foto
			last: null, // último preço negociado
			error: null,
			dirty: false, // há novidade a mandar
			clients: new Set(), // { res, step }
		};
		entry.firstTimer = setTimeout(() => {
			if (!entry.synced && !entry.loading && !entry.retryTimer) load(entry);
		}, FIRST_EVENT_WAIT_MS);
		entries.set(symbol, entry);
		sync();
		return entry;
	}

	return {
		/** Abre a conexão SSE de uma página com o livro do par, agrupado em faixas de `step`. */
		open(res, { symbol, step }) {
			res.writeHead(200, {
				"Content-Type": "text/event-stream; charset=utf-8",
				"Cache-Control": "no-cache",
				Connection: "keep-alive",
			});
			res.write("retry: 3000\n\n");
			const entry = acquire(symbol);
			const client = { res, step };
			entry.clients.add(client);
			clearTimeout(entry.releaseTimer);
			res.on("error", () => {});
			res.on("close", () => {
				entry.clients.delete(client);
				if (entry.clients.size) return;
				clearTimeout(entry.releaseTimer);
				entry.releaseTimer = setTimeout(() => release(entry), RELEASE_MS);
			});
			send(res, "status", statusOf(entry));
			if (entry.synced) sendBook(entry, client);
		},
	};
}

// erro da Binance vem como texto JSON ({ code, msg })
function bookErrorMessage(err) {
	try {
		const { code, msg } = JSON.parse(err.message);
		return code === -1121 ? "par inexistente na Binance." : msg || err.message;
	} catch {
		return err.message;
	}
}

// instância real, criada no primeiro uso (os testes importam este arquivo sem .env nem rede)
let hub = null;
export async function openOrderBook(res, options) {
	if (!hub) {
		const { publicGet } = await import("../binance/client.js");
		hub ??= createOrderBookHub({
			createStream: (handlers) => createStreamClient({ name: "livro", url: SPOT_STREAM_URL, ...handlers }),
			async getSnapshot(symbol, limit) {
				const [depth, ticker] = await Promise.all([
					publicGet(`/api/v3/depth?symbol=${symbol}&limit=${limit}`),
					publicGet(`/api/v3/ticker/price?symbol=${symbol}`),
				]);
				return { ...depth, last: Number(ticker.price) || null };
			},
		});
	}
	hub.open(res, options);
}
