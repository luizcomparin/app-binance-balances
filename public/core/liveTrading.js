// Regra "para negociar, sempre ao vivo": com a negociação ligada, o "Ao vivo" não pode ficar desligado.
//   - desligar o "Ao vivo" desliga a negociação antes (se ela não desligar, o "Ao vivo" continua ligado);
//   - negociação ligada com o "Ao vivo" desligado (acabou de ser ligada, ou já estava no server ao abrir a página)
//     liga o "Ao vivo".
// As dependências (core/live.js e core/trading.js) vêm de fora para a regra ser testada sem navegador.
export function createLiveTradingRule({ isLiveEnabled, setLiveEnabled, isTradingEnabled, setTradingEnabled, refreshTradingStatus }) {
  /** Desliga o "Ao vivo" e, antes dele, a negociação. Lança (com o "Ao vivo" ainda ligado) se ela não desligar. */
  async function turnLiveOff() {
    await refreshTradingStatus(); // outra aba pode ter ligado a negociação depois da última leitura
    if (isTradingEnabled()) {
      try {
        await setTradingEnabled(false);
      } catch (err) {
        // server reiniciado: o pedido é recusado, mas o status relido já diz que a negociação está desligada
        if (isTradingEnabled()) throw err;
      }
      if (isTradingEnabled()) throw new Error("o server respondeu que a negociação continua ligada.");
    }
    setLiveEnabled(false);
  }

  /** Chamado a cada status novo da negociação. */
  function keepLiveWhileTrading() {
    if (isTradingEnabled() && !isLiveEnabled()) setLiveEnabled(true);
  }

  return { turnLiveOff, keepLiveWhileTrading };
}
