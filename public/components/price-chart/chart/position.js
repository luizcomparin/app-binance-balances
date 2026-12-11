// Posição comprada e vendida (ferramentas "long" e "short" da barra de desenhos, em drawings.js), como no TradingView:
// um clique marca a entrada, e o desenho já nasce com alvo, stop e largura padrão. Mostra a zona de lucro (alvo)
// e a de prejuízo (stop), a quantidade pelo tamanho da conta e pelo risco, o risco/retorno e o resultado do trade
// nas velas do intervalo (aguardando entrada, em aberto, alvo ou stop atingido).
//
// Pontos salvos (3): [0] = { ms: início, price: entrada }, [1] = { ms: fim, price: alvo }, [2] = { ms: início, price: stop }.
// Long: alvo > entrada > stop. Short: alvo < entrada < stop.

/** Estilo Padrão (o mesmo para comprada e vendida; cada uma tem os seus estilos salvos) */
export const POSITION_DEFAULT = {
  accountSize: 1000,
  riskMode: "percent",
  risk: 1,
  qtyDecimals: 4,
  profitColor: "#089981",
  stopColor: "#f23645",
  fillOpacity: 0.2,
  lineColor: "#787b86",
  textColor: "#ffffff",
  fontSize: 12,
  labels: "always",
  showTarget: true,
  showCenter: true,
  showStop: true,
};

export const POSITION_FONT_SIZES = [10, 11, 12, 14, 16];
export const POSITION_QTY_DECIMALS = [0, 1, 2, 3, 4, 5, 6, 7, 8];
export const POSITION_ACCOUNT_MAX = 1e12;
const RISK_MODES = ["percent", "amount"];
const LABEL_MODES = ["always", "hover"];
const MIN_GAP = 1e-4; // distância mínima entre entrada e alvo/stop, em proporção da entrada
const BOX_OPACITY = 0.92;

const isHex = (c) => /^#[0-9a-f]{6}$/i.test(c);
const rgba = (hex, opacity) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")}, ${opacity})`;

/** Estilo completo e válido a partir de um salvo ou importado (o que faltar ou for inválido vem do Padrão) */
export function normalizePositionStyle(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const d = POSITION_DEFAULT;
  const bool = (k) => (typeof s[k] === "boolean" ? s[k] : d[k]);
  const color = (k) => (isHex(s[k]) ? s[k] : d[k]);
  const pick = (k, list) => (list.includes(s[k]) ? s[k] : d[k]);
  const num = (k) => {
    const n = Number(s[k] ?? d[k]);
    return Number.isFinite(n) ? n : d[k];
  };
  const riskMode = pick("riskMode", RISK_MODES);
  const account = num("accountSize");
  const risk = num("risk");
  const opacity = num("fillOpacity");
  return {
    accountSize: account > 0 ? Math.min(account, POSITION_ACCOUNT_MAX) : d.accountSize,
    riskMode,
    // em %: até 100
    risk: risk > 0 ? Math.min(risk, riskMode === "percent" ? 100 : POSITION_ACCOUNT_MAX) : d.risk,
    qtyDecimals: POSITION_QTY_DECIMALS.includes(Number(s.qtyDecimals)) ? Number(s.qtyDecimals) : d.qtyDecimals,
    profitColor: color("profitColor"),
    stopColor: color("stopColor"),
    fillOpacity: Math.min(1, Math.max(0.05, opacity)),
    lineColor: color("lineColor"),
    textColor: color("textColor"),
    fontSize: POSITION_FONT_SIZES.includes(Number(s.fontSize)) ? Number(s.fontSize) : d.fontSize,
    labels: pick("labels", LABEL_MODES),
    showTarget: bool("showTarget"),
    showCenter: bool("showCenter"),
    showStop: bool("showStop"),
  };
}

const isLong = (side) => side === "long";

/** Os 3 preços estão na ordem do lado (long: alvo > entrada > stop; short: o contrário) e são positivos */
export function validPositionPrices(entry, target, stop, side) {
  if (!(entry > 0 && target > 0 && stop > 0)) return false;
  return isLong(side) ? target > entry && entry > stop : target < entry && entry < stop;
}

/**
 * Preços depois de editar um deles (edited = índice do ponto: 0 entrada, 1 alvo, 2 stop), mantidos na ordem do lado:
 * o editado para a uma distância mínima do vizinho em vez de passar dele. Devolve { entry, target, stop }.
 */
