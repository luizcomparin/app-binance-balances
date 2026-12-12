// Escolha de um preço com um clique no gráfico (botão de mira do campo Preço da boleta). Enquanto está ativa, o
// clique no painel de preço é dela: não seleciona desenhos nem começa a régua. Esc ou botão direito cancelam.

/**
 * chart: instância do Lightweight Charts
 * container/wrap: elemento do gráfico (cursor) e o que o envolve (dica no topo)
 * getSeries/getPoints: estado atual do gráfico
 * Devolve { active(), start(onEnd), cancel() }; onEnd recebe o preço clicado, ou null se a escolha foi cancelada.
 */
export function createPricePick(chart, { container, wrap, getSeries, getPoints }) {
  let onEnd = null;

  const hint = document.createElement("div");
  hint.className = "lwc-price-pick";
  hint.textContent = "Clique no preço desejado (Esc cancela)";
  hint.hidden = true;
  wrap.append(hint);

  function render() {
    container.classList.toggle("is-picking-price", !!onEnd);
    hint.hidden = !onEnd;
  }

  function finish(price) {
    if (!onEnd) return;
    const done = onEnd;
    onEnd = null; // antes do aviso: quem recebe pode começar outra escolha
    render();
    done(price);
  }

  chart.subscribeClick((param) => {
    if (!onEnd || !param.point || param.paneIndex) return; // painéis de baixo não têm preço
    const price = getSeries()?.coordinateToPrice(param.point.y);
    if (price > 0) finish(price); // eixo linear pode mostrar valores abaixo de zero: continua esperando
  });
  container.addEventListener("contextmenu", (e) => {
    if (!onEnd) return;
    e.preventDefault();
    finish(null);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") finish(null);
  });

  return {
    active: () => !!onEnd,
    /** false = gráfico ainda sem velas (nada começa) */
    start(callback) {
      if (!getSeries() || !getPoints()?.length) return false;
      finish(null);
      onEnd = callback;
      render();
      return true;
    },
    cancel: () => finish(null),
  };
}
