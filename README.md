# pi-rc

Dotfiles for Pi. A small native Pi package, not a harness fork or a configuration framework.

## Install

From npm:

```sh
pi install npm:pi-rc@latest
```

Alternatively, install the pinned GitHub release instead—do not install both:

```sh
pi install git:github.com/nishant-iith/pi-rc@v0.1.2
```

For local development, run from a checkout:

```sh
npm install --ignore-scripts --omit=peer
pi install .
```

Run `/reload` in an existing Pi session after installation. On the first online session, setup installs the selected upstream skills as separate permanent Pi packages at reviewed, pinned revisions. Later session starts resolve the installed copies without update requests; upgrading is explicit with `/pi-rc update` or `PI_RC_UPDATE=1`, and `PI_OFFLINE=1` keeps startup offline. See [skill sources and update behavior](SOURCES.md).

## Footer

```text
E:\ • Session Name • ██░░░░░░░░░░░░░░░░░░ 10% (64k)             gpt-6.1-sol • medium • ($0.119)
```

One status line, separated from the editor and its suggestions by a blank row, with model, thinking level, and estimated cumulative session cost aligned right. Unnamed sessions omit the name; models without reasoning omit the thinking level. The path/session name truncates first; on smaller terminals, the bar shrinks to preserve context figures when space allows. Unknown context usage after compaction shows `?%`, not a misleading zero.

Uses Pi's current theme and native context estimates. Hiding usage counters does not disable usage tracking. Cost is Pi's estimate, not necessarily your subscription bill.

## Context budgets

Run `/context` to open Pi's native profile picker. It shows the current budget, each profile's effective capacity, and its compaction threshold. Choices matching active settings are marked and listed first, so Enter keeps the active settings; capped profiles can be equivalent. Use arrow keys and Enter to select; Escape cancels without changing settings. Budgets capped by the model limit are labeled explicitly.

Direct selection and tab completion still work:

```text
/context precise    64k
/context medium     128k
/context large      256k
/context xlarge     model maximum
```

Changing a profile configures the **current model**, caps the budget at its actual maximum, enables Pi's native automatic compaction above 90% of the budget, and reloads. Reselecting active settings simply confirms them without rewriting settings/backups or reloading. It preserves unrelated settings and saves the previous config as `settings.json.pi-rc.bak` in Pi's agent directory (including when `PI_CODING_AGENT_DIR` is set).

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

