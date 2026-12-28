import { readFileSync, realpathSync, statSync } from 'node:fs'
import { extname, isAbsolute, relative, resolve } from 'node:path'
import { icons } from './icons.js'

export class DiagramError extends Error {}

type Tone = 'key' | 'danger' | 'new' | 'gone'
interface Rect { x: number; y: number; w: number; h: number }
interface Box extends Rect {
  id: string
  path: string
  title: string
  sub: string[]
  icon?: string | { href: string }
  tag?: string
  tone?: Tone
  many: boolean
  context: boolean
  inside?: unknown
}
interface Zone extends Rect { title: string; danger: boolean; ids: string[] }
interface Sample { title: string; body: string; why: [string, string][] }
export interface Point { x: number; y: number }
export interface Line {
  from: Box
  to: Box
  a: Point
  b: Point
  op: string
  label: string
  tone?: Tone
  guard?: string
  sample?: Sample
}
export interface View {
  path: string
  title: string
  boxes: Box[]
  lines: Line[]
  zones: Zone[]
  bounds: Rect
  frame?: Rect
}

function requireThat(condition: unknown, message: string): asserts condition {
  if (!condition) throw new DiagramError(message)
}

function record(value: unknown, field: string): Record<string, unknown> {
  requireThat(value && typeof value === 'object' && !Array.isArray(value), `${field} must be an object.`)
  return value as Record<string, unknown>
}

function array(value: unknown, field: string, max: number): unknown[] {
  requireThat(Array.isArray(value), `${field} must be an array.`)
  requireThat(value.length <= max, `Use at most ${max} ${field} per view. Move details inside a box.`)
  return value
}

function text(value: unknown, field: string, max = 80): string {
  requireThat(typeof value === 'string' && value.trim() && !/[\p{Cc}]/u.test(value), `${field} must be one line of text.`)
  requireThat(value.length <= max, `Shorten ${field} to ${max} characters or fewer.`)
  return value.trim()
}

function tone(value: unknown): Tone | undefined {
  if (value === undefined || value === 'key' || value === 'danger' || value === 'new' || value === 'gone') return value
  throw new DiagramError('Use key, danger, new or gone for tone.')
}

function sampleOf(value: unknown): Sample {
  const sample = record(value, 'sample')
  const title = text(sample.title, 'sample.title')
  let body: string | undefined
  try {
    body = JSON.stringify(sample.body, null, 2)
  } catch (error) {
    if (!(error instanceof TypeError || error instanceof RangeError)) throw error
    throw new DiagramError('sample.body must be JSON.')
  }
  requireThat(body && body.length <= 2000 && body.split('\n').length <= 16, 'Provide a sample.body of at most 16 lines and 2000 characters.')
  const why = Object.entries(record(sample.why ?? {}, 'sample.why')).map(([key, explanation]): [string, string] => [key, text(explanation, 'sample.why', 200)])
  return { title, body, why }
}

