// The review page: shows what's under review, takes notes on it, and sends them.
import type { Box, FromBridge, ToBridge } from '../bridge.ts'
import { after, emptyDraft, where, type Block, type Draft, type Inline, type Note, type Question, type Target, type View, type ViewItem } from '../model.ts'

const token = location.hash.slice(1)
const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T
const narrow = matchMedia('(max-width: 860px)')

type Child = Node | string | false | undefined
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<Omit<HTMLElementTagNameMap[K], 'style'>> & { data?: Record<string, string>; aria?: Record<string, string> } = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const { data, aria, ...rest } = props
  const element = Object.assign(document.createElement(tag), rest)
  for (const [name, value] of Object.entries(data ?? {})) element.dataset[name] = value
  for (const [name, value] of Object.entries(aria ?? {})) element.setAttribute(name === 'role' ? name : `aria-${name}`, value)
  element.append(...children.filter((child): child is Node | string => child !== false && child !== undefined))
  return element
}

async function api<T>(method: string, path: string, body?: object, key = token): Promise<T> {
  const response = await fetch(`/api/${path}`, { method, headers: { authorization: `Bearer ${key}` }, ...(body === undefined ? {} : { body: JSON.stringify({ round: view.round, ...body }) }) })
  const value = (await response.json()) as T & { error?: string }
  if (!response.ok) throw new Error(value.error ?? `The review answered ${response.status}.`)
  return value
}

async function picture(item: string, src?: string, before = false): Promise<string> {
  const response = await fetch(`/api/file?${new URLSearchParams({ item, ...(src ? { src } : {}), ...(before ? { before: '1' } : {}) })}`, { headers: { authorization: `Bearer ${token}` } })
  if (!response.ok) throw new Error('No such image.')
  return URL.createObjectURL(await response.blob())
}

interface Row {
  id: number
  item: string
  target: Target
  draft: boolean
  note?: Note
}

interface Pane {
  item: ViewItem
  root: HTMLElement
  /** What pins and the composer are placed in. */
  layer: HTMLElement
  frame?: HTMLIFrameElement
  image?: HTMLImageElement
  boxes: Record<string, Box | null>
  ready?: boolean
  /** Documents: the first block of each run of changes. */
  changes?: HTMLElement[]
  /** Documents: the headings to list as its sections. */
  parts?: HTMLElement[]
  /** The last round's version, while it covers this one. */
  before?: HTMLElement
}

let view: View
let draft: Draft = emptyDraft()
let current: Pane
let active: number | undefined
let comment = false
let state: 'open' | 'sent' | 'offline' | 'elsewhere' = 'open'
let composing: { item: string; target: Target; element: HTMLElement; box: () => Box | null; keep: () => void } | undefined
const panes = new Map<string, Pane>()

const post = (pane: Pane, message: ToBridge): void => pane.frame?.contentWindow?.postMessage(message, new URL(pane.item.url as string).origin)

// Saving

let saving: ReturnType<typeof setTimeout> | undefined
let unsaved = false
let writing = Promise.resolve()
let saveError = ''
function changed(): void {
  unsaved = true
  clearTimeout(saving)
  saving = setTimeout(() => void store(), 250)
  renderBar()
}
async function store(): Promise<void> {
  clearTimeout(saving)
  if (!unsaved || state === 'sent' || state === 'elsewhere') return
  unsaved = false
  writing = writing.then(async () => {
    try {
      await api('PUT', 'draft', { draft })
      if (saveError && $('banner').textContent === saveError) banner('')
      saveError = ''
    } catch (error) {
      unsaved = true
      saveError = `Draft not saved: ${(error as Error).message}`
      if (state === 'open') banner(saveError)
    }
  })
  await writing
}

// Notes

const drafts = (): Row[] => draft.notes.map(note => ({ ...note, draft: true }))
/** Notes the agent answered, for the user to check. */
const answered = (): Row[] => view.notes.filter(note => !note.closed && note.messages.at(-1)?.from === 'agent').map(note => ({ id: note.id, item: note.item, target: note.target, draft: false, note }))
const rows = (): Row[] => [...answered(), ...drafts()]
const nextId = (): number => Math.max(0, ...view.notes.map(note => note.id), ...draft.notes.map(note => note.id)) + 1
const describe = (target: Target): string => [where(target), after(target)].filter(Boolean).join(', ')

function hasFeedback(): boolean {
  return !!composing?.element.querySelector('textarea')?.value.trim() || draft.notes.length > 0 || Object.keys(draft.replies).length > 0 || Object.keys(draft.answers).length > 0
}

/** Opens the box to write a note in, next to `box`. */
function compose(pane: Pane, target: Target, box: () => Box | null): void {
  if (state !== 'open' && state !== 'offline') return
  const text = composing?.element.querySelector('textarea')?.value ?? ''
  closeComposer()
  const area = h('textarea', { value: text, placeholder: 'What should change?', aria: { label: 'Note' }, oninput: renderBar })
  const add = (): void => {
    if (!area.value.trim()) return area.focus()
    draft.notes.push({ id: nextId(), item: pane.item.id, target, text: area.value.trim() })
    changed()
    active = undefined
    closeComposer()
    if (!narrow.matches && draft.notes.length === 1) showPanel(true)
    renderPanel()
    watch(pane)
    renderMarks()
  }
  const element = h('div', { className: 'compose', aria: { role: 'dialog', label: 'New note' } },
    h('p', {}, describe(target)), area,
    h('div', { className: 'row' }, h('button', { type: 'button', className: 'btn main', textContent: 'Add', title: 'Enter', onclick: add }), h('button', { type: 'button', className: 'btn', textContent: 'Cancel', title: 'Escape', onclick: closeComposer })))
  area.onkeydown = event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault()
      add()
    }
    if (event.key === 'Escape') closeComposer()
  }
  composing = { item: pane.item.id, target, element, box, keep: () => (area.value.trim() ? add() : closeComposer()) }
  if (target.type === 'all') showPanel(false)
  pane.layer.append(element)
  renderMarks()
  $('hint').hidden = true
  area.focus({ preventScroll: true })
  if (!pane.frame) element.scrollIntoView({ block: 'nearest' })
}

function closeComposer(): void {
  if (!composing) return
  const { element } = composing
  const back = element.contains(document.activeElement)
  composing = undefined
  element.remove()
  renderBar()
  if (back) guardKeyboard(undefined)
  if (back) (current.frame ?? current.root.querySelector<HTMLElement>('[tabindex="0"]'))?.focus({ preventScroll: true })
  renderMarks()
  renderHint()
}

