// Desenhos configuráveis (botão de configurações da barra de desenhos). Para tornar uma ferramenta configurável,
// registre-a aqui e use styleOf(d) ao desenhá-la em drawings.js:
//   defaults:  estilo Padrão (o visual de fábrica)
//   normalize: estilo salvo ou importado → estilo completo e válido
//   fields:    campos do diálogo (drawingSettings.js), na ordem:
//     { kind: "section", label }
//     { kind: "levels", k }                           lista [{ on, value, color }]
//     { kind: "check" | "color" | "range", k, label, title }
//     { kind: "text", k, label, title, max }           texto livre (o desenho muda a cada tecla)
//     { kind: "select", k, label, title, options: [[valor, texto]] }
import { CHANNEL_DEFAULT, CHANNEL_WIDTHS, normalizeChannelStyle } from "./channel.js";
import { HLINE_DEFAULT, HLINE_FONT_SIZES, HLINE_TEXT_MAX, HLINE_WIDTHS, normalizeHlineStyle } from "./horizontalLine.js";
import { MEASURE_DEFAULT, MEASURE_FONT_SIZES, normalizeMeasureStyle } from "./measureTool.js";
import { FIB_DEFAULT, FIB_WIDTHS, normalizeFibStyle } from "./fibonacci.js";
import { RECT_DEFAULT, RECT_FONT_SIZES, RECT_TEXT_MAX, RECT_WIDTHS, normalizeRectStyle } from "./rectangle.js";
import { RAY_DEFAULT, TREND_DEFAULT, TREND_WIDTHS, normalizeRayStyle, normalizeTrendStyle } from "./trendLine.js";

const LINE_STYLES = [["solid", "Contínuo"], ["dashed", "Tracejado"], ["dotted", "Pontilhado"]];
const px = (w) => [w, `${String(w).replace(".", ",")} px`];

