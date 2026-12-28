// Run after building @rwoll/diagram and installing Playwright Chromium.
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { render } from '../../../packages/diagram/dist/index.js'

const require = createRequire(new URL('../../../packages/diagram/package.json', import.meta.url))
const { chromium } = require('@playwright/test') as typeof import('@playwright/test')
const doc = JSON.parse(readFileSync(new URL('orders.json', import.meta.url), 'utf8'))
for (const theme of ['light', 'dark'] as const) {
  writeFileSync(new URL(`../orders-${theme}.svg`, import.meta.url), render(doc, { theme }))
}
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 512, height: 512 } })
  await page.goto(new URL('logo.html', import.meta.url).href)
  await page.screenshot({ path: fileURLToPath(new URL('../logo.png', import.meta.url)), omitBackground: true })
} finally {
  await browser.close()
}
