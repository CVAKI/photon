/**
 * Windows PowerShell 5.1 has no `&&` and `||`. Models write them anyway and burn steps on the error. For the plain
 * cases this turns `a && b` into `a; if ($?) { b }` (and `a || b` into `a; if (-not $?) { b }`) BEFORE the safety
 * gate, so the approval card and the audit log show the command that really runs. Anything it is not sure about
 * (several different operators, an `&&` inside quotes, braces or brackets) is left alone, and the old hint applies.
 */
export interface Rewritten {
  command: string
  note: string
}

interface Cut {
  parts: string[]
  ops: ('&&' | '||')[]
}

/** Splits at top-level `&&` / `||`. Returns null when there are none, or when the text has constructs we do not parse. */
function cut(text: string): Cut | null {
  if (/@['"]\s*$/m.test(text) || /^\s*['"]@/m.test(text)) return null // here-strings
  const parts: string[] = []
  const ops: ('&&' | '||')[] = []
  let cur = ''
  let quote = ''
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    const n = text[i + 1]
    if (quote) {
      cur += c
      if (quote === '"' && c === '`' && n !== undefined) cur += text[++i]
      else if (c === quote) {
        if (n === quote) cur += text[++i]
        else quote = ''
      }
      continue
    }
    if (c === '`' && n !== undefined) {
      cur += c + text[++i]
      continue
    }
    if (c === "'" || c === '"') {
      quote = c
      cur += c
      continue
    }
    if (c === '(' || c === '{' || c === '[') depth++
    else if (c === ')' || c === '}' || c === ']') depth = Math.max(0, depth - 1)
    if (depth === 0 && ((c === '&' && n === '&') || (c === '|' && n === '|'))) {
      parts.push(cur)
      ops.push(c === '&' ? '&&' : '||')
      cur = ''
      i++
      continue
    }
    cur += c
  }
  if (quote || depth !== 0) return null
  parts.push(cur)
  return ops.length ? { parts, ops } : null
}

export function fixPowerShellChains(command: string): Rewritten | null {
  const c = cut(command)
  if (!c) return null
  const parts = c.parts.map((p) => p.trim())
  // `x; a && b` is fine (&& binds to a), but `a && b; c` would move c inside the if
  if (
    parts.some((p) => !p) ||
    parts.slice(1).some((p) => /[;\n]/.test(p.replace(/(['"]).*?\1/g, '')))
  )
    return null
  const op = c.ops[0]!
  if (c.ops.some((o) => o !== op)) return null
  // a || b || c is rare and means something else; only one `||` is rewritten
  if (op === '||' && c.ops.length > 1) return null
  const cond = op === '&&' ? '$?' : '-not $?'
  // a && b && c  ->  a; if ($?) { b; if ($?) { c } }   (a skipped `if` would leave $? true, so the tests are nested)
  let tail = parts[parts.length - 1]!
  for (let i = parts.length - 2; i >= 1; i--) tail = `${parts[i]}; if (${cond}) { ${tail} }`
  const out = `${parts[0]}; if (${cond}) { ${tail} }`
  return {
    command: out,
    note: `[note: Windows PowerShell 5.1 has no \`${op}\`, so the app ran it as: ${out}]`
  }
}
