import test from 'node:test';
import assert from 'node:assert/strict';
import {escapeHtml} from './escape-html.mjs';
test('escapes HTML metacharacters and malicious markup',()=>{
  assert.equal(escapeHtml(`&<>"'`),'&amp;&lt;&gt;&quot;&#39;');
  assert.equal(escapeHtml('<img src=x onerror="alert(1)">'),'&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
});
