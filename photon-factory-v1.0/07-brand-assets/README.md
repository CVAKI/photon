# Phot(γ)n — Brand Assets

Cut from the AI-generated logo sheet in `source/`. All PNGs have real transparency.

## logo/
| File | Use on | Notes |
|---|---|---|
| `photon-wordmark-for-dark-bg.png` | dark backgrounds | white text + gradient γ, transparent. Looks washed out on light backgrounds (the text is white) |
| `photon-wordmark-for-light-bg.png` | light / white backgrounds | black text + indigo-teal γ, transparent |
| `photon-lockup-for-dark-bg.png` | dark backgrounds | app icon tile + wordmark side by side |

## icon/
| File | Use |
|---|---|
| `photon.ico` | Windows app icon. Contains 16, 24, 32, 48, 64, 128, 256 px. Use in electron-builder (`win.icon`) and BrowserWindow `icon` |
| `photon-icon-512.png` / `-256` / `-128` / `-64` / `-48` | tile icon at each size (installer, Start menu, README, store) |
| `photon-icon-32` / `-24` / `-16` | small-size variant: larger γ on a plain dark tile, no border or glow, stays readable in the taskbar |
| `photon-gamma-glyph-transparent.png` | γ with light-pulse only, no tile. For splash screens or favicons |

## source/
`ai-logo-sheet-original.png`: the original 4-logo sheet, kept so assets can be regenerated.

## Limits
- Raster only: the source was 1536x1024, so the wordmarks are ~820 px wide and the 512 icon is upscaled from ~355 px. Fine for app icons and UI; not for print.
- For print or infinite scaling, vectorize (Illustrator Image Trace, Inkscape Trace Bitmap, or vectorizer.ai) or redraw in Figma, then replace these files.
- The dark-bg wordmark is white; do not place it on light backgrounds.

## Wiring (WO-001 / WO-015)
```yaml
# electron-builder.yml
win:
  icon: build/icon.ico        # copy photon.ico here
nsis:
  installerIcon: build/icon.ico
  uninstallerIcon: build/icon.ico
```
```ts
// main/index.ts
new BrowserWindow({ icon: path.join(__dirname, '../../build/icon.ico'), title: 'Phot(γ)n' })
```
