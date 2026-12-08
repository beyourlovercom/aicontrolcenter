# AI Control Center Agent Contract

## Authority

`origin/main` exact SHA and formal governance documents are authoritative.

OpenSpec, Codex sessions, runtime state, dashboards, local workspaces, caches, and agent output are non-authoritative.

No tool, agent, artifact, task checkbox, local session, or application state may authorize its own execution.

## Andy GitHub Organization Governance V1.1

Canonical contract: docs/00_Governance/ANDY-GITHUB-ORGANIZATION-GOVERNANCE-V1.1.md.

ANDY_GITHUB_NEW_COMPANY_REPOSITORIES = ANDYORGAN_ONLY
ANDY_GITHUB_HISTORICAL_REPOSITORY_AUTO_MIGRATION = FORBIDDEN
ANDY_GITHUB_HISTORICAL_REPOSITORY_OWNER_NAME_URL_MUTATION = FORBIDDEN
ANDY_GITHUB_HISTORICAL_GIT_REMOTE_REWRITE = FORBIDDEN
AICC_REPOSITORY_AUTHORITY = 0

- Create a new company repository directly under andyorgan/ only after an explicit Owner request confirms its exact name, purpose, and Public/Private classification.
- Public is the default only for explicitly publishable, sanitized generic assets. Use Private for sensitive or uncertain projects.
- AICC remains read-only/advisory for repository ownership; it must not create, transfer, rename, change visibility, or rewrite project locators/remotes. AICC currently has no repository-creation or repository-transfer endpoint, and this work package does not add one.
- Historical repositories retain their existing Owner, name, URL, visibility, and local remotes. Never auto-migrate, batch-transfer, rename, or rewrite historical addresses.
- A historical migration requires a complete dependency audit and separate explicit Owner authorization for that exact repository and plan.
- Preserve existing AICC project registry locators exactly. The five repositories already transferred remain at their current locations; do not reverse-transfer them automatically.
- A PR, redirect, or organization membership does not grant repository migration or production deployment authority. Existing executor, PR, merge, security, and release gates remain unchanged.
- This policy is effective only after Owner-approved merge to canonical GitHub main; a candidate branch or Draft PR is not active policy.

## DC Primary Executor Governance V3 — isolated Dev candidate ONLY

Owner-approved scoped Work Package: `AICC-EXECUTOR-DC-PRIMARY-V3`.
Candidate: `docs/00_Governance/AI-EXECUTOR-GOVERNANCE-V3.md`.
Not active in GitHub main or production until separate exact-head Owner approval and independently verified runtime adoption.

In V3 opt-in Dev only, supervised formal OAuth BYL DC is the ordinary engineering route;
Codex requires an explicit security-review rationale; Claude is retired.
AICC automatic DC dispatch is **STOP** until an independently approved typed adapter exists.
Do not treat this candidate note as replacing the currently effective V2 contract.
The historical V2 provider/runner must not be auto-converted, and STOP gates remain.

## Global Executor Governance V2

Canonical contract: `docs/00_Governance/AI-EXECUTOR-GOVERNANCE-V2.md`.

`AI_EXECUTOR_GOVERNANCE_V2 = REQUIRED`

- GPT owns task classification, provider routing, decomposition, review, escalation, and STOP gates.
- Governed US Claude is the default provider for tracked implementation/code-change/remediation/focused implementation regression.
- Governed Codex is the default provider for deterministic verification, exact-SHA checks, read-only audit/review/analysis, and bounded test-only work.
- AICC may transport explicit provider intent but must not infer provider choice from free-form task text.
- Project rules may tighten this contract but may not weaken or bypass it.
- Historical or subsystem-specific `Codex-only` runtime contracts remain scoped to those exact runtimes and do not override the global provider policy.


## Global Fast Iteration V1

Canonical contract: `docs/00_Governance/AICC-GLOBAL-FAST-ITERATION-V1.md`.

`AICC_GLOBAL_FAST_ITERATION_V1 = REQUIRED` for governed AICC work **only after** Owner-approved merge to canonical GitHub main and verified runtime context adoption.

- GPT distinguishes small, low-risk, reversible changes from material/high-risk changes; AICC does not auto-classify intent or grant authority.
- For eligible work, reuse accepted results, prepare the smallest Dev-only ZIP or isolated preview, run proportional focused checks, obtain real Owner Dev UAT, then fix / tweak / change approach / prepare integration according to the observed outcome.
- Keep approved design baselines, native functional requirements and site-specific Dev safety. Major UI changes continue to require Global UI Preview First.
- Successful Dev Owner PASS does not itself permit main merge, Stable release, WWW deploy or real financial/order/customer/database/email writes. Follow exact-head Owner gates.
- Do not leave a disposable proof-of-concept plugin as a third permanent production plugin; consolidate accepted changes into their intended canonical module.
- Runtime context inheritance must be demonstrated by exact-SHA canonical policy read and evidence; a GitHub reference alone does not make all standalone chats or devices compliant.

