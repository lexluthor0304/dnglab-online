# NeoAnalogLab — pixel fonts

The frontend self-hosts these fonts for crisp, predictable pixel rendering.
All are licensed under the SIL Open Font License 1.1 (OFL-1.1).

| File | Source | Size (woff2) |
| ---- | ------ | ------------ |
| `PressStart2P-Regular.woff2` | `@fontsource/press-start-2p` 6.0.1, `latin` subset | 12 KB |
| `PressStart2P-LatinExt.woff2` | same package, `latin-ext` | 9 KB |
| `PressStart2P-Cyrillic.woff2` | same package, `cyrillic` | 6 KB |
| `PressStart2P-Symbols.woff2` | same package, `extra` (arrows) | 4 KB |
| `VT323-Regular.woff2` | `@fontsource/vt323` 6.0.2, `latin` subset | 20 KB |
| `VT323-LatinExt.woff2` | same package, `latin-ext` | 16 KB |
| `VT323-Vietnamese.woff2` | same package, `vietnamese` | 8 KB |
| `DotGothic16-Regular.woff2` | https://github.com/google/fonts/tree/main/ofl/dotgothic16 (TTF → woff2_compress) | 487 KB |
| `Zpix.woff2` | https://github.com/SolidZORO/zpix-pixel-font v3.1.11 (TTF → woff2_compress) | 846 KB |

`@font-face` declarations in `src/styles/tokens.css` use `unicode-range` so a
Latin-only English page never downloads the CJK pixels, and a Japanese page
only fetches DotGothic16 + Press Start 2P (not Zpix).

The Worker serves these with `Content-Type: font/woff2` and
`Cache-Control: public, max-age=31536000, immutable` (content-addressable).

## Re-creating from source

```bash
brew install woff2

# Latin, Cyrillic and Vietnamese subsets: copy files/*-400-normal.woff2 from
npm pack @fontsource/press-start-2p@6.0.1 @fontsource/vt323@6.0.2

# CJK fonts: download TTF, compress to woff2 to merge gstatic's slice chain
# into a single self-hostable file.
curl -L -o /tmp/DotGothic16.ttf \
  https://github.com/google/fonts/raw/main/ofl/dotgothic16/DotGothic16-Regular.ttf
woff2_compress /tmp/DotGothic16.ttf
mv /tmp/DotGothic16.woff2 ./DotGothic16-Regular.woff2

curl -L -o /tmp/zpix.ttf \
  https://github.com/SolidZORO/zpix-pixel-font/releases/latest/download/zpix.ttf
woff2_compress /tmp/zpix.ttf
mv /tmp/zpix.woff2 ./Zpix.woff2
```
