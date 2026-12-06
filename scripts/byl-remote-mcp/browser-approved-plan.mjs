/** Pure plan validation for a future locally approved browser integration.
 * No browser dispatch, authorization, filesystem access, or consent is provided here.
 */
import {createHash} from 'node:crypto';

// Windows pilot only. A device is eligible, not enrolled, by this list.
export const BROWSER_DEVICE_IDS=Object.freeze(['007windows','windows','pairdoll-windows']);
export function approvedBrowserDeviceIds(ids=['007windows']){
 if(!Array.isArray(ids)||ids.length===0||new Set(ids).size!==ids.length||ids.some(x=>!BROWSER_DEVICE_IDS.includes(x)))throw Error('BROWSER_DEVICE_BINDING_DENIED');
 return Object.freeze([...ids]);
}
export const BROWSER_TOOLS = Object.freeze([
  'desktop_status', 'desktop_screenshot', 'browser_list_tabs', 'browser_navigate',
  'browser_click', 'browser_type', 'browser_upload_file', 'browser_get_page', 'browser_wait'
]);
const fields = Object.freeze({
  desktop_status: [], desktop_screenshot: ['pageId'], browser_list_tabs: [],
  browser_navigate: ['pageId', 'targetId'], browser_click: ['pageId', 'elementId'],
  browser_type: ['pageId', 'elementId', 'textId'],
  browser_upload_file: ['pageId', 'elementId', 'fileIds'],
  browser_get_page: ['pageId'], browser_wait: ['pageId', 'conditionId', 'timeoutMs']
});
const id = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value);
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
const exact = (value, keys) => plain(value) && Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));
const contains = (values, value) => Array.isArray(values) && values.includes(value);
const fail = () => { throw Error('BROWSER_PLAN_DENIED'); };

/** All scope data must be supplied by trusted local configuration, never tool arguments.
 * Targets are exact HTTPS origin/path pairs; queries, fragments and credentials are denied.
 */
export function validateApprovedPlan({principal, scope, operations, deviceId="007windows"} = {}) {
  if (!plain(principal) || principal.kind !== 'cloudflare-access' || principal.canOperate !== true ||
      typeof principal.subjectHash !== 'string' || !/^[a-f0-9]{64}$/.test(principal.subjectHash) ||
      !plain(scope) || !BROWSER_DEVICE_IDS.includes(deviceId) || scope.device !== deviceId || !id(scope.planId) ||
      typeof scope.resourceDigest !== 'string' || !/^[a-f0-9]{64}$/.test(scope.resourceDigest) ||
      !Array.isArray(operations) || operations.length < 1 || operations.length > 32) fail();
  if (!plain(scope.targets)) fail();
  for(const name of ['desktop_screenshot','browser_get_page','browser_upload_file'])if(operations.filter(op=>op?.name===name).length>1)fail();
  for (const [targetId, raw] of Object.entries(scope.targets)) {
    if (!id(targetId) || typeof raw !== 'string' || raw.length > 2048) fail();
    let url;
    try { url = new URL(raw); } catch { fail(); }
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
        url.href !== raw || /%2f|%5c/i.test(url.pathname)) fail();
  }
  const normalized = operations.map(op => {
    if (!exact(op, ['name', 'arguments']) || !Object.hasOwn(fields, op.name) ||
        !contains(scope.tools, op.name) || !exact(op.arguments, fields[op.name])) fail();
    const a = op.arguments;
    if (Object.hasOwn(a, 'pageId') && (!id(a.pageId) || !contains(scope.pages, a.pageId))) fail();
    if (Object.hasOwn(a, 'targetId') && (!id(a.targetId) || !Object.hasOwn(scope.targets, a.targetId))) fail();
    if (Object.hasOwn(a, 'elementId') && (!id(a.elementId) || !contains(scope.elements?.[op.name], a.elementId))) fail();
    if (Object.hasOwn(a, 'textId') && (!id(a.textId) || !contains(scope.texts, a.textId))) fail();
    if (Object.hasOwn(a, 'fileIds') && (!Array.isArray(a.fileIds) || a.fileIds.length < 1 || a.fileIds.length > 5 ||
        new Set(a.fileIds).size !== a.fileIds.length || a.fileIds.some(x => !id(x) || !contains(scope.files, x)))) fail();
    if (Object.hasOwn(a, 'conditionId') && (!id(a.conditionId) || !contains(scope.conditions, a.conditionId) ||
        !Number.isInteger(a.timeoutMs) || a.timeoutMs < 1 || a.timeoutMs > 10000)) fail();
    return [op.name, fields[op.name].map(key => a[key])];
  });
  // Include target mappings so changing a permitted destination changes the binding.
  const targets = Object.entries(scope.targets).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  const binding = JSON.stringify(['byl-browser-plan-v1', principal.subjectHash, scope.device, scope.planId, scope.resourceDigest, targets, normalized]);
  return Object.freeze({planDigest: createHash('sha256').update(binding).digest('hex'), operationCount: normalized.length});
}
