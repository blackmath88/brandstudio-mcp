# Harborline starter pack — notices

Harborline is a **fictional brand** shipped as the bring-your-own-brand starter for the demo.

## Fonts (bundled, redistributable)

| File | Family | License | Source |
|---|---|---|---|
| `fonts/inter-latin-wght-normal.woff2` | Inter (variable, wght+opsz, latin) | SIL OFL 1.1 | github.com/rsms/inter, via @fontsource-variable/inter@5.3.1 |
| `fonts/ibm-plex-mono-latin-400-normal.woff2` | IBM Plex Mono 400 (latin) | SIL OFL 1.1 | github.com/IBM/plex, via @fontsource/ibm-plex-mono@5.3.2 |

Full license text: `fonts/OFL.txt`. When you run `kit init`, these files are copied into the
new kit and their hashes recorded in the generated `kit.json`.

## Artwork

`assets/hero/*.svg` and `assets/corner/*.svg` are original marks authored for this starter.

## Required layout for `kit init --from <folder>`

```
<folder>/
  LICENSE or NOTICE (redistribution notice — required)
  kit.json            (optional overrides: id, name, wordmark, logo, colors, grammar)
  fonts/*.woff2|ttf   (+ fonts/LICENSE.txt or the root license)
  assets/hero/*.svg   → role "hero"
  assets/corner/*.svg → role "corner"
  specimens/*.json    (optional example briefs for preview_kit)
```
