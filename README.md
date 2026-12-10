# Brand Studio MCP

Give an assistant a brief and an approved visual identity. It returns a branded PNG, alt text and a render manifest. The same renderer serves the MCP server, the CLI and the browser studio — and the brand comes from a **versioned kit**, bound per server, never from the brief.

A clean clone runs end to end with **no licensed inputs**: the default kit is a fictional brand (`northlight`) whose fonts (SIL OFL 1.1) and artwork are bundled and redistributable. The original **bridge·work** kit is preserved as a reference kit (`kits/bridge-work`); it becomes renderable when its five licensed WOFF2 files are supplied (see below).

## Quickstart from a clean clone

Requires Node 22.18 or later.

```sh
git clone https://github.com/blackmath88/brandstudio-mcp.git && cd brandstudio-mcp/brand
npm ci
npx playwright-core install chromium   # one-time; the pinned Chromium build 1243
npm test                                # unit checks (incl. real renders)
npm run test:e2e                        # MCP (stdio + HTTP) and studio checks
```

## The demo (show this to David)

Exact commands, from `brand/`:

```sh
node demo/run-demo.mjs
```

What happens, through a real MCP client (`@modelcontextprotocol/client` over stdio):

1. **Onboarding**: the second brand `harborline` is registered from the bundled starter pack with the same `kit init` the CLI uses, and its pack is validated before registration.
2. **LinkedIn card**: `get_example("linkedin-launch")` → `validate_brief` → `render_card` (portrait 1080×1350, kit `northlight`) → saved as `demo/output/01-linkedin-card.png` + `01-linkedin-card.manifest.json`.
3. **Revised copy**: the brief's kicker/headline/subhead/footer/alt are edited (same assets) and rendered again → `demo/output/02-revised-copy.png` + manifest.
4. **Second brand**: `select_kit("harborline")` on the same server, then the **same revised brief** is rendered again → `demo/output/03-second-brand.png` + manifest. The manifest proves it: identical `briefSha256`, different `kit.id` and `output.sha256`.
5. The three PNGs are composed **side by side** into `demo/output/side-by-side.png`; `demo.json` records renderIds, kits, hashes and the commands; `demo.log` is the full transcript; `checks.log` is the test output.

![side-by-side demo](brand/demo/output/side-by-side.png)

Equivalent manual walkthrough:

```sh
node cli.mjs example linkedin-launch > brief.json        # edit brief.json
node cli.mjs validate brief.json
node cli.mjs render brief.json --out card.png --scale 1   # PNG + card.manifest.json
node cli.mjs --kit harborline render brief.json --out card2.png --scale 1   # same brief, second brand
node cli.mjs kit preview northlight --out sheet.png       # specimen sheet for editor approval
```

## CLI

```
node cli.mjs [--kit <id>] kit list | show <id> | validate <id|dir>
node cli.mjs [--kit <id>] kit init --from <folder> --id <id> [--name "Name"] [--force]
node cli.mjs [--kit <id>] kit preview <id> [--out sheet.png] [--scale 1|2]
node cli.mjs [--kit <id>] kit select <id>          # remembers the kit in brand/.active-kit
node cli.mjs [--kit <id>] templates | assets [kind] | example [name]
node cli.mjs [--kit <id>] validate <brief.json|->
node cli.mjs [--kit <id>] render <brief.json|-> [--out card.png] [--scale 1|2]
node cli.mjs [--kit <id>] retrieve <renderId> [png|manifest|brief] --out <file>
```

Kit resolution: `--kit` flag → `BW_KIT` env → `brand/.active-kit` (`kit select`) → `kits/default` → first ready kit.

## MCP server

```sh
node mcp-server.mjs                      # stdio (configure this in your MCP host)
node mcp-server.mjs --http --port 8788   # Streamable HTTP on http://127.0.0.1:8788/mcp (loopback only)
node mcp-server.mjs --kit harborline     # bind a kit at startup
```

Tools: `list_kits`, `get_brand_kit`, `select_kit`, `validate_kit`, `preview_kit`, `list_templates`, `list_assets`, `get_example`, `validate_brief`, `render_card`, `retrieve_artifact`. Renders are also resources `bw-brand://renders/{renderId}/{variant}` and expire after 24 h.

