// Mockups of the island of Stripbay's notifications as it bounces open, for the demo ticket about its bounce. The
// lanes compare the bounces, the strip is the opening frame by frame for the gif (assets.ts), the HTML page plays them.

type LanesMode = 'peak' | 'playing';

// The opening of the gif, one frame under the other: assets.ts crops it frame by frame.
export const STRIP = { width: 420, height: 110, frames: 36, frameMs: 40 };

// The four bounces side by side: at their peak for a screenshot, or playing in a loop with a fifth one to tune.
export function islandLanes(mode: LanesMode): string {
  const tuner =
    mode === 'playing'
      ? `<label class="slow"><input type="checkbox" id="slow"> Slow down 4 times</label>
         <section class="lane" id="tuned"><div class="info"><b><i>P</i> Your settings</b>
           <label>Overshoot <input type="range" id="overshoot" min="2" max="40" value="12"></label>
           <label>Duration <input type="range" id="duration" min="400" max="1600" step="50" value="850"></label>
           <label>Flattening <input type="range" id="flatten" min="0" max="10" value="4"></label></div>
           <div class="stage"></div><div class="curve"></div></section>
         <p class="answer">Answer on the ticket with a letter, or copy your line: <code id="line"></code></p>`
      : '';
  return `<!doctype html><meta charset="utf-8"><title>The island swells like a bubble</title>
  <style>${LANES_STYLE}</style>
  <h1>The island swells like a bubble</h1>
  <p class="lead">The same notification, the same final width. On the right, its width over time: the dashed line is
  where it settles.</p>
  <div id="lanes"></div>${tuner}
  <script>${SPRING_SCRIPT}${lanesScript(mode)}</script>`;
}

// The island at its peak, before and after its flattening became even around the text, magnified 3 times.
export function islandSymmetric(): string {
  const panel = (title: string, note: string, top: number, bottom: number, off: string) => {
    const height = 120 - top - bottom;
    return `<div class="panel"><h2>${title}</h2><p>${note}</p>
      <div class="zoom"><span class="rest" style="top:40px"></span><span class="rest" style="top:160px"></span>
        <div class="pill" style="top:${40 + top}px;height:${height}px"></div>
        <span class="text"><i></i><b>STORM-8</b>&nbsp;added</span>
        <span class="center" style="top:${40 + top + height / 2}px"></span><span class="textline"></span>
        <span class="measure">${off}</span></div></div>`;
  };
  return `<!doctype html><meta charset="utf-8"><style>${SYMMETRIC_STYLE}</style>
  <h1>At the peak of the bounce (C flattens by 4 px), magnified 3 times</h1>
  <p class="legend">Orange: the center of the island. Blue: the center of its text. Gray: its edges at rest.</p>
  <div class="row">${panel('Before', 'The island hangs from the top: only its bottom edge rises.', 0, 12, 'Text 2 px off the center')}
  ${panel('After', 'It moves down by half of what it loses: top and bottom give 2 px each.', 6, 6, 'Centers within 0.25 px')}</div>`;
}

// The opening in the app frame by frame, with bounce P, as measured there.
export function islandFrames(): string {
  const frames: [string, number, number, boolean, string][] = [
    ['90 ms', 36, 36, false, 'The dot appears'],
    ['260 ms', 150, 40, false, 'It swells at once'],
    ['400 ms', 215, 35, true, '<b>+35 px</b> wide, <b>flattened</b> by 2.5 px top and bottom'],
    ['640 ms', 172, 41, true, 'Comes back, a little too narrow, and <b>rounded</b>'],
    ['1,350 ms', 180, 40, true, 'Settled'],
  ];
  const rows = frames
    .map(
      ([time, width, height, text, note]) => `<div class="frame"><span class="time">${time}</span>
      <div class="stage"><div class="pill" style="width:${width}px;height:${height}px">
        ${text ? '<span><i></i><b>STORM-8</b>&nbsp;added</span>' : ''}</div></div><span class="note">${note}</span></div>`,
    )
    .join('');
  return `<!doctype html><meta charset="utf-8"><style>${FRAMES_STYLE}</style>
  <h1>The opening in the app, frame by frame (bounce P: 24%, 1,200 ms, flattens by 6 px)</h1>${rows}`;
}

