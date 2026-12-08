# Current User Maintenance V1 — R1 authorization contract candidate

Work Package: BYL-DC-CURRENT-USER-MAINTENANCE-V1
Authority base: 21edde5f9ec1243cce904df9271fcbf054f314a0
Owner scoped executor exception: 2026-12-07; GPT via formal BYL DC, no Claude dependency and no global governance change.
Target: PairDoll Windows only.

This change is a non-executable authorization contract and test candidate. It does not expose a maintenance MCP tool, start a listener, modify Windows permissions, enroll a user, start a browser, install software, change the existing Agent, or deploy a production release.

## Scope

- Three initial typed action IDs: status, browser diagnosis, browser repair.
- Distinct maintenance policy, request, release and terminal-receipt signing domains.
- Exact device, current user binding, interactive unlocked session, OAuth principal, action list and expiration; no command/path/URL fields.
- Short-lived request (60 seconds), bounded standing policy (90 days); locally owned policy only.
- Browser repair is restricted to the exact locally enrolled Chrome for Testing release digest, independent pre-enrolled release-signing key and complete package digest; no release approval by transport signer.
- Admission uses injected durable consume-once and audit adapters; false/missing adapters fail closed. Runtime still needs real durable storage, trusted user-session/lock detection and continuous consent checks.
- No arbitrary command execution, privilege change, copying user login/profile data, direct public directory execution or unreviewed download.
- Component update and rollback remain NOT IMPLEMENTED. The initial local policy pins a single browser release; future component update enrollment and independently reviewed release/rollback trust must not be treated as delivered.

## Required before release

1. Integrate exact typed OAuth/Agent route and protected current-user host with signed receipt and independently enrolled policy; default off, explicit allowlist; do not extend legacy general process rights. Preserve existing LocalService Agent behavior and other devices.
2. Implement bounded real actions, safe pre-staged package inspection/signature/digest verification, fixed isolated browser launch, atomic config switch with rollback, audit durability and continuous authorization; no unbounded network download in a 60-second admission.
3. Build reviewed, signed one-time installer; obtain real local consent for scoped maintenance only.
4. Verify actual PairDoll signed maintenance status/diagnosis/repair and independent browser launch; then nine-operation real isolated UAT and revoke/rollback evidence.
5. Exact-head independent review, CI, Owner release gate, live production readback.

No implementation or activation claims are made by tests of this pure contract. Never infer production authorization from an admission, receipt, test, or CI check.

## Local verification

16 new contract tests; full focused parity/agent/browser/maintenance/health regression: 259 passed, 0 failed on US Mac Node v26.7.0. Lockfile npm ci with lifecycle scripts disabled. Existing workflow includes the new test. CI not yet verified at candidate head.
