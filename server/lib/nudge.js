// "Cutucão": junta pedidos em rajada numa execução só, delayMs depois do primeiro, e nunca roda duas vezes em menos de
// minGapMs (o pedido que chega antes disso espera, não se perde). Usado para reler a conta quando chega um evento dela.
export function createNudge(run, { delayMs, minGapMs }) {
	let timer = null;
	let lastRunAt = -Infinity;
	return () => {
		if (timer) return; // a execução já marcada ainda não leu nada: ela cobre este pedido
		timer = setTimeout(() => {
			timer = null;
			lastRunAt = Date.now();
			run();
		}, Math.max(delayMs, lastRunAt + minGapMs - Date.now()));
	};
}
