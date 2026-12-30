// The walking test in Godot: godot-check --walk passes a building with every
// kind of walk, and finds a low door, a steep stair, the old spiral collision
// at a wide margin, a missing floor and a low ceiling; the web route agrees.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn,spawnSync} from 'node:child_process';
import {planWalks,walkReport} from '../src/walk-plan.js';
import {exportGodotFiles} from '../src/exporter.js';
import {walkGodotScenes} from '../godot-walk.mjs';
import {createEditorHarness} from '../qa/editor-harness.mjs';
import {badBuilding,besideRecipe,build,goodRecipe} from '../qa/walk-fixture.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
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
  assert.deepEqual(stopped(wide[0]),[...low,'Floor 1: Spiral, up',steep].sort(),'the old spiral collision catches a wide margin');assert.deepEqual(wide[1].failures,[],'today\'s stairs do not');
  assert.ok(wide[0].failures.some(m=>/against Floor_01\/Geometry\/Stairs\/Staircase_002_Spiral\/WalkableRamp/.test(m)),'the blocking shape is named');
  assert.deepEqual(stopped(run(['godot-check','bad.json','--walk','--walker-slope','55','--walker-height','1.5'],0).walk[0]),[],'a shorter walker with a higher slope limit gets through');
  console.log('PASS faults found: a door too low, a stair too steep, the old spiral collision at a 0.02 m margin; the walker settings decide');

  // Doors 1.05 m from a filled stair with handrails (GeminiGame), and too close to one.
  fs.writeFileSync(path.join(temp,'beside.json'),JSON.stringify(build(besideRecipe())));fs.writeFileSync(path.join(temp,'tight.json'),JSON.stringify(build(besideRecipe(.35))));
  const [roomy,tight]=run(['godot-check','beside.json','tight.json','--walk'],1).walk;assert.deepEqual(roomy.failures,[]);assert.equal(roomy.walked,8);
  assert.ok(stopped(tight).some(m=>/Store door/.test(m))&&stopped(tight).some(m=>/Workshop door/.test(m)),JSON.stringify(tight.failures));
  console.log('PASS doors beside a filled stair and its handrail are walked; a door the stair blocks still fails');

  // Every stair kind at the margins and body widths games use, in both physics engines.
  const kinds=[{x:-7,run:3.2},{x:-4,run:3.6,style:'ramp',direction:'south'},{x:-1,run:5},{x:3,z:-5,run:3.4,crossRun:3.4,shape:'l'},{x:7,z:-5,run:4,crossRun:3.6,shape:'l',turn:'left',style:'ramp'},{x:3,z:2,run:3.2,shape:'u'},{x:7,z:2,run:3.8,shape:'u',turn:'left',style:'ramp'}];
  const hall=()=>({minX:-9,maxX:9,minZ:-9,maxZ:9}),stairs=build([{op:'room.add',floorId:'floor_1',id:'a',value:hall()},{op:'opening.add',floorId:'floor_1',id:'d',value:{type:'door',wallId:'a-south',at:{x:0,z:9},width:1.1,height:2.1}},{op:'floor.add-top',id:'f2',aboveFloorId:'floor_1'},{op:'room.add',floorId:'f2',id:'b',value:hall()},
    ...kinds.map((v,i)=>({op:'stair.add',floorId:'floor_1',id:`k${i}`,value:{label:`${v.shape||'straight'} ${i}`,z:0,width:1.2,direction:'north',style:'steps',...v}}))]);
  const sweep=[.001,.01,.02,.04].flatMap(margin=>[.2,.3,.4].map(radius=>({plan:{...planWalks(stairs,{margin,radius}),probes:[]},...scenes(stairs)})));
  for(const physics of ['Jolt Physics','GodotPhysics3D'])walkGodotScenes({executable:process.env.GODOT_BIN,buildings:sweep,physics}).forEach((r,i)=>{
    const q=walkReport(sweep[i].plan,r);assert.equal(q.walks,16);assert.deepEqual(q.failures,[],`${physics}, margin ${sweep[i].plan.walker.margin}, radius ${sweep[i].plan.walker.radius}`);
  });
  console.log('PASS straight, L and U stairs: no catch at the top at margins 0.001 to 0.04 m and radii 0.2 to 0.4 m, in Jolt and GodotPhysics');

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
