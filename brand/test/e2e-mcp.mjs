// End-to-end: the official MCP SDK client (v2) against mcp-server.mjs over stdio and Streamable
// HTTP. Exercises the multi-kit world: kit listing/selection/validation, the BYOB-onboarded
// second kit, specimen sheets, renders of the demo kit's specimens, determinism, and the safety
// boundaries. Writes evidence/mcp/. Run: node test/e2e-mcp.mjs (needs the pinned Chromium).
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import { ROOT } from '../src/paths.mjs';
import * as ops from '../src/ops.mjs';

const EV = join(ROOT, 'evidence/mcp');
rmSync(EV, { recursive: true, force: true }); mkdirSync(EV, { recursive: true });
const ARTIFACTS = mkdtempSync(join(tmpdir(), 'bw-mcp-e2e-'));
const KITS = mkdtempSync(join(tmpdir(), 'bw-mcp-kits-'));
process.env.BW_KITS_DIR = KITS; // register the BYOB test kit here, not in the bundled kits/
const env = { ...process.env, BW_ARTIFACT_DIR: ARTIFACTS, BW_KITS_DIR: KITS };
let pass = 0, fail = 0; const log = [];
const check = (name, ok, detail = '') => { ok ? pass++ : fail++; const l = `${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`; console.log(l); log.push(l); };
const call = async (c, name, args = {}) => c.callTool({ name, arguments: args });
const TOOLS = ['get_brand_kit', 'get_example', 'list_assets', 'list_kits', 'list_templates', 'preview_kit', 'render_card', 'retrieve_artifact', 'select_kit', 'validate_brief', 'validate_kit'];

// Onboard a second brand from the bundled starter pack, through the same code path as the CLI.
const init = await ops.initKit({ from: join(ROOT, 'examples/byob-starter'), id: 'testkit' });
check('setup: kit init from examples/byob-starter (BYOB)', init.ok === true, JSON.stringify(init.diagnostics ?? []).slice(0, 200));

