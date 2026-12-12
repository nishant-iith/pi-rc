# pi-rc

Dotfiles for Pi. A small native Pi package, not a harness fork or a configuration framework.

## Install

From npm:

```sh
pi install npm:pi-rc@latest
```

Alternatively, install the pinned GitHub release instead—do not install both:

```sh
pi install git:github.com/nishant-iith/pi-rc@v0.1.1
```

For local development, run from a checkout:

```sh
npm install --ignore-scripts --omit=peer
pi install .
```

Run `/reload` in an existing Pi session after installation. On the first online session, setup installs the selected upstream skills as separate permanent Pi packages. Later session starts check those sources for updates; use `PI_OFFLINE=1` to use installed copies without update requests. See [skill sources and update behavior](SOURCES.md).

## Footer

```text
E:\ • Session Name • ██░░░░░░░░░░░░░░░░░░ 10% (64k)             gpt-6.1-sol • medium • ($0.119)
```

One status line, separated from the editor and its suggestions by a blank row, with model, thinking level, and estimated cumulative session cost aligned right. Unnamed sessions omit the name; models without reasoning omit the thinking level. The left side truncates on narrow terminals. Unknown context usage after compaction shows `?%`, not a misleading zero.

Uses Pi's current theme and native context estimates. Hiding usage counters does not disable usage tracking. Cost is Pi's estimate, not necessarily your subscription bill.

## Context budgets

Run `/context` to open Pi's native profile picker. It shows the current budget, each profile's effective capacity, and its compaction threshold. Use arrow keys and Enter to select; Escape cancels without changing settings. Budgets capped by the model limit are labeled explicitly.

Direct selection and tab completion still work:

```text
/context precise    64k
/context medium     128k
/context large      256k
/context xlarge     model maximum
```

Each command configures the **current model**, caps the budget at its actual maximum, enables Pi's native automatic compaction above 90% of the budget, and reloads. It preserves unrelated settings and saves the previous config as `settings.json.pi-rc.bak` in Pi's agent directory (including when `PI_CODING_AGENT_DIR` is set).

Settings updates use the same lock convention as Pi, through pinned `proper-lockfile@4.1.2`, to preserve changes from other sessions. UTF-8 settings files with a BOM are supported.

These are compaction budgets, not artificial changes to the model's capabilities. Pi checks thresholds at its normal safe boundaries; a large response or tool result can temporarily exceed the budget. Existing project-level compaction overrides can take precedence over user settings.

No profile is silently applied on install. Until a profile is selected, Pi's existing context and compaction settings remain unchanged. Profiles persist per model through native `compaction.modelOverrides`; no separate profile store or custom summarizer.

## Ponytail skill

Setup installs Ponytail independently through Pi's package manager. The unchanged upstream coding skill is paired with [our local rules](rules/ponytail.md): coding-only scope, native Pi invocation, and a short reproduce-first / behavior-testing policy. It favors the smallest complete change, existing platform features, and no unnecessary dependencies.

```text
/skill:ponytail            full (default)
/skill:ponytail lite       gentler guidance
/skill:ponytail ultra      also question unnecessary requirements
/skill:ponytail off        disable for this session
```

Pi advertises the skill for coding tasks and loads its instructions when relevant. Installation makes it available; it does not force activation in every session. Use `/skill:ponytail` to load it explicitly. Its rules apply only to coding tasks, even after activation; unrelated conversation uses normal behavior. Say `stop ponytail` or `normal mode` to turn it off.

Ponytail is selected instead of Caveman: both favor concise replies, but Ponytail also directly addresses unnecessary code and over-engineering. This is a fit-for-purpose choice, not a claim that one is universally better. Setup enables only the chosen skills, not the upstream extension or its hooks. The full upstream repository is installed separately.

