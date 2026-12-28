#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { check, DiagramError, page, render } from './index.js'

const help = `Usage: diagram <command> <file.json>

  check  file.json                           Validate every view
  render file.json [-o file.svg] [--path id] Draw a view as SVG
  page   file.json [-o file.html]            Create an interactive HTML page

Use --theme light (default) or dark. Without -o, output goes to stdout.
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
  if (!file || positionals.length !== 2 || !command || !['check', 'render', 'page'].includes(command)) throw new DiagramError(help)
  const { theme, output, path } = values
  if (theme !== 'light' && theme !== 'dark') throw new DiagramError('Use --theme light or dark.')
  if (path !== undefined && command !== 'render') throw new DiagramError('--path is for SVG rendering only.')
  if (output && resolve(output) === resolve(file)) throw new DiagramError('Choose an output file other than the input.')
  const doc: unknown = JSON.parse(readFileSync(file, 'utf8'))
  const baseDir = dirname(resolve(file))
  if (command === 'check') {
    if (output !== undefined) throw new DiagramError('check does not write a file.')
    const [problem] = check(doc, { baseDir })
    if (problem) throw new DiagramError(problem)
    return console.log(`${file}: OK`)
  }
  const result = command === 'render' ? render(doc, { path, theme, baseDir }) : page(doc, { theme, baseDir })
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
