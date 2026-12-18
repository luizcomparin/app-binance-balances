// Escolha de um preço (botão de mira do campo Preço da boleta) ou de uma vela (início do replay) com um clique no gráfico.
// Enquanto está ativa, o clique é dela: não seleciona desenhos nem começa a régua. Esc ou botão direito cancelam.

/**
 * chart: instância do Lightweight Charts
 * container/wrap: elemento do gráfico (cursor) e o que o envolve (dica no topo da parte visível)
 * getSeries/getPoints: estado atual do gráfico
 * Devolve { active(), start(onEnd, kind), cancel() }; onEnd recebe o preço clicado (kind "price") ou a abertura da vela
 * clicada, em ms (kind "candle"), ou null se a escolha foi cancelada.
 */
export function createPricePick(chart, { container, wrap, getSeries, getPoints }) {
  let onEnd = null;
  let kind = "price";

  const hint = document.createElement("div");
  hint.className = "lwc-price-pick";
  hint.hidden = true;
  // trilho da altura do gráfico: nele a dica gruda (sticky) logo abaixo da barra de controles ao rolar a página
  const track = document.createElement("div");
  track.className = "lwc-price-pick-track";
  track.append(hint);
  wrap.append(track);

  function render() {
    container.classList.toggle("is-picking-price", !!onEnd);
    hint.hidden = !onEnd;
    hint.textContent = `${kind === "candle" ? "Clique na vela em que o replay começa" : "Clique no preço desejado"} (Esc cancela)`;
  }

  function finish(value) {
    if (!onEnd) return;
    const done = onEnd;
    onEnd = null; // antes do aviso: quem recebe pode começar outra escolha
    render();
    done(value);
  }

  chart.subscribeClick((param) => {
    if (!onEnd || !param.point) return;
    if (kind === "candle") {
      const points = getPoints();
      if (!points?.length || param.logical == null) return;
      // no espaço vazio das pontas, vale a vela mais próxima
      return finish(points[Math.min(points.length - 1, Math.max(0, Math.round(param.logical)))].time);
    }
    if (param.paneIndex) return; // painéis de baixo não têm preço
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
    start(callback, what = "price") {
      if (!getSeries() || !getPoints()?.length) return false;
      finish(null);
      onEnd = callback;
      kind = what;
      render();
      return true;
    },
    cancel: () => finish(null),
  };
}
