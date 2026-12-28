---
name: diagram
description: "Draw readable architecture and data flow diagrams from JSON with the `diagram` CLI (`@rwoll/diagram`). Use for small SVG diagrams, interactive HTML with drilldown, trust boundaries, or sample messages. Pair with feedback when the user wants to comment on individual boxes or lines."
---

# Draw one idea at a time

Run `node scripts/install-tools.ts diagram --check` from this skill's folder once per
session. If missing or outdated, ask before running `node scripts/install-tools.ts diagram`.
It installs `@rwoll/diagram` from its GitHub release after checking the digest. If it
fails, show the error and stop.

Write `flow.json`. Start with the one thing the reader should remember.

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

- Put the main path left to right. Use `null` for a gap and an array of IDs in a
  cell for a stack. Use `many: true` for replicas. Keep IDs stable across revisions.
- At most seven boxes and eight lines per view. Move details `inside` a box.
  Outer boxes referenced there appear as context. Stop at three levels.
- Use `a - b`, `a -> b: label`, or `a <-> b`. Name a `guard` on lines leaving
  a `danger` zone. Use invented JSON samples, never real credentials or user data.
- Use `key` for emphasis, `danger` with a `tag` to explain a risk, `new` or
  `gone` for changes. Omit icons unless they aid recognition.
- For a custom icon, replace `"icon": "window"` with `"icon": { "src": "./icons/shop.svg" }`.
  Use a local SVG, PNG, JPEG or WebP up to 1 MiB under the JSON file's folder.
  Both outputs embed the file, so only use images you can share.

```sh
diagram check flow.json
diagram render flow.json -o flow.svg
diagram page flow.json -o flow.html
```

Fix any errors and inspect the output. Show the SVG in static documents and link
the HTML for drilldown. For inline feedback, use the feedback skill on `flow.html`.
