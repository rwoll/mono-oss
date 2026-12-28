// Takes the example in trip/ through a two-round review and writes demo.gif.
// Needs ffmpeg and Playwright Chromium. Run from oss/ after `pnpm install`
// and `pnpm --filter @rwoll/feedback build`: node docs/feedback/source/demo.ts
import { execFileSync, spawn } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageDir = fileURLToPath(new URL('../../../packages/feedback/', import.meta.url))
const { chromium } = createRequire(join(packageDir, 'package.json'))('@playwright/test') as typeof import('@playwright/test')
const cli = join(packageDir, 'dist/cli.js')
const out = fileURLToPath(new URL('../', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'feedback-demo-'))
cpSync(fileURLToPath(new URL('./trip/', import.meta.url)), dir, { recursive: true })
const env = { ...process.env, RWOLL_FEEDBACK_HOME: join(dir, '.reviews') }

const running = new Set<ReturnType<typeof spawn>>()
function ask(...args: string[]): Promise<{ url: string; done: Promise<string> }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, 'ask', ...args, '--no-open'], { cwd: dir, env })
    running.add(child)
    child.on('error', reject)
    let output = ''
    child.stdout.on('data', chunk => (output += String(chunk)))
    const done = new Promise<string>(finish => child.on('close', code => {
      running.delete(child)
      reject(new Error(`feedback exited before opening the review (${code})`))
      finish(output)
    }))
    child.stderr.on('data', chunk => {
      const link = /http\S+#\S+/.exec(String(chunk))
      if (link) resolve({ url: link[0], done })
      else process.stderr.write(chunk)
    })
  })
}
const reply = (...args: string[]): void => void execFileSync(process.execPath, [cli, 'reply', ...args], { cwd: dir, env })
function edit(file: string, ...pairs: [string, string][]): void {
  let text = readFileSync(join(dir, file), 'utf8')
  for (const [from, to] of pairs) {
    if (!text.includes(from)) throw new Error(`Not in ${file}: ${from}`)
    text = text.replace(from, to)
  }
  writeFileSync(join(dir, file), text)
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1100, height: 680 }, deviceScaleFactor: 2 })
page.setDefaultTimeout(8000)
page.on('console', message => message.type() === 'error' && console.error('console:', message.text()))
page.on('pageerror', error => console.error('page error:', error.message))
const frames: { file: string; seconds: number }[] = []
/** Adds what's on screen to the GIF, with a caption. */
async function frame(caption: string, seconds: number): Promise<void> {
  await page.waitForTimeout(150)
  await page.evaluate(text => {
    const element = document.createElement('p')
    element.id = 'caption'
    element.textContent = text
    element.style.cssText = 'position:fixed;z-index:99;left:0;right:0;bottom:0;margin:0;padding:12px;text-align:center;background:#23262b;color:#fff;font:600 19px system-ui,sans-serif'
    document.body.append(element)
  }, caption)
  const file = join(dir, `frame-${frames.length}.png`)
  await page.screenshot({ path: file })
  await page.evaluate(() => document.getElementById('caption')?.remove())
  frames.push({ file, seconds })
}
const note = async (text: string): Promise<void> => {
  await page.locator('.compose textarea').fill(text)
  await page.keyboard.press('Enter')
}

try {
  const first = await ask('plan.md', 'share-dialog.html', '--question', 'What should the main button do? | Copy the link | Open the share sheet', 'header.svg')
  await page.goto(first.url)
  await page.getByText('Links never expire.').click()
  await page.locator('.compose textarea').fill('They should run out at some point. 30 days?')
  await frame('Click a paragraph and say what should change', 2.6)
  await page.keyboard.press('Enter')
  await page.getByText('Pages load once').click()
  await note('How big is the download?')

  await page.locator('[data-tab=i2]').click()
  const mock = page.frameLocator('iframe')
  await mock.locator('#share').click()
  await frame('Mocks keep working: click through one as usual', 2)
  await page.keyboard.press('c')
  await mock.locator('#copy').click()
  await page.locator('.compose textarea').fill('Nothing tells me it worked.')
  await frame('Press C to comment. The note remembers how you got there', 2.8)
  await page.keyboard.press('Enter')

  await page.locator('[data-tab=i3]').click()
  await page.locator('.art img').click({ trial: true })
  const box = await page.locator('.art img').boundingBox()
  if (!box) throw new Error('No image.')
  await page.mouse.move(box.x + box.width * 0.655, box.y + box.height * 0.15)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.83, box.y + box.height * 0.45, { steps: 4 })
  await page.mouse.up()
  await note('Can the sun be bigger?')
  await frame('Drag a box on an image, then send', 2.4)
  await page.locator('#go').click()
  console.log(await first.done)

  edit(
    'plan.md',
    ['Links never expire. The owner', 'Links stop working after 30 days, and you can turn that off. The owner'],
    ['Pages load once and then work', 'Pages load once, about 2 MB, and then work'],
    ['  - Ticks stay on your own phone.\n', ''],
    ['| Read only |', '| Friends can tick things |'],
    ['share(trip.id)', 'share(trip.id, { days: 30 })'],
    [' We looked at comments first, and they need accounts.', ''],
    ['\n## Not in', '\nLinks that ran out answer with 410.\n\n## Not in'],
  )
  edit('share-dialog.html', ['</script>', "document.getElementById('copy').onclick = event => { event.target.textContent = 'Copied' }\n</script>"])
  reply('1', '--done', 'Links now stop working after 30 days.')
  reply('2', '--done', 'About 2 MB. The plan says so now.')
  reply('3', '--done', 'The button now says "Copied". Try it.')
  reply('4', '--not-changed', 'A bigger sun ends up behind the page title. I can move the title instead, if you like.')

  const second = await ask('--again', '--summary', 'Links run out after 30 days, and the share button says when it copied.')
  await page.locator('.summary').waitFor()
  await page.waitForTimeout(300)
  await frame('Round 2: every note has an answer, and edits are marked', 3.2)
  for (let count = 0; count < 4; count += 1) await page.keyboard.press('n')
  await frame('N steps to the next change. What stayed the same is folded away', 3)
  await page.locator('#go').click()
  console.log(await second.done)

  const list = join(dir, 'frames.txt')
  // ffmpeg needs the last frame twice to show it for its time.
  writeFileSync(list, [...frames, frames.at(-1)!].map(({ file, seconds }) => `file '${file}'\nduration ${seconds}\n`).join(''))
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-vf', 'fps=5,scale=1100:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=160[p];[b][p]paletteuse=dither=none', join(out, 'demo.gif')])
} finally {
  for (const child of running) child.kill()
  await browser.close()
  rmSync(dir, { recursive: true, force: true })
}
