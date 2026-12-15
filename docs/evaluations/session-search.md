# Evaluation: project-scoped session search as an independent package

Status: evaluation only, no implementation. Issue: #9.

## Question

Pi already stores sessions and resumes them. Would searching across them help enough to belong in pi-rc?

## What exists

- Native Pi: sessions are stored on disk and can be resumed, forked and listed; a session is opened as a whole rather than searched by content.
- [adobe/pi-session-search](https://github.com/adobe/pi-session-search): "A pi-coding-agent extension that lets the LLM (and you) search prior pi sessions on disk without resuming them". Apache-2.0, 12 stars, last push 2026-06-01, not archived.

## Assessment

The capability is genuinely different from resume: it answers "where did we decide this" without loading an entire conversation back into context. That is useful and it is also not core to what pi-rc is for. pi-rc is a footer, a context-budget picker, a question tool and a skill setup; session history is Pi's own surface, and a memory engine inside a dotfiles package would be the wrong home for it.

Risks worth stating before anyone installs it:

- Transcripts are untrusted data. They contain whatever was pasted into a session, including secrets, and any search result re-enters the model's context as text.
- Cross-project search is a disclosure boundary. Searching one repository's history from another can surface unrelated work.
- The package's last push is 2026-06-01, so its extension API usage predates the Pi versions this repository targets. Verify it before depending on it.

## Recommendation

Document it as an independent install, add no code and no default dependency here. If pi-rc ever needs to point at it, one line in the README is enough; there is nothing for this repository to maintain.

The issue's acceptance path allows exactly this: "Close if the external package already solves the need." It does, subject to the compatibility check above.

## What this note does not claim

I did not run a retrieval-quality or cost comparison on synthetic sessions, and I did not install the extension. No token, latency or accuracy figures are claimed. If the decision needs that evidence, it belongs with the benchmarking work in #4 rather than here.