export function clampPositionPrices({ entry, target, stop }, side, edited) {
  const dir = isLong(side) ? 1 : -1; // alvo fica acima da entrada no long
  const gap = (p) => p * MIN_GAP;
  const positive = (p) => Math.max(p, entry * MIN_GAP); // na escala linear o mouse pode passar de zero
  if (edited === 1) {
    if ((target - entry) * dir < gap(entry)) target = entry + dir * gap(entry);
    target = positive(target);
  } else if (edited === 2) {
    if ((entry - stop) * dir < gap(entry)) stop = entry - dir * gap(entry);
    stop = positive(stop);
  } else if (edited === 0) {
    const [lo, hi] = isLong(side) ? [stop, target] : [target, stop];
    entry = Math.min(Math.max(entry, lo + gap(lo)), hi - gap(hi));
  }
  return { entry, target, stop };
}

/**
 * Números da posição: quantidade pelo risco (risco ÷ distância até o stop, arredondada para baixo nas casas do estilo),
 * valores em alvo e stop (na moeda de cotação), variações em % e risco/retorno.
 */
export function positionStats(entry, target, stop, style) {
  const riskUnit = Math.abs(entry - stop);
  const rewardUnit = Math.abs(target - entry);
  const riskAmount = style.riskMode === "percent" ? (style.accountSize * style.risk) / 100 : style.risk;
  const f = 10 ** style.qtyDecimals;
  const qty = riskUnit > 0 ? Math.floor((riskAmount / riskUnit) * f + 1e-9) / f : 0;
  return {
    qty,
    targetDiff: rewardUnit,
    targetPct: (rewardUnit / entry) * 100,
    targetAmount: qty * rewardUnit,
    stopDiff: riskUnit,
    stopPct: (riskUnit / entry) * 100,
    stopAmount: qty * riskUnit,
    rr: riskUnit > 0 ? rewardUnit / riskUnit : 0,
  };
}

/**
 * Resultado do trade nas velas do intervalo [início, fim] (candles = { time, high, low, close }, em ordem):
 * entra na 1ª vela que passa pela entrada; dali em diante (a mesma vela inclusive) sai na 1ª que toca o stop ou o alvo
 * (as duas na mesma vela: conta o stop, o caso conservador). Devolve
 * { status: "waiting" | "open" | "target" | "stop", entryMs?, exitMs?, price? } (price = fechamento da última vela, em aberto).
 */
export function positionOutcome(candles, { startMs, endMs, entry, target, stop }, side) {
  const long = isLong(side);
  let lo = 0;
  let hi = candles?.length ?? 0;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time < startMs) lo = mid + 1;
    else hi = mid;
  }
  let entryMs = null;
  let last = null;
  for (let i = lo; i < (candles?.length ?? 0) && candles[i].time <= endMs; i++) {
    const c = candles[i];
    if (entryMs === null) {
      if (c.low > entry || c.high < entry) continue;
      entryMs = c.time;
    }
    const hitStop = long ? c.low <= stop : c.high >= stop;
    const hitTarget = long ? c.high >= target : c.low <= target;
    if (hitStop) return { status: "stop", entryMs, exitMs: c.time };
    if (hitTarget) return { status: "target", entryMs, exitMs: c.time };
    last = c;
  }
  if (entryMs === null) return { status: "waiting" };
  return { status: "open", entryMs, price: last.close };
}

const money = (v) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (v) => `${v.toFixed(2).replace(".", ",")}%`;
const signed = (v) => `${v > 0 ? "+" : v < 0 ? "-" : ""}${money(Math.abs(v))}`;

/**
 * Textos das etiquetas: { target, center: [linhas], stop, pnl } (pnl = resultado na moeda de cotação, para a cor da central).
 * fmt = formatador de preço (o do eixo do gráfico).
 */
