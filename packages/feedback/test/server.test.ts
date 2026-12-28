// What the servers refuse: requests without the token or cookie, other host names,
// files outside the folder under review, and drafts that don't fit the review.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { bridge } from '../src/bridge.ts'
import { insertAt } from '../src/content.ts'
import { emptyDraft, type Review, type View } from '../src/model.ts'
import { serve, type Serving } from '../src/server.ts'
import { blocksOf, createReview, filesIn, load, makeItem, nextRound, questionsOf, readDraft, removeOld, reply, save, send } from '../src/store.ts'

let dir: string
let serving: Serving | undefined
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'feedback-server-'))
  process.env.RWOLL_FEEDBACK_HOME = join(dir, 'home')
  mkdirSync(join(dir, 'mock'))
  writeFileSync(join(dir, 'plan.md'), '# Plan\n\nOne.\n\n![x](pic.svg)\n')
  writeFileSync(join(dir, 'pic.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
  writeFileSync(join(dir, 'secret.txt'), 'secret')
  writeFileSync(join(dir, 'mock/page.html'), '<!doctype html><title>x</title><p>hi')
  writeFileSync(join(dir, 'mock/style.css'), 'p{}')
  writeFileSync(join(dir, 'mock/.env'), 'KEY=1')
  symlinkSync(join(dir, 'secret.txt'), join(dir, 'mock/link.txt'))
  symlinkSync(join(dir, 'mock/.env'), join(dir, 'mock/env.txt'))
})
afterEach(async () => {
  await serving?.close()
  serving = undefined
  delete process.env.RWOLL_FEEDBACK_HOME
  rmSync(dir, { recursive: true, force: true })
})

const review = (...files: string[]): Review => createReview(dir, files.map((file, index) => makeItem(file, dir, `i${index + 1}`, [])))

/** A request whose path and headers are sent exactly as given. */
function get(url: string, path: string, headers: Record<string, string> = {}): Promise<{ status: number; body: string; headers: Record<string, unknown> }> {
  const { hostname, port } = new URL(url)
  return new Promise((resolve, reject) => {
    request({ hostname, port, path, headers }, response => {
      let body = ''
      response.on('data', chunk => (body += chunk))
      response.on('end', () => resolve({ status: response.statusCode ?? 0, body, headers: response.headers }))
    }).on('error', reject).end()
  })
}

describe('the review page', () => {
  it('needs the token, and its own host name', async () => {
    const it = review('plan.md')
    serving = await serve(it)
    const authorization = `Bearer ${it.token}`
    expect((await get(serving.url, '/api/review')).status).toBe(401)
    expect((await get(serving.url, '/api/review', { authorization: 'Bearer nope' })).status).toBe(401)
    expect((await get(serving.url, '/api/review', { authorization, host: 'evil.example' })).status).toBe(403)
    expect((await get(serving.url, '/', { host: 'evil.example' })).status).toBe(403)
    expect((await get(serving.url, '/api/review', { authorization })).status).toBe(200)
  })

  it('gives a document only the pictures in its folder', async () => {
    const it = review('plan.md')
    serving = await serve(it)
    const file = (src: string) => get((serving as Serving).url, `/api/file?item=i1&src=${encodeURIComponent(src)}`, { authorization: `Bearer ${it.token}` })
    expect((await file('./pic.svg')).status).toBe(200)
    for (const src of ['secret.txt', '../../etc/passwd', '/etc/passwd', 'mock/.env', 'plan.md']) expect((await file(src)).status).toBe(404)
  })

  it('takes a folder as the Markdown files in it, in number order', () => {
    for (const name of ['10-b.md', '2-a.markdown', '.hidden.md', 'notes.txt']) writeFileSync(join(dir, 'mock', name), '# x')
    expect(filesIn('mock', dir)).toEqual([join(dir, 'mock/2-a.markdown'), join(dir, 'mock/10-b.md')])
    expect(filesIn('plan.md', dir)).toEqual(['plan.md'])
    mkdirSync(join(dir, 'empty'))
    expect(() => filesIn('empty', dir)).toThrow('no Markdown files')
  })

  it('keeps reviews readable only by the user', () => {
    const it = review('plan.md')
    save(it)
    expect(statSync(join(dir, 'home', `${it.id}.json`)).mode & 0o777).toBe(0o600)
    expect(statSync(join(dir, 'home')).mode & 0o777).toBe(0o700)
  })
})

