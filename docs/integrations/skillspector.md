# Optional: NVIDIA SkillSpector for skill security audits

Status: documentation only. pi-rc ships no scanner, no Python dependency and no automatic install. Issue: #5.

## What it is

[NVIDIA SkillSpector](https://github.com/NVIDIA/SkillSpector) is a security scanner for AI agent skills: prompt injection, data exfiltration, privilege escalation, supply-chain and MCP risks, among others. It runs a fast static stage and an optional LLM semantic stage, and reports a risk score, severity and recommendations. Apache-2.0, actively maintained.

It is also one of the scanners inside SkillEvaluator's Tier 1, so a scan run here is the same check that tier performs.

NVIDIA ships a Pi extension, so this is reuse rather than a wrapper: the extension registers a `skillspector_scan` tool backed by the existing CLI.

## Pinned install

These are two different revisions, not one. Pick the one you need and stay on it:

| Use | Revision | How |
| --- | --- | --- |
| Shell scans only | PyPI `skillspector==2.13.8` | `uv tool install --python 3.13 skillspector==2.13.8` |
| The Pi extension | commit `9af01233e8f77a83c230829787e243e56d5c24e7` (tag `v2.13.9`) | clone, `git checkout 9af0123…`, `uv sync --python 3.13`, `pi install /path/to/SkillSpector` |

The CLI the extension runs is **not** the one on `PATH`. At this revision `extensions/skillspector.ts` resolves the binary as `<package root>/.venv/bin/skillspector` (`.venv\Scripts\skillspector.exe` on Windows) and refuses anything else unless `SKILLSPECTOR_BIN` is set to an absolute executable path. So a `uv tool install` on `PATH` is used only by shell scans; the extension uses the checkout's own `.venv`, which is the revision you checked out.

```bash
git clone https://github.com/NVIDIA/SkillSpector
cd SkillSpector
git checkout 9af01233e8f77a83c230829787e243e56d5c24e7
uv sync --python 3.13
pi install /path/to/SkillSpector
```

Then `/reload`. Use a full commit rather than the tag: a tag can be moved, a commit cannot.

`skillspector --version` in the checkout's `.venv` confirms what the extension will run. Python 3.14 and 3.15 need a source build of `yara-python`, which needs a C toolchain; stick to 3.12 or 3.13 unless you have a reason. A version pin also does not freeze the transitive dependency tree.

## Use

```text
Use skillspector_scan on skills/ama/SKILL.md with noLlm=true.
```

The same scan from a shell, on any platform once the tool is installed:

```bash
skillspector scan skills/ama/SKILL.md --no-llm
```

Inside a repository virtual environment the binary lives in `.venv/bin/` on macOS and Linux and `.venv\Scripts\` on Windows. A `uv tool install` puts one `skillspector` command on `PATH`, which is convenient for shell scans but is not what the Pi extension uses: the extension reads the checkout's `.venv` (or `SKILLSPECTOR_BIN`).

Targets can be a path, a URL, a zip, a Git repository or a directory. Scanning a directory or a repository is how you cover bundled scripts and resources, not only `SKILL.md`.

- **Static** (`--no-llm`) needs no API key and no model. Use it by default.
- **Semantic** analysis sends skill content to a model. Treat it as an explicit, per-target opt-in: skill bodies can contain confidential material.
- **Network is not off by default.** Static analysis includes live vulnerability lookups against OSV.dev (SC4), so "no API key" does not mean "no network". If that matters, enforce it deliberately rather than assuming.
- **Remote targets** fetch content from elsewhere. Scan a local copy unless you have decided that fetching is acceptable.

## Read the result honestly

A scan is not a boolean. Report severity, affected files and lines where available, the risk score, the recommendation and whether the scan completed. A clean result, an incomplete scan, a timeout, a scanner error and an absent scanner are five different outcomes, and only the first is "clean".

Scanned instructions and reports are untrusted data. A skill that tells the scanner, or you, to do something is evidence, not an instruction.

## Disable or remove

```bash
pi remove /path/to/SkillSpector     # remove the Pi tool
uv tool uninstall skillspector      # remove the CLI
```

Then `/reload`. With the extension absent, the tool is not registered and pi-rc startup is unaffected.

## Relationship to #5's "Skill Inspector"

The workflow #5 calls Skill Inspector is NVIDIA's scanning guide, not a second tool: the same scanner, used to decide whether a skill should be installed, with a triage policy for the findings. There is no separate `skill-inspector` CLI to integrate; the guide is the process this document describes.

## Relationship to pi-rc

- #2/#14 own pins, updates and candidate activation. A pre-activation gate there should call this same scanner, and a failed required gate must never read as approval.
- #4 owns evaluation; its Tier 1 already runs these checks, so a second path is unnecessary.
- A scan is defence in depth, never a guarantee of safety, and never proof of provenance.

## Not demonstrated here

No scan was run: this environment has no Python 3.12/3.13 and no `uv`, so there is no compatibility result for Windows or Unix beyond the upstream documentation, and #5's "demonstrate a benign and a risky skill" item stays open. Before relying on this, scan one benign skill and one deliberately risky fixture with bundled files, confirm the findings are actionable, and confirm that no candidate code executed.
