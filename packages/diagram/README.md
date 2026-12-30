<img src="https://raw.githubusercontent.com/rwoll/mono-oss/main/docs/diagram/logo.png" alt="Blobby connecting three boxes" width="96" align="right">

# @rwoll/diagram

**Show the main path first.** Put details inside a box and example messages on
the lines between boxes. Export a static SVG or an interactive, offline HTML page.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/rwoll/mono-oss/main/docs/diagram/orders-dark.svg">
  <img src="https://raw.githubusercontent.com/rwoll/mono-oss/main/docs/diagram/orders-light.svg" alt="Only checked orders go from the public shop to the queue.">
</picture>

## Install

Requires Node.js 24 or later. The [diagram skill](https://github.com/rwoll/mono-oss/blob/main/marketplace/skills/diagram/SKILL.md)
installs the CLI from its verified GitHub release. To install from npm instead:

```sh
npm install -g --registry=https://registry.npmjs.org/ --min-release-age=7 --min-release-age-exclude='@rwoll/*' @rwoll/diagram@latest
```

## Run the example

Save [orders.json](https://raw.githubusercontent.com/rwoll/mono-oss/main/docs/diagram/source/orders.json), then run:

```sh
diagram preview orders.json
```

This validates all views and writes `orders.svg` and `orders.html` next to the JSON.
Use `-o path/prefix` to change both filenames or `--theme dark` for a dark background.
For a single output, use `diagram render orders.json -o orders.svg` or
`diagram page orders.json -o orders.html`. No separate check is needed.

Open `orders.html`. Click **Orders** to look inside or **{ }** to inspect the
message. The arrows expand the diagram to fill the tab. `Esc` closes the sample,
goes up one level, then exits full screen.

For inline review, run `feedback ask orders.html` with
[`@rwoll/feedback`](https://github.com/rwoll/mono-oss/tree/main/packages/feedback).
Press `C` to comment on a box or line. Keep the IDs when changing titles and
regenerate the HTML before `feedback ask --again`.

## Format

```json
{
  "title": "Only checked orders reach the queue",
  "layout": [["shop", "api", "queue"]],
  "boxes": {
    "shop": { "title": "Shop", "icon": "window" },
    "api": { "title": "Orders", "tone": "key", "sub": "Checks each order" },
    "queue": { "title": "Queue", "many": true }
  },
  "lines": ["shop -> api", "api -> queue"]
}
```

- **Layout:** one array per row. A cell holds a box ID, a stack of IDs, or `null`
  for a gap. Use letters, digits, `_` and `-` in IDs.
- **Boxes:** add `inside` with its own `layout`, `boxes` and `lines`. Reference
  outer IDs in that layout for context. `diagram render --path api` exports the
  inside view. Use `tone` for `key`, `new`, `gone`, or `danger` (requires a `tag`).
- **Color:** `"color": "#235A71"` or `"color": "#257"` sets a box's exact fill
  in both themes. Text and built-in icons use contrasting black or white.
  The tone still controls the border and risk tag.
- **Icons:** use `"icon": "window"` or `"icon": { "src": "./icons/shop.svg" }`.
  Both exports embed the image at its original aspect ratio. Use a local SVG, PNG,
  JPEG or WebP file up to 1 MiB in the JSON file's folder or a visible subfolder.
- **Lines:** Use one connection per pair: `a - b`, `a -> b: label`, or `a <-> b` for both directions. To attach JSON, use
  `{ "line": "a -> b", "sample": { "title": "Order", "body": { "count": 2 } } }`.
  Use invented data. The HTML includes every sample.
- **Trust:** add `"zones": [{ "title": "Public", "boxes": ["shop"], "tone": "danger" }]`.
  Omit `tone` to group steps under a section heading. Use `danger` for a dashed
  red boundary. A line leaving an untrusted zone needs a
  `guard` describing the check, including a two-way line.

See the [full example](https://github.com/rwoll/mono-oss/blob/main/docs/diagram/source/orders.json).

## Checks

`diagram check orders.json` validates without writing files. Every command reports
errors with JSON paths, including nested views. Fix them together and rerun.

- **Errors** block output: malformed data, invalid or duplicate references,
  unsupported icons or tones, missing risk tags or guards, unsafe assets, overlapping
  zones, crossings and lines through boxes. Use one line of text per field.
- **Warnings** go to stderr and don't block output. Seven boxes, eight lines,
  two highlights and three levels are readability targets. Long text wraps,
  including long words. Check large views at the width readers will see.
- **Size limits:** 64 boxes, rows, columns and zones per view, 128 lines, eight
  levels, 4096 characters per text field. Icon paths allow 512 characters.

## Library

```ts
import { preview } from '@rwoll/diagram'

const baseDir = './diagrams' // Folder containing the JSON and its icons
const { svg, html } = preview(doc, { baseDir, onWarning: console.warn })
```

`check(doc, options)` returns the blocking errors as strings. `render`, `page`
and `preview` throw a `DiagramError` with the same list in `problems`.
Omit `baseDir` to allow only built-in icons.
