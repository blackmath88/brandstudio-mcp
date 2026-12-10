#!/usr/bin/env node
// Demo for David — run from a clean clone of this repository:
//
//   cd brand && node demo/run-demo.mjs
//
// What it does, through a real MCP client (stdio, @modelcontextprotocol/client):
//   0. onboarding: if the second brand "harborline" is not registered yet, create it from the
//      bundled starter pack with the same kit-init the CLI uses (`kit init --from examples/byob-starter`)
//      and validate the pack before registration.
//   1. ask the MCP server for a LinkedIn card (portrait 1080x1350) from the default kit's example brief
//      → demo/output/01-linkedin-card.png + 01-linkedin-card.manifest.json
//   2. revise the copy (kicker/headline/subhead/footer/alt, same assets) and render again
//      → demo/output/02-revised-copy.png + 02-revised-copy.manifest.json
//   3. select_kit("harborline") on the same server and render the SAME revised brief under the second
//      brand → demo/output/03-second-brand.png + 03-second-brand.manifest.json
//   4. compose the three PNGs side by side → demo/output/side-by-side.png
//      plus demo/output/demo.json (renderIds, kit ids, sha256) and demo/output/demo.log (transcript).
//
// Requires the pinned Chromium (npx playwright-core install chromium). No network, no publishing.
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { PNG } from 'pngjs';
import { createHash } from 'node:crypto';
import { ROOT } from '../src/paths.mjs';
import * as ops from '../src/ops.mjs';

const OUT = join(ROOT, 'demo', 'output');
const STARTER = join(ROOT, 'examples', 'byob-starter');
const SECOND_KIT = 'harborline';
const sha = (b) => createHash('sha256').update(b).digest('hex');

const log = [];
const say = (s) => { console.log(s); log.push(s); };

async function main() {
  mkdirSync(OUT, { recursive: true });
  const artifacts = mkdtempSync(join(tmpdir(), 'bw-demo-artifacts-'));
  const client = new Client({ name: 'brandstudio-demo', version: '1.0.0' });
  try {
    await runDemo(client, artifacts);
  } finally {
    try {
      await client.close();
    } finally {
      rmSync(artifacts, { recursive: true, force: true });
    }
  }
}

