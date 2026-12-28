Open source tools, `@rwoll` npm packages, and a Copilot plugin by [@rwoll](https://github.com/rwoll).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/home/hero-dark.png">
  <img alt="Your coding agent can test it, show it, and ship it. A crew of nine Blobbys, the VS Code chat pet, each doing one job: Blobby Sandbox tests on a throwaway desktop, agent-test-server fakes the model next to a server, agents-qa self-hosts every build in a hard hat, annotate marks up what it found at an easel, pr-descriptions writes it up, bakeoff lays out the options next to a podium, session-summary keeps you posted, canvas-kit builds the panels you share, and Blobby Type gets your typing up to speed at a keyboard. Below, the two commands that install them all as the kitchensink Copilot plugin, and the @rwoll npm packages." src="docs/home/hero-light.png">
</picture>

Install the Copilot plugin, with every skill and canvas below:

[![Install kitchensink in VS Code](https://img.shields.io/badge/VS_Code-Install_kitchensink-0098FF?style=for-the-badge&logo=visualstudiocode&logoColor=white)](https://vscode.dev/redirect?url=vscode%3A%2F%2Fchat-plugin%2Finstall%3Fsource%3DcndvbGwvbW9uby1vc3Mjc3RhYmxl%26plugin%3Dkitchensink)
[![Install kitchensink in VS Code Insiders](https://img.shields.io/badge/VS_Code_Insiders-Install_kitchensink-24bfa5?style=for-the-badge&logo=visualstudiocode&logoColor=white)](https://vscode.dev/redirect?url=vscode-insiders%3A%2F%2Fchat-plugin%2Finstall%3Fsource%3DcndvbGwvbW9uby1vc3Mjc3RhYmxl%26plugin%3Dkitchensink)

```sh
copilot plugin marketplace add rwoll/mono-oss#stable
copilot plugin install kitchensink@rwoll
```

<table>
  <tr>
    <td align="center" width="277"><a href="#pr-descriptions"><img src="docs/pr-descriptions/logo.png" alt="" width="88"><br><b>pr-descriptions</b></a><br>skimmable PRs</td>
    <td align="center" width="277"><a href="#annotate"><img src="docs/annotate/logo.png" alt="" width="88"><br><b>annotate</b></a><br>marked-up media</td>
    <td align="center" width="277"><a href="#agents-qa"><img src="docs/agents-qa/logo.png" alt="" width="88"><br><b>agents-qa</b></a><br>daily QA</td>
  </tr>
  <tr>
    <td align="center" width="277"><a href="#session-summary"><img src="docs/session-summary/logo.png" alt="" width="88"><br><b>session-summary</b></a><br>status at a glance</td>
    <td align="center" width="277"><a href="#bakeoff"><img src="docs/bakeoff/logo.png" alt="" width="88"><br><b>bakeoff</b></a><br>pick the best</td>
    <td align="center" width="277"><a href="#copilot-spend"><img src="docs/copilot-spend/logo.png" alt="" width="88"><br><b>copilot-spend</b></a><br>where credits go</td>
  </tr>
  <tr>
    <td align="center" width="277"><a href="#canvas-kit"><img src="docs/canvas-kit/logo.png" alt="" width="88"><br><b>canvas-kit</b></a><br>build canvases</td>
    <td align="center" width="277"><a href="#blobby-sandbox"><img src="docs/blobby-sandbox/logo.png" alt="" width="88"><br><b>Blobby Sandbox</b></a><br>test desktops</td>
    <td align="center" width="277"><a href="#agent-test-server"><img src="docs/agent-test-server/logo.png" alt="" width="88"><br><b>agent-test-server</b></a><br>fake LLM and MCP</td>
  </tr>
  <tr>
    <td align="center" width="277"><a href="#feedback"><img src="docs/feedback/logo.png" alt="" width="88"><br><b>feedback</b></a><br>inline review notes</td>
    <td align="center" width="277"><a href="#blobby-type"><img src="docs/blobby-type/logo.png" alt="" width="88"><br><b>Blobby Type</b></a><br>faster typing</td>
    <td align="center" width="277"><a href="#diagram"><img src="docs/diagram/logo.png" alt="" width="88"><br><b>diagram</b></a><br>explorable diagrams</td>
  </tr>
</table>

They work together. An agent reproduces a bug in a Blobby sandbox and records it, annotate turns the
recording into a clip that explains itself for the pull request, and both have canvases, built with
canvas-kit, where you watch and adjust their work.

## pr-descriptions

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/pr-descriptions/hero-dark.png">
  <img alt="The same bug report twice. Left, what agents usually write: a vague title, then long paragraphs with no headings, terminal commands, log output, and test results, about six minutes of reading and no screenshot. Right, with pr-descriptions: a specific title, an annotated screenshot with the account redacted, one line on the problem, three steps, expected and actual, and the build, skimmable in 30 seconds." src="docs/pr-descriptions/hero-light.png">
</picture>

**Pull requests and bug reports people actually read.** Agents write walls of text: what they
investigated, every file they touched, the test log. Reviewers look at the picture first. This skill
has your agent lead with an annotated, redacted screenshot or short video, then one line, the repro,
and what changed.

Real ones, written by an agent with this skill:

| Sample | What to look at |
| --- | --- |
| [microsoft/vscode#346308](https://github.com/microsoft/vscode/issues/346308) | A bug report: before and after screenshots first, then one line, steps, expected and actual |
| [microsoft/vscode#346311](https://github.com/microsoft/vscode/issues/346311) | A bug report that shows the broken case next to the working one |
| [microsoft/vscode#346327](https://github.com/microsoft/vscode/issues/346327) | A feature request that opens with the screenshot |
| [microsoft/vscode#346195](https://github.com/microsoft/vscode/pull/346195) | A short pull request: summary, repro, and a before/after table |

It comes in the [Copilot plugin](#copilot-plugin). The [rules](marketplace/skills/pr-descriptions/SKILL.md)
and [more examples](marketplace/skills/pr-descriptions/references/examples.md) are in the skill.

## annotate

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/annotate/hero-dark.png">
  <img alt="annotate: screenshots and recordings that explain themselves. Three outputs: a settings page with numbered steps, a boxed bug, and a redacted API key; a recording zoomed onto a toast that says Saved 0 changes, with a caption; and a before/after split zoomed onto a realigned Save button. Below, the Playwright and CLI code that made them." src="docs/annotate/hero-light.png">
</picture>

**Screenshots and screen recordings that explain themselves.** Describe the marks
once, in JSON: numbered steps, zoom that follows the action, captions, a
before/after wipe, and redaction. Render it to PNG, MP4, or GIF, or review it with
your agent in a Copilot canvas.

```sh
npm install -g --registry=https://registry.npmjs.org/ --min-release-age=7 --min-release-age-exclude='@rwoll/*' @rwoll/annotate@latest
annotate render bug.annotate.json -o bug.png
```

See the [annotate guide](packages/annotate#readme) for examples and the format.

## agents-qa

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/agents-qa/hero-dark.png">
  <img alt="agents-qa: self-host every Insiders build, triage what it found. The Agents QA canvas in Copilot: the latest run with 6 findings by severity, a list to triage, and the selected finding with an annotated screenshot and Fix, File issue, Investigate, and Suppress buttons. Below, Blobby in a hard hat runs every morning, records findings with evidence, and verifies fixes live." src="docs/agents-qa/hero-light.png">
</picture>

**Self-host every Insiders build, and triage what it found.** A scheduled run tests the VS Code Agents
window pull requests merged since the last build in a fresh Blobby sandbox, and records each problem
with repro steps, screenshots, and matching issues. You decide in a canvas: fix, file, investigate, or
suppress, and your chat does the rest.

It comes in the [Copilot plugin](#copilot-plugin); see the [setup](marketplace/canvases/agents-qa#set-up-the-scheduled-run).

## session-summary

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/session-summary/hero-dark.png">
  <img alt="session-summary: check on long agent work at a glance. A Copilot chat with 186 tool calls since you looked, next to the Session summary canvas: a headline, Waiting on you, a short executive summary, what needs your attention, what's running, and what's next, refreshing in 7 minutes. Below: on a schedule, quiet when idle, and one per chat." src="docs/session-summary/hero-light.png">
</picture>

**Check on long agent work at a glance.** Instead of scrolling hours of tool calls, open a canvas where
the agent keeps a short executive summary up to date: what's done, what's running, and what needs you.
It refreshes on a schedule and stays quiet when nothing happened.

It comes in the [Copilot plugin](#copilot-plugin). Ask your agent to open the `session-executive-summary` canvas.

## bakeoff

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/bakeoff/hero-dark.png">
  <img alt="bakeoff: pick the best option, side by side. The Bakeoff canvas in Copilot with four logo variants, A to D, each showing its approach, model, and AI credits: A is the winner, B is kept, and C is dropped with a pinned note. Below them, the overall feedback and the buttons Ask for round 2 and Use A. Below: blind by default, point at what you mean, and round after round." src="docs/bakeoff/hero-light.png">
</picture>

**Pick the best option, side by side.** Ask for a few logos, PR descriptions, or HTML mocks, and the
agent lays them out in a canvas instead of a scrolling chat. You pick, keep, or drop each one, blind
to which model made it, pin notes to the spot you mean, and send it back for another round or to use
the winner.

It comes in the [Copilot plugin](#copilot-plugin). Ask your agent for a few options of something, in a bakeoff.

## copilot-spend

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/copilot-spend/canvas-dark.png">
  <img alt="The Copilot spend canvas with amounts hidden. A paragraph says feature work takes the largest share of your AIC, 40%. Below it, each of 73 sessions is a dot on its task type's row, on a log scale, with the 8 most expensive numbered. Below that, what the model read in all sessions, with the part from skills and MCP servers that were loaded and not used hatched, and a table that ranks them: the issue-tracker MCP server is available in 73 sessions and called in 0." src="docs/copilot-spend/canvas-light.png">
</picture>

**See which tasks your AI credits go to.** A canvas that reads the session logs Copilot keeps on your
machine and sorts your sessions by kind of work: features, bug fixes, PR follow-up, research. It calls
out the sessions that cost far more than others like them and says why, and shows which skills and MCP
servers take up context without being used. Amounts are hidden until you ask: it shows shares, ranks,
and multiples, so you can share your screen.

It comes in the [Copilot plugin](#copilot-plugin). Ask your agent to open the Copilot spend canvas.

## skill-funnel

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/skill-funnel/canvas-dark.png">
  <img alt="The Skill funnel canvas for an invented session. Two rows of fourteen dots: 14 skills available, and 4 skills invoked with four dots lit and the names of the four skills under them. Beside the rows, a wheel labeled Context usage: skills take 28% of the 24k tokens in the agent's context, about 6.1k for the instructions of invoked skills and 599 for the list of available ones." src="docs/skill-funnel/canvas-light.png" width="600">
</picture>

**See which skills a session invoked, and what they cost in context.** A canvas that reads the log of
the chat it is opened in and draws one dot per available skill, lit when the agent invoked it, with a
wheel of how much of the agent's context the skills take. It updates as the agent works, and is made
to be shown on a slide.

It comes in the [Copilot plugin](#copilot-plugin). Ask your agent to open the Skill funnel canvas.

## canvas-kit

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/canvas-kit/hero-dark.png">
  <img alt="A Copilot window where the chat opens canvases that render the agent's notes with a shared React component, next to the canvas's React code, a Playwright test passing in light, dark, and high-contrast, and git push publishing the canvases for a teammate to install." src="docs/canvas-kit/hero-light.png">
</picture>

**Copilot canvases you can change, test, and share.** Build the release boards,
triage queues, and review tools that you and your agent work in together: state
and actions in TypeScript, UI in React, and canvas-kit handles the rest.

```sh
npm create @rwoll/canvas my-canvases -- --repository me/my-canvases --canvas board
```

See the [canvas-kit guide](packages/canvas-kit#readme) for the API.

## Blobby Sandbox

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/blobby-sandbox/hero-dark.png">
  <img alt="Disposable desktops your agent can see, drive, and record, set up by recipes. An agent asks for the same check on three sandboxes, on smolvm, Docker, and Azure; in each, VS Code Insiders' Agents window answers Hi, and the run is recorded. Below, blobby-sandbox commands that start a sandbox, sign in to a test account, and save screenshots and video." src="docs/blobby-sandbox/hero-light.png">
</picture>

**Give your agent a real desktop to test on.** Checking a UI change means clicking through an app the way a
person would. Doing that on your own computer puts your apps, accounts, and tokens within the agent's reach.
Each Blobby sandbox is a fresh Linux machine instead: set up the same way every time by a recipe, signed in
only to a test account you allowlist, and thrown away when the agent is done. It runs as micro-VMs on your
Mac or Linux box, on Docker, or on Azure.

```sh
blobby-sandbox start demo --recipe desktop    # a clean GNOME desktop
blobby-sandbox screenshot demo -o demo.png    # what the agent sees
blobby-sandbox view demo                      # or watch it live in your browser
```

It's early. See the [Blobby Sandbox guide](packages/blobby-sandbox#readme) to install it and sign VS Code
Insiders in to a test account.

## agent-test-server

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/agent-test-server/hero-dark.png">
  <img alt="A model that does exactly what you say. VS Code's chat, using test-model from Agent Test Server, asks for the weather in Paris, runs get_forecast from a weather MCP server, and answers that it's sunny. Beside it, the terminal commands that scripted those replies and the MCP tool, wrote VS Code's configuration, and then waited for the tool call and showed its arguments. Below: script it, break it on cue, and play the model." src="docs/agent-test-server/hero-light.png">
</picture>

**Test chat clients against a model that does exactly what you say.** A fake LLM and MCP server that
speaks the OpenAI Chat Completions and Responses APIs and Anthropic's Messages API. Script replies, tool
calls, and failures once for all three, from tests with the SDK or from your agent with the CLI, then check
exactly what the client sent. It writes the configuration for VS Code's bring-your-own-key models and MCP
servers.

```sh
agent-test-server start
agent-test-server reply "Sunny, 22°C." --when-user weather
agent-test-server config vscode --write <user-data-dir>/User/chatLanguageModels.json
```

See the [agent-test-server guide](packages/agent-test-server#readme) to install it and script replies, faults,
and MCP tools.

## diagram

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagram/orders-dark.svg">
  <img src="docs/diagram/orders-light.svg" alt="A shop sends an order across a trust boundary. Only checked orders reach the queue.">
</picture>

Draw a small architecture diagram from JSON. Open a box to see what's inside or
click a line to inspect a sample message. Export SVG for a README, or generate
HTML and leave feedback on the diagram:

```sh
diagram page docs/diagram/source/orders.json -o orders.html
feedback ask orders.html
```

See the [diagram guide](packages/diagram#readme) to install `@rwoll/diagram`.

## feedback

<img alt="A review in two rounds. A note is left on a paragraph of a plan, on a button inside a dialog of a working mock, and on an area of an image. In round two, the plan shows what changed, with removed words struck out and new ones underlined, beside the agent's answer to each note." src="docs/feedback/demo.gif">

**Point at what you want changed.** Select words in a plan, click a button in a working HTML mock,
or drag a box on an image. Your agent gets each note with its location. The next round shows
what changed alongside the agent's replies.

```sh
feedback ask plan.md mock.html header.png
```

See the [feedback guide](packages/feedback#readme) to install `@rwoll/feedback`.

## Blobby Type

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/blobby-type/hero-dark.png">
  <img alt="Blobby Type: type faster, with every finger at home. A Mac window shows timed practice at 64 WPM and 98 percent accuracy, with the next character highlighted and a slip marked. Beside it, Learn fingers highlights J for the right index finger and left Shift for the left pinky on a color-coded US QWERTY keyboard. Below: timed drills, six finger lessons, and offline results." src="docs/blobby-type/hero-light.png">
</picture>

**Build speed without your hands wandering all over the keyboard.** Practice timed drills with live
WPM and accuracy, then slow down in untimed lessons that show which finger and Shift hand to use for
the next key. It's a native SwiftUI app with no dependencies, analytics, or network access.

```sh
cd apps/blobby-type
bash build.sh
open "dist/Blobby Type.app"
```

Requires macOS 14 or newer. See the [Blobby Type guide](apps/blobby-type#readme) for drills, lessons, and scoring.

## What's here

Tools for working with coding agents, especially GitHub Copilot: give the agent a safe place to try
things, have it show you what it found, and build the panels you and it work in together.

| Project | What it does for you | Get it |
| --- | --- | --- |
| [**annotate**](packages/annotate#readme) | Turns screenshots and recordings into ones that explain themselves: numbered steps, zoom, captions, before/after, and redaction, from one JSON document. | [`@rwoll/annotate`](https://www.npmjs.com/package/@rwoll/annotate) |
| [**canvas-kit**](packages/canvas-kit#readme) | Builds Copilot canvases, the interactive panels you and your agent share, in TypeScript and React, with tests and one-push publishing. | [`@rwoll/canvas-kit`](https://www.npmjs.com/package/@rwoll/canvas-kit), [`@rwoll/create-canvas`](packages/create-canvas#readme) |
| [**Blobby Sandbox**](packages/blobby-sandbox#readme) | Gives your agent a disposable Linux desktop to test on, set up by a recipe, that it can see, drive, and record, away from your own apps and accounts. | [`@rwoll/blobby-sandbox`](https://www.npmjs.com/package/@rwoll/blobby-sandbox) (early) |
| [**agent-test-server**](packages/agent-test-server#readme) | Tests chat clients, such as VS Code's bring-your-own-key models, against a fake LLM and MCP server that answers exactly as scripted, fails on cue, and logs every request. | [`@rwoll/agent-test-server`](https://www.npmjs.com/package/@rwoll/agent-test-server) |
| [**diagram**](packages/diagram#readme) | Turn JSON into a static SVG or a self-contained, interactive HTML diagram. | [`@rwoll/diagram`](https://www.npmjs.com/package/@rwoll/diagram) |
| [**feedback**](packages/feedback#readme) | Review Markdown, interactive HTML mocks, and images in the browser. Send notes to your agent and see what changed. | [`@rwoll/feedback`](https://www.npmjs.com/package/@rwoll/feedback) |
| [**Blobby Type**](apps/blobby-type#readme) | Builds typing speed and accuracy in timed drills, and teaches which finger to use for each key with untimed lessons, in a native macOS app with no dependencies. | Build from [source](apps/blobby-type) |

### Skills and canvases

The `kitchensink` Copilot plugin bundles these, so your agent knows how to use each tool and you
get a panel to work in alongside it:

| Skill or canvas | Why |
| --- | --- |
| [`pr-descriptions`](marketplace/skills/pr-descriptions/SKILL.md) (skill) | Agents write walls of text. This has them write PR and bug report descriptions a person can skim in 30 seconds: the screenshot or video first, then the problem, repro, and what changed, and none of the validation logs or process narrative. |
| [`annotate`](marketplace/canvases/annotate) (skill and canvas) | A raw screenshot makes the reader hunt for the problem. The agent marks what matters, zooms, captions, and redacts accounts, and you adjust it in the canvas before it goes in a PR or issue. |
| [`agents-qa`](marketplace/canvases/agents-qa) (skill and canvas) | Self-hosting a fast-moving product daily is tedious. A scheduled run tests the VS Code Agents window PRs merged since the last build in a sandbox, and you triage what it found in the canvas: fix, file, investigate, or suppress. |
| [`session-summary`](marketplace/canvases/session-summary) (canvas) | Long agent sessions are hard to check on. The agent keeps a short executive summary up to date, so you can see where things stand at a glance. |
| [`bakeoff`](marketplace/canvases/bakeoff) (skill and canvas) | Picking between an agent's options in chat means scrolling and typing "the second one, but...". The agent makes its variants (images, PR descriptions, HTML mocks) from one brief, on the models you name, and puts them side by side; you pick, keep, or drop them, blind to which model made each, pin notes to the spot you mean, and send it back for another round or to use the winner. |
| [`diagram`](marketplace/skills/diagram/SKILL.md) (skill) | Draw a readable system or data flow with nested views, trust zones, and example messages. Needs the [CLI](packages/diagram#readme). |
| [`feedback`](marketplace/skills/feedback/SKILL.md) (skill) | Collect inline notes on a plan, mock, or image and answer each one before the next round. Needs the [CLI](packages/feedback#readme). |
| [`canvas-kit`](marketplace/skills/canvas-kit/SKILL.md), [`-testing`](marketplace/skills/canvas-kit-testing/SKILL.md), [`-publishing`](marketplace/skills/canvas-kit-publishing/SKILL.md) (skills) | Teach the agent to build, test, and publish your own canvases with `@rwoll/canvas-kit`. |
| [`blobby-sandbox`](marketplace/canvases/blobby-sandbox) (skill and canvas) | Lets the agent test a UI change by actually clicking through it, on a throwaway desktop instead of your computer, and shows you what it's doing. Needs the [CLI](packages/blobby-sandbox#readme). |
| [`agent-test-server`](marketplace/skills/agent-test-server/SKILL.md) (skill) | Real models are slow, cost money, and answer differently every run. The agent scripts a fake one instead, points VS Code or another client at it, breaks it on cue, and checks what the client sent. Needs the [CLI](packages/agent-test-server#readme). |

## Copilot plugin

<img src="docs/marketplace/logo.png" alt="kitchensink plugin logo: Blobby, the VS Code chat pet, sitting in a kitchen sink" width="96" align="right">

Everything but the kitchen sink, in one plugin:

```sh
copilot plugin marketplace add rwoll/mono-oss#stable
copilot plugin install kitchensink@rwoll
```

See [Skills and canvases](#skills-and-canvases) for what's in it.

## Issues and contributions

This repository is a read-only mirror, published from a private monorepo, so
pull requests are turned off and every commit here is an automated export. Bug
reports and ideas are welcome as [issues](https://github.com/rwoll/mono-oss/issues).

## Development

Requires Node.js 24 and pnpm (the version in `package.json`'s `packageManager`).

```sh
pnpm install
pnpm check   # build, typecheck, lint, and test every package
```

Dependencies come from the public npm registry. pnpm installs only versions
published at least 7 days ago (`@rwoll` packages excepted) and never runs
dependency install scripts; see [pnpm-workspace.yaml](pnpm-workspace.yaml).

New packages start from [`packages/hello`](packages/hello), which shows the
layout every `@rwoll` package uses.

## Releases

Each package is versioned and released on its own, with tags such as
`canvas-kit@0.3.0`, and the marketplace publishes on every push. See
[RELEASING.md](RELEASING.md).

## License

[MIT](LICENSE)
