import test from 'node:test';
import assert from 'node:assert/strict';
import {BROWSER_TOOLS, validateApprovedPlan} from './browser-approved-plan.mjs';

const make = () => ({
  principal: {kind:'cloudflare-access', canOperate:true, subjectHash:'a'.repeat(64)},
  scope: {device:'007windows', planId:'plan1', resourceDigest:'c'.repeat(64), tools:BROWSER_TOOLS, pages:['page'],
    targets:{home:'https://example.test/approved'}, elements:{browser_click:['button'], browser_type:['field'], browser_upload_file:['upload']},
    texts:['message'], files:['f1','f2','f3','f4','f5'], conditions:['ready']},
  operations: [
    {name:'desktop_status', arguments:{}}, {name:'browser_list_tabs', arguments:{}},
    {name:'browser_navigate', arguments:{pageId:'page',targetId:'home'}},
    {name:'browser_type', arguments:{pageId:'page',elementId:'field',textId:'message'}},
    {name:'browser_click', arguments:{pageId:'page',elementId:'button'}},
    {name:'browser_wait', arguments:{pageId:'page',conditionId:'ready',timeoutMs:1000}},
    {name:'browser_upload_file', arguments:{pageId:'page',elementId:'upload',fileIds:['f1','f2','f3','f4','f5']}},
    {name:'browser_get_page', arguments:{pageId:'page'}}, {name:'desktop_screenshot', arguments:{pageId:'page'}}
  ]
});
const denied = input => assert.throws(() => validateApprovedPlan(input), /BROWSER_PLAN_DENIED/);
test('binds the ordered nine-tool plan, principal, and exact target', () => {
  const a=make(), first=validateApprovedPlan(a);
  assert.equal(first.operationCount,9);
  assert.match(first.planDigest,/^[a-f0-9]{64}$/);
  a.principal.subjectHash='b'.repeat(64); assert.notEqual(validateApprovedPlan(a).planDigest,first.planDigest);
  a.principal.subjectHash='a'.repeat(64); a.scope.targets.home='https://example.test/other';
  assert.notEqual(validateApprovedPlan(a).planDigest,first.planDigest);
  a.scope.targets.home='https://example.test/approved'; a.operations.reverse();
  assert.notEqual(validateApprovedPlan(a).planDigest,first.planDigest);
});
test('rejects untrusted principal and unrestricted targets, tools and arguments', () => {
  for (const mutate of [
    a=>a.principal.canOperate=false,
    a=>a.principal.subjectHash='unknown',
    a=>a.scope.device='windows',
    a=>a.scope.targets.home='https://example.test/approved?secret=x',
    a=>a.scope.targets.home='https://example.test/a%2fb',
    a=>a.operations[2].arguments.url='https://example.test/',
    a=>a.operations[3].arguments.textId='raw text',
    a=>a.operations[6].arguments.fileIds.push('f6'),
    a=>a.operations[5].arguments.timeoutMs=10001,
    a=>a.operations[0].name='eval'
  ]) { const a=make(); mutate(a); denied(a); }
});
