// Regra "para negociar, sempre ao vivo": com a negociação ligada, o "Ao vivo" não pode ficar desligado.
//   - desligar o "Ao vivo" desliga a negociação antes (se ela não desligar, o "Ao vivo" continua ligado);
//   - negociação ligada com o "Ao vivo" desligado (acabou de ser ligada, ou já estava no server ao abrir a página)
//     liga o "Ao vivo";
//   - conexão do "Ao vivo" caiu (status "reconnecting": com o server ou do server com a Binance) desliga a
//     negociação. Sem resposta do server, tenta de novo até confirmar. Ela não religa sozinha quando a conexão volta.
// As dependências (core/live.js e core/trading.js) vêm de fora para a regra ser testada sem navegador.
const RETRY_MS = 3000;

export function createLiveTradingRule({
  isLiveEnabled,
  setLiveEnabled,
  liveStatus,
  isTradingEnabled,
  setTradingEnabled,
  refreshTradingStatus,
  onDropped = () => {}, // a negociação foi desligada por queda da conexão
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  let dropping = false;

  const isConnectionDown = () => isLiveEnabled() && liveStatus() === "reconnecting";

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

  // Uma vez vista a queda, desliga mesmo que a conexão volte antes de o server confirmar
  async function turnTradingOffByDrop() {
    if (dropping) return;
    dropping = true;
    try {
      while (isTradingEnabled()) {
        try {
          await setTradingEnabled(false);
        } catch (err) {
          console.warn(`Conexão caiu e a negociação ainda não foi desligada: ${err.message}`);
        }
        if (isTradingEnabled()) await wait(RETRY_MS);
      }
      onDropped();
    } finally {
      dropping = false;
    }
  }

  /** Chamado a cada status novo da negociação ou do "Ao vivo". */
  async function enforce() {
    if (!isTradingEnabled()) return;
    if (!isLiveEnabled()) setLiveEnabled(true);
    else if (isConnectionDown()) await turnTradingOffByDrop();
  }

  return { turnLiveOff, enforce, isConnectionDown };
}
