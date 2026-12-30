# Changelog

Notable changes to `@rwoll/diagram`. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.2.0] - 2026-12-30

### Added

- `diagram preview flow.json` generates `flow.svg` and `flow.html` in one pass.
- Set `color` on a box to `#RGB` or `#RRGGBB` for an exact fill with contrasting text.
- Validation reports independent problems together, including paths into nested views.

### Changed

- Wrap and size text to fit, including long words, instead of rejecting short
  sentences by character or word count.
- Report readability targets as warnings, separate from errors that block export.
- Show ordinary zones as sections with a left rail. Untrusted zones retain the
  dashed red boundary.

## [0.1.0] - 2026-12-28

### Added

- `diagram check` reports crowded views, crossing lines, and missing trust checks.
- `diagram render` exports SVG. `diagram page` creates a self-contained HTML
  diagram with drilldown, full screen, and sample messages.
- Boxes accept built-in icons or local SVG, PNG, JPEG and WebP images embedded in both exports.

[0.2.0]: https://github.com/rwoll/mono-oss/releases/tag/diagram@0.2.0
[0.1.0]: https://github.com/rwoll/mono-oss/releases/tag/diagram@0.1.0
