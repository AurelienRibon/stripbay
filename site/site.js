// The stop of the rail the page is on: its link is marked, and the tab glides to it. The films of the tour play from
// their start when they come into view. The ground under the page follows the scroll.

const links = [...document.querySelectorAll('.stops a')];
const tab = document.querySelector('.tab');
const stops = links.map((link) => document.querySelector(link.hash));
const films = [...document.querySelectorAll('video')];

addEventListener('scroll', mark, { passive: true });
addEventListener('scroll', layGround, { passive: true });
addEventListener('resize', mark);
document.fonts.ready.then(mark);
mark();
layGround();
playFilmsInView();

function mark() {
  const current = links[currentStop()];
  for (const link of links) {
    if (link === current) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }
  tab.classList.toggle('on', Boolean(current));
  if (!current) return;
  tab.style.setProperty('--tab-top', `${current.offsetTop}px`);
  tab.style.setProperty('--tab-height', `${current.offsetHeight}px`);
}

// The last stop whose top passed the upper third of the window: none above the first one, the last one at the
// bottom of the page.
function currentStop() {
  if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2) return stops.length - 1;
  const line = innerHeight / 3;
  return stops.findLastIndex((stop) => stop.getBoundingClientRect().top <= line);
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
