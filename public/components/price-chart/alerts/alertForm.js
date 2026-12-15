// Formulário dos alertas: valores dos campos ↔ corpo da API (funções puras).

/** Campos do formulário (textos e booleanos) → corpo de POST/PUT /alerts. asset = moeda do alerta de preço ou da ordem */
export function alertBody(f, asset) {
  const common = { kind: f.kind, note: f.note, repeat: f.repeat, insistent: f.insistent, sound: f.sound };
  if (f.kind === "order") return { ...common, asset: f.allAssets ? null : asset, side: f.side };
  return { ...common, asset, direction: f.direction, target: Number(f.target), cooldownMin: Number(f.cooldownMin) };
}

/** Preço sugerido no campo: o atual, sem as casas sem sentido de um par invertido (1/preço) */
export const suggestedTarget = (price) => (price > 0 ? String(Number(price.toPrecision(8))) : "");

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
