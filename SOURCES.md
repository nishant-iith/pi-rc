# Independent skills and local rules

pi-rc installs these as **permanent, separate Pi packages**, not vendored files or temporary `-e` caches:

| Source (pinned) | Enabled by default |
| --- | --- |
| `git:github.com/DietrichGebert/ponytail@4b36f09c2754e7663f93afe1ee8b79b684e59356` (v5.4.0) | Ponytail and Ponytail Review skills only |
| `npm:@playwright/cli@0.1.26` | Playwright CLI skill; its matching executable and references stay in that package |
| `git:github.com/mattpocock/skills@d1478fcb140db0b93c0c8df17bcfd311844749d0` (v1.3.2) | No separate skill entry; AMA reads `skills/productivity/grilling/SKILL.md` when deeper grilling is requested |

Pi owns their installation locations. Use `pi list` to see them. They remain installed if pi-rc is removed, and can be used independently: `pi config` selects which original skills to enable. New entries disable third-party extensions, prompts, themes, and unrelated skills. Existing package pins and filters are preserved; already-enabled extras remain the user's choice.

## Pinned sources and explicit updates

The small `extensions/skills.ts` integration uses Pi's public package manager during resource discovery, on startup and session replacement (`/new`, resume, fork, and `/reload`). It installs missing selected sources, registers successful installs, and resolves the installed copies of those three package identities. It does not update Pi, pi-rc, or unrelated packages, and an ordinary startup makes no update request.

Each default is pinned: a Git source names the commit of a reviewed release tag, and the npm source names an exact version. A pin is what pi-rc *requests* for a fresh install; it is not a guarantee about what is installed. A pin does not freeze the transitive dependency tree, native Pi update skips exact npm versions, and pi-rc does not verify the installed content. So a session start is stable in intent rather than reproducible in the strong sense: an upstream prompt cannot change model behaviour through a source pi-rc installed at that revision, but confirming the installed revision is a manual check (`pi list`).

Upgrading is explicit. `/pi-rc update` runs one pass over those three sources, reporting the configured source, any change as `old -> new`, and a no-change result with both the configured ref and the ref pi-rc requests; `PI_RC_UPDATE=1` does the same during startup. It reconciles configured refs, it does not raise a pin: changing a default means editing the pin in `extensions/skills.ts` after reviewing the upstream diff. A ref or version you set yourself is never rewritten. Pins apply to fresh installs only. A source that an earlier release registered unpinned is left untouched: pi-rc never rewrites an existing entry and never moves an installed checkout on its own. Moving one is a documented manual step: `pi remove <source>`, `/reload`, then restart so the pinned source is installed and recorded. `/pi-rc update` reports each source as changed (`old -> new`), as `no update reported` with its configured ref and the installed copy explicitly unverified, as not configured, as not checked when the pass could not run at all, or as failed with a warning that an earlier target may already have moved and the installed copy needs checking.

Selected Git repositories are installed as whole repositories, but only the chosen skills are exposed. Newly added upstream workflows or extension files do not automatically activate under the default filters.

Our install/update calls skip package lifecycle scripts using a temporary manager override, not a saved setting or process-wide environment change. Browser binaries and system libraries still require separate approval. A normal Pi startup may itself repair a missing configured package before extensions run; that uses Pi's own installation behavior and trust model.

Concurrent pi-rc startup writers share a lock. Settings registration re-reads under Pi's settings lock and saves `settings.json.pi-rc-skills.bak` before atomic replacement; it does not overwrite the separate context-profile backup. An existing matching source is left unchanged, including its version and resource filters. A failed new install is not registered. Errors warn and use installed files when available; this relies on Pi's update behavior, not a custom rollback system. Startup waits for Pi's package operations; no background updater is left running. In TUI and RPC, a temporary native widget shows progress and clears after the package checks, including failures. Failures and missing upstream skills/references are combined into one recovery warning, preserving per-source causes and reporting installed-copy availability. A first offline run tells users to unset `PI_OFFLINE` and `/reload` when online. Intentionally disabled skills are respected, not reported as missing.

Set `PI_OFFLINE=1` to skip our install and update requests and use installed sources; `/pi-rc update` refuses to run offline. On a first offline run, sources that have never been installed cannot be made available; AMA still works. If an upstream layout or CLI interface changes incompatibly, the integration may need an adjustment. A pin is not a compatibility or security audit; review an upstream diff before raising one.

## Our rules are separate

- `rules/ponytail.md`: coding-only scope, Pi commands, reproduce-first debugging, symptom-based regression tests, independent expected results, and removal of temporary instrumentation.
- `rules/ponytail-review.md`: agreed intent, missing requirements, unrequested changes, project conventions, and report-only behavior.
- `rules/playwright-cli.md`: resolving the independently installed executable, browser isolation, approval boundaries, and untrusted page content.
- `skills/ama/SKILL.md`: our own clarification skill, with requested deeper grilling integrated into AMA.

A small `pi_rc_skill_rules` prompt section points the model to these local files before following a selected upstream skill. Rule bodies and upstream skill bodies are not forced into every request. Explicit `/skill:` commands use the same index. This is instruction-based composition, not an enforcement sandbox, and model adherence has not been benchmarked.

Upstream updates never edit these local files. A pi-rc package update can still replace pi-rc's own files: keep persistent personal changes in your checkout/fork, not inside a managed installation. Do not put credentials or private preferences in a shareable fork.

## Attribution

- [earendil-works/pi](https://github.com/earendil-works/pi): the TUI question layout is adapted from [`examples/extensions/question.ts` in Pi 1.9.1](https://github.com/earendil-works/pi/blob/v1.9.1/packages/coding-agent/examples/extensions/question.ts), MIT. Our tool retains its own answer/cancellation protocol, adds abort handling and editor focus, uses configured selection bindings, and keeps native RPC dialog fallback. The retained notice is in `licenses/pi-MIT.txt`.
- [DietrichGebert/ponytail](https://github.com/DietrichGebert/ponytail): Ponytail and Ponytail Review, MIT.
- [microsoft/playwright-cli](https://github.com/microsoft/playwright-cli): Playwright CLI skill and references, Apache-2.0.
- [mattpocock/skills](https://github.com/mattpocock/skills): grilling, MIT. The small testing/debugging and intent-review additions were informed by [diagnosing-bugs](https://github.com/mattpocock/skills/blob/26fa27ad68141638ee4bc87a99b37dbca79a13da/skills/engineering/diagnosing-bugs/SKILL.md), [tdd](https://github.com/mattpocock/skills/blob/26fa27ad68141638ee4bc87a99b37dbca79a13da/skills/engineering/tdd/SKILL.md), and [code-review](https://github.com/mattpocock/skills/blob/26fa27ad68141638ee4bc87a99b37dbca79a13da/skills/engineering/code-review/SKILL.md) at revision `26fa27ad68141638ee4bc87a99b37dbca79a13da`; those workflows are not enabled by this setup.

Retained notices from the earlier adaptations are in `licenses/`. Independently installed originals carry their own current licenses and revision/version information. pi-rc is not an official distribution of those projects.
