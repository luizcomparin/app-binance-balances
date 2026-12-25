// Formulário dos alertas: valores dos campos ↔ corpo da API (funções puras).

// Parâmetros de cada indicador (campos do formulário com o mesmo nome) e os padrões, iguais aos do server
// (server/alerts/indicatorRule.js) e aos dos painéis do gráfico
export const INDICATOR_FIELDS = {
  rsi: { period: 14, level: 70 },
  "price-ma": { maType: "EMA", period: 200 },
  "ma-cross": { maType: "EMA", fast: 50, slow: 200 },
  "macd-signal": {},
  "macd-zero": {},
  bollinger: { period: 20, mult: 2 },
  volume: { period: 20, factor: 2 },
};
export const INDICATOR_INTERVALS = ["15m", "1h", "4h", "1d", "1w"];

/** Campos do formulário (textos e booleanos) → corpo de POST/PUT /alerts. asset = moeda do alerta de preço ou da ordem */
export function alertBody(f, asset) {
  const common = { kind: f.kind, note: f.note, repeat: f.repeat, insistent: f.insistent, sound: f.sound };
  if (f.kind === "order") return { ...common, asset: f.allAssets ? null : asset, side: f.side };
  if (f.kind === "indicator") {
    const params = Object.keys(INDICATOR_FIELDS[f.indicator] ?? {}).map((k) => [k, k === "maType" ? f[k] : Number(f[k])]);
    return { ...common, asset, interval: f.interval, indicator: f.indicator, direction: f.indDirection, ...Object.fromEntries(params) };
  }
  return { ...common, asset, direction: f.direction, target: Number(f.target), cooldownMin: Number(f.cooldownMin) };
}

// Ativo do Yahoo Finance: só alerta de preço (o server não tem a conta nem as velas dos indicadores dele)
export const YAHOO_ALERT_KINDS = ["price"];

/** Aviso do formulário com um ativo do Yahoo aberto (id "Y:MSTR") */
export const yahooAlertNote = (id) =>
  `${id.slice(2)} é do Yahoo Finance: só alerta de preço, conferido a cada minuto com o pregão aberto (indicador e ordem executada são só para moedas da Binance).`;

/** Preço sugerido no campo: o atual, sem as casas sem sentido de um par invertido (1/preço) */
export const suggestedTarget = (price) => (price > 0 ? String(Number(price.toPrecision(8))) : "");

/** Tempo gráfico sugerido para um alerta de indicador novo: o do gráfico, se houver; senão 1h */
export const suggestedInterval = (chartInterval) => (INDICATOR_INTERVALS.includes(chartInterval) ? chartInterval : "1h");

/** Estado do alerta na lista: { text, cls } */
export function alertStatus(a, formatDateTime) {
  const fired = a.lastFiredAt ? formatDateTime(a.lastFiredAt) : null;
  if (a.active) return { text: fired ? `Ativo · último disparo em ${fired}` : "Ativo", cls: "is-on" };
  if (fired && !a.repeat) return { text: `Disparou em ${fired}`, cls: "is-fired" };
  return { text: "Pausado", cls: "" };
}

/** Alerta salvo → corpo de PUT /alerts/:id com a mesma configuração (target: outro preço, ao arrastar a linha) */
export function alertInput(a, target = a.target) {
  const common = { kind: a.kind, asset: a.asset, note: a.note, repeat: a.repeat, insistent: a.insistent, sound: a.sound };
  if (a.kind === "order") return { ...common, side: a.side };
  if (a.kind === "indicator") {
    const params = Object.keys(INDICATOR_FIELDS[a.indicator] ?? {}).map((k) => [k, a[k]]);
    return { ...common, interval: a.interval, indicator: a.indicator, direction: a.direction, ...Object.fromEntries(params) };
  }
  return { ...common, direction: a.direction, target, cooldownMin: a.cooldownMin };
}

const ARROWS = { up: "↑", down: "↓", cross: "↕" };

/**
 * Linhas do gráfico: alertas de preço ATIVOS da moeda aberta, de qualquer conta ([{ id, price, title }]).
 * A conta só aparece na etiqueta quando não é a exibida.
 */
export function chartAlertLines(alerts, asset, account, accountLabels) {
  return alerts
    .filter((a) => a.active && a.kind === "price" && a.asset === asset)
    .map((a) => {
      const extra = [a.account !== account && accountLabels[a.account], a.note].filter(Boolean).join(" · ");
      return { id: a.id, price: a.target, title: `Alerta ${ARROWS[a.direction]}${extra ? ` ${extra}` : ""}`.slice(0, 40) };
    });
}

/** Aviso ao mover um alerta para o outro lado do preço atual: ele não dispara na hora (null = nada a avisar) */
export function sideWarning(direction, target, price) {
  if (!(price > 0)) return null;
  if (direction === "up" && price >= target) return "O preço já está acima: este alerta só dispara se o preço cair abaixo dele e voltar a subir.";
  if (direction === "down" && price <= target) return "O preço já está abaixo: este alerta só dispara se o preço subir acima dele e voltar a cair.";
  return null;
}
