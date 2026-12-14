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
