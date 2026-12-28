// Renders logo.png from logo.html with Playwright Chromium.
// Run from oss/ after `pnpm install`: node docs/feedback/source/render.ts
import { createRequire } from 'node:module'

const require = createRequire(new URL('../../../packages/feedback/package.json', import.meta.url))
const { chromium } = require('@playwright/test') as typeof import('@playwright/test')

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 512, height: 512 } })
  await page.goto(new URL('logo.html', import.meta.url).href)
  await page.waitForTimeout(300)
  await page.screenshot({ path: new URL('../logo.png', import.meta.url).pathname, omitBackground: true })
  console.log('Wrote docs/feedback/logo.png.')
} finally {
  await browser.close()
}
