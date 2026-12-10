#!/usr/bin/env node
// bw-brand: CLI over the shared operations.
//
//   node cli.mjs kit                         brand kit, versions and limits (JSON)
//   node cli.mjs templates | assets [kind]   registry listings
//   node cli.mjs example [name]              print an example brief (no name: list names)
//   node cli.mjs validate <brief.json|->     diagnostics; exit 1 when invalid
//   node cli.mjs render <brief.json|-> [--out card.png] [--scale 1|2]
//                                            render; writes PNG + <out>.manifest.json when --out
//                                            is given, otherwise stores it and prints the renderId
//   node cli.mjs retrieve <renderId> [png|manifest|brief] --out <file>
import { readFileSync, writeFileSync } from 'node:fs';
import { renderBrief } from './src/render.mjs';
import { getBrandKit, listTemplates, listAssets, getExample, listExamples, validateBrief, renderCard, retrieveArtifact } from './src/ops.mjs';

const [cmd, ...rest] = process.argv.slice(2);
const flag = (k) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : undefined; };
const positional = rest.filter((a, i) => !a.startsWith('--') && !(i > 0 && rest[i - 1].startsWith('--')));
const print = (o) => process.stdout.write(JSON.stringify(o, null, 2) + '\n');
const readBrief = (src) => (src === '-' ? readFileSync(0, 'utf8') : readFileSync(src, 'utf8'));
const fail = (msg) => { process.stderr.write(msg + '\n'); process.exit(2); };

switch (cmd) {
  case 'kit': print(getBrandKit()); break;
  case 'templates': print(listTemplates()); break;
  case 'assets': print(listAssets(positional[0])); break;
  case 'example': print(positional[0] ? getExample(positional[0]) : listExamples()); break;
  case 'validate': {
    if (!positional[0]) fail('usage: validate <brief.json|->');
    const v = validateBrief(readBrief(positional[0]));
    print(v); process.exit(v.ok ? 0 : 1);
  }
  case 'render': {
    if (!positional[0]) fail('usage: render <brief.json|-> [--out card.png] [--scale 1|2]');
    const scale = flag('--scale') ? Number(flag('--scale')) : undefined;
    const out = flag('--out');
    const text = readBrief(positional[0]);
    if (out) {
      const r = await renderBrief(text, { scale });
      if (!r.ok) { print(r.manifest); process.exit(1); }
      writeFileSync(out, r.png);
      writeFileSync(out.replace(/\.png$/, '') + '.manifest.json', JSON.stringify({ ...r.manifest, createdAt: new Date().toISOString() }, null, 2));
      process.stderr.write(`Rendered ${r.manifest.width}×${r.manifest.height} → ${out}\n`);
      print({ ok: true, file: out, sha256: r.manifest.output.sha256, diagnostics: r.manifest.diagnostics });
    } else {
      const r = await renderCard(text, { scale });
      print(r.ok ? { ok: true, renderId: r.renderId, width: r.manifest.width, height: r.manifest.height, expiresAt: r.manifest.expiresAt, diagnostics: r.manifest.diagnostics } : r.manifest);
      process.exit(r.ok ? 0 : 1);
    }
    break;
  }
  case 'retrieve': {
    const [id, variant = 'png'] = positional; const out = flag('--out');
    if (!id || !out) fail('usage: retrieve <renderId> [png|manifest|brief] --out <file>');
    const r = retrieveArtifact(id, variant);
    if (!r.ok) { print(r); process.exit(1); }
    writeFileSync(out, r.data); print({ ok: true, file: out, mimeType: r.mimeType, bytes: r.data.length });
    break;
  }
  default:
    process.stdout.write(readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n') + '\n');
    process.exit(cmd ? 2 : 0);
}