export const DRAWING_STYLES = {
  measure: {
    defaults: MEASURE_DEFAULT,
    normalize: normalizeMeasureStyle,
    fields: [
      { kind: "section", label: "Cores" },
      { kind: "color", k: "upColor", label: "Alta", title: "Cor da medida quando o preço sobe" },
      { kind: "color", k: "downColor", label: "Queda", title: "Cor da medida quando o preço cai" },
      { kind: "range", k: "fillOpacity", label: "Opacidade do fundo" },
      { kind: "check", k: "arrows", label: "Setas", title: "Setas de preço (vertical) e de tempo (horizontal)" },
      { kind: "section", label: "Etiqueta" },
      { kind: "check", k: "showChange", label: "Variação", title: "Variação de preço (valor e %)" },
      { kind: "check", k: "showBars", label: "Barras e tempo", title: "Número de velas e o tempo entre os pontos" },
      { kind: "check", k: "showVolume", label: "Volume", title: "Volume (USDT) das velas cobertas" },
      { kind: "select", k: "fontSize", label: "Tamanho", title: "Tamanho do texto da etiqueta", options: MEASURE_FONT_SIZES.map(px) },
    ],
  },
  hline: {
    defaults: HLINE_DEFAULT,
    normalize: normalizeHlineStyle,
    fields: [
      { kind: "section", label: "Linha" },
      { kind: "color", k: "color", label: "Cor", title: "Cor da linha (e da etiqueta no eixo)" },
      { kind: "select", k: "width", label: "Espessura", title: "Espessura da linha", options: HLINE_WIDTHS.map(px) },
      { kind: "select", k: "lineStyle", label: "Traço", title: "Traço da linha", options: LINE_STYLES },
      { kind: "check", k: "showPrice", label: "Etiqueta de preço no eixo", title: "Mostra o preço da linha no eixo da direita" },
      { kind: "section", label: "Texto" },
      { kind: "text", k: "text", label: "Texto", title: "Texto escrito na linha (vazio = sem texto)", max: HLINE_TEXT_MAX },
      { kind: "color", k: "textColor", label: "Cor do texto", title: "Cor do texto" },
      { kind: "select", k: "fontSize", label: "Tamanho", title: "Tamanho do texto", options: HLINE_FONT_SIZES.map(px) },
      { kind: "select", k: "textAlign", label: "Alinhamento", title: "Posição do texto ao longo da linha", options: [["left", "Esquerda"], ["center", "Centro"], ["right", "Direita"]] },
      { kind: "select", k: "textPosition", label: "Posição", title: "Texto acima ou abaixo da linha", options: [["above", "Acima da linha"], ["below", "Abaixo da linha"]] },
    ],
  },
  channel: {
    defaults: CHANNEL_DEFAULT,
    normalize: normalizeChannelStyle,
    fields: [
      { kind: "section", label: "Linhas" },
      { kind: "color", k: "color", label: "Cor", title: "Cor das duas linhas do canal" },
      { kind: "select", k: "width", label: "Espessura", title: "Espessura das linhas do canal", options: CHANNEL_WIDTHS.map(px) },
      { kind: "select", k: "lineStyle", label: "Traço", title: "Traço das linhas do canal", options: LINE_STYLES },
      { kind: "section", label: "Fundo" },
      { kind: "check", k: "fill", label: "Colorir o fundo", title: "Preenche a área entre as linhas" },
      { kind: "color", k: "fillColor", label: "Cor do fundo", title: "Cor do fundo" },
      { kind: "range", k: "fillOpacity", label: "Opacidade" },
      { kind: "section", label: "Linha do meio" },
      { kind: "check", k: "midline", label: "Mostrar", title: "Linha tracejada no meio do canal" },
      { kind: "color", k: "midlineColor", label: "Cor", title: "Cor da linha do meio" },
      { kind: "section", label: "Extensão" },
      { kind: "check", k: "extendLeft", label: "Estender para a esquerda", title: "Prolonga o canal além do lado esquerdo" },
      { kind: "check", k: "extendRight", label: "Estender para a direita", title: "Prolonga o canal além do lado direito" },
    ],
  },
  trend: {
    defaults: TREND_DEFAULT,
    normalize: normalizeTrendStyle,
    fields: [
      { kind: "section", label: "Linha" },
      { kind: "color", k: "color", label: "Cor", title: "Cor da linha" },
      { kind: "select", k: "width", label: "Espessura", title: "Espessura da linha", options: TREND_WIDTHS.map(px) },
      { kind: "select", k: "lineStyle", label: "Traço", title: "Traço da linha", options: LINE_STYLES },
      { kind: "section", label: "Extensão" },
      { kind: "check", k: "extendLeft", label: "Estender para a esquerda", title: "Prolonga a linha além do ponto da esquerda" },
      { kind: "check", k: "extendRight", label: "Estender para a direita", title: "Prolonga a linha além do ponto da direita" },
    ],
  },
  ray: {
    defaults: RAY_DEFAULT,
    normalize: normalizeRayStyle,
    fields: [
      { kind: "section", label: "Linha" },
      { kind: "color", k: "color", label: "Cor", title: "Cor do raio" },
      { kind: "select", k: "width", label: "Espessura", title: "Espessura do raio", options: TREND_WIDTHS.map(px) },
      { kind: "select", k: "lineStyle", label: "Traço", title: "Traço do raio", options: LINE_STYLES },
    ],
  },
  fib: {
    defaults: FIB_DEFAULT,
    normalize: normalizeFibStyle,
    fields: [
      { kind: "section", label: "Níveis" },
      { kind: "levels", k: "levels" },
      { kind: "check", k: "reverse", label: "Inverter", title: "Troca o nível 0 com o nível 1" },
      { kind: "section", label: "Linhas" },
      { kind: "select", k: "width", label: "Espessura", title: "Espessura das linhas dos níveis", options: FIB_WIDTHS.map(px) },
      { kind: "select", k: "lineStyle", label: "Traço", title: "Traço das linhas dos níveis", options: LINE_STYLES },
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
  rect: {
    defaults: RECT_DEFAULT,
    normalize: normalizeRectStyle,
    fields: [
      { kind: "section", label: "Borda" },
      { kind: "color", k: "color", label: "Cor", title: "Cor da borda" },
      { kind: "select", k: "width", label: "Espessura", title: "Espessura da borda", options: RECT_WIDTHS.map(px) },
      { kind: "select", k: "lineStyle", label: "Traço", title: "Traço da borda", options: LINE_STYLES },
      { kind: "section", label: "Fundo" },
      { kind: "check", k: "fill", label: "Colorir o fundo", title: "Preenche a área do retângulo" },
      { kind: "color", k: "fillColor", label: "Cor do fundo", title: "Cor do fundo" },
      { kind: "range", k: "fillOpacity", label: "Opacidade" },
      { kind: "section", label: "Linha do meio" },
      { kind: "check", k: "midline", label: "Mostrar", title: "Linha tracejada na metade da altura" },
      { kind: "color", k: "midlineColor", label: "Cor", title: "Cor da linha do meio" },
      { kind: "section", label: "Extensão" },
      { kind: "check", k: "extendLeft", label: "Estender para a esquerda", title: "Leva o retângulo até a borda esquerda do gráfico" },
      { kind: "check", k: "extendRight", label: "Estender para a direita", title: "Leva o retângulo até a borda direita do gráfico" },
      { kind: "section", label: "Texto" },
      { kind: "text", k: "text", label: "Texto", title: "Texto escrito dentro do retângulo (vazio = sem texto)", max: RECT_TEXT_MAX },
      { kind: "color", k: "textColor", label: "Cor do texto", title: "Cor do texto" },
      { kind: "select", k: "fontSize", label: "Tamanho", title: "Tamanho do texto", options: RECT_FONT_SIZES.map(px) },
      { kind: "select", k: "textAlign", label: "Horizontal", title: "Alinhamento horizontal do texto dentro do retângulo", options: [["left", "Esquerda"], ["center", "Centro"], ["right", "Direita"]] },
      { kind: "select", k: "textVAlign", label: "Vertical", title: "Alinhamento vertical do texto dentro do retângulo", options: [["top", "Em cima"], ["middle", "No meio"], ["bottom", "Embaixo"]] },
    ],
  },
};

export const isConfigurable = (type) => Object.hasOwn(DRAWING_STYLES, type);

/** Estilo completo de um desenho (sem estilo próprio = Padrão) */
export const styleOf = (d) => d.style ?? DRAWING_STYLES[d.type].defaults;

// os estilos são normalizados (mesmas chaves, na mesma ordem)
export const sameStyle = (a, b) => JSON.stringify(a) === JSON.stringify(b);
