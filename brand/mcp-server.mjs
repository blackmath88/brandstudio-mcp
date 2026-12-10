#!/usr/bin/env node
// Bridge Work Brand MCP: a thin adapter over src/ops.mjs (same core as the CLI and studio).
//
//   node mcp-server.mjs                       stdio
//   node mcp-server.mjs --http [--port 8788]  Streamable HTTP on http://127.0.0.1:8788/mcp only
//
// Tools: get_brand_kit, list_templates, list_assets, get_example, validate_brief, render_card,
// retrieve_artifact. Renders are also resources: bw-brand://renders/{renderId}/{variant}.
// Briefs are JSON objects only (never paths or URLs). Retrieval is by generated renderId plus an
// enumerated variant. Rendering is not publishing: nothing here posts or deploys anything.
import { createServer } from 'node:http';
import { McpServer, ResourceTemplate, createMcpHandler } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { toNodeHandler, localhostHostValidation, localhostOriginValidation } from '@modelcontextprotocol/node';
import * as z from 'zod/v4';
import { getBrandKit, listTemplates, listAssets, getExample, listExamples, validateBrief, renderCard, retrieveArtifact, getStore } from './src/ops.mjs';
import { RENDERER_VERSION } from './src/render.mjs';
import { RENDER_ID, VARIANTS } from './src/store.mjs';

const uriOf = (id, variant) => `bw-brand://renders/${id}/${variant}`;
const json = (o) => [{ type: 'text', text: JSON.stringify(o, null, 2) }];
const ok = (o) => ({ content: json(o), structuredContent: o });
const BriefArg = z.record(z.string(), z.unknown()).describe('A creative brief object (schemaVersion "bw.brief/1"). Start from get_example and change only the text and asset ids. Typed text only: no HTML, CSS, URLs or file paths.');
const Variant = z.enum(Object.keys(VARIANTS));

