import { MS } from './glide';

// Transition hooks of the ticket list: a section or a row grows in from nothing and shrinks out to nothing,
// so what is below glides rather than jumps. An element on its way out is marked: flights do not aim at it.
// Out of sight, nothing animates: unfolding a long Closed only moves what can be seen.

const EASE = 'cubic-bezier(0.45, 0, 0.2, 1)';

export function growIn(el: Element, done: () => void): void {
  const box = el.getBoundingClientRect();
  if (inSight(box)) resize(el, 0, box.height, MS.open, done);
  else done();
}

export function shrinkOut(el: Element, done: () => void): void {
  el.setAttribute('data-leaving', '');
  const box = el.getBoundingClientRect();
  if (inSight(box)) resize(el, box.height, 0, MS.close, done);
  else done();
}

function inSight(box: DOMRect): boolean {
  return box.bottom > 0 && box.top < window.innerHeight;
}

function resize(el: Element, from: number, to: number, duration: number, done: () => void): void {
  el.classList.add('resizing'); // clips what does not fit yet
  const animation = el.animate(
    [
      { height: `${from}px`, opacity: from ? 1 : 0 },
      { height: `${to}px`, opacity: to ? 1 : 0 },
    ],
    { duration, easing: EASE },
  );
  void animation.finished
    .catch(() => undefined)
    .then(() => {
      el.classList.remove('resizing');
      done();
    });
}
