// The look picker of the preview of DOCK-374: a panel to switch the rail between the proposals. Nothing here ships.
// ?look=<name> picks one for a capture, and hides the panel with &bare.

const LOOKS = [
  ['today', 'Today'],
  ['app', 'App'],
  ['route', 'Route'],
  ['tiles', 'Tiles'],
];
const params = new URLSearchParams(location.search);
let look = params.get('look') ?? localStorage.getItem('dock-374-look') ?? 'route';

const sheet = document.createElement('link');
sheet.rel = 'stylesheet';
document.head.append(sheet);

if (!params.has('bare')) document.body.append(panel());
apply(look);
addEventListener('scroll', followRoute, { passive: true });
addEventListener('resize', followRoute);
document.fonts.ready.then(followRoute);

function apply(name) {
  look = name;
  localStorage.setItem('dock-374-look', name);
  document.documentElement.dataset.look = name;
  for (const button of document.querySelectorAll('.picker button')) {
    button.setAttribute('aria-pressed', String(button.value === name));
  }
  const next = sheet.cloneNode();
  next.href = `looks/${name}.css`;
  next.onload = () => {
    for (const old of document.querySelectorAll('link[href^="looks/"]')) if (old !== next) old.remove();
    dispatchEvent(new Event('resize'));
  };
  document.head.append(next);
}

function panel() {
  const box = document.createElement('div');
  box.className = 'picker';
  box.innerHTML = `<style>
    .picker { position: fixed; right: 16px; bottom: 16px; z-index: 10; display: flex; gap: 4px; padding: 5px;
      border-radius: 12px; background: #141718; box-shadow: 0 10px 30px -8px rgb(0 0 0 / .5);
      font: 600 13px/1 var(--font-ui); }
    .picker span { align-self: center; padding: 0 8px 0 6px; color: #9aa4a8; font-weight: 500; }
    .picker button { padding: 8px 12px; border: 0; border-radius: 8px; background: none; color: #dfe5e7;
      font: inherit; cursor: pointer; }
    .picker button:hover { background: #2a3033; }
    .picker button[aria-pressed='true'] { background: #fdd500; color: #141718; }
  </style><span>Sidebar</span>`;
  LOOKS.forEach(([value, label], index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.value = value;
    button.textContent = label;
    button.title = `Key ${index + 1}`;
    button.onclick = () => apply(value);
    box.append(button);
  });
  addEventListener('keydown', (event) => {
    const index = Number(event.key) - 1;
    if (LOOKS[index] && !event.metaKey && !event.ctrlKey) apply(LOOKS[index][0]);
  });
  return box;
}

// The route: where its line runs, how much of it is read, which stations are passed, how far each chapter is.
function followRoute() {
  const stops = document.querySelector('.stops');
  const links = [...stops.querySelectorAll('a')];
  const sections = links.map((link) => document.querySelector(link.hash));
  const base = stops.getBoundingClientRect().top;
  const centers = links.map((link) => {
    const box = link.querySelector('.icon').getBoundingClientRect();
    return box.top + box.height / 2 - base;
  });
  const progress = readProgress(sections);
  const whole = Math.floor(progress);
  const fill =
    progress < 0 ? 0 : centers[whole] + (centers[whole + 1] - centers[whole] || 0) * (progress - whole) - centers[0];
  stops.style.setProperty('--route-top', `${centers[0]}px`);
  stops.style.setProperty('--route-length', `${centers.at(-1) - centers[0]}px`);
  stops.style.setProperty('--route-fill', `${fill}px`);
  links.forEach((link, index) => link.classList.toggle('passed', index < whole));
  for (const chapter of document.querySelectorAll('.chapter')) {
    const own = [...chapter.querySelectorAll('a')].map((link) => links.indexOf(link));
    const read = own.filter((index) => index <= whole && progress >= 0).length;
    const group = chapter.querySelector('.group');
    group.dataset.progress = `${read} / ${own.length}`;
    group.toggleAttribute('data-started', read > 0);
  }
}

// How far the page is read, in stops: 2.5 halfway from the top of the third one to the top of the fourth, against
// the line site.js marks the stops with (a third of the window). -1 above the first one, the last at the bottom.
function readProgress(sections) {
  if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2) return sections.length - 1;
  const line = innerHeight / 3;
  const tops = sections.map((section) => section.getBoundingClientRect().top - line);
  const index = tops.findLastIndex((top) => top <= 0);
  if (index < 0) return -1;
  if (index === sections.length - 1) return index;
  return index + -tops[index] / (tops[index + 1] - tops[index]);
}