export function positionLabels(stats, outcome, entry, side, style, fmt) {
  const qty = stats.qty.toLocaleString("pt-BR", { maximumFractionDigits: style.qtyDecimals });
  let pnl = 0;
  let status;
  if (outcome.status === "target") {
    pnl = stats.targetAmount;
    status = `Alvo atingido: ${signed(pnl)}`;
  } else if (outcome.status === "stop") {
    pnl = -stats.stopAmount;
    status = `Stop atingido: ${signed(pnl)}`;
  } else if (outcome.status === "open") {
    pnl = (outcome.price - entry) * stats.qty * (isLong(side) ? 1 : -1);
    status = `P&L aberto: ${signed(pnl)}`;
  } else {
    status = "Aguardando entrada";
  }
  return {
    target: `Alvo: ${fmt(stats.targetDiff)} (${pct(stats.targetPct)}), Valor: ${money(stats.targetAmount)}`,
    center: [`${status}, Qtd: ${qty}`, `Risco/retorno: ${stats.rr.toFixed(2).replace(".", ",")}`],
    stop: `Stop: ${fmt(stats.stopDiff)} (${pct(stats.stopPct)}), Valor: ${money(stats.stopAmount)}`,
    pnl,
  };
}

/**
 * Forma em px: x0/x1 = início e fim; yEntry/yTarget/yStop = alturas. Devolve { left, right, segs, poly }
 * (segs: as bordas, para pegar o desenho; poly: a área inteira, alvo + stop).
 */
export function positionShape(x0, x1, yEntry, yTarget, yStop) {
  const left = Math.min(x0, x1);
  const right = Math.max(x0, x1);
  const top = Math.min(yTarget, yStop);
  const bottom = Math.max(yTarget, yStop);
  const h = (y) => [{ x: left, y }, { x: right, y }];
  const segs = [h(yTarget), h(yEntry), h(yStop), [{ x: left, y: top }, { x: left, y: bottom }], [{ x: right, y: top }, { x: right, y: bottom }]];
  const poly = [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }];
  return { left, right, yEntry, yTarget, yStop, segs, poly };
}

/**
 * Desenha. scope = parâmetro de useBitmapCoordinateSpace; shape = de positionShape (px de mídia);
 * labels = de positionLabels; showLabels = mostrar as etiquetas agora (estilo "always", ou mouse em cima/selecionado).
 */
export function paintPosition(scope, shape, style, labels, showLabels) {
  const { context: ctx, bitmapSize, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
  const left = shape.left * hr;
  const w = Math.max(1, (shape.right - shape.left) * hr);
  const [ye, yt, ys] = [shape.yEntry, shape.yTarget, shape.yStop].map((y) => y * vr);
  const zone = (y, color) => {
    ctx.fillStyle = rgba(color, style.fillOpacity);
    ctx.fillRect(left, Math.min(y, ye), w, Math.abs(y - ye));
  };
  zone(yt, style.profitColor);
  zone(ys, style.stopColor);
  ctx.strokeStyle = style.lineColor;
  ctx.lineWidth = Math.max(1, hr);
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(left, ye);
  ctx.lineTo(left + w, ye);
  ctx.stroke();

  if (!showLabels) return;
  ctx.font = `600 ${Math.round(style.fontSize * vr)}px Manrope, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const scale = style.fontSize / POSITION_DEFAULT.fontSize;
  const lineH = 16 * scale * vr;
  const padX = 6 * scale * hr;
  const padY = 3 * scale * vr;
  const gap = 4 * vr;
  const midX = left + w / 2;
  // caixa centrada em midX; y = borda da caixa encostada em `at` (dir -1: acima, 1: abaixo, 0: centrada)
  const box = (lines, at, dir, color) => {
    const bw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + padX * 2;
    const bh = lines.length * lineH + padY * 2;
    let by = dir < 0 ? at - gap - bh : dir > 0 ? at + gap : at - bh / 2;
    by = Math.min(Math.max(by, 2 * vr), bitmapSize.height - bh - 2 * vr);
    const bx = Math.min(Math.max(midX - bw / 2, 2 * hr), bitmapSize.width - bw - 2 * hr);
    ctx.fillStyle = rgba(color, BOX_OPACITY);
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, 4 * hr);
    else ctx.rect(bx, by, bw, bh);
    ctx.fill();
    ctx.fillStyle = style.textColor;
    lines.forEach((l, i) => ctx.fillText(l, bx + bw / 2, by + padY + lineH * (i + 0.5)));
  };
  // alvo e stop do lado de fora da área (acima de quem está em cima, abaixo de quem está embaixo)
  if (style.showTarget) box([labels.target], yt, yt < ye ? -1 : 1, style.profitColor);
  if (style.showStop) box([labels.stop], ys, ys < ye ? -1 : 1, style.stopColor);
  if (style.showCenter) box(labels.center, ye, 0, labels.pnl >= 0 ? style.profitColor : style.stopColor);
}
