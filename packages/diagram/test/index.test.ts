import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from '@playwright/test'
import { expect, test } from 'vitest'
import { check, page as diagramPage, preview, render } from '../src/index.js'

const example = fileURLToPath(new URL('../../../docs/diagram/source/orders.json', import.meta.url))
const doc = JSON.parse(readFileSync(example, 'utf8'))
const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url))
const custom = (src: string) => ({ title: 'One shop', layout: [['shop']], boxes: { shop: { title: 'Shop', icon: { src } } } })

test('only embeds local images inside the explicit icon root', () => {
  const dir = mkdtempSync(join(tmpdir(), 'diagram-icons-'))
  try {
    const baseDir = join(dir, 'assets')
    mkdirSync(baseDir)
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><title>My shop</title></svg>'
    writeFileSync(join(baseDir, 'shop.svg'), svg)
    writeFileSync(join(baseDir, 'wrong.png'), svg)
    writeFileSync(join(dir, 'outside.svg'), svg)
    symlinkSync(join(dir, 'outside.svg'), join(baseDir, 'link.svg'))
    const input = custom('./shop.svg')
    expect(check(input)[0]).toContain('baseDir')
    expect(check(input, { baseDir })).toEqual([])
    for (const output of [render(input, { baseDir }), diagramPage(input, { baseDir })]) {
      expect(output).toContain(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`)
      expect(output).not.toContain('My shop')
    }
    for (const src of ['missing.svg', 'wrong.png', 'link.svg', '../outside.svg', join(dir, 'outside.svg'), 'https://example.org/shop.svg', 'shop.txt']) {
      expect(check(custom(src), { baseDir }), src).not.toEqual([])
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test.skipIf(!process.env.CI && !existsSync(chromium.executablePath()))('both CLI exports display custom icons offline after the originals are removed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'diagram-exports-'))
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ offline: true })
    const icons = join(dir, 'icons')
    mkdirSync(icons)
    writeFileSync(join(icons, 'shop.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="red"/></svg>')
    const formats = ['svg', 'png', 'jpeg', 'webp']
    for (const format of formats.slice(1)) {
      const url = await page.evaluate(type => {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 32
        const ctx = canvas.getContext('2d')!
        ctx.fillStyle = 'red'
        ctx.fillRect(0, 0, 32, 32)
        return canvas.toDataURL(`image/${type}`)
      }, format)
      writeFileSync(join(icons, `shop.${format}`), Buffer.from(url.split(',')[1]!, 'base64'))
    }
    const input = join(dir, 'example.json')
    const boxes = Object.fromEntries(formats.map(ext => [ext, custom(`./icons/shop.${ext}`).boxes.shop]))
    writeFileSync(input, JSON.stringify({ title: 'Icons', layout: [formats], boxes, lines: ['svg - png', 'png - jpeg', 'jpeg - webp'] }))
    execFileSync(process.execPath, [cli, 'check', input])
    for (const [command, ext] of [['render', 'svg'], ['page', 'html']] as const) {
      execFileSync(process.execPath, [cli, command, input, '-o', join(dir, `out.${ext}`)])
    }
    rmSync(icons, { recursive: true })
    for (const ext of ['html', 'svg']) {
      await page.goto(pathToFileURL(join(dir, `out.${ext}`)).href)
      const pixels = await page.locator('svg image').evaluateAll(async images => Promise.all(images.map(async element => {
        const image = new Image()
        image.src = element.getAttribute('href')!
        await image.decode()
        const ctx = new OffscreenCanvas(32, 32).getContext('2d')!
        ctx.drawImage(image, 0, 0)
        return ctx.getImageData(8, 8, 1, 1).data[0]!
      })))
      expect(pixels).toHaveLength(4)
      expect(pixels.every(red => red > 240)).toBe(true)
    }
  } finally {
    await browser.close()
    rmSync(dir, { recursive: true, force: true })
  }
}, 15_000)

test('renders a single named view with stable paths and no page controls', () => {
  const svg = render(doc, { theme: 'dark', path: 'api', id: 'orders' })
  expect(svg).toContain('data-id="orders:shop -&#62; api/check"')
  expect(svg).toContain('data-id="orders:api/check"')
  expect(svg).not.toMatch(/<script|var\(|role="button"/)
  expect(() => render(doc, { path: 'missing' })).toThrow('No view')
})

test('uses raw hex fills with contrasting text in both themes, including nested boxes', () => {
  const colored = structuredClone(doc)
  colored.boxes.shop.color = '#124'
  colored.boxes.api.inside.boxes.check.color = '#EEff66'
  for (const theme of ['light', 'dark'] as const) {
    const { svg, html } = preview(colored, { theme })
    expect(svg).toMatch(/fill="#124".*fill="#fff">Shop</)
    expect(html).toContain('fill="#EEff66"')
    expect(render(colored, { theme, path: 'api' })).toMatch(/fill="#EEff66".*fill="#000">Validate order</)
  }
  colored.boxes.shop.color = 'blue'
  colored.boxes.api.inside.boxes.check.color = '#12345'
  expect(check(colored)).toEqual([
    expect.stringMatching(/^\$\.boxes.shop.color: "blue".*hex/),
    expect.stringMatching(/\.inside.boxes.check.color: "#12345".*hex/),
  ])
})

test('reports malformed and unreadable input before exporting', () => {
  const boxes = { a: { title: 'A' }, b: { title: 'B' }, c: { title: 'C' }, d: { title: 'D' } }
  const grid = { title: 'Example', boxes, layout: [['a', 'b'], ['c', 'd']] }
  for (const input of [null, 0, [], {}, { ...grid, lines: [null] }, { ...doc, layout: [[{}]] }, { ...doc, lines: ['shop -> unknown'] }]) {
    expect(check(input)).not.toEqual([])
  }
  expect(check({ ...grid, lines: ['a -> d', 'b -> c'] })[0]).toMatch(/cross/)
  expect(check({ ...grid, layout: [['a', 'b', 'c', 'd']], lines: ['a -> c', 'b -> d'] })[0]).toMatch(/through/)
  expect(check({ ...doc, lines: ['api <-> shop', 'api -> queue'] })[0]).toMatch(/guard/)
})

test('reports independent errors across views, then exports the corrected document in one command', () => {
  const dir = mkdtempSync(join(tmpdir(), 'diagram-preview-'))
  try {
    const file = join(dir, 'orders.json')
    const invalid = structuredClone(doc)
    invalid.boxes.shop.icon = 'document'
    invalid.boxes.shop.many = 'yes'
    invalid.boxes.api.inside.boxes.check.tone = 'danger'
    invalid.boxes.api.inside.lines.push('queue -> check')
    invalid.zones[0].tone = 'key'
    invalid.zones[0].boxes.push('missing')
    invalid.lines.push({ line: 'api -> gone', sample: { title: '', why: { 'a.b': false } } })
    writeFileSync(file, JSON.stringify(invalid))
    const errors = check(invalid)
    expect(errors.map(error => error.split(':')[0])).toEqual([
      '$.boxes.shop.icon', '$.boxes.shop.many', '$.zones[0].tone', '$.zones[0].boxes[1]',
      '$.lines[2].sample.title', '$.lines[2].sample.why["a.b"]', '$.lines[2].sample.body', '$.lines[2].line',
      '$.boxes.api.inside.boxes.check.tag', '$.boxes.api.inside.lines[2]',
    ])
    expect(errors[0]).toMatch(/"document".*file/)
    expect(errors[3]).toMatch(/"missing".*shop/)
    expect(errors.at(-1)).toMatch(/Duplicates .*lines\[1\].*queue <-> check/)
    for (const command of ['check', 'preview', 'page', 'render']) {
      const run = spawnSync(process.execPath, [cli, command, file], { encoding: 'utf8' })
      expect(run.status).toBe(1)
      expect(run.stderr).toContain(errors.join('\n'))
      expect(run.stdout).toBe('')
    }
    expect(existsSync(join(dir, 'orders.svg'))).toBe(false)
    expect(existsSync(join(dir, 'orders.html'))).toBe(false)
    writeFileSync(file, JSON.stringify(doc))
    execFileSync(process.execPath, [cli, 'preview', file])
    expect(readFileSync(join(dir, 'orders.svg'), 'utf8')).toBe(render(doc))
    expect(readFileSync(join(dir, 'orders.html'), 'utf8')).toContain('data-id="api/check"')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('does not invent errors for references to a malformed box or the children of a missing layout', () => {
  const invalid = structuredClone(doc)
  delete invalid.boxes.shop.title
  delete invalid.boxes.api.inside.layout
  invalid.zones[0].boxes.push('notHere')
  expect(check(invalid).map(error => error.split(':')[0])).toEqual([
    '$.boxes.shop.title', '$.zones[0].boxes[1]', '$.boxes.api.inside.layout',
  ])
})

test('treats density as guidance while continuing to reject crossings', () => {
  const ids = Array.from({ length: 8 }, (_, i) => `item${i}`)
  const boxes = Object.fromEntries(ids.map((id, i) => [id, { title: id, tone: i < 3 ? 'key' : undefined }]))
  const lines = ['item0 - item1', 'item1 - item2', 'item2 - item3', 'item4 - item5', 'item5 - item6', 'item6 - item7', 'item0 - item4', 'item2 - item6', 'item3 - item7']
  const grid = { title: 'Two rows', boxes, lines, layout: [ids.slice(0, 4), ids.slice(4)] }
  const warnings: string[] = []
  const result = preview(grid, { onWarning: message => warnings.push(message) })
  expect(warnings.join('\n')).toMatch(/8 boxes.*7.*\n.*9 lines.*8.*\n.*3 key boxes.*2/)
  expect(result.svg.match(/data-id=/g)).toHaveLength(17)
  expect(() => preview({ ...grid, lines: [...lines, 'item0 -> item5', 'item1 -> item4'] })).toThrow(/lines\[9\].*cross.*lines\[10\]/)
})

test.skipIf(!process.env.CI && !existsSync(chromium.executablePath()))('wraps headings, guards, labels and long tokens without clipping text or changing their content', async () => {
  const heading = 'A much longer name for a document renderer'
  const zone = 'Documents submitted by external contributors'
  const sub = 'Read a file and turn it into a page'
  const token = 'W'.repeat(75)
  const guard = 'Check the file type and size before reading'
  const label = 'Document and front matter metadata'
  const view = {
    title: 'Publish', layout: [['input', 'output']],
    boxes: { input: { title: heading, sub }, output: { title: 'Page', sub: token } },
    lines: [{ line: `input -> output: ${label}`, guard, sample: { title: 'Example', body: {} } }],
    zones: [{ title: zone, boxes: ['input'], tone: 'danger' }],
  }
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    for (const content of Object.values(preview(view))) {
      await page.setContent(content)
      const svg = page.locator('svg[role=group]')
      const text = (await svg.locator('text').allTextContents()).join('').replace(/\s/g, '')
      for (const s of [heading, zone, sub, token, guard, label]) expect(text).toContain(s.replace(/\s/g, ''))
      const fit = await svg.evaluate(root => {
        const area = root.getBoundingClientRect()
        const labels = [...root.querySelectorAll('text')].map(el => el.getBoundingClientRect())
        return labels.every((a, i) => a.left >= area.left && a.right <= area.right && a.top >= area.top && a.bottom <= area.bottom &&
          labels.slice(i + 1).every(b => a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom))
      })
      expect(fit).toBe(true)
    }
    await page.setContent(render({ title: 'One', layout: [['a']], boxes: { a: { title: 'One', sub: token } } }))
    expect((await page.locator('svg').boundingBox())!.width).toBeLessThan(320)
  } finally {
    await browser.close()
  }
})

test.skipIf(!process.env.CI && !existsSync(chromium.executablePath()))('the standalone page works offline with keyboard, samples, nested views and a narrow viewport', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'diagram-'))
  const browser = await chromium.launch()
  try {
    const input = join(dir, 'example.json')
    const output = join(dir, 'example.html')
    const title = 'Orders </title><button> & "sales"'
    writeFileSync(input, JSON.stringify({ ...doc, title }))
    execFileSync(process.execPath, [cli, 'check', input])
    execFileSync(process.execPath, [cli, 'page', input, '--theme', 'dark', '-o', output])
    const page = await browser.newPage({ viewport: { width: 390, height: 700 }, offline: true })
    page.setDefaultTimeout(3000)
    await page.goto(pathToFileURL(output).href)
    expect(await page.title()).toBe(title)
    expect(await page.evaluate(() => document.body.scrollWidth)).toBe(390)
    const section = page.locator('[data-id="zone: Order processing"]')
    expect(await section.locator('rect').getAttribute('stroke')).toBeNull()
    expect(await section.locator('text').textContent()).toBe('Order processing')
    expect(await page.locator('[data-id="zone: Public"] rect').getAttribute('stroke-dasharray')).not.toBeNull()
    await page.locator('[data-sample]').click()
    expect(await page.locator('aside').isVisible()).toBe(true)
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Full screen' }).click()
    await page.locator('[data-sample]').press('Enter')
    expect(await page.locator('aside pre').textContent()).toContain('"count": 2')
    await page.keyboard.press('Escape')
    expect(await page.locator('aside').isVisible()).toBe(false)
    await page.locator('[data-open="api"]').press('Enter')
    await page.locator('[data-id="api/check"]').waitFor()
    await page.keyboard.press('Escape')
    expect(await page.locator('[data-open="api"]').isVisible()).toBe(true)
    await page.keyboard.press('Escape')
    expect(await page.getByRole('button', { name: 'Full screen' }).isVisible()).toBe(true)
  } finally {
    await browser.close()
    rmSync(dir, { recursive: true, force: true })
  }
}, 15_000)