// Pins

function boxFor(pane: Pane, target: Target, id: string): Box | null {
  const origin = pane.layer.getBoundingClientRect()
  const inLayer = (rect: DOMRect): Box => ({ x: rect.x - origin.x, y: rect.y - origin.y, w: rect.width, h: rect.height })
  switch (target.type) {
    case 'all':
      return null
    case 'element':
      return pane.boxes[id] ?? null
    case 'area': {
      const image = pane.image
      if (!image?.naturalWidth) return null
      const rect = inLayer(image.getBoundingClientRect())
      const [w, height] = target.of
      return { x: rect.x + (target.x / w) * rect.w, y: rect.y + (target.y / height) * rect.h, w: (target.w / w) * rect.w, h: (target.h / height) * rect.h }
    }
    case 'text': {
      const range = quoteRange(pane, target)
      const element = blockAt(pane, target.line)
      if (!element?.checkVisibility()) return null
      return inLayer((range ?? element).getBoundingClientRect())
    }
  }
}

const boxOf = (pane: Pane, element: HTMLElement): Box => {
  const origin = pane.layer.getBoundingClientRect()
  const rect = element.getBoundingClientRect()
  return { x: rect.x - origin.x, y: rect.y - origin.y, w: rect.width, h: rect.height }
}

const blockAt = (pane: Pane, line: number): HTMLElement | undefined => line < 1 ? undefined : [...pane.root.querySelectorAll<HTMLElement>('.b')].findLast(block => Number(block.dataset.line) <= line && line <= Number(block.dataset.end))

function quoteRange(pane: Pane, target: Target): Range | undefined {
  if (target.type !== 'text' || !target.quote) return undefined
  const block = blockAt(pane, target.line)
  if (!block) return undefined
  // Match ignoring white space, which selections and blocks can have differently.
  const spots: [Text, number][] = []
  let text = ''
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    if (node.parentElement?.closest('.cut')) continue
    for (let index = 0; index < node.data.length; index += 1) {
      if (/\s/.test(node.data[index] as string)) continue
      text += node.data[index]
      spots.push([node, index])
    }
  }
  const quote = target.quote.replace(/\s+/g, '')
  const at = text.indexOf(quote)
  const from = spots[at]
  const to = spots[at + quote.length - 1]
  if (at < 0 || !from || !to) return undefined
  const range = document.createRange()
  range.setStart(...from)
  range.setEnd(to[0], to[1] + 1)
  return range
}

function renderMarks(): void {
  const pane = current
  const { layer } = pane
  for (const old of layer.querySelectorAll('.pin, .area')) old.remove()
  const mine = pane.before ? [] : rows().filter(row => row.item === pane.item.id)
  const quotes: Range[] = []
  for (const row of mine) {
    const range = quoteRange(pane, row.target)
    if (range) quotes.push(range)
    const box = boxFor(pane, row.target, String(row.id))
    if (!box) continue
    if (row.target.type === 'area' && row.target.w) layer.prepend(outline('area', box))
    const text = row.draft ? draft.notes.find(note => note.id === row.id)?.text : row.note?.messages.findLast(message => message.from === 'user')?.text
    const pin = h('button', { type: 'button', className: `pin${row.id === active ? ' on' : ''}`, textContent: String(row.id), title: text ?? '', aria: { label: `Note ${row.id}: ${text ?? ''}` }, onclick: () => select(row.id) })
    const point = row.target.type === 'area' ? { x: box.x, y: box.y } : { x: box.x + box.w, y: box.y }
    const limit = pane.frame ? layer.clientWidth - 13 : Infinity
    Object.assign(pin.style, { left: `${Math.max(13, Math.min(point.x, limit))}px`, top: `${pane.frame ? Math.max(13, point.y) : point.y}px` })
    layer.append(pin)
  }
  const now = composing?.item === pane.item.id ? composing : undefined
  if (now?.target.type === 'text') {
    const range = quoteRange(pane, now.target)
    if (range) quotes.push(range)
  }
  if (typeof Highlight === 'function') CSS.highlights.set('notes', new Highlight(...quotes))
  if (now) {
    const box = now.box()
    if (box && now.target.type !== 'text') layer.prepend(outline('area', box))
    place(now.element, box, pane)
  }
}

