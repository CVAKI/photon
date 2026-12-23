export type Align = 'left' | 'center' | 'right' | null

export type Block =
  | { type: 'heading'; level: number; text: string }
  | { type: 'list'; ordered: boolean; items: string[]; depths?: number[]; start?: number }
  | { type: 'code'; text: string; lang?: string }
  | { type: 'para'; text: string }
  | { type: 'table'; head: string[]; align: Align[]; rows: string[][] }
  | { type: 'quote'; blocks: Block[] }
  | { type: 'hr' }

export interface ParseOptions {
  /** Keep single line breaks inside a paragraph (chat); skill files join them with a space. */
  breaks?: boolean
}

const ITEM = /^(\s*)(?:([-*+])|(\d+)[.)])\s+(.*)$/
const HR = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/
const TABLE_SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/

/** A skill's text without its front-matter. */
export function skillBody(content: string): string {
  return content.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, '')
}

/** Cells of one table row; `\|` stays a literal pipe. */
function splitRow(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  return s.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim())
}

const isTableStart = (line: string, next: string | undefined): boolean =>
  line.includes('|') && next !== undefined && next.includes('-') && TABLE_SEP.test(next)

/**
 * Headings, lists (nested by indent), fenced code, tables, quotes, rules and paragraphs.
 * Tolerant of half-written text, because chat replies are parsed while they stream.
 */