async function flow(client, label) {
  const tools = (await client.listTools()).tools.map((t) => t.name).sort();
  check(`${label}: 11 tools discovered`, TOOLS.every((t) => tools.includes(t)), tools.join(', '));

  const kits = (await call(client, 'list_kits')).structuredContent;
  check(`${label}: list_kits shows demo + reference + onboarded kits`, ['northlight', 'bridge-work', 'testkit'].every((id) => kits.kits.some((k) => k.id === id)), kits.kits.map((k) => `${k.id}:${k.ready}`).join(' '));
  check(`${label}: default active kit is the bundled demo`, kits.activeKit === 'northlight');
  check(`${label}: bridge-work reference kit is listed as missing-assets without its licensed fonts`, kits.kits.find((k) => k.id === 'bridge-work').diagnostics.some((d) => d.code === 'missing-font'));

  const kit = (await call(client, 'get_brand_kit')).structuredContent;
  check(`${label}: active brand kit (northlight)`, kit.id === 'northlight' && kit.ready && kit.fonts.length === 2 && kit.limits.brief.headline === 100 && kit.formats.square.width === 1200, `${kit.id} fonts=${kit.fonts.length}`);
  check(`${label}: kit identity fields`, kit.wordmark === 'northlight*' && kit.logo.markSvg.includes('<svg') && kit.colors.surface.paper === '#f8f6f1');

  const vk = (await call(client, 'validate_kit')).structuredContent;
  check(`${label}: validate_kit — northlight ok, bridge-work missing-font`, vk.northlight.ok === true && vk['bridge-work'].ok === false && vk['bridge-work'].diagnostics.some((d) => d.code === 'missing-font') && vk.testkit.ok === true);

  const assets = (await call(client, 'list_assets', { kind: 'pictogram' })).structuredContent;
  check(`${label}: assets are kit-scoped`, assets.kit === 'northlight' && assets.assets.some((a) => a.id === 'core.compass') && !assets.assets.some((a) => a.id.startsWith('picto.')));

  // Render the demo kit's specimens (portrait LinkedIn card + square).
  for (const [name, w, h] of [['linkedin-launch', 1080, 1350], ['square-teaser', 1200, 1200]]) {
    const brief = (await call(client, 'get_example', { name })).structuredContent.brief;
    check(`${label}: validate ${name}`, (await call(client, 'validate_brief', { brief })).structuredContent.ok === true);
    const r = await call(client, 'render_card', { brief, scale: 1 });
    const s = r.structuredContent;
    check(`${label}: render ${name}`, !r.isError && /^r-[0-9a-f]{16}$/.test(s.renderId) && s.width === w && s.height === h && s.kit === 'northlight', `${s.width}×${s.height} ${s.renderId}`);
    const res = await client.readResource({ uri: s.uris.png });
    const png = Buffer.from(res.contents[0].blob, 'base64');
    check(`${label}: resource ${name}.png`, png.subarray(1, 4).toString() === 'PNG');
    if (label === 'stdio') writeFileSync(join(EV, `${name}.png`), png);
    const img = await call(client, 'retrieve_artifact', { renderId: s.renderId, variant: 'png' });
    check(`${label}: retrieve_artifact image ${name}`, img.content[0].type === 'image' && img.content[0].mimeType === 'image/png');
    const man = JSON.parse((await call(client, 'retrieve_artifact', { renderId: s.renderId, variant: 'manifest' })).content[0].text);
    check(`${label}: manifest fields ${name}`, ['briefSchemaVersion', 'kit', 'template', 'rendererVersion', 'fonts', 'assets', 'output', 'createdAt', 'expiresAt', 'renderId', 'alt', 'diagnostics', 'formatLabel'].every((k) => k in man) && man.output.sha256 === s.outputSha256 && man.kit.id === 'northlight' && man.kit.sha256.length === 64);
    if (label === 'stdio') writeFileSync(join(EV, `${name}.manifest.json`), JSON.stringify(man, null, 2));
  }

  // Determinism: same brief twice → identical decoded pixels on the pinned environment.
  const brief = (await call(client, 'get_example', { name: 'linkedin-launch' })).structuredContent.brief;
  const r1 = (await call(client, 'render_card', { brief, scale: 1 })).structuredContent;
  const r2 = (await call(client, 'render_card', { brief, scale: 1 })).structuredContent;
  const p1 = PNG.sync.read(Buffer.from((await call(client, 'retrieve_artifact', { renderId: r1.renderId, variant: 'png' })).content[0].data, 'base64'));
  const p2 = PNG.sync.read(Buffer.from((await call(client, 'retrieve_artifact', { renderId: r2.renderId, variant: 'png' })).content[0].data, 'base64'));
  const diff = pixelmatch(p1.data, p2.data, null, p1.width, p1.height);
  check(`${label}: repeated renders are pixel-identical`, diff === 0 && r1.outputSha256 === r2.outputSha256, `diff=${diff}`);

  // Specimen sheet (editor approval) via preview_kit.
  const sheet = await call(client, 'preview_kit', { kitId: 'northlight', scale: 1 });
  const sh = sheet.structuredContent;
  check(`${label}: preview_kit renders a specimen sheet`, !sheet.isError && sh.ok && sh.specimens.length === 2 && sh.width > sh.height && sh.height === 784, `${sh.width}×${sh.height} ${sh.specimens.join(',')}`);
  const sheetPng = Buffer.from((await call(client, 'retrieve_artifact', { renderId: sh.renderId, variant: 'png' })).content[0].data, 'base64');
  check(`${label}: specimen sheet is a PNG`, sheetPng.subarray(1, 4).toString() === 'PNG');
  const sheetMan = JSON.parse((await call(client, 'retrieve_artifact', { renderId: sh.renderId, variant: 'manifest' })).content[0].text);
  check(`${label}: specimen sheet manifest`, sheetMan.format === 'brandstudio/specimen-sheet' && sheetMan.sheetOf === 'northlight' && sheetMan.items.length === 2);
  if (label === 'stdio') writeFileSync(join(EV, 'specimen-sheet.png'), sheetPng);

  // select_kit: refusing the not-ready reference kit, then binding the BYOB kit.
  const refused = await call(client, 'select_kit', { kitId: 'bridge-work' });
  check(`${label}: select_kit refuses bridge-work while fonts are missing`, refused.isError === true && refused.structuredContent.diagnostics.some((d) => d.code === 'kit-not-ready'));
  const sel = await call(client, 'select_kit', { kitId: 'testkit' });
  check(`${label}: select_kit binds the onboarded kit`, !sel.isError && sel.structuredContent.ok === true && sel.structuredContent.activeKit === 'testkit');
  // The SAME brief now renders under the second brand: same brief hash, different kit + output.
  const v2 = (await call(client, 'validate_brief', { brief })).structuredContent;
  check(`${label}: same brief validates under the second kit`, v2.ok === true);
  const r3 = (await call(client, 'render_card', { brief, scale: 1 })).structuredContent;
  check(`${label}: same brief renders under second brand`, r3.ok === true && r3.kit === 'testkit' && r3.outputSha256 !== r1.outputSha256, `kit=${r3.kit}`);
  const m3 = JSON.parse((await call(client, 'retrieve_artifact', { renderId: r3.renderId, variant: 'manifest' })).content[0].text);
  check(`${label}: manifest records the second kit, identical briefSha256`, m3.kit.id === 'testkit' && m3.briefSha256 === JSON.parse((await call(client, 'retrieve_artifact', { renderId: r1.renderId, variant: 'manifest' })).content[0].text).briefSha256);
  if (label === 'stdio') writeFileSync(join(EV, 'second-brand.png'), Buffer.from((await call(client, 'retrieve_artifact', { renderId: r3.renderId, variant: 'png' })).content[0].data, 'base64'));
  await call(client, 'select_kit', { kitId: 'northlight' });

  // Safety probes with synthetic input.
  const base = brief;
  const inj = await call(client, 'render_card', { brief: { ...base, headline: '<b>x</b> & <i>y</i> "z" <svg/onload=1>' }, scale: 1 });
  check(`${label}: markup is escaped, not executed (no requests, no errors)`, !inj.isError && inj.structuredContent.diagnostics.length === 0, JSON.stringify(inj.structuredContent.diagnostics ?? ''));
  const ssrf = await call(client, 'render_card', { brief: { ...base, assets: { hero: ['https://evil.example/x.svg'] } } });
  check(`${label}: URL as asset rejected`, ssrf.isError && ssrf.structuredContent.diagnostics.some((d) => d.path === 'assets.hero.0'));
  const trav = await call(client, 'render_card', { brief: { ...base, assets: { hero: ['../../../etc/passwd'] } } });
  check(`${label}: path as asset rejected`, trav.isError === true);
  const unknown = await call(client, 'render_card', { brief: { ...base, assets: { hero: ['core.nope'] } } });
  check(`${label}: unknown asset id rejected`, unknown.isError && unknown.structuredContent.diagnostics[0].code === 'unknown-asset');
  const cross = await call(client, 'validate_brief', { brief: { ...base, assets: { hero: ['picto.check'] } } });
  check(`${label}: asset from another kit rejected`, cross.structuredContent.ok === false && cross.structuredContent.diagnostics[0].code === 'unknown-asset');
  const extra = await call(client, 'validate_brief', { brief: { ...base, css: 'body{background:url(http://x)}' } });
  check(`${label}: extra fields (css) ignored, never rendered`, extra.structuredContent.ok === true);
  const over = await call(client, 'render_card', { brief: { ...base, headline: 'x'.repeat(101) } });
  check(`${label}: headline over 100 chars rejected (no truncation)`, over.isError && over.structuredContent.diagnostics[0].path === 'headline');
  const layout = await call(client, 'render_card', { brief: { ...base, headline: 'Supercalifragilisticexpialidocious-unbreakable-word-that-overflows' }, scale: 1 });
  check(`${label}: layout overflow diagnosed`, layout.isError && layout.structuredContent.stage === 'layout' && layout.structuredContent.diagnostics.some((d) => d.code === 'overflow'), layout.structuredContent.diagnostics.map((d) => d.code + ':' + d.path).join(' '));
  const big = await call(client, 'validate_brief', { brief: { ...base, alt: 'a'.repeat(40000) } });
  check(`${label}: 32 KiB request limit`, big.structuredContent.diagnostics[0].code === 'request-too-large');
  let badId = false; try { const r = await call(client, 'retrieve_artifact', { renderId: '../../etc', variant: 'png' }); badId = r.isError === true; } catch { badId = true; }
  check(`${label}: retrieve with path-like id rejected`, badId);
  let badVariant = false; try { const r = await call(client, 'retrieve_artifact', { renderId: 'r-0000000000000000', variant: '../../passwd' }); badVariant = r.isError === true; } catch { badVariant = true; }
  check(`${label}: retrieve with non-enumerated variant rejected`, badVariant);
  let badRes = false; try { await client.readResource({ uri: 'bw-brand://renders/r-0000000000000000/..%2F..%2Fetc%2Fpasswd' }); } catch { badRes = true; }
  check(`${label}: traversal via resource URI rejected`, badRes);
}

