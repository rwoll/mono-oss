// The data a review is made of, shared by the CLI, the server, and the page.

export type Inline =
  | { t: 'text' | 'code'; v: string }
  | { t: 'strong' | 'em' | 'del'; c: Inline[] }
  /** Added and removed since the last round. */
  | { t: 'added' | 'removed'; c: Inline[] }
  | { t: 'link'; href: string; c: Inline[] }
  | { t: 'image'; src: string; alt: string }
  | { t: 'br' }

export interface Option {
  text: string
  why?: string
}

export interface Question {
  id: string
  text: string
  options: Option[]
  /** Index of the option the agent suggests. */
  suggested?: number
}

interface BlockBase {
  /** First and last source line, from 1. */
  line: number
  end: number
  /** List nesting, from 0. */
  depth: number
  /** Blockquote nesting, from 0. */
  quote: number
  /** The block's source, for comparing rounds. */
  source: string
  /** In later rounds: what happened to it. An edited block shows both versions. */
  change?: 'added' | 'removed' | 'edited'
}

export type BlockContent =
  | { kind: 'heading'; level: number; c: Inline[] }
  | { kind: 'para'; c: Inline[] }
  | { kind: 'item'; marker: string; task?: boolean; c: Inline[] }
  | { kind: 'code'; lang: string; text: string; lines?: { text: string; change?: 'added' | 'removed' }[] }
  | { kind: 'table'; head: Inline[][]; rows: Inline[][][] }
  | { kind: 'question'; question: Question }
  /** A drawing written as raw HTML, which isn't shown. `label` is what it says it is. */
  | { kind: 'drawing'; label: string }
  | { kind: 'rule' }

export type Block = BlockBase & BlockContent

export type ItemKind = 'doc' | 'page' | 'image'

export interface Item {
  id: string
  kind: ItemKind
  /** Path relative to where the review started, or a basename. */
  name: string
  /** Absolute path. */
  location: string
  /** Questions about the whole item. A document can also hold its own. */
  questions: Question[]
  /** Documents: the source shown in this round and the one before. */
  source?: string
  previous?: string
  /** Files other than documents: a hash, to tell whether it changed. */
  hash?: string
  changed?: boolean
  /** Files other than documents: a copy of this round's, and of the last round's if it differs. */
  copy?: string
  before?: string
  /** The file isn't there anymore. It stays for a round, as it was last seen. */
  gone?: boolean
  /** It joined after the first round, in this one. */
  added?: boolean
  /** Its name in the last round, if the file was renamed. */
  was?: string
}

export interface Step {
  /** What was clicked, such as `Button "Share trip"`. */
  label: string
  selector: string
}

export type Target =
  | { type: 'all' }
  | { type: 'text'; line: number; end: number; label: string; quote?: string }
  | { type: 'element'; selector: string; role: string; name: string; html: string; quote?: string; path: string; steps: Step[]; width: number }
  | { type: 'area'; x: number; y: number; w: number; h: number; of: [number, number] }

export interface Message {
  from: 'user' | 'agent'
  round: number
  text: string
  /** The agent's answer: it did it, or it didn't. */
  done?: boolean
}

export interface Note {
  id: number
  item: string
  target: Target
  messages: Message[]
  /** The user saw the answer, and didn't send it back. */
  closed?: boolean
}

export interface Answer {
  choice?: number
  text?: string
}

/** What the user has written in this round and not sent yet. */
export interface Draft {
  notes: { id: number; item: string; target: Target; text: string }[]
  /** By note ID: the answers that aren't good enough yet, and why. */
  replies: Record<string, { text: string }>
  /** By question ID. */
  answers: Record<string, Answer>
}

export interface Review {
  version: 1
  id: string
  title: string
  cwd: string
  round: number
  status: 'waiting' | 'changes' | 'approved'
  /** Opens the page and its API. */
  token: string
  /** The page keeps its address between rounds, so an open tab can carry on. */
  port?: number
  /** Folders under review: their Markdown files are looked up again every round. */
  folders?: string[]
  items: Item[]
  notes: Note[]
  answers: Record<string, Answer>
  draft: Draft
  /** The feedback of the last round that was sent. */
  last?: Feedback
  /** What the agent says it changed for this round. */
  summary?: string
  /** Questions from earlier rounds, answered or skipped. */
  asked?: string[]
}

/** What the agent gets when the user sends a round. */
export interface Feedback {
  review: string
  title: string
  round: number
  result: 'approved' | 'changes'
  items: {
    name: string
    location: string
    answers: { question: string; answer: string; skipped: boolean }[]
    notes: { id: number; where: string; target: Target; text: string; earlier: Message[] }[]
  }[]
}

/** What the page gets for an item. */
export interface ViewItem {
  id: string
  kind: ItemKind
  name: string
  /** Pages: what they call themselves. */
  title?: string | undefined
  questions: Question[]
  changed?: boolean
  gone?: boolean
  added?: boolean
  was?: string
  blocks?: Block[]
  /** HTML mocks: where the frame loads the file from. */
  url?: string
  /** Where the last round's version loads from, if it differs. Images: from the API. */
  before?: string
}

export interface View {
  id: string
  title: string
  round: number
  /** Changes every time the review is served. */
  instance: string
  /** Read-only check for the next round on a port that may have been reused. */
  watch: string
  summary?: string
  asked: string[]
  items: ViewItem[]
  notes: Note[]
  answers: Record<string, Answer>
  draft: Draft
}

export const emptyDraft = (): Draft => ({ notes: [], replies: {}, answers: {} })

/** The user is waiting for an answer to this note. */
export const needsAnswer = (note: Note): boolean => !note.closed && note.messages.at(-1)?.from === 'user'

const quoted = (text: string): string => `"${text.replace(/\s+/g, ' ').trim()}"`

/** Where a note points, in a few words. */
export function where(target: Target): string {
  switch (target.type) {
    case 'all':
      return 'All of it'
    case 'text':
      return target.quote ? quoted(target.quote) : target.label
    case 'element': {
      const name = target.quote ?? target.name
      return `${target.role}${name ? ` ${quoted(name)}` : ''}`
    }
    case 'area':
      return target.w && target.h ? 'An area of the image' : 'A spot on the image'
  }
}

/** How the user got to the element: `after clicking Button "Share trip"`. */
export function after(target: Target): string {
  if (target.type !== 'element' || !target.steps.length) return ''
  return `after clicking ${target.steps.map(step => step.label).join(', then ')}`
}