describe('a page under review', () => {
  it('is served to the review page only, with the files next to it and nothing else', async () => {
    const it = review('mock/page.html')
    serving = await serve(it)
    const view = JSON.parse((await get(serving.url, '/api/review', { authorization: `Bearer ${it.token}` })).body) as View
    const url = view.items[0]?.url as string
    expect(new URL(url).origin).not.toBe(new URL(serving.url).origin)
    expect((await get(url, '/page.html')).status).toBe(403)
    const first = await get(url, new URL(url).pathname + new URL(url).search)
    expect(first.status).toBe(302)
    expect(first.headers.location).toBe('/page.html')
    const cookie = String(first.headers['set-cookie']).split(';')[0] as string
    expect((await get(url, '/page.html', { cookie })).body).toMatch(/^<!doctype html><script>/)
    expect((await get(url, '/style.css', { cookie })).body).toBe('p{}')
    expect((await get(url, '/page.html', { cookie, host: 'evil.example' })).status).toBe(403)
    for (const path of ['/.env', '/env.txt', '/link.txt', '/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/%00', '/']) expect((await get(url, path, { cookie })).status, path).toBe(404)
  })

  it("can't crash the review, or leave a service worker behind", async () => {
    const it = review('mock/page.html')
    serving = await serve(it)
    const view = JSON.parse((await get(serving.url, '/api/review', { authorization: `Bearer ${it.token}` })).body) as View
    const url = view.items[0]?.url as string
    for (const base of [serving.url, url]) for (const path of ['//', '///x', 'http://[', '*']) expect((await get(base, path)).status, path).toBeGreaterThanOrEqual(400)
    expect((await get(url, `/?__rwoll_feedback=${'a'.repeat(31)}%C3%A9`)).status).toBe(403)
    expect((await get(serving.url, '/api/review', { authorization: `Bearer ${'a'.repeat(31)}\u00e9` })).status).toBe(401)
    const cookie = String((await get(url, new URL(url).pathname + new URL(url).search)).headers['set-cookie']).split(';')[0] as string
    expect((await get(url, '/page.html', { cookie, 'service-worker': 'script' })).status).toBe(403)
  })

  it('leaves nothing running when another item is gone', async () => {
    const it = review('mock/page.html', 'pic.svg')
    writeFileSync(join(dir, 'mock/two.html'), 'x')
    it.items.push(makeItem('mock/two.html', dir, 'i3', []))
    rmSync(join(dir, 'mock/two.html'))
    const before = process.getActiveResourcesInfo().filter(name => name === 'TCPServerWrap').length
    await expect(serve(it)).rejects.toThrow()
    await expect.poll(() => process.getActiveResourcesInfo().filter(name => name === 'TCPServerWrap').length).toBeLessThanOrEqual(before)
  })

  it('gets the script before anything of its own', () => {
    const at = (html: string) => html.slice(0, insertAt(html))
    expect(at('<!DOCTYPE html>\n<!-- <head> -->\n<html lang="en">\n<head data-x><meta>')).toBe('<!DOCTYPE html>\n<!-- <head> -->\n<html lang="en">\n<head data-x>')
    expect(at('<header>x</header>')).toBe('')
    expect(at('<p>x</p><head>')).toBe('')
  })

  it('gets a script that is plain ASCII, whatever the page is encoded as', () => {
    expect([...bridge.toString()].filter(char => char.charCodeAt(0) > 126)).toEqual([])
  })
})

