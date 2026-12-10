#!/usr/bin/env node
// Brand Studio: a small local editor over the same schema, template and renderer.
//   node studio/server.mjs [--port 4319]   → http://127.0.0.1:4319/
// Loopback only, Host/Origin checked, JSON bodies capped at 32 KiB. No accounts, no persistence
// beyond the 24 h artifact store, no publishing.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../src/paths.mjs';
import { ASSETS } from '../src/registry.mjs';
import { renderHtml } from '../src/template.mjs';
import { validateBrief as validate, LIMITS } from '../src/schema.mjs';
import { CHECK } from '../src/render.mjs';
import { getBrandKit, listTemplates, listAssets, getExample, listExamples, renderCard, retrieveArtifact } from '../src/ops.mjs';

const argv = process.argv.slice(2);
const port = Number(argv[argv.indexOf('--port') + 1] || process.env.PORT || 4319) || 4319;
const HOST = '127.0.0.1';
const INDEX = join(ROOT, 'studio/index.html');
const LOCAL = /^(127\.0\.0\.1|localhost)(:\d+)?$/;

const send = (res, status, body, type = 'application/json; charset=utf-8', extra = {}) => {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...extra });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const readBody = (req) => new Promise((resolve, reject) => {
  let size = 0; const chunks = [];
  req.on('data', (c) => { size += c.length; if (size > LIMITS.requestBytes + 1024) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
  req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  req.on('error', reject);
});
const briefFrom = (text) => { try { return JSON.parse(text).brief; } catch { return undefined; } };

const server = createServer(async (req, res) => {
  if (!LOCAL.test(req.headers.host || '')) return send(res, 403, { error: 'host' });
  if (req.headers.origin && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.origin)) return send(res, 403, { error: 'origin' });
  const url = new URL(req.url, `http://${HOST}`);
  const p = url.pathname;
  try {
    if (req.method === 'GET') {
      if (p === '/') return send(res, 200, readFileSync(INDEX), 'text/html; charset=utf-8', { 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src data:; frame-src 'self' about:; script-src 'self' 'unsafe-inline'" });
      if (p === '/favicon.ico' || p === '/favicon.svg') return send(res, 200, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="6" y="6" width="42" height="42" rx="6" fill="#1a7a6d"/><rect x="52" y="6" width="42" height="42" rx="6" fill="#3d1f47"/><rect x="6" y="52" width="42" height="42" rx="6" fill="#c48a2a"/><path d="M52 94 Q52 52 94 52 L94 94 Z" fill="#d4416b"/></svg>`, 'image/svg+xml');
      if (p === '/check.js') return send(res, 200, `window.BW_CHECK = ${CHECK.toString()};`, 'text/javascript; charset=utf-8');
      if (p === '/api/kit') return send(res, 200, getBrandKit());
      if (p === '/api/templates') return send(res, 200, listTemplates());
      if (p === '/api/assets') return send(res, 200, listAssets().map(({ id, kind, title, roles, rotate }) => ({ id, kind, title, roles, rotate: rotate ?? 0 })));
      if (p === '/api/examples') return send(res, 200, listExamples());
      let m;
      if ((m = /^\/api\/example\/([a-z0-9-]+)$/.exec(p))) { const b = getExample(m[1]); return send(res, b.error ? 404 : 200, b); }
      if ((m = /^\/api\/asset\/([a-z0-9.-]+)\.svg$/.exec(p))) { const a = ASSETS.get(m[1]); return a ? send(res, 200, a.svg(), 'image/svg+xml') : send(res, 404, { error: 'unknown asset' }); }
      if ((m = /^\/api\/artifact\/(r-[0-9a-f]{16})\/(png|manifest|brief)$/.exec(p))) {
        const r = retrieveArtifact(m[1], m[2]);
        if (!r.ok) return send(res, 404, r);
        const disp = m[2] === 'png' && url.searchParams.has('download') ? { 'content-disposition': `attachment; filename="bridge-work-${m[1]}.png"` } : {};
        return send(res, 200, r.data, r.mimeType, disp);
      }
      return send(res, 404, { error: 'not found' });
    }
    if (req.method === 'POST' && (p === '/api/preview' || p === '/api/render')) {
      if (!String(req.headers['content-type'] || '').startsWith('application/json')) return send(res, 415, { error: 'json only' });
      const brief = briefFrom(await readBody(req));
      if (p === '/api/preview') {
        const v = validate(brief);
        return send(res, 200, v.ok ? { ok: true, html: renderHtml(v.brief), diagnostics: v.diagnostics } : { ok: false, diagnostics: v.diagnostics });
      }
      const r = await renderCard(brief);
      return send(res, r.ok ? 200 : 422, r.ok ? { ok: true, renderId: r.renderId, manifest: r.manifest } : { ok: false, stage: r.manifest.stage, diagnostics: r.manifest.diagnostics });
    }
    return send(res, 405, { error: 'method' });
  } catch (e) {
    return send(res, e.status || 500, { error: e.status ? e.message : 'internal error' });
  }
});

server.listen(port, HOST, () => console.error(`Bridge Work Brand Studio on http://${HOST}:${server.address().port}/`));
const stop = () => server.close(() => process.exit(0));
process.on('SIGINT', stop); process.on('SIGTERM', stop);
