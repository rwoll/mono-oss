import { DiagramError, layout } from './layout.js'
import { html } from './page.js'
import { svg, type Theme } from './svg.js'

export { DiagramError }
export type { Theme }

export interface DiagramOptions {
  /** Root for local icon files. Without it, only built-in icons are allowed. */
  baseDir?: string
}

/** Return the first actionable error, or an empty list for a readable diagram. */
export function check(doc: unknown, { baseDir }: DiagramOptions = {}): string[] {
  try {
    layout(doc, baseDir)
    return []
  } catch (error) {
    if (error instanceof DiagramError) return [error.message]
    throw error
  }
}

/** Render a single view. Prefix the IDs when embedding multiple diagrams. */
export function render(doc: unknown, { theme = 'light', path = '', id, baseDir }: DiagramOptions & { theme?: Theme; path?: string; id?: string } = {}): string {
  const view = layout(doc, baseDir).find(view => view.path === path)
  if (!view) throw new DiagramError(`No view at "${path}".`)
  return svg(view, theme, false, id ? `${id}:` : '')
}

/** A single offline HTML file, including all drilldown views. */
export function page(doc: unknown, { theme = 'light', baseDir }: DiagramOptions & { theme?: Theme } = {}): string {
  return html(layout(doc, baseDir), theme)
}
