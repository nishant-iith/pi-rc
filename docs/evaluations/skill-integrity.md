# Evaluation: signature and integrity verification for upstream skills

Status: evaluation only, no implementation. Related: #2 and #14 (pins and updates), #5 (content scanning), #11 (this note).

## Question

Pinned refs stop a skill from changing under us, and a scanner looks at what the skill says. Can we also establish that a downloaded skill really came from its publisher, unmodified?

## What is actually in place today

- **Configured refs.** `extensions/skills.ts` names a commit for each Git source (Ponytail v5.4.0 `4b36f09c…`, Matt Pocock skills v1.3.2 `d1478fcb…`) and an exact version for the npm source (`@playwright/cli@0.1.26`). These are the values pi-rc asks for.
- **What that does not prove.** #14 is still open and its migration does not yet guarantee that the installed checkout matches the configured ref. Treat a configured pin as intent, not as an enforced state, until that lands and is verified.
- **npm.** The registry publishes `dist.integrity` (sha512) for `@playwright/cli@0.1.26` and a SLSA provenance attestation. Two separate facts follow: the registry checks the tarball's integrity on install, and an attestation is *published*. Neither means pi-rc verified anything. Verification would be a separate step, and the command the npm provenance documentation names is `npm audit signatures`. pi-rc does not run it, and no other verification command is documented here because none was executed.
- **Content scanning.** SkillSpector (#5) inspects what a skill contains. It detects risky patterns; it cannot establish that a skill is safe, and it says nothing about who published it.

## What signing would add, and why it is not in scope now

A signature binds an artifact to an identity. That is different from a pin ("unchanged since I chose it") and from a scan ("nothing recognisable as dangerous"). For a Git source, verifying means either signed commits checked against a per-project trusted-key policy, or signed release artifacts. Neither Git upstream publishes signed artifacts or a signing policy that I could find, so a verifier here would return one of five outcomes per source, and only one of them is useful:

| Outcome | Meaning |
| --- | --- |
| No signature found | The upstream publishes nothing to verify against |
| Unsigned | An artifact exists and carries no signature |
| Unsupported | The source format cannot carry a signature in the way the tool expects |
| Invalid | A signature exists and does not verify |
| Verified | A signature verifies against a trusted identity |

Today: npm would be "published attestation, not verified by us", both Git sources would be "no signature found". Reporting "no signature found" for two of three defaults reduces no risk that the pin does not already address, and it risks implying the opposite.

If an upstream ever publishes verifiable artifacts, reuse [cosign](https://github.com/sigstore/cosign) or [sigstore/model-transparency](https://github.com/sigstore/model-transparency) (Apache-2.0, actively maintained) rather than writing a verifier. Keep the issue's rules: unsigned and invalid must stay distinct outcomes, an explicitly required policy must not silently accept failure, and a scanner pass is never proof of provenance.

## Recommendation

Keep #11 open until #14's enforcement question is settled, then decide on scope. Do not build a verifier. The residual risk to state plainly: pi-rc names the revision it reviewed, but until #14's enforcement lands it cannot show that the installed copy matches it, cannot prove publisher identity, and does not verify even the npm attestation it knows exists. What it can do today is inspect content (#5).

## Not verified here

I did not implement or test a verifier, did not run `npm audit signatures`, and did not audit how either upstream builds or publishes. "No signature found" is what I observed, not a guarantee about their process.