function outline(className: string, box: Box): HTMLElement {
  const element = h('div', { className })
  Object.assign(element.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px` })
  return element
}

/** Below the box if there's room, else above it, else inside it. */
function place(element: HTMLElement, box: Box | null, pane: Pane): void {
  const { layer } = pane
  const width = element.offsetWidth
  const height = element.offsetHeight
  const view = pane.frame ? { top: 0, bottom: layer.clientHeight } : { top: pane.root.scrollTop, bottom: pane.root.scrollTop + pane.root.clientHeight }
  const at = box ?? { x: layer.clientWidth / 2 - width / 2, y: view.top + 40, w: 0, h: 0 }
  const below = at.y + at.h + 8
  const above = at.y - height - 8
  const top = below + height <= view.bottom ? below : above >= view.top ? above : Math.max(view.top + 8, view.bottom - height - 8)
  Object.assign(element.style, { left: `${Math.max(6, Math.min(at.x, layer.clientWidth - width - 6))}px`, top: `${top}px` })
}

/** Shows a note in the panel, and what it's about in the stage. */
function select(id: number, go = false): void {
  const row = [...answered(), ...drafts()].find(candidate => candidate.id === id)
  if (!row) return
  active = id
  showPanel(true)
  if (row.item !== current.item.id) show(row.item)
  renderPanel()
  if (go) reveal(current, row.target)
  renderMarks()
  $('panel').querySelector(`[data-card="${id}"]`)?.scrollIntoView({ block: 'nearest' })
}

function reveal(pane: Pane, target: Target): void {
  if (target.type === 'element') {
    const steps = target.steps.map(step => step.selector)
    post(pane, { feedback: 1, type: 'show', selector: target.selector, steps })
  } else if (target.type === 'text') {
    const block = blockAt(pane, target.line)
    if (!block) return
    unfold(block)
    block.scrollIntoView({ block: 'center' })
  } else if (target.type === 'area') {
    const box = boxFor(pane, target, '')
    if (box) pane.root.scrollTo({ top: box.y - 60, left: box.x - 60 })
  }
}

// Documents

function inline(nodes: Inline[], item: string): Node[] {
  return nodes.map(node => {
    switch (node.t) {
      case 'text':
        return document.createTextNode(node.v)
      case 'code':
        return h('code', {}, node.v)
      case 'strong':
      case 'em':
      case 'del':
        return h(node.t, {}, ...inline(node.c, item))
      case 'added':
        return h('ins', {}, ...inline(node.c, item))
      case 'removed':
        return h('del', { className: 'cut' }, ...inline(node.c, item))
      case 'br':
        return h('br')
      case 'link': {
        const safe = /^(https?:|mailto:)/i.test(node.href)
        return safe ? h('a', { href: node.href, target: '_blank', rel: 'noopener noreferrer', title: node.href }, ...inline(node.c, item)) : h('span', { title: node.href }, ...inline(node.c, item))
      }
      case 'image': {
        // Pictures on the web aren't loaded: that would tell their server about the review.
        if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(node.src)) return h('span', { title: node.src }, `[Image: ${node.alt || node.src}]`)
        const image = h('img', { alt: node.alt, title: node.alt })
        picture(item, node.src).then(url => (image.src = url), () => image.replaceWith(`[Missing image: ${node.src}]`))
        return image
      }
    }
  })
}

const NAMES: Record<Block['kind'], string> = { heading: 'Heading', para: 'Paragraph', item: 'List item', code: 'Code', table: 'Table', drawing: 'Drawing', question: 'Question', rule: 'Line' }

function blockElement(block: Block, item: string): HTMLElement {
  if (block.kind === 'question') return ask(block.question)
  if (block.kind === 'rule') return h('hr')
  const element = h('div', { className: `b ${block.kind}`, tabIndex: -1, data: { line: String(block.line), end: String(block.end), label: NAMES[block.kind] } })
  if (block.depth) element.style.marginLeft = `${block.depth * 20 - 8}px`
  if (block.quote) element.classList.add('quoted')
  switch (block.kind) {
    case 'heading':
      element.append(h(`h${Math.min(block.level, 4)}` as 'h1', {}, ...inline(block.c, item)))
      break
    case 'para':
      element.append(h('p', {}, ...inline(block.c, item)))
      break
    case 'item':
      element.append(h('span', { className: 'mark' }, block.task === undefined ? block.marker : block.task ? '☑' : '☐'), h('p', {}, ...inline(block.c, item)))
      break
    case 'code':
      element.append(h('pre', {}, h('code', {}, ...(block.lines?.map(line => h(line.change === 'added' ? 'ins' : line.change === 'removed' ? 'del' : 'span', { className: line.change === 'removed' ? 'line cut' : 'line' }, `${line.text}\n`)) ?? [block.text]))))
      break
    case 'drawing':
      element.append(h('p', {}, block.label))
      break
    case 'table':
      element.append(h('div', { className: 'scroll' }, h('table', {},
        h('thead', {}, h('tr', {}, ...block.head.map(cell => h('th', {}, ...inline(cell, item))))),
        h('tbody', {}, ...block.rows.map(row => h('tr', {}, ...row.map(cell => h('td', {}, ...inline(cell, item)))))))))
      break
  }
  if (block.change) element.classList.add(block.change)
  // There's nothing left to comment on, except that it's gone.
  if (block.change === 'removed') element.dataset.line = element.dataset.end = '0'
  return element
}

/** A block's text without the words that are gone. */
function textOf(node: DocumentFragment | HTMLElement): string {
  const copy = node.cloneNode(true) as DocumentFragment | HTMLElement
  if (!(node instanceof HTMLElement && node.matches('.removed'))) for (const cut of copy.querySelectorAll('.cut, .removed')) cut.remove()
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim()
}

/** A page or image that's gone. */
function gonePane(item: ViewItem): Pane {
  const layer = h('div', { className: 'layer' })
  return { item, layer, boxes: {}, root: h('div', { className: 'pane' }, h('div', { className: 'sheet doc' }, h('p', { className: 'empty' }, 'This file was removed.'), layer)) }
}

/** Where each run of changes starts. */
const changesIn = (blocks: Block[]): number[] => blocks.flatMap((block, index) => (block.change && !blocks[index - 1]?.change ? [index] : []))

function docPane(item: ViewItem): Pane {
  const layer = h('div', { className: 'layer' })
  const all = item.blocks ?? []
  const elements = all.map(block => blockElement(block, item.id))
  const next = listed ? view.items[view.items.indexOf(item) + 1] : undefined
  const onward = next && h('button', { type: 'button', className: 'after', textContent: `Next: ${nameOf(next)}`, onclick: () => {
    show(next.id)
    ;(current.frame ?? current.root.querySelector<HTMLElement>('[tabindex="0"]'))?.focus({ preventScroll: true })
  } })
  const sheet = h('div', { className: 'sheet doc' }, item.gone && h('p', { className: 'empty' }, 'This file was removed. This is what it said.'), ...elements, onward, layer)
  const pane: Pane = { item, layer, boxes: {}, root: h('div', { className: 'pane' }, sheet), changes: changesIn(all).map(index => elements[index] as HTMLElement), parts: partsOf(item).map(part => elements[part.index] as HTMLElement) }
  pane.root.addEventListener('scroll', markPart, { passive: true })
  if (pane.changes?.length) fold(all, elements)
  const blocks = [...sheet.querySelectorAll<HTMLElement>('.b')]
  if (blocks[0]) blocks[0].tabIndex = 0

  const pick = (first: HTMLElement, last = first, quote = ''): void => {
    const text = textOf(first)
    const gone = first.matches('.removed')
    const target: Target = {
      type: 'text', line: Number(first.dataset.line), end: Number(last.dataset.end),
      label: `${gone ? 'Removed ' : ''}${gone ? first.dataset.label?.toLowerCase() : first.dataset.label} "${text.length > 60 ? `${text.slice(0, 57)}...` : text}"`, ...(quote ? { quote } : {}),
    }
    compose(pane, target, () => (gone ? boxOf(pane, first) : boxFor(pane, target, '')))
  }
  sheet.addEventListener('pointerup', event => {
    const target = event.target as HTMLElement
    if (event.button !== 0 || target.closest('.layer, .ask, .fold, .after, a')) return
    const selection = getSelection()
    const range = selection && !selection.isCollapsed ? selection.getRangeAt(0) : undefined
    const blockOf = (node: Node): HTMLElement | null => (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('.b') ?? null
    const first = range && blockOf(range.startContainer)
    if (range && first) {
      // A selection that ends at the start of the next block doesn't include it.
      const end = range.endOffset === 0 ? null : blockOf(range.endContainer)
      return pick(first, end ?? first, textOf(range.cloneContents()).slice(0, 2000))
    }
    const block = target.closest<HTMLElement>('.b')
    if (block) pick(block)
  })
  sheet.addEventListener('keydown', event => {
    const block = event.target as HTMLElement
    if (!block.classList.contains('b')) return
    if (event.key === 'Enter') {
      event.preventDefault()
      return pick(block)
    }
    const by = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    const shown = blocks.filter(candidate => candidate.checkVisibility())
    const next = by && shown[shown.indexOf(block) + by]
    if (!next) return
    event.preventDefault()
    block.tabIndex = -1
    next.tabIndex = 0
    next.focus()
  })
  sheet.addEventListener('load', renderMarks, true)
  return pane
}

/** Hides runs of unchanged blocks behind a button, keeping what's around each change and the heading above it. */
function fold(blocks: Block[], elements: HTMLElement[]): void {
  const keep = blocks.map((block, index) => !!block.change || !!blocks[index - 1]?.change || !!blocks[index + 1]?.change || (block.kind === 'question' && !view.asked.includes(block.question.id)))
  blocks.forEach((block, index) => {
    if (!block.change) return
    let level = 7
    for (let above = index - 1; above >= 0 && level > 1; above -= 1) {
      const heading = blocks[above] as Block
      if (heading.kind !== 'heading' || heading.level >= level) continue
      level = heading.level
      keep[above] = true
    }
  })
  for (let from = 0; from < blocks.length; from += 1) {
    if (keep[from]) continue
    let to = from
    while (to < blocks.length && !keep[to]) to += 1
    // Folding one or two blocks saves nothing.
    if (to - from > 2) {
      const run = elements.slice(from, to)
      const button = h('button', { type: 'button', className: 'fold', textContent: `${run.length} unchanged`, title: 'Show', onclick: () => {
        for (const element of run) element.classList.remove('folded')
        button.remove()
        run[0]?.focus({ preventScroll: true })
        renderMarks()
      } })
      for (const element of run) element.classList.add('folded')
      run[0]?.before(button)
    }
    from = to
  }
}

/** Shows a block that's folded away, by opening its run. */
function unfold(element: HTMLElement): void {
  if (!element.classList.contains('folded')) return
  let above = element.previousElementSibling
  while (above && !above.matches('.fold')) above = above.previousElementSibling
  ;(above as HTMLElement | null)?.click()
}

let step = -1
/** Goes to the next or previous change. */
function go(by: number): void {
  const changes = current.changes ?? []
  if (!changes.length) return
  step = (step + by + changes.length + (step < 0 && by < 0 ? 1 : 0)) % changes.length
  const change = changes[step] as HTMLElement
  change.scrollIntoView({ block: 'center' })
  if (!change.matches('.b')) return renderBar()
  change.focus({ preventScroll: true })
  renderBar()
}

// Interactive HTML mocks

/** A message from a frame, if it has the right shape. Whatever runs in the frame could have sent it. */
function readMessage(data: unknown): FromBridge | undefined {
  const message = data as Record<string, unknown> | null
  if (!message || typeof message !== 'object' || message.feedback !== 1) return undefined
  const text = (value: unknown): string => (typeof value === 'string' ? value : '')
  const box = (value: unknown): Box | null => {
    const { x, y, w, h: height } = (value ?? {}) as Record<string, unknown>
    return [x, y, w, height].every(Number.isFinite) ? { x: x as number, y: y as number, w: w as number, h: height as number } : null
  }
  switch (message.type) {
    case 'ready':
      return { feedback: 1, type: 'ready', path: text(message.path) }
    case 'hover':
      return { feedback: 1, type: 'hover', box: box(message.box) }
    case 'key':
      return { feedback: 1, type: 'key', key: text(message.key) }
    case 'boxes': {
      const boxes = message.boxes && typeof message.boxes === 'object' ? Object.entries(message.boxes) : []
      return { feedback: 1, type: 'boxes', boxes: Object.fromEntries(boxes.map(([id, value]) => [id, box(value)])) }
    }
    case 'pick': {
      const target = (message.target ?? {}) as Record<string, unknown>
      const at = box(message.box)
      if (!at) return undefined
      const steps = (Array.isArray(target.steps) ? target.steps : []).slice(-12).map((step: Record<string, unknown> | null) => ({ label: text(step?.label), selector: text(step?.selector) }))
      return { feedback: 1, type: 'pick', box: at, target: { selector: text(target.selector), role: text(target.role), name: text(target.name), html: text(target.html), quote: text(target.quote), path: text(target.path), steps, width: Number(target.width) || 0 } }
    }
    default:
      return undefined
  }
}

/** The review's own field the user is typing in. */
let field: HTMLElement | undefined

/**
 * A page in a frame can take the keyboard at any time, and browsers have no way to
 * forbid it: what the user types next would go to the page. So while they type, a
 * frame can't be clicked by accident, and one that takes the keyboard is closed.
 */
function guardKeyboard(now: HTMLElement | undefined): void {
  field = now
  for (const pane of panes.values()) if (pane.frame) pane.layer.classList.toggle('shield', !!now)
}

function checkKeyboard(): void {
  const thief = document.activeElement
  if (!field || !(thief instanceof HTMLIFrameElement)) return
  const back = field
  for (const pane of panes.values()) {
    if (pane.before === thief) void toggleBefore(pane)
    if (pane.frame !== thief) continue
    // Removing it stops its scripts at once; loading something else in it wouldn't.
    thief.remove()
    pane.ready = false
    pane.boxes = {}
    const cover = h('div', { className: 'closed' }, h('p', {}, 'This page took the keyboard while you were writing, so it was closed.'), h('button', { type: 'button', className: 'btn', textContent: 'Show it again', onclick: () => {
      cover.remove()
      pane.layer.before(thief)
    } }))
    pane.layer.prepend(cover)
  }
  back.focus({ preventScroll: true })
  setTimeout(() => field === back && back.focus({ preventScroll: true }))
}

function livePane(item: ViewItem): Pane {
  const layer = h('div', { className: 'layer' })
  const frame = h('iframe', { title: item.name })
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-modals')
  const pane: Pane = { item, layer, frame, boxes: {}, root: h('div', { className: 'pane live' }, h('div', { className: 'sheet' }, frame, layer)) }
  const origin = new URL(item.url as string).origin
  const hover = h('div', { className: 'hover', hidden: true })
  layer.append(hover)
  // Clicking away from a note keeps it.
  layer.onpointerdown = event => {
    if (event.target !== layer) return
    guardKeyboard(undefined)
    if (composing) composing.keep()
    else (document.activeElement as HTMLElement | null)?.blur()
  }
  addEventListener('message', event => {
    if (!event.source || event.source !== frame.contentWindow || event.origin !== origin) return
    const message = readMessage(event.data)
    if (!message) return
    if (message.type === 'ready') {
      pane.ready = true
      setMode(comment)
      watch(pane)
      renderHint()
    } else if (message.type === 'hover') {
      hover.hidden = !message.box
      if (message.box) hover.style.cssText = outline('', message.box).style.cssText
    } else if (message.type === 'boxes') {
      pane.boxes = message.boxes
      if (pane === current) renderMarks()
    } else if (message.type === 'pick' && comment && pane === current) {
      const { quote, ...rest } = message.target
      pane.boxes.new = message.box
      const target: Target = { type: 'element', ...rest, ...(quote ? { quote } : {}) }
      hover.hidden = true
      compose(pane, target, () => pane.boxes.new ?? null)
      watch(pane)
    } else if (message.type === 'key' && pane === current) {
      if (composing) composing.keep()
      else setMode(message.key === 'c' ? !comment : false)
    }
  })
  frame.onload = () => setTimeout(renderHint, 1500)
  frame.src = item.url as string
  return pane
}

/** Asks the frame where the elements with notes are, now and whenever they move. */
function watch(pane: Pane): void {
  const targets = rows().flatMap(row => (row.item === pane.item.id && row.target.type === 'element' ? [{ id: String(row.id), selector: row.target.selector }] : []))
  if (composing?.item === pane.item.id && composing.target.type === 'element') targets.push({ id: 'new', selector: composing.target.selector })
  post(pane, { feedback: 1, type: 'watch', targets })
}

function setMode(on: boolean): void {
  comment = on
  $('mode').setAttribute('aria-pressed', String(on))
  for (const pane of panes.values()) post(pane, { feedback: 1, type: 'mode', comment: on })
  renderHint()
}

// Images

function imagePane(item: ViewItem): Pane {
  const layer = h('div', { className: 'layer' })
  const image = h('img', { alt: item.name, draggable: false })
  const canvas = h('div', { className: 'canvas' }, image, layer)
  const pane: Pane = { item, layer, image, boxes: {}, root: h('div', { className: 'pane' }, h('div', { className: 'sheet art' }, canvas)) }
  picture(item.id).then(url => (image.src = url), () => canvas.replaceChildren(h('p', {}, `${item.name} couldn't be shown.`)))
  image.onload = () => {
    renderMarks()
    renderBar()
  }
  const point = (event: PointerEvent): { x: number; y: number } => {
    const rect = image.getBoundingClientRect()
    const clamp = (value: number, max: number): number => Math.round(Math.max(0, Math.min(1, value)) * max)
    return { x: clamp((event.clientX - rect.x) / rect.width, image.naturalWidth), y: clamp((event.clientY - rect.y) / rect.height, image.naturalHeight) }
  }
  image.onpointerdown = down => {
    if (down.button !== 0 || !image.naturalWidth) return
    const start = point(down)
    const area = (event: PointerEvent): Target & { type: 'area' } => {
      const end = point(event)
      const size = { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), w: Math.abs(start.x - end.x), h: Math.abs(start.y - end.y) }
      const rect = image.getBoundingClientRect()
      const small = (size.w * rect.width) / image.naturalWidth < 6 || (size.h * rect.height) / image.naturalHeight < 6
      return { type: 'area', ...(small ? { ...start, w: 0, h: 0 } : size), of: [image.naturalWidth, image.naturalHeight] }
    }
    // With a finger, dragging scrolls and a tap marks a spot.
    const draws = down.pointerType !== 'touch'
    let box: HTMLElement | undefined
    if (draws) image.setPointerCapture(down.pointerId)
    image.onpointermove = move => {
      if (!draws) return
      box?.remove()
      box = outline('area', boxFor(pane, area(move), '') as Box)
      layer.append(box)
    }
    const stop = (): void => {
      image.onpointermove = image.onpointerup = image.onpointercancel = null
      box?.remove()
    }
    image.onpointercancel = stop
    image.onpointerup = up => {
      stop()
      const target = area(up)
      compose(pane, target, () => boxFor(pane, target, ''))
    }
  }
  return pane
}

