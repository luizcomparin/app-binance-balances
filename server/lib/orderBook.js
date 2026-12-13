// Livro de ofertas de um par em memória (puro: sem rede): foto REST (/api/v3/depth) + diferenças do stream
// (<par>@depth), com a conferência de sequência que a Binance exige. Preços guardados em inteiros (× 1e8), para
// agrupar por passo sem erro de ponto flutuante. Ver docs/funcionalidades/livro-de-ordens.md.

const SCALE = 1e8; // a Binance usa no máximo 8 casas
const toUnits = (v) => Math.round(Number(v) * SCALE);

// a foto traz no máximo `depth` níveis por lado; com menos do que esta parte sobrando, é hora de outra foto
const THIN_SHARE = 0.1;

/** depth = limite pedido na foto: lado que veio cheio tem mais ofertas além da última, que não conhecemos. */
export function createOrderBook(depth) {
	let lastId = null;
	const bids = { levels: new Map(), edge: null }; // edge = último preço conhecido (null = lado completo)
	const asks = { levels: new Map(), edge: null };

	const inside = (side, p) => side.edge === null || (side === bids ? p >= side.edge : p <= side.edge);

	function setLevels(side, rows) {
		for (const [price, qty] of rows) {
			const p = toUnits(price);
			if (!inside(side, p)) continue; // além do que a foto trouxe: ficaria um nível solto, com buracos em volta
			if (Number(qty) > 0) side.levels.set(p, Number(qty));
			else side.levels.delete(p);
		}
	}

	// ofertas somadas por faixa de `step`: compra arredonda para baixo e venda para cima. A faixa cortada pelo limite
	// do que conhecemos não entra (a soma sairia menor do que a real)
	function group(side, step, rows) {
		const size = toUnits(step);
		const down = side === bids;
		const prices = [...side.levels.keys()].sort((a, b) => (down ? b - a : a - b));
		const out = [];
		let current = null;
		for (const p of prices) {
			const g = (down ? Math.floor(p / size) : Math.ceil(p / size)) * size;
			if (g !== current?.g) {
				if (out.length === rows || !inside(side, g)) break;
				out.push((current = { g, qty: 0, total: 0 }));
			}
			const qty = side.levels.get(p);
			current.qty += qty;
			current.total += (p / SCALE) * qty;
		}
		return out.map((r) => [r.g / SCALE, Number(r.qty.toPrecision(12)), Number(r.total.toPrecision(12))]);
	}

	return {
		applySnapshot(snapshot) {
			const { lastUpdateId } = snapshot || {};
			if (!Number.isFinite(lastUpdateId) || !Array.isArray(snapshot.bids) || !Array.isArray(snapshot.asks)) {
				throw new Error("A Binance devolveu um livro de ordens em formato inesperado.");
			}
			for (const [side, rows] of [[bids, snapshot.bids], [asks, snapshot.asks]]) {
				side.levels.clear();
				side.edge = null;
				setLevels(side, rows);
				if (rows.length >= depth) side.edge = toUnits(rows.at(-1)[0]);
			}
			lastId = lastUpdateId;
		},
		/** Aplica um evento depthUpdate. false = faltou evento no meio (o livro não vale mais: precisa de outra foto). */
		applyEvent(e) {
			if (e.u <= lastId) return true; // já está na foto
			if (e.U > lastId + 1) return false;
			setLevels(bids, e.b);
			setLevels(asks, e.a);
			lastId = e.u;
			return true;
		},
		/** O preço andou até perto do fim do que conhecemos. */
		isThin: () => [bids, asks].some((s) => s.edge !== null && s.levels.size < depth * THIN_SHARE),
		/** { bids, asks }: até `rows` linhas [preço, quantidade, total em USDT] por lado, da melhor oferta para a pior. */
		top: (step, rows) => ({ bids: group(bids, step, rows), asks: group(asks, step, rows) }),
	};
}

// Passo de agrupamento da URL (?step=0.01): decimal simples, de 0.00000001 a 1000000; null = inválido
export function parseBookStep(value) {
	const text = String(value ?? "");
	if (!/^\d{1,7}(\.\d{1,8})?$/.test(text)) return null;
	const n = Number(text);
	return n > 0 && n <= 1e6 ? n : null;
}
