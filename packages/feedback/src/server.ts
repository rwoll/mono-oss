// The review page and its API, on 127.0.0.1. The API needs the review's token,
// which only the link that opens the page carries.
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname } from 'node:path'
import { refuse, resolveInside, same, serveContent, typeOf, urlOf, type Content } from './content.ts'
import type { Review, View } from './model.ts'
import { feedback } from './output.ts'
import { blocksOf, fileQuestions, questionsOf, readDraft, save, send, titleOf, UsageError } from './store.ts'

export interface Serving {
  url: string
  /** Resolves when the user sends or approves. */
  sent: Promise<void>
  /** Whether an open tab is showing this review and is in view. */
  seen(): boolean
  close(): Promise<void>
}

const MAX_BODY = 4 * 1024 * 1024
const watchKey = (review: Review): string => createHash('sha256').update(review.token).digest('hex')
const PAGE: Record<string, { file: string; type: string }> = {
  '/': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/app.css': { file: 'app.css', type: 'text/css; charset=utf-8' },
  '/icon.svg': { file: 'icon.svg', type: 'image/svg+xml' },
  '/ui/app.js': { file: 'app.js', type: 'text/javascript; charset=utf-8' },
  '/model.js': { file: '../model.js', type: 'text/javascript; charset=utf-8' },
}

