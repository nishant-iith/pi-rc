# Evaluation: signature and integrity verification for upstream skills

Status: evaluation only, no implementation. Related: #2 (pins and explicit updates), #5 (content scanning), #11 (this note).

## Question

Pinned refs stop a skill from changing under us, and a scanner looks at what the skill says. Can we also establish that a downloaded skill really came from its publisher, unmodified?

## What is already in place

- **Immutable refs.** The three defaults are pinned in `extensions/skills.ts` to the commit behind a reviewed release tag (Ponytail v5.4.0, Matt Pocock skills v1.3.2), and the npm source to an exact version (`@playwright/cli@0.1.26`). A moved branch or a re-published tag cannot silently change what a session loads.
- **Registry integrity for npm.** `@playwright/cli@0.1.26` publishes `dist.integrity` (sha512) and a SLSA provenance attestation (`https://slsa.dev/provenance/v1`) on the npm registry. That is publisher-bound provenance plus tamper detection for the tarball, verified by the registry, with no work from us.
- **Content inspection.** SkillSpector (#5) inspects what a skill actually contains, including bundled scripts. It answers "is this safe", which no signature can.

## What signing would add, and what it would cost

A signature binds an artifact to an identity: not "this file has not changed since I pinned it" (that is the pin) and not "this file is benign" (that is the scanner), but "this publisher produced it". For a Git source that means either signed commits checked against a trusted key set, or signed release artifacts. Git has no equivalent of npm's registry-attested provenance on clone; commit signing exists but verifying it requires a key policy per project.

The two Git upstreams publish no signed artifacts and no documented signing policy that I could find. Neither ships releases with signatures. So today a verification step would have three outcomes for our sources: verified (npm), unsigned (both Git packages), and unsupported. Adding machinery that reports "unsigned" for two of three defaults does not reduce risk; the pin already covers the change-detection it would report.

Reusing an existing tool rather than writing cryptography is the only sane route if this becomes necessary: [sigstore/model-transparency](https://github.com/sigstore/model-transparency) (Apache-2.0) covers signed ML artifacts, and cosign covers OCI and blob signatures. Both verify artifacts, not Git working trees, so applying them here would mean pinning to published release artifacts instead of commits, which the upstreams do not provide.

## Recommendation

Close as adequately covered: immutable pins for change detection, npm provenance where the publisher provides it, and content scanning for safety. Revisit only when an upstream publishes verifiable artifacts, and then reuse cosign or sigstore rather than writing a verifier.

If this is ever implemented, the issue's rules still apply: an explicitly required verification policy must not silently accept failure, unsigned and invalid must be different outcomes, and a scanner pass must never be treated as proof of provenance.

## What this note does not claim

I did not implement or test a verifier, and I did not audit the upstreams' release process beyond checking whether signed artifacts exist. Absence of published signatures is reported as what I found, not as a guarantee about how those projects build.