The kit is **bound per server** (`--kit` at startup, then `select_kit`), and every render manifest records `kit: { id, name, version, sha256 }`, so a render can never accidentally inherit another company's identity. `select_kit` refuses kits whose pack does not validate (e.g. missing licensed fonts) and returns the diagnostics. Briefs are JSON objects only — never paths or URLs; asset ids must come from the active kit's allowlist; text is escaped, overflow is diagnosed, never truncated. Rendering is not publishing: nothing here posts or deploys anything.

## Studio

```sh
node studio/server.mjs    # http://127.0.0.1:4319/ — pick a kit, edit, live layout checks, export
```

Loopback only, Host/Origin checked. Same schema, template and renderer as CLI/MCP.

## Kits

```
brand/kits/<id>/
  kit.json          # versioned manifest: format "brandstudio/kit", id, name, wordmark, logo.markSvg,
                    # colors.canonical + colors.surface, themes, fonts (bundled files or external
                    # repo-root paths, with license + sha256), assets (module or dir), grammar,
                    # provenance, notices
  assets.mjs        # OR assets/ directory with hero/ + corner/ SVG files
  fonts/            # bundled fonts (+ license)
  specimens/        # example briefs (used by get_example and preview_kit)
```

- `kits/default` names the default kit (`northlight`).
- **northlight** — fictional demo brand, bundled OFL fonts (Space Grotesk, Space Mono) and original pictograms; notices in `kits/northlight/NOTICE.md` + `fonts/OFL.txt`. Ready from a clean clone.
- **bridge-work** — reference kit ported from [bridge·work Brand Studio](https://github.com/blackmath88/bridge-work-website/tree/59ac7a4/brand) (editorial card, portrait/landscape specimens, canon pictograms and pixel art). Its five font binaries are licensed and **not bundled**: to enable rendering, copy them from your `bridge-work-website` checkout at revision `59ac7a4` into `public/fonts/` at the repository root (gitignored). Until then the kit lists as `missing-assets` with exact `missing-font` diagnostics and renders are refused at stage `kit` — the clean clone keeps working on the demo kit. The vendored canon files at the repo root are hash-checked against the pinned design-system revision by `npm test`.

### Bring your own brand

```sh
node cli.mjs kit init --from examples/byob-starter --id mybrand   # scaffold + copy + hash + validate
node cli.mjs kit validate mybrand                                 # re-check a pack (fonts, licenses, assets, specimens)
node cli.mjs kit preview mybrand --out sheet.png                  # specimen sheet for editor approval
node cli.mjs kit select mybrand                                   # use it (or --kit mybrand / BW_KIT=mybrand)
```

The source folder must be authorised for redistribution and follow this layout (`examples/byob-starter` is a working example):

```
<folder>/LICENSE|NOTICE*     # required
<folder>/kit.json            # optional overrides + font declarations (family, weights, file, license)
<folder>/fonts/*.woff2|ttf
<folder>/assets/hero/*.svg   → role "hero"
<folder>/assets/corner/*.svg → role "corner"
<folder>/specimens/*.json    # optional
```

`kit init` copies the pack into the kits directory (first `BW_KITS_DIR` entry, else `brand/kits/`), computes font hashes, writes the manifest and validates before the kit is registered (listed). `preview_kit` (MCP) / `kit preview` (CLI) render every specimen into one side-by-side sheet PNG for editor approval. Publishing credentials stay outside the renderer; rendering is never publishing.

## Formats

| id | label | channel | size |
|---|---|---|---|
| `portrait` | LinkedIn feed card | linkedin | 1080×1350 |
| `landscape` | LinkedIn link card | linkedin | 1200×627 |
| `square` | generic square social | social | 1200×1200 |

The registry (`FORMAT_REGISTRY` in `brand/src/schema.mjs`) stores dimensions, channel, use, accessible-text requirements and template compatibility per format. Templates: `editorial-card` v1 (all formats, theme `cream`).

## Checks and evidence

```sh
npm test               # 15 unit checks: kits, manifests, formats, limits, escaping, contrast,
                       # canon hashes, BYOB init/validate, real renders, determinism, store safety
npm run test:e2e       # MCP stdio+HTTP (85 checks) and studio (20 checks)
node demo/run-demo.mjs # the demo above
```

Latest run in this branch: `brand/demo/output/checks.log` (all green), demo artifacts in `brand/demo/output/`.

See [the build plan](PLAN.md).
