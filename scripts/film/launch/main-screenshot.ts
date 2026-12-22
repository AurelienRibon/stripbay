import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPage, withHeadlessPage } from '../../../src/shot/page';

// The screenshot the agent attaches to its summary: the trash of STORM, with an entry to restore. Drawn from HTML, in
// the style of the other STORM screenshots of the demo (scripts/demo/mockups.ts), in big type: the timeline shows it
// at less than half its size.

const SIZE = { width: 800, height: 420 }; // the shape of a picture in the timeline
const BUDGET_MS = 30_000;

// Renders it in the folder, and returns the path of the PNG.
export async function renderTrash(dir: string): Promise<string> {
  mkdirSync(dir, { recursive: true });
  const html = join(dir, 'storm-trash.html');
  const png = join(dir, 'storm-trash.png');
  writeFileSync(html, TRASH_HTML);
  await withHeadlessPage(SIZE, { label: 'Screenshot of the film', budgetMs: BUDGET_MS }, async (page) => {
    await loadPage(page, { url: `file://${html}`, ...SIZE, scale: 1, dark: false, waitMs: 300 });
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(png, Buffer.from(data, 'base64'));
  });
  return png;
}

const DELETED: [string, string, string][] = [
  ['🙂', 'A walk with Sam', '30 days left'],
  ['😴', 'Slept badly', '12 days left'],
];

const TRASH_HTML = `<meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}body{font:36px/1.25 -apple-system,system-ui,sans-serif;color:#1d2023;background:#f4f2ec;padding:26px 32px}
.row{display:flex;align-items:center;gap:22px}.muted{color:#6d757d;font-size:29px}
.entry{background:#fff;border-radius:24px;padding:20px 24px;margin-top:20px;box-shadow:0 2px 6px #0001}
.restore{background:#7c6cf2;color:#fff;border-radius:18px;padding:14px 26px;font-weight:600;font-size:33px}
</style><body>
  <h1 class="row" style="font-size:48px;justify-content:space-between">Trash<span class="muted" style="font-weight:400">Emptied after 30 days</span></h1>
  ${DELETED.map(
    ([mood, words, left]) => `<div class="row entry"><span style="font-size:52px">${mood}</span>
      <div style="flex:1"><b>${words}</b><div class="muted">${left}</div></div><span class="restore">Restore</span></div>`,
  ).join('')}
</body>`;
