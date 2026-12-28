#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { question } from './markdown.ts'
import type { Question, Review } from './model.ts'
import { format } from './output.ts'
import { serve } from './server.ts'
import { createReview, filesIn, load, makeItem, nextItem, nextRound, removeOld, reply, save, UsageError } from './store.ts'

const USAGE = `Usage: feedback <command>

Shows your work to the user in their browser, waits, and prints the notes they leave.

  ask <file>...                Markdown, HTML mocks, and images in one review. A folder stands
                               for the Markdown files in it. Waits until the user sends feedback
                               or approves, then prints it.
    --question <text>          Ask about the file before it. Give choices after |, your
                               suggestion first: --question "Which button? | Copy | Share".
                               In Markdown, use a \`\`\`question block where it matters.
    --title <text>             What the review is about. By default, the first heading.
    --no-open                  Don't open a browser. The link is printed either way.
    --timeout <minutes>        Stop waiting after this long, with exit code 3. Nothing is lost:
                               ask --again carries on.
  ask --again [file]...        The next round of the last review from this folder. Every note
                               needs an answer first. Documents show what changed.
    --summary <text>           What you changed since the last round, in a sentence or two.
  reply <number> --done <text>          Answer a note: what you changed,
  reply <number> --not-changed <text>   or why you didn't.
  show                         Print the last feedback again.

  --review <id>                Another review than this folder's last one.
  --json                       Print JSON.
  --help, --version

Reviews are kept in ~/.rwoll-feedback (or RWOLL_FEEDBACK_HOME) for 30 days.
`

const options = {
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
  again: { type: 'boolean' },
  question: { type: 'string', multiple: true },
  title: { type: 'string' },
  summary: { type: 'string' },
  'no-open': { type: 'boolean' },
  timeout: { type: 'string' },
  done: { type: 'boolean' },
  'not-changed': { type: 'boolean' },
  review: { type: 'string' },
  json: { type: 'boolean' },
} as const

function readQuestion(text: string): Question {
  const [ask = '', ...choices] = text.split('|').map(part => part.trim())
  if (!ask) throw new UsageError('--question needs a question.')
  return question(ask, choices.filter(Boolean).map(choice => ({ text: choice })), choices.length ? 0 : undefined)
}

const say = (text: string): void => void process.stderr.write(`${text}\n`)

