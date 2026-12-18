---
schema: aicc-work-package/v1
id: BYL-DC-OFFLINE-RECOVERY-001
title: BYL Remote MCP Offline Local Recovery
status: READY_FOR_OWNER_UAT
authority_sha: 2e5ef4693885dc1529e21eaac45496ed0dcd63a4
openspec_change: byl-dc-offline-recovery-001
dependencies: []
previous_run_status: R1_R2_PASS
owner_authorization: AUTHORIZED_FOR_IMPLEMENTATION
authorization_scope:
  - Add a device-specific local recovery command action to the authenticated BYL Remote MCP control center.
  - Preserve existing online Check and signed Reconnect behavior.
  - Generate fixed, allowlisted recovery commands for the four registered BYL devices only.
  - Harden Windows scheduled-task validation and exact Agent process matching.
  - Require Gateway-origin health and signed get_config tool probe for final healthy status.
  - Escape Agent-derived display values before rendering them into HTML.
  - Validate command safety, UI behavior, syntax, and recovery-command unit tests.
  - Produce an isolated preview/build and evidence report without production deployment.
allowed_capabilities:
  - REPOSITORY_SCOPED_EDIT
  - CODEX_GOVERNED_IMPLEMENTATION
  - STANDARD_VALIDATION
  - INDEPENDENT_REVIEW
  - ISOLATED_PREVIEW
forbidden_capabilities:
  - ARBITRARY_SHELL_UI
  - REMOTE_COMMAND_EXECUTION
  - CREDENTIALS_OR_SECRETS_ACCESS
  - OAUTH_OR_IDENTITY_MUTATION
  - REGISTERED_DEVICE_RESTART
  - OS_REBOOT
  - PRODUCTION_SERVICE_RESTART
  - PRODUCTION_DEPLOY
  - PRODUCTION_DATA_WRITE
  - GIT_PUSH
  - GIT_MERGE
  - FORCE_PUSH
  - HUMAN_UAT_SELF_PASS
---

# BYL-DC-OFFLINE-RECOVERY-001

## Goal
Add a safe one-click copy flow for fixed local recovery commands when a registered BYL Remote MCP Agent is offline.

## Owner authorization and provider routing
The Owner explicitly authorized implementation in the ChatGPT conversation on 2026-12-15 and explicitly selected Codex CLI. Use the frozen AICC V3.5 Codex Run Contract as the governed execution runtime for this exact worktree. This is a narrow, Owner-directed provider selection for this Work Package, not a change to the global default provider policy.

## Owner-approved scope
- Add an offline recovery action to the existing authenticated /control/ device list.
- Show the device-specific shell, instructions, and fixed command in a modal.
- Copy the command on the Owner's click; keep a manual-copy fallback visible.
- Support the registered gateway Mac, remote Mac, Windows workstation Windows, and dedicated Windows node nodes.
- Preserve the existing online-only signed Agent restart action.
- Treat an Agent as healthy only when its health endpoint succeeds, its reported tool count is nonzero, and the signed get_config tool probe succeeds with a non-empty configuration.
- Escape all dynamic Agent-derived display values before rendering them into HTML.
- Keep the /mcp endpoint, OAuth, device identities, Gateway routing, and other devices' running processes unchanged.

## Recovery behavior
- gateway Mac: kickstart only the locally configured gateway Mac launchd unit and verify its local health endpoint.
- remote Mac: require its registered Tailscale IP, kickstart only the locally configured remote Mac launchd unit, and verify the local TCP listener.
- Windows workstation: validate the registered Tailscale IP and the installed watchdog task task; terminate only the exact BYL dc-agent.mjs child so the existing watchdog relaunches it.
- dedicated Windows node: validate the registered Tailscale IP and existing Supervisor/Watchdog tasks; terminate only its exact locally installed BYL agent child so the Supervisor relaunches it.
- After local recovery, the Owner refreshes /control/. Final healthy status requires the Gateway-origin health and signed get_config tool probe; a local listener alone is intermediate evidence.

## Security boundaries
- The web server never executes a local recovery command and never exposes a web terminal.
- Commands are fixed by device ID; no caller-supplied shell, path, PID, executable, URL, task name, or command fragment.
- No bearer token, password, private key, or secret-store value may appear in the command.
- No OS reboot, reinstall, credential reset, OAuth reset, or cross-device fallback.
- Missing Tailscale IP, task, plist, or agent files must fail closed with a visible prerequisite error.
- The recovery action is a local command-copy affordance only; it must never invoke the command remotely or restart any registered device as part of this work package.
- Agent-supplied strings must never be inserted into innerHTML without HTML escaping.