// Bounce P, the one picked, every 40 ms of its opening.
export function islandStrip(): string {
  return `<!doctype html><meta charset="utf-8"><style>${STRIP_STYLE}</style><div id="strip"></div>
  <script>${SPRING_SCRIPT}
  const P = { overshoot: 0.24, duration: 1200, flatten: 6, width: 180, label: 'added' };
  const strip = document.getElementById('strip');
  for (let index = 0; index < ${STRIP.frames}; index++) {
    const frame = document.createElement('div');
    frame.className = 'frame';
    frame.append(pill(P, index * ${STRIP.frameMs}, 55));
    strip.append(frame);
  }</script>`;
}

// The spring of the island, and the pill it draws at a time of its opening: run by the pages themselves.
const SPRING_SCRIPT = `
const DOT = 36, HEIGHT = 40;
function spring(overshoot, duration) {
  const log = Math.log(overshoot);
  const zeta = -log / Math.sqrt(Math.PI * Math.PI + log * log);
  const omega = 4 / ((zeta * duration) / 1000);
  const damped = omega * Math.sqrt(1 - zeta * zeta);
  const at = (ms) => {
    const t = ms / 1000;
    const decay = Math.exp(-zeta * omega * t);
    return 1 - decay * (Math.cos(damped * t) + ((zeta * omega) / damped) * Math.sin(damped * t));
  };
  return { at, peak: (Math.PI / damped) * 1000 };
}
function shape(bounce, ms) {
  const motion = spring(bounce.overshoot, bounce.duration);
  const x = motion.at(ms);
  const width = DOT + (bounce.width - DOT) * x;
  const give = ms < motion.peak ? 0 : bounce.flatten * Math.max(-0.5, Math.min(1, (x - 1) / bounce.overshoot));
  return { width, height: Math.min(HEIGHT, width) - give, text: Math.max(0, Math.min(1, (ms - 180) / 180)) };
}
function pill(bounce, ms, center) {
  const { width, height, text } = shape(bounce, ms);
  const element = document.createElement('div');
  element.className = 'pill';
  const scale = Math.min(1, (ms + 40) / 120);
  Object.assign(element.style, {
    width: width + 'px', height: height + 'px', top: center - height / 2 + 'px', transform: 'translateX(-50%) scale(' + scale + ')',
  });
  const label = bounce.label || 'added, its agent starts once rewritten';
  element.innerHTML = '<span style="opacity:' + text + '"><i></i><b>STORM-8</b>&nbsp;' + label + '</span>';
  return element;
}
function curve(bounce) {
  const motion = spring(bounce.overshoot, bounce.duration);
  const y = (x) => 78 - x * 48;
  const points = Array.from({ length: 91 }, (_, i) => (10 + i * 2.4) + ',' + y(motion.at(i * 20))).join(' ');
  const peak = motion.at(motion.peak);
  const px = Math.round((peak - 1) * (bounce.width - DOT));
  const left = 10 + (motion.peak / 20) * 2.4;
  return '<svg width="240" height="98"><line x1="10" x2="230" y1="30" y2="30" stroke="#b8c0c3" stroke-dasharray="3 3"/>' +
    '<line x1="10" x2="230" y1="78" y2="78" stroke="#dfe3e4"/><polyline points="' + points + '" fill="none" stroke="#141718" stroke-width="1.6"/>' +
    '<circle cx="' + left + '" cy="' + y(peak) + '" r="3.5" fill="#e0632f"/>' +
    '<text x="' + left + '" y="' + (y(peak) - 8) + '" text-anchor="middle" font-size="11" font-weight="700" fill="#e0632f">+' + px + 'px</text>' +
    '<text x="10" y="94" font-size="10" fill="#8a9497">0</text><text x="230" y="94" text-anchor="end" font-size="10" fill="#8a9497">1.8 s</text></svg>' +
    '<div class="axis">Width over time</div>';
}`;

