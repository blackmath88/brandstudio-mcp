#!/usr/bin/env node
// bw-brand: CLI over the shared operations. The brand is bound per invocation, never per brief.
//
//   node cli.mjs [--kit <id>] kit list | show <id> | validate <id|dir>
//   node cli.mjs [--kit <id>] kit init --from <folder> --id <id> [--name "Name"] [--force]
//   node cli.mjs [--kit <id>] kit preview <id> [--out sheet.png] [--scale 1|2]
//   node cli.mjs [--kit <id>] kit select <id>          remember the kit (brand/.active-kit)
//   node cli.mjs [--kit <id>] templates | assets [kind] | example [name]   registry listings (active kit)
//   node cli.mjs [--kit <id>] validate <brief.json|->   diagnostics; exit 1 when invalid
//   node cli.mjs [--kit <id>] render <brief.json|-> [--out card.png] [--scale 1|2]
//                                            render; writes PNG + <out>.manifest.json when --out
//                                            is given, otherwise stores it and prints the renderId
//   node cli.mjs [--kit <id>] retrieve <renderId> [png|manifest|brief] --out <file>
import { readFileSync, writeFileSync } from 'node:fs';
import { renderBrief } from './src/render.mjs';
import * as ops from './src/ops.mjs';
import { ACTIVE_KIT_FILE } from './src/paths.mjs';

const args = process.argv.slice(2);
const kitFlag = () => { const i = args.indexOf('--kit'); return i >= 0 ? args[i + 1] : undefined; };
const rest = args.filter((a, i) => a !== '--kit' && !(i > 0 && args[i - 1] === '--kit'));
const [cmd, ...r] = rest;
const flag = (k) => { const i = r.indexOf(k); return i >= 0 ? r[i + 1] : undefined; };
const positional = r.filter((a, i) => !a.startsWith('--') && !(i > 0 && r[i - 1].startsWith('--')));
const print = (o) => process.stdout.write(JSON.stringify(o, null, 2) + '\n');
const readBrief = (src) => (src === '-' ? readFileSync(0, 'utf8') : readFileSync(src, 'utf8'));
const fail = (msg) => { process.stderr.write(msg + '\n'); process.exit(2); };

const kit = async () => ops.getKit(await ops.resolveKitId(kitFlag()));

switch (cmd) {
  case 'kit': {
    const sub = positional[0];
    if (sub === 'list') { print(await ops.listKits()); break; }
    if (sub === 'show') {
      if (!positional[1]) fail('usage: kit show <id>');
      print(ops.getBrandKit(await ops.getKit(positional[1]))); break;
    }
    if (sub === 'validate') {
      if (!positional[1]) fail('usage: kit validate <id|dir>');
      const v = await ops.validateKitPack(positional[1]);
      print(v); process.exit(v.ok ? 0 : 1);
    }
    if (sub === 'init') {
      const from = flag('--from'), id = flag('--id'), name = flag('--name'), force = r.includes('--force');
      if (!from || !id) fail('usage: kit init --from <folder> --id <id> [--name "Name"] [--force]');
      const v = await ops.initKit({ from, id, name, force });
      print({ ok: v.ok, id: v.id, dir: v.dir, diagnostics: v.diagnostics });
      process.exit(v.ok ? 0 : 1);
    }
    if (sub === 'preview') {
      if (!positional[1]) fail('usage: kit preview <id> [--out sheet.png] [--scale 1|2]');
      const k = await ops.getKit(positional[1]);
      const scale = flag('--scale') ? Number(flag('--scale')) : 1;
      const out = flag('--out');
      if (out) {
        const { renderSpecimenSheet } = await import('./src/sheet.mjs');
        const r = await renderSpecimenSheet(k, { scale });
        if (!r.ok) { print(r.manifest); process.exit(1); }
        writeFileSync(out, r.png);
        writeFileSync(out.replace(/\.png$/, '') + '.manifest.json', JSON.stringify({ ...r.manifest, createdAt: new Date().toISOString() }, null, 2));
        process.stderr.write(`Specimen sheet ${r.manifest.width}×${r.manifest.height} → ${out}\n`);
        print({ ok: true, file: out, kit: k.id, specimens: r.manifest.items.map((i) => i.name), sha256: r.manifest.output.sha256 });
      } else {
        const r = await ops.previewKit(k, { scale });
        print(r.ok ? { ok: true, renderId: r.renderId, width: r.manifest.width, height: r.manifest.height, specimens: r.manifest.items.map((i) => i.name) } : r.manifest);
        process.exit(r.ok ? 0 : 1);
      }
      break;
    }
    if (sub === 'select') {
      if (!positional[1]) fail('usage: kit select <id>');
      const k = await ops.getKit(positional[1]);
      if (!k.manifest) fail(`Unknown kit "${positional[1]}".`);
      if (!k.ready) { print({ ok: false, diagnostics: k.diagnostics }); fail(`Kit "${positional[1]}" is not ready; not selected.`); }
      writeFileSync(ACTIVE_KIT_FILE, k.id + '\n');
      print({ ok: true, activeKit: k.id, name: k.manifest.name });
      break;
    }
    fail('usage: kit list | show <id> | validate <id|dir> | init --from <dir> --id <id> | preview <id> | select <id>');
  }
  case 'templates': print(ops.listTemplates()); break;
  case 'assets': print(ops.listAssets(await kit(), positional[0])); break;
  case 'example': print(ops.getExample(await kit(), positional[0])); break;
  case 'validate': {
    if (!positional[0]) fail('usage: validate <brief.json|->');
    const v = ops.validateBriefOp(await kit(), readBrief(positional[0]));
    print(v); process.exit(v.ok ? 0 : 1);
  }
  case 'render': {
    if (!positional[0]) fail('usage: render <brief.json|-> [--out card.png] [--scale 1|2]');
    const scale = flag('--scale') ? Number(flag('--scale')) : undefined;
    const out = flag('--out');
    const text = readBrief(positional[0]);
    const k = await kit();
    if (out) {
      const r = await renderBrief(text, { kit: k, scale });
      if (!r.ok) { print(r.manifest); process.exit(1); }
      writeFileSync(out, r.png);
      writeFileSync(out.replace(/\.png$/, '') + '.manifest.json', JSON.stringify({ ...r.manifest, createdAt: new Date().toISOString() }, null, 2));
      process.stderr.write(`Rendered ${r.manifest.width}×${r.manifest.height} (kit ${r.manifest.kit.id}) → ${out}\n`);
      print({ ok: true, file: out, kit: r.manifest.kit.id, sha256: r.manifest.output.sha256, diagnostics: r.manifest.diagnostics });
    } else {
      const r = await ops.renderCard(k, text, { scale });
      print(r.ok ? { ok: true, renderId: r.renderId, kit: r.manifest.kit.id, width: r.manifest.width, height: r.manifest.height, expiresAt: r.manifest.expiresAt, diagnostics: r.manifest.diagnostics } : r.manifest);
      process.exit(r.ok ? 0 : 1);
    }
    break;
  }
  case 'retrieve': {
    const [id, variant = 'png'] = positional; const out = flag('--out');
    if (!id || !out) fail('usage: retrieve <renderId> [png|manifest|brief] --out <file>');
    const r = ops.retrieveArtifact(id, variant);
    if (!r.ok) { print(r); process.exit(1); }
    writeFileSync(out, r.data); print({ ok: true, file: out, mimeType: r.mimeType, bytes: r.data.length });
    break;
  }
  default:
    process.stdout.write(readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n') + '\n');
    process.exit(cmd ? 2 : 0);
}
