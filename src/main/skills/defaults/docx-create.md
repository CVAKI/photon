---
name: docx-create
description: Use this skill when the user wants to create, read, or edit a Word document (.docx). Triggers include "Word doc", "word document", ".docx", letters, resumes, contracts, reports, or memos delivered as Word files, plus find-and-replace, adding tables or images to an existing .docx, or extracting text from one. Do not use for PDFs or spreadsheets.
---

> **In Photon (Windows PowerShell 5.1, no bash):** create files with `write_file`, then run Python with `python path\file.py` (not `python3`, not heredocs). Save deliverables in `outputs\` and scratch files in `scratch\` inside the workspace (first: `New-Item -ItemType Directory -Force outputs, scratch`). Linux tools (`apt-get`, `ls`, `grep`, `sed`, `head`) do not exist: use `pip install` for Python packages and `find_tool` for programs. Say a file exists only after you have listed it.

# DOCX Skill (python-docx)

## Workflow
1. Decide structure: title, headings, body, tables, images, header/footer.
2. Write a Python script file, run it, save to the output folder.
3. Verify: re-open the file, print headings and paragraph count, convert to PDF to look at it (see Verification).
4. Tell the user the file path.

## Setup
```powershell
python -c "import docx" 2>$null; if ($LASTEXITCODE -ne 0) { pip install python-docx }
```

## Create a document
```python
from docx import Document
from docx.shared import Pt, Inches, RGBColor, Cm
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

OUT = "outputs/document.docx"
doc = Document()

# Page setup (A4, 2.5 cm margins)
sec = doc.sections[0]
sec.page_width, sec.page_height = Cm(21), Cm(29.7)
for side in ("left_margin", "right_margin", "top_margin", "bottom_margin"):
    setattr(sec, side, Cm(2.5))

# Base font
normal = doc.styles["Normal"]
normal.font.name = "Calibri"
normal.element.rPr.rFonts.set(qn("w:eastAsia"), "Calibri")
normal.font.size = Pt(11)
normal.paragraph_format.space_after = Pt(6)

# Title + headings
t = doc.add_heading("Project Report", level=0)
t.alignment = WD_ALIGN_PARAGRAPH.CENTER
doc.add_heading("1. Introduction", level=1)

# Paragraph with mixed formatting
p = doc.add_paragraph("Plain text, ")
r = p.add_run("bold text, "); r.bold = True
r = p.add_run("italic text, "); r.italic = True
r = p.add_run("coloured text."); r.font.color.rgb = RGBColor(0x1F, 0x3A, 0x5F)

# Lists (use built-in list styles, never type bullet characters)
doc.add_paragraph("First point", style="List Bullet")
doc.add_paragraph("Second point", style="List Bullet")
doc.add_paragraph("Step one", style="List Number")
doc.add_paragraph("Step two", style="List Number")

# Table
def shade(cell, hex_fill):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear"); shd.set(qn("w:color"), "auto"); shd.set(qn("w:fill"), hex_fill)
    tcPr.append(shd)

rows = [["Item", "Description", "Amount"], ["Alpha", "First item", "100"], ["Beta", "Second item", "250"]]
table = doc.add_table(rows=len(rows), cols=3)
table.style = "Table Grid"
table.alignment = WD_TABLE_ALIGNMENT.CENTER
for i, row in enumerate(rows):
    for j, val in enumerate(row):
        cell = table.cell(i, j)
        cell.text = val
        if i == 0:
            shade(cell, "1F3A5F")
            for run in cell.paragraphs[0].runs:
                run.bold = True; run.font.color.rgb = RGBColor(255, 255, 255)

# Image (path must exist)
# doc.add_picture("chart.png", width=Inches(5))
# doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER

# Page break
doc.add_page_break()
doc.add_heading("2. Conclusion", level=1)
doc.add_paragraph("Closing text.")

# Header and footer
sec.header.paragraphs[0].text = "Project Report"
fp = sec.footer.paragraphs[0]
fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
def add_field(par, instr):
    r = par.add_run()
    for tag, txt in (("begin", None), (None, instr), ("end", None)):
        if tag:
            el = OxmlElement("w:fldChar"); el.set(qn("w:fldCharType"), tag)
        else:
            el = OxmlElement("w:instrText"); el.set(qn("xml:space"), "preserve"); el.text = txt
        r._r.append(el)
fp.add_run("Page "); add_field(fp, "PAGE")

doc.core_properties.title = "Project Report"
doc.core_properties.author = "Author"
doc.save(OUT)
print("Saved", OUT)
```

## Edit an existing .docx
```python
from docx import Document
doc = Document("input.docx")

# Find and replace (works per run so formatting is kept; if a phrase is split
# across runs, join the paragraph text and rewrite the first run)
def replace_in_paragraph(p, old, new):
    if old in p.text:
        full = p.text.replace(old, new)
        for r in p.runs[1:]:
            r._r.getparent().remove(r._r)
        if p.runs:
            p.runs[0].text = full
        else:
            p.add_run(full)

for p in doc.paragraphs:
    replace_in_paragraph(p, "{{NAME}}", "Siva")
for t in doc.tables:
    for row in t.rows:
        for c in row.cells:
            for p in c.paragraphs:
                replace_in_paragraph(p, "{{NAME}}", "Siva")
doc.save("edited.docx")
```
Keep the original file untouched; always save to a new name.

## Read a .docx
```python
from docx import Document
d = Document("input.docx")
for p in d.paragraphs:
    print(f"[{p.style.name}] {p.text}")
for ti, t in enumerate(d.tables):
    print(f"--- table {ti} ---")
    for row in t.rows:
        print([c.text for c in row.cells])
```
Or with pandoc if installed: `pandoc input.docx -t markdown`.

## Verification
```powershell
python -c "from docx import Document; d=Document('outputs/document.docx'); print(len(d.paragraphs),'paragraphs',len(d.tables),'tables')"
# Optional visual check, only if LibreOffice is installed (Get-Command soffice):
soffice --headless --convert-to pdf --outdir scratch outputs/document.docx
# then render the PDF pages with pypdfium2 (see the pdf-create skill) and look at them
```

## Gotchas
- Never type "•" or "1." manually; use `List Bullet` / `List Number` styles.
- `doc.add_heading(level=0)` is the Title style; levels 1-3 are Heading 1-3.
- Set East-Asian font (`w:eastAsia`) for Japanese or Chinese text, otherwise a fallback font is used.
- Table cell text with `\n` makes line breaks inside the cell; paragraphs need `cell.add_paragraph()`.
- python-docx cannot do tracked changes or a real table of contents. For a TOC insert a field and tell the user to press F9 / "Update field" in Word.
- Images must be PNG or JPG; set only `width` to keep the aspect ratio.
