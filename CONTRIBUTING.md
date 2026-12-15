# Contributing to pi-rc

pi-rc is a small, opinionated native Pi package, not a harness fork or a configuration framework. The goal is to make development faster and more reliable without making Pi unnecessarily bigger. Bug reports, focused fixes and well-researched proposals are welcome.

## What belongs here?

- **Core:** small, demonstrably useful improvements that fit Pi's native APIs and preserve its tools, defaults and explicit user settings. Prefer upstream fixes for bugs in Pi itself.
- **Optional:** useful capabilities that are better maintained as independent packages. Prefer a documented, independently installable and removable integration that fails gracefully over a mandatory dependency.
- **Out of scope:** unnecessary tool replacements, custom frameworks, vendored upstream skills, forced workflows, background services, startup network traffic, global prompt bloat and unrelated UI changes. Keep upstream skills unchanged; local integration rules belong in separate, concise, task-scoped files.

Favor the smallest complete solution, not the largest collection of features. See the [README](README.md#scope) and [source and attribution notes](SOURCES.md).

## Research before building

For substantial changes, discuss the approach in the issue before investing in a large implementation.

1. Describe the concrete problem and show where native Pi or existing pi-rc behavior falls short.
2. Check the [Pi package catalog](https://pi.dev/packages), [Pi's source, documentation and examples](https://github.com/earendil-works/pi), and relevant GitHub repositories. Look beyond Pi: standalone developer tools and solutions for Claude Code, OpenCode, Codex, Aider and other agents may offer useful ideas.
3. Compare the simplest alternatives: native functionality, an independent package, a small adaptation, a new implementation, and leaving things unchanged. Link the most relevant candidates and explain the choice.
4. Inspect relevant source, tests, maintenance, compatibility, dependencies, licensing, security/privacy, offline behavior and performance. Catalog listings, popularity and upstream claims are not guarantees of quality or trust. Do not run unreviewed code just to evaluate it; retain required attribution when adapting code.

Keep research proportional to the change. Routine fixes and typos do not need a survey. Opening an issue or discussing an approach does not guarantee that it will be implemented or merged.

## Optimize for correct results

Optimize end-to-end time to a correct, verified solution, not token savings alone. For performance-related proposals, compare representative tasks against native Pi or the current pi-rc baseline with the same model, settings and inputs. Measure correctness first, then elapsed time, tool/model round trips, tokens and other relevant costs. Report limitations and failed runs; do not sacrifice necessary verification for speed or claim unmeasured gains.

## Submitting a change

- Keep the diff focused; avoid unrelated refactoring, UI changes and abstractions.
- Preserve existing behavior, settings, trust boundaries and offline operation. Explain any necessary compatibility, dependency, security or performance trade-offs.
- Add focused tests for behavior changes using existing tooling. For bugs, reproduce the symptom and verify the fix where practical. Document checks that could not be run.
- Update the relevant documentation and source/license attribution.
- Follow the [README test instructions](README.md#tests). Report the actual commands and outcomes in the PR.

## Review checklist

- Does the change solve a demonstrated problem within pi-rc's scope?
- Is there a simpler native or upstream alternative, including no change?
- Are correctness, compatibility, security and maintenance costs acceptable?
- Is the benefit supported by appropriate tests or measurements?
- Are the diff, dependencies and instructions as small as practical?

Reviewers should independently verify important claims and compare alternatives rather than relying only on the contributor's conclusions. A proposal may be deferred or declined even if the implementation works; effort already spent does not determine acceptance.

Thanks for helping keep pi-rc useful, reliable and small.
