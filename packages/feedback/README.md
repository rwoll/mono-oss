<img src="https://raw.githubusercontent.com/rwoll/mono-oss/main/docs/feedback/logo.png" alt="feedback logo: Blobby, the VS Code chat pet, with an amber note that has a green check on it" width="96" align="right">

# @rwoll/feedback

**Show your agent exactly what to change.** Select words in Markdown, click an element
in an interactive HTML mock, or mark an area on an image. The next round shows what
changed alongside the agent's replies.

<img alt="A review in two rounds. A note is left on a paragraph of a plan, on a button inside a dialog of a working mock, and on an area of an image. In round two, the plan shows what changed, with removed words struck out and new ones underlined, beside the agent's answer to each note." src="https://raw.githubusercontent.com/rwoll/mono-oss/main/docs/feedback/demo.gif">

- Click through a mock, then press `C` to comment. Notes include the clicks that led
  there. In an inline SVG, you can point at a single part of the drawing.
- Use the outline to navigate long reviews. `N` and `P` step through Markdown edits.
  **Before** shows the previous HTML file or image.
- The agent must answer every note. Choose **Not yet** to reopen one, or **Approve**
  when you're happy with the result.

## Install

Requires Node.js 24 or later. The [feedback skill](https://github.com/rwoll/mono-oss/blob/main/marketplace/skills/feedback/SKILL.md)
installs the CLI from its verified GitHub release. To install from npm instead:

```sh
npm install -g --registry=https://registry.npmjs.org/ --min-release-age=7 --min-release-age-exclude='@rwoll/*' @rwoll/feedback@latest
```

## Use

```sh
feedback ask plan.md mock.html header.png
```

For [@rwoll/diagram](https://github.com/rwoll/mono-oss/tree/main/packages/diagram),
pass the output of `diagram page` to review individual boxes and lines. Passing
the static SVG instead gives you image annotations.

A folder, such as `spec/`, stands for the Markdown files in it, in number order. The command
opens the review, waits, and prints what you sent:

```text
Trip sharing, round 1: 2 notes to act on
Review: trip-sharing-abc123

plan.md
  1. "never expire"
     User says: They should run out at some point. 30 days?
     Line 9

mock.html
  2. Button "Copy link", after clicking Button "Share trip"
     User says: Nothing tells me it worked.
     Element: #copy
```

The agent makes the changes, answers each note, and asks again. The tab you left open carries on.
Renamed files keep their notes, deleted ones show as removed for a round, and new files in a
folder join in.

```sh
feedback reply 1 --done "Links now stop working after 30 days."
feedback reply 2 --not-changed "The browser already shows a message."
feedback ask --again --summary "Links run out after 30 days."
```

| Option | What it does |
| --- | --- |
| `--question "Which button? \| Copy \| Share"` | Asks about the file or URL before it. The first choice is the agent's suggestion, and skipping means going with it. |
| `--timeout <minutes>` | Stops waiting, with exit code 3. Notes are kept: `ask --again` carries on. |
| `--no-open` | Only prints the link, for an editor's own browser. |
| `--review <id>` | Selects a review for `reply`, `ask --again`, or `show` instead of the most recent one in this directory. |
| `--json` | Prints JSON. |

In Markdown, put a question where it matters. `*` marks the suggestion:

````markdown
```question
Who can open a shared link?
* Anyone with the link | No sign-in, so it works in a group chat.
- Only people you invite | Safer, but everyone needs an account.
```
````

## Local files and privacy

- Reviews run on `127.0.0.1` without runtime dependencies. Keep the link private.
  `feedback ask` removes reviews inactive for 30 days from `~/.rwoll-feedback`.
- Use trusted HTML mocks in dedicated folders. Their scripts run on a separate origin
  and can read supported files in that folder and its subfolders, except hidden files.
  **Before** uses the old HTML with current assets. Live URLs aren't supported.
- Markdown (up to 5 MB) shows raw HTML as text or a drawing description and skips
  remote images. Reference local images, including SVG, with paths relative to
  the document's folder, such as `./assets/header.svg`. HTML files and images
  can be up to 50 MB each.