export async function serve(review: Review): Promise<Serving> {
  const instance = randomBytes(8).toString('hex')
  const watch = watchKey(review)
  const contents = new Map<string, Content>()
  let seen = 0
  let finish: () => void
  const sent = new Promise<void>(resolve => (finish = resolve))
  let origin = ''
  let done = false

  const view = (): View => ({
    id: review.id,
    title: review.title,
    round: review.round,
    instance,
    watch,
    notes: review.notes,
    answers: review.answers,
    draft: review.draft,
    asked: review.asked ?? [],
    ...(review.summary ? { summary: review.summary } : {}),
    items: review.items.map(item => ({
      id: item.id,
      kind: item.kind,
      name: item.name,
      title: titleOf(item),
      questions: fileQuestions(item),
      ...(item.gone ? { gone: true } : {}),
      ...(item.added ? { added: true } : {}),
      ...(item.was ? { was: item.was } : {}),
      ...(item.changed ? { changed: true } : {}),
      ...(item.kind === 'doc' ? { blocks: blocksOf(item) } : {}),
      ...(contents.has(item.id) ? { url: contents.get(item.id)!.url } : {}),
      ...(contents.has(`${item.id} before`) ? { before: contents.get(`${item.id} before`)!.url } : item.kind === 'image' && item.before ? { before: 'api' } : {}),
    })),
  })

  async function api(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> {
    const json = (status: number, value: unknown): void => void response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(value))
    const token = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1] ?? ''
    const route = `${request.method} ${url.pathname}`
    // The old tab polls even after this command exits. Don't send the review
    // token to an unrelated process that might have taken the same port.
    if (route === 'GET /api/ping') {
      if (!same(token, watch)) return json(401, { error: 'This link is out of date.' })
      if (url.searchParams.has('visible')) seen = Date.now()
      return json(200, { id: review.id, instance, round: review.round })
    }
    if (!same(token, review.token)) return json(401, { error: 'This link is out of date.' })
    if (route === 'GET /api/review') return json(200, view())
    if (route === 'GET /api/file') {
      const item = review.items.find(candidate => candidate.id === url.searchParams.get('item'))
      const src = url.searchParams.get('src')
      // An image under review, or one a document shows from its own folder.
      const path = item?.kind === 'image' ? item.copy ?? item.location : item?.kind === 'doc' && src ? resolveInside(realpathSync(dirname(item.location)), `/${src.replace(/[?#].*$/, '').replace(/^(\.\/)+/, '')}`) : undefined
      const type = path && typeOf(item?.kind === 'image' ? item.location : path)
      if (!path || !type?.startsWith('image/')) return json(404, { error: 'No such image.' })
      const before = url.searchParams.has('before') && item?.kind === 'image' ? item.before : undefined
      return void response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).end(readFileSync(before ?? path))
    }
    if (route === 'PUT /api/draft' || route === 'POST /api/send') {
      const body = await readBody(request)
      if (done) return json(409, { error: 'This round was already sent.' })
      if (body.round !== review.round) return json(409, { error: 'This review has moved to another round. Reload to continue.' })
      const draft = readDraft(body.draft, review)
      if (route === 'PUT /api/draft') {
        review.draft = draft
        save(review)
        return json(200, {})
      }
      const submitted = structuredClone(review)
      send(submitted, draft, body.approve === true)
      submitted.last = feedback(submitted, review.answers)
      submitted.asked = [...new Set([...(review.asked ?? []), ...review.items.flatMap(questionsOf).map(question => question.id)])]
      save(submitted)
      Object.assign(review, submitted)
      done = true
      response.on('close', finish)
      return json(200, { result: review.status })
    }
    return json(404, { error: 'No such thing.' })
  }

  const answer = (request: IncomingMessage, response: ServerResponse): void => {
    // Another site's page can't use this server by pointing its own name at 127.0.0.1.
    if (request.headers.host !== new URL(origin).host) return refuse(response, 403)
    const url = urlOf(request, origin)
    if (!url) return refuse(response, 400)
    if (url.pathname.startsWith('/api/')) {
      api(request, response, url).catch((error: Error) => {
        if (response.headersSent) response.destroy()
        else response.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: error.message }))
      })
      return
    }
    const page = request.method === 'GET' ? PAGE[url.pathname] : undefined
    if (!page) return refuse(response, 404)
    const frames = [...contents.values()].map(content => new URL(content.url).origin)
    response.writeHead(200, {
      'content-type': page.type,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'content-security-policy': `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; frame-src ${frames.join(' ') || "'none'"}; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
    }).end(readFileSync(new URL(`./ui/${page.file}`, import.meta.url)))
  }
  const server: Server = createServer((request, response) => {
    try {
      answer(request, response)
    } catch {
      refuse(response, 500)
    }
  })

  const port = await listen(server, review)
  origin = `http://127.0.0.1:${port}`
  try {
    for (const item of review.items) {
      if (item.gone) continue
      if (item.kind !== 'page') continue
      contents.set(item.id, await serveContent(item.location, origin, item.copy))
      if (item.before) contents.set(`${item.id} before`, await serveContent(item.location, origin, item.before))
    }
    review.port = port
    save(review)
  } catch (error) {
    for (const content of contents.values()) content.close()
    server.close()
    throw error
  }
  return {
    url: `${origin}/#${review.token}`,
    sent,
    seen: () => Date.now() - seen < 5000,
    async close() {
      for (const content of contents.values()) content.close()
      await new Promise<void>(resolve => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
    },
  }
}

/** Listens where the last round did, so an open tab carries on, or anywhere if that's taken. */
async function listen(server: Server, review: Review): Promise<number> {
  const bind = (port: number): Promise<number> =>
    new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, '127.0.0.1', () => {
        server.off('error', reject)
        resolve((server.address() as AddressInfo).port)
      })
    })
  if (!review.port) return bind(0)
  try {
    return await bind(review.port)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
    const ping = await fetch(`http://127.0.0.1:${review.port}/api/ping`, { headers: { authorization: `Bearer ${watchKey(review)}` }, signal: AbortSignal.timeout(2000), redirect: 'error' })
      .then(response => response.ok ? response.json() as Promise<{ id?: string }> : undefined)
      .catch(() => undefined) // Another application can answer with non-JSON or disconnect.
    if (ping?.id === review.id) throw new UsageError(`Another command is already waiting for feedback on this review, at http://127.0.0.1:${review.port}/#${review.token}`)
    return bind(0)
  }
}

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > MAX_BODY) throw new Error('That is too much text to save.')
    chunks.push(chunk)
  }
  const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}
