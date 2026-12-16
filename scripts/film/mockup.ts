import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPage, withHeadlessPage } from '../../src/shot/page';

// The screenshot the agent attaches to its summary: the lease documents of a tenant on the staging Brickwise, a
// 38 MB lease just uploaded. Drawn from HTML in the style of the other Brickwise screenshots of the demo.

const SIZE = { width: 880, height: 470 }; // the shape of a thumbnail in the timeline
const BUDGET_MS = 30_000;

// Renders it into the folder, and returns the path of the PNG.
export async function renderScreenshot(dir: string, name: string): Promise<string> {
  mkdirSync(dir, { recursive: true });
  const html = join(dir, `${name}.html`);
  const png = join(dir, name);
  writeFileSync(html, LEASES_HTML);
  await withHeadlessPage(SIZE, { label: 'Screenshot of the film', budgetMs: BUDGET_MS }, async (page) => {
    await loadPage(page, { url: `file://${html}`, ...SIZE, scale: 1, dark: false, waitMs: 300 });
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(png, Buffer.from(data, 'base64'));
  });
  return png;
}

const DOCUMENTS: [string, string, string][] = [
  ['Lease_B-204_2026.pdf', '38.2 MB', 'Just now'],
  ['Inventory_B-204.pdf', '4.1 MB', '12 Sept.'],
];

// Big type: the thumbnail shows it at a third of its size.
const LEASES_HTML = `<meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}body{font:22px/1.35 -apple-system,system-ui,sans-serif;color:#1d2023;background:#f6f7f9}
.muted{color:#7a828a}.row{display:flex;align-items:center;gap:14px}
</style>
<body class="row" style="align-items:stretch;height:100vh">
  <aside style="width:190px;background:#10232b;color:#cfe3e8;padding:26px 20px">
    <b style="color:#fff;font-size:24px">Brickwise</b>
    <div style="display:inline-block;margin-top:8px;padding:3px 9px;border-radius:7px;background:#f5a524;color:#10232b;font-size:15px;font-weight:700">STAGING</div>
    ${['Buildings', 'Tenants', 'Energy']
      .map(
        (item) =>
          `<div style="margin-top:22px;${item === 'Tenants' ? 'color:#fff;font-weight:600' : ''}">${item}</div>`,
      )
      .join('')}
  </aside>
  <main style="flex:1;padding:28px 32px">
    <h1 style="font-size:32px">Lease documents</h1>
    <div class="muted" style="font-size:18px">Martin, apartment B-204</div>
    <div class="row" style="margin:20px 0;padding:16px 20px;border-radius:14px;background:#e3f5e9;color:#146c3a;font-weight:700">
      <span style="display:grid;place-items:center;flex:none;width:32px;height:32px;border-radius:50%;background:#22a06b;color:#fff">&#10003;</span>
      Lease uploaded, 38.2 MB
    </div>
    <div style="background:#fff;border:1px solid #e6e9ed;border-radius:14px;padding:4px 20px">
      ${DOCUMENTS.map(
        (
          [name, size, when],
          index,
        ) => `<div class="row" style="padding:14px 0;${index ? 'border-top:1px solid #eef0f2' : ''}">
        <span style="display:grid;place-items:center;flex:none;width:40px;height:48px;border-radius:7px;background:#fdecec;color:#e5484d;font-size:13px;font-weight:700">PDF</span>
        <span style="flex:1"><b>${name}</b><div class="muted" style="font-size:18px">${size}</div></span>
        <span class="muted" style="font-size:18px">${when}</span></div>`,
      ).join('')}
    </div>
  </main>
</body>`;
