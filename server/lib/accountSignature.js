// Assinaturas da conta (tempo real, polling da F4): texto que muda quando os saldos ou as ordens abertas mudam.
// Funções puras; comparar a assinatura antes e depois do polling diz se a página precisa buscar de novo.

// Saldos não zerados → "ASSET:free:locked|..." (ordem fixa por moeda)
export function balancesSignature(balances) {
	return balances
		.map((b) => `${b.asset}:${Number(b.free)}:${Number(b.locked)}`)
		.sort()
		.join("|");
}

// Ordens abertas → "SYMBOL:orderId:status:executedQty:origQty:price|..." (ordem fixa)
export function ordersSignature(orders) {
	return orders
		.map((o) => `${o.symbol}:${o.orderId}:${o.status}:${Number(o.executedQty)}:${Number(o.origQty)}:${Number(o.price)}`)
		.sort()
		.join("|");
}

// Moedas cujo saldo (livre ou bloqueado) mudou entre duas listas de saldos não zerados
export function changedAssets(before, after) {
	const key = (b) => `${Number(b.free)}:${Number(b.locked)}`;
	const old = new Map(before.map((b) => [b.asset, key(b)]));
	const now = new Map(after.map((b) => [b.asset, key(b)]));
	const assets = new Set([...old.keys(), ...now.keys()]);
	return [...assets].filter((a) => old.get(a) !== now.get(a)).sort();
}