describe('local files', () => {
  it('rejects live URLs before starting a review', () => {
    expect(() => filesIn('https://example.org', dir)).toThrow('local HTML file')
    expect(() => filesIn('http://localhost:3000', dir)).toThrow('local HTML file')
  })

  it('expires only review files and their snapshots', () => {
    const it = review('pic.svg')
    save(it)
    const other = join(dir, 'home', 'settings.json')
    const asset = join(dir, 'home', 'copies', 'notes.txt')
    writeFileSync(other, '{}')
    writeFileSync(asset, 'keep')
    removeOld(Date.now() + 31 * 86_400_000)
    expect(() => load(it.id, dir)).toThrow("There's no review")
    expect(readFileSync(other, 'utf8')).toBe('{}')
    expect(readFileSync(asset, 'utf8')).toBe('keep')
  })
})

describe('what the page sends', () => {
  it('rejects invalid drafts rather than silently dropping or truncating a note', () => {
    const it = review('plan.md')
    it.notes.push({ id: 1, item: 'i1', target: { type: 'all' }, messages: [{ from: 'user', round: 1, text: 'x' }] })
    for (const note of [
      { id: 1, item: 'i1', text: 'taken' },
      { id: 2, item: 'other', text: 'no such item' },
      { id: 3, item: 'i1', text: ' ' },
      { id: 4, item: 'i1', text: 'x'.repeat(20_001) },
    ]) expect(() => readDraft({ ...emptyDraft(), notes: [note] }, it)).toThrow()
    expect(() => readDraft('nonsense', it)).toThrow('Invalid review draft')
    const target = { type: 'area', x: -5, y: 'a', w: Infinity, h: 2.4, of: 'x', extra: 1 }
    const draft = readDraft({ ...emptyDraft(), notes: [{ id: 4, item: 'i1', text: 'kept', target }] }, it)
    expect(draft.notes[0]?.target).toEqual({ type: 'area', x: 0, y: 0, w: 0, h: 2, of: [0, 0] })
  })

  it('refuses a stale tab trying to save or approve a newer round', async () => {
    const it = review('plan.md')
    it.round = 2
    serving = await serve(it)
    for (const [method, path] of [['PUT', 'draft'], ['POST', 'send']] as const) {
      const result = await fetch(new URL(`/api/${path}`, serving.url), {
        method, headers: { authorization: `Bearer ${it.token}` },
        body: JSON.stringify({ round: 1, draft: emptyDraft(), approve: true }),
      })
      expect(result.status).toBe(409)
    }
    expect(load(it.id, dir).status).toBe('waiting')
  })

  it("can't approve while a note is open", () => {
    const it = review('plan.md')
    send(it, { notes: [{ id: 1, item: 'i1', target: { type: 'all' }, text: 'Wait.' }], replies: {}, answers: {} }, true)
    expect(it.status).toBe('changes')
  })
})