export function parseBlocks(source: string, opts: ParseOptions = {}): Block[] {
  const lines = source.split(/\r?\n/)
  const blocks: Block[] = []
  let para: string[] = []
  const flush = (): void => {
    if (para.length) blocks.push({ type: 'para', text: para.join(opts.breaks ? '\n' : ' ') })
    para = []
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const trimmed = line.trimStart()
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    const item = ITEM.exec(line)
    if (trimmed.startsWith('```')) {
      flush()
      const lang = trimmed.replace(/^`+/, '').trim().split(/\s+/)[0] ?? ''
      const code: string[] = []
      while (++i < lines.length && !lines[i]!.trimStart().startsWith('```')) code.push(lines[i]!)
      const text = code.join('\n')
      blocks.push(lang ? { type: 'code', text, lang } : { type: 'code', text })
    } else if (heading) {
      flush()
      blocks.push({
        type: 'heading',
        level: heading[1]!.length,
        text: heading[2]!.replace(/\s+#+\s*$/, '')
      })
    } else if (HR.test(line)) {
      flush()
      blocks.push({ type: 'hr' })
    } else if (isTableStart(line, lines[i + 1])) {
      flush()
      const head = splitRow(line)
      const align = splitRow(lines[i + 1]!).map((c): Align => {
        const l = c.startsWith(':')
        const r = c.endsWith(':')
        return l && r ? 'center' : r ? 'right' : l ? 'left' : null
      })
      const rows: string[][] = []
      i += 1
      while (i + 1 < lines.length && lines[i + 1]!.trim() && lines[i + 1]!.includes('|')) {
        rows.push(splitRow(lines[++i]!))
      }
      blocks.push({ type: 'table', head, align, rows })
    } else if (trimmed.startsWith('>')) {
      flush()
      const inner: string[] = [line.replace(/^\s*>\s?/, '')]
      while (i + 1 < lines.length && lines[i + 1]!.trimStart().startsWith('>')) {
        inner.push(lines[++i]!.replace(/^\s*>\s?/, ''))
      }
      blocks.push({ type: 'quote', blocks: parseBlocks(inner.join('\n'), opts) })
    } else if (item) {
      flush()
      const ordered = !item[2]
      const depth = Math.min(3, Math.floor(item[1]!.replace(/\t/g, '    ').length / 2))
      const last = blocks.at(-1)
      if (last?.type === 'list' && last.ordered === ordered) {
        const depths = last.depths ?? last.items.map(() => 0)
        last.items.push(item[4]!)
        depths.push(depth)
        if (depths.some((d) => d > 0)) last.depths = depths
      } else {
        const list: Block = { type: 'list', ordered, items: [item[4]!] }
        if (depth > 0) list.depths = [depth]
        if (ordered && Number(item[3]) > 1) list.start = Number(item[3])
        blocks.push(list)
      }
    } else if (!line.trim()) {
      flush()
    } else {
      para.push(line.trim())
    }
  }
  flush()
  return blocks
}

// ---- inline ----

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'code'; v: string }
  | { t: 'bold'; c: Inline[] }
  | { t: 'em'; c: Inline[] }
  | { t: 'del'; c: Inline[] }
  | { t: 'link'; href: string; c: Inline[] }

/** Only web links are made clickable: never javascript:, file: or data:. */
export const safeHref = (url: string): string | null => {
  try {
    const u = new URL(url)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null
  } catch {
    return null
  }
}

/** Sentence punctuation and unbalanced closing brackets do not belong to a bare address. */
function trimUrl(url: string): string {
  let u = url
  for (;;) {
    const last = u.at(-1)
    if (!last) return u
    if (/[.,;:!?'"\]]/.test(last)) u = u.slice(0, -1)
    else if (last === ')' && u.split('(').length < u.split(')').length) u = u.slice(0, -1)
    else return u
  }
}

type Hit = { node: Inline; len: number } | null
const RULES: { re: RegExp; make: (m: RegExpExecArray, depth: number) => Hit }[] = [
  { re: /^`([^`\n]+)`/, make: (m) => ({ node: { t: 'code', v: m[1]! }, len: m[0].length }) },
  {
    re: /^\[([^\]\n]+)\]\(\s*<?(https?:\/\/[^\s)>]+)>?\s*\)/,
    make: (m, d) => {
      const href = safeHref(m[2]!)
      return href
        ? { node: { t: 'link', href, c: parseInline(m[1]!, d + 1) }, len: m[0].length }
        : null
    }
  },
  {
    re: /^<(https?:\/\/[^\s<>]+)>/,
    make: (m) => {
      const href = safeHref(m[1]!)
      return href
        ? { node: { t: 'link', href, c: [{ t: 'text', v: m[1]! }] }, len: m[0].length }
        : null
    }
  },
  {
    re: /^\*\*(?=\S)(.+?)(?<=\S)\*\*(?!\*)/,
    make: (m, d) => ({ node: { t: 'bold', c: parseInline(m[1]!, d + 1) }, len: m[0].length })
  },
  {
    re: /^__(?=\S)(.+?)(?<=\S)__(?!\w)/,
    make: (m, d) => ({ node: { t: 'bold', c: parseInline(m[1]!, d + 1) }, len: m[0].length })
  },
  {
    re: /^~~(?=\S)(.+?)(?<=\S)~~/,
    make: (m, d) => ({ node: { t: 'del', c: parseInline(m[1]!, d + 1) }, len: m[0].length })
  },
  {
    re: /^\*(?=[^\s*])([^*\n]+?)(?<=[^\s*])\*(?!\*)/,
    make: (m, d) => ({ node: { t: 'em', c: parseInline(m[1]!, d + 1) }, len: m[0].length })
  },
  {
    re: /^_(?=[^\s_])([^_\n]+?)(?<=[^\s_])_(?!\w)/,
    make: (m, d) => ({ node: { t: 'em', c: parseInline(m[1]!, d + 1) }, len: m[0].length })
  },
  {
    re: /^https?:\/\/[^\s<>"]+/,
    make: (m) => {
      const url = trimUrl(m[0])
      const href = safeHref(url)
      return href
        ? { node: { t: 'link', href, c: [{ t: 'text', v: url }] }, len: url.length }
        : null
    }
  }
]

/** Bold, italic, strike, `code`, [text](url), <url> and bare web addresses. No HTML is ever produced. */
export function parseInline(text: string, depth = 0): Inline[] {
  const out: Inline[] = []
  let buf = ''
  const flushText = (): void => {
    if (buf) out.push({ t: 'text', v: buf })
    buf = ''
  }
  let i = 0
  while (i < text.length) {
    const ch = text[i]!
    if (ch === '\\' && i + 1 < text.length && /[\\`*_{}[\]()#+\-.!|~<>]/.test(text[i + 1]!)) {
      buf += text[i + 1]
      i += 2
      continue
    }
    let hit: Hit = null
    if (depth < 4 && '`[<*_~h'.includes(ch)) {
      // words stay whole: "snake_case_name" and "xhttps://a" are not formatting or links
      const atEdge = i === 0 || /[^A-Za-z0-9]/.test(text[i - 1]!)
      if (atEdge || ch === '*' || ch === '`' || ch === '~') {
        const rest = text.slice(i)
        for (const rule of RULES) {
          const m = rule.re.exec(rest)
          if (m && (hit = rule.make(m, depth))) break
        }
      }
    }
    if (hit) {
      flushText()
      out.push(hit.node)
      i += hit.len
    } else {
      buf += ch
      i++
    }
  }
  flushText()
  return out
}
