// User data stream da conta de negociação pela WebSocket API (userDataStream.subscribe.signature), com as
// dependências recebidas (WebSocket, contexto, relógio): testável sem rede. É a única conexão WebSocket da
// negociação; os streams públicos continuam em server/stream/streamClient.js.
// Regras (todas em test/server/tradingUserStream.test.js):
//   - "live" só depois de a Binance confirmar a inscrição (subscriptionId);
//   - heartbeat (session.status a cada 60 s): sem resposta em 15 s, a conexão é dada como morta e refeita;
//   - renova a conexão antes das 24 h, e reconecta em serverShutdown / eventStreamTerminated / queda, com espera
//     crescente (reconnectDelay). Conexão que falha antes de abrir, ou não abre em 15 s, também conta como queda;
//   - erro de chave/assinatura/permissão PARA as tentativas (status "error"), em vez de insistir;
//   - depois de cada (re)inscrição emite { kind: "resync" }: eventos podem ter sido perdidos no intervalo;
//   - mensagem ilegível ou evento com formato inesperado = { kind: "invalid" } (a página recarrega tudo).
import { reconnectDelay } from "../stream/streamClient.js";
import { buildSubscribeParams, isFatalSubscribeError, parseUserEvent } from "./userEvents.js";

export function createUserStream({
	WebSocketImpl = globalThis.WebSocket,
	getContext,
	onEvent = () => {},
	onStatus = () => {},
	now = () => Date.now(), // hora usada na ASSINATURA: a da Binance (relógio local corrigido), não a do PC cru
	resyncClock = async () => {}, // mede de novo a diferença de relógio (chamado quando a Binance responde -1021)
	maxClockFailures = 3, // -1021 seguidos mesmo depois de ressincronizar: para com erro (não insiste para sempre)
	heartbeatMs = 60_000,
	heartbeatTimeoutMs = 15_000,
	openTimeoutMs = 15_000, // conexão que não abre nesse tempo: desiste dela e tenta outra
	lifetimeMs = 23 * 60 * 60 * 1000, // a Binance encerra a conexão com 24 h
	log = (msg) => console.warn(`[conta ao vivo] ${msg}`),
}) {
	let running = false;
	let ws = null;
	let subscribed = false;
	let attempt = 0;
	let clockFailures = 0;
	let awaitingResync = false; // reconexão só depois de a ressincronização do relógio terminar
	let nextId = 1;
	let subscribeId = null;
	let pendingBeat = null; // id do session.status aguardando resposta
	let timers = { retry: null, life: null, beat: null, beatTimeout: null, subscribeTimeout: null, open: null };
	let state = { status: "off", error: null };

	function setStatus(status, error = null) {
		if (state.status === status && state.error === error) return;
		state = { status, error };
		onStatus({ ...state });
	}

	function clearTimers() {
		clearTimeout(timers.retry);
		clearTimeout(timers.life);
		clearInterval(timers.beat);
		clearTimeout(timers.beatTimeout);
		clearTimeout(timers.subscribeTimeout);
		clearTimeout(timers.open);
		timers = { retry: null, life: null, beat: null, beatTimeout: null, subscribeTimeout: null, open: null };
	}

	function send(socket, msg) {
		try {
			socket.send(JSON.stringify(msg));
			return true;
		} catch (err) {
			log(`falha ao enviar: ${err.message}`);
			drop(socket);
			return false;
		}
	}

	function connect() {
		timers.retry = null;
		if (!running || ws) return;
		if (typeof WebSocketImpl !== "function") {
			// ex.: Node sem WebSocket nativo (antes do 22): erro claro em vez de tentar para sempre
			stopWithError("Este Node não tem WebSocket nativo: use o Node 22 ou mais novo para o tempo real da conta.");
			return;
		}
		const ctx = getContext();
		if (ctx.error || ctx.tradingError || !ctx.configured || !ctx.wsUrl) {
			setStatus("error", ctx.error || ctx.tradingError || "Chave de negociação não configurada.");
			running = false;
			return;
		}
		setStatus(attempt ? "reconnecting" : "connecting");
		subscribed = false;
		let socket;
		try {
			socket = new WebSocketImpl(ctx.wsUrl);
		} catch (err) {
			log(`não abriu a conexão: ${err.message}`);
			scheduleReconnect();
			return;
		}
		ws = socket;
		timers.open = setTimeout(() => {
			log(`a conexão não abriu em ${openTimeoutMs / 1000} s: tentando de novo`);
			drop(socket);
		}, openTimeoutMs);
		socket.addEventListener("open", () => {
			if (ws !== socket) return;
			clearTimeout(timers.open);
			let params;
			try {
				params = buildSubscribeParams({ apiKey: ctx.apiKey, signer: ctx.signer, timestamp: Math.round(now()) });
			} catch (err) {
				stopWithError(err.message);
				return;
			}
			subscribeId = `sub-${nextId++}`;
			if (!send(socket, { id: subscribeId, method: "userDataStream.subscribe.signature", params })) return;
			// sem resposta da inscrição no prazo (conexão meio aberta, mensagem perdida): refaz a conexão
			timers.subscribeTimeout = setTimeout(() => {
				if (ws !== socket || subscribed) return;
				log(`sem resposta à inscrição em ${heartbeatTimeoutMs / 1000} s: reconectando`);
				drop(socket);
			}, heartbeatTimeoutMs);
		});
		socket.addEventListener("message", (e) => onMessage(socket, e.data));
		// conexão que falha antes de abrir (recusada, DNS, HTTP 5xx): o WebSocket do Node 22 só dispara "error", sem "close"
		socket.addEventListener("error", () => drop(socket));
		socket.addEventListener("close", () => closed(socket));
	}

	function onMessage(socket, data) {
		if (ws !== socket) return;
		let msg;
		try {
			msg = JSON.parse(data);
		} catch {
			log("mensagem ilegível da Binance: reconectando");
			onEvent({ kind: "invalid" });
			drop(socket);
			return;
		}
		if (msg?.id != null) return onResponse(socket, msg);
		if (msg?.event) return onAccountEvent(socket, msg.event);
		log(`mensagem sem id nem evento: ${JSON.stringify(msg).slice(0, 120)}`);
	}

	function onResponse(socket, msg) {
		if (msg.id === subscribeId) {
			clearTimeout(timers.subscribeTimeout);
			if (msg.status === 200 && Number.isInteger(msg.result?.subscriptionId)) {
				subscribed = true;
				attempt = 0;
				clockFailures = 0;
				setStatus("live");
				onEvent({ kind: "resync" }); // o que aconteceu antes/entre conexões não chegou como evento
				timers.life = setTimeout(() => drop(socket), lifetimeMs);
				timers.beat = setInterval(() => heartbeat(socket), heartbeatMs);
				return;
			}
			const error = msg.error || { msg: `resposta inesperada (status ${msg.status})` };
			if (isFatalSubscribeError(error)) return stopWithError(`A Binance recusou a inscrição: ${error.msg} (${error.code})`);
			if (Number(error.code) === -1021) {
				// relógio fora da janela: mede de novo a diferença antes de tentar outra vez
				if (++clockFailures >= maxClockFailures) {
					return stopWithError(`O relógio do computador está fora de sincronia com a Binance (${error.msg}). Acerte o relógio do Windows e ligue o modo de novo.`);
				}
				log(`relógio fora da janela (-1021): ressincronizando e tentando de novo`);
				awaitingResync = true;
				drop(socket); // fecha sem agendar a reconexão: ela vem quando a ressincronização terminar
				resyncClock()
					.catch((err) => log(`não foi possível ressincronizar o relógio: ${err.message}`))
					.finally(() => {
						awaitingResync = false;
						if (running && !ws && !timers.retry) scheduleReconnect();
					});
				return;
			}
			log(`inscrição recusada: ${error.msg}; tentando de novo`);
			drop(socket);
			return;
		}
		if (msg.id === pendingBeat) {
			pendingBeat = null;
			clearTimeout(timers.beatTimeout);
			if (msg.status !== 200 || msg.result?.userDataStream !== true) {
				log("a sessão não tem mais a inscrição da conta: reconectando");
				drop(socket);
			}
		}
	}

	function onAccountEvent(socket, raw) {
		if (!subscribed) return log("evento antes da confirmação da inscrição (ignorado)");
		let ev;
		try {
			ev = parseUserEvent(raw);
		} catch (err) {
			log(`${err.message}`);
			onEvent({ kind: "invalid" });
			return;
		}
		if (ev.kind === "terminated" || ev.kind === "shutdown") {
			log(ev.kind === "terminated" ? "inscrição encerrada pela Binance: reinscrevendo" : "servidor vai desligar: reconectando");
			drop(socket, { immediate: true });
			return;
		}
		if (ev.kind === "other") return log(`evento desconhecido: ${ev.type}`);
		onEvent(ev);
	}

	function heartbeat(socket) {
		if (ws !== socket || pendingBeat) return;
		pendingBeat = `beat-${nextId++}`;
		if (!send(socket, { id: pendingBeat, method: "session.status" })) return;
		timers.beatTimeout = setTimeout(() => {
			if (ws !== socket) return;
			log(`sem resposta ao heartbeat em ${heartbeatTimeoutMs / 1000} s: reconectando`);
			drop(socket);
		}, heartbeatTimeoutMs);
	}

	// Fecha e já trata como fechada (o "close" de uma conexão morta pode nunca vir)
	function drop(socket, { immediate = false } = {}) {
		if (ws !== socket) return;
		closed(socket, { immediate }); // antes do close(): ele pode disparar "error" de novo, já ignorado
		try {
			socket.close();
		} catch {
			// já fechada
		}
	}

	function closed(socket, { immediate = false } = {}) {
		if (ws !== socket) return;
		ws = null;
		subscribed = false;
		pendingBeat = null;
		clearTimers();
		if (!running) setStatus("off");
		else if (awaitingResync) setStatus("reconnecting"); // a ressincronização em andamento agenda a reconexão
		else scheduleReconnect(immediate);
	}

	function scheduleReconnect(immediate = false) {
		setStatus("reconnecting");
		timers.retry = setTimeout(connect, immediate ? 0 : reconnectDelay(attempt++));
	}

	function stopWithError(message) {
		running = false;
		const socket = ws;
		ws = null;
		clearTimers();
		try {
			socket?.close();
		} catch {
			// já fechada
		}
		setStatus("error", message);
	}

	return {
		start() {
			if (running) return;
			running = true;
			attempt = 0;
			clockFailures = 0;
			connect();
		},
		stop() {
			running = false;
			clearTimers();
			const socket = ws;
			if (socket) {
				if (subscribed) send(socket, { id: `unsub-${nextId++}`, method: "userDataStream.unsubscribe" });
				drop(socket);
			} else setStatus("off");
		},
		status: () => ({ ...state }),
	};
}