// A conservative width estimate keeps SVG export independent of a browser and fonts.
const width = (s: string, size = 14): number =>
  Math.ceil([...s].reduce((sum, c) => sum + (/[ ilI.,:!']/.test(c) ? 0.33 : /[MW@]/.test(c) || c.charCodeAt(0) > 255 ? 1 : 0.65), 0) * size)

function wrap(sub: string): string[] {
  const words = sub.split(/\s+/)
  requireThat(words.length <= 8, `Use at most 8 words under a box: "${sub}".`)
  const lines: string[] = []
  for (const word of words) {
    const next = `${lines.at(-1)} ${word}`
    if (!lines.length || width(next) > 165) lines.push(word)
    else lines[lines.length - 1] = next
  }
  return lines
}

const imageTypes = new Map([
  ['.svg', 'image/svg+xml'], ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.webp', 'image/webp'],
])

function matchesType(bytes: Buffer, mime: string): boolean {
  switch (mime) {
    case 'image/png': return bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
    case 'image/jpeg': return bytes.subarray(0, 3).toString('hex') === 'ffd8ff'
    case 'image/webp': return bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP'
    case 'image/svg+xml': return /^(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/.test(bytes.toString('utf8').trimStart())
    default: return false
  }
}

function readIcon(value: unknown, id: string, baseDir?: string): Box['icon'] {
  if (value === undefined) return
  if (typeof value === 'string') {
    const name = text(value, `${id}.icon`)
    requireThat(Object.hasOwn(icons, name), `Unknown icon "${name}". Choose from ${Object.keys(icons).join(', ')} or use { "src": "./icon.svg" }.`)
    return name
  }
  const src = text(record(value, `${id}.icon`).src, `${id}.icon.src`, 512)
  requireThat(baseDir, `Set baseDir to load ${id}.icon.src.`)
  const local = (path: string) => !isAbsolute(path) && !path.split(/[\\/]/).some(part => part.startsWith('.'))
  const inside = `Use a non-hidden icon file inside the diagram folder for ${id}.icon.src.`
  requireThat(!/^(?:[\\/]|[a-z]+:)/i.test(src) && local(src.replace(/^(\.\/)+/, '')), inside)
  const ext = extname(src).toLowerCase()
  const mime = imageTypes.get(ext)
  requireThat(mime, `Use an SVG, PNG, JPEG or WebP file for ${id}.icon.src.`)
  let bytes: Buffer
  try {
    const root = realpathSync(baseDir)
    const file = realpathSync(resolve(root, src))
    const path = relative(root, file)
    requireThat(path && local(path), inside)
    const stat = statSync(file)
    requireThat(stat.isFile() && stat.size <= 1024 * 1024, `Use an icon file of at most 1 MiB for ${id}.icon.src.`)
    bytes = readFileSync(file)
  } catch (error) {
    if (!(error instanceof Error && 'code' in error)) throw error
    throw new DiagramError(`Cannot read ${id}.icon.src "${src}" (${error.code}).`)
  }
  requireThat(matchesType(bytes, mime), `${id}.icon.src "${src}" does not look like a ${ext} file.`)
  // Never splice SVG markup from an icon into the document.
  return { href: `data:${mime};base64,${bytes.toString('base64')}` }
}

function readBox(id: string, value: unknown, path: string, baseDir?: string): Box {
  const box = record(value, id)
  const title = text(box.title, `${id}.title`, 22)
  const sub = box.sub === undefined ? [] : wrap(text(box.sub, `${id}.sub`))
  const tag = box.tag === undefined ? undefined : text(box.tag, `${id}.tag`, 22)
  const icon = readIcon(box.icon, id, baseDir)
  requireThat(box.tone !== 'danger' || tag, `Give ${id} a tag explaining the risk.`)
  requireThat(box.many === undefined || typeof box.many === 'boolean', `${id}.many must be a boolean.`)
  const w = Math.max(156, width(title, 17) + (icon ? 22 : 0) + (box.inside ? 64 : 36), ...sub.map(line => width(line) + 32), width(tag ?? '') + 20)
  const h = sub.length || box.inside ? Math.max(100, 60 + 18 * sub.length) : 46
  return { id, path: path ? `${path}/${id}` : id, title, sub, tag, icon, tone: tone(box.tone), many: !!box.many, inside: box.inside, context: false, x: 0, y: 0, w, h }
}

function readLine(value: unknown, boxes: Map<string, Box>): Line {
  const line = typeof value === 'string' ? { line: value } : record(value, 'line')
  const source = text(line.line, 'line', 128)
  const match = /^(\S+)\s+(<->|->|-)\s+([^\s:]+)(?:\s*:\s*(.+))?$/.exec(source)
  requireThat(match, `Write "${source}" like "a -> b: label".`)
  const from = boxes.get(match[1]!)
  const to = boxes.get(match[3]!)
  requireThat(from && to && from !== to, `Connect two different boxes in the layout: "${source}".`)
  const guard = line.guard === undefined ? undefined : text(line.guard, 'guard', 26)
  const label = match[4] ? text(match[4], 'line label', 26) : ''
  requireThat(line.stopped === undefined, 'Use a separate rejected path instead of stopped.')
  return { from, to, op: match[2]!, label, guard, tone: tone(line.tone), sample: line.sample === undefined ? undefined : sampleOf(line.sample), a: from, b: to }
}

/** Rectangles are measured from their center. */
function bounds(boxes: Rect[], pad: number, header = 0): Rect {
  const left = Math.min(...boxes.map(b => b.x - b.w / 2)) - pad
  const top = Math.min(...boxes.map(b => b.y - b.h / 2)) - pad - header
  const right = Math.max(...boxes.map(b => b.x + b.w / 2)) + pad
  const bottom = Math.max(...boxes.map(b => b.y + b.h / 2)) + pad
  return { x: (left + right) / 2, y: (top + bottom) / 2, w: right - left, h: bottom - top }
}

function place(grid: Box[][][], lines: Line[], zoned: boolean): void {
  const columns = Math.max(...grid.map(row => row.length))
  const widths = Array.from({ length: columns }, (_, i) => Math.max(0, ...grid.flatMap(row => row[i]?.map(box => box.w) ?? [])))
  const gap = Math.max(zoned ? 132 : 88, ...lines.map(line => Math.max(width(line.label), width(line.guard ?? '')) + 54))
  let top = 0
  for (const row of grid) {
    const heights = row.map(cell => cell.reduce((sum, b) => sum + b.h + 28, 0) - 28)
    const height = Math.max(...heights)
    let left = 0
    row.forEach((cell, i) => {
      let y = top + (height - heights[i]!) / 2
      for (const box of cell) {
        box.w = widths[i]!
        box.x = left + box.w / 2
        box.y = y + box.h / 2
        y += box.h + 28
      }
      left += widths[i]! + gap
    })
    top += height + (zoned ? 148 : 100)
  }
}

function edge(a: Box, b: Box): Point {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const scale = 0.5 / Math.max(Math.abs(dx) / a.w, Math.abs(dy) / a.h)
  return { x: a.x + dx * scale, y: a.y + dy * scale }
}

function crosses(a: Point, b: Point, c: Point, d: Point): boolean {
  const turn = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
  return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0
}

const overlaps = (a: Rect, b: Rect) => Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h

function through(a: Point, b: Point, box: Rect): boolean {
  const left = box.x - box.w / 2
  const right = box.x + box.w / 2
  const top = box.y - box.h / 2
  const bottom = box.y + box.h / 2
  return crosses(a, b, { x: left, y: top }, { x: right, y: bottom }) || crosses(a, b, { x: left, y: bottom }, { x: right, y: top })
}

function checkLines(lines: Line[], boxes: Box[], zones: Zone[]): void {
  const zone = (box: Box) => zones.find(z => z.ids.includes(box.id))
  const seen = new Set<string>()
  for (const line of lines) {
    const { from, to } = line
    const pair = [from.id, to.id].sort().join(' ')
    requireThat(!seen.has(pair), `Use one line between ${from.id} and ${to.id}, with <-> for both directions.`)
    seen.add(pair)
    if (zone(from) !== zone(to) && (zone(from)?.danger || (line.op !== '->' && zone(to)?.danger))) {
      requireThat(line.guard, `Add a guard to ${from.id} ${line.op} ${to.id}: it leaves an untrusted zone.`)
    }
    line.a = edge(from, to)
    line.b = edge(to, from)
    for (const box of boxes) {
      if (box !== from && box !== to && through(line.a, line.b, box)) throw new DiagramError(`${from.id} to ${to.id} runs through ${box.id}. Move the boxes.`)
    }
  }
  lines.forEach(({ a, b }, i) => {
    for (const other of lines.slice(i + 1)) requireThat(!crosses(a, b, other.a, other.b), 'Lines cross. Reorder the boxes or split the view.')
  })
}

export function layout(input: unknown, baseDir?: string): View[] {
  const views: View[] = []
  function visit(value: unknown, outer: Map<string, Box>, parent?: Box): void {
    const path = parent?.path ?? ''
    requireThat(!path || path.split('/').length < 3, 'Stop at three levels of detail.')
    const doc = record(value, path || 'diagram')
    const title = parent?.title ?? text(doc.title, 'title', 140)
    const definitions = record(doc.boxes, 'boxes')
    const boxes = new Map<string, Box>()
    const grid = array(doc.layout, 'layout rows', 7).map(row => array(row, 'columns', 7).map(cell => {
      const ids = cell === null ? [] : Array.isArray(cell) ? array(cell, 'stacked boxes', 7) : [cell]
      return ids.map(id => {
        requireThat(typeof id === 'string' && /^[\w-]+$/.test(id), 'Use letters, numbers, _ or - for box IDs.')
        requireThat(!boxes.has(id), `Place ${id} only once.`)
        requireThat(boxes.size < 7, 'Use at most 7 boxes per view. Move details inside a box.')
        let box: Box
        if (Object.hasOwn(definitions, id)) box = readBox(id, definitions[id], path, baseDir)
        else {
          const outside = outer.get(id)
          requireThat(outside && outside !== parent, `Define ${id} in boxes.`)
          box = { ...outside, sub: [], tag: undefined, inside: undefined, context: true, many: false, h: 46 }
        }
        boxes.set(id, box)
        return box
      })
    }))
    requireThat(grid.length && grid.every(row => row.some(cell => cell.length)), 'Each layout row needs at least one box.')
    for (const id of Object.keys(definitions)) requireThat(boxes.has(id), `Place ${id} in layout.`)
    const all = [...boxes.values()]
    const local = all.filter(box => !box.context)
    requireThat(local.length, 'Define at least one box in this view.')
    requireThat(local.filter(box => box.tone === 'key').length <= 2, 'Emphasize at most two boxes per view.')
    const lines = array(doc.lines ?? [], 'lines', 8).map(line => readLine(line, boxes))
    for (const box of all) requireThat(all.length === 1 || lines.some(l => l.from === box || l.to === box), `Nothing connects to ${box.id}.`)
    const groups = array(doc.zones ?? [], 'zones', 7)
    place(grid, lines, !!groups.length)
    const zones: Zone[] = []
    for (const group of groups) {
      const zone = record(group, 'zone')
      const name = text(zone.title, 'zone title', 22)
      requireThat(!zones.some(z => z.title === name), `Duplicate zone: ${name}.`)
      requireThat(zone.tone === undefined || zone.tone === 'danger', 'Use danger or omit the zone tone.')
      const members = array(zone.boxes, 'zone members', 7).map(id => {
        const member = typeof id === 'string' && boxes.get(id)
        requireThat(member, `Unknown box in zone ${name}.`)
        return member
      })
      requireThat(members.length, `Add boxes to zone ${name}.`)
      const rect = bounds(members, 18, 46)
      requireThat(!zones.some(z => overlaps(rect, z)) && !all.some(b => !members.includes(b) && overlaps(b, rect)), `Zone ${name} overlaps other boxes or zones.`)
      zones.push({ ...rect, title: name, danger: zone.tone === 'danger', ids: members.map(b => b.id) })
    }
    checkLines(lines, all, zones)
    const frame = parent && bounds([...local, ...zones], 22, 46)
    if (frame) requireThat(!all.some(b => b.context && overlaps(b, frame)), 'Place outer boxes at the edge of the view.')
    const area = bounds([...all, ...zones, ...(frame ? [frame] : [])], 16, 20)
    views.push({ path, title, boxes: all, lines, zones, bounds: area, frame })
    const context = new Map([...outer, ...boxes])
    for (const box of local) if (box.inside !== undefined) visit(box.inside, context, box)
  }
  visit(input, new Map())
  return views
}
