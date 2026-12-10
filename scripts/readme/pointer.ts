// What the studio adds to a page: a pointer drawn over it, since a headless browser draws none, which follows the
// mouse of the browser and rings where it clicks, and a way to find where an element is.
//
// Chrome draws a frame only while something runs, and a capture waits for that frame: on a page at rest it would
// wait forever. So one pixel of the page never rests, on an animation too faint to change any color (Chrome does
// not run the animations of what cannot be seen: the pointer, which waits off screen, would not do).

const ARROW =
  '<svg width="22" height="22" viewBox="0 0 22 22" xmlns="http://www.w3.org/2000/svg">' +
  '<path d="M4 2.5v15.2l4-3.7 2.7 6.2 2.6-1.1-2.7-6.1h5.6z" fill="#111" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/>' +
  '</svg>';

const POINTER_STYLE = [
  'position: fixed',
  'left: 0',
  'top: 0',
  'z-index: 2147483647',
  'pointer-events: none',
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
  'z-index: 2147483646',
  'pointer-events: none',
  'width: 36px',
  'height: 36px',
  'margin: -18px 0 0 -18px',
  'border-radius: 50%',
  'background: rgb(84 104 255 / 0.35)',
].join('; ');

export const POINTER = `window.__studio = (() => {
  const pointer = document.createElement('div');
  pointer.style.cssText = ${JSON.stringify(POINTER_STYLE)};
  pointer.innerHTML = ${JSON.stringify(ARROW)};
  document.documentElement.append(pointer);
  const keeper = document.createElement('div');
  keeper.style.cssText = ${JSON.stringify(KEEPER_STYLE)};
  document.documentElement.append(keeper);
  keeper.animate([{ opacity: 0.001 }, { opacity: 0.0015 }], { duration: 1000, iterations: Infinity });
  addEventListener('mousemove', (event) => {
    pointer.style.transform = 'translate(' + (event.clientX - 4) + 'px, ' + (event.clientY - 2) + 'px)';
  }, true);
  addEventListener('mousedown', (event) => {
    const ring = document.createElement('div');
    ring.style.cssText = ${JSON.stringify(RING_STYLE)};
    ring.style.left = event.clientX + 'px';
    ring.style.top = event.clientY + 'px';
    document.documentElement.append(ring);
    const fade = ring.animate(
      [{ transform: 'scale(0.3)', opacity: 1 }, { transform: 'scale(1.5)', opacity: 0 }],
      { duration: 450, easing: 'ease-out' },
    );
    fade.finished.then(() => ring.remove());
  }, true);
  function box(css, text) {
    const element = [...document.querySelectorAll(css)].find((candidate) => candidate.textContent.includes(text));
    if (!element) return null;
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  }
  return { box };
})();`;