/** Shows the last round's version in place of this one, or this one again. */
async function toggleBefore(pane: Pane): Promise<void> {
  composing?.keep()
  if (pane.before) {
    pane.before.remove()
    delete pane.before
  } else {
    const cover = pane.frame ? h('iframe', { className: 'before', title: `${pane.item.name}, before`, src: pane.item.before as string }) : h('img', { className: 'before', alt: `${pane.item.name}, before`, src: await picture(pane.item.id, undefined, true) })
    if (pane.frame) cover.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-modals')
    pane.before = cover
    pane.layer.before(cover)
  }
  renderBar()
  renderMarks()
  renderHint()
}

// Questions

function ask(question: Question): HTMLElement {
  const set = (change: { choice?: number; text?: string }): void => {
    const answer = { ...view.answers[question.id], ...draft.answers[question.id], ...change }
    if (answer.choice === undefined && !answer.text?.trim()) delete draft.answers[question.id]
    else draft.answers[question.id] = answer
    changed()
  }
  const answer = draft.answers[question.id] ?? view.answers[question.id]
  const text = h('input', { type: 'text', value: answer?.text ?? '', placeholder: question.options.length ? 'Something else, or why' : 'Your answer', aria: { label: `${question.text} In your own words` }, oninput: () => set({ text: text.value }) })
  return h('fieldset', { className: 'ask' }, h('legend', {}, question.text),
    ...question.options.map((option, index) => h('label', {},
      h('input', { type: 'radio', name: question.id, checked: answer?.choice === index, onchange: () => set({ choice: index }) }),
      h('span', {}, option.text, index === question.suggested && h('span', { className: 'best' }, ' (suggested)'), option.why ? h('br') : undefined, option.why ? h('small', {}, option.why) : undefined))),
    text)
}

