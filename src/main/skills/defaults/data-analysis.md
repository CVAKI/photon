---
name: data-analysis
description: Use this skill when the user gives a dataset (CSV, Excel, JSON, database export) and wants it cleaned, explored, summarized, analyzed, or charted. Triggers include "analyze this data", "find trends", "clean this CSV", "make a chart", "pivot", "statistics", "correlation".
---

> **In Photon (Windows PowerShell 5.1, no bash):** create files with `write_file`, then run Python with `python path\file.py` (not `python3`, not heredocs). Save deliverables in `outputs\` and scratch files in `scratch\` inside the workspace (first: `New-Item -ItemType Directory -Force outputs, scratch`). Linux tools (`apt-get`, `ls`, `grep`, `sed`, `head`) do not exist: use `pip install` for Python packages and `find_tool` for programs. Say a file exists only after you have listed it.

# Data Analysis Skill (pandas + matplotlib)

## Workflow
1. **Load and inspect**: shape, dtypes, head, missing values, duplicates.
2. **Clean**: types, whitespace, duplicates, missing values, outliers (document every change).
3. **Analyze**: answer the user's actual question first; do extra exploration after.
4. **Visualize**: one clear chart per insight.
5. **Report**: findings in plain language with the numbers, assumptions, and caveats. Save cleaned data and charts as files.

## Setup
```powershell
python -c "import pandas, matplotlib" 2>$null; if ($LASTEXITCODE -ne 0) { pip install pandas matplotlib seaborn scipy openpyxl }
```

## 1. Load and inspect
```python
import pandas as pd, numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

df = pd.read_csv("data.csv", encoding_errors="replace")
print(df.shape)
print(df.dtypes)
print(df.head(10))
print(df.isna().sum().sort_values(ascending=False).head(15))
print("duplicates:", df.duplicated().sum())
print(df.describe(include="all").T)
```

## 2. Clean
```python
df.columns = (df.columns.str.strip().str.lower()
              .str.replace(r"[^0-9a-z]+", "_", regex=True).str.strip("_"))
df = df.drop_duplicates()

# strings
for c in df.select_dtypes("object"):
    df[c] = df[c].astype("string").str.strip()

# numbers stored as text: "$1,200" -> 1200
df["amount"] = pd.to_numeric(df["amount"].astype(str).str.replace(r"[^\d.\-]", "", regex=True), errors="coerce")

# dates
df["date"] = pd.to_datetime(df["date"], errors="coerce")

# missing values: choose deliberately and say what you chose
df["amount"] = df["amount"].fillna(df["amount"].median())
df = df.dropna(subset=["date"])

# outliers by IQR (flag, do not silently delete)
q1, q3 = df["amount"].quantile([.25, .75]); iqr = q3 - q1
df["is_outlier"] = ~df["amount"].between(q1 - 1.5 * iqr, q3 + 1.5 * iqr)
print("outliers:", df["is_outlier"].sum())
```

## 3. Analyze
```python
# group summary
by_cat = df.groupby("category").agg(total=("amount", "sum"), avg=("amount", "mean"), n=("amount", "size")).sort_values("total", ascending=False)

# time trend
monthly = df.set_index("date").resample("MS")["amount"].sum()
growth = monthly.pct_change().mul(100).round(1)

# pivot
pivot = df.pivot_table(index="category", columns=df["date"].dt.to_period("M"), values="amount", aggfunc="sum", fill_value=0)

# correlation (numeric columns only)
corr = df.select_dtypes("number").corr()

# significance test example (two groups)
from scipy import stats
a = df.loc[df.group == "A", "amount"]; b = df.loc[df.group == "B", "amount"]
t, p = stats.ttest_ind(a, b, equal_var=False, nan_policy="omit")
print(f"t={t:.2f}, p={p:.4f}")
```
Correlation is not causation; mention sample size when percentages come from small groups.

## 4. Charts
```python
import os
os.makedirs("outputs", exist_ok=True)

fig, ax = plt.subplots(figsize=(8, 4.5), dpi=200)
monthly.plot(ax=ax, marker="o", color="#1f3a5f")
ax.set_title("Monthly total"); ax.set_xlabel(""); ax.set_ylabel("Amount")
ax.grid(alpha=.3); fig.tight_layout()
fig.savefig("outputs/monthly_total.png"); plt.close(fig)

fig, ax = plt.subplots(figsize=(7, 4), dpi=200)
by_cat["total"].head(10).sort_values().plot.barh(ax=ax, color="#2e86de")
ax.set_title("Top categories by total"); fig.tight_layout()
fig.savefig("outputs/top_categories.png"); plt.close(fig)
```
Chart rules: title says the insight, label axes with units, sort bars, avoid 3D and pie charts with more than 5 slices, start bar axes at zero.

## 5. Save outputs
```python
df.to_csv("outputs/cleaned.csv", index=False, encoding="utf-8-sig")
with pd.ExcelWriter("outputs/analysis.xlsx") as xw:
    df.to_excel(xw, "cleaned", index=False); by_cat.to_excel(xw, "by_category"); pivot.to_excel(xw, "pivot")
```

## Report template
- **Question**: what was asked
- **Data**: rows, columns, date range, what was removed or filled and why
- **Findings**: 3-5 bullets with exact numbers
- **Caveats**: missing data, small samples, assumptions
- **Files**: list of outputs

## Gotchas
- Always use `errors="coerce"` when converting, then check how many became NaN.
- `groupby(...).mean()` ignores NaN; counts may differ from row counts.
- Never drop rows silently; print before and after counts.
- Use `matplotlib.use("Agg")` in headless environments.
- For big data (millions of rows) use `usecols`, `dtype`, `chunksize`, or DuckDB (`pip install duckdb`).
