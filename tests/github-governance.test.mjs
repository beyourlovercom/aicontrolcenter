import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');
const [policy, rootAgents, v3Agents, v4Agents, registryText] = await Promise.all([
  read('docs/00_Governance/ANDY-GITHUB-ORGANIZATION-GOVERNANCE-V1.1.md'),
  read('AGENTS.md'),
  read('v3/AGENTS.md'),
  read('v4/AGENTS.md'),
  read('v4/projects.json')
]);

for (const token of [
  'Policy-ID: ANDY-GITHUB-ORGANIZATION-GOVERNANCE-V1.1',
  'Policy-Version: 1.1',
  'Effective-After: OWNER_APPROVED_MERGE',
  'andyorgan/<repository-name>',
  'ANDY_GITHUB_HISTORICAL_REPOSITORY_AUTO_MIGRATION = FORBIDDEN',
  'ANDY_GITHUB_HISTORICAL_REPOSITORY_OWNER_NAME_URL_MUTATION = FORBIDDEN',
  'ANDY_GITHUB_HISTORICAL_GIT_REMOTE_REWRITE = FORBIDDEN',
  'AICC_REPOSITORY_AUTHORITY = 0',
  'separate, explicit authorization',
  'Do not automatically reverse-transfer them'
]) {
  assert.ok(policy.includes(token), 'canonical policy must include ' + token);
}

for (const [name, agents] of [['root', rootAgents], ['v3', v3Agents], ['v4', v4Agents]]) {
  assert.ok(agents.includes('ANDY-GITHUB-ORGANIZATION-GOVERNANCE-V1.1.md'), name + ' AGENTS must reference V1.1');
  assert.ok(agents.includes('ANDY_GITHUB_NEW_COMPANY_REPOSITORIES = ANDYORGAN_ONLY'), name + ' AGENTS must route new company repositories to andyorgan');
  assert.ok(agents.includes('ANDY_GITHUB_HISTORICAL_REPOSITORY_AUTO_MIGRATION = FORBIDDEN'), name + ' AGENTS must forbid automatic historical migration');
  assert.ok(agents.includes('ANDY_GITHUB_HISTORICAL_REPOSITORY_OWNER_NAME_URL_MUTATION = FORBIDDEN'), name + ' AGENTS must protect historical repository identity');
  assert.ok(agents.includes('ANDY_GITHUB_HISTORICAL_GIT_REMOTE_REWRITE = FORBIDDEN'), name + ' AGENTS must forbid automatic remote rewrites');
}

assert.ok(v4Agents.includes('AICC_REPOSITORY_AUTHORITY = 0'), 'V4 repository authority must remain read-only');
assert.doesNotMatch(rootAgents, /ANDY-GITHUB-CODE-ASSETS-V1\.md/, 'obsolete V1.0 candidate reference must be removed');
assert.match(rootAgents, /AICC currently has no repository-creation or repository-transfer endpoint/);
const registry = JSON.parse(registryText);
const expectedHistoricalLocators = {
  aicc: 'beyourlovercom/aicontrolcenter',
  'byl-erp': 'beyourlovercom/erpbeyourlovercom',
  'family-plan': 'beyourlovercom/family-plan',
  'andy-core': 'beyourlovercom/YBY-Core',
  'yby-core': 'beyourlovercom/YBY-Core'
};
for (const [id, repository] of Object.entries(expectedHistoricalLocators)) {
  assert.equal(registry.projects.find((project) => project.id === id)?.repository, repository,
    'historical AICC project locator ' + id + ' must remain unchanged');
}
console.log('Andy GitHub Organization Governance V1.1 tests passed');
