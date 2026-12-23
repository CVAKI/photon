import codeDebugging from './defaults/code-debugging.md?raw'
import dataAnalysis from './defaults/data-analysis.md?raw'
import docxCreate from './defaults/docx-create.md?raw'
import fileReading from './defaults/file-reading.md?raw'
import frontendDesign from './defaults/frontend-design.md?raw'
import pdfCreate from './defaults/pdf-create.md?raw'
import pdfReadingOcr from './defaults/pdf-reading-ocr.md?raw'
import pptxCreate from './defaults/pptx-create.md?raw'
import skillCreator from './defaults/skill-creator.md?raw'
import webResearch from './defaults/web-research.md?raw'
import xlsxCreate from './defaults/xlsx-create.md?raw'

/**
 * The default skills. The first two come from 06-artifacts; the rest are the agent skills pack (documents, files,
 * data, research, debugging), adapted to Windows PowerShell and Photon's tools. The Markdown sources are in ./defaults.
 * SkillService writes each one to the global folder once (see its constructor), so edits and deletions are kept.
 */
export const SAMPLE_SKILLS: Record<string, string> = {
  'code-review':
    '---\nname: code-review\ndescription: Review code in the workspace for bugs, security issues and style; produce a prioritized list. Use when the user asks for a review or "check my code".\n---\n# Code Review\n1. `list_dir` and `search_files` to find changed or relevant files.\n2. Read each file fully before commenting.\n3. Report in this order: Bugs, Security, Performance, Readability. Each item: file:line, problem, fix.\n4. If tests exist, run them with `run_command` and include results.\n5. Offer to apply fixes; use `edit_file` only after the user agrees.\n',
  'git-tool-hunter':
    '---\nname: git-tool-hunter\ndescription: Find and safely install a tool or library from GitHub, npm, PyPI or winget when a capability is missing.\n---\n# Tool Hunter\n1. State the capability needed in one sentence.\n2. Call `find_tool` with 2-3 differently worded queries.\n3. Compare candidates: maintenance (last commit), stars/downloads, license, size, install method.\n4. Present the top 2 with evidence and ask for approval.\n5. Install into the tools folder or workspace (never globally unless asked). Pin the version.\n6. Verify (`--version` or a tiny import/run test). Record via the registry. If it fails, read the error and try the next candidate.\n',
  'code-debugging': codeDebugging,
  'data-analysis': dataAnalysis,
  'docx-create': docxCreate,
  'file-reading': fileReading,
  'frontend-design': frontendDesign,
  'pdf-create': pdfCreate,
  'pdf-reading-ocr': pdfReadingOcr,
  'pptx-create': pptxCreate,
  'skill-creator': skillCreator,
  'web-research': webResearch,
  'xlsx-create': xlsxCreate
}
