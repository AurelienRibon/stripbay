import { islandFrames, islandLanes, islandStrip, islandSymmetric, STRIP } from './island-mockups';
import { AGENT_VIEW_TXT, claRun, prReviewTimeline, PR_REPORT_HTML, widePlaced, wideVariants } from './stripbay-mockups';

// HTML mockups of the demo apps, rendered to PNG by assets.ts so tickets carry realistic screenshots, and the
// documents their agents attached (DOCUMENTS, at the bottom).

interface Mockup {
  size: string; // window size, "width,height"
  html: string;
}

const BASE = `<meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}body{font:15px/1.4 -apple-system,system-ui,sans-serif;color:#1d2023;background:#f6f7f9}
.muted{color:#7a828a}.row{display:flex;align-items:center;gap:10px}
</style>`;

// Why people cancel STORM in their first week, in people out of 214.
const CANCELLATIONS: [string, number][] = [
  ['Stopped writing after two days', 98],
  ['Cancelled at once, before the trial ends', 58],
  ['Lost their entries with a new phone', 34],
  ['Other reasons', 24],
];

export const MOCKUPS = {
  'storm-chart-before.png': { size: '390,844', html: stormChart(true) },
  'storm-chart-after.png': { size: '390,844', html: stormChart(false) },
  'storm-export.png': { size: '390,844', html: stormExport() },
  'cancellations.png': { size: '1200,640', html: cancellations() },
  'brick-dashboard.png': { size: '1440,900', html: brickDashboard() },
  'brick-anomaly.png': { size: '1200,640', html: brickAnomaly() },
  'card-scanner.png': { size: '960,640', html: cardScanner() },
  'luck-stats.png': { size: '1280,800', html: luckStats() },
  'craft-checkout.png': { size: '1280,760', html: craftCheckout() },
  'wide-variants.png': { size: '1608,1034', html: wideVariants() },
  'wide-placed.png': { size: '2560,1440', html: widePlaced() },
  'pr-review-timeline.png': { size: '1440,1000', html: prReviewTimeline() },
  'cla-run.png': { size: '660,330', html: claRun() },
  'island-variants.png': { size: '1280,690', html: islandLanes('peak') },
  'island-symmetric.png': { size: '840,700', html: islandSymmetric() },
  'island-frames.png': { size: '760,384', html: islandFrames() },
  'island-strip.png': { size: `${STRIP.width},${STRIP.height * STRIP.frames}`, html: islandStrip() },
} satisfies Record<string, Mockup>;

function stormChart(glitch: boolean): string {
  const points = [62, 48, 70, 55, 78, 66, 84];
  const line = points.map((value, index) => `${20 + index * 52},${230 - value * 2}`).join(' ');
  const ghost = glitch
    ? `<polyline points="${line}" transform="translate(14,-26)" fill="none" stroke="#7c6cf2" stroke-width="3" opacity=".35"/>
       <rect x="0" y="96" width="350" height="22" fill="#fff" opacity=".7"/>`
    : '';
  return `${BASE}<body style="background:#fbfaf7;padding:56px 20px 0">
  <div class="row" style="justify-content:space-between"><h1 style="font-size:30px">Mood</h1><span class="muted">Nov. 2026</span></div>
  <div class="row" style="margin:18px 0;background:#efede8;border-radius:10px;padding:3px">
    ${['Week', 'Month', 'Year'].map((tab, index) => `<div style="flex:1;text-align:center;padding:7px;border-radius:8px;${index === 0 ? 'background:#fff;box-shadow:0 1px 2px #0002;font-weight:600' : 'color:#888'}">${tab}</div>`).join('')}
  </div>
  <div style="background:#fff;border-radius:18px;padding:16px 0 8px;box-shadow:0 1px 3px #0001">
    <div style="padding:0 16px" class="muted">Weekly average</div>
    <div style="padding:0 16px;font-size:34px;font-weight:700">66 <span style="font-size:15px;color:#22a06b">+8</span></div>
    <svg width="350" height="250" viewBox="0 0 350 250">
      ${[60, 110, 160, 210].map((y) => `<line x1="10" x2="340" y1="${y}" y2="${y}" stroke="#eee"/>`).join('')}
      ${ghost}
      <polyline points="${line}" fill="none" stroke="#7c6cf2" stroke-width="3" stroke-linejoin="round"/>
      ${points.map((value, index) => `<circle cx="${20 + index * 52}" cy="${230 - value * 2}" r="4" fill="#fff" stroke="#7c6cf2" stroke-width="2"/>`).join('')}
    </svg>
    <div class="row muted" style="justify-content:space-around;font-size:12px">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day) => `<span>${day}</span>`).join('')}</div>
  </div>
  <div style="margin-top:16px;background:#fff;border-radius:18px;padding:16px;box-shadow:0 1px 3px #0001">
    <b>Note of the day</b><p class="muted" style="margin-top:6px">"Good session this morning, less coffee."</p>
  </div>
  <div class="row" style="position:fixed;bottom:0;left:0;right:0;height:84px;background:#fff;border-top:1px solid #eee;justify-content:space-around;padding-bottom:20px;font-size:12px">
    <span style="color:#7c6cf2;font-weight:600">Mood</span><span class="muted">Journal</span><span class="muted">Habits</span><span class="muted">Profile</span>
  </div></body>`;
}

