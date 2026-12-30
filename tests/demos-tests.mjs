// demos/: recipes of features that game builds kept missing. Each recipe builds
// with no warnings and a clean route check, shows the features its README row
// names, and the demo game layer covers every exported surface, through the
// shared code, the CLI and the web editor. Godot: demos-engine-tests.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {applyTransaction} from '../src/transactions.js';
import {prepareDocument,inspectPlatform,inspectStair} from '../src/diagnostics.js';
import {makeEmptyBuilding} from '../src/model.js';
import {exportGodotFiles} from '../src/exporter.js';
import {parseGameLayer,gameLayerSurfaceGaps} from '../src/game-layer.js';
import {createEditorHarness} from '../qa/editor-harness.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),demos=path.join(root,'demos');
const read=name=>fs.readFileSync(path.join(demos,name),'utf8');
const blank=()=>{const b=makeEmptyBuilding();b.floors[0].id='floor_1';return prepareDocument(b).building;};
const layer=parseGameLayer(read('game.layer.json'));
const recipes=fs.readdirSync(demos).filter(n=>n.endsWith('.edit.json')).sort();
assert.deepEqual(recipes,['lift_lobby.edit.json','roof_terrace.edit.json','stairwell.edit.json','storefront.edit.json']);
for(const name of recipes)assert.ok(read('README.md').includes(`(${name})`),`README describes ${name}`);
const built={};
for(const name of recipes){
  const r=applyTransaction(blank(),JSON.parse(read(name)));
  assert.equal(r.ok,true,`${name}: ${JSON.stringify(r.errors)}`);assert.deepEqual(r.warnings,[],`${name} builds with no warnings`);
  built[name]=r.building;
  const files=exportGodotFiles(r.building);
  assert.deepEqual(gameLayerSurfaceGaps(files,layer),[],`${name}: the demo game layer covers every surface`);
}
{
  const b=built['storefront.edit.json'],f=b.floors[0],doors=f.openings.filter(o=>o.type==='door');
  assert.deepEqual(doors.filter(o=>o.doorStyle==='sliding').map(o=>[o.id,o.leaves??1]),[['front',2],['office',1]]);
  assert.equal(doors.find(o=>o.mainEntrance)?.id,'front');
  const front=f.openings.find(o=>o.id==='front'),transoms=f.openings.filter(o=>o.id.startsWith('transom'));
  assert.ok(transoms.length===2&&transoms.every(w=>w.wallId===front.wallId&&w.sill>=front.height),'windows above the door in the same wall');
  assert.equal(f.platforms.find(p=>p.id==='stoop').steps.base,-.54,'steps down to the ground');
  const t=built['roof_terrace.edit.json'];
  assert.equal(t.roof.type,'none');assert.equal(t.floors[1].slabs.length,1,'the terrace is a Floor Footprint');
  assert.equal(t.roofSections.length,1,'one flat roof over the stair house');
  const decks=t.floors[1].platforms;assert.deepEqual(decks.map(p=>p.height),[.54,.18],'split levels');
  assert.equal(t.floors[1].railings.find(r=>r.id==='lookout-rail').elevation,.54);
  assert.deepEqual(t.floors[1].railings.filter(r=>!r.id.includes('-guard-')).map(r=>r.style),['glass','glass','glass','glass','solid']);
  // Rails on a wall and on porch steps.
  const rail=inspectStair(t,0,t.floors[0].stairs[0]).handrail;assert.deepEqual([rail.railedSides.length,rail.wallRails.length,rail.skipped],[1,1,[]]);assert.ok(t.floors[1].railings.some(r=>r.id.includes('-guard-')));
  assert.deepEqual(inspectPlatform(b,0,f.platforms.find(p=>p.id==='stoop')).steps.handrail.railedSides,['left','right']);
  const w=built['stairwell.edit.json'],stairs=w.floors.flatMap(q=>q.stairs);
  assert.deepEqual(stairs.map(q=>q.shape??q.style),['l','u','spiral','ladder'],'every kind of stair');
  assert.deepEqual(stairs.map(q=>q.handrail?.style),['picket','cable','two_rail',undefined],'handrails on every flight');
  assert.ok(w.floors[1].railings.every(q=>q.style==='picket'&&q.picketSpacing===.13&&q.topRailSurface),'the guard matches its handrail');
  assert.ok(w.floors.slice(1).every(q=>q.railings.some(r=>r.id.includes('-guard-'))),'every opening is guarded');
  assert.deepEqual(built['lift_lobby.edit.json'].elevators.map(q=>[q.id,q.detail,q.skipFloorIds??[]]),[['passenger','detailed',['plant']],['service','plain',[]]]);
  console.log(`PASS demos: ${recipes.length} recipes build with no warnings and show their features; the demo game layer covers every exported surface`);
}
{
  // CLI: the README commands give the same building, a clean route check and a layered export with no surface note.
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'demos-'));
  try{
    const cli=(args,expected=0)=>{const r=spawnSync(process.execPath,[path.join(root,'cli.mjs'),...args],{cwd:temp,encoding:'utf8',timeout:60000});assert.equal(r.status,expected,r.stdout+r.stderr);return r;};
    for(const name of recipes){
      const out=name.replace('.edit.json','.json');
      cli(['new','--ops',path.join(demos,name),'--out',out,'--warnings-as-errors']);
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(temp,out),'utf8')),JSON.parse(JSON.stringify(built[name])),`${name}: CLI equals the shared code`);
      const check=JSON.parse(cli(['validate',out,'--reachability','--json']).stdout);
      assert.deepEqual(check.results[0].warnings,[],`${name}: every floor is reachable and every stair arrives`);
      const exported=cli(['export',out,'--out',`layered-${out}`,'--game-layer',path.join(demos,'game.layer.json')]);
      assert.doesNotMatch(exported.stdout+exported.stderr,/without a material/);
    }
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
  console.log('PASS demos in the CLI: new --ops --warnings-as-errors, validate --reachability with no warnings, export --game-layer with no unmapped surfaces');
}
{
  // Web editor: the built demos open with no validation errors, and the demo game layer loads.
  const e=await createEditorHarness(),{$}=e;
  for(const name of recipes){
    await e.loadBuildingData(structuredClone(built[name]));
    assert.doesNotMatch($('#validation-summary').textContent,/error/i,`${name} in the web editor`);
  }
  const input=$('#game-layer-input');input.files=[{name:'game.layer.json',text:async()=>read('game.layer.json')}];await input.dispatch('change');
  assert.match($('#game-layer-status').textContent,/Game layer game\.layer\.json: \d+ surface materials/);
  console.log('PASS web: the demo buildings open without errors and the demo game layer loads');
}