// The panel

function showPanel(open: boolean): void {
  $('panel').hidden = !open
  $('toggle').setAttribute('aria-expanded', String(open))
  renderList()
  renderHint()
  renderMarks()
}

function renderPanel(): void {
  const panel = $('panel')
  const top = panel.scrollTop
  const whereButton = (row: Row): HTMLElement => {
    const text = `${row.item === current.item.id ? '' : `${nameOf(view.items.find(item => item.id === row.item) as ViewItem)}: `}${describe(row.target)}`
    return h('button', { type: 'button', className: 'where', textContent: text, title: text, onclick: () => select(row.id, true) })
  }
  const card = (row: Row, ...children: Child[]): HTMLElement => h('div', { className: `card${row.id === active ? ' on' : ''}`, data: { card: String(row.id) } }, h('span', { className: 'num' }, String(row.id)), ...children)

  const check = answered().map(row => {
    const messages = row.note!.messages
    const reply = draft.replies[row.id]
    const last = messages.at(-1)!
    const flag = (): void => {
      if (reply) delete draft.replies[row.id]
      else draft.replies[row.id] = { text: '' }
      active = row.id
      changed()
      renderPanel()
      renderMarks()
      panel.querySelector<HTMLElement>(`[data-card="${row.id}"] ${reply ? '.btn' : 'textarea'}`)?.focus()
    }
    return card(row, h('div', {}, whereButton(row), h('p', {}, messages.findLast(message => message.from === 'user')?.text ?? ''),
      h('p', { className: `answer${last.done ? ' did' : ''}` }, h('b', {}, last.done ? 'Done' : 'Not changed'), last.text),
      h('div', { className: 'row' }, h('button', { type: 'button', className: 'btn', textContent: 'Not yet', title: 'Send it back. Otherwise it counts as settled', aria: { pressed: String(!!reply) }, onclick: flag })),
      reply ? h('textarea', { value: reply.text, rows: 1, placeholder: "What's still wrong?", aria: { label: `What's still wrong with note ${row.id}` }, oninput: event => {
        reply.text = (event.target as HTMLTextAreaElement).value
        changed()
      } }) : undefined))
  })
  const own = draft.notes.map(note => {
    const row: Row = { ...note, draft: true }
    return card(row, h('div', {}, whereButton(row), h('textarea', { className: 'said', value: note.text, rows: 1, aria: { label: `Note ${note.id}` }, oninput: event => {
      note.text = (event.target as HTMLTextAreaElement).value
      changed()
    } })), h('button', { type: 'button', className: 'x', textContent: '×', title: 'Delete', aria: { label: `Delete note ${note.id}` }, onclick: () => {
      draft.notes = draft.notes.filter(other => other !== note)
      changed()
      renderPanel()
      renderMarks()
      watch(current)
      $('toggle').focus()
    } }))
  })
  panel.replaceChildren(
    ...(view.summary ? [h('p', { className: 'summary' }, view.summary)] : []),
    ...current.item.questions.map(ask),
    ...(check.length ? [h('h2', {}, 'Answers to your notes'), ...check] : []),
    ...(own.length ? [h('h2', {}, 'Your notes'), ...own] : []),
    ...(check.length || own.length || current.item.questions.length ? [] : [h('p', { className: 'empty' }, 'No notes yet.')]),
    h('div', { className: 'row' }, h('button', { type: 'button', className: 'btn', textContent: 'Note on all of it', onclick: () => compose(current, { type: 'all' }, () => null) })),
  )
  panel.scrollTop = top
}

