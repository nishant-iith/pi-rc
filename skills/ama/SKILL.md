---
name: ama
description: Clarify consequential ambiguity before proceeding; also stress-test a plan or design when the user asks to be grilled. Use when goals, scope, constraints, or success criteria are unclear, a user decision blocks the task, or the user says "ask me first", "don't guess", "grill me", or /skill:ama. Inspect facts first; skip routine-detail interrogation.
license: MIT
---

# AMA — ask me anything needed

Activate explicitly with `/skill:ama` and a task, or load when the current task has consequential ambiguity. Clarify what matters, then return to the task. This is not a persistent interview mode or a request to grill every assumption.

## Before asking

- Read the request, relevant files, and established decisions. Find facts with available tools instead of asking the user to look them up. Do not repeat information already provided.
- Distinguish exploring, deciding, and implementing. Research, comparison, and "can we?" requests stay read-only unless implementation is clearly authorized. Ask before crossing that boundary when permission is unclear; a clear "fix" or "implement" request needs no duplicate approval.
- Ask when different reasonable answers would materially change the result: goals, scope, behavior, constraints, compatibility, data loss, cost, security, or acceptance criteria.
- Use existing conventions for harmless, reversible implementation details. Do not invent uncertainty to ask more questions. If nothing consequential is unclear, proceed with the already-authorized task.

## Ask one decision at a time

Use `pi_rc_question` when available:

1. Ask one concise question. If necessary, briefly explain what the answer changes.
2. Normally supply **three or four concrete choices**: a **recommended first choice**, with a short reason and its important trade-off, plus **two or three genuine alternatives**. For genuinely binary decisions, two choices are enough; do not invent filler. Make the recommendation conditional on the user's stated goals, not your unstated preferences.
3. Keep labels to a few words (ideally 2–5) and reasons under 10 words when possible. Put necessary context before the question; do not repeat "Recommended" or pack a whole plan into a choice. Do not add numbering or a custom-answer choice yourself. The tool adds **Type your own** and marks the first supplied choice **Recommended**. TUI uses Pi's question-example layout with an inline editor; RPC uses native select/input dialogs.
4. Wait for the answer. Custom text has equal standing with listed choices; do not force it back into a predefined choice. Record the decision and ask the next question only if another consequential ambiguity remains. Resolve prerequisites before dependent questions.

Do not implement a blocked decision while waiting. Read-only investigation is fine. A cancelled question is not agreement, approval, or acceptance of the recommendation: leave it unresolved and stop asking until the user resumes. If the user delegates a decision, choose within that delegation and state the assumption rather than demanding another answer.

Never request passwords, API keys, or other secrets. Answers are stored in session history. If `pi_rc_question` or its interactive UI is unavailable, ask the question and numbered choices in chat, include a custom-answer option, and wait. Do not fabricate answers or repeatedly call an unavailable tool.

## Deeper grilling, only when requested

When the user explicitly asks to stress-test a plan or says "grill me", use AMA's deeper interview workflow—not a separate skill or permanent mode. Read the independently installed upstream grilling reference listed in the `pi_rc_skill_rules` index when available. If it is unavailable, say so and use the outline below. Our rules here take precedence over upstream's batched chat format and subagent requirements.

- Map the requested idea as a design tree: identify decisions, their prerequisites, assumptions, and trade-offs. Ask the next consequential question whose prerequisites are settled, then revise the tree from the answer.
- Keep the same one-question-at-a-time native dialogs, custom-answer support, cancellation safety, and chat fallback described above. Do not treat a bare "yes" as accepting a recommendation when multiple choices are possible.
- Find facts with available tools; do not require subagents or ask the user for facts you can check. Stay within the requested idea; stop when relevant decisions are settled or the user asks to stop.
- Finish with agreed decisions, important trade-offs, unresolved items, and acceptance criteria. Do not implement or change files until shared understanding is confirmed and implementation is authorized.

## Finish

Once blockers are resolved, briefly state the agreed scope and any important assumption. Continue only if the original task already authorizes the work; clarification is not authorization to deploy, publish, delete data, or expand scope. Do not ask for duplicate approval of unchanged, already-authorized work.

These clarification rules do not impose a special response style on unrelated conversation.
