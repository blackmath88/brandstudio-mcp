// End-to-end: open the Brand Studio in Chromium, edit, preview, overflow, switch format, export.
// Writes screenshots and the exported PNG to evidence/studio/. Run: node test/e2e-studio.mjs
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { PNG } from 'pngjs';
import { ROOT } from '../src/paths.mjs';

const EV = join(ROOT, 'evidence/studio');
rmSync(EV, { recursive: true, force: true }); mkdirSync(EV, { recursive: true });
const ARTIFACTS = mkdtempSync(join(tmpdir(), 'bw-studio-e2e-'));
let pass = 0, fail = 0; const log = [];
const check = (name, ok, detail = '') => { ok ? pass++ : fail++; const l = `${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`; console.log(l); log.push(l); };

const port = 14319 + Math.floor(Math.random() * 1000);
const srv = spawn(process.execPath, [join(ROOT, 'studio/server.mjs'), '--port', String(port)], { env: { ...process.env, BW_ARTIFACT_DIR: ARTIFACTS }, stdio: ['ignore', 'ignore', 'pipe'] });
await new Promise((res) => srv.stderr.on('data', (d) => String(d).includes('Brand Studio') && res()));
const base = `http://127.0.0.1:${port}`;

const browser = await chromium.launch({ channel: 'chromium' });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(base);
  const frame = () => page.frameLocator('#preview');
  await page.waitForFunction(() => document.querySelector('#diag li.ok'));
  check('studio loads the Trust example and previews it', (await frame().locator('h1').textContent()) === 'I wrote about boobs.');
  check('layout check passes for the example', (await page.locator('#diag li.ok').textContent()).includes('Layout passt'));
  await page.screenshot({ path: join(EV, '1-loaded.png') });

  await page.fill('#headline', 'Trust is a design question.');
  await page.fill('#kicker', 'Studio test');
  await page.waitForFunction(() => document.querySelector('#preview').contentDocument?.querySelector('h1')?.textContent === 'Trust is a design question.');
  check('editing the headline updates the live preview', true);
  check('kicker is rendered uppercase by the template, text stays typed', (await frame().locator('.kicker').textContent()) === 'Studio test');

  await page.fill('#headline', 'x'.repeat(101));
  await page.waitForFunction(() => document.querySelector('#diag li:not(.ok)'));
  check('over-limit headline: counter and schema diagnostic', (await page.locator('.count[data-for=headline]').getAttribute('class')).includes('over') && (await page.locator('#diag').textContent()).includes('headline'));
  check('export disabled while invalid', await page.locator('#exportBtn').isDisabled());
  await page.fill('#headline', 'Antidisestablishmentarianism-without-any-breaks');
  await page.waitForFunction(() => /overflow|outside|wider/.test(document.querySelector('#diag').textContent));
  check('layout overflow diagnosed live in the preview', true, await page.locator('#diag').textContent());
  await page.screenshot({ path: join(EV, '2-overflow.png') });

  await page.fill('#headline', 'Trust is a design question.');
  await page.check('input[name=format][value=portrait]', { force: true });
  await page.click('.asset[data-id="picto.check"]');
  await page.waitForFunction(() => document.querySelector('#diag li')?.textContent.includes('pixel art or all pictograms'));
  check('mixing pixel and pictogram heroes is rejected', true);
  await page.click('.asset[data-id="trust.calculator.flipped"]');
  await page.waitForFunction(() => document.querySelector('#diag li.ok') && document.querySelector('#preview').contentDocument?.querySelector('.picto'));
  check('portrait + pictogram hero previews', (await frame().locator('.picto').count()) === 1);
  await page.screenshot({ path: join(EV, '3-edited-portrait.png') });

  await page.click('#exportBtn');
  await page.waitForSelector('#result img', { timeout: 60000 });
  const href = await page.locator('#dl').getAttribute('href');
  const res = await page.request.get(base + href);
  const buf = await res.body();
  const png = PNG.sync.read(buf);
  check('export produces a 2160×2700 PNG via the shared renderer', png.width === 2160 && png.height === 2700, `${png.width}×${png.height}`);
  check('download is served as attachment', (res.headers()['content-disposition'] || '').includes('attachment'));
  writeFileSync(join(EV, 'exported.png'), buf);
  const manifest = await (await page.request.get(base + href.replace('/png?download', '/manifest'))).json();
  check('manifest matches the edit', manifest.format === 'portrait' && manifest.assets.map((a) => a.id).join() === 'picto.check,trust.buddy' && manifest.output.sha256.length === 64);
  await page.screenshot({ path: join(EV, '4-exported.png') });

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await mobile.goto(base); await mobile.waitForFunction(() => document.querySelector('#diag li.ok'));
  const overflowX = await mobile.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check('no horizontal scroll at phone width', !overflowX);
  await mobile.screenshot({ path: join(EV, '5-mobile.png'), fullPage: false });

  const forbidden = await page.request.get(base + '/api/kit', { headers: { host: 'evil.example' } });
  check('foreign Host refused', forbidden.status() === 403);
  const cross = await page.request.post(base + '/api/render', { headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, data: '{}' });
  check('cross-origin POST refused', cross.status() === 403);
  const trav = await page.request.get(base + '/api/artifact/r-0000000000000000/..%2Fpasswd');
  check('artifact traversal refused', trav.status() === 404);
  check('no page errors', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
  srv.kill('SIGTERM');
  rmSync(ARTIFACTS, { recursive: true, force: true });
}
writeFileSync(join(EV, 'e2e-studio.log'), `${new Date().toISOString()}\n${log.join('\n')}\n${pass} passed, ${fail} failed\n`);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
