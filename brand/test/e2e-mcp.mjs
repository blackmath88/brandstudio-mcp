// End-to-end: the official MCP SDK client (v2) against mcp-server.mjs over stdio and Streamable
// HTTP. Renders the three specimens, retrieves them, and probes the safety boundaries.
// Writes evidence/mcp/. Run: node test/e2e-mcp.mjs (needs the pinned Chromium).
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from '../src/paths.mjs';
import { getExample } from '../src/ops.mjs';

const EV = join(ROOT, 'evidence/mcp');
rmSync(EV, { recursive: true, force: true }); mkdirSync(EV, { recursive: true });
const ARTIFACTS = mkdtempSync(join(tmpdir(), 'bw-mcp-e2e-'));
const env = { ...process.env, BW_ARTIFACT_DIR: ARTIFACTS };
let pass = 0, fail = 0; const log = [];
const check = (name, ok, detail = '') => { ok ? pass++ : fail++; const l = `${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`; console.log(l); log.push(l); };
const call = async (c, name, args = {}) => c.callTool({ name, arguments: args });

async function flow(client, label) {
  const tools = (await client.listTools()).tools.map((t) => t.name).sort();
  check(`${label}: 7 tools discovered`, ['get_brand_kit', 'get_example', 'list_assets', 'list_templates', 'render_card', 'retrieve_artifact', 'validate_brief'].every((t) => tools.includes(t)), tools.join(', '));
  const kit = (await call(client, 'get_brand_kit')).structuredContent;
  check(`${label}: brand kit`, kit.canon.revision.startsWith('cfbb0ce') && kit.fonts.length === 5 && kit.limits.brief.headline === 100);
  const assets = (await call(client, 'list_assets', { kind: 'pixel' })).structuredContent;
  check(`${label}: pixel assets from the essay`, assets.assets.some((a) => a.id === 'trust.calculator.flipped') && assets.assets.some((a) => a.id === 'trust.buddy'));

  const specimens = ['trust-landscape', 'trust-portrait', 'alchemy-landscape', 'a11y-portrait'];
  for (const name of specimens) {
    const brief = (await call(client, 'get_example', { name })).structuredContent.brief;
    const v = (await call(client, 'validate_brief', { brief })).structuredContent;
    check(`${label}: validate ${name}`, v.ok === true);
    const r = await call(client, 'render_card', { brief });
    const s = r.structuredContent;
    check(`${label}: render ${name}`, !r.isError && /^r-[0-9a-f]{16}$/.test(s.renderId) && s.width === (brief.format === 'portrait' ? 2160 : 2400), `${s.width}×${s.height} ${s.renderId}`);
    const res = await client.readResource({ uri: s.uris.png });
    const png = Buffer.from(res.contents[0].blob, 'base64');
    check(`${label}: resource ${name}.png`, png.subarray(1, 4).toString() === 'PNG');
    if (label === 'stdio') writeFileSync(join(EV, `${name}.png`), png);
    const img = await call(client, 'retrieve_artifact', { renderId: s.renderId, variant: 'png' });
    check(`${label}: retrieve_artifact image ${name}`, img.content[0].type === 'image' && img.content[0].mimeType === 'image/png');
    const man = JSON.parse((await call(client, 'retrieve_artifact', { renderId: s.renderId, variant: 'manifest' })).content[0].text);
    check(`${label}: manifest fields ${name}`, ['briefSchemaVersion', 'template', 'rendererVersion', 'brandCanonRevision', 'fonts', 'assets', 'output', 'createdAt', 'expiresAt', 'renderId', 'alt', 'diagnostics'].every((k) => k in man) && man.output.sha256 === s.outputSha256);
    if (label === 'stdio') writeFileSync(join(EV, `${name}.manifest.json`), JSON.stringify(man, null, 2));
  }

  // Safety probes with synthetic input.
  const base = getExample('trust-landscape');
  const inj = await call(client, 'render_card', { brief: { ...base, headline: '<b>x</b> & <i>y</i> "z" <svg/onload=1>' } });
  check(`${label}: markup is escaped, not executed (no requests, no errors)`, !inj.isError && inj.structuredContent.diagnostics.length === 0, JSON.stringify(inj.structuredContent.diagnostics ?? ''));
  const ssrf = await call(client, 'render_card', { brief: { ...base, assets: { hero: ['https://evil.example/x.svg'] } } });
  check(`${label}: URL as asset rejected`, ssrf.isError && ssrf.structuredContent.diagnostics.some((d) => d.path === 'assets.hero.0'));
  const trav = await call(client, 'render_card', { brief: { ...base, assets: { hero: ['../../../etc/passwd'] } } });
  check(`${label}: path as asset rejected`, trav.isError === true);
  const unknown = await call(client, 'render_card', { brief: { ...base, assets: { hero: ['picto.nope'] } } });
  check(`${label}: unknown asset id rejected`, unknown.isError && unknown.structuredContent.diagnostics[0].code === 'unknown-asset');
  const extra = await call(client, 'validate_brief', { brief: { ...base, css: 'body{background:url(http://x)}' } });
  check(`${label}: extra fields (css) ignored, never rendered`, extra.structuredContent.ok === true);
  const over = await call(client, 'render_card', { brief: { ...base, headline: 'x'.repeat(101) } });
  check(`${label}: headline over 100 chars rejected (no truncation)`, over.isError && over.structuredContent.diagnostics[0].path === 'headline');
  const layout = await call(client, 'render_card', { brief: { ...base, headline: 'Supercalifragilisticexpialidocious-unbreakable-word-that-overflows' } });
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

const stdio = new Client({ name: 'bw-brand-e2e', version: '1.0.0' });
await stdio.connect(new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'mcp-server.mjs')], env, stderr: 'ignore' }));
await flow(stdio, 'stdio');
await stdio.close();

const port = 18788 + Math.floor(Math.random() * 1000);
const srv = spawn(process.execPath, [join(ROOT, 'mcp-server.mjs'), '--http', '--port', String(port)], { env, stdio: ['ignore', 'ignore', 'pipe'] });
await new Promise((res) => srv.stderr.on('data', (d) => String(d).includes('Streamable HTTP') && res()));
const http = new Client({ name: 'bw-brand-e2e', version: '1.0.0' });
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
const t0 = await renderBrief(getExample('trust-landscape'), { scale: 1, timeoutMs: 5 });
check('timeout during launch reported', t0.ok === false && t0.manifest.diagnostics[0].code === 'timeout');
const after = await renderBrief(getExample('trust-landscape'), { scale: 1 });
check('next render after a timeout succeeds', after.ok === true);
const { execFileSync } = await import('node:child_process');
let orphans = ''; try { orphans = execFileSync('pgrep', ['-af', 'bw-brand-profile-'], { encoding: 'utf8' }).trim(); } catch {}
check('no orphaned Chromium after the timeout', orphans === '', orphans.slice(0, 200));
const leftover = readdirSync(tmpdir()).filter((n) => n.startsWith('bw-brand-profile-'));
check('temporary Chromium profiles removed', leftover.length === 0, leftover.join(' '));
rmSync(ARTIFACTS, { recursive: true, force: true });
writeFileSync(join(EV, 'e2e-mcp.log'), `${new Date().toISOString()} node ${process.version}\n${log.join('\n')}\n${pass} passed, ${fail} failed\n`);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
