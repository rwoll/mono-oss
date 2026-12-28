import { describe, expect, it } from 'vitest'
import { compare, parseInline, parseMarkdown } from '../src/markdown.ts'

const shape = (source: string) => parseMarkdown(source).map(block => [block.kind, block.line, block.end, block.depth, block.quote])

describe('blocks', () => {
  it('keeps source lines, through front matter, nested lists, and quotes', () => {
    const source = ['---', 'title: x', '---', '# Plan', '', 'One', 'two', '', '- a', '  more a', '  1. b', '', '     under b', '- [x] c', '> quoted', '> - d', '', '```ts', '# not a heading', '```'].join('\n')
    expect(shape(source)).toEqual([
      ['heading', 4, 4, 0, 0],
      ['para', 6, 7, 0, 0],
      ['item', 9, 10, 0, 0],
      ['item', 11, 11, 1, 0],
      ['para', 13, 13, 2, 0],
      ['item', 14, 14, 0, 0],
      ['para', 15, 15, 0, 1],
      ['item', 16, 16, 0, 1],
      ['code', 18, 20, 0, 0],
    ])
    expect(parseMarkdown(source)[5]).toMatchObject({ task: true, c: [{ t: 'text', v: 'c' }] })
  })

  it('reads tables with escaped pipes, and setext headings', () => {
    const [table, heading] = parseMarkdown('| a | b |\n|---|:-:|\n| 1 \\| 2 | `x` |\n\nTitle\n===')
    expect(table).toMatchObject({ kind: 'table', head: [[{ v: 'a' }], [{ v: 'b' }]], rows: [[[{ v: '1 | 2' }], [{ t: 'code', v: 'x' }]]] })
    expect(heading).toMatchObject({ kind: 'heading', level: 1, line: 5, end: 6 })
  })

  it('reads questions, with the suggestion marked by *', () => {
    const [block] = parseMarkdown('```question\nWho can open it?\n- Anyone | No sign-in.\n* Invited people\n```')
    expect(block).toMatchObject({
      kind: 'question',
      question: { text: 'Who can open it?', suggested: 1, options: [{ text: 'Anyone', why: 'No sign-in.' }, { text: 'Invited people' }] },
    })
  })

  it('finishes on an unclosed fence and on deep nesting', () => {
    expect(shape('```\nopen')).toEqual([['code', 1, 2, 0, 0]])
    expect(parseMarkdown('> '.repeat(500) + 'x').length).toBeGreaterThan(0)
    expect(parseMarkdown('- '.repeat(500) + 'x').length).toBeGreaterThan(0)
  })
})

describe('inline', () => {
  it('reads code, emphasis, links, and images', () => {
    expect(parseInline('a **b *c*** `` `d` `` [e](f "g") ![h](i.png) snake_case_name')).toEqual([
      { t: 'text', v: 'a ' },
      { t: 'strong', c: [{ t: 'text', v: 'b ' }, { t: 'em', c: [{ t: 'text', v: 'c' }] }] },
      { t: 'text', v: ' ' },
      { t: 'code', v: '`d`' },
      { t: 'text', v: ' ' },
      { t: 'link', href: 'f', c: [{ t: 'text', v: 'e' }] },
      { t: 'text', v: ' ' },
      { t: 'image', src: 'i.png', alt: 'h' },
      { t: 'text', v: ' snake_case_name' },
    ])
  })

  it('takes a drawing in raw HTML as one block, and says what it is', () => {
    const blocks = parseMarkdown('Before.\n\n<div class="diagram">\n<svg role="img" aria-label="A to B">\n\n<path/>\n\n</svg>\n</div>\n\n<div>\nText\n</div>\n\n<div>\n<svg>')
    expect(blocks.map(({ kind, line, end }) => [kind, line, end])).toEqual([['para', 1, 1], ['drawing', 3, 9], ['para', 11, 13], ['drawing', 15, 16]])
    expect(blocks[1]).toMatchObject({ label: 'A to B' })
  })

  it('leaves raw HTML as text', () => {
    expect(parseInline('<img src=x onerror=alert(1)>')).toEqual([{ t: 'text', v: '<img src=x onerror=alert(1)>' }])
  })
})

describe('changes between rounds', () => {
  const changes = (before: string, now: string) => compare(parseMarkdown(before), parseMarkdown(now)).map(block => [block.change, block.source])

  it('marks blocks that are new, edited, and gone, in place', () => {
    expect(changes('# T\n\nsame\n\nLinks never expire for anyone.\n\ngone\n\ntail', '# T\n\nsame\n\nLinks expire for anyone.\n\ntail\n\nnew')).toEqual([
      [undefined, '# T'],
      [undefined, 'same'],
      ['edited', 'Links expire for anyone.'],
      ['removed', 'gone'],
      [undefined, 'tail'],
      ['added', 'new'],
    ])
  })

  it('shows a rewrite as one block out and one in', () => {
    expect(changes('Links never expire.', 'Ask the owner for access first.').map(([change]) => change)).toEqual(['removed', 'added'])
  })

  it('marks words, and keeps links and emphasis around them', () => {
    const [block] = compare(parseMarkdown('See **the old plan** in [docs](a.md) for more on this.'), parseMarkdown('See **the new plan** in [docs](a.md) for more on this.'))
    expect(block).toMatchObject({
      change: 'edited',
      c: [
        { v: 'See ' },
        { t: 'strong', c: [{ v: 'the ' }] },
        { t: 'removed', c: [{ t: 'strong', c: [{ v: 'old' }] }] },
        { t: 'added', c: [{ t: 'strong', c: [{ v: 'new' }] }] },
        { t: 'strong', c: [{ v: ' plan' }] },
        { v: ' in ' },
        { t: 'link', href: 'a.md' },
        { v: ' for more on this.' },
      ],
    })
  })

  it('marks lines of code and cells of tables', () => {
    const [code, table] = compare(parseMarkdown('```\na = 1\nb = 2\nc = 3\n```\n\n| k | v |\n|---|---|\n| ttl | 7 days |'), parseMarkdown('```\na = 1\nb = 5\nc = 3\n```\n\n| k | v |\n|---|---|\n| ttl | 30 days |'))
    expect(code).toMatchObject({ change: 'edited', lines: [{ text: 'a = 1' }, { text: 'b = 2', change: 'removed' }, { text: 'b = 5', change: 'added' }, { text: 'c = 3' }] })
    expect(table).toMatchObject({ change: 'edited', rows: [[[{ v: 'ttl' }], [{ t: 'removed', c: [{ v: '7' }] }, { t: 'added', c: [{ v: '30' }] }, { v: ' days' }]]] })
  })
})
