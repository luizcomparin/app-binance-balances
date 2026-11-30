// Tooltip único do app: qualquer elemento com data-tip mostra o texto num balão flutuante preso ao
// <body> (position: fixed, z-index alto). Assim o balão nunca fica atrás de outro elemento por causa
// do contexto de empilhamento do pai (ex.: títulos dos painéis do gráfico de preço), e abre para
// cima ou para os lados sozinho quando não cabe na tela.

const GAP = 6; // distância entre o elemento e o balão
const MARGIN = 8; // distância mínima das bordas da janela

// Posição do balão (canto superior esquerdo) em coordenadas da janela.
// anchor: retângulo do elemento ({ left, right, top, bottom }); tip: { width, height }; viewport: { width, height }.
// Abre abaixo do elemento, alinhado à esquerda; se não couber embaixo e couber em cima, abre em cima.
// Na horizontal é empurrado para dentro da janela.
export function placeTooltip(anchor, tip, viewport) {
  const below = anchor.bottom + GAP;
  const above = anchor.top - GAP - tip.height;
  const fitsBelow = below + tip.height <= viewport.height - MARGIN;
  const top = !fitsBelow && above >= MARGIN ? above : below;
  const maxLeft = viewport.width - MARGIN - tip.width;
  const left = Math.max(MARGIN, Math.min(anchor.left, maxLeft));
  return { left, top };
}

let tipEl = null;
let current = null;

function show(target) {
  const text = target.getAttribute("data-tip");
  if (!text) return;
  current = target;
  tipEl.textContent = text;
  tipEl.hidden = false;
  const { left, top } = placeTooltip(
    target.getBoundingClientRect(),
    { width: tipEl.offsetWidth, height: tipEl.offsetHeight },
    { width: window.innerWidth, height: window.innerHeight }
  );
  tipEl.style.left = `${left}px`;
  tipEl.style.top = `${top}px`;
}

function hide() {
  current = null;
  if (tipEl) tipEl.hidden = true;
}

// liga o tooltip para a página inteira (delegação no document: vale também para HTML gerado depois)
export function initTooltip() {
  if (tipEl) return;
  tipEl = document.createElement("div");
  tipEl.className = "app-tooltip";
  tipEl.setAttribute("role", "tooltip");
  tipEl.hidden = true;
  document.body.appendChild(tipEl);

  document.addEventListener("mouseover", (e) => {
    const target = e.target.closest?.("[data-tip]");
    if (target === current) return;
    if (target) show(target);
    else hide();
  });
  document.addEventListener("mouseout", (e) => {
    if (current && !current.contains(e.relatedTarget)) hide();
  });
  // rolagem ou clique deixam o balão fora do lugar: some até o próximo hover
  window.addEventListener("scroll", hide, true);
  document.addEventListener("mousedown", hide);
}