function lanesScript(mode: LanesMode): string {
  return `
const LANES = [
  { key: 'A', name: 'Today', note: 'Overshoots by 10 px whatever its width: barely visible.', overshoot: 10 / 350, duration: 720, flatten: 0, fixed: true },
  { key: 'B', name: 'Bubble', note: 'Swells at once, overshoots by an eighth of the way and comes back.', overshoot: 0.12, duration: 850, flatten: 0 },
  { key: 'C', name: 'Soft bubble', note: 'The same, flattening as it stretches and rounding out on the way back.', overshoot: 0.12, duration: 850, flatten: 4, pick: true },
  { key: 'D', name: 'Jelly', note: 'More play: two clean back-and-forths before it settles.', overshoot: 0.22, duration: 1200, flatten: 5 },
].map((lane) => ({ ...lane, width: 386 }));
function params(lane) {
  const overshoot = lane.fixed ? 'overshoots 10 px' : 'overshoots ' + Math.round(lane.overshoot * 100) + '% of the way';
  return overshoot + ' · ' + lane.duration + ' ms' + (lane.flatten ? ' · flattens by ' + lane.flatten + ' px' : '');
}
const lanes = document.getElementById('lanes');
for (const lane of LANES) {
  const section = document.createElement('section');
  section.className = 'lane';
  section.innerHTML = '<div class="info"><b><i>' + lane.key + '</i> ' + lane.name + (lane.pick ? ' <em>My pick</em>' : '') + '</b>' +
    '<p>' + lane.note + '</p><code>' + params(lane) + '</code></div><div class="stage"></div><div class="curve">' + curve(lane) + '</div>';
  lanes.append(section);
  lane.stage = section.querySelector('.stage');
}
${mode === 'peak' ? PEAK_SCRIPT : PLAY_SCRIPT}`;
}

const PEAK_SCRIPT = `
for (const lane of LANES) lane.stage.append(pill(lane, spring(lane.overshoot, lane.duration).peak, 32));`;

// Every lane replays its opening in a loop, P with the settings of its sliders, written as the line to answer with.
const PLAY_SCRIPT = `
const tuned = { key: 'P', width: 386, stage: document.querySelector('#tuned .stage') };
function tune() {
  tuned.overshoot = Number(document.getElementById('overshoot').value) / 100;
  tuned.duration = Number(document.getElementById('duration').value);
  tuned.flatten = Number(document.getElementById('flatten').value);
  document.querySelector('#tuned .curve').innerHTML = curve(tuned);
  document.getElementById('line').textContent = 'P · overshoots ' + Math.round(tuned.overshoot * 100) + '% of the way · ' +
    tuned.duration + ' ms · flattens by ' + tuned.flatten + 'px';
}
for (const id of ['overshoot', 'duration', 'flatten']) document.getElementById(id).addEventListener('input', tune);
tune();
const CYCLE_MS = 2600;
function frame(now) {
  const slow = document.getElementById('slow').checked ? 4 : 1;
  const ms = (now / slow) % CYCLE_MS;
  for (const lane of [...LANES, tuned]) lane.stage.replaceChildren(...(ms < 2100 ? [pill(lane, ms, 32)] : []));
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);`;

const LANES_STYLE = `*{box-sizing:border-box;margin:0}
body{font:14px/1.45 system-ui,sans-serif;color:#141718;background:#f9fafa;padding:22px 28px}
h1{font-size:20px;letter-spacing:-.02em}.lead{color:#6d7679;margin:2px 0 14px}
.lane{display:grid;grid-template-columns:310px 1fr 250px;background:#fff;border:1px solid #e5e8e9;border-radius:14px;margin-bottom:10px;min-height:118px}
.info{padding:14px 16px;border-right:1px solid #eef0f1}.info b{font-size:15px}.info p{color:#6d7679;font-size:13px;margin:4px 0 8px}
.info i{display:inline-grid;place-items:center;width:20px;height:20px;border-radius:5px;background:#141718;color:#fff;font:700 12px system-ui;margin-right:6px}
.info em{font:700 10px system-ui;color:#c2410c;background:#ffe9dc;padding:2px 7px;border-radius:9px;margin-left:6px;letter-spacing:.04em;text-transform:uppercase}
.info code{font:12px ui-monospace,monospace;color:#3d4547}.info label{display:block;font-size:12px;color:#6d7679;margin-top:6px}
.info input[type=range]{width:100%}
.stage{position:relative;overflow:hidden;background:linear-gradient(#eef0f1,#eef0f1) no-repeat 50% 72px/56% 8px,linear-gradient(#eef0f1,#eef0f1) no-repeat 50% 88px/68% 8px}
.curve{padding:8px 4px 0;border-left:1px solid #eef0f1}.axis{font-size:11px;color:#8a9497;padding-left:10px}
.pill{position:absolute;left:50%;background:#141718;border-radius:20px;color:#a9b2b5;display:grid;place-items:center;overflow:hidden;white-space:nowrap;box-shadow:0 6px 18px #0002}
.pill i{display:inline-block;width:9px;height:9px;border-radius:50%;background:#5468ff;margin-right:9px}.pill b{color:#fff;font-weight:650}
.slow{display:block;margin:6px 0 10px;color:#6d7679}.answer{color:#6d7679;margin-top:8px}
.answer code{font:13px ui-monospace,monospace;color:#141718;background:#fff;border:1px solid #e5e8e9;border-radius:6px;padding:3px 8px;user-select:all}`;

