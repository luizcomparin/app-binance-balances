// Cliente de streams públicos da Binance (WebSocket, sem chave): uma conexão com streams combinados, assinados
// e cancelados conforme a lista pedida (setStreams). Reconecta sozinho, com espera crescente, e renova a conexão
// antes das 24 h em que a Binance a derruba. Usa o WebSocket nativo do Node (22+), sem dependência.
//
// Limites respeitados (ver docs/referencia/integracoes-externas.md): no máximo 5 mensagens por segundo enviadas
// à Binance (aqui, 1 a cada 250 ms) e até 1024 streams por conexão. Os pings da Binance são respondidos pelo
// próprio WebSocket do Node.

const MAX_LIFETIME_MS = 23 * 60 * 60 * 1000; // a Binance encerra a conexão com 24 h
const SEND_GAP_MS = 250; // intervalo entre mensagens enviadas (≤ 4 por segundo)
const PARAMS_PER_MESSAGE = 100; // streams por SUBSCRIBE/UNSUBSCRIBE
export const MAX_STREAMS = 1024;

// Espera antes da tentativa `attempt` (0, 1, 2...): 1 s, 2 s, 4 s... até 30 s
export function reconnectDelay(attempt) {
	return Math.min(30000, 1000 * 2 ** Math.max(0, attempt));
}

// Streams a assinar e a cancelar para sair de `current` e chegar em `wanted` (dois Set)
export function diffStreams(current, wanted) {
	return {
		add: [...wanted].filter((s) => !current.has(s)),
		remove: [...current].filter((s) => !wanted.has(s)),
	};
}

/**
 * name: nome nos logs; url: endpoint de streams combinados (ex.: wss://stream.binance.com:9443/stream);
 * onMessage(data, stream): cada evento recebido; onStatus(status): "connecting" | "live" | "reconnecting" | "off".
 * Devolve { setStreams(list) }: lista vazia fecha a conexão.
 */
export function createStreamClient({ name, url, onMessage, onStatus = () => {} }) {
	let wanted = new Set();
	let active = new Set(); // assinados na conexão atual
	let ws = null;
	let ready = false;
	let attempt = 0;
	let retryTimer = null;
	let lifeTimer = null;
	let sendTimer = null;
	let nextId = 1;
	const queue = [];

	function pump() {
		if (sendTimer || !queue.length) return;
		if (!ready) {
			queue.length = 0;
			return;
		}
		ws.send(JSON.stringify(queue.shift()));
		sendTimer = setTimeout(() => {
			sendTimer = null;
			pump();
		}, SEND_GAP_MS);
	}

	function request(method, params) {
		for (let i = 0; i < params.length; i += PARAMS_PER_MESSAGE) {
			queue.push({ method, params: params.slice(i, i + PARAMS_PER_MESSAGE), id: nextId++ });
		}
		pump();
	}

	function apply() {
		if (!ready) return;
		const { add, remove } = diffStreams(active, wanted);
		if (remove.length) request("UNSUBSCRIBE", remove);
		if (add.length) request("SUBSCRIBE", add);
		active = new Set(wanted);
	}

	function connect() {
		retryTimer = null;
		if (!wanted.size || ws) return;
		onStatus(attempt ? "reconnecting" : "connecting");
		const socket = new WebSocket(url);
		ws = socket;
		socket.addEventListener("open", () => {
			if (ws !== socket) return;
			ready = true;
			attempt = 0;
			active = new Set();
			apply();
			onStatus("live");
			lifeTimer = setTimeout(() => socket.close(), MAX_LIFETIME_MS);
		});
		socket.addEventListener("message", (e) => {
			let msg;
			try {
				msg = JSON.parse(e.data);
			} catch {
				return;
			}
			if (msg?.error) console.warn(`[stream ${name}] ${msg.error.msg || JSON.stringify(msg.error)}`);
			else if (msg?.data) onMessage(msg.data, msg.stream);
		});
		socket.addEventListener("error", () => {}); // o "close" vem logo depois e cuida da reconexão
		socket.addEventListener("close", () => {
			if (ws !== socket) return;
			ws = null;
			ready = false;
			active = new Set();
			queue.length = 0;
			clearTimeout(lifeTimer);
			if (wanted.size) {
				onStatus("reconnecting");
				retryTimer = setTimeout(connect, reconnectDelay(attempt++));
			} else {
				attempt = 0;
				onStatus("off");
			}
		});
	}

	return {
		setStreams(list) {
			wanted = new Set(list.slice(0, MAX_STREAMS));
			if (!wanted.size) {
				clearTimeout(retryTimer);
				retryTimer = null;
				if (ws) ws.close();
				else onStatus("off");
				return;
			}
			if (ws) apply();
			else if (!retryTimer) connect();
		},
	};
}
