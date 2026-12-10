# Brand Studio MCP

Give an assistant a brief and an approved visual identity. It returns a branded PNG, alt text and a render manifest. The same renderer serves the MCP, CLI and browser studio.

## Start with the bridge·work example

The initial port contains the editorial card, portrait and landscape variants, brand kit, artwork registry, specimens and local tools from [bridge·work Brand Studio](https://github.com/blackmath88/bridge-work-website/tree/59ac7a4/brand). The website and its publishing pipeline are separate.

Use Node 22.18 or later. For this first kit, supply the five licensed WOFF2 files listed in `brand/kit/brand-kit.json` from your bridge-work-website checkout at revision `59ac7a4`. Place them at their declared paths under `public/fonts/`. Those binaries are local inputs. The standalone demo kit in the plan removes this prerequisite for new users.

```sh
cd brand
npm ci
npx playwright-core install chromium
npm test
npm run test:e2e
node cli.mjs render specimens/trust-portrait.json --out card.png
npm run studio
```

For an MCP host, configure a stdio server with command `node` and the absolute path to `brand/mcp-server.mjs` as its argument. Ask it to list templates, select an example, validate an edited brief and return the card. The local HTTP transport is also available via `npm run mcp:http`.

## Product direction

An organisation installs one renderer and selects its brand kit. An editor chooses a format and approves the brief. Assistants can vary copy and select approved assets. Templates control typography, colour, spacing and layout. The first formats are LinkedIn portrait and landscape cards. Generic social formats and kit onboarding are the next implementation milestones.

See [the build plan and Codex handoff](PLAN.md).
