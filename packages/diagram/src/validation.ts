export class DiagramError extends Error {
  readonly problems: string[]

  constructor(message: string, problems = [message]) {
    super(message)
    this.problems = problems
  }
}

export function field(path: string, name: string): string {
  return /^[a-zA-Z_]\w*$/.test(name) ? `${path}.${name}` : `${path}[${JSON.stringify(name)}]`
}

function describe(value: unknown): string {
  if (value === undefined) return 'missing'
  if (Array.isArray(value)) return `array of ${value.length}`
  if (value !== null && typeof value === 'object') return 'object'
  if (typeof value === 'string' && value.length > 128) return `${JSON.stringify(value.slice(0, 125))}…`
  return typeof value === 'string' ? JSON.stringify(value) : String(value)
}

/** Keep field errors local. A failed read never supplies a value to dependent checks. */
export class Diagnostics {
  readonly errors: string[] = []
  readonly warnings: string[] = []

  error(path: string, value: unknown, fix: string): void {
    this.errors.push(`${path}: ${describe(value)}. ${fix}`)
  }

  object(path: string, value: unknown): Record<string, unknown> | undefined {
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
    this.error(path, value, 'Use an object.')
  }

  array(path: string, value: unknown, max: number): unknown[] | undefined {
    if (!Array.isArray(value)) this.error(path, value, 'Use an array.')
    else if (value.length > max) this.error(path, value, `Maximum ${max} entries. Split the view.`)
    else return value
  }

  text(path: string, value: unknown, max = 4096): string | undefined {
    if (typeof value !== 'string' || !value.trim() || /\p{Cc}/u.test(value)) {
      this.error(path, value, 'Use one non-empty line of text.')
    } else if (value.length > max) {
      this.error(path, value, `${value.length} characters; maximum ${max}. Shorten this field.`)
    } else return value.trim()
  }

  advice(path: string, count: number, target: number, unit: string, fix: string): void {
    if (count > target) this.warnings.push(`${path}: ${count} ${unit}; aim for ${target} or fewer. ${fix}`)
  }
}
