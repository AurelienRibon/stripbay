// The stop of the rail the page is on: its link is marked, and the tab glides to it.

const links = [...document.querySelectorAll('.stops a')];
const tab = document.querySelector('.tab');
const stops = links.map((link) => document.querySelector(link.hash));

addEventListener('scroll', mark, { passive: true });
addEventListener('resize', mark);
document.fonts.ready.then(mark);
mark();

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
