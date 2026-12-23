---
name: xlsx-create
description: Use this skill when a spreadsheet (.xlsx or .csv) is the input or output. Triggers include creating Excel files, adding formulas, formatting, charts, cleaning messy tabular data, converting CSV to Excel, or editing an existing workbook. Do not use when the main deliverable is a Word, PDF or HTML file.
---

> **In Photon (Windows PowerShell 5.1, no bash):** create files with `write_file`, then run Python with `python path\file.py` (not `python3`, not heredocs). Save deliverables in `outputs\` and scratch files in `scratch\` inside the workspace (first: `New-Item -ItemType Directory -Force outputs, scratch`). Linux tools (`apt-get`, `ls`, `grep`, `sed`, `head`) do not exist: use `pip install` for Python packages and `find_tool` for programs. Say a file exists only after you have listed it.

# XLSX Skill (openpyxl + pandas)

## Tool choice
| Task | Tool |
|------|------|
| Formulas, formatting, charts, editing existing workbook | `openpyxl` |
| Bulk data in or out, cleaning, pivots | `pandas` |
| Quick preview of a sheet | `pandas.read_excel(...).head()` |

## Setup
```powershell
python -c "import openpyxl, pandas" 2>$null; if ($LASTEXITCODE -ne 0) { pip install openpyxl pandas }
```

## Rules for every workbook
1. **Use formulas, not hardcoded results.** Write `ws["B10"] = "=SUM(B2:B9)"`, never the Python-computed total.
2. Put assumptions and inputs in clearly labelled cells, not buried inside formulas.
3. Use one professional font (Arial or Calibri) and consistent number formats.
4. Freeze header rows, set column widths, add filters for tables.
5. If you create a template for someone to fill, add a short legend and one example row.
6. When editing an existing file, match its existing style and never overwrite its formulas.

## Create a formatted workbook with formulas and a chart
```python
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter
from openpyxl.chart import BarChart, Reference

OUT = "outputs/sales.xlsx"
wb = Workbook()
ws = wb.active
ws.title = "Sales"

headers = ["Month", "Units", "Price", "Revenue"]
ws.append(headers)
data = [("Jan", 120, 9.5), ("Feb", 150, 9.5), ("Mar", 90, 10.0), ("Apr", 180, 10.0)]
for i, (m, u, p) in enumerate(data, start=2):
    ws.append([m, u, p, f"=B{i}*C{i}"])          # formula per row

last = len(data) + 1
ws.append(["Total", f"=SUM(B2:B{last})", None, f"=SUM(D2:D{last})"])

# Styling
thin = Side(style="thin", color="C8D0DC")
for c in ws[1]:
    c.font = Font(name="Arial", bold=True, color="FFFFFF")
    c.fill = PatternFill("solid", fgColor="1F3A5F")
    c.alignment = Alignment(horizontal="center")
for row in ws.iter_rows(min_row=2, max_row=last + 1):
    for c in row:
        c.font = Font(name="Arial", bold=(row[0].value == "Total"))
        c.border = Border(top=thin, bottom=thin, left=thin, right=thin)
for r in range(2, last + 2):
    ws[f"C{r}"].number_format = '"$"#,##0.00'
    ws[f"D{r}"].number_format = '"$"#,##0.00'
    ws[f"B{r}"].number_format = "#,##0"

ws.freeze_panes = "A2"
ws.auto_filter.ref = f"A1:D{last}"
for i, w in enumerate([12, 10, 10, 14], start=1):
    ws.column_dimensions[get_column_letter(i)].width = w

# Chart
ch = BarChart()
ch.title = "Revenue by month"
ch.y_axis.title = "Revenue"
ch.add_data(Reference(ws, min_col=4, min_row=1, max_row=last), titles_from_data=True)
ch.set_categories(Reference(ws, min_col=1, min_row=2, max_row=last))
ch.width, ch.height = 16, 8
ws.add_chart(ch, "F2")

wb.save(OUT)
print("Saved", OUT)
```

## Recalculate formulas (important)
openpyxl writes formulas but does not compute them, so readers using cached values (pandas, previews) see empty cells until the file is opened in Excel. To compute and check for errors:
```powershell
soffice --headless --convert-to xlsx --outdir scratch/recalc outputs/sales.xlsx   # needs LibreOffice; if it is not installed, skip this section
```
Then save this as `scratch/check.py` and run `python scratch/check.py`:
```python
from openpyxl import load_workbook
wb = load_workbook("scratch/recalc/sales.xlsx", data_only=True)
errs = []
for ws in wb:
    for row in ws.iter_rows():
        for c in row:
            if isinstance(c.value, str) and c.value.startswith("#"):
                errs.append((ws.title, c.coordinate, c.value))
print("errors:", errs or "none")
```
Fix any `#REF!`, `#DIV/0!`, `#NAME?`, `#VALUE!` before delivering. Deliver the recalculated copy if you want cached values stored.

## Read and edit an existing workbook
```python
from openpyxl import load_workbook
wb = load_workbook("input.xlsx")              # formulas as strings
vals = load_workbook("input.xlsx", data_only=True)   # cached values
ws = wb["Sheet1"]
print(ws.dimensions, ws["A1"].value)
ws["E2"] = "=B2*C2"
wb.save("edited.xlsx")                        # save under a new name
```

## pandas for bulk work
```python
import pandas as pd
df = pd.read_csv("data.csv")
df["date"] = pd.to_datetime(df["date"], errors="coerce")
df = df.dropna(how="all").drop_duplicates()
summary = df.groupby("category", as_index=False)["amount"].sum()

with pd.ExcelWriter("outputs/report.xlsx", engine="openpyxl") as xw:
    df.to_excel(xw, sheet_name="Data", index=False)
    summary.to_excel(xw, sheet_name="Summary", index=False)
```
After writing with pandas, re-open with openpyxl for styling.

## Conditional formatting and data validation
```python
from openpyxl.formatting.rule import CellIsRule
from openpyxl.worksheet.datavalidation import DataValidation
ws.conditional_formatting.add("D2:D100", CellIsRule(operator="lessThan", formula=["100"], fill=PatternFill("solid", bgColor="F8CBAD")))
dv = DataValidation(type="list", formula1='"Yes,No,Maybe"', allow_blank=True)
ws.add_data_validation(dv); dv.add("E2:E100")
```

## Gotchas
- `ws.append` adds rows after the last used row; use `ws.cell(row, col, value)` for exact placement.
- Sheet names max 31 characters, no `/ \ ? * [ ]`.
- Dates: write real `datetime` objects and set `number_format = "yyyy-mm-dd"`.
- Cross-sheet formula syntax: `='Sheet Name'!A1`.
- CSV output: `df.to_csv(path, index=False, encoding="utf-8-sig")` so Excel reads Unicode correctly.
- Large files (100k+ rows): use `openpyxl` write-only mode or pandas.
