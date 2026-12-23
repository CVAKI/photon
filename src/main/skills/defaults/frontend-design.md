---
name: frontend-design
description: Use this skill when the user wants a web page, landing page, dashboard, UI component, mobile-style screen, or small web app built in HTML/CSS/JavaScript (or React) with good, non-generic visual design. Triggers include "build a website", "make a landing page", "design a UI", "create a dashboard", "make it look better".
---

> **In Photon (Windows PowerShell 5.1, no bash):** create files with `write_file`, then run Python with `python path\file.py` (not `python3`, not heredocs). Save deliverables in `outputs\` and scratch files in `scratch\` inside the workspace (first: `New-Item -ItemType Directory -Force outputs, scratch`). Linux tools (`apt-get`, `ls`, `grep`, `sed`, `head`) do not exist: use `pip install` for Python packages and `find_tool` for programs. Say a file exists only after you have listed it.

# Frontend Design Skill

## Workflow
1. **Clarify the goal**: who uses it, what one action matters most, content available.
2. **Choose a visual direction** before coding (see Direction). Avoid the generic "purple gradient + rounded cards + Inter font" default.
3. **Build one self-contained `index.html`** (inline CSS and JS) unless the user wants a framework.
4. **Make it responsive and accessible.**
5. **Check it**: open or render a screenshot at mobile (390 px) and desktop (1280 px) widths.

## Direction (pick deliberately)
Decide on:
- **Mood**: editorial, brutalist, soft/organic, retro-terminal, luxury minimal, playful, technical.
- **Palette**: 1 dominant, 1 accent, 2-3 neutrals. Define as CSS variables.
- **Type**: one display font + one text font (Google Fonts), or a system stack. Clear scale (e.g. 14/16/20/28/40/64).
- **Layout idea**: asymmetry, big type, strong grid, generous whitespace, one memorable detail.

## Starter template
```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Product Name</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;700&family=DM+Sans:wght@400;500&display=swap" rel="stylesheet">
<style>
  :root{
    --bg:#f6f3ee; --ink:#16181d; --muted:#5d6370; --brand:#1f3a5f; --accent:#ff6b35; --card:#ffffff; --line:#e3ded5;
    --radius:14px; --shadow:0 10px 30px rgba(22,24,29,.08);
    --font-display:'Space Grotesk',system-ui,sans-serif; --font-body:'DM Sans',system-ui,sans-serif;
  }
  @media (prefers-color-scheme: dark){
    :root{ --bg:#0f1115; --ink:#f2f2f2; --muted:#9aa1ad; --card:#171a21; --line:#262a33; --shadow:none; }
  }
  *{box-sizing:border-box;margin:0}
  html{scroll-behavior:smooth}
  body{background:var(--bg);color:var(--ink);font:400 1.05rem/1.6 var(--font-body)}
  img{max-width:100%;display:block}
  a{color:inherit}
  .wrap{width:min(1100px,92%);margin-inline:auto}
  header{position:sticky;top:0;backdrop-filter:blur(10px);background:color-mix(in srgb,var(--bg) 85%,transparent);border-bottom:1px solid var(--line);z-index:10}
  nav{display:flex;justify-content:space-between;align-items:center;padding:14px 0}
  .logo{font:700 1.2rem var(--font-display)}
  nav a.cta{background:var(--brand);color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:500}
  .hero{padding:clamp(56px,10vw,140px) 0 64px}
  .hero h1{font:700 clamp(2.4rem,7vw,5rem)/1.02 var(--font-display);letter-spacing:-.03em;max-width:14ch}
  .hero p{margin:20px 0 32px;max-width:52ch;color:var(--muted);font-size:1.2rem}
  .btn{display:inline-block;background:var(--accent);color:#111;padding:14px 26px;border-radius:12px;font-weight:700;text-decoration:none;transition:transform .15s}
  .btn:hover{transform:translateY(-2px)}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:20px;padding:40px 0 80px}
  .card{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:26px;box-shadow:var(--shadow)}
  .card h3{font:700 1.25rem var(--font-display);margin-bottom:8px}
  footer{border-top:1px solid var(--line);padding:28px 0;color:var(--muted);font-size:.9rem}
  :focus-visible{outline:3px solid var(--accent);outline-offset:3px}
  @media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
</style>
</head>
<body>
<header><div class="wrap"><nav><span class="logo">Brand</span><a class="cta" href="#start">Get started</a></nav></div></header>
<main>
  <section class="hero wrap">
    <h1>One clear promise in a few words.</h1>
    <p>Supporting sentence that says who it is for and what changes for them.</p>
    <a id="start" class="btn" href="#features">See how it works</a>
  </section>
  <section id="features" class="wrap grid">
    <article class="card"><h3>Feature one</h3><p>Short benefit-focused description.</p></article>
    <article class="card"><h3>Feature two</h3><p>Short benefit-focused description.</p></article>
    <article class="card"><h3>Feature three</h3><p>Short benefit-focused description.</p></article>
  </section>
</main>
<footer><div class="wrap">&copy; 2026 Brand</div></footer>
<script>
  // progressive enhancement only; the page must work without JS
  document.querySelectorAll('a[href^="#"]').forEach(a=>a.addEventListener('click',e=>{
    const t=document.querySelector(a.getAttribute('href')); if(t){e.preventDefault();t.scrollIntoView({behavior:'smooth'})}
  }));
</script>
</body>
</html>
```

## Design rules
- **Hierarchy**: one clear focal point per screen; size and weight carry importance.
- **Spacing scale**: 4/8/12/16/24/32/48/64/96 px. Be generous.
- **Contrast**: body text at least 4.5:1. Never rely on colour alone.
- **Touch targets** at least 44x44 px on mobile.
- **Motion**: subtle (150-300 ms), purposeful, respects `prefers-reduced-motion`.
- **Images**: set `width`/`height` or aspect-ratio to avoid layout shift; add `alt` text; use `loading="lazy"` below the fold.
- **Forms**: visible labels, correct `type` and `autocomplete`, clear error text.
- **Semantic HTML**: `header, nav, main, section, article, footer`, one `h1`, ordered headings.
- Use CSS Grid/Flex and `clamp()` for fluid type; avoid fixed pixel widths.

## Dashboards and apps
- Keep state in plain JS variables or a small store; `localStorage` is fine in a normal browser (wrap in try/catch).
- Charts: Chart.js from a CDN (`https://cdn.jsdelivr.net/npm/chart.js`) or inline SVG.
- Show empty, loading, and error states.

## Verification
```powershell
pip install playwright; playwright install chromium
```
Save this as `scratch/shot.py` and run `python scratch/shot.py`:
```python
import pathlib
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch()
    for name, w, h in (("mobile", 390, 844), ("desktop", 1280, 800)):
        pg = b.new_page(viewport={"width": w, "height": h})
        pg.goto(pathlib.Path("outputs/index.html").resolve().as_uri())
        pg.screenshot(path=f"scratch/{name}.png", full_page=True)
    b.close()
```
Look at both screenshots; fix overflow, tiny text, cramped spacing, low contrast.

## Don'ts
- No lorem ipsum in the final version; write real copy.
- No horizontal scrolling on mobile.
- No more than two typefaces.
- Do not copy brand logos or copyrighted assets.
