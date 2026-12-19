// Linhas das ordens abertas manipuláveis no gráfico (só com o modo Negociável; quem liga é PriceChartPanel.js).
// Clique seleciona a linha; com ela selecionada, apertar e arrastar move o preço; clique duplo abre a janela de alteração.
// Nada é enviado daqui: soltar a linha só chama onEdit, e a janela (order-edit/OrderEditModal.js) pede a confirmação.
// Quem desenha as linhas é drawPriceLines (overlays.js), com o que active() devolve.
import { lineAt } from "./alertLines.js";

const HIT_PX = 5; // distância da linha, em px, que ainda pega
const MOVE_PX = 4; // menos que isso é clique (a mão treme no clique duplo), não arraste

/**
 * container: elemento do gráfico; getSeries(): série principal; getOrders(): linhas na tela [{ id, price, movable }];
 * inPane(pt): ponto no painel de preço; isBusy(): ferramenta, régua ou escolha de preço em andamento (o clique é delas);
 * round(price): preço no passo do eixo; redraw(): redesenha as linhas; onEdit(id, preço novo | null): soltou a linha em
 * outro preço, ou clique duplo (null). Depois do arraste a linha fica onde foi solta até release().
 */
export function createOrderLines({ container, getSeries, getOrders, inPane, isBusy, round, redraw, onEdit }) {
  let enabled = false;
  let selected = null;
  let moved = null; // { id, price }: linha fora do preço da ordem (arrastando, ou solta esperando a confirmação)
  let press = null; // { id, startY, drag, moving }

  const local = (e) => {
    const r = container.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const find = (id) => getOrders().find((o) => o.id === id);
  function hitAt(y) {
    const series = getSeries();
    const lines = getOrders().map((o) => ({ id: o.id, y: series?.priceToCoordinate(moved?.id === o.id ? moved.price : o.price) ?? null }));
    // linhas coladas: a selecionada tem preferência
    return lineAt(lines.filter((l) => l.id === selected), y, HIT_PX) ?? lineAt(lines, y, HIT_PX);
  }
  function select(id) {
    if (selected === id) return;
    selected = id;
    redraw();
  }
  function release() {
    press = null;
    if (!moved) return;
    moved = null;
    redraw();
  }

  // Captura, antes dos desenhos e do próprio gráfico
  container.addEventListener(
    "pointerdown",
    (e) => {
      if (!enabled || e.button !== 0 || e.shiftKey || isBusy()) return;
      const pt = local(e);
      if (!inPane(pt)) return;
      const id = hitAt(pt.y);
      if (!id) return select(null);
      e.stopImmediatePropagation();
      press = { id, startY: pt.y, drag: id === selected && !!find(id)?.movable, moving: false };
    },
    { capture: true }
  );
  container.addEventListener(
    "mousedown",
    (e) => {
      if (!press?.drag) return; // linha ainda não selecionada: arrastar continua movendo o gráfico
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    { capture: true }
  );
  window.addEventListener("pointermove", (e) => {
    if (!press) return;
    const pt = local(e);
    if (!press.moving && Math.abs(pt.y - press.startY) < MOVE_PX) return;
    if (!press.drag) {
      press = null; // arrastou o gráfico: não é clique na linha
      return;
    }
    const price = getSeries()?.coordinateToPrice(pt.y);
    if (!(price > 0)) return;
    press.moving = true;
    moved = { id: press.id, price: round(price) };
    redraw();
  });
  window.addEventListener("pointerup", () => {
    const p = press;
    press = null;
    if (!p) return;
    if (!p.moving) return select(p.id);
    const order = find(p.id);
    // a ordem saiu (executou, foi cancelada) durante o arraste, ou a linha voltou ao lugar: nada a confirmar
    if (!order || !moved || moved.price === order.price) return release();
    onEdit(p.id, moved.price);
  });
  window.addEventListener("pointercancel", release);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !enabled) return;
    if (press) release();
    else if (!moved) select(null); // com a janela aberta, o Esc é dela
  });
  container.addEventListener(
    "dblclick",
    (e) => {
      if (!enabled || e.shiftKey || moved || isBusy()) return;
      const pt = local(e);
      const id = inPane(pt) ? hitAt(pt.y) : null;
      if (!id) return;
      e.stopImmediatePropagation();
      onEdit(id, null);
    },
    { capture: true }
  );
  container.addEventListener("pointermove", (e) => {
    const pt = local(e);
    container.classList.toggle("is-order-hover", enabled && (!!press?.drag || (!isBusy() && inPane(pt) && hitAt(pt.y) !== null)));
  });
  container.addEventListener("pointerleave", () => !press && container.classList.remove("is-order-hover"));

  return {
    /** linha destacada e o preço em que ela está sendo mostrada: { id, price } (price null = o da ordem), ou null */
    active: () => (moved ? { ...moved } : selected ? { id: selected, price: null } : null),
    setEnabled(on) {
      if (enabled === on) return;
      enabled = on;
      container.classList.remove("is-order-hover");
      release();
      selected = null;
      redraw(); // o lápis das etiquetas aparece ou some
    },
    isEnabled: () => enabled,
    /** a linha solta volta ao preço da ordem (janela fechada) */
    release,
    /** troca de moeda: esquece tudo sem redesenhar */
    reset() {
      selected = moved = press = null;
    },
  };
}
