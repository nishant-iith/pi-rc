# Evaluation: optional LSP integration for semantic navigation

Status: evaluation only, no implementation. Related: #1 (structural navigation), #7 (this note).

## Question

Would a language server make code navigation better enough to justify the weight? #1 proposes `ast-grep`-backed structural navigation; this note asks whether an existing package already covers both the structural and the semantic case.

## What exists

[`samfoy/pi-lsp-extension`](https://github.com/samfoy/pi-lsp-extension) is not a narrow LSP bridge. Its documented tools are:

- LSP-backed: `lsp_diagnostics` (one file or `"*"` for the workspace), `lsp_hover`, `lsp_definition`, `lsp_references`, `lsp_symbols` (file or workspace search), `lsp_rename` (preview only), `lsp_code_actions`, `lsp_completions`.
- Structural, no server: `code_overview` (directory tree, top-level symbols per key file, dependency manifests, via tree-sitter), `ast_search` (structural pattern matching), `code_rewrite` (dry-run by default).
- Operational: LSP servers start **lazily** on first use per language, with tree-sitter fallback when no server is running; read/write/edit are synced to the server; auto-diagnostics after a write or edit append up to ten error lines when a server is already running; shared daemons across sessions in supported workspaces.
- Install: `pi install npm:pi-lsp-extension` or from Git; MIT, 43 stars, last push 2026-09-24.

[`pi-lens`](https://pi.dev/packages/pi-lens) (npm 4.6.2, MIT, 114.2K downloads/month, 27.1 MB, 6 dependencies + 3 peers) is the broader bundle: LSP, linters, formatters, type-checking, structural analysis, declared as an extension and a skill.

## What this changes

Two claims in the earlier draft of this note were wrong and are corrected here:

1. **"A focused LSP bridge" understated the package.** `code_overview` and `ast_search` are structural navigation without any language server, which is most of what #1 proposed to build. The overlap is substantial, and anyone considering `code_nav` should weigh this package first.
2. **"An outline answers most navigation questions" was a hypothesis, not a finding.** No representative task measurement supports it, and the case where semantics plausibly win is exactly cross-file work in a typed language: a definition in another module, every caller of a method, a type error before the build runs.

## Recommendation

Do not add an LSP client or server management to pi-rc. Recommend `pi-lsp-extension` as the independent install for semantic navigation, and note that its structural tools already overlap #1.

The decision is a scope decision, not a measured superiority claim: pi-rc stays small, and the heavy lifting belongs in a package that can be installed and removed on its own. If #1 is revisited, the comparison to run is `code_nav` against this package's `code_overview` and `ast_search` on the same tasks, not against nothing.

## Not verified here

- Neither package was installed or executed for this note, so "documented capabilities" is exactly what it says. Compatibility with the Pi versions this repository targets is unverified; `pi-lsp-extension` was last pushed 2026-09-24.
- No correctness, latency, token or startup-cost comparison was run. Lazy startup reduces the startup objection but does not remove the runtime cost of a language server; that cost needs measurement, which belongs with #4.
- `pi-lens` declares a skill as well as an extension, so it can change agent behavior, not just add tools. Read it before installing.
