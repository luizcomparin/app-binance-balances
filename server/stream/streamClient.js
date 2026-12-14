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
// conexão "meio aberta" (rede trocou, computador voltou da suspensão): sem close nem mensagem. Sem nada chegando por
// esse tempo, derruba e reconecta (as velas chegam a cada ~2 s e o mark price a cada 1 s; uma moeda parada sozinha
// pode ficar quieta, e o custo de um alarme falso é só uma reconexão)
const SILENCE_MS = 2 * 60 * 1000;
const OPEN_TIMEOUT_MS = 15 * 1000; // conexão que não abre nesse tempo: desiste dela e tenta outra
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
	let openTimer = null;
	let sendTimer = null;
	let watchdog = null;
	let lastMessageAt = 0;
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
		openTimer = setTimeout(() => {
			console.warn(`[stream ${name}] a conexão não abriu em ${OPEN_TIMEOUT_MS / 1000} s: tentando de novo`);
			drop(socket);
		}, OPEN_TIMEOUT_MS);
		socket.addEventListener("open", () => {
			if (ws !== socket) return;
			clearTimeout(openTimer);
			ready = true;
			attempt = 0;
			active = new Set();
			apply();
			onStatus("live");
			lifeTimer = setTimeout(() => renew(socket), MAX_LIFETIME_MS);
			lastMessageAt = Date.now();
			watchdog = setInterval(() => {
				if (Date.now() - lastMessageAt > SILENCE_MS) {
					console.warn(`[stream ${name}] sem mensagens há ${SILENCE_MS / 1000} s: reconectando`);
					drop(socket);
				}
			}, SILENCE_MS / 4);
		});
		socket.addEventListener("message", (e) => {
			if (ws !== socket) return; // conexão já descartada (ex.: pelo watchdog)
			lastMessageAt = Date.now();
			let msg;
			try {
				msg = JSON.parse(e.data);
			} catch {
				return;
			}
			if (msg?.error) console.warn(`[stream ${name}] ${msg.error.msg || JSON.stringify(msg.error)}`);
			else if (msg?.data) onMessage(msg.data, msg.stream);
		});
		// conexão que falha antes de abrir (recusada, DNS, HTTP 5xx): o WebSocket do Node 22 só dispara "error", sem "close".
		// Esperar o "close" deixaria o stream em "reconnecting" para sempre
		socket.addEventListener("error", () => drop(socket));
		socket.addEventListener("close", () => closed(socket));
	}

	// Fecha a conexão e já a trata como fechada: o "close" pode levar segundos (espera a resposta do outro lado, ou
	// nunca vem numa conexão morta), e nesse meio tempo uma assinatura nova iria para um socket que está fechando
	function drop(socket) {
		if (ws !== socket) return;
		closed(socket); // antes do close(): ele pode disparar "error" de novo, já ignorado
		socket.close();
	}

	// Renovação programada (antes das 24 h): reconecta na hora, com status "connecting". Não é queda, e
	// "reconnecting" desligaria a negociação na página (public/core/liveTrading.js)
	function renew(socket) {
		if (ws !== socket) return;
		socket.close();
		release();
		connect();
	}

	// a conexão acabou (fechou, caiu ou foi dada como morta): limpa e reconecta se ainda há streams pedidos.
	// Só vale para a conexão atual (um "close" atrasado de uma conexão já descartada é ignorado)
	function closed(socket) {
		if (ws !== socket) return;
		release();
		if (wanted.size) {
			onStatus("reconnecting");
			retryTimer = setTimeout(connect, reconnectDelay(attempt++));
		} else {
			attempt = 0;
			onStatus("off");
		}
	}

	function release() {
		ws = null;
		ready = false;
		active = new Set();
		queue.length = 0;
		clearTimeout(lifeTimer);
		clearTimeout(openTimer);
		clearInterval(watchdog);
	}

	return {
		setStreams(list) {
			wanted = new Set(list.slice(0, MAX_STREAMS));
			if (!wanted.size) {
				clearTimeout(retryTimer);
				retryTimer = null;
				if (ws) drop(ws);
				else onStatus("off");
				return;
			}
			if (ws) apply();
			else if (!retryTimer) connect();
		},
	};
}
