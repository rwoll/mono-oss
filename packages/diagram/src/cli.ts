#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { check, DiagramError, page, preview, render } from './index.js'

const help = `Usage: diagram <command> <file.json>

  check  file.json                           Validate every view
  preview file.json [-o prefix]              Validate once and write prefix.svg and prefix.html
  render file.json [-o file.svg] [--path id] Draw a view as SVG
  page   file.json [-o file.html]            Create an interactive HTML page

Use --theme light (default) or dark. Preview defaults to the input basename.
Without -o, render and page write to stdout. Warnings go to stderr.
Local icon paths are relative to the JSON file.`

function main(): void {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      output: { type: 'string', short: 'o' },
      theme: { type: 'string', default: 'light' },
      path: { type: 'string' },
    },
  })
  if (values.help) return console.log(help)
  if (values.version) return console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version)
  const [command, file] = positionals
  if (!file || positionals.length !== 2 || !command || !['check', 'render', 'page', 'preview'].includes(command)) throw new DiagramError(help)
  const { theme, output, path } = values
  if (theme !== 'light' && theme !== 'dark') throw new DiagramError('Use --theme light or dark.')
  if (path !== undefined && command !== 'render') throw new DiagramError('--path is for SVG rendering only.')
  const doc: unknown = JSON.parse(readFileSync(file, 'utf8'))
  const options = { baseDir: dirname(resolve(file)), onWarning: (message: string) => console.error(`warning: ${message}`) }
  if (command === 'check') {
    if (output !== undefined) throw new DiagramError('check does not write a file.')
    const problems = check(doc, options)
    if (problems.length) throw new DiagramError(problems.join('\n'), problems)
    return console.log(`${file}: OK`)
  }
  if (command === 'preview') {
    const prefix = output ?? file.replace(/\.json$/i, '')
    const files = [`${prefix}.svg`, `${prefix}.html`]
    if (files.some(name => resolve(name) === resolve(file))) throw new DiagramError('Choose a prefix that does not overwrite the input.')
    const result = preview(doc, { ...options, theme })
    writeFileSync(`${prefix}.svg`, result.svg)
    writeFileSync(`${prefix}.html`, result.html)
    return console.log(`Wrote ${files.join(' and ')}`)
  }
  if (output && resolve(output) === resolve(file)) throw new DiagramError('Choose an output file other than the input.')
  const result = command === 'render' ? render(doc, { ...options, path, theme }) : page(doc, { ...options, theme })
  if (output !== undefined) writeFileSync(output, result)
  else console.log(result)
}

try {
  main()
} catch (error) {
  if (!(error instanceof Error)) throw error
  console.error(`diagram: ${error.message}`)
  process.exitCode = 1
}
