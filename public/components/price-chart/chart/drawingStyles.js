// Desenhos configuráveis (botão de configurações da barra de desenhos). Para tornar uma ferramenta configurável,
// registre-a aqui e use styleOf(d) ao desenhá-la em drawings.js:
//   defaults:  estilo Padrão (o visual de fábrica)
//   normalize: estilo salvo ou importado → estilo completo e válido
//   fields:    campos do diálogo (drawingSettings.js), na ordem:
//     { kind: "section", label }
//     { kind: "levels", k }                           lista [{ on, value, color }]
//     { kind: "check" | "color" | "range", k, label, title }
//     { kind: "select", k, label, title, options: [[valor, texto]] }
import { FIB_DEFAULT, FIB_WIDTHS, normalizeFibStyle } from "./fibonacci.js";

export const DRAWING_STYLES = {
  fib: {
    defaults: FIB_DEFAULT,
    normalize: normalizeFibStyle,
    fields: [
      { kind: "section", label: "Níveis" },
      { kind: "levels", k: "levels" },
      { kind: "check", k: "reverse", label: "Inverter", title: "Troca o nível 0 com o nível 1" },
      { kind: "section", label: "Linhas" },
      { kind: "select", k: "width", label: "Espessura", title: "Espessura das linhas dos níveis", options: FIB_WIDTHS.map((w) => [w, `${String(w).replace(".", ",")} px`]) },
      { kind: "select", k: "lineStyle", label: "Traço", title: "Traço das linhas dos níveis", options: [["solid", "Contínuo"], ["dashed", "Tracejado"], ["dotted", "Pontilhado"]] },
      { kind: "check", k: "extendLeft", label: "Estender para a esquerda", title: "Leva as linhas até a borda esquerda do gráfico" },
      { kind: "check", k: "extendRight", label: "Estender para a direita", title: "Leva as linhas até a borda direita do gráfico" },
      { kind: "check", k: "trend", label: "Diagonal do movimento", title: "Linha tracejada do início ao fim do movimento" },
      { kind: "color", k: "trendColor", label: "Cor da diagonal", title: "Cor da linha do movimento" },
      { kind: "section", label: "Fundo" },
      { kind: "check", k: "fill", label: "Colorir entre os níveis", title: "Cada faixa usa a cor do nível de maior valor" },
      { kind: "range", k: "fillOpacity", label: "Opacidade" },
      { kind: "section", label: "Etiquetas" },
      { kind: "check", k: "showLevel", label: "Nível", title: "Mostra o valor do nível (0,618)" },
      { kind: "check", k: "showPrice", label: "Preço", title: "Mostra o preço do nível" },
      { kind: "select", k: "labelSide", label: "Posição", title: "Lado das etiquetas", options: [["left", "Esquerda"], ["right", "Direita"]] },
    ],
  },
};

export const isConfigurable = (type) => Object.hasOwn(DRAWING_STYLES, type);

/** Estilo completo de um desenho (sem estilo próprio = Padrão) */
export const styleOf = (d) => d.style ?? DRAWING_STYLES[d.type].defaults;

// os estilos são normalizados (mesmas chaves, na mesma ordem)
export const sameStyle = (a, b) => JSON.stringify(a) === JSON.stringify(b);