const stdio = new Client({ name: 'brandstudio-e2e', version: '1.0.0' });
await stdio.connect(new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'mcp-server.mjs')], env, stderr: 'ignore' }));
await flow(stdio, 'stdio');
await stdio.close();

const port = 18788 + Math.floor(Math.random() * 1000);
const srv = spawn(process.execPath, [join(ROOT, 'mcp-server.mjs'), '--http', '--port', String(port)], { env, stdio: ['ignore', 'ignore', 'pipe'] });
await new Promise((res) => srv.stderr.on('data', (d) => String(d).includes('Streamable HTTP') && res()));
const http = new Client({ name: 'brandstudio-e2e', version: '1.0.0' });
await http.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)));
await flow(http, 'http');
await http.close();
const status = (headers) => new Promise((res) => { const r = request({ host: '127.0.0.1', port, path: '/mcp', method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers } }, (x) => { x.resume(); res(x.statusCode); }); r.on('error', () => res(0)); r.end('{"jsonrpc":"2.0","id":1,"method":"ping"}'); });
const evilOrigin = await status({ origin: 'https://evil.example' });
check('http: foreign Origin refused', evilOrigin === 403, String(evilOrigin));
const evilHost = await status({ host: 'evil.example' });
check('http: foreign Host header refused (DNS rebinding)', evilHost === 403, String(evilHost));
srv.kill('SIGTERM');

