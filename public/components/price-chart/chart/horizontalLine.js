// Linha horizontal (ferramenta "hline" da barra de desenhos, em drawings.js): configurações, texto e pintura.
// A linha atravessa o gráfico inteiro; o texto opcional fica acima ou abaixo dela, alinhado à esquerda, ao centro
// ou à direita. A etiqueta de preço no eixo é uma linha de preço nativa (syncAxisLabels em drawings.js), na cor da linha.

const BLUE = "#2962ff";

/** Estilo Padrão (o visual de antes das configurações: azul, 2 px, contínua, com a etiqueta no eixo e sem texto) */
export const HLINE_DEFAULT = {
  color: BLUE,
  width: 2,
  lineStyle: "solid",
  showPrice: true,
  text: "",
  textColor: BLUE,
  fontSize: 12,
  textAlign: "right",
  textPosition: "above",
};

export const HLINE_WIDTHS = [1, 2, 3, 4];
export const HLINE_FONT_SIZES = [10, 12, 14, 16, 20, 24];
export const HLINE_TEXT_MAX = 100; // caracteres
const DASH = { solid: [], dashed: [6, 4], dotted: [2, 3] };
const ALIGNS = ["left", "center", "right"];
const POSITIONS = ["above", "below"];
const PAD = 8; // px entre o texto e a borda do gráfico
const GAP = 4; // px entre o texto e a linha

const isHex = (c) => /^#[0-9a-f]{6}$/i.test(c);

/** Texto de uma linha só, sem quebras nem caracteres de controle, até HLINE_TEXT_MAX (sem aparar os espaços) */
export function cleanText(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, HLINE_TEXT_MAX);
}

/** Estilo completo e válido a partir de um salvo ou importado (o que faltar ou for inválido vem do Padrão) */
export function normalizeHlineStyle(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const d = HLINE_DEFAULT;
  const color = (k) => (isHex(s[k]) ? s[k] : d[k]);
  const pick = (k, list) => (list.includes(s[k]) ? s[k] : d[k]);
  return {
    color: color("color"),
    width: HLINE_WIDTHS.includes(Number(s.width)) ? Number(s.width) : d.width,
    lineStyle: Object.hasOwn(DASH, s.lineStyle) ? s.lineStyle : d.lineStyle,
    showPrice: typeof s.showPrice === "boolean" ? s.showPrice : d.showPrice,
    text: Object.hasOwn(s, "text") ? cleanText(s.text) : d.text,
    textColor: color("textColor"),
    fontSize: HLINE_FONT_SIZES.includes(Number(s.fontSize)) ? Number(s.fontSize) : d.fontSize,
    textAlign: pick("textAlign", ALIGNS),
    textPosition: pick("textPosition", POSITIONS),
  };
}

/**
 * Onde fica o texto, em px de mídia: { x, y, align, baseline } para o fillText (null sem texto).
 * y = altura da linha; paneWidth = largura do gráfico.
 */
export function hlineTextPlace(y, paneWidth, style) {
  if (!style.text.trim()) return null;
  const x = { left: PAD, center: paneWidth / 2, right: paneWidth - PAD }[style.textAlign];
  const off = style.width / 2 + GAP;
  const above = style.textPosition === "above";
  return { x, y: above ? y - off : y + off, align: style.textAlign, baseline: above ? "bottom" : "top" };
}

/** Desenha. scope = parâmetro de useBitmapCoordinateSpace; y e paneWidth em px de mídia */
export function paintHline(scope, y, paneWidth, style) {
  const { context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
  ctx.strokeStyle = style.color;
  ctx.lineWidth = style.width * vr;
  ctx.setLineDash(DASH[style.lineStyle].map((n) => n * hr));
  ctx.beginPath();
  ctx.moveTo(0, y * vr);
  ctx.lineTo(paneWidth * hr, y * vr);
  ctx.stroke();
  ctx.setLineDash([]);

  const place = hlineTextPlace(y, paneWidth, style);
  if (!place) return;
  ctx.font = `600 ${Math.round(style.fontSize * vr)}px Manrope, sans-serif`;
  ctx.fillStyle = style.textColor;
  ctx.textAlign = place.align;
  ctx.textBaseline = place.baseline;
  ctx.fillText(style.text, place.x * hr, place.y * vr);
}

/**
 * Área aproximada do texto (polígono em px de mídia) para clicar nele e pegar a linha; null sem texto.
 * Sem canvas à mão, a largura é estimada (0,6 × o tamanho da fonte por caractere).
 */
export function hlineTextBox(y, paneWidth, style) {
  const place = hlineTextPlace(y, paneWidth, style);
  if (!place) return null;
  const w = style.text.length * style.fontSize * 0.6;
  const left = { left: place.x, center: place.x - w / 2, right: place.x - w }[place.align];
  const [top, bottom] = place.baseline === "bottom" ? [place.y - style.fontSize, place.y] : [place.y, place.y + style.fontSize];
  return [{ x: left, y: top }, { x: left + w, y: top }, { x: left + w, y: bottom }, { x: left, y: bottom }];
}
