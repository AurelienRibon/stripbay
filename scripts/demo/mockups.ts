// HTML mockups of the demo apps, rendered to PNG by assets.ts so tickets carry realistic screenshots.

interface Mockup {
  size: string; // window size, "width,height"
  html: string;
}

const BASE = `<meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}body{font:15px/1.4 -apple-system,system-ui,sans-serif;color:#1d2023;background:#f6f7f9}
.muted{color:#7a828a}.row{display:flex;align-items:center;gap:10px}
</style>`;

export const MOCKUPS = {
  'storm-chart-before.png': { size: '390,844', html: stormChart(true) },
  'storm-chart-after.png': { size: '390,844', html: stormChart(false) },
  'storm-export.png': { size: '390,844', html: stormExport() },
  'brick-dashboard.png': { size: '1440,900', html: brickDashboard() },
  'brick-anomaly.png': { size: '1200,640', html: brickAnomaly() },
  'card-scanner.png': { size: '960,640', html: cardScanner() },
  'luck-stats.png': { size: '1280,800', html: luckStats() },
  'craft-checkout.png': { size: '1280,760', html: craftCheckout() },
} satisfies Record<string, Mockup>;

function stormChart(glitch: boolean): string {
  const points = [62, 48, 70, 55, 78, 66, 84];
  const line = points.map((value, index) => `${20 + index * 52},${230 - value * 2}`).join(' ');
  const ghost = glitch
    ? `<polyline points="${line}" transform="translate(14,-26)" fill="none" stroke="#7c6cf2" stroke-width="3" opacity=".35"/>
       <rect x="0" y="96" width="350" height="22" fill="#fff" opacity=".7"/>`
    : '';
  return `${BASE}<body style="background:#fbfaf7;padding:56px 20px 0">
  <div class="row" style="justify-content:space-between"><h1 style="font-size:30px">Humeur</h1><span class="muted">Nov. 2026</span></div>
  <div class="row" style="margin:18px 0;background:#efede8;border-radius:10px;padding:3px">
    ${['Semaine', 'Mois', 'Année'].map((tab, index) => `<div style="flex:1;text-align:center;padding:7px;border-radius:8px;${index === 0 ? 'background:#fff;box-shadow:0 1px 2px #0002;font-weight:600' : 'color:#888'}">${tab}</div>`).join('')}
  </div>
  <div style="background:#fff;border-radius:18px;padding:16px 0 8px;box-shadow:0 1px 3px #0001">
    <div style="padding:0 16px" class="muted">Moyenne de la semaine</div>
    <div style="padding:0 16px;font-size:34px;font-weight:700">66 <span style="font-size:15px;color:#22a06b">+8</span></div>
    <svg width="350" height="250" viewBox="0 0 350 250">
      ${[60, 110, 160, 210].map((y) => `<line x1="10" x2="340" y1="${y}" y2="${y}" stroke="#eee"/>`).join('')}
      ${ghost}
      <polyline points="${line}" fill="none" stroke="#7c6cf2" stroke-width="3" stroke-linejoin="round"/>
      ${points.map((value, index) => `<circle cx="${20 + index * 52}" cy="${230 - value * 2}" r="4" fill="#fff" stroke="#7c6cf2" stroke-width="2"/>`).join('')}
    </svg>
    <div class="row muted" style="justify-content:space-around;font-size:12px">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((day) => `<span>${day}</span>`).join('')}</div>
  </div>
  <div style="margin-top:16px;background:#fff;border-radius:18px;padding:16px;box-shadow:0 1px 3px #0001">
    <b>Note du jour</b><p class="muted" style="margin-top:6px">« Bonne séance ce matin, moins de café. »</p>
  </div>
  <div class="row" style="position:fixed;bottom:0;left:0;right:0;height:84px;background:#fff;border-top:1px solid #eee;justify-content:space-around;padding-bottom:20px;font-size:12px">
    <span style="color:#7c6cf2;font-weight:600">Humeur</span><span class="muted">Journal</span><span class="muted">Habitudes</span><span class="muted">Profil</span>
  </div></body>`;
}

