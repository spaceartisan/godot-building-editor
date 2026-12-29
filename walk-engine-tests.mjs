// The walking test in Godot: godot-check --walk passes a building with every
// kind of walk, and finds a low door, a steep stair, the old spiral collision
// at a wide margin, a missing floor and a low ceiling; the web route agrees.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn,spawnSync} from 'node:child_process';
import {planWalks,walkReport} from './src/walk-plan.js';
import {exportGodotFiles} from './src/exporter.js';
import {walkGodotScenes} from './godot-walk.mjs';
import {createEditorHarness} from './qa/editor-harness.mjs';
import {badBuilding,build,goodRecipe} from './qa/walk-fixture.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
if(!process.env.GODOT_BIN)throw new Error('Set GODOT_BIN for the walking test');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'walk-engine-'));
const run=(args,status)=>{const r=spawnSync(process.execPath,[path.join(root,'cli.mjs'),...args,'--json'],{cwd:temp,encoding:'utf8',timeout:300000,maxBuffer:64*1024*1024});assert.equal(r.status,status,r.stdout+r.stderr);return JSON.parse(r.stdout);};
const scenes=b=>{const x=exportGodotFiles(b,{collision:true});return {main:x.tscnName,files:[{name:x.tscnName,text:x.tscn},...x.doors.map(d=>({name:d.filename,text:d.tscn}))]};};
const stopped=w=>w.failures.map(m=>m.split(': the walker')[0]).sort();
const server=spawn(process.execPath,[path.join(root,'server.mjs')],{env:{...process.env,PORT:'0'},stdio:['ignore','pipe','pipe']});
try{
  fs.writeFileSync(path.join(temp,'good.json'),JSON.stringify(build(goodRecipe)));fs.writeFileSync(path.join(temp,'bad.json'),JSON.stringify(badBuilding()));
  const demos=fs.readdirSync(path.join(root,'demos')).filter(f=>f.endsWith('.edit.json')).map(f=>{const out=`${f.replace('.edit.json','')}.json`;run(['new','--ops',path.join(root,'demos',f),'--out',out],0);return out;});
  const examples=['twostory','farmhouse','barn_v2','variable_levels','custom_doorways'].map(n=>path.join(root,'examples',`${n}.building.json`));
  const ok=run(['godot-check','good.json',...demos,...examples,'--walk'],0);
  assert.equal(ok.walk.length,1+demos.length+examples.length);assert.equal(ok.walk[0].walked,12);assert.ok(ok.walk.every(w=>w.ok&&w.walked===w.walks));
  console.log(`PASS godot-check --walk: ${ok.walk.reduce((n,w)=>n+w.walked,0)} walks and ${ok.walk.reduce((n,w)=>n+w.probes,0)} standing places over ${ok.walk.length} buildings, demos and examples included`);
  const low=['Floor 1: Low door, one way','Floor 1: Low door, the other way'],steep='Floor 1: Steep stair, up';
  assert.deepEqual(stopped(run(['godot-check','bad.json','--walk'],1).walk[0]),[...low,steep].sort());
  const wide=run(['godot-check','bad.json','good.json','--walk','--walker-margin','0.02'],1).walk;
  assert.deepEqual(stopped(wide[0]),[...low,'Floor 1: Spiral, up',steep].sort(),'the old spiral collision catches a wide margin');assert.ok(!wide[1].failures.some(m=>/piral/.test(m)),'today\'s spirals do not');
  assert.ok(wide[0].failures.some(m=>/against Floor_01\/Geometry\/Stairs\/Staircase_002_Spiral\/WalkableRamp/.test(m)),'the blocking shape is named');
  assert.deepEqual(stopped(run(['godot-check','bad.json','--walk','--walker-slope','55','--walker-height','1.5'],0).walk[0]),[],'a shorter walker with a higher slope limit gets through');
  console.log('PASS faults found: a door too low, a stair too steep, the old spiral collision at a 0.02 m margin; the walker settings decide');

  // The authored plan against scenes that lack its floor, and a room with a low ceiling.
  const house=build(goodRecipe),holed=structuredClone(house);holed.floors[1].autoFloor=false;
  const squat=build([goodRecipe[0],goodRecipe[1],{op:'floor.update',floorId:'floor_1',value:{wallHeight:2.3}}]),tall={height:2.4};
  const cases=[{plan:planWalks(house),...scenes(holed)},{plan:planWalks(squat,tall),...scenes(squat)}];
  for(const physics of ['Jolt Physics','GodotPhysics3D']){
    const [hole,ceiling]=walkGodotScenes({executable:process.env.GODOT_BIN,buildings:cases,physics}).map((r,i)=>walkReport(cases[i].plan,r));
    assert.ok(hole.failures.some(m=>/^Floor 2: no floor to stand on/.test(m)),JSON.stringify(hole.failures));assert.ok(hole.failures.some(m=>/fell through/.test(m)));
    assert.ok(ceiling.lowHeadroom.some(m=>/^Floor 1: a 2\.4 m walker cannot stand on about .*2\.18 m clear \(.*Ceiling/i.test(m)),JSON.stringify(ceiling));
  }
  console.log('PASS a floor missing from the export fails its probes and walks; a low ceiling is listed; Jolt and GodotPhysics agree');

  const base=await new Promise((resolve,reject)=>{let out='';server.stdout.on('data',d=>{out+=d;const m=/http:\/\/\S+/.exec(out);if(m)resolve(m[0]);});server.on('exit',c=>reject(new Error(`server exited ${c}`)));setTimeout(()=>reject(new Error('server start timeout')),15000).unref();});
  const e=await createEditorHarness({fetch:(url,init)=>fetch(base+url,init)});await e.loadBuildingData(badBuilding());
  e.$('#walker-margin').value='0.02';await e.$('#godot-walk-btn').click();
  assert.match(e.$('#walk-status').textContent,/Walking test failed in Godot 4\..*4 of 8 walks finished/);
  assert.deepEqual(e.$('#walk-results').children.slice(0,4).map(li=>li.children[0].textContent),wide[0].failures,'the web lists what the CLI lists');
  const refused=await fetch(`${base}/api/godot-walk`,{method:'POST',headers:{'X-Building-Editor':'1','Content-Type':'application/json'},body:JSON.stringify({files:[{name:'a.tscn',text:'[gd_scene format=3]\n\n[node name="A" type="Node3D"]\n'}],main:'b.tscn',plan:planWalks(house)})});
  assert.equal(refused.status,400);assert.deepEqual(e.errors,[]);
  console.log('PASS web Walk in Godot through the local server lists the same faults as the CLI');
}finally{server.kill();fs.rmSync(temp,{recursive:true,force:true});}