## Acceptance criteria
1. Offline registered devices show a local recovery action; online devices retain the existing Check and Reconnect actions.
2. One click opens the recovery panel and attempts to copy the exact fixed command; the command remains visible for manual copy.
3. Commands are device-specific and pass allowlist, credential-absence, and arbitrary-command-input tests.
4. YST and 007 PowerShell commands parse successfully without executing during validation.
5. macOS commands pass zsh syntax validation without executing during validation.
6. The control page reports an Agent healthy only when healthz succeeds, toolCount is greater than zero, and the signed get_config probe succeeds with a non-empty config.
7. The control page refresh after recovery verifies the Agent through the Gateway-origin health/tool probe; a local listener alone is not a final PASS.
8. Agent-derived version/platform values are escaped before HTML rendering; markup-like values display as text and cannot execute.
9. No production deployment or running-device restart is performed by this Work Package.

## Validation
- Node syntax checks for the control server, browser script, and recovery-command modules.
- Node tests for all four device commands, fail-closed Windows guards, health/tool readiness, and HTML escaping.
- PowerShell ScriptBlock parse-only checks on the Windows nodes; do not execute generated recovery commands.
- zsh -n checks for both macOS commands.
- Isolated headless browser preview of offline recovery modal, command display, close/Escape behavior, and online/offline action counts.
- Human visual UAT remains pending.

## R1/R2 completion evidence
- Final independent R1 review: Run `b3eb4d84-ecb2-4068-bd77-72a4d8e6a1a5`, actual Codex model `gpt-6.1-terra`, executor version `0.167.2`: `REVIEW_PASS`, with no P0, P1, or P2 findings.
- Final implementation remediation: Run `4bf5b6bd-edff-48f9-9a93-d9fa34cbd6b0`, actual Codex model `gpt-6.1-terra`, executor version `0.167.2`: 38 tests passed.
- R2 final local regression: 38/38 Node tests passed; Node syntax checks passed for the control-center server, browser app, all control-center modules, and device-router; `git diff --check` passed. Both macOS recovery commands passed `zsh -n`.
- The generated YST and dedicated Windows node PowerShell commands each passed `[scriptblock]::Create` parse-only on their actual respective nodes, exit code 0. Both temporary parse fixtures in `the private local scratch directory` were removed after the checks.
- An isolated headless Chrome automated preview on the current worktree used fixture APIs and no production endpoint. It verified three online reconnect controls and one offline recovery action; the Agent reachable but tool-not-ready label; all four reconnect buttons disabled during a mocked pending restart while offline recovery copy remained available; mocked restart success only after authoritative full-ready status; and the recovery modal, visible command, close, and Escape behavior. An earlier isolated automated Chrome XSS preview showed malicious Agent version markup as inert text with zero injected `img` elements. These previews are not production tests or human visual UAT.
- No recovery command was executed. No registered device was restarted, rebooted, queried for business/device state, or modified. The only Windows writes were the temporary parse-only fixtures described above. No production deployment, CI, PR, merge, push, or release occurred.
- Human visual Owner UAT remains pending. The handoff stops at `READY_FOR_OWNER_UAT`.

## Explicit exclusions
- No change to the active AICC project, global Codex configuration, Claude configuration, or global provider policy.
- No production deployment, PR creation, push, merge, release, or device restart.
- No claim of Human UAT PASS based on automated checks.

## R3 Owner UAT and R4 integration preflight
- The Owner explicitly accepted R3 visual UAT and stated PASS, with direction on 2026-12-16 to proceed with formal branch discrepancy integration, CI and merge. This is human Owner evidence, separate from the automated previews above.
- The Owner's “pass，按照建议执行下一步” answered the explicit request to authorize formal branch discrepancy integration, CI and merge before production release. GPT scoped the Codex run to offline integration preflight; the Owner did not revoke PR or CI authorization. Preflight Run `c0f4988e-141f-4116-9d36-f532a4751a58` recorded R4A PASS, code parity and 38/38 tests.
- GPT independently verified via `git ls-remote` in formal BYL DC OAuth on the gateway Mac on 2026-12-16, before and after that run: main `2e5ef4693885dc1529e21eaac45496ed0dcd63a4`, target `feature/byl-remote-mcp-v1` at `7606f5417f1bacf69611e1f839406dc03f1cf008`, and remote R4 branch absent. The Codex sandbox DNS failure was separate; it was not a successful sandbox authority check.
- The original implementation exclusions above, including no Git push, remain historical scope. The separate [R4 delivery Work Package](BYL-DC-OFFLINE-RECOVERY-001-R4-DELIVERY.md) binds the delivery authorization. GPT may orchestrate scoped commit, non-force push, Draft PR and exact-head CI; Ready for Review and actual merge require a separate Owner gate bound to the reviewed exact head. Production release requires its own separate Owner gate.
- Current R4 follow-up permits only the workflow and three evidence documents to be edited, plus local validation. No production probes, service access, secrets, recovery command execution, restart, deployment or Git writes are authorized in this Codex run.
- Other modified production health-monitor and mcp-endpoint files and untracked GUI modules are outside this PR and must remain untouched; R5 must preserve them.
