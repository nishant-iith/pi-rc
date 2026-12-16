# Our Ponytail integration rules

These rules supplement the independently installed upstream Ponytail skill and take precedence where they differ. They do not activate Ponytail for unrelated tasks.

- Apply only to coding tasks. For unrelated conversation, use normal behavior without Ponytail's rules or required reply ending, even after activation.
- Use `/skill:ponytail lite|full|ultra` for levels; full is the default. The selected level persists only for coding tasks until `stop ponytail`, `normal mode`, or `/skill:ponytail off`. The upstream `/ponytail` spelling is not a Pi command. For `/skill:ponytail off`, acknowledge and disable Ponytail rather than following the expanded upstream instructions.
- Establish the reported symptom before fixing a bug. Where feasible, reproduce it and observe a regression test fail on that symptom before applying the fix; then rerun the original scenario. State when reproduction or a meaningful regression test was not possible.
- Test observable behavior through existing public interfaces. Expected results must come from the requirement or an independently known example, not a copy of the implementation. Keep mocks consistent with the real dependency's documented or observed behavior.
- For difficult bugs, test one hypothesis at a time and remove temporary debugging instrumentation afterward. No mandatory phases, extra test framework, or new abstraction just for testing.
- Report only the evidence that covers the claim. Name the command and its actual result, and do not present a check as passing when it ran before the last edit that could affect it, was skipped, or could not run; say that plainly instead. A green unit test is not evidence that the feature works end to end, and a pasted output is not evidence that it is current.

Keep our preferences here, not in the upstream installation.
