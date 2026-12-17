# Branding: Phot(γ)n

## Name
**Phot(γ)n** — "photon" with the Greek letter gamma (γ), the physics symbol for a photon, set inside parentheses.
Reads as "photon". The γ is the visual signature.

## Where each form is used
| Context | Form |
|---|---|
| Marketing, UI title bar, installer name, docs | **Phot(γ)n** |
| Code identifiers, npm package, folders, URLs, `window.photon`, `%APPDATA%\Photon` | `photon` (ASCII only, avoids encoding and path problems) |
| File names / places where γ or parentheses are not allowed | `Photon` |
| Windows app display name (`productName`) | `Phot(γ)n` (test NSIS installer + Start menu rendering in WO-015) |

## Rules
- Always spell exactly `Phot(γ)n`: capital P, lowercase hot, parentheses around lowercase γ, then n.
- γ is the accent: give it the brand gradient; the rest of the wordmark stays neutral.
- Minimum icon size: must stay readable at 32x32 (the γ alone works as the small icon).

## Suggested palette
- Background dark: `#0B0E14`; surface: `#121826`
- Text: `#E8ECF3`
- Accent gradient (γ, highlights): cyan `#22D3EE` -> violet `#8B5CF6`

## Logo deliverables (add to WO-002 / WO-015)
- SVG wordmark (dark + light), SVG icon-only (γ), 1024 PNG master, 256/48/32/16 PNG, Windows `.ico`.
- Test the title bar, taskbar, and installer with the γ character (UTF-8 everywhere; set `productName` and window title as Unicode strings).

## Delivered assets
See `07-brand-assets/` (transparent PNG logos, Windows `.ico`, size set, original source sheet). SVG still to be produced (vectorize or redraw) before print use.
