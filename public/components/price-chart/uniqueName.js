// Nome livre numa lista de itens salvos: "Nome", "Nome (2)", "Nome (3)"…
// Usado pelos layouts do gráfico (chartTemplates.js) e pelos estilos de desenho (drawingStyleLibrary.js).
export const FACTORY_NAME = "Padrão"; // reservado: é o item de fábrica das duas listas

export function uniqueName(name, list, ignoreId = null, fallback = "Layout") {
  const base = String(name || "").trim().slice(0, 60) || fallback;
  const taken = new Set(
    list.filter((t) => t.id !== ignoreId).map((t) => t.name.toLowerCase()).concat(FACTORY_NAME.toLowerCase())
  );
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base} (${n})`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}
