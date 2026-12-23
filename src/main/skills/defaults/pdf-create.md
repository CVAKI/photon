---
name: pdf-create
description: Use this skill whenever the user asks you to create, generate, write, or export a PDF (reports, resumes, invoices, notes, certificates, documentation, tables, charts, converted markdown or HTML). Covers running Python in the sandbox to build the PDF with reportlab or weasyprint, then verifying and delivering the file. If the user mentions a .pdf deliverable, use this skill.
---

> **In Photon (Windows PowerShell 5.1, no bash):** create files with `write_file`, then run Python with `python path\file.py` (not `python3`, not heredocs). Save deliverables in `outputs\` and scratch files in `scratch\` inside the workspace (first: `New-Item -ItemType Directory -Force outputs, scratch`). Linux tools (`apt-get`, `ls`, `grep`, `sed`, `head`) do not exist: use `pip install` for Python packages and `find_tool` for programs. Say a file exists only after you have listed it.

# PDF Creation Skill

## Overview

This skill tells you how to produce a PDF by writing and executing Python code in your environment. Never just paste the document text in chat when the user asked for a PDF. Actually generate the file, check it, and give the user the file path.

## Workflow (always follow in order)

1. **Understand the content.** Decide title, sections, tables, images, and page size. Default to A4 (use Letter only if the user is in the US or asks for it).
2. **Pick a tool** from the decision table below.
3. **Write a Python script** to a file (for example `/work/make_pdf.py`) instead of one giant inline command. This makes fixes easy.
4. **Run it** with the code execution tool.
5. **Verify**: check that the file exists, count pages, extract text, and render page 1 to an image to check the layout (see Verification).
6. **Fix any problems** and re-run. Do not hand over a PDF you did not check.
7. **Deliver**: save into the output folder (`outputs/` or whichever output folder your environment defines) and tell the user the path and a one-line summary.

## Which tool to use

| Situation | Tool |
|-----------|------|
| Structured document: headings, paragraphs, tables, images, page numbers | `reportlab` Platypus (default choice) |
| Pixel-exact drawing, certificates, labels, custom layouts | `reportlab` Canvas |
| Rich styling, you already have HTML/CSS, or Markdown input | `weasyprint` (HTML to PDF) |
| Charts or plots inside the PDF | `matplotlib` saved as PNG, then insert as image |
| Merge, split, rotate, watermark, encrypt existing PDFs | `pypdf` |

## Setup

Check what is installed first, then install what is missing.

```powershell
python -c "import reportlab; print('reportlab', reportlab.Version)"
python -c "import weasyprint; print('weasyprint', weasyprint.__version__)"
python -c "import pypdf; print('pypdf', pypdf.__version__)"
```

Install if needed:

```powershell
pip install reportlab pypdf matplotlib markdown
pip install weasyprint          # on Windows it also needs the GTK/Pango runtime; if it will not load, use reportlab
```

If a global `pip install` is refused, make a venv in the workspace: `python -m venv .venv`, then `.\.venv\Scripts\python -m pip install <pkg>` and run scripts with `.\.venv\Scripts\python`.

## Quick Start (reportlab, minimal)

```python
from reportlab.lib.pagesizes import A4
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer
from reportlab.lib.styles import getSampleStyleSheet

doc = SimpleDocTemplate("hello.pdf", pagesize=A4, title="Hello")
styles = getSampleStyleSheet()
story = [
    Paragraph("Hello PDF", styles["Title"]),
    Spacer(1, 12),
    Paragraph("This PDF was generated with Python.", styles["Normal"]),
]
doc.build(story)
```

## Full Template: report with headings, table, image, page numbers

Copy this, then replace the content. It already handles page numbers, margins, wrapped table cells, and styles.

```python
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_JUSTIFY, TA_CENTER
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle,
    PageBreak, Image, ListFlowable, ListItem, KeepTogether,
)

OUTPUT = "outputs/report.pdf"

