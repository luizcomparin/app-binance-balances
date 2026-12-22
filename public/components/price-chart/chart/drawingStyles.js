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
//     { kind: "num", k, label, title, min, max, step }  número (a normalização limita)
import { CHANNEL_DEFAULT, CHANNEL_WIDTHS, normalizeChannelStyle } from "./channel.js";
import { HLINE_DEFAULT, HLINE_FONT_SIZES, HLINE_TEXT_MAX, HLINE_WIDTHS, normalizeHlineStyle } from "./horizontalLine.js";
import { MEASURE_DEFAULT, MEASURE_FONT_SIZES, normalizeMeasureStyle } from "./measureTool.js";
import { ORDER_AVG_DEFAULT, ORDER_AVG_FONT_SIZES, ORDER_AVG_LABEL_POSITIONS, ORDER_AVG_WIDTHS, normalizeOrderAvgStyle } from "./orderAverage.js";
import { FIB_DEFAULT, FIB_WIDTHS, normalizeFibStyle } from "./fibonacci.js";
import { PATH_DEFAULT, normalizePathStyle } from "./path.js";
import { POSITION_ACCOUNT_MAX, POSITION_DEFAULT, POSITION_FONT_SIZES, POSITION_QTY_DECIMALS, normalizePositionStyle } from "./position.js";
import { RECT_DEFAULT, RECT_FONT_SIZES, RECT_TEXT_MAX, RECT_WIDTHS, normalizeRectStyle } from "./rectangle.js";
import { RAY_DEFAULT, TREND_DEFAULT, TREND_WIDTHS, normalizeRayStyle, normalizeTrendStyle } from "./trendLine.js";

const LINE_STYLES = [["solid", "Contínuo"], ["dashed", "Tracejado"], ["dotted", "Pontilhado"]];
const px = (w) => [w, `${String(w).replace(".", ",")} px`];

