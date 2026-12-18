# BYL-DC-OFFLINE-RECOVERY-001-R4-DELIVERY

## Authorization and binding

The Owner's “pass，按照建议执行下一步” responded to the explicit request for formal branch discrepancy integration, CI and merge before production release. This authorizes R4A–R4B delivery. GPT limited Codex Run `c0f4988e-141f-4116-9d36-f532a4751a58` to preflight; that limitation was not an Owner revocation of PR or CI authorization. R3 human Owner UAT is PASS; R4A preflight is PASS, with code parity and 38/38 tests. Unrelated production edits were isolated.

- Authority: `refs/heads/main` at `2e5ef4693885dc1529e21eaac45496ed0dcd63a4`.
- Target: `refs/heads/feature/byl-remote-mcp-v1` at `7606f5417f1bacf69611e1f839406dc03f1cf008`.
- Delivery branch: `feature/byl-dc-offline-recovery-r4`; isolated worktree identifier `byl-dc-offline-recovery-r4`, starting HEAD equal to the target SHA above.
- GPT independently checked these remote refs via `git ls-remote` in formal BYL DC OAuth on the US Mac mini on 2026-12-16 before and after preflight; the remote R4 branch was absent. Codex sandbox DNS failed; that failure is distinct from the successful external check. Revalidate the applicable refs before delivery; unknown or changed Authority fails closed.

## Scoped delivery files

- `.github/workflows/byl-dc-offline-recovery.yml`
- `docs/30_BYL_Remote_MCP/BYL-REMOTE-MCP-V1-CONTRACT.md`
- `docs/60_Operations/work-packages/BYL-DC-OFFLINE-RECOVERY-001.md`
- `docs/60_Operations/work-packages/BYL-DC-OFFLINE-RECOVERY-001-R4-DELIVERY.md`
- `openspec/changes/byl-dc-offline-recovery-001/proposal.md`
- `openspec/changes/byl-dc-offline-recovery-001/design.md`
- `openspec/changes/byl-dc-offline-recovery-001/tasks.md`
- `openspec/changes/byl-dc-offline-recovery-001/specs/offline-recovery/spec.md`
- `scripts/byl-remote-mcp/control-center.mjs`
- `scripts/byl-remote-mcp/control-center/app.js`
- `scripts/byl-remote-mcp/control-center/index.html`
- `scripts/byl-remote-mcp/control-center/styles.css`
- `scripts/byl-remote-mcp/control-center/agent-readiness.mjs` and `agent-readiness.test.mjs`
- `scripts/byl-remote-mcp/control-center/escape-html.mjs` and `escape-html.test.mjs`
- `scripts/byl-remote-mcp/control-center/recovery-command.mjs` and `recovery-command.test.mjs`
- `scripts/byl-remote-mcp/control-center/request-timeout.mjs` and `request-timeout.test.mjs`
- `scripts/byl-remote-mcp/control-center/restart-gate.mjs` and `restart-gate.test.mjs`
- `scripts/byl-remote-mcp/control-center/restart-readiness.test.mjs`
- `scripts/byl-remote-mcp/control-center/ui-state.mjs` and `ui-state.test.mjs`

## Delivery gates

GPT may orchestrate a scoped Git commit, non-force push of the delivery branch, Draft PR targeting the bound target branch, and CI on the exact reviewed PR head. Verify the target ref separately and fail closed on drift. The original implementation Work Package's no-push exclusion remains its historical scope; this record is the separate delivery authorization.

Because this is material DC control functionality, Ready for Review and actual merge each remain subject to the canonical exact-head Owner gate. Production release requires a separate Owner gate. No production deployment, production probes, secrets access, remote commands, device restart, force push, or automatic conflict resolution is authorized here. Preserve unrelated production health-monitor and mcp-endpoint edits and untracked GUI modules outside the delivery scope.

Current status: R4A preflight passed; the follow-up evidence and workflow checks precede GPT-orchestrated delivery. This Codex follow-up does not perform Git writes, create a PR, merge, or deploy.

## R4B public/private deployment boundary

- The source repository contains only static sanitization/validation and synthetic fixture data. Set `BYL_CONTROL_DEPLOYMENT_FILE` to an independently provisioned, service-user-owned regular file with mode `0600` and `BYL_CONTROL_PASSWORD` through the existing protected service environment. No built-in password, network address, local path, device name, task command or parameter fallback is shipped.
- The private deployment JSON binds configured device IDs to a single immutable set of display strings, agent endpoints, readiness timing and existing local recovery instructions. Three local file references and the health endpoint are supplied by the operator. The web application displays a registered offline device's copy-only command; it does not execute that command, does not accept client command overrides, and leaves the signed online restart and existing access boundary unchanged.
- Retain the pre-existing live source and launch definition privately. Validate candidate ports/routes and exact private profile parity without invoking an Agent recovery or restart. At release, overlay only the agreed Control Center changes and pass the private deployment value via the existing service manager. If active deployment revisions differ, preserve the live-only changes with a local stage rather than copying over the repository candidate.
- Public archive records source identity, count-only checks, rollout/rollback evidence and no real deployment values.