async function runDemo(client, artifacts) {
  const env = { ...process.env, BW_ARTIFACT_DIR: artifacts, BW_KIT: 'northlight' };

  say('== Brand Studio MCP demo ==');
  say(`node ${process.version} · brand/ · output: ${resolve(OUT).replace(resolve(ROOT, '..') + '/', '')}`);

  // ---- 0. bring-your-own-brand onboarding: init + validate the second brand -------------
  say('\n-- 0. onboarding: register the second brand from the bundled starter pack --');
  const second = await ops.getKit(SECOND_KIT);
  if (!second.manifest) {
    const init = await ops.initKit({ from: STARTER, id: SECOND_KIT });
    say(`kit init --from examples/byob-starter --id ${SECOND_KIT} → ${init.ok ? 'ok' : 'FAILED'}${init.ok ? '' : ' ' + JSON.stringify(init.diagnostics)}`);
    assert.ok(init.ok, JSON.stringify(init.diagnostics));
  }
  const pack = await ops.validateKitPack(SECOND_KIT);
  say(`kit validate ${SECOND_KIT} → ${pack.ok ? 'ok' : 'FAILED'} (${pack.diagnostics.length} diagnostics)`);
  assert.ok(pack.ok, JSON.stringify(pack.diagnostics));

  // ---- start the MCP server (stdio) with the default kit ---------------------------------
  const transport = new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'mcp-server.mjs')], env, stderr: 'ignore' });
  await client.connect(transport);
  const call = async (name, args = {}) => {
    say(`\n→ ${name}(${args.brief ? '{brief…}' : JSON.stringify(args)})`);
    const r = await client.callTool({ name, arguments: args });
    const s = r.structuredContent ?? {};
    say(`← ${r.isError ? 'isError ' : ''}${JSON.stringify({ ...s, diagnostics: s.diagnostics?.length ? `${s.diagnostics.length} diag` : s.diagnostics, uris: s.uris ? Object.keys(s.uris).join(',') : undefined, assets: s.assets ? `${s.assets.length} assets` : undefined, tools: undefined, kits: s.kits ? s.kits.map((k) => `${k.id}:${k.ready ? 'ready' : 'missing'}`).join(' ') : undefined })}`);
    assert.ok(!r.isError && s.ok !== false, name + ": " + JSON.stringify(r.content));
    return r;
  };

  const tools = (await client.listTools()).tools.map((t) => t.name).sort();
  say(`\nconnected. tools: ${tools.join(', ')}`);

  const kits = (await call('list_kits')).structuredContent;
  const active = kits.activeKit;
  say(`active kit: ${active}`);

  // ---- 1. ask for a LinkedIn card ---------------------------------------------------------
  say('\n-- 1. ask the MCP client for a LinkedIn card (portrait) from the default kit --');
  const ex = (await call('get_example', { name: 'linkedin-launch' })).structuredContent.brief;
  say(`example brief: kicker="${ex.kicker}" headline="${ex.headline}" format=${ex.format} assets=${JSON.stringify(ex.assets)}`);
  await call('validate_brief', { brief: ex });
  const r1 = (await call('render_card', { brief: ex, scale: 1 })).structuredContent;
  const step1 = await saveArtifact(client, r1, '01-linkedin-card');

  // ---- 2. revise the copy, render again ---------------------------------------------------
  say('\n-- 2. revise the copy and render again (same kit, same assets) --');
  const revised = {
    ...ex,
    kicker: 'Product launch · v2',
    headline: 'Built for teams in the field.',
    subhead: [
      { text: 'Version 2.0 keeps ' },
      { text: 'notes, maps and signals', emphasis: true },
      { text: ' in one calm place.' },
    ],
    footer: 'Fictional demo · not for publication',
    alt: 'Revised fictional launch card: a compass pictogram on a pale plate with a badge sticker. Headline: Built for teams in the field. Version 2.0 keeps notes, maps and signals in one calm place.',
  };
  await call('validate_brief', { brief: revised });
  const r2 = (await call('render_card', { brief: revised, scale: 1 })).structuredContent;
  const step2 = await saveArtifact(client, r2, '02-revised-copy');

  // ---- 3. same brief under a second brand ---------------------------------------------------
  say(`\n-- 3. select_kit("${SECOND_KIT}") and render the SAME revised brief under the second brand --`);
  await call('select_kit', { kitId: SECOND_KIT });
  await call('validate_brief', { brief: revised });
  const r3 = (await call('render_card', { brief: revised, scale: 1 })).structuredContent;
  const step3 = await saveArtifact(client, r3, '03-second-brand');
  assert.deepEqual([step1, step2, step3].map(s => s.manifest.kit.id), ['northlight', 'northlight', SECOND_KIT]);
  assert.notEqual(step1.manifest.briefSha256, step2.manifest.briefSha256, 'Copy revision must change the brief');
  assert.notEqual(step1.manifest.output.sha256, step2.manifest.output.sha256, 'Copy revision must change the image');
  assert.equal(step2.manifest.briefSha256, step3.manifest.briefSha256, 'Kit switch must preserve the brief');
  assert.notEqual(step2.manifest.output.sha256, step3.manifest.output.sha256, 'Kit switch must change the image');

  // ---- 4. side by side ----------------------------------------------------------------------
  say('\n-- 4. compose the three PNGs side by side --');
  const pngs = [step1, step2, step3].map(s => PNG.sync.read(s.png));
  const gap = 24, pad = 24;
  const H = pngs[0].height;
  const W = pad * 2 + pngs.reduce((width, img) => width + img.width, 0) + gap * (pngs.length - 1);
  const sheet = new PNG({ width: W, height: H });
  sheet.data.fill(Buffer.from([242, 240, 234, 255]));
  let x = pad;
  for (const img of pngs) {
    assert.equal(img.height, H, 'All demo cards must have the same height');
    PNG.bitblt(img, sheet, 0, 0, img.width, H, x, 0);
    x += img.width + gap;
  }
  const sheetBuf = PNG.sync.write(sheet);
  writeFileSync(join(OUT, 'side-by-side.png'), sheetBuf);
  say(`side-by-side.png ${W}×${H} · sha256 ${sha(sheetBuf)}`);

  // ---- summary ------------------------------------------------------------------------------
  const summary = {
    demo: 'brandstudio-mcp portable demo',
    runAt: new Date().toISOString(),
    node: process.version,
    commands: {
      setup: 'cd brand && npm ci && npx playwright-core install chromium',
      demo: 'node demo/run-demo.mjs',
      cli: 'node cli.mjs render kits/northlight/specimens/linkedin-launch.json --out card.png',
      mcp: 'node mcp-server.mjs   # stdio; or --http --port 8788',
      studio: 'node studio/server.mjs',
    },
    steps: [step1, step2, step3].map((s) => ({ file: s.file, manifest: s.file.replace(/\.png$/, '.manifest.json'), renderId: s.renderId, kit: s.manifest.kit.id, kitSha256: s.manifest.kit.sha256, format: s.manifest.format, size: `${s.manifest.width}x${s.manifest.height}`, briefSha256: s.manifest.briefSha256, outputSha256: s.manifest.output.sha256 })),
    sideBySide: { file: 'side-by-side.png', sha256: sha(sheetBuf), width: W, height: H },
    observations: {
      sameBriefUnderTwoKits: step2.manifest.briefSha256 === step3.manifest.briefSha256,
      differentOutput: step2.manifest.output.sha256 !== step3.manifest.output.sha256,
      kits: [step1.manifest.kit.id, step3.manifest.kit.id],
    },
  };
  writeFileSync(join(OUT, 'demo.json'), JSON.stringify(summary, null, 2) + '\n');
  log.push('\n== summary ==');
  log.push(JSON.stringify(summary.steps, null, 2));
  writeFileSync(join(OUT, 'demo.log'), log.join('\n') + '\n');
  say('\n== done ==');
  for (const s of summary.steps) say(`${s.file}  kit=${s.kit}  renderId=${s.renderId}  sha256=${s.outputSha256.slice(0, 16)}…`);
  say(`side-by-side.png · demo.json · demo.log → demo/output/`);
}

async function saveArtifact(client, r, base) {
  const png = Buffer.from((await client.callTool({ name: 'retrieve_artifact', arguments: { renderId: r.renderId, variant: 'png' } })).content[0].data, 'base64');
  const manifest = JSON.parse((await client.callTool({ name: 'retrieve_artifact', arguments: { renderId: r.renderId, variant: 'manifest' } })).content[0].text);
  assert.equal(sha(png), manifest.output.sha256, `PNG checksum mismatch for ${base}`);
  writeFileSync(join(OUT, `${base}.png`), png);
  writeFileSync(join(OUT, `${base}.manifest.json`), JSON.stringify(manifest, null, 2) + '\n');
  say(`saved demo/output/${base}.png (${manifest.width}x${manifest.height}, kit=${manifest.kit.id}, sha256=${manifest.output.sha256.slice(0, 16)}…) + manifest`);
  return { file: `${base}.png`, renderId: r.renderId, manifest, png };
}

await main();
