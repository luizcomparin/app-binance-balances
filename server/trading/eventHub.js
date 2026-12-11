// Canal SSE da negociação (GET /trading/events): repassa às páginas abertas o status do tempo real da conta e os
// eventos já lidos (userEvents.js). Sem .env nem rede: testado em test/server/tradingEventHub.test.js.
// Os eventos só disparam releituras na página; os números vêm sempre das consultas REST.
export function createEventHub({ keepAliveMs = 25_000 } = {}) {
	const clients = new Set();
	let keepAlive = null;

	const write = (res, chunk) => {
		try {
			res.write(chunk);
		} catch {
			// conexão cortada: o "close" da resposta tira o cliente
		}
	};
	const frame = (type, data) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;

	function stopKeepAlive() {
		if (!clients.size && keepAlive) {
			clearInterval(keepAlive);
			keepAlive = null;
		}
	}

	return {
		/** Registra a página. initial: [[type, data], ...] mandados logo ao conectar. */
		add(res, initial = []) {
			res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache", Connection: "keep-alive" });
			write(res, "retry: 3000\n\n");
			clients.add(res);
			res.on("error", () => {});
			res.on("close", () => {
				clients.delete(res);
				stopKeepAlive();
			});
			for (const [type, data] of initial) write(res, frame(type, data));
			if (!keepAlive) keepAlive = setInterval(() => clients.forEach((c) => write(c, ": ping\n\n")), keepAliveMs);
		},
		broadcast(type, data) {
			const chunk = frame(type, data);
			clients.forEach((c) => write(c, chunk));
		},
		/** Encerra todas as conexões (modo desligado): a página não fica com um canal da negociação aberto. */
		closeAll(type, data) {
			for (const c of [...clients]) {
				if (type) write(c, frame(type, data));
				try {
					c.end();
				} catch {
					// já encerrada
				}
				clients.delete(c);
			}
			stopKeepAlive();
		},
		size: () => clients.size,
	};
}
