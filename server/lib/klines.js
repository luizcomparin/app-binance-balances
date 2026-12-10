// Velas da Binance → pontos do gráfico de preço. Funções puras, usadas pela rota /price-chart
// (server/services/priceChart.js) e pelo tempo real (server/services/live.js).

// Linha de vela da Binance (REST /klines ou stream, ver klineToRow) → ponto do gráfico { time, open, high, low,
// close, volume, buyVolume }, em USDT (no par invertido, 1/preço; no USDT/BRL, em reais)
export function klineRowToPoint(k, { inverted = false, usdtQuoted = false } = {}) {
	const [open, high, low, close] = [k[1], k[2], k[3], k[4]].map(Number);
	// volume negociado em USDT: volume da moeda de cotação (k[7]); no par invertido e no USDT/BRL o USDT
	// é a base (k[5])
	const volume = Number(inverted || usdtQuoted ? k[5] : k[7]) || 0;
	// volume das compras agressivas (a mercado) da moeda, em USDT (indicador CVD/Delta): é o "taker buy"
	// da cotação (k[10]); no par invertido, comprar USDT é vender a moeda, então é o resto do volume (k[9] = USDT comprado);
	// no USDT/BRL a moeda é o próprio USDT (k[9])
	const buyVolume = usdtQuoted
		? Number(k[9]) || 0
		: inverted
			? Math.max(0, volume - (Number(k[9]) || 0))
			: Number(k[10]) || 0;
	if (!inverted) return { time: k[0], open, high, low, close, volume, buyVolume };
	// par invertido (USDT/X): 1/preço — máxima e mínima trocam de lugar
	const inv = (v) => (v ? 1 / v : 0);
	return { time: k[0], open: inv(open), high: inv(low), low: inv(high), close: inv(close), volume, buyVolume };
}

// Encaixa a vela em andamento no fim das velas: mesma abertura substitui a última, a seguinte entra no fim.
// Devolve o novo array, ou null se ela for mais antiga que a última ou se faltarem velas entre as duas (mais de
// 1,5 vela de distância, medida pelas duas últimas): encaixar aí deixaria um buraco escondido no gráfico.
// (A página faz o mesmo em public/components/price-chart/liveCandle.js, com a detecção de buraco.)
export function mergeLivePoint(points, point) {
	if (!point) return null;
	if (!points.length) return [point];
	const last = points.at(-1);
	if (point.time < last.time) return null;
	if (point.time === last.time) return [...points.slice(0, -1), point];
	const step = points.length > 1 ? last.time - points.at(-2).time : 0;
	if (step && point.time - last.time > step * 1.5) return null;
	return [...points, point];
}