// The list of what's under review: titles, sections, and what needs the user

/** There's enough under review to get lost in, so it gets a list instead of tabs. */
let listed = false
/** Whether the user wants it, where there's room beside the stage; elsewhere it's a menu. */
let listOpen = true
let menuOpen = false
const names = new Map<string, string>()

const nameOf = (item: ViewItem): string => names.get(item.id) ?? item.name
const textIn = (nodes: Inline[]): string => nodes.map(node => (node.t === 'removed' || node.t === 'image' ? '' : 'c' in node ? textIn(node.c) : 'v' in node ? node.v : ' ')).join('').replace(/\s+/g, ' ').trim()
/** What happened to it since the last round, in a word or two. */
function newsOf(item: ViewItem, count = false): Child {
  const changes = count ? changesIn(item.blocks ?? []).length : 0
  const text = item.gone ? 'removed' : item.added ? 'new' : item.changed ? (changes ? `${changes} ${changes === 1 ? 'change' : 'changes'}` : 'changed') : ''
  return text ? h('span', { className: item.gone ? 'dot gone' : 'dot' }, text) : undefined
}
const tipOf = (item: ViewItem): string => `${item.name}${item.was ? `, was ${item.was}` : ''}`
const isHeading = (block: Block): block is Block & { kind: 'heading' } => block.kind === 'heading' && !block.quote && !block.depth && block.change !== 'removed'
const wordsIn = (item: ViewItem): number => (item.blocks ?? []).reduce((sum, block) => sum + (block.change === 'removed' || block.kind === 'drawing' ? 0 : block.source.split(/\s+/).length), 0)

/** A document's top headings, not counting its title. */
function partsOf(item: ViewItem): { index: number; text: string }[] {
  const blocks = item.blocks ?? []
  const all = blocks.flatMap((block, index) => (isHeading(block) ? [{ index, level: block.level, text: textIn(block.c) }] : []))
  const lowest = Math.min(...all.slice(1).map(({ level }) => level))
  return all.filter(({ level }, at) => level === lowest && (at > 0 || all.length > 2))
}

function nameItems(): void {
  listed = view.items.length > 2 || view.items.some(item => wordsIn(item) > 1000 && partsOf(item).length > 3)
  if (!listed) return
  const titles = view.items.map(item => (item.kind === 'doc' ? textIn(item.blocks?.find(isHeading)?.c ?? []) : item.title) || item.name)
  view.items.forEach((item, index) => names.set(item.id, titles.filter(title => title === titles[index]).length > 1 ? item.name : (titles[index] as string)))
}

/** The list fits beside the stage, with the notes open or not. */
const hasRoom = (): boolean => innerWidth - 236 - (narrow.matches || $('panel').hidden ? 0 : 288) >= 560

