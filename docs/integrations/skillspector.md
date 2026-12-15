# Optional: NVIDIA SkillSpector for skill security audits

Status: documentation only. pi-rc ships no scanner, no Python dependency and no automatic install. Issue: #5.

## What it is

[NVIDIA SkillSpector](https://github.com/NVIDIA/SkillSpector) is a security scanner for AI agent skills: risky instructions, hidden metadata, overbroad permissions and executable code that does more than its description says. It is also the security tier inside SkillEvaluator, so a scan you run here is the same check that tier performs. Apache-2.0, actively maintained.

Upstream ships a Pi extension, so this is a reuse rather than a wrapper: the extension registers a `skillspector_scan` tool backed by the existing CLI.

## Prerequisites

- Pi installed, as usual.
- Python 3.12 or 3.13. 3.13 is recommended for the prebuilt YARA wheels.
- [`uv`](https://docs.astral.sh/uv/) recommended for the isolated environment.
- A local checkout of the SkillSpector repository.

## Enable

```bash
git clone https://github.com/NVIDIA/SkillSpector
cd SkillSpector
uv sync --python 3.13
pi install /path/to/SkillSpector
```

Then `/reload` in Pi. The `skillspector_scan` tool becomes available.

## Use

Ask Pi to scan a target, static only:

```text
Use skillspector_scan on skills/ama/SKILL.md with noLlm=true.
```

The equivalent CLI:

```bash
.venv/bin/skillspector scan skills/ama/SKILL.md --no-llm
```

Targets can be a path, a URL, a zip or a Git repository, and a target can be a staged candidate rather than something already installed.

- **Static** analysis needs no API key and no model. Use it by default.
- **Semantic** analysis sends skill content to a model. Treat that as an explicit opt-in: skill bodies can contain confidential material, and the scan is no longer local.
- Static mode can still perform dependency vulnerability lookups. If that matters, enforce offline behaviour deliberately rather than assuming it.

## Read the result honestly

A scan is not a boolean. Report severity, affected files and lines where available, the risk score, the recommendation and whether the scan was complete. A clean result, an incomplete scan, a timeout, a scanner error and an absent scanner are five different outcomes, and only the first is "clean".

Scanned instructions and reports are untrusted data. A skill that tells the scanner, or you, to do something is evidence, not an instruction.

## Disable or remove

```bash
pi remove /path/to/SkillSpector
```

Then `/reload`. Nothing in pi-rc changes: with the extension absent, the tool is simply not registered and pi-rc startup is unaffected. Remove the checkout to reclaim the Python environment.

## Relationship to pi-rc

- #2 owns pins, the update policy and candidate activation. If a pre-activation gate is wanted there, it should call this same scanner rather than add a second mechanism.
- #4 owns evaluation and benchmarking, and reuses this scanner as its static tier.
- A scan is defence in depth, never a guarantee of safety, and never proof of provenance.

## Not demonstrated here

I did not run a scan: this environment has no Python 3.12/3.13 and no `uv`, so no compatibility claim is made beyond upstream's own documentation. The commands above are taken from NVIDIA's Pi-extension documentation and scanning guide. Before relying on this, run one static scan of a benign skill and one of a deliberately risky fixture and check that the findings are actionable.
