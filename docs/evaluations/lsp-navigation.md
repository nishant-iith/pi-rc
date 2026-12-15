# Evaluation: optional LSP integration for semantic navigation

Status: evaluation only, no implementation. Related: #1 (structural navigation), #7 (this note).

## Question

Would a language server make pi-rc's code navigation better enough to justify the weight? #1 already proposes `ast-grep`-backed structural navigation (`outline`, `symbol`, `imports`, `exports`) with no server process.

## What exists

| Candidate | What it is | Signals checked |
| --- | --- | --- |
| [samfoy/pi-lsp-extension](https://github.com/samfoy/pi-lsp-extension) | Pi extension exposing LSP diagnostics, hover, go-to-definition | MIT, 43 stars, last push 2026-09-24, not archived |
| [`pi-lens`](https://pi.dev/packages/pi-lens) | Real-time code feedback: LSP, linters, formatters, type-checking, structural analysis | npm `pi-lens` 4.6.2, MIT, published 2026-12-15, 114.2K downloads/month, 27.1 MB, 6 dependencies + 3 peers, declares an extension and a skill |

Pi itself has no built-in language server. The two candidates differ in scope: `pi-lsp-extension` is a focused LSP bridge, `pi-lens` is a broader feedback bundle whose LSP part is one feature among several.

## What would have to be true

An LSP pays for itself when the task needs semantics that syntax cannot give: a definition in another file, all callers of a method, a type error before running the build. Those are real questions in a codebase like this one, but they are not the common case. Most navigation is "which file, which function, which lines", which an outline answers without a server, a project index, or a language runtime.

Against that benefit: a server per language, startup and indexing cost, a process to supervise, and a second navigation surface competing with #1. That is the opposite of this repository's stated scope, which favours the smallest complete solution and no mandatory background services.

## Recommendation

Do not add an LSP client to pi-rc. Keep navigation structural (#1) and point at the independent packages instead: `pi-lens` for people who want continuous diagnostics and formatting, `pi-lsp-extension` for a minimal definition/reference bridge. Both install and remove without touching pi-rc.

Revisit this if structural navigation proves insufficient in practice. The trigger should be concrete: a task where the outline was available and the agent still had to read whole files to answer "who calls this".

## What this note does not claim

The issue asks for a measured comparison against vanilla Pi and against #1 on a representative Java or TypeScript task. I did not run that: it needs a repeatable task harness with identical model, settings and repository state, which is the benchmarking work in #4. Everything above is scope and metadata, not a performance result. No timing, token or tool-call numbers are claimed.

## Compatibility notes

- `pi-lens` declares a skill and an extension in its Pi manifest, so it can influence agent behavior, not only add a tool. Read it before installing, as its own package page warns.
- `pi-lsp-extension` was last pushed 2026-09-24, before the Pi versions this repository targets; verify it against the current extension API before relying on it.
- Neither package was installed or executed for this evaluation.
