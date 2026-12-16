// The title of a ticket flying between its row in a list and the top of its page, in a page transition
// (pageTransition.ts). Copies of it fly, above the page: the page it leaves is gone before the next one comes. It
// waits where it was while the next page gets ready, then flies to its new place, scaled from its corner, the title
// it was crossfading into the one it becomes. The titles themselves hide meanwhile.

const MS = 300;
const EASE = 'cubic-bezier(0.45, 0, 0.2, 1)'; // the ticket list's own (app/motion.ts)
// What a title looks like, out of its page. Its text is plain.
const LOOK = [
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'font-stretch',
  'font-feature-settings',
  'font-variation-settings',
  'line-height',
  'letter-spacing',
  'word-spacing',
  'color',
  'text-transform',
  'white-space',
  'text-wrap-style',
  'text-overflow',
  'overflow',
  '-webkit-font-smoothing',
];

export interface TitleFlight {
  // Flies to the title of the next page, then gives it its place.
  landOn(target: HTMLElement): Promise<void>;
  // The next page shows no title to land on: it goes the way its page went.
  goWith(keyframes: Keyframe[], options: KeyframeAnimationOptions): Promise<void>;
  // Gone at once, the titles shown again.
  remove(): void;
}

export function liftTitle(source: HTMLElement): TitleFlight {
  const from = source.getBoundingClientRect();
  const flight = document.createElement('div');
  flight.className = 'title-flight';
  flight.setAttribute('aria-hidden', 'true');
  const leaving = copyOf(source, from);
  flight.append(leaving);
  place(flight, from);
  document.body.append(flight);
  const shown = [hide(source)];
  const animations: Animation[] = [];

  function remove(): void {
    for (const animation of animations) animation.cancel();
    flight.remove();
    for (const show of shown) show();
  }

  return {
    async landOn(target) {
      const to = target.getBoundingClientRect();
      const arriving = copyOf(target, to);
      flight.append(arriving);
      place(flight, to);
      shown.push(hide(target));
      // The flight takes the size it lands at, moved and scaled back to where it leaves: the title it was fills its
      // width.
      leaving.style.transform = `scale(${to.width / from.width})`;
      const lift = `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})`;
      const timing: KeyframeAnimationOptions = { duration: MS, easing: EASE, fill: 'forwards' };
      animations.push(
        flight.animate([{ transform: lift }, { transform: 'none' }], timing),
        leaving.animate([{ opacity: 1 }, { opacity: 0 }], timing),
        arriving.animate([{ opacity: 0 }, { opacity: 1 }], timing),
      );
      if (await played(animations)) remove();
    },
    async goWith(keyframes, options) {
      animations.push(flight.animate(keyframes, { ...options, fill: 'forwards' }));
      if (await played(animations)) remove();
    },
    remove,
  };
}

// A title as it shows, in a box of its size: its own words, its own breaks.
function copyOf(title: HTMLElement, box: DOMRect): HTMLElement {
  const copy = document.createElement('span');
  const style = getComputedStyle(title);
  for (const property of LOOK) copy.style.setProperty(property, style.getPropertyValue(property));
  copy.style.width = `${box.width}px`;
  copy.style.height = `${box.height}px`;
  copy.textContent = title.textContent;
  return copy;
}

function place(flight: HTMLElement, box: DOMRect): void {
  Object.assign(flight.style, {
    left: `${box.left}px`,
    top: `${box.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
  });
}

// Hidden in place, its room kept. Returns what shows it again.
function hide(title: HTMLElement): () => void {
  title.style.visibility = 'hidden';
  return () => title.style.removeProperty('visibility');
}

// False when one was cancelled: the flight was removed already.
function played(animations: Animation[]): Promise<boolean> {
  return Promise.all(animations.map((animation) => animation.finished)).then(
    () => true,
    () => false,
  );
}
