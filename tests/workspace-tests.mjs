// Panel layout of the web editor through the real handlers in the DOM harness:
// tabs, floating windows, and which tab an action opens. Real dragging and CSS
// are covered by tests/browser-tests.mjs.
import assert from 'node:assert/strict';
import {createEditorHarness} from '../qa/editor-harness.mjs';
import {createWorkspace} from '../src/workspace.js';

const editor=await createEditorHarness(),{$,document,window}=editor;
const shown=()=>document.querySelectorAll('[data-panel]').filter(p=>!p.hidden).map(p=>p.dataset.panel);
const floats=()=>document.querySelectorAll('.floating').map(p=>p.dataset.panel);
const before=editor.snapshot();
assert.deepEqual(shown(),['properties']);
for(const id of ['floor','building','objects','checks','export']){await $(`#tab-${id}`).click();assert.deepEqual(shown(),[id]);assert.equal($(`#tab-${id}`).getAttribute('aria-selected'),'true');}
// Checks opens its tab; choosing an object opens Properties, also when it was selected already.
await $('#tab-floor').click();await $('#review-checks-btn').click();assert.deepEqual(shown(),['checks']);
const wall={type:'wall',id:before.floors[0].walls[0].id};
editor.chooseSelection(wall);assert.deepEqual(shown(),['properties']);
await $('#tab-objects').click();editor.chooseSelection(wall);assert.deepEqual(shown(),['properties']);
// A floating window keeps its place while the tabs change.
await $('#tab-checks').click();await $('#panel-checks').querySelector('[data-panel-toggle]').click();
assert.deepEqual(floats(),['checks']);assert.equal(shown().length,2);
editor.chooseSelection(wall);assert.deepEqual(shown(),['properties','checks']);
await $('#panel-checks').querySelector('[data-panel-toggle]').click();assert.deepEqual(floats(),[]);assert.deepEqual(shown(),['checks']);
// Side by side shows both views; the hint and options follow the tool.
await $('[data-view="split"]').click();for(const id of ['#plan-view','#preview-view'])assert.ok($(id).classList.contains('active'),id);
await $('[data-view="plan"]').click();assert.equal($('#preview-view').classList.contains('active'),false);
for(const button of document.querySelectorAll('#tool-grid button')){await button.click();assert.ok($('#tool-hint').textContent.length>10,`hint for ${button.dataset.tool}`);}
await $('#help-btn').click();assert.ok(shown().includes('help'));await $('#help-btn').click();assert.ok(!shown().includes('help'));
assert.deepEqual(editor.snapshot(),before,'layout never changes the building');assert.deepEqual(editor.errors,[]);

// Saved layouts: restored, and anything unknown or damaged falls back safely.
const store=value=>({getItem:()=>value,setItem(){}});
for(const bad of ['{','null','[]','{"active":"nope","windows":{"nope":{"x":1,"y":1,"w":1,"h":1},"floor":{"x":"a"}}}']){
  assert.deepEqual(createWorkspace({document,window,storage:store(bad)}).state(),{active:'properties',windows:{},tools:true,dock:true},bad);
}
window.innerWidth=1000;window.innerHeight=700;
createWorkspace({document,window,storage:store('{"active":"floor","windows":{"export":{"x":5000,"y":-50,"w":300,"h":400}}}')});
assert.deepEqual(floats(),['export']);assert.equal($('#panel-export').style.left,'692px');assert.equal($('#panel-export').style.top,'8px');
window.innerWidth=390;createWorkspace({document,window,storage:store('{"active":"floor","windows":{"export":{"x":10,"y":10,"w":300,"h":400}}}')});
assert.deepEqual(floats(),[],'no floating windows on a phone');assert.deepEqual(shown(),['floor']);
console.log('PASS workspace: tabs, floating windows, side by side, tool hints, saved layouts, unchanged building');
