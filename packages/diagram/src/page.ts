import type { View } from './layout.js'
import { escape, palettes, svg, type Theme } from './svg.js'

// Only one SVG is mounted at a time. No document data is interpolated into JavaScript.
function navigate(): void {
  const main = document.querySelector('main')!
  const content = document.querySelector('article')!
  const expand = document.querySelector('header button')!
  let current = ''
  let selected: Element | undefined
  function show(path: string): void {
    const template = document.getElementById(`view:${path}`) as HTMLTemplateElement
    selected = undefined
    current = path
    content.replaceChildren(template.content.cloneNode(true))
    window.scrollTo(0, 0)
  }
  function up(): void {
    const previous = current
    show(current.split('/').slice(0, -1).join('/'))
    content.querySelector<SVGElement>(`[data-open="${previous}"]`)?.focus()
  }
  function toggleFull(): void {
    const full = main.classList.toggle('full')
    expand.setAttribute('aria-label', full ? 'Exit full screen' : 'Full screen')
    expand.setAttribute('aria-pressed', String(full))
    expand.querySelector('path')!.setAttribute('d', full ? 'M14 7H9V2M9 7l5-5M2 9h5v5M7 9l-5 5' : 'M9 2h5v5M14 2L9 7M7 14H2V9M2 14l5-5')
  }
  function sample(target: Element): void {
    const panel = document.querySelector('aside')!
    selected?.setAttribute('aria-pressed', 'false')
    selected = selected === target ? undefined : target
    if (selected) {
      selected.setAttribute('aria-pressed', 'true')
      const template = document.getElementById(`sample:${current}:${selected.getAttribute('data-sample')}`) as HTMLTemplateElement
      panel.replaceChildren(template.content.cloneNode(true))
    }
    panel.hidden = !selected
    if (selected) panel.scrollIntoView({ block: 'nearest' })
  }
  expand.addEventListener('click', toggleFull)
  content.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return
    const target = event.target.closest('[data-open],[data-up],[data-sample],[data-view]')
    if (!target) return
    if (target.hasAttribute('data-up')) return up()
    if (target.hasAttribute('data-sample')) return sample(target)
    show(target.getAttribute('data-view') ?? target.getAttribute('data-open')!)
    content.querySelector<HTMLElement>('nav button')?.focus()
  })
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      if (selected) sample(selected)
      else if (current) up()
      else if (main.classList.contains('full')) toggleFull()
    } else if ((event.key === 'Enter' || event.key === ' ') && event.target instanceof SVGElement && event.target.matches('[role=button]')) {
      event.preventDefault()
      event.target.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    }
  })
  show('')
}

function template(view: View, views: View[], theme: Theme): string {
  const parts = view.path ? view.path.split('/') : []
  const links = parts.map((_, i) => {
    const path = parts.slice(0, i).join('/')
    return `<button data-view="${path}">${i ? escape(views.find(v => v.path === path)!.title) : 'Everything'}</button> / `
  })
  const samples = view.lines.map(({ sample, guardText }, i) => {
    if (!sample) return ''
    return `<template id="sample:${view.path}:${i}"><h2>${escape(sample.title)}</h2>
      ${guardText ? `<p>Check: ${escape(guardText)}</p>` : ''}
      <pre>${escape(sample.body)}</pre>
      ${sample.why.map(([field, note]) => `<p><code>${escape(field)}</code>: ${escape(note)}</p>`).join('')}</template>`
  })
  const key = [
    view.boxes.some(b => b.inside) && 'Magnifier: look inside',
    view.boxes.some(b => b.many) && 'Stack: more than one',
    view.lines.some(l => l.sample) && '{ }: sample message',
    view.zones.some(z => z.danger) && 'Red boundary: untrusted',
    view.lines.some(l => l.guard.length) && 'Green label: check',
  ].filter(Boolean)
  return `<template id="view:${view.path}">
    <nav aria-label="Diagram path">${links.join('')}${view.path ? escape(view.title) : ''}</nav>
    <div class="stage">${svg(view, theme, true)}</div>
    <footer>${key.map(item => `<span>${item}</span>`).join('')}</footer>
    <aside hidden aria-live="polite"></aside>
  </template>${samples.join('')}`
}

export function html(views: View[], theme: Theme): string {
  const title = escape(views[0]!.title)
  const p = palettes[theme]
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
* { box-sizing: border-box }
body { margin:0; background:${p.paper}; color:${p.ink}; font:16px/1.5 system-ui,sans-serif }
main { max-width:1000px; margin:auto; padding:clamp(12px,4vw,44px) }
header,footer { display:flex; align-items:center; gap:16px }
header { justify-content:space-between }
h1 { font-size:clamp(20px,3vw,28px); line-height:1.25; text-wrap:balance; overflow-wrap:anywhere }
button,[role=button] { cursor:pointer }
button { font:inherit; color:${p.key}; background:none; border:none; padding:4px }
header button { display:flex; padding:8px; border:1px solid ${p.border}; border-radius:8px }
button:focus-visible,[role=button]:focus-visible { outline:2px solid ${p.key}; outline-offset:3px }
[role=button]:hover rect,[aria-pressed=true] rect { stroke:${p.key}; stroke-width:2.5 }
nav,footer { color:${p.muted}; font-size:14px; overflow-wrap:anywhere }
nav:empty { display:none }
.stage { overflow:auto; margin:16px 0 }
.stage svg { display:block; margin:auto; height:auto; max-width:100%; min-width:min(620px,100%); }
@media (max-width:660px) { .stage svg { max-width:none; min-width:0 } }
.full { max-width:none; padding:16px }
.full .stage svg { width:100%; height:calc(100dvh - 200px); min-height:220px; max-width:100% }
footer { flex-wrap:wrap; gap:8px 20px }
aside { margin-top:20px; padding:16px; border:1px solid ${p.border}; border-radius:12px; background:${p.card}; overflow-wrap:anywhere }
h2 { margin:0; font-size:17px }
pre { overflow:auto; font-size:14px }
</style></head><body>
<main><header><h1>${title}</h1>
<button aria-label="Full screen" aria-pressed="false"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M9 2h5v5M14 2L9 7M7 14H2V9M2 14l5-5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></button>
</header><article></article></main>
${views.map(view => template(view, views, theme)).join('\n')}
<script>(${navigate.toString()})()</script></body></html>`
}