# ---------- Styles ----------
styles = getSampleStyleSheet()
styles.add(ParagraphStyle(
    name="Body", parent=styles["Normal"],
    fontName="Helvetica", fontSize=10.5, leading=15, alignment=TA_JUSTIFY,
    spaceAfter=6,
))
styles.add(ParagraphStyle(
    name="CellText", parent=styles["Normal"], fontSize=9, leading=12,
))
styles.add(ParagraphStyle(
    name="CellHead", parent=styles["Normal"], fontSize=9, leading=12,
    textColor=colors.white, fontName="Helvetica-Bold",
))
styles.add(ParagraphStyle(
    name="Caption", parent=styles["Normal"], fontSize=8.5, leading=11,
    textColor=colors.grey, alignment=TA_CENTER,
))

# ---------- Page decoration (footer with page numbers) ----------
def draw_page(canvas, doc):
    canvas.saveState()
    canvas.setFont("Helvetica", 8)
    canvas.setFillColor(colors.grey)
    canvas.drawString(20 * mm, 10 * mm, "My Report")
    canvas.drawRightString(A4[0] - 20 * mm, 10 * mm, f"Page {doc.page}")
    canvas.restoreState()

# ---------- Helpers ----------
def make_table(rows, col_widths=None):
    """rows[0] is the header. Cells are wrapped in Paragraphs so long text wraps."""
    data = [[Paragraph(str(c), styles["CellHead"]) for c in rows[0]]]
    for r in rows[1:]:
        data.append([Paragraph(str(c), styles["CellText"]) for c in r])
    t = Table(data, colWidths=col_widths, repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1f3a5f")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f2f5f9")]),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#c8d0dc")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    return t

def bullets(items):
    return ListFlowable(
        [ListItem(Paragraph(i, styles["Body"]), leftIndent=12) for i in items],
        bulletType="bullet", start="•", leftIndent=14,
    )

# ---------- Content ----------
story = []
story.append(Paragraph("Quarterly Report", styles["Title"]))
story.append(Paragraph("Prepared by Siva", styles["Caption"]))
story.append(Spacer(1, 14))

story.append(Paragraph("1. Summary", styles["Heading1"]))
story.append(Paragraph(
    "This section explains the main findings. Paragraph text wraps automatically "
    "and supports <b>bold</b>, <i>italic</i>, and <font color='#1f3a5f'>coloured</font> text.",
    styles["Body"],
))
story.append(bullets(["First key point", "Second key point", "Third key point"]))
story.append(Spacer(1, 10))

story.append(Paragraph("2. Data", styles["Heading1"]))
story.append(make_table(
    [
        ["Item", "Description", "Amount"],
        ["Alpha", "A long description that will wrap onto several lines inside the cell.", "100"],
        ["Beta", "Short text", "250"],
    ],
    col_widths=[35 * mm, 100 * mm, 30 * mm],
))
story.append(Spacer(1, 10))

# Optional image (uncomment and set a real path)
# story.append(Image("chart.png", width=150 * mm, height=90 * mm, kind="proportional"))
# story.append(Paragraph("Figure 1: Example chart", styles["Caption"]))

story.append(PageBreak())
story.append(Paragraph("3. Conclusion", styles["Heading1"]))
story.append(Paragraph("Closing remarks go here.", styles["Body"]))

# ---------- Build ----------
doc = SimpleDocTemplate(
    OUTPUT, pagesize=A4,
    leftMargin=20 * mm, rightMargin=20 * mm, topMargin=20 * mm, bottomMargin=20 * mm,
    title="Quarterly Report", author="Siva",
)
doc.build(story, onFirstPage=draw_page, onLaterPages=draw_page)
print("Saved:", OUTPUT)
```

## Charts with matplotlib

Create the image first, then insert it with `Image(...)`.

```python
import matplotlib
matplotlib.use("Agg")  # headless, no display needed
import matplotlib.pyplot as plt