AMA uses the small `pi_rc_question` extension tool. In TUI it follows [Pi's official question example](https://github.com/earendil-works/pi/blob/v1.9.1/packages/coding-agent/examples/extensions/question.ts): numbered labels, muted reasons beneath them, and Pi's inline editor for custom answers, using `ctx.ui.custom()` and the active theme/keybindings. This is an extension UI, not a built-in question tool or a separate terminal renderer. Normally each question offers:

- A recommended choice with a short reason
- An alternative
- Another alternative
- **Type your own** (always added automatically)

Keep labels to a few words and reasons to one short sentence; give essential context before the question, not a plan inside each choice. Recommendation marks are automatic. Follow the displayed navigation hints (arrow keys and Enter by default); numbers identify choices, not number-key shortcuts.

An extra alternative can appear when useful, making five choices including custom text. Genuinely binary decisions use two choices rather than filler. Select **Type your own** to edit an answer inside the same question. Escape or empty input returns to the choices; Escape in the choice list cancels. Cancellation never accepts the recommendation. Questions are sequential, and AMA waits for each answer before asking dependent questions.

RPC clients use Pi's native `select` and `input` dialogs instead; the inline TUI component is not sent over RPC. Without an interactive UI—or if the tool is disabled—AMA falls back to a question in chat and waits rather than inventing an answer. Explicit tool allowlists are left unchanged; if one excludes `pi_rc_question`, enable it yourself to use the dialogs. No new runtime dependency is needed: TypeBox is supplied by Pi.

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

## Code navigation

`code_nav` outlines a source file with the optional external [ast-grep](https://ast-grep.github.io/) binary, so a large file can be read by line range instead of in full.

```text
code_nav mode=outline path=src/main.ts
code_nav mode=symbol path=src/main.ts symbol=handleRequest detail=signatures
code_nav mode=imports path=src/main.ts
code_nav mode=exports path=src/main.ts detail=names
```

Modes map to `ast-grep outline --items` (structure, imports, exports) and detail levels to `--view` (names, signatures, digest, expanded). A symbol pattern is passed as a single argument, never through a shell, and an invalid pattern is rejected with a clear message. `--match` only covers top-level items, so when it reports nothing the extension retries with expanded output and keeps the member lines containing the name. Only a complete, successful no-match diagnostic counts as empty output; the words "nothing found" inside source, paths or warnings do not hide results or failures. That match is literal: no regular expression ever runs over file content, so a pathological pattern cannot stall the event loop. Output is capped at 120 lines or 8 KB with a hint to narrow the request; the hint is counted inside that budget, every failure path is capped the same way, and one 5-second deadline covers detection, the first run and the fallback. A probe that is killed by its own timeout is transient, not a verdict: a binary that answered slowly once is not recorded as missing or out of date, and the next navigation probes again. A capped result is still a successful result (a partial outline is useful); only a cancelled, timed-out or failed run comes back as a tool error. A second process never starts once that budget is spent, and a cancelled, timed-out or failed run comes back as a tool error, not as empty output or a false "nothing found".

**Windows.** `execFile` cannot run a `.cmd` or `.bat` shim, so on Windows the extension asks for `ast-grep.exe` and refuses a `.cmd`/`.bat` path with a message saying so. Point `PI_RC_AST_GREP` at a native executable. **Outstanding:** this is exercised with a mocked runner on a real Windows runner, never against an installed ast-grep. A real Windows smoke test has not been run, so the integration is experimental until one is.

**The binary is not installed for you.** Detection is lazy: nothing runs at startup, and the first navigation reports what is missing and how to install it. Detection shares that call's 5-second budget and its cancellation signal, so a cancelled or timed-out navigation does not wait on it. Without the binary the read guard stays off and nothing else changes. Install it yourself (`npm install -g @ast-grep/cli`, `cargo install ast-grep`, or a package manager) and restart Pi.

The read guard is **opt-in**: set `PI_RC_CODE_NAV_GUARD=1` to intercept `read` at all. It also activates only once a navigation has detected the binary, so it never intercepts the first large read in a session; that is deliberate, since the guard exists to point at a tool that is known to work. With it on, a `read` call is blocked only when the file is a supported source type above the size threshold and neither `offset` nor `limit` was given. It then asks for `code_nav` first and a targeted range; passing `offset` and `limit` is the explicit way to read a large file in full. The guard reads Pi's active tool set at interception and only blocks when that set actually offers `code_nav`, so a model that cannot navigate is never blocked, and a tool set that changes after startup is respected. It never blocks for unsupported file types or unreadable paths, and it stops blocking a file as soon as navigation fails on it, so a failed outline can never leave a read stuck. The default type list is the set ast-grep's outline covers here (`.java`, `.js`, `.jsx`, `.mjs`, `.cjs`, `.ts`, `.tsx`, `.mts`, `.cts`, `.go`, `.py`, `.rs`); anything else is left alone. The extension cannot verify outline support per language at runtime, so it fails open rather than guessing.

| Setting | Default | Meaning |
| --- | --- | --- |
| `PI_RC_AST_GREP` | `ast-grep`, `ast-grep.exe` on Windows | Binary or absolute path to use |
| `PI_RC_CODE_NAV_MAX_BYTES` | `24576` | Whole-file read threshold |
| `PI_RC_CODE_NAV_TYPES` | common source types | Comma-separated extensions the guard covers |
| `PI_RC_CODE_NAV_GUARD` | off | `1`, `true`, `yes` or `on` turns the read guard on |
| `PI_RC_CODE_NAV` | unset | `0`, `false` or `off` disables the guard even when `PI_RC_CODE_NAV_GUARD` is set; the tool keeps working |

## Build output

Recognised build and test output is condensed before it reaches the model, and the original stays reachable.

- Applies only to commands that are unambiguously a build or test run: Maven (`mvn`, `mvnw`), Vitest and Jest. A package manager's own output is not filtered, because `npm`, `pnpm` and `yarn` can run anything and cannot be classified safely.
- Runs only when the output is at least 800 bytes or 15 lines.
- The rule is subtractive. Only confidently recognised noise is removed: dependency download and progress lines, and blank lines. Everything else survives, including plugin context, warnings, error lines, `Caused by:` chains, multiline assertion diffs and code frames. Nothing is rebuilt from an allowlist.
- Stack frames are the one structured edit: runs of frames from JDK, Kotlin, Scala, Groovy or test-framework roots, and `node_modules` frames, collapse into `[N library frames omitted]`. A frame from any other package, including a framework the project may not own, is preserved.
- Maven success runs also append the count of warnings that appeared in the original output.
- If filtering would leave fewer than three lines, the result is returned untouched. A thin result means the surviving lines may not be the ones that matter, and an early error followed by download noise would otherwise be dropped.
- The original: Pi's own bash tool already saves the complete output when it truncates, and that path is reported rather than writing a second copy. When Pi did not truncate, the received output is written to a private per-process directory under the system temp directory, file mode `0600`, created exclusively so a repeated call id cannot overwrite an earlier log. When Pi truncated and could not save the original, the result says so instead of pretending the text is complete. Nothing deletes these files; clear them with your temp directory.
- **Filtering is opt-in:** set `PI_RC_BUILD_FILTER=1` in Pi's own environment before Pi starts. With the flag unset, Pi's output is passed through unchanged. The flag is opt-in because no comparative evidence against Pi's native handling or pi-rtk-optimizer has been gathered yet, so the default stays with Pi.
- `PI_RC_BUILD_RAW=1` disables filtering for the session even when the flag is set. It must be set in Pi's own environment before Pi starts, not on the command being filtered; `RAW=1` and `DEBUG=1` are also honoured for the same reason.

Exit status, cancellation and truncation metadata are untouched: only the text content is replaced, and only when the original is recoverable.

## Keeping our rules through upstream updates

```text
Pi-managed packages/   independent upstream originals, CLI, references and licenses
pi-rc/rules/          our separate integration and testing/review preferences
pi-rc/skills/ama/     our AMA skill, including requested deeper grilling
```

The four default entry points are `/skill:ponytail`, `/skill:ponytail-review`, `/skill:playwright-cli`, and `/skill:ama`. There is no separate Coding or Grill me skill. New package entries select only those upstream skills and disable upstream extensions and unrelated workflows; pre-existing filters remain yours.

Default sources are pinned: each Git package to a reviewed release commit, the npm package to an exact version. A normal session start installs a missing source and otherwise resolves the installed copies, with no update requests. `/pi-rc update` (or `PI_RC_UPDATE=1`) is the deliberate upgrade path: it touches only those three sources and reports each one as `old -> new`, or as `no update reported` with the configured ref and an explicit note that the installed copy was not verified. Raising a default means changing the pin in `extensions/skills.ts` after reviewing the upstream diff; a pin you set yourself is never rewritten. Pins apply to **fresh installs only**. If an earlier release already registered a source unpinned, pi-rc leaves that entry exactly as it is: it does not rewrite your settings, does not move an installed checkout, and does not claim a revision it has not verified. To move such an entry to the reviewed pin yourself: run `pi remove <the-unpinned-source>` and `/reload`, then restart Pi, which installs the missing pinned source and records it; `pi list` shows what is installed. Removing an entry also drops its resource filters, so if you had filters you want to keep, re-add them to the pinned entry with `pi config` rather than removing it. `/pi-rc update` reconciles the configured refs; it does not upgrade a pin. These are permanent packages shown by `pi list`, not pi-rc dependencies or temporary caches. Failures warn and use installed files when available; `PI_OFFLINE=1` skips our network operations. First-time installation can take longer. A temporary native widget shows the current package operation and clears afterward. Startup failures are combined into one warning with per-source causes, unavailable skills/references, whether installed copies remain usable, and one recovery action. Intentionally disabled skills are not reported as missing.

A small reference index tells the model to read our matching rule file before following an upstream skill, including explicit invocations. Rule bodies are loaded task-wise, not injected globally. This is instruction-based composition, not a hard enforcement layer. See [full update and standalone-use details](SOURCES.md).

Upstream updates do not replace our rules. A pi-rc package update still can; keep persistent personal edits in your own checkout/fork, not a managed installation.

## Scope

Contributions should preserve Pi's native behavior and demonstrate practical benefit with minimal complexity. See [CONTRIBUTING.md](CONTRIBUTING.md) for research, scope, testing and review guidelines.

The footer, native-question, and small skill-setup extensions are installed, plus AMA, our local rules, and the existing settings-locking dependency. The setup independently installs the three selected upstream packages, giving four default skills (Ponytail, Ponytail Review, Playwright CLI, AMA). Two tools are added: `pi_rc_question` and the optional `code_nav`, which needs the external ast-grep binary. Built-in tools and tool settings are left unchanged. No global instruction replacement, model pinning, themes, MCP server, or credentials. Other custom-footer extensions compete for the same footer slot; enable only one.

Remove pi-rc with `pi remove <the-source-you-installed>`, then `/reload`. Independent upstream packages remain; use `pi config` to select their original resources or `pi remove <source>` to uninstall them separately. Explicitly selected native compaction settings also remain; restore the backup or edit `compaction.modelOverrides` to undo them.

## Tests

Supported and tested: Pi 1.9.1 on Node.js 22.19 or newer, on Windows, macOS and Linux. For development, install the peer dependencies with `npm install --ignore-scripts`, then run `npm test`.

CI installs the three direct dependencies at those tested versions, which keeps the tested combination stable without committing a lockfile:

```sh
npm install --ignore-scripts --no-save @earendil-works/pi-coding-agent@1.9.1 @earendil-works/pi-tui@1.9.1 typebox@1.3.27
npm test
```

That pins the direct dependencies, not the transitive tree or the Node patch release; a lockfile would be needed for exact reproducibility, and this repository deliberately does not commit one. The workflow runs the suite on all three platforms, with macOS in its own job so a long runner queue cannot cancel the check before the tests start, and `node scripts/check-package.mjs` verifies on Linux and Windows that the packed package still contains every extension and skill the manifest declares. A separate, clearly labelled exploratory job runs the same tests against the latest Pi release: a failure there is visible but does not block a change, and either the fix or the supported version is updated afterwards. Ordinary CI downloads no browsers and no upstream skills, and the unit jobs use read-only permissions without credentials.

Unit tests use local source fixtures and do not download skills or browsers. To check the real independent CLI, set `PI_RC_BROWSER_CLI` to its absolute `playwright-cli.js` path. Also set `PI_RC_BROWSER_SMOKE=1` for the live browser test, with Chrome installed. It uses a temporary local HTML fixture and its own browser session; it does not download a browser.

## License

pi-rc's original code, local rules, and AMA skill are MIT; see [LICENSE](LICENSE). Retained third-party notices are in [licenses/](licenses/); see [sources and attribution](SOURCES.md). Independently installed originals carry their own current licenses.