// posição comprada e vendida: mesmos campos (cada uma tem os seus estilos salvos)
const positionStyle = () => ({
  defaults: POSITION_DEFAULT,
  normalize: normalizePositionStyle,
  fields: [
    { kind: "section", label: "Conta e risco" },
    { kind: "num", k: "accountSize", label: "Tamanho da conta", title: "Saldo da conta, na moeda de cotação do par (ex.: USDT)", min: 0, max: POSITION_ACCOUNT_MAX, step: "any" },
    { kind: "select", k: "riskMode", label: "Risco em", title: "Risco em % da conta ou em valor", options: [["percent", "% da conta"], ["amount", "Valor"]] },
    { kind: "num", k: "risk", label: "Risco", title: "Quanto se perde se o stop for atingido (% da conta ou valor, conforme \"Risco em\")", min: 0, max: POSITION_ACCOUNT_MAX, step: "any" },
    { kind: "select", k: "qtyDecimals", label: "Casas da quantidade", title: "Casas decimais da quantidade (arredondada para baixo)", options: POSITION_QTY_DECIMALS.map((n) => [n, String(n)]) },
    { kind: "section", label: "Cores" },
    { kind: "color", k: "profitColor", label: "Alvo", title: "Cor da zona de lucro (alvo)" },
    { kind: "color", k: "stopColor", label: "Stop", title: "Cor da zona de prejuízo (stop)" },
    { kind: "range", k: "fillOpacity", label: "Opacidade do fundo" },
    { kind: "color", k: "lineColor", label: "Linha de entrada", title: "Cor da linha do preço de entrada" },
    { kind: "section", label: "Etiquetas" },
    { kind: "select", k: "labels", label: "Mostrar", title: "Quando as etiquetas aparecem", options: [["always", "Sempre"], ["hover", "Com o mouse em cima ou selecionada"]] },
    { kind: "check", k: "showTarget", label: "Alvo", title: "Variação até o alvo (valor e %) e o valor ganho" },
    { kind: "check", k: "showCenter", label: "Resultado e risco/retorno", title: "Resultado do trade, quantidade e risco/retorno" },
    { kind: "check", k: "showStop", label: "Stop", title: "Variação até o stop (valor e %) e o valor perdido" },
    { kind: "color", k: "textColor", label: "Cor do texto", title: "Cor do texto das etiquetas" },
    { kind: "select", k: "fontSize", label: "Tamanho", title: "Tamanho do texto das etiquetas", options: POSITION_FONT_SIZES.map(px) },
  ],
});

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
      { kind: "check", k: "lines", label: "Mostrar as linhas", title: "Desmarque para ocultar as duas linhas do canal (ficam o fundo e a linha do meio)" },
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
      { kind: "check", k: "border", label: "Mostrar a borda", title: "Desmarque para ocultar a borda (fica só o fundo)" },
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
  long: positionStyle(),
  short: positionStyle(),
  path: {
    defaults: PATH_DEFAULT,
    normalize: normalizePathStyle,
    fields: [
      { kind: "section", label: "Linha" },
      { kind: "color", k: "color", label: "Cor", title: "Cor do caminho" },
      { kind: "select", k: "width", label: "Espessura", title: "Espessura do caminho", options: TREND_WIDTHS.map(px) },
      { kind: "select", k: "lineStyle", label: "Traço", title: "Traço do caminho", options: LINE_STYLES },
      { kind: "section", label: "Setas" },
      { kind: "check", k: "arrowStart", label: "Seta no início", title: "Seta no primeiro ponto" },
      { kind: "check", k: "arrowEnd", label: "Seta no fim", title: "Seta no último ponto" },
    ],
  },
  orderavg: {
    defaults: ORDER_AVG_DEFAULT,
    normalize: normalizeOrderAvgStyle,
    fields: [
      { kind: "section", label: "Linhas" },
      { kind: "check", k: "showBuys", label: "Média das compras", title: "Linha no preço médio das compras do período" },
      { kind: "color", k: "buyColor", label: "Cor das compras", title: "Cor da linha e da etiqueta das compras" },
      { kind: "check", k: "showSells", label: "Média das vendas", title: "Linha no preço médio das vendas do período" },
      { kind: "color", k: "sellColor", label: "Cor das vendas", title: "Cor da linha e da etiqueta das vendas" },
      { kind: "select", k: "width", label: "Espessura", title: "Espessura das linhas", options: ORDER_AVG_WIDTHS.map(px) },
      { kind: "select", k: "lineStyle", label: "Traço", title: "Traço das linhas", options: LINE_STYLES },
      { kind: "check", k: "showPrice", label: "Etiqueta de preço no eixo", title: "Mostra o preço de cada média no eixo da direita" },
      { kind: "section", label: "Etiquetas" },
      { kind: "check", k: "showDiff", label: "Diferença compra/venda (%)", title: "Na etiqueta das vendas, quanto a média das vendas está acima (+) ou abaixo (-) da média das compras; só com as duas médias" },
      { kind: "check", k: "showCount", label: "Número de ordens", title: "Quantas ordens entraram na média" },
      { kind: "check", k: "showTotal", label: "Valor total", title: "Soma dos valores das ordens, na moeda de cotação do gráfico (USDT; BRL no USDT/BRL)" },
      { kind: "select", k: "fontSize", label: "Tamanho", title: "Tamanho do texto das etiquetas", options: ORDER_AVG_FONT_SIZES.map(px) },
      { kind: "select", k: "buyLabelPos", label: "Posição (compras)", title: "Onde fica o texto da média das compras (Automática: acima ou abaixo da linha, ou ao lado se o período for estreito)", options: ORDER_AVG_LABEL_POSITIONS },
      { kind: "select", k: "sellLabelPos", label: "Posição (vendas)", title: "Onde fica o texto da média das vendas (Automática: acima ou abaixo da linha, ou ao lado se o período for estreito)", options: ORDER_AVG_LABEL_POSITIONS },
      { kind: "section", label: "Período" },
      { kind: "check", k: "fill", label: "Colorir o fundo", title: "Preenche a área do período" },
      { kind: "color", k: "fillColor", label: "Cor", title: "Cor do fundo e das pontas do período" },
      { kind: "range", k: "fillOpacity", label: "Opacidade" },
    ],
  },
};

export const isConfigurable = (type) => Object.hasOwn(DRAWING_STYLES, type);

/** Estilo completo de um desenho (sem estilo próprio = Padrão) */
export const styleOf = (d) => d.style ?? DRAWING_STYLES[d.type].defaults;

// os estilos são normalizados (mesmas chaves, na mesma ordem)
export const sameStyle = (a, b) => JSON.stringify(a) === JSON.stringify(b);
