// Runs inside an HTML mock, added to it as an inline script. It
// tells the review page what the user points at, and nothing else. The page under
// review can lie to it, so the review page treats every message as untrusted.
//
// The function is sent as text: it must not use anything outside itself, and must
// be plain ASCII.

export interface Pick {
  selector: string
  role: string
  name: string
  html: string
  quote: string
  path: string
  steps: { label: string; selector: string }[]
  width: number
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export type FromBridge =
  | { feedback: 1; type: 'ready'; path: string }
  | { feedback: 1; type: 'hover'; box: Box | null }
  | { feedback: 1; type: 'pick'; target: Pick; box: Box }
  | { feedback: 1; type: 'boxes'; boxes: Record<string, Box | null> }
  | { feedback: 1; type: 'key'; key: string }

export type ToBridge =
  | { feedback: 1; type: 'mode'; comment: boolean }
  | { feedback: 1; type: 'watch'; targets: { id: string; selector: string }[] }
  | { feedback: 1; type: 'show'; selector: string; steps: string[] }

export function bridge(parentOrigin: string): void {
  if (window.parent === window) return
  let comment = false
  let targets: { id: string; selector: string }[] = []
  const steps: { label: string; selector: string }[] = []
  let queued = false
  let last = ''

  const post = (message: FromBridge): void => window.parent.postMessage(message, parentOrigin)
  const boxOf = (element: Element): Box => {
    const box = element.getBoundingClientRect()
    return { x: box.x, y: box.y, w: box.width, h: box.height }
  }
  const find = (selector: string): Element | null => {
    try {
      return document.querySelector(selector)
    } catch {
      return null
    }
  }
  const only = (selector: string): boolean => {
    try {
      return document.querySelectorAll(selector).length === 1
    } catch {
      return false
    }
  }

  /** The shortest selector that finds only this element. */
  const selectorOf = (element: Element): string => {
    let path = ''
    for (let node: Element | null = element; node; node = node.parentElement) {
      const tag = CSS.escape(node.localName)
      const names: string[] = []
      if (node.id) names.push(`#${CSS.escape(node.id)}`)
      for (const attribute of ['data-testid', 'data-test', 'data-id', 'name', 'aria-label']) {
        const value = node.getAttribute(attribute)
        if (value && value.length < 80) names.push(`${tag}[${attribute}=${JSON.stringify(value)}]`)
      }
      for (const name of names) if (only(name + path)) return name + path
      const same = node.parentElement ? [...node.parentElement.children].filter(child => child.localName === (node as Element).localName) : []
      const step = same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(node) + 1})` : tag
      if (only(step + path)) return step + path
      path = ` > ${step}${path}`
    }
    return path.slice(3)
  }

  const ROLES: Record<string, string> = { a: 'Link', button: 'Button', input: 'Field', textarea: 'Field', select: 'Menu', img: 'Image', svg: 'Graphic', text: 'Text', canvas: 'Graphic', video: 'Video', nav: 'Navigation', dialog: 'Dialog', form: 'Form', table: 'Table', li: 'List item', p: 'Paragraph', label: 'Label', h1: 'Heading', h2: 'Heading', h3: 'Heading', h4: 'Heading', h5: 'Heading', h6: 'Heading' }
  const describe = (element: Element): { role: string; name: string } => {
    const given = element.getAttribute('role')
    const input = element instanceof HTMLInputElement ? { checkbox: 'Checkbox', radio: 'Option', submit: 'Button', button: 'Button', range: 'Slider' }[element.type] : undefined
    const role = given && !/^(group|img|graphics-)/.test(given) ? given[0]!.toUpperCase() + given.slice(1) : (input ?? ROLES[element.localName] ?? (element.closest('svg') ? 'Part' : 'Element'))
    const label = 'labels' in element ? (element.labels as NodeListOf<HTMLLabelElement> | null)?.[0]?.innerText : undefined
    const button = element instanceof HTMLInputElement && /^(submit|button)$/.test(element.type) ? element.value : ''
    const title = element.closest('svg') ? element.querySelector(':scope > title')?.textContent : ''
    const text = element.getAttribute('aria-label') || label || title || element.getAttribute('alt') || element.getAttribute('placeholder') || button || (element instanceof HTMLElement ? element.innerText : element.textContent) || element.getAttribute('title') || ''
    const name = text.replace(/\s+/g, ' ').trim()
    return { role, name: name.length > 60 ? `${name.slice(0, 57)}...` : name }
  }

  /**
   * What the user most likely means: the control around an icon, not the icon, and in
   * a drawing, the part they clicked. A part is what the drawing names, else the shape.
   */
  const meant = (element: Element): Element => {
    const svg = element.closest('svg')
    const control = (svg ?? element).closest('button, a, label, summary, [role=button], [role=tab], [role=menuitem], [role=option]')
    if (control || !svg) return control ?? element
    const size = svg.getBoundingClientRect()
    if (element === svg || (size.width <= 48 && size.height <= 48)) return svg
    const part = element.closest('[data-id], [aria-label], [role], [id], a')
    return part && part !== svg && svg.contains(part) ? part : (element.closest('text') ?? element)
  }

  const pick = (element: Element, quote: string): void => {
    const open = element.cloneNode(false) as Element
    post({
      feedback: 1,
      type: 'pick',
      box: boxOf(element),
      target: { selector: selectorOf(element), ...describe(element), html: open.outerHTML.slice(0, 400), quote: quote.slice(0, 500), path: location.pathname + location.search + location.hash, steps: steps.slice(), width: innerWidth },
    })
  }

  const measure = (): void => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      const boxes: Record<string, Box | null> = {}
      for (const target of targets) {
        const element = find(target.selector)
        const box = element?.checkVisibility() ? boxOf(element) : null
        boxes[target.id] = box && box.w + box.h > 0 ? box : null
      }
      const text = JSON.stringify(boxes)
      if (text === last) return
      last = text
      post({ feedback: 1, type: 'boxes', boxes })
    })
  }

  // In comment mode, the page gets no pointer or key events, so clicking a button
  // comments on it instead of pressing it. pointerup also fires on disabled buttons.
  const at = (event: MouseEvent): Element | null => {
    const element = document.elementFromPoint(event.clientX, event.clientY)
    return element && element !== document.documentElement ? meant(element) : element
  }
  const swallow = (event: Event): void => {
    if (!comment || !event.isTrusted) return
    event.stopImmediatePropagation()
    if (event.type !== 'mousedown' && event.type !== 'pointerdown') event.preventDefault()
  }
  for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu', 'touchstart', 'touchend', 'submit', 'dragstart']) window.addEventListener(type, swallow, { capture: true, passive: false })
  window.addEventListener('pointermove', event => {
    if (!comment) return
    event.stopImmediatePropagation()
    const element = event.pointerType === 'mouse' && !event.buttons ? at(event) : null
    post({ feedback: 1, type: 'hover', box: element ? boxOf(element) : null })
  }, true)
  document.documentElement.addEventListener('pointerleave', () => comment && post({ feedback: 1, type: 'hover', box: null }))
  window.addEventListener('pointerup', event => {
    if (!comment || !event.isTrusted || event.button !== 0) return
    event.stopImmediatePropagation()
    const selection = getSelection()
    const quote = selection && !selection.isCollapsed ? selection.toString().trim() : ''
    const common = quote ? selection!.getRangeAt(0).commonAncestorContainer : null
    const element = common ? (common instanceof Element ? common : common.parentElement) : at(event)
    if (element) pick(element, quote)
  }, true)
  window.addEventListener('keydown', event => {
    if (!event.isTrusted) return
    // Inside a web component, the event's target is the component. A closed one doesn't say what has focus.
    const target = event.composedPath()[0]
    const typing = target instanceof Element && (target.closest('input, textarea, select, [contenteditable]') || target.localName.includes('-'))
    if (comment && event.key === 'Enter' && document.activeElement && document.activeElement !== document.body) {
      event.preventDefault()
      event.stopImmediatePropagation()
      pick(document.activeElement, '')
    } else if ((event.key === 'Escape' && comment) || (event.key.toLowerCase() === 'c' && (comment || !typing) && !event.metaKey && !event.ctrlKey && !event.altKey)) {
      if (comment) event.preventDefault()
      post({ feedback: 1, type: 'key', key: event.key === 'Escape' ? 'Escape' : 'c' })
    } else if (comment && event.key !== 'Tab' && !event.key.startsWith('Arrow') && !event.key.startsWith('Page')) {
      event.stopImmediatePropagation()
      if (!event.metaKey && !event.ctrlKey) event.preventDefault()
    }
  }, true)

  // Outside comment mode, remember what was clicked, so a note can say how to get there.
  window.addEventListener('click', event => {
    if (comment || !event.isTrusted || !(event.target instanceof Element)) return
    const element = meant(event.target)
    const { role, name } = describe(element)
    const label = name ? `${role} "${name}"` : role
    steps.push({ label, selector: selectorOf(element) })
    if (steps.length > 12) steps.shift()
    setTimeout(measure, 50)
  }, true)

  window.addEventListener('message', event => {
    if (event.source !== window.parent || event.origin !== parentOrigin || event.data?.feedback !== 1) return
    const message = event.data as ToBridge
    if (message.type === 'mode') {
      comment = message.comment
      document.documentElement.style.cursor = comment ? 'crosshair' : ''
      if (!comment) post({ feedback: 1, type: 'hover', box: null })
    } else if (message.type === 'watch') {
      targets = message.targets
      last = ''
      measure()
    } else if (message.type === 'show') {
      // Click back to where the note was left, then scroll to it.
      const [...clicks] = message.steps
      const next = (): void => {
        const found = find(message.selector)
        const selector = found?.checkVisibility() ? undefined : clicks.shift()
        if (selector !== undefined) {
          const element = find(selector)
          // Parts of a drawing have no click() of their own.
          element?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
          setTimeout(next, 80)
          return
        }
        find(message.selector)?.scrollIntoView({ block: 'center', behavior: 'instant' })
        measure()
      }
      next()
    }
  })

  window.addEventListener('scroll', measure, { capture: true, passive: true })
  window.addEventListener('resize', measure)
  new MutationObserver(measure).observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
  document.addEventListener('transitionend', measure, true)
  document.addEventListener('animationend', measure, true)
  const ready = (): void => {
    post({ feedback: 1, type: 'ready', path: location.pathname + location.search + location.hash })
    measure()
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready)
  else ready()
  window.addEventListener('load', measure)
}
