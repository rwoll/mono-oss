import { readFileSync, realpathSync, statSync } from 'node:fs'
import { extname, isAbsolute, relative, resolve } from 'node:path'
import { icons } from './icons.js'
import { Diagnostics, DiagramError, field } from './validation.js'

type Tone = 'key' | 'danger' | 'new' | 'gone'
interface Rect { x: number; y: number; w: number; h: number }
interface Box extends Rect {
  id: string
  path: string
  title: string
  heading: string[]
  sub: string[]
  icon?: string | { href: string }
  color?: string
  tag: string[]
  tone?: Tone
  many: boolean
  context: boolean
  inside?: unknown
}
interface Zone extends Rect { title: string; heading: string[]; danger: boolean; ids: string[]; source: string }
interface Sample { title: string; body: string; why: [string, string][] }
export interface Point { x: number; y: number }
export interface Line {
  source: string
  from: Box
  to: Box
  a: Point
  b: Point
  op: string
  label: string[]
  tone?: Tone
  guard: string[]
  guardText?: string
  captions: (Rect & { rows: string[]; guard: boolean })[]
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
  heading: string[]
}

function requireThat(condition: unknown, message: string): asserts condition {
  if (!condition) throw new DiagramError(message)
}

function tone(d: Diagnostics, path: string, value: unknown): Tone | undefined {
  if (value === undefined || value === 'key' || value === 'danger' || value === 'new' || value === 'gone') return value
  d.error(path, value, 'Use key, danger, new or gone, or omit tone.')
}

function sampleOf(d: Diagnostics, path: string, value: unknown): Sample | undefined {
  const sample = d.object(path, value)
  if (!sample) return
  const title = d.text(`${path}.title`, sample.title)
  const why: Sample['why'] = []
  for (const [key, value] of Object.entries(d.object(`${path}.why`, sample.why === undefined ? {} : sample.why) ?? {})) {
    const explanation = d.text(field(`${path}.why`, key), value)
    if (explanation) why.push([key, explanation])
  }
  let body: string | undefined
  try {
    body = JSON.stringify(sample.body, null, 2)
  } catch (error) {
    if (!(error instanceof TypeError || error instanceof RangeError)) throw error
    d.error(`${path}.body`, sample.body, 'Use a finite JSON value.')
    return
  }
  if (!body) {
    d.error(`${path}.body`, sample.body, 'Provide an example JSON value.')
    return
  }
  d.advice(`${path}.body`, body.split('\n').length, 16, 'lines', 'Show just the relevant fields.')
  d.advice(`${path}.body`, body.length, 2000, 'characters', 'Shorten the example.')
  if (title) return { title, body, why }
}