function renderList(): void {
  const button = $('contents')
  button.hidden = !listed
  $('tabs').hidden = listed
  if (!listed) return
  $('stage').removeAttribute('role')
  const beside = hasRoom()
  if (beside) menuOpen = false
  const open = beside ? listOpen : menuOpen
  const list = $('list')
  const one = view.items.length === 1
  button.replaceChildren(...(open && beside ? [view.title] : [nameOf(current.item), ...(one ? [] : [h('span', {}, `${view.items.indexOf(current.item) + 1} of ${view.items.length}`)])]))
  button.title = open ? 'Hide the list' : "Show everything that's under review"
  button.setAttribute('aria-expanded', String(open))
  list.classList.toggle('menu', !beside)
  $('shade').hidden = !open || beside
  const notes = countNotes()
  const key = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('#list button')?.dataset
  const top = list.scrollTop
  list.replaceChildren(h('ul', {}, ...view.items.map(item => {
    const here = item === current.item
    const inside = (item.blocks ?? []).flatMap(block => (block.kind === 'question' && block.change !== 'removed' ? [block.question] : []))
    const open = [...item.questions, ...inside].filter(question => !draft.answers[question.id] && !view.asked.includes(question.id)).length
    const count = notes.get(item.id)
    const news = newsOf(item, true) ?? (item.kind === 'doc' ? `${Math.max(1, Math.round(wordsIn(item) / 200))} min` : undefined)
    const facts: Child[] = [news, news && open ? ', ' : undefined, open ? `${open} ${open === 1 ? 'question' : 'questions'}` : undefined]
    const parts = here ? partsOf(item) : []
    return h('li', {},
      h('button', { type: 'button', title: tipOf(item), data: { tab: item.id }, aria: here ? { current: 'page' } : {}, onclick: () => choose(item) },
        count ? h('span', { className: 'num', title: `${count} ${count === 1 ? 'note' : 'notes'}` }, String(count)) : undefined, nameOf(item), facts.some(Boolean) && h('small', {}, ...facts)),
      parts.length > 1 ? h('ul', { className: 'parts' }, ...parts.map((part, index) => h('li', {}, h('button', { type: 'button', data: { part: String(index) }, onclick: () => goTo(index) }, part.text)))) : undefined)
  })))
  list.hidden = !open
  list.scrollTop = top
  if (key?.tab) list.querySelector<HTMLElement>(`[data-tab="${key.tab}"]`)?.focus({ preventScroll: true })
  if (key?.part) list.querySelector<HTMLElement>(`[data-part="${key.part}"]`)?.focus({ preventScroll: true })
  markPart()
}

function closeMenu(): void {
  if (!menuOpen) return
  menuOpen = false
  renderList()
  $('contents').focus({ preventScroll: true })
}

function choose(item: ViewItem): void {
  show(item.id)
  closeMenu()
}

/** The section the user went to, which may be too short to scroll to the top. */
let wanted = -1
function goTo(index: number): void {
  const part = current.parts?.[index]
  if (!part) return
  unfold(part)
  wanted = index
  part.scrollIntoView({ block: 'start' })
  closeMenu()
  markPart()
}

/** Marks the section that's being read. */
function markPart(): void {
  const { root, parts = [] } = current
  if (!listed || !parts.length) return
  const { top, bottom } = root.getBoundingClientRect()
  const spots = parts.map(part => (part.checkVisibility() ? part.getBoundingClientRect().top : Infinity))
  let now = spots.findLastIndex(spot => spot <= top + 90)
  if (root.scrollTop + root.clientHeight >= root.scrollHeight - 2 && root.scrollTop > 0) now = wanted >= Math.max(now, 0) && (spots[wanted] as number) < bottom ? wanted : Math.max(now, spots.findLastIndex(spot => spot < bottom))
  else if (wanted !== now) wanted = -1
  for (const button of $('list').querySelectorAll<HTMLElement>('[data-part]')) {
    if (Number(button.dataset.part) === now) button.setAttribute('aria-current', 'location')
    else button.removeAttribute('aria-current')
  }
}

// The bar

function countNotes(): Map<string, number> {
  const counts = new Map<string, number>()
  for (const row of rows()) counts.set(row.item, (counts.get(row.item) ?? 0) + 1)
  return counts
}

function renderBar(): void {
  const tabs = $('tabs')
  const counts = countNotes()
  const buttons = view.items.map(item => {
    const count = view.items.length > 1 ? counts.get(item.id) : undefined
    return h('button', { type: 'button', title: tipOf(item), data: { tab: item.id }, tabIndex: item === current.item ? 0 : -1, aria: { role: 'tab', selected: String(item === current.item), controls: 'stage' }, onclick: () => show(item.id) },
      item.name, newsOf(item), count ? h('span', { className: 'num' }, String(count)) : undefined)
  })
  const focused = tabs.contains(document.activeElement)
  tabs.replaceChildren(...(listed ? [] : buttons))
  const selected = tabs.querySelector<HTMLElement>('[aria-selected=true]')
  if (focused) selected?.focus()
  renderList()
  const total = rows().length
  $('toggle').replaceChildren('Notes', ...(total ? [h('span', { className: 'num' }, String(total))] : []))
  $('mode').hidden = !current.frame || !!current.before
  const changes = current.changes?.length ?? 0
  $('changes').hidden = !changes
  $('step').textContent = step < 0 ? `${changes} ${changes === 1 ? 'change' : 'changes'}` : `${step + 1} of ${changes}`
  $('before').hidden = !current.item.before
  $('before').setAttribute('aria-pressed', String(!!current.before))
  const size = $('size')
  const image = current.image
  const fits = !!image && image.naturalWidth <= current.root.clientWidth - 24
  size.hidden = !image || !!current.before || fits
  size.setAttribute('aria-pressed', String(!!current.root.querySelector('.art.full')))
  const go = $<HTMLButtonElement>('go')
  go.textContent = state === 'sent' ? 'Sent' : hasFeedback() ? 'Send' : 'Approve'
  go.title = hasFeedback() ? 'Send your notes and answers to the agent' : 'Tell the agent this is good as it is'
  go.disabled = state !== 'open'
}

function renderHint(): void {
  const hint = $('hint')
  const { item, frame, ready } = current
  let text = ''
  if (frame && !ready) text = `Notes on parts of this page don't work here. You can still add one on all of it, under Notes.`
  else if (item.kind === 'image') text = 'Click a spot or drag a box to comment'
  else if (item.kind === 'doc') text = 'Click a paragraph or select words to comment'
  else text = comment ? 'Click anything to comment on it' : 'Press C to comment'
  const loading = frame && !ready && performance.now() < 4000
  hint.textContent = text
  hint.hidden = !!loading || (!!item.gone && item.kind !== 'doc') || !!current.before || !!composing || state !== 'open' || (narrow.matches && !$('panel').hidden) || ((!frame || ready === true) && (view.round > 1 || view.notes.length + draft.notes.length > 0))
}

