# Changelog

## Unreleased

- Preserve code navigation results containing "nothing found" in source, paths or warnings; never treat a failed outline or member fallback as a successful no-match.
- Run package-content verification through the Windows command interpreter for `npm.cmd`, and cover the check on both Linux and Windows in CI.

## 0.1.2

- Preserve context figures before long path/session labels; shorten the meter bar when terminal space is limited.
- Use Pi's official question-example layout in TUI: numbered labels, separate muted reasons, and inline custom answers. Keep native select/input for RPC, without number prefixes; displayed navigation hints identify the actual keys.
- Guide concise question labels/reasons and avoid duplicate recommendation text; preserve cancellation, abort cleanup, and editor focus.
- Show native package-update progress and name unavailable upstream skills/references with recovery guidance, including first-time offline setup.
- List marked active context choices first so Enter preserves them, and avoid rewriting settings/backups or reloading unchanged profiles, including equivalent capped profiles.
- Combine startup failures, missing skills/executables, and recovery guidance into one warning while retaining per-source causes.

## 0.1.1

- Add a blank row above the single-line footer to separate it from editor suggestions.

## 0.1.0

Initial release.

- Single-line footer with working directory, session name, context meter, model, thinking level, and session cost.
- Native `/context` picker and direct selection for precise, medium, large, and xlarge budgets.
- Per-model native compaction above 90% of the selected budget, capped at the model's context limit.
- Shared Pi-compatible, lock-protected settings writes that preserve concurrent changes and accept UTF-8 BOM files.
- Independent permanent Pi packages for Ponytail, Ponytail Review, Playwright CLI, and AMA's upstream grilling reference; no bundled upstream skill copies or CLI dependency.
- Selected-source updates on session startup through Pi's package manager, respecting existing pins/filters and using installed files on failure or in offline mode.
- Four default skills: Ponytail (coding), Ponytail Review, Playwright CLI, and AMA. No separate Coding or Grill me entry.
- Separate task-wise local rules for coding scope, regression tests, request alignment, Pi invocation, and browser safety. Source updates leave those rules alone.
- Original on-demand AMA clarification skill with explicitly requested deeper grilling integrated into the same skill.
- Native question tool with recommended choices, alternatives, custom text, cancellation, and non-interactive fallback; no additional runtime dependency.
- Playwright skill, references, and executable stay together in the independent CLI package. Browser downloads remain separate and explicit.
- No default context profile, model selection, tool-allowlist changes, or unrelated package updates.
