#!/usr/bin/env node
// Brand Studio MCP: a thin adapter over src/ops.mjs (same core as the CLI and studio).
//
//   node mcp-server.mjs [--kit <id>]                  stdio
//   node mcp-server.mjs [--kit <id>] --http [--port 8788]   Streamable HTTP on http://127.0.0.1:8788/mcp only
//
// The kit is bound per server (startup --kit / BW_KIT / kits/default, then select_kit) and every
// render manifest records it, so a render cannot accidentally inherit another brand's identity.
//
// Tools: list_kits, get_brand_kit, select_kit, validate_kit, preview_kit, list_templates,
// list_assets, get_example, validate_brief, render_card, retrieve_artifact.
// Renders are also resources: bw-brand://renders/{renderId}/{variant}.
// Briefs are JSON objects only (never paths or URLs). Retrieval is by generated renderId plus an
// enumerated variant. Rendering is not publishing: nothing here posts or deploys anything.
import { createServer } from 'node:http';
import { McpServer, ResourceTemplate, createMcpHandler } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { toNodeHandler, localhostHostValidation, localhostOriginValidation } from '@modelcontextprotocol/node';
import * as z from 'zod/v4';
import * as ops from './src/ops.mjs';
import { RENDERER_VERSION } from './src/render.mjs';
import { RENDER_ID, VARIANTS } from './src/store.mjs';

const uriOf = (id, variant) => `bw-brand://renders/${id}/${variant}`;
const json = (o) => [{ type: 'text', text: JSON.stringify(o, null, 2) }];
const ok = (o) => ({ content: json(o), structuredContent: o });
const BriefArg = z.record(z.string(), z.unknown()).describe('A creative brief object (schemaVersion "bw.brief/1"). Start from get_example and change only the text and asset ids. Typed text only: no HTML, CSS, URLs or file paths. The brand comes from the selected kit, not from the brief.');
const Variant = z.enum(Object.keys(VARIANTS));
const KIT_ID_RE = /^[a-z0-9][a-z0-9-]{1,32}$/;