async function main(): Promise<number> {
  let parsed
  try {
    parsed = parseArgs({ options, allowPositionals: true, tokens: true })
  } catch (error) {
    throw new UsageError((error as Error).message)
  }
  const { values, positionals, tokens } = parsed
  if (values.version) {
    console.log((JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version)
    return 0
  }
  const [command, ...rest] = positionals
  if (values.help || !command) {
    console.log(USAGE)
    return values.help ? 0 : 2
  }
  const cwd = process.cwd()
  const print = (review: Review): void => {
    if (!review.last) throw new UsageError('The user hasn\'t sent any feedback on this review yet.')
    console.log(values.json ? JSON.stringify(review.last, null, 2) : format(review.last))
  }

  if (command === 'show') {
    print(load(values.review, cwd))
    return 0
  }

  if (command === 'reply') {
    const [id, ...text] = rest
    if (!id || !/^\d+$/.test(id) || !text.join(' ').trim() || values.done === values['not-changed']) throw new UsageError('Usage: feedback reply <number> --done "What you changed." (or --not-changed "Why not.")')
    const review = load(values.review, cwd)
    reply(review, Number(id), values.done === true, text.join(' '))
    save(review)
    return 0
  }

  if (command !== 'ask') throw new UsageError(`There's no command "${command}". See feedback --help.`)

  const minutes = values.timeout === undefined ? undefined : Number(values.timeout)
  if (minutes !== undefined && !(minutes > 0 && minutes * 60_000 <= 2_147_483_647)) throw new UsageError('--timeout takes a positive number of minutes, up to 35791.')
  if (values.review && !values.again) throw new UsageError('Use --review with ask --again to resume a review.')
  if (values.summary !== undefined && !values.again) throw new UsageError('--summary goes with --again: it says what changed since the last round.')
  removeOld()
  const earlier = values.again ? load(values.review, cwd) : undefined
  // Each --question goes with the file before it.
  const inputs: { input: string; questions: Question[] }[] = []
  let first = true
  for (const token of tokens) {
    if (token.kind === 'positional') {
      if (!first) inputs.push({ input: token.value, questions: [] })
      first = false
    } else if (token.kind === 'option' && token.name === 'question') {
      const last = inputs.at(-1)
      if (!last) throw new UsageError('Put --question after the file it is about.')
      last.questions.push(readQuestion(token.value ?? ''))
    }
  }
  const folders = new Set(earlier?.folders)
  const added: Review['items'] = []
  let id = earlier ? nextItem(earlier) : 1
  for (const { input, questions } of inputs) {
    const files = filesIn(input, cwd)
    if (files[0] !== input) {
      if (questions.length) throw new UsageError(`Put --question after a file. ${input} is a folder.`)
      folders.add(resolve(cwd, input))
    }
    for (const file of files) {
      const location = resolve(cwd, file)
      const known = earlier?.items.find(item => item.location === location) ?? added.find(item => item.location === location)
      if (known) known.questions.push(...questions.filter(q => !known.questions.some(other => other.id === q.id)))
      else added.push(makeItem(file, cwd, `i${id++}`, questions))
    }
  }
  if (!earlier && !added.length) throw new UsageError('Name at least one file or folder to review.')
  if (earlier && folders.size) earlier.folders = [...folders]
  const review = earlier ? nextRound(earlier, added) : createReview(cwd, added, values.title, [...folders])
  if (earlier?.status === 'waiting' && Object.keys(earlier.draft.answers).length > Object.keys(review.draft.answers).length) {
    say('Some questions changed or were removed. Their previous draft answers no longer apply.')
  }
  for (const item of review.items) {
    const old = earlier?.items.find(candidate => candidate.id === item.id)
    if (item.was && old?.name !== item.name) say(`${item.was} is now ${item.name}.`)
    if (item.gone && !old?.gone) say(`${item.name} is gone, so it's shown as removed. If it moved, stop this command and run: feedback ask --again <its new place>`)
  }
  if (earlier && values.title) review.title = values.title
  if (values.summary) review.summary = values.summary
  else if (earlier && review.round !== earlier.round) delete review.summary

  const serving = await serve(review)
  say(`Waiting for feedback on "${review.title}", round ${review.round}: ${serving.url}`)
  if (!values['no-open']) {
    // A tab left open from the last round picks this one up by itself.
    if (review.round > 1) await new Promise(done => setTimeout(done, 2500))
    if (!serving.seen()) open(serving.url)
  }

  let timer: NodeJS.Timeout | undefined
  const stopped = new Promise<number>(done => {
    if (minutes !== undefined) timer = setTimeout(() => done(3), minutes * 60_000)
    process.once('SIGINT', () => done(130))
    process.once('SIGTERM', () => done(143))
  })
  const code = await Promise.race([serving.sent.then(() => 0), stopped])
  clearTimeout(timer)
  await serving.close()
  if (code) say(`Stopped waiting. Notes so far are saved; carry on with: feedback ask --again --review ${review.id}`)
  else print(review)
  return code
}

function open(url: string): void {
  const [command, args] = process.platform === 'darwin' ? ['open', [url]] as const : process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] as const : ['xdg-open', [url]] as const
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => say('Couldn\'t open a browser. Open the link above.')).unref()
}

main().then(
  code => {
    process.exitCode = code
  },
  (error: Error) => {
    say(error instanceof UsageError ? error.message : (error.stack ?? String(error)))
    process.exitCode = error instanceof UsageError ? 2 : 1
  },
)
