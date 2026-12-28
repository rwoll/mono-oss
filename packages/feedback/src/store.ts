// Reviews on disk, one JSON file each, readable only by the user. Notes are saved
// as they are written, so closing the tab or stopping the command loses nothing.
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { compare, parseMarkdown } from './markdown.ts'
import { emptyDraft, needsAnswer, type Block, type Draft, type Item, type ItemKind, type Question, type Review, type Target } from './model.ts'

/** A mistake in how the command was used, with what to do about it. */
export class UsageError extends Error {}

const KEEP_DAYS = 30
const MAX_DOC_BYTES = 5 * 1024 * 1024
const MAX_COPY_BYTES = 50 * 1024 * 1024
const KINDS: Record<string, ItemKind> = {
  '.md': 'doc', '.markdown': 'doc',
  '.html': 'page', '.htm': 'page',
  '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.gif': 'image', '.webp': 'image', '.avif': 'image', '.svg': 'image',
}

export const home = (): string => resolve(process.env.RWOLL_FEEDBACK_HOME ?? join(homedir(), '.rwoll-feedback'))

const fileOf = (id: string): string => join(home(), `${id}.json`)

export function save(review: Review): void {
  mkdirSync(home(), { recursive: true, mode: 0o700 })
  const file = fileOf(review.id)
  const partial = `${file}.${process.pid}.tmp`
  writeFileSync(partial, `${JSON.stringify(review, null, 2)}\n`, { mode: 0o600 })
  renameSync(partial, file)
}

/** The review with this ID, or the newest one started from `cwd`. */
export function load(id: string | undefined, cwd: string): Review {
  if (id !== undefined) {
    if (!/^[a-z0-9-]+$/.test(id) || !existsSync(fileOf(id))) throw new UsageError(`There's no review "${id}".`)
    return read(fileOf(id))
  }
  const newest = files()
    .map(file => ({ file, time: statSync(file).mtimeMs }))
    .sort((a, b) => b.time - a.time)
  for (const { file } of newest) {
    const review = read(file)
    if (review.cwd === cwd) return review
  }
  throw new UsageError(`No review was started from ${cwd}. Start one with \`feedback ask <file>\`, or name one with --review.`)
}

const files = (): string[] => (existsSync(home()) ? readdirSync(home()).filter(name => /^[a-z0-9-]+-[a-f0-9]{6}\.json$/.test(name)).map(name => join(home(), name)) : [])

function read(file: string): Review {
  const review = JSON.parse(readFileSync(file, 'utf8')) as Review
  if (review.version !== 1 || fileOf(review.id) !== file || !Array.isArray(review.items)) throw new UsageError(`${file} isn't a supported feedback review.`)
  return review
}

export function removeOld(now = Date.now()): void {
  const old = (file: string): boolean => now - statSync(file).mtimeMs > KEEP_DAYS * 86_400_000
  const used = new Set<string>()
  for (const file of files()) {
    const review = read(file)
    if (old(file)) rmSync(file, { force: true })
    else for (const item of review.items) {
      if (item.copy) used.add(item.copy)
      if (item.before) used.add(item.before)
    }
  }
  const copies = join(home(), 'copies')
  if (!existsSync(copies)) return
  for (const name of readdirSync(copies)) {
    const path = join(copies, name)
    if (/^[a-f0-9]{64}$/.test(name) && !used.has(path) && old(path)) rmSync(path, { force: true })
  }
}

const inOrder = new Intl.Collator('en', { numeric: true }).compare

/** What to review for `input`: itself, or the Markdown files in a folder, with 2-b.md before 10-a.md. */
export function filesIn(input: string, cwd: string): string[] {
  const path = resolve(cwd, input)
  if (/^https?:\/\//i.test(input)) throw new UsageError('Live URLs are not supported. Use a local HTML file or screenshot.')
  if (!existsSync(path) || !statSync(path).isDirectory()) return [input]
  const files = markdownIn(path)
  if (!files.length) throw new UsageError(`There are no Markdown files in ${input}. Name the files to review.`)
  return files
}

const markdownIn = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true })
    .filter(entry => entry.isFile() && !entry.name.startsWith('.') && KINDS[extname(entry.name).toLowerCase()] === 'doc')
    .map(entry => entry.name)
    .sort(inOrder)
    .map(name => join(folder, name))