function build(state) {
  const active = () => state.kit;
  const server = new McpServer({ name: 'brandstudio-mcp', version: RENDERER_VERSION }, {
    instructions: 'Creates on-brand social cards (LinkedIn feed 1080×1350, LinkedIn link card 1200×627, square 1200×1200) from the selected brand kit. ' +
      'You choose the message; the brand owns layout, type and colour. Flow: list_kits → select_kit → get_example → edit kicker/headline/subhead/footer/alt and asset ids (from list_assets) → validate_brief until ok → render_card → read the resource link or retrieve_artifact to look at the PNG. ' +
      'Fix diagnostics by shortening text; nothing is ever truncated. Mark unapproved facts with "sample": true. Onboarding a new brand is a local CLI action (node cli.mjs kit init/validate/preview); preview_kit renders a kit\'s specimen sheet for approval. Rendering is not publishing; a human approves and posts.',
  });

  server.registerTool('list_kits', { title: 'Brand kits', description: 'All registered brand kits with readiness. The bundled demo kit works from a clean clone; reference kits may need their licensed assets supplied.', annotations: { readOnlyHint: true } },
    async () => ok({ kits: await ops.listKits(), activeKit: active().id }));

  server.registerTool('get_brand_kit', { title: 'Active brand kit', description: 'The selected kit: colours, fonts with hashes and licenses, logo, wordmark, grammar, versions, formats and all limits.', annotations: { readOnlyHint: true } },
    async () => ok(ops.getBrandKit(active())));

  server.registerTool('select_kit', {
    title: 'Select brand kit', description: 'Binds this server to a kit. Refuses kits whose pack does not validate (e.g. missing licensed fonts). Every subsequent render is stamped with the selected kit in its manifest.',
    inputSchema: z.object({ kitId: z.string().regex(KIT_ID_RE) }),
    annotations: { readOnlyHint: false },
  }, async ({ kitId }) => {
    const k = await ops.getKit(kitId);
    if (!k.manifest) return { isError: true, ...ok({ ok: false, diagnostics: k.diagnostics }) };
    if (!k.ready) return { isError: true, ...ok({ ok: false, kitId, diagnostics: [...k.diagnostics, { code: 'kit-not-ready', path: '', severity: 'error', message: `Kit "${kitId}" is not ready; selection refused. Run \`node cli.mjs kit validate ${kitId}\` locally for details.` }] }) };
    state.kit = k;
    return ok({ ok: true, activeKit: k.id, name: k.manifest.name, kitSha256: k.sha256 });
  });

  server.registerTool('validate_kit', { title: 'Validate kit pack', description: 'Validates a registered kit (manifest, font hashes, licenses, assets, specimens) without selecting it. Read-only.', annotations: { readOnlyHint: true } },
    async () => {
      const out = {};
      for (const id of ops.listKitIds()) out[id] = await ops.validateKitPack(id);
      return ok(out);
    });

  server.registerTool('preview_kit', {
    title: 'Preview kit specimen sheet', description: 'Renders every specimen of a kit into one side-by-side PNG (editor approval sheet). Returns a renderId; retrieve the PNG via retrieve_artifact.',
    inputSchema: z.object({ kitId: z.string().regex(KIT_ID_RE).optional(), scale: z.union([z.literal(1), z.literal(2)]).optional() }),
    annotations: { readOnlyHint: false },
  }, async ({ kitId, scale }) => {
    const k = kitId ? await ops.getKit(kitId) : active();
    if (!k.manifest) return { isError: true, ...ok({ ok: false, diagnostics: k.diagnostics }) };
    const r = await ops.previewKit(k, { scale: scale ?? 1 });
    if (!r.ok) return { isError: true, ...ok({ ok: false, stage: r.manifest.stage, diagnostics: r.manifest.diagnostics }) };
    const m = r.manifest;
    return {
      structuredContent: { ok: true, kit: k.id, renderId: r.renderId, width: m.width, height: m.height, specimens: m.items.map((i) => i.name), uris: { png: uriOf(r.renderId, 'png'), manifest: uriOf(r.renderId, 'manifest') } },
      content: [
        ...json({ ok: true, kit: k.id, renderId: r.renderId, specimens: m.items.map((i) => i.name) }),
        { type: 'resource_link', uri: uriOf(r.renderId, 'png'), name: 'specimen-sheet.png', title: `Specimen sheet · ${k.manifest.name}`, mimeType: 'image/png', size: m.output.bytes },
      ],
    };
  });

  server.registerTool('list_templates', { title: 'Templates', description: 'Available card templates with formats, slots and provenance.', annotations: { readOnlyHint: true } },
    async () => ok({ templates: ops.listTemplates(), activeKit: active().id }));

  server.registerTool('list_assets', {
    title: 'Assets', description: 'The active kit\'s asset allowlist with roles (hero/corner), provenance and hashes.',
    inputSchema: z.object({ kind: z.enum(['pixel', 'pictogram', 'svg']).optional() }), annotations: { readOnlyHint: true },
  }, async ({ kind }) => { const assets = ops.listAssets(active(), kind).map(({ id, kind, title, roles, category }) => ({ id, kind, title, roles, ...(category ? { category } : {}) })); return ok({ kit: active().id, count: assets.length, assets }); });

  server.registerTool('get_example', {
    title: 'Example brief', description: 'A complete valid brief from the active kit. Omit name for the first one.',
    inputSchema: z.object({ name: z.string().optional() }), annotations: { readOnlyHint: true },
  }, async ({ name }) => ok({ kit: active().id, brief: ops.getExample(active(), name) }));

  server.registerTool('validate_brief', {
    title: 'Validate brief', description: 'Checks a brief against the schema, limits and the active kit\'s template/theme/asset allowlist. Returns diagnostics with code, path and message. Layout overflow is reported by render_card.',
    inputSchema: z.object({ brief: BriefArg }), annotations: { readOnlyHint: true },
  }, async ({ brief }) => ok(ops.validateBriefOp(active(), brief)));

  server.registerTool('render_card', {
    title: 'Render card', description: 'Validates and renders a brief under the selected kit to PNG in headless Chromium (scale 2 by default). Returns renderId, manifest summary and resource links. Results expire after 24 h.',
    inputSchema: z.object({ brief: BriefArg, scale: z.union([z.literal(1), z.literal(2)]).optional() }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async ({ brief, scale }) => {
    const r = await ops.renderCard(active(), brief, { scale });
    if (!r.ok) { const o = { ok: false, kit: r.manifest.kit?.id, stage: r.manifest.stage, diagnostics: r.manifest.diagnostics }; return { isError: true, ...ok(o) }; }
    const m = r.manifest;
    const summary = { ok: true, kit: m.kit.id, renderId: r.renderId, width: m.width, height: m.height, format: m.format, alt: m.alt, sample: m.sample, expiresAt: m.expiresAt, outputSha256: m.output.sha256, diagnostics: m.diagnostics, uris: Object.fromEntries(Object.keys(VARIANTS).map((v) => [v, uriOf(r.renderId, v)])) };
    return {
      structuredContent: summary,
      content: [
        ...json(summary),
        { type: 'resource_link', uri: uriOf(r.renderId, 'png'), name: 'card.png', title: `${m.format} card · ${m.kit.name}`, mimeType: 'image/png', size: m.output.bytes },
        { type: 'resource_link', uri: uriOf(r.renderId, 'manifest'), name: 'manifest.json', mimeType: 'application/json' },
      ],
    };
  });

  server.registerTool('retrieve_artifact', {
    title: 'Retrieve artifact', description: 'Returns a rendered PNG (as an image), its manifest or its brief by renderId and variant.',
    inputSchema: z.object({ renderId: z.string().regex(RENDER_ID), variant: Variant.optional() }), annotations: { readOnlyHint: true },
  }, async ({ renderId, variant = 'png' }) => {
    const r = ops.retrieveArtifact(renderId, variant);
    if (!r.ok) return { isError: true, content: [{ type: 'text', text: r.message }] };
    return r.mimeType === 'image/png'
      ? { content: [{ type: 'image', data: r.data.toString('base64'), mimeType: 'image/png' }, { type: 'text', text: JSON.stringify({ renderId, variant }) }] }
      : { content: [{ type: 'text', text: r.data.toString('utf8') }] };
  });

  server.registerResource('render-artifact', new ResourceTemplate('bw-brand://renders/{renderId}/{variant}', {
    list: async () => ({ resources: ops.getStore().list().flatMap((e) => Object.keys(VARIANTS).map((v) => ({ uri: uriOf(e.renderId, v), name: `${e.renderId} ${v}`, mimeType: VARIANTS[v].mimeType }))) }),
  }), { title: 'Rendered cards', description: 'PNGs, manifests and briefs produced by render_card / preview_kit (24 h).' }, async (uri, { renderId, variant }) => {
    const r = ops.retrieveArtifact(String(renderId), String(variant));
    if (!r.ok) throw new Error(`Unknown artifact ${uri.href}`);
    return { contents: [r.mimeType === 'image/png' ? { uri: uri.href, mimeType: r.mimeType, blob: r.data.toString('base64') } : { uri: uri.href, mimeType: r.mimeType, text: r.data.toString('utf8') }] };
  });

  return server;
}

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const state = { kit: null };
state.kit = await ops.getKit(await ops.resolveKitId(opt('--kit')));

if (argv.includes('--http')) {
  const port = Number(opt('--port') || process.env.PORT || 8788);
  const host = '127.0.0.1'; // loopback only; remote exposure (e.g. Tailscale) is deliberately not configurable here
  const handler = toNodeHandler(createMcpHandler(() => build(state)));
  const validateHost = localhostHostValidation(), validateOrigin = localhostOriginValidation();
  const http = createServer((req, res) => {
    if (!validateHost(req, res) || !validateOrigin(req, res)) return;
    if (new URL(req.url, 'http://x').pathname !== '/mcp') { res.writeHead(404).end(); return; }
    void handler(req, res);
  });
  http.listen(port, host, () => console.error(`brandstudio MCP (Streamable HTTP, kit ${state.kit.id}) on http://${host}:${http.address().port}/mcp · artifacts in ${ops.getStore().root}`));
  const stop = () => http.close(() => process.exit(0));
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
} else {
  const handle = serveStdio(() => build(state));
  console.error(`brandstudio MCP (stdio, kit ${state.kit.id}) ready · artifacts in ${ops.getStore().root}`);
  process.on('SIGINT', () => { void handle.close(); });
}