fig, ax = plt.subplots(figsize=(6, 3.5), dpi=200)
ax.bar(["Q1", "Q2", "Q3", "Q4"], [10, 14, 9, 17], color="#1f3a5f")
ax.set_title("Revenue by quarter")
ax.set_ylabel("Units")
fig.tight_layout()
fig.savefig("chart.png")
plt.close(fig)
```

## HTML to PDF (weasyprint) for rich styling or Markdown input

```python
import markdown
from weasyprint import HTML

md_text = open("input.md", encoding="utf-8").read()
body = markdown.markdown(md_text, extensions=["tables", "fenced_code", "toc"])

html = f"""
<html><head><meta charset="utf-8">
<style>
  @page {{ size: A4; margin: 20mm; @bottom-right {{ content: "Page " counter(page); font-size: 9pt; color: #888; }} }}
  body {{ font-family: 'DejaVu Sans', Arial, sans-serif; font-size: 11pt; line-height: 1.5; color: #222; }}
  h1 {{ color: #1f3a5f; border-bottom: 2px solid #1f3a5f; padding-bottom: 4px; }}
  h2 {{ color: #1f3a5f; margin-top: 1.4em; }}
  table {{ border-collapse: collapse; width: 100%; margin: 1em 0; }}
  th, td {{ border: 1px solid #c8d0dc; padding: 6px 8px; text-align: left; vertical-align: top; }}
  th {{ background: #1f3a5f; color: #fff; }}
  code, pre {{ background: #f4f4f4; font-family: 'DejaVu Sans Mono', monospace; font-size: 9.5pt; }}
  pre {{ padding: 8px; white-space: pre-wrap; }}
  img {{ max-width: 100%; }}
</style></head><body>{body}</body></html>
"""
HTML(string=html, base_url=".").write_pdf("outputs/output.pdf")
```

## Canvas (exact positioning) example

```python
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from reportlab.lib import colors

c = canvas.Canvas("certificate.pdf", pagesize=A4)
w, h = A4
c.setStrokeColor(colors.HexColor("#1f3a5f"))
c.setLineWidth(4)
c.rect(30, 30, w - 60, h - 60)
c.setFont("Helvetica-Bold", 32)
c.drawCentredString(w / 2, h - 200, "Certificate of Achievement")
c.setFont("Helvetica", 16)
c.drawCentredString(w / 2, h - 260, "Awarded to")
c.setFont("Helvetica-Bold", 24)
c.drawCentredString(w / 2, h - 300, "Siva")
c.showPage()
c.save()
```

## Unicode, non-English text, and special characters

The built-in reportlab fonts (Helvetica, Times, Courier) only cover Latin characters. For Japanese, Malayalam, Hindi, Arabic, emoji, or symbols, register a TTF font:

```python
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

# Find fonts available on the system
#   Windows fonts live in C:/Windows/Fonts (check the file exists first)
pdfmetrics.registerFont(TTFont("Arial", "C:/Windows/Fonts/arial.ttf"))
pdfmetrics.registerFont(TTFont("YuGothic", "C:/Windows/Fonts/YuGothR.ttc", subfontIndex=0))   # Japanese
```

Then use `fontName="NotoSans"` in your ParagraphStyle. If the font is missing, `pip install fonts-noto` is not valid; instead download a TTF (for example from Google Fonts) or use weasyprint, which uses system fonts through pango and handles complex scripts better.

**Subscripts and superscripts:** never use Unicode characters like `₂` or `²` with built-in fonts (they render as black boxes). Use markup inside Paragraph: `H<sub>2</sub>O`, `x<super>2</super>`.

**Escape special characters** in Paragraph text: `&` must be `&amp;`, `<` must be `&lt;`, `>` must be `&gt;`. For user-provided text use:

```python
from xml.sax.saxutils import escape
Paragraph(escape(user_text), styles["Body"])
```

## Other useful recipes

**Table of contents / bookmarks:** use `doc.multiBuild(story)` with a `TableOfContents` flowable, or in weasyprint use `<h1>`–`<h3>` which become PDF bookmarks automatically.

**Landscape page:**

```python
from reportlab.lib.pagesizes import A4, landscape
doc = SimpleDocTemplate("wide.pdf", pagesize=landscape(A4))
```

**Keep a heading with the content below it:**

```python
story.append(KeepTogether([Paragraph("Heading", styles["Heading2"]), table]))
```

**Code block:**

```python
from reportlab.platypus import Preformatted
code_style = ParagraphStyle("Code", fontName="Courier", fontSize=8.5, leading=11,
                            backColor=colors.HexColor("#f4f4f4"), leftIndent=6, rightIndent=6)