function banner(text: string, ...buttons: HTMLElement[]): void {
  $('banner').hidden = !text
  $('banner').replaceChildren(text, ...buttons)
}

function show(id: string): void {
  const item = view.items.find(candidate => candidate.id === id) ?? (view.items[0] as ViewItem)
  if (composing && composing.item !== item.id) composing.keep()
  let pane = panes.get(item.id)
  if (!pane) {
    pane = item.kind === 'doc' ? docPane(item) : item.gone ? gonePane(item) : item.kind === 'image' ? imagePane(item) : livePane(item)
    panes.set(item.id, pane)
    $('stage').append(pane.root)
  }
  if (current !== pane) step = wanted = -1
  current = pane
  for (const other of panes.values()) other.root.hidden = other !== pane
  renderBar()
  renderPanel()
  renderMarks()
  renderHint()
  watch(pane)
}

// Sending, and following the agent to the next round

async function submit(): Promise<void> {
  if (state !== 'open') return
  // A note that's still being written counts.
  composing?.keep()
  const approve = !hasFeedback()
  clearTimeout(saving)
  const go = $<HTMLButtonElement>('go')
  go.disabled = true
  try {
    await writing
    await api('POST', 'send', { draft, approve })
  } catch (error) {
    banner(`That didn't send: ${(error as Error).message}`)
    go.disabled = false
    return
  }
  state = 'sent'
  unsaved = false
  $('stage').inert = true
  $('panel').inert = true
  showPanel(false)
  banner(approve ? 'Approved. You can close this tab.' : 'Sent. Leave this tab open and the next round appears here.')
  renderBar()
  renderHint()
}

async function ping(): Promise<void> {
  const answer = await api<{ id: string; instance: string; round: number }>('GET', `ping${document.visibilityState === 'visible' ? '?visible' : ''}`, undefined, view.watch).catch(() => undefined)
  if (state === 'elsewhere') return
  if (answer?.id === view.id && answer.instance !== view.instance) {
    // The command runs again. Keep anything written while it wasn't.
    composing?.keep()
    if (answer.round === view.round) {
      await store()
      await writing
      if (unsaved) return
    }
    location.reload()
  } else if (!answer && state === 'open') {
    state = 'offline'
    banner('The agent stopped waiting. Ask it to run feedback ask --again, and keep this tab open: what you write now is only here.')
    renderBar()
  } else if (answer && state === 'offline') {
    state = 'open'
    banner('')
    await store()
    renderBar()
  }
}

async function start(): Promise<void> {
  try {
    view = await api<View>('GET', 'review')
  } catch (error) {
    banner(`${error instanceof TypeError ? 'The agent isn\'t waiting for feedback.' : (error as Error).message} Use the newest link it printed.`)
    return
  }
  draft = view.draft
  document.title = view.round > 1 ? `${view.title} (round ${view.round})` : view.title

  const channel = new BroadcastChannel('rwoll-feedback')
  channel.onmessage = event => {
    if (event.data !== view.id || state === 'elsewhere') return
    state = 'elsewhere'
    $('main').inert = true
    banner('This review is open in another tab.', h('button', { type: 'button', className: 'btn', textContent: 'Use this tab', onclick: () => location.reload() }))
    renderBar()
  }
  channel.postMessage(view.id)
  nameItems()

  show((view.items.find(item => item.changed || item.added) ?? (view.items[0] as ViewItem)).id)
  if (answered().length || view.summary || (!narrow.matches && (draft.notes.length || current.item.questions.length))) showPanel(true)

  $('go').onclick = () => void submit()
  $('contents').onclick = () => {
    if (hasRoom()) listOpen = !listOpen
    else menuOpen = !menuOpen
    renderList()
  }
  $('shade').onclick = closeMenu
  $('toggle').onclick = () => showPanel(!!$('panel').hidden)
  $('mode').onclick = () => setMode(!comment)
  $('size').onclick = () => {
    current.root.querySelector('.sheet')?.classList.toggle('full')
    renderBar()
    renderMarks()
  }
  $('next').onclick = () => go(1)
  $('previous').onclick = () => go(-1)
  $('before').onclick = () => void toggleBefore(current)
  $('tabs').onkeydown = event => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (!by) return
    const index = view.items.indexOf(current.item)
    show((view.items[(index + by + view.items.length) % view.items.length] as ViewItem).id)
    $('tabs').querySelector<HTMLElement>('[aria-selected=true]')?.focus()
  }
  addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      if (menuOpen) closeMenu()
      else if (composing) closeComposer()
      else if (comment) setMode(false)
      else if (narrow.matches) showPanel(false)
    }
    if (event.metaKey || event.ctrlKey || event.altKey || (event.target as Element).closest('textarea, input[type=text]')) return
    if (event.key === 'c' && current.frame && !current.before) {
      event.preventDefault()
      setMode(!comment)
    }
    if (event.key === 'n' || event.key === 'p') go(event.key === 'n' ? 1 : -1)
  })
  document.addEventListener('focusin', event => {
    const target = event.target as HTMLElement
    if (!(target instanceof HTMLIFrameElement)) guardKeyboard(target.matches('textarea, input[type=text]') ? target : undefined)
  })
  // Tab leaves the field on purpose.
  document.addEventListener('keydown', event => event.key === 'Tab' && guardKeyboard(undefined), true)
  document.addEventListener('focusout', checkKeyboard)
  addEventListener('blur', () => {
    checkKeyboard()
    setTimeout(checkKeyboard)
  })
  addEventListener('beforeunload', event => {
    if (state !== 'sent' && (unsaved || composing?.element.querySelector('textarea')?.value.trim())) event.preventDefault()
  })
  new ResizeObserver(() => {
    renderBar()
    renderMarks()
  }).observe($('stage'))
  addEventListener('pagehide', () => {
    if (unsaved && state === 'open') void fetch('/api/draft', { method: 'PUT', keepalive: true, headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ round: view.round, draft }) })
  })
  setInterval(() => void ping(), 1500)
  void ping()
}

void start()
