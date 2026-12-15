# Evaluation: NVIDIA SkillEvaluator for skill validation and benchmarks

Status: evaluation only. No dependency, no automatic model calls, no CI job added. Related: #2 (pins), #5 (scanner), #4 (this note).

## What it is

[SkillEvaluator](https://github.com/NVIDIA/SkillEvaluator) is a multi-tier framework for evaluating agent skills, published on PyPI as `skillevaluator` (current release 1.4.0, Apache-2.0 ecosystem). The tiers matter because they cost very different things:

| Tier | What it does | Cost |
| --- | --- | --- |
| Static | Quality checks, security scan (the SkillSpector checks from #5), overlap between skills | Local, no model, no API key |
| Synthetic | Generates test data for a skill | Local, no model |
| Live | Runs the same task with and without the skill on a real agent, then compares | Model calls, real money, needs credentials |

## What is worth using now

The static tier, and it is already reachable: #5 documents installing NVIDIA's Pi extension for the same scanner, so running it through SkillEvaluator as well would be a second path to one check. That is exactly what #2 and #5 ask to avoid.

The genuinely new capability is the live tier: an A/B run that answers "did this skill help". That is worth having, and it is also the part that must never run by itself.

## Why no workflow in this change

- The issue forbids automatic paid model calls and requires opt-in, least-privilege, timeouts and protected credentials. A workflow that runs the live tier on every push violates that.
- The deterministic part is already covered by the scanner integration in #5, so adding a second pipeline here would duplicate it.
- I could not verify SkillEvaluator's current CLI surface against the pinned 1.4.0 release from this environment, and a workflow built on a guessed command line would be worse than none.

So the honest state is: documented, not automated. A pinned, `workflow_dispatch`-only job can be added once the CLI is verified against that release, with no secrets in the default path, a hard timeout and sanitized artifacts.

## If a live evaluation is run

What makes the result trustworthy, in the order the issue asks for it:

1. Correctness first: task success and the project's own tests, not a rubric score.
2. Identical model, provider, reasoning level, Pi version, task snapshot, tool permissions and budget between the with-skill and without-skill runs.
3. Repeated runs, with variance reported, not a single lucky pass.
4. Record the evaluator version, the skill revision (the pin from #2) and the raw numbers: tool calls, tokens including cached tokens where available, latency, cost.
5. Report failures and limitations. Do not gate a change on a noisy score until the noise is understood.

## What this note does not claim

No benchmark was run and no speedup, token saving or quality gain is claimed. The tiers and their costs come from the upstream documentation; the release number is the current PyPI version. Any live comparison is a separate, explicitly funded task.