story.append(Preformatted("print('hello')\nprint('world')", code_style))
```

**Hyperlink:** `Paragraph('<a href="https://example.com" color="blue">example.com</a>', styles["Body"])`

**Merge several PDFs:**

```python
from pypdf import PdfReader, PdfWriter
w = PdfWriter()
for f in ["a.pdf", "b.pdf"]:
    for p in PdfReader(f).pages:
        w.add_page(p)
with open("merged.pdf", "wb") as out:
    w.write(out)
```

**Add a watermark / stamp:**

```python
from pypdf import PdfReader, PdfWriter
mark = PdfReader("watermark.pdf").pages[0]
r, w = PdfReader("doc.pdf"), PdfWriter()
for p in r.pages:
    p.merge_page(mark)
    w.add_page(p)
with open("watermarked.pdf", "wb") as out:
    w.write(out)
```

**Password protect:** `writer.encrypt("userpass", "ownerpass")` before writing.

## Verification (do this every time)

```python
from pypdf import PdfReader
r = PdfReader("outputs/report.pdf")
print("Pages:", len(r.pages))
print(r.pages[0].extract_text()[:500])
```

Render a page to an image and look at it to catch layout problems (overflowing tables, black boxes, missing fonts, cut-off text):

pypdfium2 renders a page with pip only (no poppler needed):

```python
import pypdfium2 as pdfium   # pip install pypdfium2
pdf = pdfium.PdfDocument("outputs/report.pdf")
pdf[0].render(scale=1.2).to_pil().save("scratch/preview.png")
```

Then look at `scratch/preview.png` if you can view images; otherwise rely on the checklist below.

**Checklist before delivering:**
- File exists and is larger than 0 bytes
- Page count is what you expect
- No black squares (unsupported glyphs) and no cut-off text
- Tables fit inside the margins (use Paragraph cells and explicit `colWidths`)
- Title, author, and filename are meaningful

## Common errors and fixes

| Problem | Fix |
|---------|-----|
| Black boxes instead of characters | Font lacks the glyph. Register a TTF font, or use `<sub>`/`<super>` tags |
| `ValueError: ... too large on page` | A table or image is bigger than the frame. Reduce `colWidths`, use `kind="proportional"` for images, or wrap cell text in Paragraph |
| Paragraph error about tag or XML parse | Escape `&`, `<`, `>` in text, and close all tags |
| Text overflows table cell | Wrap cells in `Paragraph` instead of plain strings |
| Image distorted | Use `Image(path, width=..., height=..., kind="proportional")` or compute height from the aspect ratio |
| `OSError: cannot load library 'pango'` (common on Windows) | Use reportlab instead |
| Blank PDF | `doc.build(story)` was not called, or `story` is empty |
| Blurry chart | Save matplotlib with `dpi=200` or more |

## Rules for the agent

1. Always run the code. Do not claim a PDF exists until the script ran without errors and the file is verified.
2. Save final files in the output folder and report the full path.
3. Use a descriptive filename (for example `invoice_2026-12.pdf`), not `output.pdf`, unless the user specified a name.
4. Never invent facts to fill a document. Use only the content the user gave or data you actually retrieved.
5. Keep the generator script next to the PDF so the user can re-run or tweak it, if the environment allows.
6. If the user asks for edits, change the script and regenerate rather than patching the PDF.