function stormExport(): string {
  const option = (title: string, detail: string, checked: boolean) =>
    `<div class="row" style="background:#fff;border-radius:14px;padding:14px 16px;margin-top:10px;box-shadow:0 1px 3px #0001">
      <span style="width:20px;height:20px;border-radius:50%;border:2px solid ${checked ? '#7c6cf2' : '#ccc'};display:grid;place-items:center">${checked ? '<span style="width:10px;height:10px;border-radius:50%;background:#7c6cf2"></span>' : ''}</span>
      <div><b>${title}</b><div class="muted" style="font-size:13px">${detail}</div></div></div>`;
  return `${BASE}<body style="background:#fbfaf7;padding:56px 20px 0">
  <div class="muted">‹ Settings</div><h1 style="font-size:28px;margin:10px 0 4px">Export the journal</h1>
  <p class="muted">412 entries, from 3 Jan 2025 to 11 Nov 2026</p>
  <h3 style="margin-top:22px;font-size:13px;color:#888;font-weight:600">PHOTOS</h3>
  ${option('Thumbnails', 'About 8 MB', true)}${option('Full size photos', 'About 80 MB', false)}${option('No photos', 'Under 1 MB', false)}
  <div style="position:fixed;left:20px;right:20px;bottom:40px;background:#7c6cf2;color:#fff;text-align:center;padding:16px;border-radius:14px;font-weight:600">Create the PDF</div></body>`;
}

function cancellations(): string {
  const bars = CANCELLATIONS.map(
    ([reason, people], index) => `<div class="row" style="margin-top:44px;font-size:22px">
      <span style="width:420px">${reason}</span>
      <div style="flex:1"><div style="width:${people}%;height:64px;border-radius:6px;background:${index === 0 ? '#5468ff' : '#c3caff'}"></div></div>
      <b style="width:50px;text-align:right">${people}</b></div>`,
  ).join('');
  return `${BASE}<body style="background:#fff;padding:44px 52px"><h1 style="font-size:32px">Why people cancel in their first week</h1>
  <p class="muted" style="font-size:20px;margin-top:6px">214 cancellations in 90 days</p>${bars}</body>`;
}

