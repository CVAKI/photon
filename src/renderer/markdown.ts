export type Block =
  | { type: 'heading'; level: number; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'code'; text: string }
  | { type: 'para'; text: string }

const ITEM = /^\s*(?:([-*+])|\d+[.)])\s+(.*)$/

/** A skill's text without its front-matter. */
export function skillBody(content: string): string {
  return content.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, '')
}

/** Headings, lists, fenced code and paragraphs: what skill files use. */
export function parseBlocks(source: string): Block[] {
  const lines = source.split(/\r?\n/)
  const blocks: Block[] = []
  let para: string[] = []
  const flush = (): void => {
    if (para.length) blocks.push({ type: 'para', text: para.join(' ') })
    para = []
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    const item = ITEM.exec(line)
    if (line.trimStart().startsWith('```')) {
      flush()
      const code: string[] = []
      while (++i < lines.length && !lines[i]!.trimStart().startsWith('```')) code.push(lines[i]!)
      blocks.push({ type: 'code', text: code.join('\n') })
    } else if (heading) {
      flush()
      blocks.push({ type: 'heading', level: heading[1]!.length, text: heading[2]! })
    } else if (item) {
      flush()
      const ordered = !item[1]
      const last = blocks.at(-1)
      if (last?.type === 'list' && last.ordered === ordered) last.items.push(item[2]!)
      else blocks.push({ type: 'list', ordered, items: [item[2]!] })
    } else if (!line.trim()) {
      flush()
    } else {
      para.push(line.trim())
    }
  }
  flush()
  return blocks
}
