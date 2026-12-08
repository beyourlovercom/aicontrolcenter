# AICC V3 Agent Contract

This file governs all work under `/v3` and overrides legacy V2 implementation assumptions.

## Hard boundaries

`STATE_ROOT = ~/.aicc-v3`
`CANONICAL_PORT = 1420`
`ONE_SERVER = REQUIRED`
`ONE_ACTIVE_PROJECT_CONTEXT = REQUIRED`
`IMPLICIT_REPOSITORY_DISCOVERY = FORBIDDEN`
`LEGACY_V2_IMPORT = FORBIDDEN`
`LEGACY_V2_STATE_READ = FORBIDDEN`
`LEGACY_SERVICE_FALLBACK = FORBIDDEN`

Project facts must come from `~/.aicc-v3/project.json` and the exact repository it names.
Missing/invalid config must fail closed.

## Andy GitHub Organization Governance V1.1

Canonical contract: docs/00_Governance/ANDY-GITHUB-ORGANIZATION-GOVERNANCE-V1.1.md.

ANDY_GITHUB_NEW_COMPANY_REPOSITORIES = ANDYORGAN_ONLY
ANDY_GITHUB_HISTORICAL_REPOSITORY_AUTO_MIGRATION = FORBIDDEN
ANDY_GITHUB_HISTORICAL_REPOSITORY_OWNER_NAME_URL_MUTATION = FORBIDDEN
ANDY_GITHUB_HISTORICAL_GIT_REMOTE_REWRITE = FORBIDDEN
AICC_REPOSITORY_AUTHORITY = 0

New company repositories must be created directly under andyorgan/ only after an explicit Owner request and visibility classification. Existing project configuration and repository identities must remain unchanged. V3 must never automatically transfer, rename, or rewrite a historical repository URL or Git remote. AICC remains read-only for repository ownership. Any historical migration requires a separate complete dependency audit and explicit Owner approval for that exact repository.

## Delivery

One implementation executor per worktree.
Commit and push exact reviewed code before downstream review.
PR creation and merge require explicit Owner authorization.
Human UAT PASS may only be claimed from explicit Owner confirmation.
Production cutover to port 1420 is a separate gate.

## DC Primary V3 routing candidate (Dev-only)

Owner Work Package: `AICC-EXECUTOR-DC-PRIMARY-V3`.
Candidate policy: `docs/00_Governance/AI-EXECUTOR-GOVERNANCE-V3.md`.
`AICC_EXECUTOR_GOVERNANCE_V3_ENABLED=1` is an isolated Dev opt-in,
**NOT** a live production setting or authorization. New V3 supervised work
uses formal OAuth DC as the ordinary channel and requires a separate
reasoned security review for Codex. Claude is retired in V3. An automatic
DC dispatch intent must STOP until independently attested Owner authority
and a separately reviewed typed adapter exist. This does not change the
existing Codex sandbox, Writer Lock, source authority, PR or Owner gates.
Existing V2 history stays intact and readable.

## V3.5 executor boundaries

`ONE_ACTIVE_EXECUTOR_LEASE_PER_PROJECT = REQUIRED`
`EXECUTOR_CWD_FROM_PROJECT_CONTEXT = REQUIRED`
`CODEX_SANDBOX = workspace-write`
`CODEX_MULTI_AGENT = DISABLED`
`CODEX_DANGEROUS_BYPASS = FORBIDDEN`
`EXECUTOR_EVENT_REWRITE = FORBIDDEN`
`EXECUTOR_SEMANTIC_RESULT_INFERENCE = FORBIDDEN`

Codex execution contract authority: `docs/40_Architecture/AICC-V3-CODEX-RUN-CONTRACT.md`.

## V3.8 Bridge boundaries

`BRIDGE_EXPLICIT_ORIGIN_BINDING = REQUIRED`
`BRIDGE_LOCAL_CREDENTIAL = REQUIRED`
`BRIDGE_IMPLICIT_CONVERSATION_DISCOVERY = FORBIDDEN`
`BRIDGE_LATEST_TASK_OR_RUN_FALLBACK = FORBIDDEN`
`BRIDGE_RESULT_CONTENT_REWRITE = FORBIDDEN`
`BRIDGE_AUTO_POST_SEND_RETRY = 0`
`BRIDGE_AMBIGUOUS_DELIVERY = FAIL_CLOSED`

Bridge contract authority: `docs/40_Architecture/AICC-V3-GPT-BRIDGE-CONTRACT.md`.
A real ChatGPT browser send is not authorized until the declared runtime/API and browser-adapter gates pass.