function brickDashboard(): string {
  const buildings: [string, number, boolean][] = [
    ['Les Tilleuls', 182, false],
    ['Quai Ouest', 240, false],
    ['Rue Pasteur 12', 410, true],
    ['Le Belvédère', 205, false],
    ['Parc Monceau B', 168, false],
    ['Résidence Iris', 226, false],
  ];
  const bars = buildings
    .map(
      ([name, value, anomaly]) => `<div class="row" style="margin:12px 0">
      <span style="width:140px;font-size:13px">${name}</span>
      <div style="flex:1;background:#eef1f4;border-radius:4px;height:22px"><div style="width:${value / 4.6}%;height:100%;border-radius:4px;background:${anomaly ? '#e5484d' : '#14a3b8'}"></div></div>
      <span style="width:80px;text-align:right;font-variant-numeric:tabular-nums">${value} MWh</span></div>`,
    )
    .join('');
  const card = (label: string, value: string, note: string) =>
    `<div style="flex:1;background:#fff;border:1px solid #e6e9ed;border-radius:12px;padding:16px"><div class="muted" style="font-size:13px">${label}</div><div style="font-size:28px;font-weight:700;margin-top:4px">${value}</div><div style="font-size:13px;color:#e5484d">${note}</div></div>`;
  return `${BASE}<body class="row" style="align-items:stretch;height:100vh">
  <aside style="width:220px;background:#10232b;color:#cfe3e8;padding:24px 18px"><b style="color:#fff;font-size:18px">Brickwise</b>
    ${['Dashboard', 'Buildings', 'Tenants', 'Maintenance', 'Energy', 'Reports'].map((item) => `<div style="margin-top:18px;${item === 'Energy' ? 'color:#fff;font-weight:600' : ''}">${item}</div>`).join('')}</aside>
  <main style="flex:1;padding:28px 36px"><h1 style="font-size:24px">Energy, October 2026</h1>
  <div class="row" style="gap:16px;margin:20px 0">${card('Total consumption', '1,431 MWh', '+6.2% vs Sept.')}${card('Estimated cost', '€214,650', '+4.1%')}${card('Anomalies', '1 building', 'Rue Pasteur 12')}</div>
  <div style="background:#fff;border:1px solid #e6e9ed;border-radius:12px;padding:20px 24px"><b>Consumption per building</b>${bars}</div></main></body>`;
}

function brickAnomaly(): string {
  const values = [12, 13, 12, 14, 13, 12, 13, 14, 13, 12, 13, 21, 24, 23, 22, 14, 13, 12, 13, 14, 13, 12, 13, 13];
  const points = values.map((value, index) => `${60 + index * 46},${520 - value * 18}`).join(' ');
  return `${BASE}<body style="background:#fff;padding:28px 36px"><h2>Rue Pasteur 12, daily consumption (MWh)</h2>
  <p class="muted">Peak from 12 to 15 October: the boiler stayed in winter mode after maintenance.</p>
  <svg width="1130" height="540" style="margin-top:12px">
    <rect x="${60 + 10.5 * 46}" y="40" width="${4 * 46}" height="480" fill="#e5484d" opacity=".08"/>
    ${[160, 250, 340, 430, 520].map((y) => `<line x1="50" x2="1120" y1="${y}" y2="${y}" stroke="#eee"/>`).join('')}
    <polyline points="${points}" fill="none" stroke="#14a3b8" stroke-width="3"/>
    <text x="${60 + 11 * 46}" y="60" fill="#e5484d" font-size="14">Anomaly detected (z-score 4.1)</text>
  </svg></body>`;
}

