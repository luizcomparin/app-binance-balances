// Saldo da moeda aberta no gráfico de preço, em USDT pelo preço atual do gráfico (bloco "Saldo" no topo).
// Funções puras: a linha da carteira, o preço e as ordens abertas vêm por parâmetro.

/**
 * Preço de empate do ciclo: (custo − realizado do ciclo) ÷ quantidade, com custo = quantidade × médio dinâmico.
 * É o preço em que o resultado do ciclo (realizado + não realizado) zera. ≤ 0 quando o realizado já cobre o
 * custo. null sem médio, sem quantidade ou sem o realizado do ciclo.
 */
export function breakevenPrice(avg, qty, realizedCycle) {
  if (!(avg > 0) || !(qty > 0) || !Number.isFinite(realizedCycle)) return null;
  return avg - realizedCycle / qty;
}

const BREAKEVEN_AXIS_MAX = 3; // × o preço médio

/**
 * O preço de empate entra no eixo automático do gráfico? Não quando passa de 3× o preço médio: com um resto
 * mínimo de moeda depois de vendas no prejuízo, a divisão pela quantidade o leva a centenas de vezes o preço,
 * e as velas ficariam achatadas.
 */
export function breakevenFitsAxis(breakeven, avg) {
  return breakeven > 0 && avg > 0 && breakeven <= avg * BREAKEVEN_AXIS_MAX;
}

/**
 * O que mostrar no lugar do preço médio de compra quando a moeda não tem um: "loading" (posições ainda não
 * chegaram), "error" (o cálculo falhou, inteiro ou em algum par: não dá para afirmar que não há compra) ou
 * "none" (calculado: sem compra na posição atual). Recarga em andamento com totais da anterior não é "loading".
 */
export function missingAvgStatus({ positionsTotals, positionsError, positionsFailedPairs }) {
  if (positionsError) return "error";
  if (!positionsTotals) return "loading";
  return positionsFailedPairs > 0 ? "error" : "none";
}

/**
 * row: linha da carteira (state.currentAssets: { qty, priceUSDT, freeUSDT, lockedUSDT }) ou undefined.
 * lastPrice: preço atual do gráfico. quote: cotação do gráfico ("USDT" ou "BRL", no gráfico USDT/BRL).
 * buys: compras abertas da moeda ([{ order: { totalUSDT } }]) ou null se ainda não carregaram.
 * avg: preço médio dinâmico de compra em USDT (null sem P&L calculado).
 * realizedCycle: P&L realizado no ciclo atual em USDT (realizedPnlCycleUSDT de /positions; null = desconhecido).
 *
 * Devolve { totalUSDT, freeUSDT, sellsUSDT, freeQty, sellsQty, buysUSDT, costUSDT, pnlUSDT, pnlPct,
 * realizedCycleUSDT, totalPnlUSDT, toRecoverUSDT, breakevenUSDT } ou null sem saldo nem compras abertas.
 * - Livre e em ordens de venda: quantidade da carteira × preço atual (no USDT/BRL o próprio USDT vale 1).
 *   O que está bloqueado (locked) é tratado como "em ordens de venda".
 * - Em ordens de compra: USDT reservado nas compras abertas; não entra no total (ainda não é a moeda).
 * - Custo: quantidade × preço médio dinâmico (o mesmo costBasisUSDT de /positions). As vendas já estão
 *   nele: tiram quantidade pelo médio vigente, sem mudar o médio. P&L = saldo − custo (não realizado).
 * - Resultado do ciclo: realizado do ciclo + não realizado.
 * - Dinheiro a recuperar: custo − realizado do ciclo (= investido − recebido no ciclo, quando os trades
 *   explicam todo o saldo). Não depende do preço atual nem da quantidade: cai a cada venda acima do médio
 *   e sobe a cada compra. ≤ 0: as vendas do ciclo já devolveram tudo o que foi colocado (e o que passou é lucro).
 * - Preço de empate: (custo − realizado do ciclo) ÷ quantidade, ou seja, o preço em que o resultado do
 *   ciclo zera. Com o realizado maior que o custo fica ≤ 0: o ciclo já não tem como dar prejuízo.
 */
export function holdingSummary(row, lastPrice, quote, buys, avg = null, realizedCycle = null) {
  const qty = Number(row?.qty) || 0;
  const total = Number(row?.freeUSDT || 0) + Number(row?.lockedUSDT || 0);
  // proporção livre/bloqueada pela carteira (as duas partes usam o mesmo preço lá)
  const freeShare = total > 0 ? Number(row.freeUSDT || 0) / total : 1;
  const freeQty = qty * freeShare;
  const sellsQty = qty - freeQty;
  const price = quote === "USDT" ? Number(lastPrice) || 0 : 1;
  const buysUSDT = (buys || []).reduce((acc, b) => acc + (Number(b.order?.totalUSDT) || 0), 0);
  if (!(qty > 0) && !(buysUSDT > 0)) return null;
  const costUSDT = avg > 0 && qty > 0 ? qty * avg : null;
  const pnlUSDT = costUSDT !== null ? qty * price - costUSDT : null;
  const realized = costUSDT !== null && Number.isFinite(realizedCycle) ? realizedCycle : null;
  return {
    realizedCycleUSDT: realized,
    totalPnlUSDT: realized !== null ? realized + pnlUSDT : null,
    toRecoverUSDT: realized !== null ? costUSDT - realized : null,
    breakevenUSDT: realized !== null ? breakevenPrice(avg, qty, realized) : null,
    costUSDT,
    pnlUSDT,
    pnlPct: pnlUSDT !== null ? (pnlUSDT / costUSDT) * 100 : null,
    totalUSDT: qty * price,
    freeUSDT: freeQty * price,
    sellsUSDT: sellsQty * price,
    freeQty,
    sellsQty,
    buysUSDT,
  };
}
