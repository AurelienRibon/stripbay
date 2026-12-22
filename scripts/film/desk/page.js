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
const LEAVES_MS = 130; // for a caption to make room for the next
const WORD_MS = 65;
// Open at its foot, over the outline of the bubble.
const TAIL = `<svg class="tail" viewBox="0 0 76 56"><path d="M3 60 C 26 44 42 26 52 3 C 60 26 64 44 71 60" fill="#fff"
  stroke="#10191b" stroke-width="4" stroke-linejoin="round" /></svg>`;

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

  // A caption takes the place of the one before, or of the words spoken, and is written word by word. Null: none.
  caption(html) {
    const caption = html === null ? null : panel('caption', wordsOf(html));
    show(caption);
    if (caption) write(caption);
  },

  // The words come one by one, a word every `msPerWord` on average, long words longer. `from`: what it is said into.
  speak(html, from, msPerWord) {
    const levels = `<div class="levels">${'<i></i>'.repeat(7)}</div>`;
    const speech = panel('speech', `${TAIL}${levels}<p>${wordsOf(html)}</p>`);
    show(speech);
    pointTail(speech, toPicture(fromApp(middleOf(find(app.contentDocument, from, '')))).x);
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
    const leaving = before.animate([{}, { opacity: 0, transform: 'scale(0.92)' }], {
      duration: LEAVES_MS,
      easing: 'ease-in',
      fill: 'forwards',
    });
    leaving.finished.then(() => before.remove());
  }
  if (!next) return;
  captions.append(next);
  const keyframes = [
    { opacity: 0, transform: 'translateY(30px) scale(0.72)' },
    { opacity: 1, transform: 'translateY(-4px) scale(1.05)', offset: 0.55 },
    { opacity: 1, transform: 'none' },
  ];
  next.animate(keyframes, { duration: 360, delay: LEAVES_MS, easing: 'ease-out', fill: 'backwards' });
}

// The words of a caption jump in one after the other, the marker right before those it goes under.
function write(caption) {
  const words = [...caption.querySelectorAll('.word')];
  const start = LEAVES_MS + 110;
  for (const [index, word] of words.entries()) {
    const keyframes = [
      { opacity: 0, transform: 'translateY(0.35em) scale(0.7)' },
      { opacity: 1, transform: 'translateY(-0.05em) scale(1.08)', offset: 0.6 },
      { opacity: 1, transform: 'none' },
    ];
    const delay = start + index * WORD_MS;
    word.animate(keyframes, { duration: 240, delay, easing: 'ease-out', fill: 'backwards' });
    const marker = word.closest('b');
    if (marker?.querySelector('.word') !== word) continue;
    marker.animate([{ backgroundSize: '0% 100%' }, { backgroundSize: '100% 100%' }], {
      duration: 90 + 60 * marker.querySelectorAll('.word').length,
      delay: delay - 30,
      easing: 'ease-out',
      fill: 'backwards',
    });
  }
}

// The tail of the bubble stands under that point of the picture, or as near as the bubble goes.
function pointTail(speech, x) {
  const { offsetLeft, offsetWidth } = speech;
  const left = Math.min(Math.max(x - offsetLeft - 50, 50), offsetWidth - 130);
  speech.querySelector('.tail').style.left = `${left}px`;
}

function middleOf(element) {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x: x + width / 2, y: y + height / 2 };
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
