# Evaluation: NVIDIA SkillEvaluator for skill validation and benchmarks

Status: evaluation only. No dependency, no automatic model calls, no CI job added. Related: #2/#14 (pins), #5 (scanner), #4 (this note).

## What it is

[SkillEvaluator](https://github.com/NVIDIA/SkillEvaluator) checks agent skills and measures a skill's effect on task results. PyPI package `skillevaluator`, reviewed release tag `v1.4.0` (`38ff45ea…`). Apache-2.0, actively maintained, with reusable CI templates.

### Tiers, as documented upstream

| Tier | What it runs | Cost |
| --- | --- | --- |
| Tier 1 | Validation: quality, schema, version, PII, license, Unicode and script linting, Harness Check, plus security and code integrity via SkillSpector, Gitleaks, Bandit and optional Semgrep, plus an opt-in dependency/CVE audit | Mostly local; `--llm` adds model checks |
| Tier 2 | Semantic deduplication and overlap between skills | May need an embedding provider, which is a network and cost dependency |
| Tier 3 | Live agent evaluation: run tasks with and without the skill | Model calls, Docker by default, real money |

An earlier draft of this note described Tier 1 as a single "static" tier and called the first two tiers "local and free". Both were wrong: Tier 1 is a set of eleven checks with several scanners, and Tier 2 can need a provider.

## Reproducible minimal path

The working command is documented upstream and is what a first evaluation should use:

```bash
python -m pip install "skillevaluator==1.4.0"
skillevaluator doctor --tier 1
skillevaluator validate path/to/skill --tiers 1
```

The base install is the smallest Tier 1 install: `pyproject.toml` at that release carries the Tier 1 scanners as ordinary dependencies and keeps the LLM stack, Tier 2 and Tier 3 behind the `llm`, `tier2` and `tier3` extras. `[all]` is not needed for Tier 1 and pulls the whole LLM stack.

An exact version, not a lower bound: `>=1.4.0` would float, and even a tag does not freeze the transitive tree. For a commit-pinned install, `python -m pip install "skillevaluator @ git+https://github.com/NVIDIA/SkillEvaluator@38ff45ea3e78c87f7f55db996a69ad239ee9cc88"`.

`doctor --tier 1` probes each Tier 1 scanner and reports which are missing before `validate` runs, so an absent scanner shows up as an incomplete check rather than as a pass. `--tiers 1,2` adds deduplication; dropping `--tiers` runs all three, and Tier 3 needs a model key and Docker.

Not verified here: whether Tier 3 has a native Pi adapter. The release documents a harness/agent layer and Docker by default; I did not confirm that any adapter targets Pi, so a live run against Pi must not be assumed to work.

## CI: reuse the templates, do not hand-write a pipeline

NVIDIA publishes reusable CI templates for this (`ci/templates` in the repository, documented under repository integration), including a Tier 1-only setup that needs no model key. That is the right starting point for #4's workflow requirement, and it is the reason this change adds no workflow of its own: a hand-written job would duplicate a maintained one, and I have not verified the template's current inputs.

What any workflow here must still respect, from the issue: opt-in, least privilege, timeouts, no secrets exposed to PR or skill code, sanitized artifacts, and no automatic paid calls.

## If a live evaluation is run

What makes the result trustworthy, in the order the issue asks for it:

1. Correctness first: task success and the project's own tests, not a rubric score.
2. Identical model, provider, reasoning level, Pi version, task snapshot, tool permissions and budget between with-skill and without-skill runs.
3. Repeated runs with variance reported, not a single pass.
4. Record the evaluator version and the skill revision (the pin from #2), plus raw numbers: tool calls, tokens including cached tokens where available, latency and cost.
5. Report failures and limitations, and do not gate a change on a noisy score before the noise is understood.

## What this note does not claim

No benchmark was run and no speedup, token saving or quality gain is claimed. The tier descriptions come from the upstream README and its Tier 1 reference; the release tag and PyPI package are verified, the CLI was not executed here. #4 stays open until a working minimal evaluation runs and a comparison against vanilla Pi and current pi-rc is done.