function stormExport(): string {
  const option = (title: string, detail: string, checked: boolean) =>
    `<div class="row" style="background:#fff;border-radius:14px;padding:14px 16px;margin-top:10px;box-shadow:0 1px 3px #0001">
      <span style="width:20px;height:20px;border-radius:50%;border:2px solid ${checked ? '#7c6cf2' : '#ccc'};display:grid;place-items:center">${checked ? '<span style="width:10px;height:10px;border-radius:50%;background:#7c6cf2"></span>' : ''}</span>
      <div><b>${title}</b><div class="muted" style="font-size:13px">${detail}</div></div></div>`;
  return `${BASE}<body style="background:#fbfaf7;padding:56px 20px 0">
  <div class="muted">‹ Réglages</div><h1 style="font-size:28px;margin:10px 0 4px">Exporter le journal</h1>
  <p class="muted">412 entrées, du 3 janv. 2025 au 11 nov. 2026</p>
  <h3 style="margin-top:22px;font-size:13px;color:#888;font-weight:600">PHOTOS</h3>
  ${option('Miniatures', 'Environ 8 Mo', true)}${option('Photos en pleine taille', 'Environ 80 Mo', false)}${option('Sans photos', 'Moins de 1 Mo', false)}
  <div style="position:fixed;left:20px;right:20px;bottom:40px;background:#7c6cf2;color:#fff;text-align:center;padding:16px;border-radius:14px;font-weight:600">Créer le PDF</div></body>`;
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
    ${['Tableau de bord', 'Bâtiments', 'Locataires', 'Maintenance', 'Énergie', 'Rapports'].map((item) => `<div style="margin-top:18px;${item === 'Énergie' ? 'color:#fff;font-weight:600' : ''}">${item}</div>`).join('')}</aside>
  <main style="flex:1;padding:28px 36px"><h1 style="font-size:24px">Énergie, octobre 2026</h1>
  <div class="row" style="gap:16px;margin:20px 0">${card('Consommation totale', '1 431 MWh', '+6,2 % vs sept.')}${card('Coût estimé', '214 650 €', '+4,1 %')}${card('Anomalies', '1 bâtiment', 'Rue Pasteur 12')}</div>
  <div style="background:#fff;border:1px solid #e6e9ed;border-radius:12px;padding:20px 24px"><b>Consommation par bâtiment</b>${bars}</div></main></body>`;
}

function brickAnomaly(): string {
  const values = [12, 13, 12, 14, 13, 12, 13, 14, 13, 12, 13, 21, 24, 23, 22, 14, 13, 12, 13, 14, 13, 12, 13, 13];
  const points = values.map((value, index) => `${60 + index * 46},${520 - value * 18}`).join(' ');
  return `${BASE}<body style="background:#fff;padding:28px 36px"><h2>Rue Pasteur 12, consommation journalière (MWh)</h2>
  <p class="muted">Pic du 12 au 15 octobre : chaudière restée en mode hiver après la maintenance.</p>
  <svg width="1130" height="540" style="margin-top:12px">
    <rect x="${60 + 10.5 * 46}" y="40" width="${4 * 46}" height="480" fill="#e5484d" opacity=".08"/>
    ${[160, 250, 340, 430, 520].map((y) => `<line x1="50" x2="1120" y1="${y}" y2="${y}" stroke="#eee"/>`).join('')}
    <polyline points="${points}" fill="none" stroke="#14a3b8" stroke-width="3"/>
    <text x="${60 + 11 * 46}" y="60" fill="#e5484d" font-size="14">Anomalie détectée (z-score 4,1)</text>
  </svg></body>`;
}

function cardScanner(): string {
  return `${BASE}<body style="background:radial-gradient(circle at 40% 40%,#6b4b2a,#1b130c);height:100vh;color:#fff;padding:30px">
  <div style="position:absolute;left:250px;top:90px;width:300px;height:420px;border-radius:16px;background:linear-gradient(135deg,#f6d36b,#e88a3c 40%,#b8e1f0 60%,#f3a2c4);transform:rotate(-4deg);box-shadow:0 20px 40px #0008">
    <div style="margin:20px;height:180px;border-radius:8px;background:linear-gradient(160deg,#ffe6a8,#ff8f5a)"></div>
    <div style="margin:0 20px;font-weight:800;color:#3b1d0a;font-size:22px">Charizard ex</div><div style="margin:4px 20px;color:#3b1d0a">199/165</div></div>
  <div style="position:absolute;left:236px;top:76px;width:328px;height:448px;border:3px solid #ffd60a;border-radius:20px"></div>
  <div style="position:absolute;right:30px;top:30px;width:300px;background:#000b;border-radius:14px;padding:18px">
    <div style="font-size:13px;opacity:.7">Résultat OCR</div><div style="font-size:20px;font-weight:700;margin-top:4px">Charmander 4/102</div>
    <div style="margin-top:10px;font-size:13px">Confiance : <b style="color:#ff6b6b">41 %</b></div>
    <div style="margin-top:4px;font-size:13px;opacity:.7">Reflets holo détectés sur 38 % de la carte</div></div></body>`;
}

function luckStats(): string {
  const cells = Array.from({ length: 49 }, (_, index) => {
    const count = 140 + ((index * 37) % 61);
    const heat = (count - 140) / 60;
    return `<div style="aspect-ratio:1;border-radius:10px;display:grid;place-items:center;background:rgba(212,160,23,${0.12 + heat * 0.75});font-weight:700">${index + 1}<span style="font-size:11px;font-weight:400">${count}</span></div>`;
  }).join('');
  return `${BASE}<body style="padding:32px 48px;background:#fffdf6"><h1 style="font-size:26px">Fréquence de sortie depuis 2019</h1>
  <p class="muted" style="margin:4px 0 20px">1 012 tirages analysés. Plus la case est foncée, plus le numéro est sorti.</p>
  <div style="display:grid;grid-template-columns:repeat(10,1fr);gap:10px;max-width:900px">${cells}</div></body>`;
}

function craftCheckout(): string {
  const line = (label: string, value: string, style = '') =>
    `<div class="row" style="justify-content:space-between;padding:10px 0;border-bottom:1px solid #eee;${style}"><span>${label}</span><span>${value}</span></div>`;
  return `${BASE}<body style="padding:40px 80px;background:#faf8f5"><b style="font-size:22px;color:#8f6ae8">craftly</b>
  <div class="row" style="align-items:flex-start;gap:40px;margin-top:30px">
  <div style="flex:1.4;background:#fff;border-radius:14px;padding:24px;border:1px solid #eee"><h2 style="font-size:20px">Adresse de livraison</h2>
    ${['12 rue des Potiers', '69002 Lyon', 'France'].map((value) => `<div style="margin-top:12px;border:1px solid #ddd;border-radius:8px;padding:12px">${value}</div>`).join('')}</div>
  <div style="flex:1;background:#fff;border-radius:14px;padding:24px;border:1px solid #eee"><h2 style="font-size:20px;margin-bottom:8px">Récapitulatif</h2>
    ${line('Bol en grès émaillé', '48,00 €')}${line('Tasse « Matin calme »', '22,00 €')}
    ${line('Livraison', '<span style="display:inline-block;width:60px;height:12px;background:#f0f0f0;border-radius:3px"></span>', 'outline:2px dashed #e5484d;outline-offset:2px')}
    ${line('<b>Total</b>', '<b>70,00 €</b>')}</div></div></body>`;
}

export const REPORT_HTML = `<!doctype html><html lang="fr"><meta charset="utf-8"><title>Détection d'anomalies</title>
<style>body{font:16px/1.6 Georgia,serif;max-width:760px;margin:48px auto;padding:0 24px;color:#222}
h1{font-size:30px;line-height:1.2}table{border-collapse:collapse;width:100%;margin:20px 0;font:14px system-ui}
td,th{padding:8px 10px;border-bottom:1px solid #ddd;text-align:left}td.n{text-align:right;font-variant-numeric:tabular-nums}
.bad{color:#c0392b;font-weight:600}.note{background:#f4f7f8;padding:14px 18px;border-radius:8px;font:14px/1.5 system-ui}</style>
<h1>Détection d'anomalies de consommation : trois méthodes comparées</h1>
<p>Données : 14 bâtiments, consommation journalière d'octobre 2024 à octobre 2026, 10 220 jours au total, 23 anomalies annotées à la main par l'équipe exploitation.</p>
<table><tr><th>Méthode</th><th>Rappel</th><th>Précision</th><th>Faux positifs / mois</th><th>Coût calcul</th></tr>
<tr><td>Seuil fixe (+30 %)</td><td class="n">61 %</td><td class="n">38 %</td><td class="n bad">9,4</td><td>nul</td></tr>
<tr><td>Z-score glissant 28 j</td><td class="n">87 %</td><td class="n">71 %</td><td class="n">1,6</td><td>faible</td></tr>
<tr><td>STL + résidus</td><td class="n">91 %</td><td class="n">74 %</td><td class="n">1,3</td><td>moyen</td></tr></table>
<svg width="100%" viewBox="0 0 700 220" role="img" aria-label="Rappel par méthode">
<rect x="0" y="20" width="${61 * 6}" height="40" fill="#c9d6dc"/><text x="${61 * 6 + 8}" y="46" font-family="system-ui" font-size="14">Seuil fixe, 61 %</text>
<rect x="0" y="90" width="${87 * 6}" height="40" fill="#14a3b8"/><text x="${87 * 6 + 8}" y="116" font-family="system-ui" font-size="14">Z-score, 87 %</text>
<rect x="0" y="160" width="${91 * 6}" height="40" fill="#0c6f7e"/><text x="${91 * 6 + 8}" y="186" font-family="system-ui" font-size="14">STL, 91 %</text></svg>
<h2>Recommandation</h2>
<p>Le z-score glissant capte presque toutes les anomalies utiles, reste explicable aux gestionnaires (« 4 fois l'écart habituel ») et tourne dans la requête SQL existante. STL gagne 4 points de rappel pour une dépendance Python en plus : pas rentable aujourd'hui.</p>
<p class="note">Les 2 anomalies manquées par le z-score sont des dérives lentes sur 3 semaines. Un second indicateur de tendance pourrait les couvrir plus tard.</p></html>`;

export const EXPORT_CSV = `id,name,set,number,condition,price_eur
1,Charizard ex,Obsidian Flames,199/165,NM,182.00
2,Pikachu,Base Set,58/102,LP,14.50
3,Mewtwo GX,Shining Legends,39/73,NM,22.00
4,Umbreon VMAX,Evolving Skies,215/203,NM,410.00
`;
