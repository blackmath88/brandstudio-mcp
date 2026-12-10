# Standalone Brand Studio MCP

## 1. Establish a portable baseline
Run the imported unit and transport/studio suites. Render both bridge·work specimens against the upstream reference images. Record Chromium, font and asset hashes. Preserve the original brief format and diagnose overflow. Keep art, font and code provenance in each kit. Add a bundled fictional demo with redistributable fonts and notices so a fresh clone runs independently.

## 2. Onboard a second identity
Extract the hardcoded wordmark, font families, weights, palette, logo geometry and illustration choices from the editorial template. Define a versioned kit manifest, plus init, validate, preview and select operations. Start from an authorised local asset folder. Validate the pack before registration. Give an editor a specimen sheet to approve. Bind the selected kit per MCP server so the next render cannot accidentally inherit another company's identity.

## 3. Add formats by channel
Describe LinkedIn portrait and landscape and a generic square social card in a format registry. Store dimensions, slot limits, template compatibility and accessible text requirements per format. Keep publishing credentials outside the renderer. Reuse validation and rendering across CLI, MCP and studio.

## 4. Prove the product
From a clean clone, use an MCP client to render two different briefs in one kit and the same brief in two kits. Check that copy changes preserve visual rules, switching kits replaces all identity elements, overflow returns a useful diagnostic and repeated renders have identical decoded pixels on the pinned environment. Save specimens and manifests. Test Copilot separately before claiming compatibility.

## Codex execution prompt
Start with milestone 1, then implement milestones 2–4 in reviewable commits. Reuse the imported renderer and the existing MCP operations. Keep the bridge·work example compatible. For the public quickstart use the fictional kit by default, bundle only assets with redistribution rights, and make the kit manifest and two example briefs easy to find. Deliver a working CLI, MCP and studio walkthrough, rendered specimens, test results and the exact command to repeat them. Report any host or format you could not verify. Keep this local and leave publishing as a separate human action.

## Status (implemented in this branch)

- **Milestone 1 — portable baseline.** Kits are self-contained packs under `brand/kits/<id>/` with a versioned manifest (`brandstudio/kit` v1). The default kit `northlight` is fictional and bundles only redistributable assets (SIL OFL 1.1 fonts + original pictograms, notices included), so a clean clone runs `npm test`, `npm run test:e2e` and the demo with zero licensed inputs. `bridge·work` is preserved as the `bridge-work` reference kit: canon files stay hash-checked at the repo root, its specimens moved to `kits/bridge-work/specimens/`, and its five licensed fonts remain external (`public/fonts/`) — while absent, the kit reports `missing-font` diagnostics and refuses renders at stage `kit`. Unit/e2e suites cover this; repeated renders are pixel-identical (pixelmatch diff 0) on the pinned Chromium.
- **Milestone 2 — second identity / BYOB.** Wordmark, palette, fonts, logo geometry and assets were extracted from the template into the kit manifest; the template is kit-driven. Onboarding ops: `kit init/validate/preview/select` (CLI) and `list_kits/select_kit/validate_kit/preview_kit` (MCP). `init` starts from an authorised local folder (LICENSE/NOTICE required), copies fonts/assets, hashes them, validates the pack before registration. The kit is bound per MCP server (`--kit`/`select_kit`) and stamped into every manifest. `examples/byob-starter` is a working starter (Harborline).
- **Milestone 3 — formats.** `FORMAT_REGISTRY`: LinkedIn portrait 1080×1350, LinkedIn link card 1200×627, generic square 1200×1200, each with dimensions, channel, use, text requirements and template compatibility. Same validation/rendering across CLI, MCP, studio.
- **Milestone 4 — proof.** `node demo/run-demo.mjs` from a clean clone: an MCP client renders a LinkedIn card, revises the copy, then renders the same brief (identical `briefSha256`) under a second brand; three PNGs + manifests + side-by-side sheet land in `brand/demo/output/`. Checks: `npm test` (15), `npm run test:e2e` (85 MCP + 20 studio), log in `brand/demo/output/checks.log`. Not verified: Copilot host compatibility (no Copilot in this environment) — the server is plain stdio/Streamable HTTP per the MCP spec.
