# Evaluation: project-scoped session search as an independent package

Status: evaluation only, no implementation. Issue: #9.

## Question

Pi stores sessions and resumes them. Would searching across them help enough to belong in pi-rc, and does the existing package actually scope a search to one project?

## What the package does

[`adobe/pi-session-search`](https://github.com/adobe/pi-session-search) (Apache-2.0, 12 stars, last push 2026-06-01) provides:

- `search_sessions`: substring or `/regex/flags` search across the session files under the sessions root, with optional filters for `cwd`, time range, role and tool calls. Returns `sessionFile`, `sessionId`, `sessionCwd`, timestamp, role and a snippet.
- `read_session`: reads a window around a hit, or from the start of a session, without resuming it.
- `/find-sessions`: the same search from the TUI.
- `PI_SESSION_SEARCH_ROOT` overrides the sessions directory (default `~/.pi/agent/sessions`); `PI_SESSION_SEARCH_MAX_BYTES` caps per-file size.

## Correction to the earlier draft

The earlier version of this note said the package "solves project-scoped retrieval". That was wrong. Reading its documentation:

- **Project scoping is a filter, not a boundary.** `cwd` is an optional substring filter on the query; with no filter, the search covers every session under the sessions root.
- `read_session` can open any session under that root, so a hit outside the current project can be pulled into context.
- Isolation is possible only by pointing `PI_SESSION_SEARCH_ROOT` at a narrower directory.

So the honest statement is: it provides local, read-only search with optional filtering. It does not enforce a project boundary, and once a hit is returned, that text enters the model's context as untrusted data that may contain secrets from another project.

## Recommendation

Document it as an independent install; add no code and no default dependency here. If pi-rc ever points at it, the note should say that the `cwd` filter is a convenience, not isolation, that only a sessions root pointing at one project is a boundary, and that cross-project hits are a disclosure risk, not a feature.

The scope-based reason for keeping it out stands on its own: pi-rc is a footer, a context-budget picker, a question tool and a skill setup, and session history is Pi's surface.

## Not verified here

- The package was not installed or executed, so current Pi compatibility is unverified; its last push predates the Pi versions this repository targets.
- Bounded excerpts, source references and retrieval quality were not measured. Any such measurement should use synthetic sessions, never personal transcripts.
