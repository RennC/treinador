// Linhas cinzas do TM: cada classe → Training → Preview (curvas cúbicas com alças de 24px).
const HANDLE = 24;
const NS = 'http://www.w3.org/2000/svg';

// Caminho SVG de (x0, y0) até (x1, y1), como o tm-svg-connectors do TM (parte pura, testável no Node).
export const linkPath = (x0, y0, x1, y1) => {
  const f = value => value.toFixed(1);
  return `M ${f(x0)} ${f(y0)} C ${f(x0 + HANDLE)} ${f(y0)} ${f(x1 - HANDLE)} ${f(y1)} ${f(x1)} ${f(y1)}`;
};

// Desenha as linhas no svg (que fica atrás dos cartões). Não desenha nada se o svg ou o hub estiverem escondidos.
export function drawLinks(svg, fromEls, hubEl, toEl) {
  const origin = svg.getBoundingClientRect();
  const hub = hubEl.getBoundingClientRect();
  if (!svg.getClientRects().length || !hub.width) {
    svg.replaceChildren();
    return;
  }
  // Meio vertical do Training; as linhas saem 1px fora das bordas, como no TM.
  const hubY = hub.top + hub.height / 2 - origin.top;
  const paths = [];
  for (const from of fromEls) {
    const box = from.getBoundingClientRect();
    if (!box.width) continue;
    paths.push(linkPath(box.right + 1 - origin.left, box.top + box.height / 2 - origin.top, hub.left - 1 - origin.left, hubY));
  }
  const to = toEl.getBoundingClientRect();
  if (to.width) paths.push(linkPath(hub.right + 1 - origin.left, hubY, to.left - 1 - origin.left, to.top + to.height / 2 - origin.top));
  svg.replaceChildren(...paths.map(d => {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    return path;
  }));
}

// Redesenha quando a página rola (Training e Preview ficam parados no meio da tela), quando a janela muda de tamanho, quando um cartão muda de altura ou quando cartões entram ou saem da lista.
export function watchLinks(svg, listEl, hubEl, toEl) {
  let frame = 0;
  const redraw = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => drawLinks(svg, [...listEl.children], hubEl, toEl));
  };
  const sizes = new ResizeObserver(redraw);
  const observeAll = () => {
    sizes.disconnect();
    for (const element of [svg, hubEl, toEl, ...listEl.children]) sizes.observe(element);
  };
  new MutationObserver(() => { observeAll(); redraw(); }).observe(listEl, { childList: true });
  window.addEventListener('resize', redraw);
  window.addEventListener('scroll', redraw, { passive: true });
  observeAll();
  return redraw;
}