## Global UI Preview First V1

Canonical contract: `docs/00_Governance/AICC-GLOBAL-UI-PREVIEW-FIRST-V1.md`.

`AICC_GLOBAL_UI_PREVIEW_FIRST_V1 = REQUIRED` for governed GPT → AICC UI work after the policy is merged to canonical GitHub main.

- GPT classifies whether a task materially changes UI, navigation, layouts or interactions; AICC does not infer task semantics.
- Before new implementation of a material UI design, prefer a directly interactive in-chat HTML/CSS/JavaScript prototype (ChatGPT AppBlock when available); present real limitations and clearly label mock data.
- Require explicit Owner Visual UAT PASS for the scoped design unless Owner explicitly waives preview or approves an existing design baseline.
- Narrow bug fixes, pure backend/infrastructure work and urgent remediation may skip preview with a recorded GPT reason.
- Visual PASS is not functional UAT, GitHub merge approval, Production deployment authorization, or business data write authority.
- AICC V4 must read the policy at an exact canonical GitHub main SHA and include it in project-independent Copy GPT Context output; fail closed if missing, never mutate Bridge request/Result content to insert it.
- Project-specific rules can tighten but not silently bypass this cross-project default.

- Arbitrary shell strings from the application UI or runtime.
- OpenSpec Sync.
- Self-authorization or automatic authorization.
- Automatically starting, applying, or executing the next Work Package.
- Silently selecting one of multiple authorized Work Packages.
- Parallel writers.
- Force push.
- `git reset --hard`.
- `git clean`.
- Automatic conflict resolution.
- Automatic rebase.
- Production deployment, destructive database operations, secrets mutation, security architecture changes, and irreversible external writes without a separate Owner Gate.
- Treating unavailable or unknown Authority as verified.

## Governed development automation

Repository development automation may create commits, push a feature branch, and create or update a Draft PR only when all of the following are true:

- the Owner explicitly authorized the named Work Package;
- the branch and Authority SHA are fixed;
- the changes remain inside the authorized scope;
- no force operation is used;
- Ready for Review and Merge remain separate Owner Gates unless a named Work Package explicitly authorizes normal-risk autonomous delivery through exact-head CI and squash merge.

AICC-CONTROL-LOOP-001A already has this whole-Work-Package authorization.

## Governed repository commands

AICC-CONTROL-LOOP-001A may implement only fixed typed repository commands.

Authority Check:

- may execute `git ls-remote origin refs/heads/main`;
- must not fetch or mutate local refs;
- must fail closed.

Owner-triggered Workspace Sync:

- may execute only `git fetch origin main`, `git switch main`, and `git merge --ff-only origin/main`;
- requires clean worktree and all execution guards to pass;
- requires explicit Owner action and confirmation;
- must revalidate immediately before execution;
- must not reset, clean, rebase, force, resolve conflicts, push, or merge a PR.

## Work Package Resolver And Codex Runtime

The resolver may calculate and display `START_ALLOWED` or one or more explicit blocker codes.

The resolver must not:

- authorize a Work Package;
- modify its status;
- run OpenSpec Apply without the named Work Package capability;
- start Codex without a matching persisted Owner authorization;
- acquire a real Writer Lock;
- execute implementation.

The governed Codex runtime may expose only typed operations. It must bind Owner authorization to the Work Package ID, Authority SHA, branch, worktree, scope, allowed capabilities, forbidden capabilities, and timestamp. It must never accept arbitrary shell input from the Owner UI.

## Current implementation phase

Current milestone: `M2 — Authority And Workspace Control`

Current Work Package: `AICC-CODEX-ONLY-MIGRATION-001`

Authority base: `fcd41386fafd6ee2083e73cdee71bee68a3a1e09`

This Work Package may introduce:

- Codex-only roadmap and application architecture;
- persisted, evidence-bound Owner authorization;
- typed Codex runtime state and bounded controls;
- Codex CLI execution contracts using the configured `sol` profile;
- independent review, PR, exact-head CI, squash merge, and UAT artifact phases for normal-risk scoped delivery;
- corresponding Chinese-first Owner UI and tests.

This Work Package must not introduce:

- arbitrary command execution;
- OpenSpec Sync;
- automatic Work Package authorization;
- production deployment, destructive database operations, secrets mutation, security architecture changes, or irreversible external writes;
- Human UAT PASS without human evidence.
