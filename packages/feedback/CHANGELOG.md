# Changelog

Notable changes to `@rwoll/feedback`. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0] - 2026-12-28

### Added

- First version: `feedback ask` opens Markdown, HTML mocks, and images for
  review in the browser, waits, and prints the user's notes and answers for an agent.
- `feedback reply` answers each note, and `ask --again` starts the next round, which
  shows what changed: word by word in documents, and the last version of mocks and images.
- A list of titles and sections, in place of tabs, for three or more files or a long document.
  It shows reading time, changes, open questions, and notes.
- A folder stands for the Markdown files in it, in number order, and is read again every round.
- Renamed files keep their notes, and deleted files show as removed for a round.
- Questions beside what they're about, with a suggestion that skipping accepts.

[0.1.0]: https://github.com/rwoll/mono-oss/releases/tag/feedback@0.1.0
