## 1. Work Package and safety
- [x] 1.1 Bind the Owner-authorized Work Package to the exact project worktree and Authority SHA.
- [x] 1.2 Record fixed-device and no-remote-execution boundaries.
- [x] 1.3 Complete independent post-implementation review and resolve all actionable findings.

## 2. Recovery command implementation
- [x] 2.1 Harden Windows workstation scheduled-task action validation.
- [x] 2.2 Harden dedicated Windows node supervisor/watchdog validation and exact Agent process matching.
- [x] 2.3 Verify all four registered device commands and fail-closed behavior with deterministic positive and negative tests.

## 3. Control-center UI and health
- [x] 3.1 Add offline-only recovery action and modal.
- [x] 3.2 Add clipboard and manual-copy fallback.
- [x] 3.3 Preserve existing online Check and signed Reconnect behavior for the three original devices and the newly registered dedicated Windows node node.
- [x] 3.4 Require healthz + nonzero tool count + successful signed get_config for healthy status and final recovery verification.
- [x] 3.5 Escape all Agent-derived strings before HTML rendering; test malicious markup as inert text.

## 4. Verification and handoff
- [x] 4.1 Run focused unit tests and Node syntax checks (final regression: 38/38 tests).
- [x] 4.2 Parse-check ZSH and PowerShell recovery commands without executing them.
- [x] 4.3 Run isolated headless Chrome preview: one offline recovery action, three online reconnect actions, modal open, command visible, close and Escape work.
- [x] 4.4 Re-run all tests after review remediations and perform final diff/security review.
- [x] 4.5 Stop at READY_FOR_OWNER_UAT; do not deploy or restart devices.

## Review findings to close
- [x] R1 (P1): status must not report healthy on /healthz alone; require a successful signed get_config tool probe and nonzero tool count.
- [x] R2 (P2): escape Agent-provided version/platform strings before HTML interpolation.
- [x] R3 (P2): strengthen tests for the exact Windows process/task guard structure and negative cases.

## Evidence
- Initial implementation Run fa542432-0fb2-4f84-8136-7f20e8051bbc exited 0; 13 focused tests passed.
- Both generated Windows PowerShell commands passed ScriptBlock::Create parse-only on their respective Windows nodes; neither command was executed.
- Both generated macOS commands passed zsh -n without execution.
- Isolated headless Chrome preview passed: one offline recovery action, three online reconnect actions, modal opens, command is visible, close and Escape work.
- Independent review Run a2b5a164-1ed4-4b40-b8c4-1b5a782a5af6 found R1, R2, and R3 above. No production action or recovery command was executed.
- Remediation: 19 focused Node tests passed; all five requested Node syntax checks, both macOS zsh -n checks, and git diff --check passed. The status probe now requires health, a positive tool count, a successful signed tool call, and non-empty configuration; the dedicated Windows node retry repeats the full probe.
- Windows guard coverage compares exact generated PowerShell lines and ordering, including single-action validation, exact executable and arguments, exact process selection, ambiguity, and the zero-match stop guard. It is static coverage: PowerShell predicates were not executed or independently evaluated in that run.
- Final independent R1 review: Run `b3eb4d84-ecb2-4068-bd77-72a4d8e6a1a5`, actual Codex model `gpt-6.1-terra`, executor version `0.167.2`: `REVIEW_PASS`, no P0/P1/P2.
- Final implementation remediation: Run `4bf5b6bd-edff-48f9-9a93-d9fa34cbd6b0`, actual Codex model `gpt-6.1-terra`, executor version `0.167.2`: 38 tests passed. R2 final local regression passed 38/38 Node tests, Node syntax checks for the control-center server, browser app, all control-center modules, and device-router, and `git diff --check`.
- Both macOS recovery commands passed `zsh -n`. The generated YST and dedicated Windows node PowerShell commands each passed `[scriptblock]::Create` parse-only on their actual respective nodes, exit code 0; both temporary fixtures in `the private local scratch directory` were removed after the checks.
- Isolated headless Chrome automated preview on the current worktree used fixture APIs and no production endpoint: three online reconnect controls and one offline recovery action; Agent reachable but tool-not-ready label; all four reconnect buttons disabled while a mocked restart was pending, with offline recovery copy still available; mocked restart success only after authoritative full-ready status; and recovery modal open, visible command, close, and Escape behavior. An earlier isolated automated Chrome XSS preview verified malicious Agent version markup remained inert text and the injected `img` count remained zero. These previews are not production tests or human visual UAT.
- No recovery command was executed. No registered device was restarted, rebooted, queried for business/device state, or modified. The only Windows writes were the temporary parse-only fixtures described above. No production deployment, CI, PR, merge, push, or release occurred.
- Status: `READY_FOR_OWNER_UAT`. Human visual Owner UAT remains pending.

## R3 Owner UAT and R4 integration preflight
- [x] Owner explicitly accepted R3 visual UAT and stated PASS; this supersedes the earlier pending handoff while preserving its historical evidence.
- [x] R4A/R4B offline preflight: compare the isolated candidate against the old candidate, check the four-device behavior, run focused local tests and syntax checks, and review the new pull-request workflow. Stop if source changes are needed.
- [x] GPT independently verified remote main `2e5ef4693885dc1529e21eaac45496ed0dcd63a4`, target `feature/byl-remote-mcp-v1` at `7606f5417f1bacf69611e1f839406dc03f1cf008`, and remote R4 branch absent via `git ls-remote` in formal BYL DC OAuth on the gateway Mac on 2026-12-16 before and after preflight. Codex sandbox DNS failed and did not verify Authority.
- Preflight Run `c0f4988e-141f-4116-9d36-f532a4751a58`: R4A PASS, code parity, 38/38 tests; unrelated production edits isolated. GPT scoped that Codex run to preflight; the Owner authorized formal integration, CI and merge, not merely preflight.
- R4 delivery is separately bound in `docs/60_Operations/work-packages/BYL-DC-OFFLINE-RECOVERY-001-R4-DELIVERY.md`. The original no-push exclusion remains historical. GPT-orchestrated scoped commit, non-force push, Draft PR and exact-head CI are authorized; Ready for Review and actual merge require a separate exact-head Owner gate. Production release requires a separate Owner gate. R5 must preserve unrelated production edits.
- This Codex follow-up edits only the workflow and three evidence documents and runs local checks; it does not commit, push, create a PR, merge, probe production, restart, execute recovery commands or deploy.