export function makeItem(input: string, cwd: string, id: string, questions: Question[]): Item {
  const path = resolve(cwd, input)
  if (!existsSync(path) || !statSync(path).isFile()) throw new UsageError(`${input} isn't a file.`)
  const kind = KINDS[extname(path).toLowerCase()]
  if (!kind) throw new UsageError(`${input} can't be reviewed. Use Markdown, HTML, or an image (${Object.keys(KINDS).filter(ext => KINDS[ext] === 'image').join(', ')}).`)
  const inside = relative(cwd, path)
  return refresh({ id, kind, name: inside.startsWith(`..${sep}`) ? basename(path) : inside, location: path, questions })
}

/** Reads the item again. `next` starts a new round, compared with this one; otherwise the round it belongs to carries on. */
function refresh(item: Item, next = true): Item {
  if (!existsSync(item.location)) return { ...item, gone: true, changed: false, added: false, before: undefined }
  if (item.gone) item = { ...item, gone: false }
  if (next && item.added) item = { ...item, added: false }
  if (item.kind === 'doc') {
    if (statSync(item.location).size > MAX_DOC_BYTES) throw new UsageError(`${item.name} is over 5 MB.`)
    const source = readFileSync(item.location, 'utf8')
    const previous = next ? item.source : item.previous
    return { ...item, source, ...(previous === undefined ? {} : { previous, changed: previous !== source }) }
  }
  if (statSync(item.location).size > MAX_COPY_BYTES) throw new UsageError(`${item.name} is over 50 MB.`)
  const bytes = readFileSync(item.location)
  const hash = createHash('sha256').update(bytes).digest('hex')
  if (item.hash === hash) return next ? { ...item, changed: false, before: undefined } : item
  // Keep a copy, so the next round can show what this one looked like.
  mkdirSync(join(home(), 'copies'), { recursive: true, mode: 0o700 })
  const copy = join(home(), 'copies', hash)
  if (!existsSync(copy)) writeFileSync(copy, bytes, { mode: 0o600 })
  const compared = item.hash !== undefined && (next || item.changed !== undefined)
  return { ...item, hash, copy, ...(compared ? { changed: true, before: next || !item.changed ? item.copy : item.before } : {}) }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }

/** What a page calls itself, if it does. */
export function titleOf(item: Item): string | undefined {
  if (item.kind !== 'page' || !existsSync(item.location)) return undefined
  const title = /<title[^>]*>([^<]*)/i.exec(readFileSync(item.copy ?? item.location, 'utf8'))?.[1] ?? ''
  return line(title.replace(/&(amp|lt|gt|quot|#39);/g, (_, name: string) => ENTITIES[name] as string), 120) || undefined
}

// Identical questions in two files (or repeated within one) need distinct answers.
// Use the item's stable ID, not its path or line number, so edits don't lose them.
function documentBlocks(item: Item): Block[] {
  const blocks = parseMarkdown(item.source ?? '')
  const counts = new Map<string, number>()
  for (const block of blocks) {
    if (block.kind !== 'question') continue
    const { id } = block.question
    const index = counts.get(id) ?? 0
    counts.set(id, index + 1)
    block.question.id = `${item.id}-${id}-${index}`
  }
  return blocks
}

export function blocksOf(item: Item): Block[] {
  const blocks = documentBlocks(item)
  if (item.gone) return blocks.filter(block => block.kind !== 'question')
  if (!item.changed || item.previous === undefined) return blocks
  return compare(parseMarkdown(item.previous), blocks).filter(block => block.kind !== 'question' || block.change !== 'removed')
}

export function fileQuestions(item: Item): Question[] {
  return item.gone ? [] : item.questions.map(q => ({ ...q, id: `${item.id}-${q.id}` }))
}

/** Every question in the item: its own, then a document's. */
export function questionsOf(item: Item): Question[] {
  if (item.gone) return []
  const inDocument = item.kind === 'doc' ? documentBlocks(item).flatMap(block => (block.kind === 'question' ? [block.question] : [])) : []
  return [...fileQuestions(item), ...inDocument]
}

export function createReview(cwd: string, items: Item[], title?: string, folders: string[] = []): Review {
  const heading = items.flatMap(item => (item.kind === 'doc' ? parseMarkdown(item.source ?? '') : [])).find(block => block.kind === 'heading')
  const name = title ?? heading?.source.replace(/^#+\s*|[*_`]/g, '').split('\n')[0] ?? items.map(item => item.name).join(', ')
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32).replace(/-$/, '')
  return {
    version: 1,
    id: `${slug || 'review'}-${randomBytes(3).toString('hex')}`,
    title: name,
    cwd,
    round: 1,
    status: 'waiting',
    token: randomBytes(24).toString('base64url'),
    ...(folders.length ? { folders } : {}),
    items,
    notes: [],
    answers: {},
    draft: emptyDraft(),
  }
}

/** The next free item ID. Notes can name items that are no longer under review. */
export const nextItem = (review: Review): number => Math.max(0, ...[...review.items.map(item => item.id), ...review.notes.map(note => note.item)].map(id => Number(id.slice(1)))) + 1

/**
 * Reads everything under review again, with what's new in its folders. A file that was
 * renamed keeps its notes. One that's gone is shown for a round, and then dropped.
 */
function reread(review: Review, named: Item[], next: boolean): Item[] {
  const known = new Set([...review.items, ...named].map(item => item.location))
  const later = next || review.round > 1
  let id = nextItem(review) + named.length
  const found = (review.folders ?? []).filter(folder => existsSync(folder)).flatMap(folder => markdownIn(folder)).filter(path => !known.has(path)).map(path => makeItem(path, review.cwd, `i${id++}`, []))
  const added = [...named, ...found]
  const missing = review.items.filter(item => !existsSync(item.location))

  const renamed = new Map<Item, Item>()
  const pairs = missing.flatMap(old => added.map(now => ({ old, now, score: likeness(old, now) }))).filter(({ score }) => score >= 0.5).sort((a, b) => b.score - a.score)
  for (const { old, now } of pairs) if (!renamed.has(old) && ![...renamed.values()].includes(now)) renamed.set(old, now)

  // The user hasn't seen the answer to a note from this round yet.
  const answered = (item: Item): boolean => review.notes.some(note => note.item === item.id && !note.closed && note.messages.at(-1)?.round === review.round)
  const dropped = new Set(next ? missing.filter(item => item.gone && !renamed.has(item) && !answered(item)) : [])

  const items = review.items.filter(item => !dropped.has(item)).map(item => {
    const now = renamed.get(item)
    const { was, ...rest } = item
    if (now) return { ...refresh({ ...rest, location: now.location, name: now.name, questions: [...item.questions, ...now.questions] }, next), was: item.name }
    return refresh(was === undefined || next ? rest : item, next)
  })
  items.push(...added.filter(item => ![...renamed.values()].includes(item)).map(item => (later ? { ...item, added: true } : item)))
  if (items.every(item => item.gone)) throw new UsageError('Everything under review is gone. Put the files back, name where they are now, or start a new review.')

  // Keep each folder's files together and in order.
  for (const folder of review.folders ?? []) {
    const inside = (item: Item): boolean => item.kind === 'doc' && dirname(item.location) === folder
    const at = items.findIndex(inside)
    if (at < 0) continue
    const files = items.filter(inside).sort((a, b) => inOrder(basename(a.location), basename(b.location)))
    const others = items.filter(item => !inside(item))
    items.splice(0, items.length, ...others.slice(0, at), ...files, ...others.slice(at))
  }
  return items
}

/** From 0 to 1, how likely it is that `now` is `old` under another name. */
function likeness(old: Item, now: Item): number {
  if (old.kind !== now.kind) return 0
  const moved = basename(old.location) === basename(now.location) ? 0.5 : 0
  if (old.kind !== 'doc') return old.hash === now.hash ? 1 : moved
  const title = (item: Item): string | undefined => parseMarkdown(item.source ?? '').find(block => block.kind === 'heading')?.source
  const counts = new Map<string, number>()
  const words = (item: Item): string[] => (item.source ?? '').match(/[\p{L}\p{N}_]+/gu) ?? []
  const [a, b] = [words(old), words(now)]
  for (const word of a) counts.set(word, (counts.get(word) ?? 0) + 1)
  let same = 0
  for (const word of b) {
    const left = counts.get(word) ?? 0
    if (left < 1) continue
    same += 1
    counts.set(word, left - 1)
  }
  return Math.max(moved, title(old) !== undefined && title(old) === title(now) ? 0.6 : 0, same / Math.max(a.length, b.length, 1))
}

/** Starts the next round, once every note has an answer. A round that was never sent just carries on. */
export function nextRound(review: Review, added: Item[]): Review {
  if (review.status === 'waiting') {
    // The files may have changed while nobody was waiting.
    const items = reread(review, added, false)
    followNotes(review, items)
    const current = new Set(items.flatMap(questionsOf).map(question => question.id))
    const answers = Object.fromEntries(Object.entries(review.draft.answers).filter(([id]) => current.has(id)))
    return { ...review, items, draft: { ...review.draft, answers } }
  }
  const open = review.notes.filter(needsAnswer).map(note => note.id)
  if (open.length) {
    throw new UsageError(`Answer ${open.length === 1 ? 'note' : 'notes'} ${open.join(', ')} first: feedback reply ${open[0]} --done "What you changed." (or --not-changed "Why not.")`)
  }
  const items = reread(review, added, true)
  followNotes(review, items)
  return { ...review, round: review.round + 1, status: 'waiting', items, draft: emptyDraft() }
}

/** Map both ends of each selection through a single diff per changed document. */
function followNotes(review: Review, items: Item[]): void {
  const notes = [...review.notes.filter(note => !note.closed), ...review.draft.notes]
  for (const item of items) {
    if (item.source === undefined || !notes.some(note => note.item === item.id)) continue
    const before = review.items.find(old => old.id === item.id)?.source
    if (before === undefined || before === item.source) continue
    const old = parseMarkdown(before)
    const now = compare(old, parseMarkdown(item.source)).filter(block => block.change !== 'added')
    for (const { item: id, target } of notes) {
      if (id !== item.id || target.type !== 'text') continue
      const selected = now.filter((block, i) => block.change !== 'removed' && old[i]!.end >= target.line && old[i]!.line <= target.end)
      target.line = selected[0]?.line ?? 0
      target.end = selected.at(-1)?.end ?? 0
    }
  }
}

export function reply(review: Review, id: number, done: boolean, text: string): void {
  const note = review.notes.find(candidate => candidate.id === id)
  if (!note) throw new UsageError(`There's no note ${id}. ${review.notes.length ? `Notes: ${review.notes.map(candidate => candidate.id).join(', ')}.` : 'This review has no notes.'}`)
  if (review.status === 'waiting') throw new UsageError('This round is still open: the user hasn\'t sent their feedback yet.')
  if (note.closed) throw new UsageError(`Note ${id} is settled: the user saw your answer and didn't send it back.`)
  if (note.messages.at(-1)?.from === 'agent' && note.messages.at(-1)?.round !== review.round) throw new UsageError(`Note ${id} already has an answer, and the user hasn't replied to it.`)
  // Answering again before the next round replaces the answer.
  if (note.messages.at(-1)?.from === 'agent') note.messages.pop()
  note.messages.push({ from: 'agent', round: review.round, text, done })
}

/** Turns what the user wrote in this round into notes and answers. */
export function send(review: Review, draft: Draft, approve: boolean): void {
  for (const note of review.notes) {
    if (note.closed || note.messages.at(-1)?.from !== 'agent') continue
    const reply = draft.replies[note.id]
    // An answer that isn't sent back is settled.
    if (reply) note.messages.push({ from: 'user', round: review.round, text: reply.text.trim() || 'Not yet.' })
    else note.closed = true
  }
  for (const { text, ...note } of draft.notes) review.notes.push({ ...note, messages: [{ from: 'user', round: review.round, text: text.trim() }] })
  review.answers = { ...review.answers, ...draft.answers }
  review.draft = emptyDraft()
  review.status = approve && !review.notes.some(needsAnswer) && !Object.keys(draft.answers).length ? 'approved' : 'changes'
}

// The draft comes from the page. Check its shape and size, and drop anything else.

const LIMIT = { notes: 500, text: 20_000, quote: 2_000, label: 300, html: 1_000, steps: 12 }

function userText(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Expected text in the review.')
  if (value.length > LIMIT.text) throw new Error(`Use at most ${LIMIT.text} characters per note or answer.`)
  return value
}

export function readDraft(value: unknown, review: Review): Draft {
  const input = object(value)
  const items = new Set(review.items.map(item => item.id))
  const taken = new Set(review.notes.map(note => note.id))
  const draft = emptyDraft()
  if (!Array.isArray(input.notes) || !input.replies || !input.answers) throw new Error('Invalid review draft.')
  if (input.notes.length > LIMIT.notes) throw new Error(`Send at most ${LIMIT.notes} notes per round.`)
  for (const candidate of input.notes) {
    const note = object(candidate)
    const id = whole(note.id)
    const item = string(note.item, LIMIT.label)
    const text = userText(note.text)
    if (id < 1 || taken.has(id) || !items.has(item)) throw new Error('A note no longer matches this review.')
    if (!text.trim()) throw new Error(`Write something in note ${id} or delete it.`)
    taken.add(id)
    draft.notes.push({ id, item, text, target: readTarget(note.target) })
  }
  for (const [id, candidate] of Object.entries(object(input.replies))) {
    if (!review.notes.some(note => String(note.id) === id && !note.closed)) throw new Error('A reply no longer matches this review.')
    draft.replies[id] = { text: userText(object(candidate).text) }
  }
  const questions = new Map(review.items.flatMap(questionsOf).map(ask => [ask.id, ask]))
  for (const [id, candidate] of Object.entries(object(input.answers))) {
    const ask = questions.get(id)
    if (!ask) throw new Error('A question changed. Reload the review and answer it again.')
    const entry = object(candidate)
    const choice = Number.isInteger(entry.choice) && (entry.choice as number) >= 0 && (entry.choice as number) < ask.options.length ? (entry.choice as number) : undefined
    if (entry.choice !== undefined && choice === undefined) throw new Error('Invalid answer choice.')
    const text = userText(entry.text ?? '').trim()
    if (choice !== undefined || text) draft.answers[id] = { ...(choice === undefined ? {} : { choice }), ...(text ? { text } : {}) }
  }
  return draft
}

function readTarget(value: unknown): Target {
  const target = object(value)
  const quote = line(target.quote, LIMIT.quote).trim()
  switch (target.type) {
    case 'text':
      return { type: 'text', line: whole(target.line), end: whole(target.end), label: line(target.label, LIMIT.label), ...(quote ? { quote } : {}) }
    case 'element':
      return {
        type: 'element',
        selector: line(target.selector, LIMIT.html),
        role: line(target.role, 60) || 'Element',
        name: line(target.name, LIMIT.label),
        html: line(target.html, LIMIT.html),
        ...(quote ? { quote } : {}),
        path: line(target.path, LIMIT.html),
        steps: (Array.isArray(target.steps) ? target.steps : []).slice(-LIMIT.steps).map(step => ({ label: line(object(step).label, LIMIT.label), selector: line(object(step).selector, LIMIT.html) })),
        width: whole(target.width),
      }
    case 'area': {
      const of = Array.isArray(target.of) ? target.of : []
      return { type: 'area', x: whole(target.x), y: whole(target.y), w: whole(target.w), h: whole(target.h), of: [whole(of[0]), whole(of[1])] }
    }
    default:
      return { type: 'all' }
  }
}

const object = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {})
/** Text from a page, on one line: with line breaks, it could pass for something the user said. */
const line = (value: unknown, max: number): string => string(value, max).replace(/[\s\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').trim()
const string = (value: unknown, max: number): string => (typeof value === 'string' ? value.slice(0, max) : '')
const whole = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1e7, Math.round(value))) : 0)
