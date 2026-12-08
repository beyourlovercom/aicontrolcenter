# Andy GitHub Organization Governance V1.1

Policy-ID: ANDY-GITHUB-ORGANIZATION-GOVERNANCE-V1.1
Policy-Version: 1.1
Status: ACTIVE
Effective-After: OWNER_APPROVED_MERGE
Authority: GitHub main in beyourlovercom/aicontrolcenter

## 1. Purpose and authority

Andy Organization is the company's permanent home for newly created company code repositories. This policy standardizes future repository creation without forcing changes to existing projects.

This policy does not grant permission to create, transfer, rename, change visibility, rewrite remotes, merge code, or deploy software. Each action remains subject to its existing Owner and security gates.

ANDY_GITHUB_NEW_COMPANY_REPOSITORIES = ANDYORGAN_ONLY
ANDY_GITHUB_HISTORICAL_REPOSITORY_AUTO_MIGRATION = FORBIDDEN
ANDY_GITHUB_HISTORICAL_REPOSITORY_OWNER_NAME_URL_MUTATION = FORBIDDEN
ANDY_GITHUB_HISTORICAL_GIT_REMOTE_REWRITE = FORBIDDEN
AICC_REPOSITORY_AUTHORITY = 0

AICC remains read-only/advisory for repository ownership. It does not create, transfer, rename, or change the visibility of GitHub repositories. The current AICC product has no repository-creation or repository-transfer endpoint, and this work package does not add one. Creating a pull request in an existing repository is not authority to create a repository.

## 2. Organization identity

- Sole company organization: andyorgan
- Canonical organization URL: https://github.com/andyorgan
- Baseline plan: GitHub Free; no paid upgrade without separate Owner approval.
- Company repository creation must target andyorgan/<repository-name>.
- Personal GitHub accounts remain individual identities for administration, development, and collaboration; they are not the default owner of new company repositories.

## 3. New company repository creation

When the Owner explicitly requests a new company repository:

1. Confirm the exact repository name, purpose, and visibility classification. Do not infer a new repository request from an ordinary development task.
2. Verify the authenticated GitHub identity, active andyorgan membership, permission to create repositories, and name availability. Fail closed if any check is unknown or fails.
3. Create the repository directly under andyorgan; do not create it under a personal account first and transfer it later.
4. Use main as the default branch for a new project unless the Owner approves a project-specific alternative.
5. Use Public by default only for explicitly publishable, sanitized generic assets such as reusable skills, generic tools, and approved open-source modules.
6. Use Private for commercial business source, internal systems, ERP source not approved for public release, backups, customer or order data, credentials, secrets, and any project whose classification is uncertain. When uncertain, choose Private.
7. Never place credentials, tokens, private keys, customer data, production backups, or sensitive business records in a Public repository.

The Owner's explicit request is required before a repository is created. AICC itself must not execute repository creation while AICC_REPOSITORY_AUTHORITY = 0; any future AICC creation capability requires a separately reviewed and approved change.

## 4. Historical repository protection

All historical repositories retain their current identity and operating configuration by default.

The following are forbidden as automatic or batch operations:

- repository ownership transfer or migration;
- repository rename;
- Public/Private visibility changes;
- changes to the original Owner, repository name, or canonical URL;
- edits to local Git origin or pushurl remotes;
- rewriting hard-coded GitHub API, Raw, Release, download, Pages, webhook, or submodule references;
- automatic redirects or new organization ownership being treated as proof of compatibility.

Preserve the historical repository's Owner, name, URL, visibility, default branch, repository ID, Git history, branches, tags, releases, Issues, Pull Requests, Pages, Actions, and integration settings.

Existing AICC project locators, including entries in v4/projects.json and project-specific ~/.aicc-v3/project.json, must continue to point to their exact configured repositories. Do not normalize or rewrite them to andyorgan.

The five repositories already transferred to andyorgan before this policy was frozen remain at their current locations. Do not automatically reverse-transfer them or perform a second transfer.

## 5. Exception process for a historical migration

A historical repository may be migrated only when all of the following are true:

1. A specific business or technical need for migration is documented.
2. The exact source repository and proposed destination owner/name are identified.
3. A complete dependency review covers source-code constants, GitHub API URLs, Raw and Release URLs, download/signature verification, GitHub Actions and reusable workflows, Apps and OAuth, CI/CD, webhooks, Deploy Keys, Secrets metadata, Environments, Packages, GitHub Pages, submodules, local workspaces, backup/restore, and external services.
4. The migration plan includes compatibility changes, exact verification steps, and a rollback plan.
5. The Owner gives separate, explicit authorization for that individual repository and plan.

Migrate one repository at a time. If any dependency, permission, security control, production integration, or rollback step is unknown, stop and do not migrate.

After separately authorized migration, verify repository identity, default branch and exact SHA, visibility, branches, tags, releases, Issues, Pull Requests, Actions, Pages, packages, integrations, and every affected runtime. Updating source-code URLs or local remotes is a separate scoped change with its own tests and approval; it is never an automatic side effect of transfer.

## 6. AICC and automation requirements

- AICC's current repository authority remains zero and its project registry remains read-only.
- AICC may display or recommend the organization convention, but must not create or migrate repositories, rewrite project locators, or mutate Git remotes.
- GPT, DC, AICC, Skills, and other agents must preserve each historical project's exact repository identity.
- A new company project must be created under andyorgan only after an explicit Owner request and the checks in Section 3.
- Repository creation, repository migration, code merge, and production deployment are separate actions with separate authorization gates.
- Do not claim that a GitHub redirect proves CI/CD, plugin updates, signed releases, Pages, backups, or external integrations remain compatible.
- No change to existing executor governance, security gates, PR delivery rules, merge gates, or production deployment authority is made by this policy.

## 7. Effective date and adoption

This policy becomes effective after the Owner-approved PR is merged into canonical main. A Draft PR or feature branch is only a candidate and does not activate the policy.

AICC project contexts and governed agent entrypoints must reference this canonical policy. A reference alone does not prove that an unrelated runtime or standalone conversation has adopted it; runtime adoption must be verified separately where applicable.
