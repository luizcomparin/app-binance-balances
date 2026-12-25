// Controles que só valem para moedas da Binance (conta, ordens, futuros, liquidações, negociação, alertas): com um
// ativo do Yahoo Finance aberto no gráfico (yahooAsset.js), ficam desligados e dizem por quê. A preferência salva
// (checkbox marcado) não muda e volta a valer na próxima moeda da Binance.
// Os textos são funções puras; só lockChip toca o DOM (recebe os elementos prontos).
import { assetLabel } from "./yahooAsset.js";

export const BINANCE_ONLY = "Só para moedas da Binance";

/** Texto curto do controle desligado: "Ordens abertas: só para moedas da Binance" */
export const binanceOnlyText = (name) => `${name}: só para moedas da Binance`;

/** Explicação (dica e mensagens): "Só para moedas da Binance: MSTR é um ativo do Yahoo Finance, fora da sua conta…" */
export const binanceOnlyReason = (id) =>
  `${BINANCE_ONLY}: ${assetLabel(id)} é um ativo do Yahoo Finance, fora da sua conta, dos futuros e das liquidações da Binance.`;

/**
 * Checkbox das Camadas (label.pc-chip). locked → desabilitado, esmaecido, com `text` e a dica `reason` (o texto e a
 * dica originais ficam guardados no próprio elemento); senão, se estava travado, volta ao texto e à dica originais e
 * reabilita o checkbox (quem chama ajusta o resto depois: carregando, indisponível...). Devolve locked.
 * els = { label, input, text } (text e input opcionais).
 */
export function lockChip({ label, input, text }, locked, textWhenLocked, reason) {
  if (!label) return locked;
  if (locked) {
    if (label.dataset.idleTitle === undefined) label.dataset.idleTitle = label.title || "";
    if (text && text.dataset.idleText === undefined) text.dataset.idleText = text.textContent;
    label.classList.remove("is-loading");
    label.classList.add("disabled", "binance-only");
    if (input) input.disabled = true;
    if (text) text.textContent = textWhenLocked;
    label.title = reason;
    return true;
  }
  if (!label.classList.contains("binance-only")) return false;
  label.classList.remove("disabled", "binance-only");
  if (input) input.disabled = false;
  if (text && text.dataset.idleText !== undefined) text.textContent = text.dataset.idleText;
  label.title = label.dataset.idleTitle ?? "";
  return false;
}
