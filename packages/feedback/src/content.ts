// Each HTML mock gets its own origin, separate from the review and other mocks.
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createReadStream, realpathSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { basename, dirname, extname, join, sep } from 'node:path'
import { pipeline } from 'node:stream'
import { bridge } from './bridge.ts'

export interface Content {
  url: string
  close(): void
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8',
}

export const typeOf = (path: string): string | undefined => TYPES[extname(path).toLowerCase()]

/** Keep the doctype in place and install the bridge before the mock's scripts. */
export function insertAt(html: string): number {
  const start = /^\uFEFF?(?:\u00EF\u00BB\u00BF)?(?:\s|<!--[\s\S]*?-->)*(?:<!doctype[^>]*>)?(?:\s|<!--[\s\S]*?-->)*(?:<html(?:\s[^>]*)?>)?(?:\s|<!--[\s\S]*?-->)*(?:<head(?:\s[^>]*)?>)?/i.exec(html)
  return start ? start[0].length : 0
}

export function same(a: string, b: string): boolean {
  const [x, y] = [Buffer.from(a), Buffer.from(b)]
  return x.length === y.length && timingSafeEqual(x, y)
}

export const urlOf = (request: IncomingMessage, origin: string): URL | null => (request.url?.startsWith('/') ? URL.parse(origin + request.url) : null)

export function refuse(response: ServerResponse, status: number, text = ''): void {
  if (response.headersSent) response.destroy()
  else response.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' }).end(text)
}

/** Serve the snapshot of the main file with assets from its folder. */
export async function serveContent(file: string, parentOrigin: string, copy?: string): Promise<Content> {
  const root = realpathSync(dirname(file))
  const original = realpathSync(file)
  const entry = `/${encodeURIComponent(basename(file))}`
  if (resolveInside(root, entry) !== original) throw new Error(`The mock must be a visible file inside ${root}.`)
  const script = Buffer.from(`<script>(${bridge.toString().replaceAll('</', '<\\/')})(${JSON.stringify(parentOrigin)});document.currentScript?.remove()</script>`)
  const secret = randomBytes(24).toString('base64url')
  const key = '__rwoll_feedback'
  let origin: string
  let cookie: string
  const server = createServer((request, response) => {
    const url = urlOf(request, origin)
    if (!url) return refuse(response, 400)
    if (request.method !== 'GET' && request.method !== 'HEAD') return refuse(response, 405)
    if (request.headers.host !== url.host || request.headers['service-worker']) return refuse(response, 403)
    response.setHeader('cache-control', 'no-store')
    response.setHeader('referrer-policy', 'no-referrer')
    if (url.pathname === entry && same(url.searchParams.get(key) ?? '', secret)) {
      response.writeHead(302, { location: entry, 'set-cookie': `${cookie}=${secret}; HttpOnly; SameSite=Strict; Path=/` }).end()
      return
    }
    const sent = request.headers.cookie?.split(/;\s*/).find(pair => pair.startsWith(`${cookie}=`))?.slice(cookie.length + 1)
    if (!sent || !same(sent, secret)) return refuse(response, 403, 'Open this from the review page.')
    const path = resolveInside(root, url.pathname)
    const type = path && typeOf(path)
    if (!path || !type) return refuse(response, 404)
    response.setHeader('content-type', type)
    response.setHeader('x-content-type-options', 'nosniff')
    response.setHeader('content-security-policy', `default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-ancestors ${parentOrigin}; form-action 'self'; base-uri 'self'; worker-src 'none'`)
    if (request.method === 'HEAD') return void response.end()
    const stream = createReadStream(copy && path === original ? copy : path)
    pipeline(stream, async function* (chunks) {
      let first = type.startsWith('text/html')
      for await (const chunk of chunks) {
        if (first) {
          first = false
          const at = insertAt(chunk.toString('latin1'))
          yield chunk.subarray(0, at)
          yield script
          yield chunk.subarray(at)
        } else yield chunk
      }
    }, response, error => {
      if (error) response.destroy(error)
    })
  })
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  origin = `http://127.0.0.1:${port}`
  cookie = `${key}_${port}`
  return {
    url: `${origin}${entry}?${key}=${secret}`,
    close() {
      server.close()
      server.closeAllConnections()
    },
  }
}

/** Resolve symlinks before checking the file is visible and inside the folder. */
export function resolveInside(root: string, pathname: string): string | undefined {
  let path: string
  try {
    path = decodeURIComponent(pathname)
  } catch {
    return undefined
  }
  if (path.includes('\0') || path.split(/[\\/]/).some(part => part.startsWith('.'))) return undefined
  try {
    let real = realpathSync(join(root, path))
    if (statSync(real).isDirectory()) real = realpathSync(join(real, 'index.html'))
    const inside = real.startsWith(root.endsWith(sep) ? root : root + sep)
    return inside && !real.slice(root.length).split(sep).some(part => part.startsWith('.')) && statSync(real).isFile() ? real : undefined
  } catch {
    return undefined
  }
}