function build() {
  const server = new McpServer({ name: 'bridge-work-brand', version: RENDERER_VERSION }, {
    instructions: 'Creates on-brand bridge-work.ai social cards (LinkedIn feed 1080×1350 or link card 1200×627). ' +
      'You choose the message; the brand owns layout, type and colour. Flow: get_example → edit kicker/headline/subhead/footer/alt and asset ids (from list_assets) → validate_brief until ok → render_card → read the resource link or retrieve_artifact to look at the PNG. ' +
      'Fix diagnostics by shortening text; nothing is ever truncated. Mark unapproved facts with "sample": true. Rendering is not publishing; a human approves and posts.',
  });

  server.registerTool('get_brand_kit', { title: 'Brand kit', description: 'Colours (canonical and approved editorial extensions), fonts with hashes, logo, grammar rules, versions, formats and all limits.', annotations: { readOnlyHint: true } },
    async () => ok(getBrandKit()));

  server.registerTool('list_templates', { title: 'Templates', description: 'Available card templates with formats, slots and provenance.', annotations: { readOnlyHint: true } },
    async () => ok({ templates: listTemplates() }));

  server.registerTool('list_assets', {
    title: 'Assets', description: 'The asset allowlist: the essay\'s pixel characters (kind "pixel") and canonical pictograms (kind "pictogram"), with roles (hero/corner), provenance and hashes.',
    inputSchema: z.object({ kind: z.enum(['pixel', 'pictogram']).optional() }), annotations: { readOnlyHint: true },
  }, async ({ kind }) => { const assets = listAssets(kind).map(({ id, kind, title, roles, category }) => ({ id, kind, title, roles, ...(category ? { category } : {}) })); return ok({ count: assets.length, assets }); });

  server.registerTool('get_example', {
    title: 'Example brief', description: `A complete valid brief. Names: ${listExamples().join(', ')}.`,
    inputSchema: z.object({ name: z.enum(listExamples()).optional() }), annotations: { readOnlyHint: true },
  }, async ({ name }) => ok({ brief: getExample(name) }));

  server.registerTool('validate_brief', {
    title: 'Validate brief', description: 'Checks a brief against the schema, limits and asset allowlist. Returns diagnostics with code, path and message. Layout overflow is reported by render_card.',
    inputSchema: z.object({ brief: BriefArg }), annotations: { readOnlyHint: true },
  }, async ({ brief }) => ok(validateBrief(brief)));

  server.registerTool('render_card', {
    title: 'Render card', description: 'Validates and renders a brief to PNG in headless Chromium (scale 2 by default). Returns renderId, manifest summary and resource links. Results expire after 24 h.',
    inputSchema: z.object({ brief: BriefArg, scale: z.union([z.literal(1), z.literal(2)]).optional() }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async ({ brief, scale }) => {
    const r = await renderCard(brief, { scale });
    if (!r.ok) { const o = { ok: false, stage: r.manifest.stage, diagnostics: r.manifest.diagnostics }; return { isError: true, ...ok(o) }; }
    const m = r.manifest;
    const summary = { ok: true, renderId: r.renderId, width: m.width, height: m.height, format: m.format, alt: m.alt, sample: m.sample, expiresAt: m.expiresAt, outputSha256: m.output.sha256, diagnostics: m.diagnostics, uris: Object.fromEntries(Object.keys(VARIANTS).map((v) => [v, uriOf(r.renderId, v)])) };
    return {
      structuredContent: summary,
      content: [
        ...json(summary),
        { type: 'resource_link', uri: uriOf(r.renderId, 'png'), name: 'card.png', title: `${m.format} card`, mimeType: 'image/png', size: m.output.bytes },
        { type: 'resource_link', uri: uriOf(r.renderId, 'manifest'), name: 'manifest.json', mimeType: 'application/json' },
      ],
    };
  });

  server.registerTool('retrieve_artifact', {
    title: 'Retrieve artifact', description: 'Returns a rendered PNG (as an image), its manifest or its brief by renderId and variant.',
    inputSchema: z.object({ renderId: z.string().regex(RENDER_ID), variant: Variant.optional() }), annotations: { readOnlyHint: true },
  }, async ({ renderId, variant = 'png' }) => {
    const r = retrieveArtifact(renderId, variant);
    if (!r.ok) return { isError: true, content: [{ type: 'text', text: r.message }] };
    return r.mimeType === 'image/png'
      ? { content: [{ type: 'image', data: r.data.toString('base64'), mimeType: 'image/png' }, { type: 'text', text: JSON.stringify({ renderId, variant }) }] }
      : { content: [{ type: 'text', text: r.data.toString('utf8') }] };
  });

  server.registerResource('render-artifact', new ResourceTemplate('bw-brand://renders/{renderId}/{variant}', {
    list: async () => ({ resources: getStore().list().flatMap((e) => Object.keys(VARIANTS).map((v) => ({ uri: uriOf(e.renderId, v), name: `${e.renderId} ${v}`, mimeType: VARIANTS[v].mimeType }))) }),
  }), { title: 'Rendered cards', description: 'PNGs, manifests and briefs produced by render_card (24 h).' }, async (uri, { renderId, variant }) => {
    const r = retrieveArtifact(String(renderId), String(variant));
    if (!r.ok) throw new Error(`Unknown artifact ${uri.href}`);
    return { contents: [r.mimeType === 'image/png' ? { uri: uri.href, mimeType: r.mimeType, blob: r.data.toString('base64') } : { uri: uri.href, mimeType: r.mimeType, text: r.data.toString('utf8') }] };
  });

  return server;
}

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };

if (argv.includes('--http')) {
  const port = Number(opt('--port') || process.env.PORT || 8788);
  const host = '127.0.0.1'; // loopback only; remote exposure (e.g. Tailscale) is deliberately not configurable here
  const handler = toNodeHandler(createMcpHandler(() => build()));
  const validateHost = localhostHostValidation(), validateOrigin = localhostOriginValidation();
  const http = createServer((req, res) => {
    if (!validateHost(req, res) || !validateOrigin(req, res)) return;
    if (new URL(req.url, 'http://x').pathname !== '/mcp') { res.writeHead(404).end(); return; }
    void handler(req, res);
  });
  http.listen(port, host, () => console.error(`bridge-work-brand MCP (Streamable HTTP) on http://${host}:${http.address().port}/mcp · artifacts in ${getStore().root}`));
  const stop = () => http.close(() => process.exit(0));
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
} else {
  const handle = serveStdio(() => build());
  console.error(`bridge-work-brand MCP (stdio) ready · artifacts in ${getStore().root}`);
  process.on('SIGINT', () => { void handle.close(); });
}
