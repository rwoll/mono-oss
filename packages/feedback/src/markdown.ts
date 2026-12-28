// A small Markdown parser that keeps line numbers, so a note can say where it
// points. It returns data, never HTML: raw HTML in a document shows as text, or
// as "not shown" when it's a drawing.
import { createHash } from 'node:crypto'
import type { Block, BlockContent, Inline, Option, Question } from './model.ts'

const MAX_DEPTH = 12

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^`]*)$/
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/
const RULE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/
const ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])([ \t]+|$)(.*)$/
const QUOTE = /^ {0,3}> ?(.*)$/
const TABLE_RULE = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/

/** Raw HTML that starts a block, such as `<div class="diagram">`. */
const HTML = /^ {0,3}<(?:div|figure|svg|p|picture)(?=[\s>])[^>]*>/i

const blank = (line: string | undefined): boolean => line === undefined || !line.trim()
const indentOf = (line: string): number => line.length - line.trimStart().length

/** Questions for the reader, from a ```question block: the question, then `* suggested | why` and `- other | why`. */
export function parseQuestion(text: string): Question | undefined {
  const lines = text.split('\n').map(line => line.trim()).filter(Boolean)
  const ask = lines.filter(line => !/^[-*] /.test(line)).join(' ')
  if (!ask) return undefined
  const options: Option[] = []
  let suggested: number | undefined
  for (const line of lines.filter(candidate => /^[-*] /.test(candidate))) {
    const [option = '', ...why] = line.slice(2).split(' | ')
    if (line.startsWith('*')) suggested ??= options.length
    options.push({ text: option.trim(), ...(why.length ? { why: why.join(' | ').trim() } : {}) })
  }
  return question(ask, options, suggested)
}

export function question(text: string, options: Option[], suggested?: number): Question {
  const id = createHash('sha256').update(JSON.stringify([text, options, suggested])).digest('hex').slice(0, 12)
  return { id, text, options, ...(suggested === undefined ? {} : { suggested }) }
}

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').replaceAll('\t', '    ').split('\n')
  let start = 0
  if (lines[0] === '---') {
    const close = lines.indexOf('---', 1)
    if (close > 0) start = close + 1
  }
  const blocks: Block[] = []
  parseLines(lines.slice(start), start + 1, 0, 0, blocks)
  return blocks
}

