import { icons } from './icons.js'
import type { Line, Point, View } from './layout.js'

export const palettes = {
  light: {
    paper: '#fbfaf6', ink: '#212429', muted: '#5f626a', card: '#ffffff', border: '#c9c7c0',
    key: '#2c6b5e', keyFill: '#e8f0ec', danger: '#a9453b', new: '#2f5fa8', gone: '#74767d', zone: '#f1efe8', risk: '#fbf1ee',
  },
  dark: {
    paper: '#18191b', ink: '#e9e7e2', muted: '#b8b8b4', card: '#232427', border: '#5c5d65',
    key: '#6db5a3', keyFill: '#1e302b', danger: '#e6938a', new: '#8bb2ec', gone: '#92949a', zone: '#202124', risk: '#2a1f1e',
  },
}

export type Theme = keyof typeof palettes
export const escape = (s: string): string => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)

function arrow(tip: Point, start: Point, color: string): string {
  const angle = Math.atan2(tip.y - start.y, tip.x - start.x) * 180 / Math.PI
  return `<path transform="translate(${tip.x} ${tip.y}) rotate(${angle})" fill="${color}" d="M0 0l-10 -5v10z"/>`
}

const lens = 'M11 6a5 5 0 1 1-10 0 5 5 0 0 1 10 0M10 10l5 5M3 6h6'
const path = (d: string, x: number, y: number, color: string) =>
  `<path transform="translate(${x} ${y})" d="${d}" fill="none" stroke="${color}" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6"/>`

export function svg(view: View, theme: Theme, interactive: boolean, prefix = ''): string {
  const p = palettes[theme]
  const out: string[] = []
  const group = (id: string, label: string, action = '') =>
    `<g data-id="${escape(prefix + id)}" aria-label="${escape(label)}" ${action ? `role="button" tabindex="0" ${action}` : 'role="group"'}>`
  const frame = (rect: View['bounds'], title: string, fill: string, color: string, danger = false) => {
    const x = rect.x - rect.w / 2
    const y = rect.y - rect.h / 2
    return `<rect x="${x}" y="${y}" width="${rect.w}" height="${rect.h}" rx="16" fill="${fill}" stroke="${color}" ${danger ? 'stroke-dasharray="7 5"' : ''}/><text x="${x + 14}" y="${y + 24}" font-size="14" fill="${danger ? p.danger : p.muted}">${escape(title)}</text>`
  }
  if (view.frame) {
    const f = view.frame
    out.push(group(view.path, view.title), frame(f, view.title, p.paper, p.border))
    if (interactive) out.push(`<g role="button" data-up="" tabindex="0" aria-label="Close ${escape(view.title)}">${path(lens, f.x + f.w / 2 - 30, f.y - f.h / 2 + 10, p.key)}</g>`)
    out.push('</g>')
  }
  for (const z of view.zones) {
    out.push(group(`zone: ${z.title}`, z.title), frame(z, z.title, z.danger ? p.risk : p.zone, z.danger ? p.danger : p.border, z.danger), '</g>')
  }
  const drawLine = (line: Line, index: number) => {
    const { a, b, from, to, op, guard, label, tone, sample } = line
    const color = tone ? p[tone] : p.muted
    const x = (a.x + b.x) / 2
    const y = (a.y + b.y) / 2
    const wire = `x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"`
    const action = sample && interactive ? `data-sample="${index}" aria-pressed="false"` : ''
    out.push(group(`${from.path} ${op} ${to.path}`, `${from.title} to ${to.title}`, action),
      `<path d="M${x} ${y - 16}v32" stroke="transparent" stroke-width="28"/>`,
      `<line ${wire} stroke="transparent" stroke-width="16"/>`,
      `<line ${wire} stroke="${color}" stroke-width="1.8" ${tone === 'gone' ? 'stroke-dasharray="5 5"' : ''}/>`)
    if (op !== '-') out.push(arrow(b, a, color))
    if (op === '<->') out.push(arrow(a, b, color))
    if (action) {
      out.push(`<rect x="${x - 14}" y="${y - 11}" width="28" height="22" rx="6" fill="${p.card}" stroke="${p.key}"/>`,
        `<text x="${x}" y="${y + 5}" text-anchor="middle" font-weight="600" fill="${p.key}">{ }</text>`)
    }
    const vertical = Math.abs(a.y - b.y) > Math.abs(a.x - b.x)
    for (const [i, title] of [guard, label].filter(Boolean).entries()) {
      const dy = vertical ? (action ? 26 : 18) : (action ? 24 : 15)
      out.push(`<text x="${x}" y="${y + 5 + (i ? dy : -dy)}" text-anchor="middle" fill="${title === guard ? p.key : color}" stroke="${p.paper}" stroke-width="5" paint-order="stroke" font-size="13">${escape(title!)}</text>`)
    }
    out.push('</g>')
  }
  view.lines.forEach(drawLine)
  for (const box of view.boxes) {
    const { x, y, w, h, sub, tone, icon, title, context } = box
    const left = x - w / 2
    const top = y - h / 2
    const stroke = tone && !context ? p[tone] : p.border
    const fill = context ? p.paper : tone === 'key' ? p.keyFill : p.card
    const action = interactive && box.inside ? `data-open="${escape(box.path)}"` : ''
    out.push(group(box.path, title, action))
    if (box.many) out.push(`<rect x="${left + 7}" y="${top - 6}" width="${w - 14}" height="26" rx="9" fill="${fill}" stroke="${stroke}"/>`)
    out.push(`<rect x="${left}" y="${top}" width="${w}" height="${h}" rx="10" fill="${fill}" stroke="${stroke}" stroke-width="1.5" ${tone === 'danger' || tone === 'gone' ? 'stroke-dasharray="6 4"' : ''}/>`)
    const baseline = y - sub.length * 10 + 5
    if (typeof icon === 'string') out.push(path(icons[icon]!, left + 12, baseline - 13, p.muted))
    else if (icon) out.push(`<image x="${left + 12}" y="${baseline - 13}" width="16" height="16" href="${icon.href}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"/>`)
    out.push(`<text x="${x + (icon ? 8 : 0)}" y="${baseline}" text-anchor="middle" font-size="${h > 46 ? 17 : 14}" font-weight="${h > 46 ? 600 : 400}" fill="${context ? p.muted : p.ink}">${escape(title)}</text>`)
    sub.forEach((line, index) => out.push(`<text x="${x}" y="${baseline + 21 + index * 18}" text-anchor="middle">${escape(line)}</text>`))
    if (box.tag) out.push(`<text x="${x}" y="${top - (box.many ? 14 : 8)}" text-anchor="middle" fill="${tone ? stroke : p.muted}">${escape(box.tag)}</text>`)
    if (action) out.push(path(`${lens}M6 3v6`, left + w - 26, top + 10, p.key))
    out.push('</g>')
  }
  const { x, y, w, h } = view.bounds
  const area = `x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}"`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x - w / 2} ${y - h / 2} ${w} ${h}" width="${w}" height="${h}" role="group" aria-label="${escape(view.title)}" font-family="system-ui, sans-serif" font-size="14" fill="${p.ink}"><rect ${area} fill="${p.paper}"/>${out.join('')}</svg>`
}
