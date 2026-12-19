// The stop of the rail the page is on: its link is marked and its strip unrolls (site.css), the stations before it are
// passed, the line of the rail fills as far as the page is read, and each chapter counts its stops reached. The films
// of the tour play from their start when they come into view. The ground under the page follows the scroll.

const outline = document.querySelector('.stops');
const links = [...outline.querySelectorAll('a')];
const stops = links.map((link) => document.querySelector(link.hash));
const chapters = [...outline.querySelectorAll('.chapter')].map(chapterOf);
const films = [...document.querySelectorAll('video')];
let stations = []; // the middle of each station, from the top of the outline

addEventListener('scroll', mark, { passive: true });
addEventListener('scroll', layGround, { passive: true });
addEventListener('resize', measure);
document.fonts.ready.then(measure);
measure();
layGround();
playFilmsInView();

function mark() {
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
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (const film of films) film.controls = true;
    return;
  }
  const threshold = Array.from({ length: 11 }, (_, tenth) => tenth / 10);
  const observer = new IntersectionObserver((entries) => entries.forEach(follow), { threshold });
  for (const film of films) observer.observe(film);
}

// A film starts once half of it is in view (half of the window, for a film taller than that), and pauses once it is
// out of view. The film of the hero starts as soon as it shows: the page opens on its top rows.
function follow({ target: film, isIntersecting, intersectionRect, boundingClientRect, rootBounds }) {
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
