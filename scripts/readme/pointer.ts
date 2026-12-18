import { KEEPER } from '../film/clock';

// What the studio adds to a page: a pointer drawn over it, since a headless browser draws none, which follows the
// mouse of the browser, or goes where it is placed out of the window, where the mouse sends nothing, and rings where
// it clicks, a mark drawn around an element to point at it, and a way to find
// where an element is.
//
// Popovers and modal dialogs show in the browser's top layer, over any z-index of the page: the pointer, its rings and
// the marks are drawn in a layer of their own up there, raised over each popover or dialog that opens, before it is
// painted.
// The page takes an open popover for an overlay that holds the keys, but a tooltip: the layer is one, as it takes none.
//
// Chrome draws a frame only while something runs, and a capture waits for that frame: on a page at rest it would
// wait forever. So one pixel of the page never rests, on an animation too faint to change any color (Chrome does
// not run the animations of what cannot be seen: the pointer, which waits off screen, would not do).

const ARROW =
  '<svg width="22" height="22" viewBox="0 0 22 22" xmlns="http://www.w3.org/2000/svg">' +
  '<path d="M4 2.5v15.2l4-3.7 2.7 6.2 2.6-1.1-2.7-6.1h5.6z" fill="#111" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/>' +
  '</svg>';

// The whole viewport, see-through, with none of the frame, padding and colors of a popover.
const LAYER_STYLE = [
  'position: fixed',
  'inset: 0',
  'width: auto',
  'height: auto',
  'margin: 0',
  'padding: 0',
  'border: 0',
  'background: transparent',
  'overflow: visible',
  'pointer-events: none',
].join('; ');

const POINTER_STYLE = [
  'position: fixed',
  'left: 0',
  'top: 0',
  'filter: drop-shadow(0 1px 2px rgb(0 0 0 / 0.35))',
  'transform: translate(-100px, -100px)',
].join('; ');

const KEEPER_STYLE = [
  'position: fixed',
  'left: 0',
  'top: 0',
  'z-index: 2147483647',
  'width: 1px',
  'height: 1px',
  'background: #000',
  'pointer-events: none',
].join('; ');

const RING_STYLE = [
  'position: fixed',
  'width: 36px',
  'height: 36px',
  'margin: -18px 0 0 -18px',
  'border-radius: 50%',
  'background: rgb(84 104 255 / 0.35)',
].join('; ');

// A mark around an element: a stroke of marker pen, in a color no part of the app has, that draws itself.
export const MARK_MS = 600; // for a mark to draw itself
const MARK = { color: '#e5177b', width: 3, radius: 12, fadeMs: 300 };
const MARK_STYLE = 'position: fixed; inset: 0; width: 100%; height: 100%; overflow: visible';
const SVG = 'http://www.w3.org/2000/svg';

export const POINTER = `window.__studio = (() => {
  const layer = document.createElement('div');
  layer.popover = 'manual';
  layer.setAttribute('role', 'tooltip');
  layer.setAttribute('aria-hidden', 'true');
  layer.style.cssText = ${JSON.stringify(LAYER_STYLE)};
  const pointer = document.createElement('div');
  pointer.style.cssText = ${JSON.stringify(POINTER_STYLE)};
  pointer.innerHTML = ${JSON.stringify(ARROW)};
  layer.append(pointer);
  document.documentElement.append(layer);
  layer.showPopover();
  const raise = () => {
    layer.hidePopover();
    layer.showPopover();
  };
  addEventListener('beforetoggle', (event) => {
    if (event.target !== layer && event.newState === 'open') queueMicrotask(raise);
  }, true);
  const keeper = document.createElement('div');
  keeper.style.cssText = ${JSON.stringify(KEEPER_STYLE)};
  document.documentElement.append(keeper);
  keeper.animate([{ opacity: 0.001 }, { opacity: 0.0015 }], { duration: 1000, iterations: Infinity, id: '${KEEPER}' });
  function place(x, y) {
    pointer.style.transform = 'translate(' + (x - 4) + 'px, ' + (y - 2) + 'px)';
  }
  addEventListener('mousemove', (event) => place(event.clientX, event.clientY), true);
  addEventListener('mousedown', (event) => {
    const ring = document.createElement('div');
    ring.style.cssText = ${JSON.stringify(RING_STYLE)};
    ring.style.left = event.clientX + 'px';
    ring.style.top = event.clientY + 'px';
    pointer.before(ring);
    const fade = ring.animate(
      [{ transform: 'scale(0.3)', opacity: 1 }, { transform: 'scale(1.5)', opacity: 0 }],
      { duration: 450, easing: 'ease-out' },
    );
    fade.finished.then(() => ring.remove());
  }, true);
  // A mark around the text of the element, the margin out, wherever its box ends. One at a time: the one before fades
  // as the next draws. Its stroke grows from the top left corner, clockwise, as a pen goes round: it never shows at
  // once.
  let mark = null;
  function circle(css, text, margin) {
    const element = find(css, text);
    if (!element) return false;
    const range = document.createRange();
    range.selectNodeContents(element);
    const { x, y, width, height } = range.getBoundingClientRect();
    if (mark) fadeAway(mark);
    const svg = document.createElementNS(${JSON.stringify(SVG)}, 'svg');
    svg.style.cssText = ${JSON.stringify(MARK_STYLE)};
    const rect = document.createElementNS(${JSON.stringify(SVG)}, 'rect');
    const shape = {
      x: x - margin,
      y: y - margin,
      width: width + 2 * margin,
      height: height + 2 * margin,
      rx: ${MARK.radius},
      fill: 'none',
      stroke: ${JSON.stringify(MARK.color)},
      'stroke-width': ${MARK.width},
    };
    for (const [name, value] of Object.entries(shape)) rect.setAttribute(name, String(value));
    svg.append(rect);
    pointer.before(svg);
    const length = rect.getTotalLength();
    rect.style.strokeDasharray = length + 'px ' + length + 'px';
    rect.style.strokeDashoffset = length + 'px';
    rect.animate(
      [{ strokeDashoffset: length + 'px' }, { strokeDashoffset: '0px' }],
      { duration: ${MARK_MS}, easing: 'ease-out', fill: 'forwards' },
    );
    mark = svg;
    return true;
  }
  function fadeAway(element) {
    const fade = element.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ${MARK.fadeMs}, fill: 'forwards' });
    fade.finished.then(() => element.remove());
  }
  function find(css, text) {
    return [...document.querySelectorAll(css)].find((candidate) => candidate.textContent.includes(text));
  }
  function box(css, text) {
    const element = find(css, text);
    if (!element) return null;
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  }
  return { box, circle, place };
})();`;
