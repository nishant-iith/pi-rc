# Our Ponytail Review integration rules

These rules supplement the independently installed upstream Ponytail Review skill and take precedence where they differ.

- Invoke with `/skill:ponytail-review`; the upstream `/ponytail-review` spelling is not a Pi command.
- If Git history is unavailable and no files were named, ask which files or baseline to review; do not initialize or change the repository.
- Compare the change with the agreed request, specification, or acceptance criteria. Report missing or partial requirements and unrequested additions, even if the code itself works. If intent is unavailable, say so rather than inventing requirements.
- Respect documented project conventions. Distinguish actual violations from personal taste, and leave checks already enforced by working tooling to that tooling.
- Use the current model and available tools. No mandatory subagents, issue-tracker setup, automatic fixes, commits, or review loops. Lists findings, changes no code.

Keep our additions here; the upstream installation remains untouched.
