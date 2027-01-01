# Brand icons

Each variant's `icon.svg` is the source of truth for its application icon:

- `dev/icon.svg`
- `nightly/icon.svg`
- `prod/icon.svg`

`icon.svg` is the macOS tile: a 1024×1024 canvas with an 824×824 rounded body inset 100 pixels on every side. The export derives full-bleed iOS and touch icons from it, so keep the one `<rect x="100" y="100" width="824" height="824">` body. Two angled beams form an A around a colored node. `apps/web/src/components/AppMark.tsx` and the boot shell in `apps/web/index.html` and the desktop installer backgrounds draw the same shapes.

Each variant also has a `favicon.svg`, drawn on the 16px grid with a larger mark and flat edges on whole pixels. Sizes of 48px and below render from it, because the scaled tile goes soft there. It uses a flat tile colour: gradients turn to mud at 16px.

The production node is cyan. Nightly uses violet and development uses lime, each with a matching tint on the graphite tile.

Run `vp run icons:export` from the repository root to regenerate the tracked PNG and ICO assets and the development favicons in `apps/web/public`. It needs `rsvg-convert` from librsvg (`brew install librsvg`).