// A conservative width estimate keeps SVG export independent of a browser and fonts.
const width = (s: string, size = 14): number =>
  Math.ceil([...s].reduce((sum, c) => sum + (/[ ilI.,:!']/.test(c) ? 0.36 : /[MW@mw]/.test(c) || c.charCodeAt(0) > 255 ? 1.1 : 0.72), 0) * size)

const graphemes = new Intl.Segmenter()
function wrap(text: string | undefined, max: number, size = 14): string[] {
  if (!text) return []
  const lines: string[] = []
  for (const word of text.split(/\s+/)) {
    const last = lines.at(-1)
    if (last && width(`${last} ${word}`, size) <= max) {
      lines[lines.length - 1] = `${last} ${word}`
    } else if (width(word, size) <= max) {
      lines.push(word)
    } else {
      let part = ''
      for (const { segment } of graphemes.segment(word)) {
        if (part && width(part + segment, size) > max) {
          lines.push(part)
          part = ''
        }
        part += segment
      }
      lines.push(part)
    }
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

function loadIcon(src: string, baseDir?: string): Box['icon'] {
  requireThat(baseDir, 'Set baseDir to load local icons.')
  const local = (path: string) => !isAbsolute(path) && !path.split(/[\\/]/).some(part => part.startsWith('.'))
  const inside = 'Use a non-hidden icon file inside the diagram folder.'
  requireThat(!/^(?:[\\/]|[a-z]+:)/i.test(src) && local(src.replace(/^(\.\/)+/, '')), inside)
  const ext = extname(src).toLowerCase()
  const mime = imageTypes.get(ext)
  requireThat(mime, 'Use an SVG, PNG, JPEG or WebP file.')
  let bytes: Buffer
  try {
    const root = realpathSync(baseDir)
    const file = realpathSync(resolve(root, src))
    const path = relative(root, file)
    requireThat(path && local(path), inside)
    const stat = statSync(file)
    requireThat(stat.isFile(), 'Choose a regular image file.')
    requireThat(stat.size <= 1024 * 1024, `${stat.size} bytes; maximum 1048576. Use a smaller icon.`)
    bytes = readFileSync(file)
  } catch (error) {
    if (!(error instanceof Error && 'code' in error)) throw error
    throw new DiagramError(`Cannot read icon (${error.code}). Check the path relative to the JSON file.`)
  }
  requireThat(matchesType(bytes, mime), `Expected a ${ext} image. Check the file format.`)
  // Never splice SVG markup from an icon into the document.
  return { href: `data:${mime};base64,${bytes.toString('base64')}` }
}

function readIcon(d: Diagnostics, path: string, value: unknown, baseDir?: string): Box['icon'] {
  if (value === undefined) return
  if (typeof value === 'string') {
    const name = value.trim()
    if (Object.hasOwn(icons, name)) return name
    const fix = name === 'document' ? 'Use "file" for a document.' : `Choose ${Object.keys(icons).join(', ')} or use { "src": "./icon.svg" }.`
    d.error(path, value, fix)
    return
  }
  const icon = d.object(path, value)
  if (!icon) return
  const src = d.text(`${path}.src`, icon.src, 512)
  if (!src) return
  try {
    return loadIcon(src, baseDir)
  } catch (error) {
    if (!(error instanceof DiagramError)) throw error
    d.error(`${path}.src`, src, error.message)
  }
}

function readBox(d: Diagnostics, source: string, id: string, value: unknown, path: string, baseDir?: string): Box | undefined {
  const box = d.object(source, value)
  if (!box) return
  const title = d.text(`${source}.title`, box.title)
  const sub = box.sub === undefined ? [] : wrap(d.text(`${source}.sub`, box.sub), 180)
  const tag = box.tag === undefined ? [] : wrap(d.text(`${source}.tag`, box.tag), 200)
  const icon = readIcon(d, `${source}.icon`, box.icon, baseDir)
  const emphasis = tone(d, `${source}.tone`, box.tone)
  const color = typeof box.color === 'string' && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(box.color) ? box.color : undefined
  if (box.color !== undefined && !color) d.error(`${source}.color`, box.color, 'Use a hex fill such as "#286" or "#228866".')
  if (emphasis === 'danger' && box.tag === undefined) d.error(`${source}.tag`, box.tag, 'Explain the risk on a danger box.')
  if (box.many !== undefined && typeof box.many !== 'boolean') d.error(`${source}.many`, box.many, 'Use true or false.')
  if (!title) return
  const heading = wrap(title, 200, 17)
  const w = Math.max(156, ...heading.map(s => width(s, 17) + (icon ? 28 : 0) + (box.inside ? 64 : 36)), ...sub.map(s => width(s) + 32), ...tag.map(s => width(s) + 20))
  const h = (sub.length || box.inside ? Math.max(100, 60 + 18 * sub.length) : 46) + (heading.length - 1) * 22
  return { id, path: path ? `${path}/${id}` : id, title, heading, sub, tag, icon, color, tone: emphasis, many: !!box.many, inside: box.inside, context: false, x: 0, y: 0, w, h }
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
  const gaps: number[] = widths.map(() => zoned ? 132 : 88)
  const column = new Map<Box, number>()
  for (const row of grid) row.forEach((cell, i) => cell.forEach(box => column.set(box, i)))
  let vertical = zoned ? 148 : 100
  let stacked = 28
  for (const line of lines) {
    const a = column.get(line.from)!
    const b = column.get(line.to)!
    const rows = Math.max(line.guard.length, line.label.length)
    const space = (line.sample ? 56 : 36) + rows * 36
    if (a === b) {
      vertical = Math.max(vertical, space + (zoned ? 66 : 0))
      if (grid.some(row => row[a]?.includes(line.from) && row[a]?.includes(line.to))) stacked = Math.max(stacked, space)
    } else {
      const left = Math.min(a, b)
      gaps[left] = Math.max(gaps[left]!, ...[...line.label, ...line.guard].map(s => width(s, 13) + 54))
      if (rows > 1) {
        line.from.h = Math.max(line.from.h, space + 12)
        line.to.h = Math.max(line.to.h, space + 12)
      }
    }
  }
  let top = 0
  for (const row of grid) {
    const heights = row.map(cell => cell.reduce((sum, b) => sum + b.h + stacked + b.tag.length * 18, 0) - stacked)
    const height = Math.max(...heights)
    let left = 0
    row.forEach((cell, i) => {
      let y = top + (height - heights[i]!) / 2
      for (const box of cell) {
        y += box.tag.length * 18
        box.w = widths[i]!
        box.x = left + box.w / 2
        box.y = y + box.h / 2
        y += box.h + stacked
      }
      left += widths[i]! + gaps[i]!
    })
    top += height + vertical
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

function route(d: Diagnostics, lines: Line[], boxes: Box[]): void {
  for (const line of lines) {
    const { from, to } = line
    line.a = edge(from, to)
    line.b = edge(to, from)
    for (const box of boxes) {
      if (box !== from && box !== to && through(line.a, line.b, box)) {
        d.error(line.source, `${from.id} ${line.op} ${to.id}`, `Runs through "${box.id}". Move it off the path or put the endpoints next to each other.`)
      }
    }
  }
  lines.forEach(({ a, b, source, from, op, to }, i) => {
    for (const other of lines.slice(i + 1)) {
      if (crosses(a, b, other.a, other.b)) {
        d.error(source, `${from.id} ${op} ${to.id}`, `Lines cross with ${other.source} ("${other.from.id} ${other.op} ${other.to.id}"). Reorder the endpoints or split the view.`)
      }
    }
  })
}

function withTag(box: Box): Rect {
  const extra = box.tag.length * 18 + (box.many ? 6 : 0)
  return { ...box, y: box.y - extra / 2, h: box.h + extra }
}

// Move captions, not endpoints. Prefer above/below horizontal lines and
// beside vertical lines so text doesn't interrupt the direction of travel.
function placeCaptions(d: Diagnostics, lines: Line[], boxes: Box[], zones: Zone[]): Rect[] {
  const occupied = boxes.map(withTag)
  for (const zone of zones) {
    const h = zone.heading.length * 18 + 16
    occupied.push({ x: zone.x, y: zone.y - (zone.h - h) / 2, w: zone.w, h })
  }
  for (const { a, b, sample } of lines) {
    if (sample) occupied.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, w: 32, h: 26 })
  }
  for (const line of lines) {
    const { a, b } = line
    const vertical = a.x === b.x
    for (const rows of [line.guard, line.label]) {
      if (!rows.length) continue
      const w = Math.max(...rows.map(s => width(s, 13))) + 8
      const h = rows.length * 18
      const candidates: Rect[] = []
      for (const t of [0.5, 0.35, 0.65]) {
        const x = a.x + (b.x - a.x) * t
        const y = a.y + (b.y - a.y) * t
        for (const sign of [1, -1]) {
          candidates.push(vertical
            ? { x: x + sign * (w / 2 + (line.sample ? 20 : 6)), y, w, h }
            : { x, y: y - sign * (h / 2 + (line.sample ? 15 : 6)), w, h })
        }
      }
      const spot = candidates.find(rect => !occupied.some(other => overlaps(rect, other)) &&
        !lines.some(other => other !== line && through(other.a, other.b, rect)))
      if (!spot) {
        d.error(line.source, `${line.from.id} ${line.op} ${line.to.id}`, 'No room for this caption. Separate the endpoints or shorten the label or guard.')
        continue
      }
      line.captions.push({ ...spot, rows, guard: rows === line.guard })
      occupied.push(spot)
    }
  }
  return occupied
}

interface Placement {
  grid: Box[][][]
  boxes: Map<string, Box>
  ids: Set<string>
  references: boolean
  complete: boolean
}

function readGrid(d: Diagnostics, at: string, value: unknown, definitions: Map<string, Box | undefined>, outer: Map<string, Box | undefined>, parent?: Box): Placement {
  const rows = d.array(`${at}.layout`, value, 64)
  const grid: Box[][][] = []
  const boxes = new Map<string, Box>()
  const ids = new Set<string>()
  const before = d.errors.length
  let references = !!rows?.length
  if (rows && !rows.length) d.error(`${at}.layout`, rows, 'Add a row of box IDs.')
  for (const [r, row] of (rows ?? []).entries()) {
    const rowPath = `${at}.layout[${r}]`
    const cells = d.array(rowPath, row, 64)
    if (!cells) {
      references = false
      continue
    }
    const count = ids.size
    const prior = d.errors.length
    grid.push(cells.map((cell, c) => {
      const cellPath = `${rowPath}[${c}]`
      const values = cell === null ? [] : Array.isArray(cell) ? d.array(cellPath, cell, 64) ?? [] : [cell]
      const stack: Box[] = []
      for (const [i, id] of values.entries()) {
        const loc = Array.isArray(cell) ? `${cellPath}[${i}]` : cellPath
        if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) {
          references = false
          d.error(loc, id, 'Use a box ID containing letters, digits, _ or -.')
          continue
        }
        if (ids.has(id)) {
          d.error(loc, id, 'Place this box only once.')
          continue
        }
        ids.add(id)
        let box = definitions.get(id)
        if (!definitions.has(id)) {
          const outside = outer.get(id)
          if (outside && outside !== parent) {
            box = { ...outside, sub: [], tag: [], inside: undefined, context: true, many: false, h: 46 + (outside.heading.length - 1) * 22 }
          } else if (!outer.has(id) || (outside && outside === parent)) {
            d.error(loc, id, `Define ${field(`${at}.boxes`, id)} or correct this ID.`)
          }
        }
        if (box) {
          stack.push(box)
          boxes.set(id, box)
        }
      }
      return stack
    }))
    if (ids.size === count && prior === d.errors.length) {
      d.error(rowPath, row, 'Place at least one box in this row.')
      references = false
    }
  }
  if (ids.size > 64) d.error(`${at}.layout`, rows, `${ids.size} boxes; maximum 64. Split this view.`)
  else d.advice(`${at}.layout`, ids.size, 7, 'boxes', 'Move details inside a box.')
  const complete = !!rows && before === d.errors.length && ids.size === boxes.size
  if (references) {
    for (const id of definitions.keys()) {
      if (!ids.has(id)) d.error(field(`${at}.boxes`, id), id, `Place this box in ${at}.layout.`)
    }
  }
  return { grid, boxes, ids, complete, references }
}

function readZones(d: Diagnostics, source: string, input: unknown, { boxes, ids, references }: Placement): Zone[] {
  const zones: Zone[] = []
  const titles = new Set<string>()
  for (const [i, value] of (d.array(source, input === undefined ? [] : input, 64) ?? []).entries()) {
    const at = `${source}[${i}]`
    const zone = d.object(at, value)
    if (!zone) continue
    const title = d.text(`${at}.title`, zone.title)
    if (title && titles.has(title)) d.error(`${at}.title`, title, 'Give each zone a distinct title.')
    if (title) titles.add(title)
    if (zone.tone !== undefined && zone.tone !== 'danger') d.error(`${at}.tone`, zone.tone, 'Use "danger" for untrusted zones or omit tone.')
    const members = d.array(`${at}.boxes`, zone.boxes, 64)
    if (!members) continue
    if (!members.length) d.error(`${at}.boxes`, members, 'List at least one box in this zone.')
    const names: string[] = []
    for (const [j, id] of members.entries()) {
      if (typeof id === 'string' && boxes.has(id)) names.push(id)
      else if (typeof id !== 'string' || (references && !ids.has(id))) {
        d.error(`${at}.boxes[${j}]`, id, `Use a box ID from the layout: ${[...ids].join(', ')}.`)
      }
    }
    if (!title || !names.length || names.length !== members.length) continue
    zones.push({ title, heading: [], danger: zone.tone === 'danger', ids: names, source: at, x: 0, y: 0, w: 0, h: 0 })
  }
  return zones
}

function readLines(d: Diagnostics, source: string, input: unknown, { boxes, ids, references, complete }: Placement, zones: Zone[]): Line[] {
  const values = d.array(source, input === undefined ? [] : input, 128)
  const lines: Line[] = []
  if (!values) return lines
  d.advice(source, values.length, 8, 'lines', 'Consider splitting the flow.')
  const seen = new Map<string, string>()
  for (const [index, value] of values.entries()) {
    const path = `${source}[${index}]`
    const item = typeof value === 'string' ? { line: value } : d.object(path, value)
    if (!item) continue
    const at = typeof value === 'string' ? path : `${path}.line`
    const color = tone(d, `${path}.tone`, item.tone)
    const sample = item.sample === undefined ? undefined : sampleOf(d, `${path}.sample`, item.sample)
    const guardText = item.guard === undefined ? undefined : d.text(`${path}.guard`, item.guard)
    if (item.stopped !== undefined) d.error(`${path}.stopped`, item.stopped, 'Use a separate rejected path instead of stopped.')
    const raw = d.text(at, item.line)
    if (!raw) continue
    const match = /^([\w-]+)\s+(<->|->|-)\s+([\w-]+)(?:\s*:\s*(.+))?$/.exec(raw)
    if (!match) {
      d.error(at, raw, 'Write "a -> b: label", "a - b" or "a <-> b".')
      continue
    }
    const start = match[1]!
    const op = match[2]!
    const end = match[3]!
    if (start === end) {
      d.error(at, raw, 'Connect two different boxes.')
      continue
    }
    const from = boxes.get(start)
    const to = boxes.get(end)
    for (const id of [start, end]) {
      if (references && !ids.has(id)) d.error(at, raw, `Unknown endpoint "${id}". Use a layout ID: ${[...ids].join(', ')}.`)
    }
    if (!from || !to) continue
    const pair = [start, end].sort().join(' ')
    if (seen.has(pair)) {
      d.error(at, raw, `Duplicates ${seen.get(pair)}. Keep one line; use "${start} <-> ${end}" for both directions.`)
      continue
    }
    seen.set(pair, at)
    const a = zones.find(zone => zone.ids.includes(start))
    const b = zones.find(zone => zone.ids.includes(end))
    if (item.guard === undefined && a !== b && (a?.danger || (op !== '->' && b?.danger))) {
      d.error(path, raw, 'Leaving an untrusted zone requires a guard. Add "guard": "Describe the check" to the line object.')
    }
    lines.push({ source: at, from, to, op, label: wrap(match[4], 180, 13), guardText, guard: wrap(guardText, 180, 13), captions: [], tone: color, sample, a: from, b: to })
  }
  if (complete && lines.length === values.length && boxes.size > 1) {
    for (const box of boxes.values()) {
      if (!lines.some(l => l.from === box || l.to === box)) d.warnings.push(`${source}: nothing connects to "${box.id}". Add a line if it participates.`)
    }
  }
  return lines
}

function arrange(d: Diagnostics, at: string, path: string, title: string, placement: Placement, lines: Line[], zones: Zone[]): View {
  const { grid, boxes } = placement
  const all = [...boxes.values()]
  const local = all.filter(box => !box.context)
  place(grid, lines, !!zones.length)
  for (const [index, zone] of zones.entries()) {
    const members = zone.ids.map(id => boxes.get(id)!)
    const rects = members.map(withTag)
    zone.heading = wrap(zone.title, bounds(rects, 18).w - 32)
    Object.assign(zone, bounds(rects, 18, 28 + zone.heading.length * 18))
    const other = zones.slice(0, index).find(z => overlaps(zone, z))
    const outsider = all.find(b => !members.includes(b) && overlaps(withTag(b), zone))
    if (other || outsider) {
      d.error(zone.source, zone.title, `Overlaps ${other?.source ?? `box "${outsider!.id}"`}. Group zone members together in ${at}.layout.`)
    }
  }
  const beforeRouting = d.errors.length
  route(d, lines, all)
  const occupied = beforeRouting === d.errors.length ? placeCaptions(d, lines, all, zones) : all.map(withTag)
  const framed = [...local.map(withTag), ...zones]
  const heading = path ? wrap(title, bounds(framed, 22).w - 64) : []
  const frame = path ? bounds(framed, 22, 28 + heading.length * 18) : undefined
  if (frame) {
    for (const box of all) {
      if (box.context && overlaps(box, frame)) d.error(`${at}.layout`, box.id, 'Move this outer box to the edge of the view.')
    }
  }
  const area = bounds([...occupied, ...zones, ...(frame ? [frame] : [])], 16, 20)
  d.advice(`${at}.layout`, Math.ceil(area.w), 1200, 'px wide', 'Stack related boxes or move detail inside.')
  d.advice(`${at}.layout`, Math.ceil(area.h), 900, 'px tall', 'Split the flow into smaller views.')
  return { path, title, heading, boxes: all, lines, zones, bounds: area, frame }
}

export function inspect(input: unknown, baseDir?: string) {
  const d = new Diagnostics()
  const views: View[] = []
  function visit(value: unknown, at: string, path: string, outer: Map<string, Box | undefined>, parent?: Box): void {
    const depth = path ? path.split('/').length + 1 : 1
    if (depth > 8) return d.error(at, value, `${depth} levels; maximum 8. Split this into another diagram.`)
    if (depth === 4) d.advice(at, depth, 3, 'levels', 'Consider a separate diagram.')
    const doc = d.object(at, value)
    if (!doc) return
    const title = path ? parent?.title : d.text(`${at}.title`, doc.title)
    const definitions = d.object(`${at}.boxes`, doc.boxes)
    const locals = new Map<string, Box | undefined>()
    const children = new Map<string, unknown>()
    for (const [id, value] of Object.entries(definitions ?? {})) {
      const key = field(`${at}.boxes`, id)
      if (!/^[\w-]+$/.test(id)) d.error(key, id, 'Use letters, digits, _ or - for box IDs.')
      locals.set(id, readBox(d, key, id, value, path, baseDir))
      if (value && typeof value === 'object' && 'inside' in value) children.set(id, value.inside)
    }
    const placement = definitions ? readGrid(d, at, doc.layout, locals, outer, parent)
      : { grid: [], boxes: new Map<string, Box>(), ids: new Set<string>(), references: false, complete: false }
    if (!definitions) d.array(`${at}.layout`, doc.layout, 64)
    const zones = readZones(d, `${at}.zones`, doc.zones, placement)
    const lines = readLines(d, `${at}.lines`, doc.lines, placement, zones)
    const local = [...placement.boxes.values()].filter(b => !b.context)
    if (placement.complete && !local.length) d.error(`${at}.boxes`, doc.boxes, 'Define at least one local box in this view.')
    d.advice(`${at}.boxes`, local.filter(box => box.tone === 'key').length, 2, 'key boxes', 'Keep emphasis on the main path.')
    if (placement.complete && local.length) {
      const view = arrange(d, at, path, title ?? '', placement, lines, zones)
      if (title) views.push(view)
    }
    const context = new Map([...outer, ...locals])
    for (const [id, inside] of children) {
      visit(inside, `${field(`${at}.boxes`, id)}.inside`, path ? `${path}/${id}` : id, context, locals.get(id))
    }
  }
  visit(input, '$', '', new Map())
  return { views, errors: d.errors, warnings: d.warnings }
}

export function layout(input: unknown, baseDir?: string, warn?: (message: string) => void): View[] {
  const { views, errors, warnings } = inspect(input, baseDir)
  if (errors.length) throw new DiagramError(errors.join('\n'), errors)
  if (warn) warnings.forEach(warn)
  return views
}
