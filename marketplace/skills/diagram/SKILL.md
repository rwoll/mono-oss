---
name: diagram
description: "Draw readable architecture and data flow diagrams from JSON with the `diagram` CLI (`@rwoll/diagram`). Use for small SVG diagrams, interactive HTML with drilldown, trust boundaries, or sample messages. Pair with feedback when the user wants to comment on individual boxes or lines."
---

# Draw one idea at a time

Run `node scripts/install-tools.ts diagram --check` from this skill's folder once per
session. If missing or outdated, ask before running `node scripts/install-tools.ts diagram`.
It installs `@rwoll/diagram` from its GitHub release after checking the digest. If it
fails, show the error and stop.

## Before writing `flow.json`

- Start with a `title`. In each view, put every local box ID in `layout` once.
  Use letters, digits, `_` and `-`. Use `null` for a gap, `[["a","b"]]` for a row,
  and `[[["a","b"]]]` for a stack. `inside` can also show outer boxes as context.
- Use one connection per pair: `a -> b: label`, `a - b`, or **`a <-> b`** for
  both directions. No self-links, crossings, or lines through other boxes.
- Box and line tones: `key`, `new`, `gone`, `danger`, or omit. A `danger` box
  needs a `tag`. Omit zone tone for a section, or use **`danger`** for a trust
  boundary. Give zones distinct titles,
  group their members without overlap, and add a `guard` on each connection
  leaving an untrusted zone, including two-way connections.
- For an exact box fill, use `"color": "#235A71"` or `"#257"`. Text and
  built-in icons adjust for contrast. Use a consistent color for each role.
- Built-in icons: `person`, `agent`, `window`, `terminal`, `server`, `database`,
  `queue`, `file`, `folder`, `package`, `message`, `cloud`, `globe`, `key`, `lock`,
  `clock`. For a custom icon use `"icon": { "src": "./icons/shop.svg" }`
  (visible local SVG, PNG, JPEG or WebP under the JSON folder, up to 1 MiB).
- Use single-line strings. Titles, subtitles, labels, tags and guards wrap.
  Keep meaningful words: no 22/26-character or eight-word cutoff. Aim for seven
  boxes, eight lines, two highlights and three levels, not quotas. For very large
  diagrams split before 64 boxes, 128 lines, eight levels or 4096 characters per field.
- Keep IDs stable across revisions. Use invented sample data and shareable
  images only. The page embeds them.

```json
{
  "title": "Only checked orders reach the queue",
  "layout": [["shop", "api", "queue"]],
  "boxes": {
    "shop": { "title": "Shop", "icon": "window" },
    "api": {
      "title": "Orders", "tone": "key", "sub": "Checks each order",
      "inside": {
        "layout": [["shop", "check", "queue"]],
        "boxes": { "check": { "title": "Validate order" } },
        "lines": ["shop -> check", "check -> queue"]
      }
    },
    "queue": { "title": "Queue", "icon": "queue" }
  },
  "zones": [{ "title": "Public", "boxes": ["shop"], "tone": "danger" }],
  "lines": [
    { "line": "shop -> api", "guard": "Check order",
      "sample": { "title": "Order", "body": { "count": 2 } } },
    "api -> queue"
  ]
}
```

## Generate once, then inspect

```sh
diagram preview flow.json
```

This validates all views and writes `flow.svg` and `flow.html`. For just one,
use `diagram render flow.json -o flow.svg` or `diagram page flow.json -o flow.html`.
No separate `check` needed. Fix all reported paths together. Warnings are
advisory: inspect the result at its intended width before changing it.
Use the SVG in documents and the HTML for drilldown or inline feedback.
