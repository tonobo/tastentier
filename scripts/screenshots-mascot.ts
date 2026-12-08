// Contact sheets of the mascot's moves (each frozen at a few points of its animation) from the gallery page.
//   npm run build && node scripts/with-postgres.mjs npx tsx scripts/screenshots-mascot.ts [output-dir]
// FRAMES=0.3,0.6 sets the points in time (share of the move's length; loops use 1 s).

import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { MOVE_NAMES, MOVES } from '../src/web/mascot/moves.js';
import { openNotebook, sleep, startServer } from '../tests/e2e/harness.js';

const out = process.argv[2] ?? 'screenshots-mascot';
mkdirSync(out, { recursive: true });
const frames = (process.env.FRAMES ?? '0.25,0.5,0.8').split(',').map(Number);
const stage = Number(process.env.STAGE ?? 5);
const only = process.env.MOVES?.split(',').filter(Boolean);
const cols = Number(process.env.COLS ?? 2);
const imgW = Number(process.env.IMG ?? 170);

const server = await startServer();
const n = await openNotebook(server.url, { sub: `mascot-${randomUUID()}`, name: 'Alex' }, { midi: false });
const page = n.page;
try {
  await page.goto(`${server.url}/maskottchen`);
  await page.getByTestId('mascot-gallery').waitFor();
  await page.locator(`[data-testid="gallery-stage"] [data-value="${stage}"]`).click();
  const box = page.locator('.stage-box');
  const cells: string[] = [];
  for (const m of MOVE_NAMES) {
    if (only && !only.includes(m)) continue;
    const btn = page.locator(`[data-move-button="${m}"]`);
    if (await btn.isDisabled()) continue;
    const ms = MOVES[m].ms || 1000;
    const imgs: string[] = [];
    for (const f of frames) {
      await btn.click();
      await sleep(30);
      // freeze every animation of the mascot at the same point in time
      await page.evaluate((t) => {
        for (const a of document.querySelector('[data-testid="gallery-mascot"]')!.getAnimations({ subtree: true })) {
          a.pause();
          const delay = Number((a.effect?.getTiming().delay as number) ?? 0);
          a.currentTime = t + Math.max(0, delay);
        }
      }, f * ms);
      await sleep(40);
      imgs.push((await box.screenshot()).toString('base64'));
    }
    cells.push(`<figure><figcaption>${m}</figcaption>${imgs.map((b) => `<img src="data:image/png;base64,${b}">`).join('')}</figure>`);
    console.log(`move ${m}`);
  }
  const html = `<!doctype html><style>body{margin:0;font:12px sans-serif;display:grid;grid-template-columns:repeat(${cols},1fr);gap:6px;background:#fff}
figure{margin:0;display:flex;align-items:center;gap:2px}figcaption{width:90px}img{width:${imgW}px}</style>${cells.join('')}`;
  writeFileSync(`${out}/sheet.html`, html);
  const sheet = await n.context.newPage();
  await sheet.setViewportSize({ width: 1280, height: 900 });
  await sheet.setContent(html);
  const total = await sheet.evaluate(() => document.body.scrollHeight);
  for (let y = 0, i = 0; y < total; y += 1400, i++) {
    await sheet.setViewportSize({ width: 1280, height: Math.min(1400, total - y) });
    await sheet.evaluate((yy) => window.scrollTo(0, yy), y);
    await sheet.screenshot({ path: `${out}/sheet-${i}.png` });
  }
  console.log(`sheets in ${out}`);
} finally {
  await n.close();
  await server.stop();
}