// Timeout while Chromium is still launching: the browser must still be closed and the queue freed.
const { renderBrief } = await import('../src/render.mjs');
const kit = await ops.getKit('northlight');
const profilesBefore = new Set(readdirSync(tmpdir()).filter((n) => n.startsWith('bw-brand-profile-')));
const t0 = await renderBrief(ops.getExample(kit, 'linkedin-launch'), { kit, scale: 1, timeoutMs: 5 });
check('timeout during launch reported', t0.ok === false && t0.manifest.diagnostics[0].code === 'timeout');
const after = await renderBrief(ops.getExample(kit, 'linkedin-launch'), { kit, scale: 1 });
check('next render after a timeout succeeds', after.ok === true);
const { execFileSync } = await import('node:child_process');
let orphans = ''; try { orphans = execFileSync('pgrep', ['-af', '--', '--user-data-dir=.*bw-brand-profile-'], { encoding: 'utf8' }).trim(); } catch {}
check('no orphaned Chromium after the timeout', orphans === '', orphans.slice(0, 200));
const leftover = readdirSync(tmpdir()).filter((n) => n.startsWith('bw-brand-profile-') && !profilesBefore.has(n));
check('temporary Chromium profiles removed', leftover.length === 0, leftover.join(' '));
rmSync(ARTIFACTS, { recursive: true, force: true });
rmSync(KITS, { recursive: true, force: true });
writeFileSync(join(EV, 'e2e-mcp.log'), `${new Date().toISOString()} node ${process.version}\n${log.join('\n')}\n${pass} passed, ${fail} failed\n`);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
