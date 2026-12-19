// Aparência das linhas das ordens abertas (engrenagem de "Ordens abertas" nas Camadas; o formulário está em
// paneSettings.js). Funções puras: limites das configurações, estilo de cada linha e texto da etiqueta.
import { formatPrice, formatQty } from "../../../core/format.js";
import { hexToRgba } from "./liquidationBubbles.js";

export const ORDER_LINE_STYLES = {
  solid: "Contínua",
  dashed: "Tracejada",
  largeDashed: "Tracejada longa",
  dotted: "Pontilhada",
  sparseDotted: "Pontilhada espaçada",
};
export const ORDER_LINE_WIDTHS = [1, 2, 3, 4]; // as que a biblioteca aceita
export const ORDER_SIDE_TEXTS = { letter: "C / V", word: "Compra / Venda", none: "Nada" };

// compra (buy*) e venda (sell*) têm os mesmos campos; a etiqueta é uma só para as duas
export const ORDER_LINE_DEFAULT = {
  buyColor: "#52ffa8",
  buyOpacity: 0.6,
  buyWidth: 1,
  buyStyle: "dotted",
  buyLabelCustom: false, // false = etiqueta na cor da linha, com o texto em contraste
  buyLabelColor: "#52ffa8",
  buyLabelTextColor: "#000000",
  sellColor: "#ff7272",
  sellOpacity: 0.6,
  sellWidth: 1,
  sellStyle: "dotted",
  sellLabelCustom: false,
  sellLabelColor: "#ff7272",
  sellLabelTextColor: "#000000",
  showLabel: true,
  sideText: "letter",
  showQty: true,
  showTotal: true,
};

/** configurações salvas ou importadas → completas e dentro dos limites */
export function normalizeOrderLineSettings(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const d = ORDER_LINE_DEFAULT;
  const color = (k) => (/^#[0-9a-f]{6}$/i.test(s[k]) ? s[k] : d[k]);
  const bool = (k) => (typeof s[k] === "boolean" ? s[k] : d[k]);
  const side = (p) => {
    const opacity = s[`${p}Opacity`];
    return {
      [`${p}Color`]: color(`${p}Color`),
      [`${p}Opacity`]: Number.isFinite(opacity) ? Math.min(1, Math.max(0.05, opacity)) : d[`${p}Opacity`],
      [`${p}Width`]: ORDER_LINE_WIDTHS.includes(Number(s[`${p}Width`])) ? Number(s[`${p}Width`]) : d[`${p}Width`],
      [`${p}Style`]: Object.hasOwn(ORDER_LINE_STYLES, s[`${p}Style`]) ? s[`${p}Style`] : d[`${p}Style`],
      [`${p}LabelCustom`]: bool(`${p}LabelCustom`),
      [`${p}LabelColor`]: color(`${p}LabelColor`),
      [`${p}LabelTextColor`]: color(`${p}LabelTextColor`),
    };
  };
  return {
    ...side("buy"),
    ...side("sell"),
    showLabel: bool("showLabel"),
    sideText: Object.hasOwn(ORDER_SIDE_TEXTS, s.sideText) ? s.sideText : d.sideText,
    showQty: bool("showQty"),
    showTotal: bool("showTotal"),
  };
}

/**
 * Opções da linha de um lado ("buy" | "sell"); lineStyle é a chave de ORDER_LINE_STYLES.
 * on = linha selecionada ou arrastada: contínua, opaca, mais grossa e sempre com a etiqueta (é onde se lê o preço novo).
 */
export function orderLineOptions(settings, side, on) {
  const get = (k) => settings[side + k];
  return {
    color: on ? get("Color") : hexToRgba(get("Color"), get("Opacity")),
    lineWidth: on ? Math.min(4, get("Width") + 1) : get("Width"),
    lineStyle: on ? "solid" : get("Style"),
    axisLabelVisible: on || settings.showLabel,
    axisLabelColor: get("LabelCustom") ? get("LabelColor") : "", // "" = a biblioteca usa a cor da linha
    axisLabelTextColor: get("LabelCustom") ? get("LabelTextColor") : "",
  };
}

/**
 * Etiqueta da linha: "V 0,00033 · 49,30 USDT" (total na moeda de cotação do par), só com as partes ligadas.
 * movedPrice = preço em que a linha está sendo arrastada (o total acompanha)
 * editable = a ordem pode ser alterada pela linha: a etiqueta começa com um lápis
 */
export function openOrderTitle(settings, side, it, movedPrice = null, editable = false) {
  const name = { letter: { buy: "C", sell: "V" }, word: { buy: "Compra", sell: "Venda" } }[settings.sideText]?.[side];
  const parts = [];
  if (settings.showQty) parts.push(formatQty(it.qty));
  if (settings.showTotal) {
    const quote = it.order.quoteAsset || "USDT";
    const total = movedPrice ? it.qty * movedPrice : Number(it.order.totalQuote) || it.qty * (Number(it.order.price) || Number(it.order.stopPrice) || 0);
    const totalText = ["USDT", "FDUSD", "USDC", "BRL"].includes(quote) ? total.toFixed(2).formatCurrency() : formatPrice(total);
    parts.push(`${totalText} ${quote}`);
  }
  return [editable && "✎", name, parts.join(" · ")].filter(Boolean).join(" ");
}
