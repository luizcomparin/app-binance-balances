// Estilos de desenho salvos: conjuntos de configurações de uma ferramenta (ex.: retração de Fibonacci).
// São globais: valem para todas as moedas e todos os layouts do gráfico (por isso a chave fica fora dos
// layouts, em EXCLUDED_KEYS de chartTemplates.js). Entram no Exportar/Importar dos layouts.
// Aplicar um estilo copia as configurações para o desenho: mudar ou excluir o estilo não mexe nos já feitos.
//
// Formato: { [ferramenta]: { defaultId: id | null (= Padrão de fábrica), list: [{ id, name, style }] } }
// Não lê nada ao carregar: chartTemplates.js, que precisa rodar primeiro, importa este módulo.
import { DRAWING_STYLES, sameStyle } from "./chart/drawingStyles.js";
import { uniqueName } from "./uniqueName.js";

export const STYLES_STORAGE_KEY = "priceChartDrawingStyles";

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// ---------------------------------------------------------------------------
// funções puras
// ---------------------------------------------------------------------------

/** Biblioteca completa e válida (uma entrada por ferramenta configurável), tolerante a lixo */
export function normalizeLibrary(raw) {
  const lib = {};
  for (const [type, def] of Object.entries(DRAWING_STYLES)) {
    const entry = raw?.[type];
    const list = [];
    for (const s of Array.isArray(entry?.list) ? entry.list : []) {
      if (typeof s?.name !== "string" || !s.name.trim() || !s.style || typeof s.style !== "object") continue;
      // id só com letras e números: vai para atributos do HTML e pode vir de um arquivo importado
      const id = /^\w+$/.test(s.id) ? String(s.id) : newId();
      list.push({ id, name: s.name.trim().slice(0, 60), style: def.normalize(s.style) });
    }
    lib[type] = { defaultId: list.some((s) => s.id === entry.defaultId) ? entry.defaultId : null, list };
  }
  return lib;
}

/**
 * Soma os estilos de um arquivo exportado. Os idênticos (mesmo nome e configurações) são reaproveitados e
 * nome repetido ganha " (2)". O ★ do arquivo só vale onde não há um ★ escolhido aqui.
 * Devolve { lib, added: nomes somados }.
 */
export function mergeLibrary(current, imported) {
  const lib = normalizeLibrary(current);
  const added = [];
  for (const [type, entry] of Object.entries(normalizeLibrary(imported))) {
    const mine = lib[type];
    for (const s of entry.list) {
      let target = mine.list.find((m) => m.name === s.name && sameStyle(m.style, s.style));
      if (!target) {
        target = { id: newId(), name: uniqueName(s.name, mine.list, null, "Estilo"), style: s.style };
        mine.list.push(target);
        added.push(target.name);
      }
      if (s.id === entry.defaultId) mine.defaultId ??= target.id;
    }
  }
  return { lib, added };
}

export const countStyles = (lib) => Object.values(lib).reduce((n, entry) => n + entry.list.length, 0);

// ---------------------------------------------------------------------------
// leitura e gravação (relê antes de cada mudança, para não apagar o que foi salvo em outra aba)
// ---------------------------------------------------------------------------

export function readLibrary() {
  try {
    return normalizeLibrary(JSON.parse(localStorage.getItem(STYLES_STORAGE_KEY) || "null"));
  } catch {
    return normalizeLibrary(null);
  }
}

function writeLibrary(lib) {
  try {
    localStorage.setItem(STYLES_STORAGE_KEY, JSON.stringify(lib));
    return true;
  } catch {
    alert("Não foi possível salvar os estilos de desenho (armazenamento do navegador cheio ou bloqueado).");
    return false;
  }
}

function change(type, fn) {
  const lib = readLibrary();
  fn(lib[type]);
  return writeLibrary(lib);
}

/** Estilo dos próximos desenhos da ferramenta: o marcado com ★ (undefined = Padrão) */
export function defaultStyle(type) {
  const entry = readLibrary()[type];
  return entry?.list.find((s) => s.id === entry.defaultId)?.style;
}

export const addStyle = (type, name, style) =>
  change(type, (e) => e.list.push({ id: newId(), name: uniqueName(name, e.list, null, "Estilo"), style }));

export const updateStyle = (type, id, changes) =>
  change(type, (e) => {
    const s = e.list.find((x) => x.id === id);
    if (!s) return;
    if (changes.name) s.name = uniqueName(changes.name, e.list, id, "Estilo");
    if (changes.style) s.style = changes.style;
  });

export const removeStyle = (type, id) =>
  change(type, (e) => {
    e.list = e.list.filter((s) => s.id !== id);
    if (e.defaultId === id) e.defaultId = null;
  });

/** id null = Padrão */
export const setDefaultStyle = (type, id) => change(type, (e) => (e.defaultId = id));

/** Importar: soma e grava. Devolve os nomes somados (null = não deu para gravar) */
export function importLibrary(imported) {
  const { lib, added } = mergeLibrary(readLibrary(), imported);
  return writeLibrary(lib) ? added : null;
}