const SYMMETRIC_STYLE = `*{box-sizing:border-box;margin:0}
body{font:15px/1.45 system-ui,sans-serif;color:#141718;background:#f9fafa;padding:26px 34px}
h1{font-size:20px;letter-spacing:-.02em}.legend{color:#6d7679;margin:2px 0 16px}.row{display:flex;flex-direction:column;gap:18px}
.panel{flex:1;background:#fff;border:1px solid #e5e8e9;border-radius:14px;padding:18px 22px}
h2{font-size:16px}.panel p{color:#6d7679;margin:2px 0 6px}
.zoom{position:relative;height:200px}.rest{position:absolute;left:0;right:0;border-top:2px dashed #c7cdd0}
.pill{position:absolute;left:50%;transform:translateX(-50%);width:540px;background:#141718;border-radius:60px}
.text{position:absolute;left:0;right:0;top:100px;transform:translateY(-50%);text-align:center;font-size:42px;color:#a9b2b5;line-height:1}
.textline{position:absolute;left:18px;right:18px;top:100px;border-top:2px dashed #5468ff}
.text i{display:inline-block;width:24px;height:24px;border-radius:50%;background:#5468ff;margin-right:22px}.text b{color:#fff}
.center{position:absolute;left:18px;right:18px;border-top:2px solid #e0632f}
.measure{position:absolute;right:0;bottom:0;font-size:13px;font-weight:600;color:#e0632f}`;

const FRAMES_STYLE = `*{box-sizing:border-box;margin:0}
body{font:14px/1.4 system-ui,sans-serif;color:#d9dfe1;background:#151718;padding:20px 24px}
h1{font-size:16px;color:#fff;margin-bottom:12px}
.frame{display:grid;grid-template-columns:90px 1fr 260px;align-items:center;border-top:1px solid #2a2e30;height:62px}
.time{font:600 13px ui-monospace,monospace;color:#f08a5d}.note{color:#9aa4a8}.note b{color:#fff}
.stage{display:grid;place-items:center;height:100%;background:#1c1f20}
.pill{background:#050505;border:1px solid #2c3032;border-radius:20px;display:grid;place-items:center;color:#9aa4a8;white-space:nowrap}
.pill i{display:inline-block;width:9px;height:9px;border-radius:50%;background:#5468ff;margin-right:9px}.pill b{color:#fff}`;

const STRIP_STYLE = `*{box-sizing:border-box;margin:0}body{background:#f9fafa;font:14px system-ui,sans-serif}
.frame{position:relative;width:${STRIP.width}px;height:${STRIP.height}px;overflow:hidden;background:linear-gradient(#e9eced,#e9eced) no-repeat 50% 92px/70% 8px}
.pill{position:absolute;left:50%;background:#141718;border-radius:20px;color:#a9b2b5;display:grid;place-items:center;overflow:hidden;white-space:nowrap;box-shadow:0 6px 18px #0002}
.pill span{font-size:14px}.pill i{display:inline-block;width:9px;height:9px;border-radius:50%;background:#5468ff;margin-right:9px}.pill b{color:#fff}`;