Uses [DietrichGebert/ponytail](https://github.com/DietrichGebert/ponytail), under MIT. Our rules live in pi-rc, not the independently installed upstream file. See [sources](SOURCES.md) and the [retained MIT notice](licenses/ponytail-MIT.txt).

## Code review

Setup installs Ponytail Review independently, available on demand:

```text
/skill:ponytail-review
/skill:ponytail-review review the last commit
/skill:ponytail-review review extensions/footer.ts
```

The independently installed Ponytail Review skill is paired with [our local rules](rules/ponytail-review.md), adding explicit checks for missing requirements, unrequested additions, and documented project conventions. It checks connected code for correctness, security, concurrency, tests, performance, and unnecessary complexity, then reports evidence-based findings with file/line references. It proposes fixes but does not edit code or run an automatic review loop.

With no scope, it reviews uncommitted changes, or the last commit when the working tree is clean. Without Git history, specify files to review. Pi may load the skill when you ask for a review; it does not automatically review every coding task.

This is a review workflow for the current model, not an independent reviewer or a substitute for tests or a security audit. Its effectiveness has not been benchmarked.

Uses [DietrichGebert/ponytail](https://github.com/DietrichGebert/ponytail). See [sources](SOURCES.md) and the [retained MIT notice](licenses/ponytail-MIT.txt).

## AMA: clarification and requested grilling

```text
/skill:ama clarify this task before implementing
/skill:ama grill me on this plan
```

**AMA** is our own lightweight clarification skill. It checks available facts first, then asks about consequential ambiguity—not every routine implementation detail. Pi advertises it when relevant; use `/skill:ama` to load it explicitly. Skill loading and follow-through remain model-driven, not a hard enforcement gate.

**Deeper grilling is part of AMA**, not another skill. When explicitly requested, AMA reads the independently installed [Matt Pocock grilling workflow](https://github.com/mattpocock/skills), works through the requested plan's decision tree, and waits for confirmation before implementation. Our AMA rules override upstream's batched chat and subagent requirements with one question at a time, native dialogs, and available tools. Ordinary clarification does not silently become a deep interview. See [sources](SOURCES.md) and the [retained MIT notice](licenses/grilling-MIT.txt).

AMA uses the small `pi_rc_question` extension tool, backed by Pi's native `select` and `input` dialogs—not a custom TUI or MCP server. Normally each question offers:

1. A recommended choice with a short reason
2. An alternative
3. Another alternative
4. **Type your own** (always added automatically)

An extra alternative can appear when useful, making five choices including custom text. Genuinely binary decisions use two choices rather than filler. Select **Type your own** to open native text input. Escape or empty text input returns to the choices; Escape in the choice list cancels. Cancellation never accepts the recommendation. Questions are sequential, and AMA waits for each answer before asking dependent questions.

Native dialogs work in TUI and RPC clients that support extension UI. Without an interactive UI—or if the tool is disabled—AMA falls back to a question in chat and waits rather than inventing an answer. Explicit tool allowlists are left unchanged; if one excludes `pi_rc_question`, enable it yourself to use the dialogs. No new runtime dependency is needed: TypeBox is supplied by Pi.

**Answers enter session history. Never put passwords, API keys, or other secrets into these dialogs.** The tool asks questions only; it does not implement decisions or grant blanket approval for later actions.

## Browser control

Setup independently installs Microsoft's unchanged official **Playwright CLI skill** and its matching CLI package:

```text
/skill:playwright-cli
```

The separate `npm:@playwright/cli` Pi package supplies both the skill and executable. It runs through Pi's existing `bash` tool using Node and an absolute package-local path supplied by the setup; no global CLI, MCP server, or custom browser tool is needed. [Our browser rules](rules/playwright-cli.md) keep that invocation separate from upstream's examples.

Supports navigation, clicks, forms, tabs, snapshots, screenshots, console/network inspection, emulation, and Playwright traces. It is not a replacement for every Chrome DevTools feature, particularly Chrome-specific performance diagnostics.

Works on Windows, macOS, and supported Linux environments. **Browser binaries are not downloaded at package installation.** A compatible installed browser can be used; otherwise, browser downloads and any Linux system-library installation need explicit approval. The browser starts only when needed, uses a separate non-persistent profile by default, and does not attach to your personal browser automatically.

The upstream skill, references, and executable stay together in the independent package—not in pi-rc. Pi-specific invocation and browser safety rules live only in our local rule file. See [sources](SOURCES.md) and the [retained Apache-2.0 notice](licenses/playwright-cli-Apache-2.0.txt).

## Keeping our rules through upstream updates

```text
Pi-managed packages/   independent upstream originals, CLI, references and licenses
pi-rc/rules/          our separate integration and testing/review preferences
pi-rc/skills/ama/     our AMA skill, including requested deeper grilling
```

The four default entry points are `/skill:ponytail`, `/skill:ponytail-review`, `/skill:playwright-cli`, and `/skill:ama`. There is no separate Coding or Grill me skill. New package entries select only those upstream skills and disable upstream extensions and unrelated workflows; pre-existing filters remain yours.

At each session start, the setup uses Pi's native package manager to update only the selected sources. They are permanent packages shown by `pi list`, not pi-rc dependencies or temporary caches. Existing pins are respected. Failures warn and use installed files when available; `PI_OFFLINE=1` skips our network operations. First-time installation can take longer.

A small reference index tells the model to read our matching rule file before following an upstream skill, including explicit invocations. Rule bodies are loaded task-wise, not injected globally. This is instruction-based composition, not a hard enforcement layer. See [full update and standalone-use details](SOURCES.md).

Upstream updates do not replace our rules. A pi-rc package update still can; keep persistent personal edits in your own checkout/fork, not a managed installation.

## Scope

The footer, native-question, and small skill-setup extensions are installed, plus AMA, our local rules, and the existing settings-locking dependency. The setup independently installs the three selected upstream packages, giving four default skills (Ponytail, Ponytail Review, Playwright CLI, AMA). The only added tool is `pi_rc_question`; built-in tools and tool settings are left unchanged. No global instruction replacement, model pinning, themes, MCP server, or credentials. Other custom-footer extensions compete for the same footer slot; enable only one.

Remove pi-rc with `pi remove <the-source-you-installed>`, then `/reload`. Independent upstream packages remain; use `pi config` to select their original resources or `pi remove <source>` to uninstall them separately. Explicitly selected native compaction settings also remain; restore the backup or edit `compaction.modelOverrides` to undo them.

## Tests

Tested with Pi 1.9.1. For development, install the peer dependencies with `npm install --ignore-scripts`, then run `npm test` (Node.js 22.19+).

Unit tests use local source fixtures and do not download skills or browsers. To check the real independent CLI, set `PI_RC_BROWSER_CLI` to its absolute `playwright-cli.js` path. Also set `PI_RC_BROWSER_SMOKE=1` for the live browser test, with Chrome installed. It uses a temporary local HTML fixture and its own browser session; it does not download a browser.

## License

pi-rc's original code, local rules, and AMA skill are MIT; see [LICENSE](LICENSE). Retained third-party notices are in [licenses/](licenses/); see [sources and attribution](SOURCES.md). Independently installed originals carry their own current licenses.
