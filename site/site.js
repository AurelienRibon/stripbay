// The stop of the rail the page is on: its link is marked and its strip unrolls (site.css), the stations before it are
// passed, the line of the rail fills as far as the page is read, and each chapter counts its stops reached. The films
// of the tour play from their start when they come into view. The ground under the page follows the scroll.

const outline = document.querySelector('.stops');
const links = [...outline.querySelectorAll('a')];
const stops = links.map((link) => document.querySelector(link.hash));
const chapters = [...outline.querySelectorAll('.chapter')].map(chapterOf);
const films = [...document.querySelectorAll('video')];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let filmObserver;
let stations = []; // the middle of each station, from the top of the outline

addEventListener('scroll', mark, { passive: true });
addEventListener('scroll', layGround, { passive: true });
addEventListener('resize', measure);
document.fonts.ready.then(measure);
// Updating the chapter counts can resize the outline when the desktop rail returns.
new ResizeObserver(() => requestAnimationFrame(measure)).observe(outline);
reducedMotion.addEventListener('change', playFilmsInView);
measure();
layGround();
playFilmsInView();
watchDetails();

function mark() {
  if (!stations.length) return;
  const read = stopsRead();
  const current = Math.floor(read);
  links.forEach((link, index) => {
    if (index === current) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
    link.classList.toggle('passed', index < current);
  });
  for (const chapter of chapters) count(chapter, current);
  outline.style.setProperty('--line-read', String(lineRead(read)));
}

// Where the line runs: from the first station to the last.
function measure() {
  if (!outline.offsetHeight) {
    stations = [];
    return;
  }
  const top = outline.getBoundingClientRect().top;
  stations = links.map((link) => {
    const box = link.querySelector('.icon').getBoundingClientRect();
    return box.top + box.height / 2 - top;
  });
  outline.style.setProperty('--line-top', `${stations[0]}px`);
  outline.style.setProperty('--line-length', `${stations.at(-1) - stations[0]}px`);
  mark();
}

// How far the page is read, in stops: 2.5 when the upper third of the window is halfway from the top of the third stop
// to the top of the fourth. -1 above the first one, the last one at the bottom of the page.
function stopsRead() {
  if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2) return stops.length - 1;
  const tops = stops.map((stop) => stop.getBoundingClientRect().top - innerHeight / 3);
  const index = tops.findLastIndex((top) => top <= 0);
  if (index < 0 || index === stops.length - 1) return index;
  return index - tops[index] / (tops[index + 1] - tops[index]);
}

// The part of the line read, from 0 to 1: up to the station of the stop the page is on, then on its way to the next.
function lineRead(read) {
  if (read < 0) return 0;
  const index = Math.floor(read);
  const from = stations[index];
  const to = stations[index + 1] ?? from;
  return (from + (to - from) * (read - index) - stations[0]) / (stations.at(-1) - stations[0]);
}

// A chapter shows how many of its stops the page reached, dim before the first one.
function count({ title, own }, current) {
  const reached = own.filter((index) => index <= current).length;
  title.dataset.read = `${reached} / ${own.length}`;
  title.toggleAttribute('data-started', reached > 0);
}

function chapterOf(chapter) {
  const own = [...chapter.querySelectorAll('a')].map((link) => links.indexOf(link));
  return { title: chapter.querySelector('.group'), own };
}

// The ground a bounce of the scroll uncovers (site.css): the chrome while the hero is near, the page's further down.
function layGround() {
  document.documentElement.classList.toggle('past-hero', scrollY > innerHeight);
}

// Under reduced motion, a film waits for a click on its controls.
function playFilmsInView() {
  filmObserver?.disconnect();
  for (const film of films) {
    film.pause();
    film.controls = reducedMotion.matches;
  }
  if (reducedMotion.matches) return;
  const threshold = Array.from({ length: 11 }, (_, tenth) => tenth / 10);
  filmObserver = new IntersectionObserver((entries) => entries.forEach(follow), { threshold });
  for (const film of films) filmObserver.observe(film);
}

// A film starts once half of it is in view (half of the window, for a film taller than that), and pauses once it is
// out of view. The film of the hero starts as soon as it shows: the page opens on its top rows.
function follow({ target: film, isIntersecting, intersectionRect, boundingClientRect, rootBounds }) {
  if (reducedMotion.matches) return;
  const needed = film.classList.contains('shot') ? 0 : Math.min(boundingClientRect.height, rootBounds.height) / 2;
  if (!isIntersecting) film.pause();
  else if (film.paused && intersectionRect.height >= needed) playFromStart(film);
}

// A browser that does not let a film play by itself (an iPhone in Low Power Mode) shows its controls instead.
function playFromStart(film) {
  film.currentTime = 0;
  film.play().catch((error) => {
    if (error.name === 'NotAllowedError') film.controls = true;
  });
}

// The page is complete by default. Only decorative details wait for their own turn on screen.
function watchDetails() {
  if (reducedMotion.matches) return;
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const element = entry.target;
        observer.unobserve(element);
        element.classList.replace('waiting', 'seen');
      }
    },
    { rootMargin: '0px 0px -7% 0px' },
  );

  for (const element of document.querySelectorAll('.frame, .scrollback, .journal, .halves, .start, .say')) {
    element.classList.add('waiting');
    observer.observe(element);
  }
  for (const trace of document.querySelectorAll('.traces')) watchTrace(trace);
}

// The two details can be a screen apart. Start the second stroke only after both are visible or were seen. Once it is
// drawn, the two loop (site.css), taking over where the strokes rest.
function watchTrace(trace) {
  const picture = trace.previousElementSibling;
  const boxes = [...trace.querySelectorAll('rect')];
  const seen = new Set();
  let firstDrawn = 0;
  trace.classList.add('waiting');
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        seen.add(entry.target);
        observer.unobserve(entry.target);
      }
      const now = performance.now();
      if (!firstDrawn && seen.size) {
        firstDrawn = now;
        boxes[0].classList.add('draw');
      }
      if (seen.has(boxes[1])) {
        trace.style.setProperty('--wait', Math.max(0, firstDrawn + 1000 - now) + 'ms');
        boxes[1].addEventListener('animationend', () => trace.classList.replace('waiting', 'looping'), { once: true });
        boxes[1].classList.add('draw');
        observer.disconnect();
      }
    },
    { threshold: 0.35 },
  );
  function observeBoxes() {
    for (const box of boxes) observer.observe(box);
  }
  if (picture.complete) observeBoxes();
  else picture.addEventListener('load', observeBoxes, { once: true });
}