function cardScanner(): string {
  return `${BASE}<body style="background:radial-gradient(circle at 40% 40%,#6b4b2a,#1b130c);height:100vh;color:#fff;padding:30px">
  <div style="position:absolute;left:250px;top:90px;width:300px;height:420px;border-radius:16px;background:linear-gradient(135deg,#f6d36b,#e88a3c 40%,#b8e1f0 60%,#f3a2c4);transform:rotate(-4deg);box-shadow:0 20px 40px #0008">
    <div style="margin:20px;height:180px;border-radius:8px;background:linear-gradient(160deg,#ffe6a8,#ff8f5a)"></div>
    <div style="margin:0 20px;font-weight:800;color:#3b1d0a;font-size:22px">Charizard ex</div><div style="margin:4px 20px;color:#3b1d0a">199/165</div></div>
  <div style="position:absolute;left:236px;top:76px;width:328px;height:448px;border:3px solid #ffd60a;border-radius:20px"></div>
  <div style="position:absolute;right:30px;top:30px;width:300px;background:#000b;border-radius:14px;padding:18px">
    <div style="font-size:13px;opacity:.7">OCR result</div><div style="font-size:20px;font-weight:700;margin-top:4px">Charmander 4/102</div>
    <div style="margin-top:10px;font-size:13px">Confidence: <b style="color:#ff6b6b">41%</b></div>
    <div style="margin-top:4px;font-size:13px;opacity:.7">Holo glare detected on 38% of the card</div></div></body>`;
}

function luckStats(): string {
  const cells = Array.from({ length: 49 }, (_, index) => {
    const count = 140 + ((index * 37) % 61);
    const heat = (count - 140) / 60;
    return `<div style="aspect-ratio:1;border-radius:10px;display:grid;place-items:center;background:rgba(212,160,23,${0.12 + heat * 0.75});font-weight:700">${index + 1}<span style="font-size:11px;font-weight:400">${count}</span></div>`;
  }).join('');
  return `${BASE}<body style="padding:32px 48px;background:#fffdf6"><h1 style="font-size:26px">How often each number came out since 2019</h1>
  <p class="muted" style="margin:4px 0 20px">1,012 draws analysed. The darker the cell, the more often the number came out.</p>
  <div style="display:grid;grid-template-columns:repeat(10,1fr);gap:10px;max-width:900px">${cells}</div></body>`;
}

function craftCheckout(): string {
  const line = (label: string, value: string, style = '') =>
    `<div class="row" style="justify-content:space-between;padding:10px 0;border-bottom:1px solid #eee;${style}"><span>${label}</span><span>${value}</span></div>`;
  return `${BASE}<body style="padding:40px 80px;background:#faf8f5"><b style="font-size:22px;color:#8f6ae8">craftly</b>
  <div class="row" style="align-items:flex-start;gap:40px;margin-top:30px">
  <div style="flex:1.4;background:#fff;border-radius:14px;padding:24px;border:1px solid #eee"><h2 style="font-size:20px">Shipping address</h2>
    ${['12 rue des Potiers', '69002 Lyon', 'France'].map((value) => `<div style="margin-top:12px;border:1px solid #ddd;border-radius:8px;padding:12px">${value}</div>`).join('')}</div>
  <div style="flex:1;background:#fff;border-radius:14px;padding:24px;border:1px solid #eee"><h2 style="font-size:20px;margin-bottom:8px">Order summary</h2>
    ${line('Glazed stoneware bowl', '€48.00')}${line('Quiet Morning mug', '€22.00')}
    ${line('Shipping', '<span style="display:inline-block;width:60px;height:12px;background:#f0f0f0;border-radius:3px"></span>', 'outline:2px dashed #e5484d;outline-offset:2px')}
    ${line('<b>Total</b>', '<b>€70.00</b>')}</div></div></body>`;
}