describe('rounds', () => {
  it('resumes a draft after a question changes without transferring its answer', () => {
    const path = join(dir, 'plan.md')
    writeFileSync(path, '```question\nWho?\n```\n\n```question\nWhere?\n```')
    const it = review('plan.md')
    const [who, where] = questionsOf(it.items[0]!)
    it.draft.answers = { [who!.id]: { text: 'Owner' }, [where!.id]: { text: 'Home' } }
    writeFileSync(path, '```question\nWhere?\n```')
    const resumed = nextRound(it, [])
    expect(readDraft(resumed.draft, resumed).answers).toEqual({ [where!.id]: { text: 'Home' } })
  })

  it('keeps the full selected range when a document moves and removes obsolete questions', () => {
    const it = review('plan.md')
    it.items[0]!.source += '\n```question\nReady?\n```\n'
    send(it, { ...emptyDraft(), notes: [{ id: 1, item: 'i1', target: { type: 'text', line: 3, end: 5, label: 'Selection' }, text: 'Move both.' }] }, false)
    reply(it, 1, true, 'Moved both.')
    writeFileSync(join(dir, 'plan.md'), '# Plan\n\nNew.\n\nOne.\n\n![x](pic.svg)\n')
    const next = nextRound(it, [])
    expect(next.notes[0]?.target).toMatchObject({ line: 5, end: 7 })
    expect(blocksOf(next.items[0]!).some(block => block.kind === 'question')).toBe(false)
  })

  it('follow a note to where its paragraph went, and forget one that is gone', () => {
    const it = review('plan.md')
    const at = (line: number) => ({ type: 'text' as const, line, end: line, label: 'Paragraph' })
    send(it, { notes: [{ id: 1, item: 'i1', target: at(3), text: 'a' }, { id: 2, item: 'i1', target: at(5), text: 'b' }], replies: {}, answers: {} }, false)
    reply(it, 1, true, 'Moved.')
    reply(it, 2, true, 'Removed.')
    save(it)
    writeFileSync(join(dir, 'plan.md'), '# Plan\n\nNew first paragraph about something else.\n\nOne.\n')
    const next = nextRound(load(undefined, dir), [])
    expect(next.round).toBe(2)
    expect(next.notes.map(note => (note.target.type === 'text' ? note.target.line : undefined))).toEqual([5, 0])
    expect(readFileSync(join(dir, 'home', `${it.id}.json`), 'utf8')).toContain('Moved.')
  })

  it('follow files that are renamed, deleted, and added', () => {
    const spec = join(dir, 'spec')
    const write = (name: string, text: string): void => writeFileSync(join(spec, name), text)
    const about = (topic: string): string => `# ${topic}\n\nEverything there is to say about ${topic}, at some length.\n`
    mkdirSync(spec)
    write('1-cats.md', about('cats'))
    write('2-dogs.md', about('dogs'))
    write('3-fish.md', about('fish'))
    writeFileSync(join(dir, 'pic.png'), 'png')
    const items = [...filesIn('spec', dir), 'pic.png'].map((file, index) => makeItem(file, dir, `i${index + 1}`, []))
    const note = (id: number, item: string) => ({ id, item, target: { type: 'text' as const, line: 3, end: 3, label: 'Paragraph' }, text: 'x' })
    const shape = (it: Review) => it.items.map(item => [item.id, item.name, item.gone ? 'gone' : item.added ? 'added' : item.changed ? 'changed' : '', item.was])
    const first = createReview(dir, items, 'Pets', [spec])
    send(first, { notes: [note(1, 'i2'), note(2, 'i3')], replies: {}, answers: {} }, false)
    reply(first, 1, true, 'Yes.')
    reply(first, 2, true, 'Cut it.')

    // Dogs moves to 3 and gets a new title, birds takes its place, and fish goes.
    rmSync(join(spec, '2-dogs.md'))
    rmSync(join(spec, '3-fish.md'))
    rmSync(join(dir, 'pic.png'))
    write('3-hounds.md', about('dogs').replace('# dogs', '# Hounds'))
    write('2-birds.md', '# Birds\n\nThey fly.\n')
    const second = nextRound(first, [])
    expect(shape(second)).toEqual([
      ['i1', 'spec/1-cats.md', '', undefined],
      ['i5', 'spec/2-birds.md', 'added', undefined],
      ['i3', 'spec/3-fish.md', 'gone', undefined],
      ['i2', 'spec/3-hounds.md', 'changed', 'spec/2-dogs.md'],
      ['i4', 'pic.png', 'gone', undefined],
    ])
    // Carrying on the same round says the same.
    expect(shape(nextRound(second, []))).toEqual(shape(second))

    send(second, emptyDraft(), false)
    const third = nextRound(second, [])
    expect(shape(third)).toEqual([['i1', 'spec/1-cats.md', '', undefined], ['i5', 'spec/2-birds.md', '', undefined], ['i2', 'spec/3-hounds.md', '', undefined]])
    expect(third.notes.map(({ item, closed }) => [item, !!closed])).toEqual([['i2', true], ['i3', true]])

    send(third, emptyDraft(), false)
    rmSync(spec, { recursive: true })
    expect(() => nextRound(third, [])).toThrow('is gone')
  })
})