/** Parses `lines`, whose first is source line `first`, into `out`. */
function parseLines(lines: string[], first: number, depth: number, quote: number, out: Block[]): void {
  let at = 0
  const push = (from: number, to: number, content: BlockContent): void => {
    out.push({ ...content, line: first + from, end: first + to, depth, quote, source: lines.slice(from, to + 1).join('\n').trim() })
  }
  while (at < lines.length) {
    const line = lines[at] as string
    const from = at
    if (blank(line)) {
      at += 1
      continue
    }

    const fence = FENCE.exec(line)
    if (fence) {
      const mark = fence[1] as string
      const close = new RegExp(`^ {0,3}${mark[0]}{${mark.length},}\\s*$`)
      const indent = indentOf(line)
      const body: string[] = []
      at += 1
      while (at < lines.length && !close.test(lines[at] as string)) {
        const text = lines[at] as string
        body.push(text.slice(Math.min(indent, indentOf(text))))
        at += 1
      }
      const to = Math.min(at, lines.length - 1)
      at += 1
      const lang = (fence[2] ?? '').trim()
      const ask = lang === 'question' ? parseQuestion(body.join('\n')) : undefined
      push(from, to, ask ? { kind: 'question', question: ask } : { kind: 'code', lang, text: body.join('\n') })
      continue
    }

    const heading = HEADING.exec(line)
    if (heading) {
      push(from, from, { kind: 'heading', level: (heading[1] as string).length, c: parseInline((heading[2] ?? '').replace(/[ \t]+#+[ \t]*$/, '').trim()) })
      at += 1
      continue
    }
    if (RULE.test(line)) {
      push(from, from, { kind: 'rule' })
      at += 1
      continue
    }

    if (HTML.test(line)) {
      let to = from
      while (!blank(lines[to + 1])) to += 1
      let text = lines.slice(from, to + 1).join('\n')
      // A drawing can have blank lines in it.
      if (/<svg[\s>]/i.test(text) && !/<\/svg>/i.test(text)) {
        const close = lines.findIndex((candidate, index) => index > to && /<\/svg>/i.test(candidate))
        if (close > 0) to = close
        while (!blank(lines[to + 1])) to += 1
        text = lines.slice(from, to + 1).join('\n')
      }
      if (/<svg[\s>]/i.test(text) || /^\s*<[^>]*\srole=["']?img\b/i.test(text)) {
        push(from, to, { kind: 'drawing', label: (/\saria-label="([^"]*)"/i.exec(text) ?? /<title>([^<]*)/i.exec(text))?.[1]?.replace(/\s+/g, ' ').trim() ?? '' })
        at = to + 1
        continue
      }
    }

    if (QUOTE.test(line) && quote < MAX_DEPTH) {
      const inner: string[] = []
      while (at < lines.length && !blank(lines[at])) {
        const text = lines[at] as string
        const match = QUOTE.exec(text)
        if (!match && startsBlock(text)) break
        inner.push(match ? (match[1] as string) : text)
        at += 1
      }
      parseLines(inner, first + from, depth, quote + 1, out)
      continue
    }

    const item = ITEM.exec(line)
    if (item && depth < MAX_DEPTH) {
      const mark = item[2] as string
      const width = (item[1] as string).length + mark.length + Math.min((item[3] as string).length || 1, 4)
      const inner = [item[4] as string]
      at += 1
      while (at < lines.length) {
        const text = lines[at] as string
        if (blank(text)) {
          let next = at
          while (next < lines.length && blank(lines[next])) next += 1
          if (next >= lines.length || indentOf(lines[next] as string) < width) break
          inner.push('')
        } else if (indentOf(text) >= width) {
          inner.push(text.slice(width))
        } else if (startsBlock(text) || blank(lines[at - 1])) {
          break
        } else {
          inner.push(text.trimStart())
        }
        at += 1
      }
      // The item's own text is what comes before its first nested block.
      let own = 1
      while (own < inner.length && !blank(inner[own]) && !startsBlock(inner[own] as string)) own += 1
      if (startsBlock(inner[0] as string)) own = 0
      const text = inner.slice(0, own).join('\n')
      const task = /^\[([ xX])\][ \t]+/.exec(text)
      push(from, from + Math.max(own, 1) - 1, {
        kind: 'item',
        marker: /\d/.test(mark) ? mark : '•',
        ...(task ? { task: task[1] !== ' ' } : {}),
        c: parseInline(task ? text.slice(task[0].length) : text),
      })
      parseLines(inner.slice(own), first + from + own, depth + 1, quote, out)
      continue
    }

    if (line.includes('|') && TABLE_RULE.test(lines[at + 1] ?? '')) {
      const head = cells(line)
      if (head.length === cells(lines[at + 1] as string).length) {
        const rows: Inline[][][] = []
        at += 2
        while (at < lines.length && !blank(lines[at]) && (lines[at] as string).includes('|')) {
          const row = cells(lines[at] as string)
          rows.push(head.map((_, column) => parseInline(row[column] ?? '')))
          at += 1
        }
        push(from, at - 1, { kind: 'table', head: head.map(cell => parseInline(cell)), rows })
        continue
      }
    }

    at += 1
    let level = 0
    while (at < lines.length && !blank(lines[at])) {
      const text = lines[at] as string
      const underline = /^ {0,3}(=+|-+)[ \t]*$/.exec(text)
      if (underline) {
        level = (underline[1] as string).startsWith('=') ? 1 : 2
        break
      }
      if (startsBlock(text)) break
      at += 1
    }
    const text = lines.slice(from, at).map(part => part.trimStart()).join('\n').trimEnd()
    if (level) {
      push(from, at, { kind: 'heading', level, c: parseInline(text) })
      at += 1
    } else {
      push(from, at - 1, { kind: 'para', c: parseInline(text) })
    }
  }
}

const startsBlock = (line: string): boolean => FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || ITEM.test(line)

function cells(line: string): string[] {
  const row = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '')
  return row.split(/(?<!\\)\|/).map(cell => cell.trim().replaceAll('\\|', '|'))
}

const PUNCTUATION = /[!-/:-@[-`{-~]/

export function parseInline(text: string, level = 0): Inline[] {
  const out: Inline[] = []
  let plain = ''
  const flush = (): void => {
    if (plain) out.push({ t: 'text', v: plain })
    plain = ''
  }
  const add = (node: Inline): void => {
    flush()
    out.push(node)
  }
  const nested = (inner: string): Inline[] => (level < MAX_DEPTH ? parseInline(inner, level + 1) : [{ t: 'text', v: inner }])
  let at = 0
  while (at < text.length) {
    const char = text[at] as string
    const rest = text.slice(at)
    if (char === '\\' && PUNCTUATION.test(text[at + 1] ?? '')) {
      plain += text[at + 1]
      at += 2
      continue
    }
    if (char === '\n') {
      const hard = / {2,}$/.test(plain) || plain.endsWith('\\')
      plain = plain.replace(/(?: +|\\)$/, '')
      if (hard) add({ t: 'br' })
      else plain += ' '
      at += 1
      continue
    }
    if (char === '`') {
      const ticks = (/^`+/.exec(rest) as RegExpExecArray)[0]
      let close = text.indexOf(ticks, at + ticks.length)
      while (close >= 0 && text[close + ticks.length] === '`') close = text.indexOf(ticks, close + (/^`+/.exec(text.slice(close)) as RegExpExecArray)[0].length)
      if (close >= 0) {
        const code = text.slice(at + ticks.length, close).replaceAll('\n', ' ')
        add({ t: 'code', v: /^ .*[^ ].* $/.test(code) ? code.slice(1, -1) : code })
        at = close + ticks.length
      } else {
        plain += ticks
        at += ticks.length
      }
      continue
    }
    if (char === '[' || (char === '!' && text[at + 1] === '[')) {
      const link = readLink(text, char === '!' ? at + 1 : at)
      if (link) {
        add(char === '!' ? { t: 'image', src: link.href, alt: link.label } : { t: 'link', href: link.href, c: nested(link.label) })
        at = link.end
        continue
      }
    }
    if (char === '<') {
      const auto = /^<(https?:\/\/[^\s<>]+)>/.exec(rest)
      if (auto) {
        add({ t: 'link', href: auto[1] as string, c: [{ t: 'text', v: auto[1] as string }] })
        at += auto[0].length
        continue
      }
      const br = /^<br\s*\/?>/i.exec(rest)
      if (br) {
        add({ t: 'br' })
        at += br[0].length
        continue
      }
    }
    if (char === 'h' && !/\w$/.test(plain)) {
      const url = /^https?:\/\/[^\s<>`]*[^\s<>`.,;:!?'")\]*_~]/.exec(rest)
      if (url) {
        add({ t: 'link', href: url[0], c: [{ t: 'text', v: url[0] }] })
        at += url[0].length
        continue
      }
    }
    if (char === '*' || char === '_' || char === '~') {
      const span = readSpan(text, at)
      if (span) {
        add({ t: span.type, c: nested(span.inner) })
        at = span.end
        continue
      }
    }
    plain += char
    at += 1
  }
  flush()
  return out
}

function readLink(text: string, at: number): { label: string; href: string; end: number } | undefined {
  let open = 0
  let close = -1
  for (let index = at; index < text.length; index += 1) {
    if (text[index] === '\\') index += 1
    else if (text[index] === '[') open += 1
    else if (text[index] === ']' && --open === 0) {
      close = index
      break
    }
  }
  if (close < 0 || text[close + 1] !== '(') return undefined
  const target = /^\(\s*(?:<([^<>\n]*)>|((?:[^\s()\\]|\\.|\([^\s()]*\))*))(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/.exec(text.slice(close + 1))
  if (!target) return undefined
  return { label: text.slice(at + 1, close), href: (target[1] ?? target[2] ?? '').replace(/\\([!-/:-@[-`{-~])/g, '$1'), end: close + 1 + target[0].length }
}

function readSpan(text: string, at: number): { type: 'strong' | 'em' | 'del'; inner: string; end: number } | undefined {
  const char = text[at] as string
  const double = text[at + 1] === char
  if (char === '~' && !double) return undefined
  const mark = double ? char + char : char
  const word = /[\p{L}\p{N}]/u
  if (/\s/.test(text[at + mark.length] ?? ' ')) return undefined
  if (char === '_' && word.test(text[at - 1] ?? '')) return undefined
  for (let close = text.indexOf(mark, at + mark.length + 1); close >= 0; close = text.indexOf(mark, close + 1)) {
    if (/[\s\\]/.test(text[close - 1] as string)) continue
    // `*a **b** c*`: skip over the inner pair, and let `***` close the inner span first.
    if (!double && text[close + 1] === char) {
      close += 1
      continue
    }
    if (double && text[close + 2] === char) close += 1
    if (char === '_' && word.test(text[close + mark.length] ?? '')) continue
    return { type: char === '~' ? 'del' : double ? 'strong' : 'em', inner: text.slice(at + mark.length, close), end: close + mark.length }
  }
  return undefined
}

/** The document as it is now, with what was removed since `before` left in, and both marked. */
export function compare(before: Block[], now: Block[]): Block[] {
  const key = (block: Block): string => `${block.kind} ${block.depth} ${block.quote} ${block.source}`
  const out: Block[] = []
  let removed: Block[] = []
  let added: Block[] = []
  const settle = (): void => {
    if (removed.length * added.length > 100_000) {
      for (const block of removed) out.push({ ...block, change: 'removed' })
      for (const block of added) out.push({ ...block, change: 'added' })
      removed = []
      added = []
      return
    }
    // Pair each removed block with the added one most like it, keeping the order.
    let from = 0
    for (const old of removed) {
      const match = added.findIndex((block, index) => index >= from && similar(old, block))
      if (match < 0) {
        out.push({ ...old, change: 'removed' })
        continue
      }
      for (const block of added.slice(from, match)) out.push({ ...block, change: 'added' })
      out.push(merge(old, added[match] as Block))
      from = match + 1
    }
    for (const block of added.slice(from)) out.push({ ...block, change: 'added' })
    removed = []
    added = []
  }
  for (const [change, block] of diff(before, now, key)) {
    if (change === 'removed') removed.push(block)
    else if (change === 'added') added.push(block)
    else {
      settle()
      out.push(block)
    }
  }
  settle()
  return out
}

/** What `now` keeps from `before`, and what each has of its own, in order. Kept entries are `now`'s. */
export function diff<T>(before: T[], now: T[], key: (value: T) => string): ['same' | 'added' | 'removed', T][] {
  const a = before.map(key)
  const b = now.map(key)
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1
  let end = 0
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1
  const x = a.slice(start, a.length - end)
  const y = b.slice(start, b.length - end)
  const out: ['same' | 'added' | 'removed', T][] = now.slice(0, start).map(value => ['same', value])
  // Longest common subsequence. What's too long for one counts as replaced.
  const table = x.length && y.length && x.length * y.length <= 4_000_000 ? lengths(x, y) : undefined
  let i = 0
  let j = 0
  while (i < x.length || j < y.length) {
    if (table && i < x.length && j < y.length && x[i] === y[j]) {
      out.push(['same', now[start + j] as T])
      i += 1
      j += 1
    } else if (i < x.length && (!table || j >= y.length || table[i + 1]![j]! >= table[i]![j + 1]!)) {
      out.push(['removed', before[start + i++] as T])
    } else {
      out.push(['added', now[start + j++] as T])
    }
  }
  return [...out, ...now.slice(now.length - end).map((value): ['same', T] => ['same', value])]
}

function lengths(a: string[], b: string[]): Uint16Array[] {
  const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))
  for (let x = a.length - 1; x >= 0; x -= 1) {
    for (let y = b.length - 1; y >= 0; y -= 1) table[x]![y] = a[x] === b[y] ? table[x + 1]![y + 1]! + 1 : Math.max(table[x + 1]![y]!, table[x]![y + 1]!)
  }
  return table
}

const words = (text: string): string[] => text.match(/[\p{L}\p{N}_]+/gu) ?? []

/** Alike enough that showing both versions in one block reads better than one after the other. */
function similar(old: Block, now: Block): boolean {
  if (old.kind !== now.kind || old.kind === 'question' || old.kind === 'rule') return false
  if (old.kind === 'table' && now.kind === 'table' && (old.head.length !== now.head.length || old.rows.length !== now.rows.length)) return false
  const a = words(old.source)
  const b = words(now.source)
  const same = diff(a, b, word => word).filter(([change]) => change === 'same').length
  return same * 2 >= Math.max(a.length, b.length) * 0.7
}

function merge(old: Block, now: Block): Block {
  const change = 'edited' as const
  if (now.kind === 'code' && old.kind === 'code') {
    const lines = diff(old.text.split('\n'), now.text.split('\n'), line => line).map(([state, text]) => (state === 'same' ? { text } : { text, change: state }))
    return { ...now, change, lines }
  }
  if (now.kind === 'table' && old.kind === 'table') {
    return { ...now, change, head: now.head.map((cell, column) => mergeInline(old.head[column] ?? [], cell)), rows: now.rows.map((row, index) => row.map((cell, column) => mergeInline(old.rows[index]?.[column] ?? [], cell))) }
  }
  if ('c' in now && 'c' in old) return { ...now, change, c: mergeInline(old.c, now.c) }
  return { ...now, change }
}

type Wrapper = Extract<Inline, { c: Inline[] }>
interface Token {
  /** The formatting around it, outermost first. */
  path: Wrapper[]
  leaf: Inline
}

/** One text with the words of both versions, marked. Links and emphasis stay whole. */
export function mergeInline(old: Inline[], now: Inline[]): Inline[] {
  const tokens = (nodes: Inline[], path: Wrapper[] = []): Token[] => nodes.flatMap(node => {
    if ('c' in node) return tokens(node.c, [...path, node])
    if (node.t !== 'text') return [{ path, leaf: node }]
    return (node.v.match(/\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? []).map(v => ({ path, leaf: { t: 'text' as const, v } }))
  })
  const shell = (node: Inline): string => JSON.stringify({ ...node, c: undefined })
  const key = ({ path, leaf }: Token): string => [...path, leaf].map(shell).join()
  const runs: { change: 'same' | 'added' | 'removed'; tokens: Token[] }[] = []
  for (const [change, token] of diff(tokens(old), tokens(now), key)) {
    if (runs.at(-1)?.change === change) runs.at(-1)!.tokens.push(token)
    else runs.push({ change, tokens: [token] })
  }
  // A lone space or comma that both have only breaks an edit into crumbs.
  for (let index = 1; index < runs.length - 1; index += 1) {
    const run = runs[index]!
    if (run.change !== 'same' || run.tokens.some(token => token.leaf.t !== 'text' || /[\p{L}\p{N}]/u.test(token.leaf.v)) || run.tokens.length > 2) continue
    if (runs[index - 1]!.change === 'same' || runs[index + 1]!.change === 'same') continue
    runs.splice(index, 1, { change: 'removed', tokens: run.tokens }, { change: 'added', tokens: run.tokens })
    index += 1
  }
  const sorted: typeof runs = []
  for (let index = 0; index < runs.length;) {
    if (runs[index]!.change === 'same') {
      sorted.push(runs[index++]!)
      continue
    }
    const cut: Token[] = []
    const add: Token[] = []
    for (; index < runs.length && runs[index]!.change !== 'same'; index += 1) (runs[index]!.change === 'removed' ? cut : add).push(...runs[index]!.tokens)
    if (cut.length) sorted.push({ change: 'removed', tokens: cut })
    if (add.length) sorted.push({ change: 'added', tokens: add })
  }
  return sorted.flatMap(({ change, tokens: run }) => (change === 'same' ? build(run, 0) : [{ t: change, c: build(run, 0) }]))
}

function build(tokens: Token[], level: number): Inline[] {
  const out: Inline[] = []
  for (let index = 0; index < tokens.length;) {
    const token = tokens[index]!
    const wrapper = token.path[level]
    if (!wrapper) {
      const last = out.at(-1)
      if (token.leaf.t === 'text' && last?.t === 'text') last.v += token.leaf.v
      else out.push({ ...token.leaf })
      index += 1
      continue
    }
    let end = index
    while (end < tokens.length && tokens[end]!.path[level] === wrapper) end += 1
    out.push({ ...wrapper, c: build(tokens.slice(index, end), level + 1) })
    index = end
  }
  return out
}
