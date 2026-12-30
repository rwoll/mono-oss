import { inspect, layout } from './layout.js'
import { DiagramError } from './validation.js'
import { html } from './page.js'
import { svg, type Theme } from './svg.js'

export { DiagramError }
export type { Theme }

export interface DiagramOptions {
  /** Root for local icon files. Without it, only built-in icons are allowed. */
  baseDir?: string
  /** Readability suggestions never block an export. */
  onWarning?: (message: string) => void
}

/** Return blocking errors for all views, in document order. */
export function check(doc: unknown, { baseDir, onWarning }: DiagramOptions = {}): string[] {
  const { errors, warnings } = inspect(doc, baseDir)
  if (onWarning) warnings.forEach(onWarning)
  return errors
}

/** Render a single view. Prefix the IDs when embedding multiple diagrams. */
export function render(doc: unknown, { theme = 'light', path = '', id, baseDir, onWarning }: DiagramOptions & { theme?: Theme; path?: string; id?: string } = {}): string {
  const view = layout(doc, baseDir, onWarning).find(view => view.path === path)
  if (!view) throw new DiagramError(`No view at "${path}".`)
  return svg(view, theme, false, id ? `${id}:` : '')
}

/** A single offline HTML file, including all drilldown views. */
export function page(doc: unknown, { theme = 'light', baseDir, onWarning }: DiagramOptions & { theme?: Theme } = {}): string {
  return html(layout(doc, baseDir, onWarning), theme)
}

/** Lay out the diagram once for both the static and interactive preview. */
export function preview(doc: unknown, { theme = 'light', baseDir, onWarning }: DiagramOptions & { theme?: Theme } = {}) {
  const views = layout(doc, baseDir, onWarning)
  return { svg: svg(views[0]!, theme, false), html: html(views, theme) }
}
