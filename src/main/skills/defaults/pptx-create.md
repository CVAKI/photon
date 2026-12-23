---
name: pptx-create
description: Use this skill when the user wants a PowerPoint (.pptx) presentation or slide deck created, edited, or read. Triggers include pitch decks, slides, presentations, adding slides to an existing deck, extracting text from slides. Do not use for PDFs or Word files.
---

> **In Photon (Windows PowerShell 5.1, no bash):** create files with `write_file`, then run Python with `python path\file.py` (not `python3`, not heredocs). Save deliverables in `outputs\` and scratch files in `scratch\` inside the workspace (first: `New-Item -ItemType Directory -Force outputs, scratch`). Linux tools (`apt-get`, `ls`, `grep`, `sed`, `head`) do not exist: use `pip install` for Python packages and `find_tool` for programs. Say a file exists only after you have listed it.

# PPTX Skill (python-pptx)

## Workflow
1. Plan the story first: title slide, 3-7 content slides, closing slide. One idea per slide.
2. Write a Python script, run it, save to the output folder.
3. Render to images and look at them (see Verification) before delivering.

## Setup
```powershell
python -c "import pptx" 2>$null; if ($LASTEXITCODE -ne 0) { pip install python-pptx }
```

## Design rules
- 16:9 slides (13.333 in x 7.5 in), one font family, max two colours plus neutrals.
- Titles 32-40 pt, body 18-24 pt, never below 14 pt.
- Max about 6 short bullets per slide; prefer a number, chart or image over a wall of text.
- Keep 0.5 in margins; align everything to a grid.
- Put speaker detail in notes, not on the slide.

## Build a deck
```python
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.shapes import MSO_SHAPE
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE, XL_LEGEND_POSITION

OUT = "outputs/deck.pptx"
NAVY, ACCENT, GREY = RGBColor(0x1F, 0x3A, 0x5F), RGBColor(0x2E, 0x86, 0xDE), RGBColor(0x55, 0x5B, 0x66)
FONT = "Calibri"

prs = Presentation()
prs.slide_width, prs.slide_height = Inches(13.333), Inches(7.5)
blank = prs.slide_layouts[6]

def add_text(slide, text, x, y, w, h, size=20, bold=False, color=GREY, align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame; tf.word_wrap = True; tf.vertical_anchor = anchor
    p = tf.paragraphs[0]; p.alignment = align
    r = p.add_run(); r.text = text
    r.font.size = Pt(size); r.font.bold = bold; r.font.name = FONT; r.font.color.rgb = color
    return tb

def add_bullets(slide, items, x, y, w, h, size=22):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame; tf.word_wrap = True
    for i, item in enumerate(items):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.space_after = Pt(10)
        r = p.add_run(); r.text = "•  " + item
        r.font.size = Pt(size); r.font.name = FONT; r.font.color.rgb = GREY

def title_bar(slide, title):
    bar = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, Inches(1.2))
    bar.fill.solid(); bar.fill.fore_color.rgb = NAVY; bar.line.fill.background()
    add_text(slide, title, 0.6, 0.2, 12, 0.8, size=34, bold=True, color=RGBColor(255, 255, 255), anchor=MSO_ANCHOR.MIDDLE)

# Slide 1: title
s = prs.slides.add_slide(blank)
bg = s.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, prs.slide_height)
bg.fill.solid(); bg.fill.fore_color.rgb = NAVY; bg.line.fill.background()
add_text(s, "Project Overview", 0.8, 2.6, 11.5, 1.2, size=54, bold=True, color=RGBColor(255, 255, 255))
add_text(s, "Prepared by Siva  |  2026", 0.8, 3.9, 11.5, 0.6, size=22, color=RGBColor(0xC8, 0xD0, 0xDC))

# Slide 2: bullets
s = prs.slides.add_slide(blank)
title_bar(s, "Key Points")
add_bullets(s, ["Fast to build", "Easy to maintain", "Works offline"], 0.8, 1.7, 11.5, 4.5)
s.notes_slide.notes_text_frame.text = "Speaker notes go here."

# Slide 3: chart
s = prs.slides.add_slide(blank)
title_bar(s, "Growth")
cd = CategoryChartData(); cd.categories = ["Q1", "Q2", "Q3", "Q4"]; cd.add_series("Users", (120, 190, 260, 410))
gf = s.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(0.8), Inches(1.6), Inches(11.7), Inches(5.3), cd)
ch = gf.chart; ch.has_legend = False
ch.plots[0].series[0].format.fill.solid(); ch.plots[0].series[0].format.fill.fore_color.rgb = ACCENT
ch.plots[0].has_data_labels = True

# Slide 4: table
s = prs.slides.add_slide(blank)
title_bar(s, "Comparison")
rows, cols = 3, 3
tbl = s.shapes.add_table(rows, cols, Inches(0.8), Inches(1.8), Inches(11.7), Inches(2.4)).table
data = [["Plan", "Price", "Users"], ["Basic", "$5", "1"], ["Pro", "$15", "10"]]
for i in range(rows):
    for j in range(cols):
        c = tbl.cell(i, j); c.text = data[i][j]
        para = c.text_frame.paragraphs[0]; para.runs[0].font.size = Pt(20); para.runs[0].font.name = FONT

# Image slide (uncomment with a real file)
# s = prs.slides.add_slide(blank); s.shapes.add_picture("photo.png", Inches(1), Inches(1.5), width=Inches(8))

prs.save(OUT)
print("Saved", OUT)
```

## Edit an existing deck
```python
from pptx import Presentation
prs = Presentation("input.pptx")
for i, slide in enumerate(prs.slides, 1):
    for shape in slide.shapes:
        if shape.has_text_frame:
            for p in shape.text_frame.paragraphs:
                for r in p.runs:
                    r.text = r.text.replace("OLD", "NEW")
prs.save("edited.pptx")
```
Using a template: open the template, use `prs.slide_layouts[n]` and fill `slide.placeholders[idx]` so its design is kept.

## Read text from a deck
```python
from pptx import Presentation
for i, slide in enumerate(Presentation("input.pptx").slides, 1):
    print(f"--- Slide {i} ---")
    for sh in slide.shapes:
        if sh.has_text_frame: print(sh.text_frame.text)
        if sh.has_table:
            for row in sh.table.rows: print([c.text for c in row.cells])
    if slide.has_notes_slide: print("NOTES:", slide.notes_slide.notes_text_frame.text)
```

## Verification
```powershell
# Optional visual check, only if LibreOffice is installed (Get-Command soffice):
soffice --headless --convert-to pdf --outdir scratch outputs/deck.pptx
# render the PDF pages with pypdfium2 (see the pdf-create skill); look at each image: overflow, overlap, contrast
# Without LibreOffice: re-open the file with python-pptx and check that every shape fits inside the slide.
```

## Gotchas
- Text boxes do not auto-shrink; shorten text or reduce font size.
- Colours use `RGBColor(r,g,b)`, not hex strings.
- Layout 6 is blank, 0 is title, 1 is title+content in the default template.
- Delete a slide: `xml_slides = prs.slides._sldIdLst; xml_slides.remove(xml_slides[idx])`.
- Fonts missing on the viewer's machine are replaced; stick to Calibri or Arial.
