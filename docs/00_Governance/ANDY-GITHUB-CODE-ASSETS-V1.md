# Andy GitHub Code Asset Governance V1.0

Status: candidate until approved and merged to canonical main, with runtime adoption verified.
Scope: company code repository creation, ownership and migration only. Existing executor, security, CI, and release gates are unchanged.

## Permanent ownership

- The company GitHub organization `andyorgan` (https://github.com/andyorgan) is the sole formal ownership center for company code assets.
- Create new company repositories directly as `andyorgan/<repository>`. Personal accounts are individual development and administration identities, not the default company asset owner.
- Default branch for new projects is `main`. Preserve existing repositories' canonical branches.
- Default to Public for explicitly publishable generic tools, skills, open-source modules and sanitized distribution/CI repositories. Keep sensitive business source and backups Private. If classification is uncertain, use Private pending review. Never publish credentials, customer records, private business data or backups. Do not change an existing repository's visibility as part of migration.
- GitHub Free is the baseline; no paid upgrade without separate approval.

## Creation and migration

- Check authenticated identity, active organization membership, repository creation permissions and name conflicts. Fail closed if access or classification is unknown.
- For new projects use GitHub native creation, e.g. `gh repo create andyorgan/<name> --public` for publishable content or `--private` for sensitive content.
- Inventory and approve company-owned repositories before native GitHub ownership transfer. Do not transfer collaborator-only, personal or unclassified assets. Preserve repository ID, visibility, default branch, Git history, tags, releases, issues and PRs. Verify permissions, CI/CD integrations, secrets metadata, Pages, packages and external references; never print secret values.
- Stop the next migration wave on an unresolved permission, security or production integration regression. Keep old redirects valid; update verified local remotes and canonical references only after successful read-back. Do not recreate the old repository or force-push.
- No repository transfer authorizes business code changes or production deployment.
- Runtime agents must read the approved canonical policy at an exact main SHA before declaring adoption; existing repository-specific safeguards continue to apply.