const REPORT_HTML = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Anomaly detection</title>
<style>body{font:16px/1.6 Georgia,serif;max-width:760px;margin:48px auto;padding:0 24px;color:#222}
h1{font-size:30px;line-height:1.2}table{border-collapse:collapse;width:100%;margin:20px 0;font:14px system-ui}
td,th{padding:8px 10px;border-bottom:1px solid #ddd;text-align:left}td.n{text-align:right;font-variant-numeric:tabular-nums}
.bad{color:#c0392b;font-weight:600}.note{background:#f4f7f8;padding:14px 18px;border-radius:8px;font:14px/1.5 system-ui}</style>
<h1>Detecting consumption anomalies: three methods compared</h1>
<p>Data: 14 buildings, daily consumption from October 2024 to October 2026, 10,220 days in total, 23 anomalies annotated by hand by the operations team.</p>
<table><tr><th>Method</th><th>Recall</th><th>Precision</th><th>False positives / month</th><th>Compute cost</th></tr>
<tr><td>Fixed threshold (+30%)</td><td class="n">61%</td><td class="n">38%</td><td class="n bad">9.4</td><td>none</td></tr>
<tr><td>Rolling 28 day z-score</td><td class="n">87%</td><td class="n">71%</td><td class="n">1.6</td><td>low</td></tr>
<tr><td>STL + residuals</td><td class="n">91%</td><td class="n">74%</td><td class="n">1.3</td><td>medium</td></tr></table>
<svg width="100%" viewBox="0 0 700 220" role="img" aria-label="Recall per method">
<rect x="0" y="20" width="${61 * 6}" height="40" fill="#c9d6dc"/><text x="${61 * 6 + 8}" y="46" font-family="system-ui" font-size="14">Fixed threshold, 61%</text>
<rect x="0" y="90" width="${87 * 6}" height="40" fill="#14a3b8"/><text x="${87 * 6 + 8}" y="116" font-family="system-ui" font-size="14">Z-score, 87%</text>
<rect x="0" y="160" width="${91 * 6}" height="40" fill="#0c6f7e"/><text x="${91 * 6 + 8}" y="186" font-family="system-ui" font-size="14">STL, 91%</text></svg>
<h2>Recommendation</h2>
<p>The rolling z-score catches almost every useful anomaly, stays explainable to managers ("4 times the usual spread") and runs in the existing SQL query. STL gains 4 points of recall for one more Python dependency: not worth it today.</p>
<p class="note">The 2 anomalies the z-score misses are slow drifts over 3 weeks. A second trend indicator could cover them later.</p></html>`;

const CANCELLATIONS_HTML = `<!doctype html><html lang="en"><meta charset="utf-8"><title>First week cancellations</title>
<style>body{font:16px/1.6 Georgia,serif;max-width:760px;margin:48px auto;padding:0 24px;color:#222}
h1{font-size:30px;line-height:1.2}table{border-collapse:collapse;width:100%;margin:20px 0;font:14px system-ui}
td,th{padding:8px 10px;border-bottom:1px solid #ddd;text-align:left}td.n{text-align:right;font-variant-numeric:tabular-nums}</style>
<h1>Why people cancel in their first week</h1>
<p>Data: the 214 subscriptions cancelled within seven days over the last 90 days, and the 61 support emails of the same people.</p>
<table><tr><th>Reason</th><th>People</th><th>Share</th></tr>
${CANCELLATIONS.map(([reason, people]) => `<tr><td>${reason}</td><td class="n">${people}</td><td class="n">${Math.round((people / 214) * 100)}%</td></tr>`).join('\n')}</table>
<h2>How they were sorted</h2>
<p>The App Store gives a reason for 3 cancellations out of 10. The others are sorted by what people did before they left: the day of their last entry, and the time between the start of the trial and the cancellation.</p>
<h2>What to change first</h2>
<p>Offer the evening reminder right after the first entry. People who turned it on wrote for 11 days on average, the others for 3.</p></html>`;

const EXPORT_CSV = `id,name,set,number,condition,price_eur
1,Charizard ex,Obsidian Flames,199/165,NM,182.00
2,Pikachu,Base Set,58/102,LP,14.50
3,Mewtwo GX,Shining Legends,39/73,NM,22.00
4,Umbreon VMAX,Evolving Skies,215/203,NM,410.00
`;

export const DOCUMENTS = {
  'anomaly-report.html': REPORT_HTML,
  'cancellations-report.html': CANCELLATIONS_HTML,
  'export.csv': EXPORT_CSV,
  'pr-report.html': PR_REPORT_HTML,
  'agent-view.txt': AGENT_VIEW_TXT,
  'island-bounce.html': islandLanes('playing'),
} satisfies Record<string, string>;
