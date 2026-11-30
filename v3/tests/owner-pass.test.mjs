import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../browser-bridge/content.js',import.meta.url),'utf8');
const block=source.slice(source.indexOf('  async function submitOwnerPass('),source.indexOf('  function composerValue('));
async function run(opts={}){
 let value=opts.draft||'',clicks=0,notices=[],busy=!!opts.busy;
 const box={},newest={},row={},button={};
 const ctx={PASS_TEXT:'pass，按照建议执行下一步',passPending:false,lastPassTurn:null,transientPlanner:false,document:{querySelectorAll:()=>[newest]},passNotice:t=>notices.push(t),conversationId:()=> 'c1',latestTurn:()=>null,passBusy:()=>busy,composer:()=>box,composerValue:()=>value,writeComposer:(b,t)=>{value=t;return true},passSendControl:()=>opts.noSend?null:{click:()=>{assert.equal(value,'pass，按照建议执行下一步');clicks++;busy=true;value=''}},waitFor:async f=>f(),latestTurnMatches:()=>null};
 vm.createContext(ctx);vm.runInContext(block+';globalThis.run=submitOwnerPass;',ctx);
 if(opts.double){await Promise.all([ctx.run(row,button),ctx.run(row,button)]);busy=false;await ctx.run(row,button);}else await ctx.run(row,button);
 return {value,clicks,notices};
}
test('owner PASS sends exact text on explicit click without legacy turn IDs',async()=>{const x=await run();assert.equal(x.clicks,1);assert.equal(x.notices.length,0);});
test('owner PASS suppresses duplicate clicks on the same reply',async()=>assert.equal((await run({double:true})).clicks,1));
test('owner PASS preserves an existing draft',async()=>{const x=await run({draft:'existing'});assert.equal(x.value,'existing');assert.equal(x.clicks,0);});
test('owner PASS does not send while generating or without a send control',async()=>{assert.equal((await run({busy:true})).clicks,0);assert.equal((await run({noSend:true})).clicks,0);});
test('owner PASS uses non-modal feedback and a bounded native action row',()=>{assert.ok(!block.includes('window.alert'));assert.ok(source.includes("copy.closest('.turn-action-controls')"));assert.ok(source.includes('button.after(pass)'));});

