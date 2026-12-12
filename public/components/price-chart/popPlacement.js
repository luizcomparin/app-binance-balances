// Mantém um menu da barra do gráfico (.pc-pop) dentro da janela: camadas e layouts.

const MARGIN = 8;
const MIN_HEIGHT = 240;

// O menu abre onde o CSS o põe (alinhado ao botão); sem espaço de um lado, desliza para o outro até caber.
// A altura vai até a borda de baixo da janela (o resto rola dentro do menu), com um mínimo utilizável.
// Devolve a função que reposiciona: chame ao abrir. Ao redimensionar ou rolar a página, é automático
export function keepPopInWindow(pop) {
  function place() {
    if (pop.hidden) return;
    const { clientWidth, clientHeight } = document.documentElement;
    pop.style.translate = "";
    const { top } = pop.getBoundingClientRect();
    pop.style.maxHeight = `${Math.max(MIN_HEIGHT, clientHeight - MARGIN - Math.max(top, MARGIN))}px`;
    const { left, right } = pop.getBoundingClientRect();
    // se não couber dos dois lados, vale a borda esquerda
    const shift = Math.max(MARGIN - left, Math.min(0, clientWidth - MARGIN - right));
    if (shift) pop.style.translate = `${shift}px`;
  }
  window.addEventListener("resize", place);
  window.addEventListener("scroll", place, { passive: true });
  return place;
}
