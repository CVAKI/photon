const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
  copy: '©',
  reg: '®',
  trade: '™',
  laquo: '«',
  raquo: '»',
  bull: '•',
  middot: '·',
  times: '×',
  euro: '€',
  pound: '£',
  deg: '°'
}

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1]!.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      try {
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m
      } catch {
        return m
      }
    }
    return NAMED[e.toLowerCase()] ?? m
  })
}

const VOID = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr'
])
const DROP_TAGS = new Set([
  'nav',
  'header',
  'footer',
  'aside',
  'form',
  'button',
  'select',
  'dialog',
  'menu'
])
const NOISE_WORDS = new Set([
  'nav',
  'navbar',
  'navigation',
  'menu',
  'footer',
  'sidebar',
  'cookie',
  'cookies',
  'consent',
  'banner',
  'advert',
  'advertisement',
  'ads',
  'ad',
  'promo',
  'popup',
  'modal',
  'share',
  'sharing',
  'social',
  'breadcrumb',
  'breadcrumbs',
  'newsletter',
  'subscribe',
  'related',
  'comments',
  'toc'
])
/** Inline elements are never dropped by their class names: those names are too often about styling. */
const INLINE = new Set([
  'span',
  'a',
  'em',
  'strong',
  'b',
  'i',
  'u',
  'code',
  'small',
  'label',
  'sup',
  'sub',
  'mark',
  'kbd',
  'abbr',
  'time',
  'samp',
  'var',
  'cite'
])
const NOISE_ROLES = new Set([
  'navigation',
  'banner',
  'complementary',
  'contentinfo',
  'search',
  'dialog'
])
const BLOCK = new Set([
  'p',
  'div',
  'section',
  'article',
  'main',
  'ul',
  'ol',
  'li',
  'tr',
  'table',
  'blockquote',
  'pre',
  'hr',
  'dl',
  'dt',
  'dd',
  'figure',
  'figcaption',
  'details',
  'summary',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'br'
])

const attrOf = (tag: string, name: string): string => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : ''
}

function isHidden(tag: string): boolean {
  return /\saria-hidden\s*=\s*["']?true/i.test(tag) || /\shidden(\s|>|=|\/)/i.test(tag)
}

/** Menus, banners, ads and the like, by role, class or id. */
function isNoise(tag: string): boolean {
  if (NOISE_ROLES.has(attrOf(tag, 'role').toLowerCase())) return true
  const words = `${attrOf(tag, 'class')} ${attrOf(tag, 'id')}`.toLowerCase().split(/[^a-z0-9]+/)
  return words.some((w) => NOISE_WORDS.has(w))
}

const textLen = (html: string): number =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim().length

export interface Readable {
  title: string
  text: string
}

const LINK_LIMIT = 40

/** A link as a full address, or '' for anchors, scripts and mail links. */
function absoluteLink(href: string, base: string): string {
  if (!href || /^(#|javascript:|mailto:|tel:)/i.test(href)) return ''
  try {
    return new URL(href, base).href
  } catch {
    return ''
  }
}

/**
 * Turns a web page into readable text: the main content, with headings, lists and links, without
 * menus, footers, scripts, cookie banners and the like. No library: a small tag walker.
 */
export function extractReadable(html: string, baseUrl: string): Readable {
  const title = decodeEntities(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  let doc = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(
      /<(script|style|noscript|template|svg|iframe|object|canvas|head)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
      ''
    )
  const body = /<body\b[^>]*>([\s\S]*)/i.exec(doc)?.[1] ?? doc
  // prefer the main content block, unless it turns out to be tiny
  const blocks = [...body.matchAll(/<(main|article)\b[^>]*>[\s\S]*?<\/\1\s*>/gi)].map((m) => m[0])
  const best = blocks.sort((a, b) => textLen(b) - textLen(a))[0]
  doc = best && textLen(best) >= 200 ? best : body

  const out: string[] = []
  const stack: string[] = []
  let skipAt = -1
  let pre = 0
  let cell = 0
  let links = 0
  let href = ''
  let linkText = ''
  let inLink = false
  const push = (s: string): void => {
    if (inLink) linkText += s
    else out.push(s)
  }
  const nl = (): void => {
    if (inLink) linkText += ' '
    else if (cell > 0) out.push(' ')
    else if (out.length && out[out.length - 1] !== '\n') out.push('\n')
  }
  const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>|([^<]+)|</g
  for (const m of doc.matchAll(tagRe)) {
    if (m[4] !== undefined) {
      if (skipAt >= 0) continue
      const raw = decodeEntities(m[4])
      push(pre ? raw : raw.replace(/\s+/g, ' '))
      continue
    }
    if (!m[2]) continue
    const closing = m[1] === '/'
    const name = m[2].toLowerCase()
    const rest = m[3] ?? ''
    if (closing) {
      const at = stack.lastIndexOf(name)
      if (at < 0) continue
      stack.length = at
      if (skipAt >= 0) {
        if (stack.length <= skipAt) skipAt = -1
        continue
      }
      if (name === 'pre') {
        pre = Math.max(0, pre - 1)
        push('\n```')
      }
      if (name === 'a' && inLink) {
        inLink = false
        const t = linkText.replace(/\s+/g, ' ').trim()
        linkText = ''
        const abs = absoluteLink(href, baseUrl)
        if (t && abs && t.length >= 2 && links < LINK_LIMIT) {
          const md = `[${t}](${abs})`
          if (out[out.length - 1] !== md) {
            links++
            out.push(md)
          }
        } else out.push(t)
      }
      if (name === 'td' || name === 'th') cell = Math.max(0, cell - 1)
      if (BLOCK.has(name)) nl()
      continue
    }
    const selfClosed = VOID.has(name) || /\/\s*$/.test(rest)
    if (skipAt >= 0) {
      if (!selfClosed) stack.push(name)
      continue
    }
    if (!selfClosed) stack.push(name)
    if (
      DROP_TAGS.has(name) ||
      isHidden(rest) ||
      (pre === 0 && !INLINE.has(name) && isNoise(rest))
    ) {
      if (!selfClosed) skipAt = stack.length - 1
      continue
    }
    if (name === 'img') {
      const alt = decodeEntities(attrOf(rest, 'alt')).trim()
      if (alt.length > 2) push(`[image: ${alt}]`)
      continue
    }
    if (BLOCK.has(name)) nl()
    if (/^h[1-6]$/.test(name)) push('#'.repeat(Number(name[1])) + ' ')
    else if (name === 'li') push('- ')
    else if (name === 'pre') {
      push('```\n')
      pre++
    } else if (name === 'td' || name === 'th') {
      cell++
      push(' | ')
    } else if (name === 'a' && !inLink) {
      inLink = true
      linkText = ''
      href = decodeEntities(attrOf(rest, 'href'))
    }
  }
  if (inLink) out.push(linkText) // an unclosed link
  const text = out
    .join('')
    .split('\n')
    .map((l) => (l.includes('```') ? l : l.replace(/[ \t]+/g, ' ').trim()))
    .filter((l, i, all) => l !== '' || (all[i - 1] ?? '') !== '')
    .filter((l, i, all) => l === '' || l !== all[i - 1])
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { title, text }
}
