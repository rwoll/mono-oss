import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from '@playwright/test'
import { expect, test } from 'vitest'
import { check, page as diagramPage, render } from '../src/index.js'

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

test('reports malformed and unreadable input before exporting', () => {
  const boxes = { a: { title: 'A' }, b: { title: 'B' }, c: { title: 'C' }, d: { title: 'D' } }
  const grid = { title: 'Example', boxes, layout: [['a', 'b'], ['c', 'd']] }
  for (const input of [null, 0, [], {}, { ...grid, lines: [null] }, { ...doc, layout: [[{}]] }, { ...doc, lines: ['shop -> unknown'] }]) {
    expect(check(input)).not.toEqual([])
  }
  expect(check({ ...grid, lines: ['a -> d', 'b -> c'] })[0]).toMatch(/cross/)
  expect(check({ ...grid, layout: [['a', 'b', 'c', 'd']], lines: ['a -> c', 'b -> d'] })[0]).toMatch(/through/)
  expect(check({ ...doc, lines: ['api <-> shop', 'api -> queue'] })[0]).toMatch(/guard/)
  const ids = Array.from({ length: 8 }, (_, i) => `item${i}`)
  expect(check({ ...grid, boxes: Object.fromEntries(ids.map(id => [id, { title: id }])), layout: [ids.slice(0, 4), ids.slice(4)] })[0]).toMatch(/7 boxes/)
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
