// The script of the desk (page.html): the camera, the pointer, the captions and the voice of a launch film, driven by
// scripts/film/desk.ts. It takes its time from requestAnimationFrame, timers and Web Animations, all on the clock of
// the film. Points and boxes are in the pixels of the desk at rest, wherever the camera looks.

const world = document.getElementById('world');
const app = document.getElementById('app');
const pointer = document.getElementById('pointer');
const captions = document.getElementById('captions');

const REST = { x: 0, y: 0, zoom: 1 };
let camera = REST; // the corner of the desk it shows first, and how close it is
let move = null; // { from, to, start, ms }
let level = null; // draws the level of the microphone, while someone speaks
let spoken = ''; // what was said since the microphone of the app last wrote it down

window.__studio = {
  // Opens the app on that page, at that scale.
  async open(path, scale) {
    document.documentElement.style.setProperty('--app-scale', scale);
    await new Promise((resolve) => {
      app.onload = resolve;
      app.src = path;
    });
    app.contentWindow.addEventListener(
      'mousedown',
      ({ clientX, clientY }) => {
        const { x, y } = fromApp({ x: clientX, y: clientY });
        ring(x, y);
      },
      true,
    );
  },

  box(css, text) {
    const element = find(app.contentDocument, css, text) ?? find(world, css, text);
    if (!element) return null;
    const { x, y, width, height } = element.getBoundingClientRect();
    if (element.ownerDocument === document) {
      const { zoom } = camera;
      return { ...toDesk({ x, y }), width: width / zoom, height: height / zoom };
    }
    return { ...fromApp({ x, y }), width: width * appScale(), height: height * appScale() };
  },

  // Puts the pointer there, and says where that is in the picture, for the mouse of the browser.
  place(x, y) {
    pointer.style.transform = `translate(${x - 4.7}px, ${y - 3}px)`;
    return toPicture({ x, y });
  },

  look(to, ms) {
    move = { from: camera, to, start: performance.now(), ms };
  },

  isLooking: () => move !== null,

  // A caption takes the place of the one before, or of the words spoken. Null: none.
  caption(html) {
    show(html === null ? null : panel('caption', html));
  },

  // The words come one by one, a word every `msPerWord` on average, long words longer.
  speak(html, msPerWord) {
    const speech = panel('speech', `<div class="levels">${'<i></i>'.repeat(7)}</div><p>${wordsOf(html)}</p>`);
    show(speech);
    const words = [...speech.querySelectorAll('.word')];
    const said = speech.querySelector('p').textContent;
    spoken = [spoken, said].filter(Boolean).join(' ');
    const letters = said.length / words.length;
    let at = 0;
    for (const word of words) {
      const timing = { duration: 160, delay: at, easing: 'ease-out', fill: 'backwards' };
      word.animate([{ opacity: 0 }, { opacity: 1 }], timing);
      at += msPerWord * (0.5 + (0.5 * word.textContent.length) / letters);
    }
    const start = performance.now();
    const bars = [...speech.querySelectorAll('.levels i')];
    level = (now) =>
      bars.forEach((bar, index) => (bar.style.transform = `scaleY(${loudness(now - start, index, at)})`));
    return at;
  },

  // All that was said since the microphone was last listened to.
  heard() {
    const all = spoken;
    spoken = '';
    return all;
  },
};

// Once the film runs, the time of the app moves with the time of the desk (scripts/film/clock.ts).
const clocks = () => [window.ownClock, app.contentWindow.__clock];
window.ownClock = window.__clock;
window.__clock = {
  starts: [],
  stop() {
    this.starts = clocks().map((clock) => clock.stop());
    return 0;
  },
  async to(time) {
    for (const [index, clock] of clocks().entries()) await clock.to(this.starts[index] + time);
  },
};

function tick(now) {
  if (move) {
    const done = move.ms ? Math.min(1, (now - move.start) / move.ms) : 1;
    camera = between(move.from, move.to, ease(done));
    if (done === 1) move = null;
    world.style.transform = `scale(${camera.zoom}) translate(${-camera.x}px, ${-camera.y}px)`;
  }
  level?.(now);
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// The zoom grows by the same ratio at each step, and the picture slides with it, so that a single point of the desk
// stays still on the way: a straight zoom.
function between(from, to, t) {
  const zoom = from.zoom * (to.zoom / from.zoom) ** t;
  const slid = from.zoom === to.zoom ? t : (1 / zoom - 1 / from.zoom) / (1 / to.zoom - 1 / from.zoom);
  return { zoom, x: from.x + (to.x - from.x) * slid, y: from.y + (to.y - from.y) * slid };
}

function ease(t) {
  return t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
}

function toPicture({ x, y }) {
  return { x: (x - camera.x) * camera.zoom, y: (y - camera.y) * camera.zoom };
}

function toDesk({ x, y }) {
  return { x: x / camera.zoom + camera.x, y: y / camera.zoom + camera.y };
}

// A point of the page of the app, in the pixels of the desk.
function fromApp({ x, y }) {
  const corner = toDesk(app.getBoundingClientRect());
  return { x: corner.x + x * appScale(), y: corner.y + y * appScale() };
}

function appScale() {
  return Number(getComputedStyle(document.documentElement).getPropertyValue('--app-scale'));
}

function find(root, css, text) {
  return [...root.querySelectorAll(css)].find((candidate) => candidate.textContent.includes(text));
}

// Around a click.
function ring(x, y) {
  const mark = document.createElement('div');
  mark.className = 'ring';
  mark.style.left = `${x}px`;
  mark.style.top = `${y}px`;
  pointer.before(mark);
  const keyframes = [
    { transform: 'scale(0.3)', opacity: 1 },
    { transform: 'scale(1.5)', opacity: 0 },
  ];
  mark.animate(keyframes, { duration: 450, easing: 'ease-out' }).finished.then(() => mark.remove());
}

function panel(kind, html) {
  const element = document.createElement('div');
  element.className = kind;
  element.innerHTML = html;
  return element;
}

// The one before leaves, then the next comes in: never two texts at once.
function show(next) {
  level = null;
  for (const before of captions.children) {
    const leaving = before.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 160,
      easing: 'ease-in',
      fill: 'forwards',
    });
    leaving.finished.then(() => before.remove());
  }
  if (!next) return;
  captions.append(next);
  const keyframes = [
    { opacity: 0, transform: 'translateY(16px)' },
    { opacity: 1, transform: 'none' },
  ];
  next.animate(keyframes, { duration: 300, delay: 160, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' });
}

function wordsOf(html) {
  return html.replace(/(<[^>]+>)|(\S+)/g, (_, tag, word) => tag ?? `<span class="word">${word}</span>`);
}

// How high a bar stands, from 0 to 1: the syllables of a voice, then silence once all is said.
function loudness(ms, bar, until) {
  if (ms > until) return 0.12;
  const voice = Math.abs(Math.sin(ms / 170 + bar * 1.3) * Math.sin(ms / 410 + bar * 0.7));
  return 0.15 + 0.85 * voice;
}

const forever = { duration: 1000, iterations: Infinity, id: 'studio-keeper' }; // KEEPER in clock.ts
document.getElementById('keeper').animate([{ opacity: 0.001 }, { opacity: 0.0015 }], forever);
