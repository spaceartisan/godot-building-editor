// Godot walks every turning stair: a capsule character goes up and back down
// each L, U and spiral stair in all directions and turns, past its guards, and
// through two spirals stacked in a stairwell. Under Jolt it also runs up the
// spirals with a wide collision margin, which used to catch between pieces.
// Plan, solids, CLI and web checks: stair-shape-tests.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {applyTransaction} from '../src/transactions.js';
import {prepareDocument,inspectStair} from '../src/diagnostics.js';
import {makeEmptyBuilding} from '../src/model.js';
import {exportGodotFiles} from '../src/exporter.js';
import {stairEnds,stairPlanLines} from '../src/stair-layouts.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
if(!process.env.GODOT_BIN)throw new Error('Set GODOT_BIN for the turning stair walks');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'stair-shapes-engine-'));
const KINDS={l:{shape:'l',width:1.2,run:3.8,crossRun:3.6,style:'steps',steps:16},lramp:{shape:'l',width:1.4,run:4.4,crossRun:4,style:'ramp',blockBelow:false},u:{shape:'u',width:1.2,run:4.2,gap:.1,style:'steps',steps:16},spiral:{shape:'spiral',width:2.4,steps:16,blockBelow:true},ladder:{style:'ladder'}};
const path_=name=>path.join(temp,`${name}.tscn`);
try{
  const b=makeEmptyBuilding();b.floors[0].id='floor_1';const blank=prepareDocument(b).building,cases=[];
  for(const [kind,value] of Object.entries(KINDS))for(const direction of ['north','south','east','west'])for(const turn of kind==='ladder'?[undefined]:['left','right']){
    const name=[kind,direction,turn].filter(Boolean).join('-'),r=applyTransaction(blank,{version:1,operations:[
      {op:'room.add',floorId:'floor_1',id:'r',value:{minX:-6,maxX:6,minZ:-6,maxZ:6}},{op:'floor.add-top',id:'up',aboveFloorId:'floor_1'},{op:'room.add',floorId:'up',id:'u',value:{minX:-6,maxX:6,minZ:-6,maxZ:6}},
      {op:'stair.add',floorId:'floor_1',id:'s',value:{...value,direction,...(turn?{turn}:{}),x:.5,z:-.25}},{op:'stair.guard',floorId:'floor_1',id:'s'}]});
    assert.equal(r.ok,true,name+JSON.stringify(r.errors));
    const stair=r.building.floors[0].stairs[0],{bottom,top}=stairEnds(stair),line=stairPlanLines(stair).path,first=line[0],last=line.at(-1);
    // The walking line, from 0.8 m before the first step to 0.8 m past the last.
    const points=[{x:first.x-bottom.dir.x*.8,z:first.z-bottom.dir.z*.8},...line,{x:last.x+top.dir.x*.8,z:last.z+top.dir.z*.8}].map(p=>[p.x,p.z]);
    const {bottomY,topY}=inspectStair(r.building,0,stair);assert.ok(topY>bottomY,name);
    fs.writeFileSync(path.join(temp,`${name}.tscn`),exportGodotFiles(r.building,{collision:true}).tscn);
    cases.push({name,scene:`res://${name}.tscn`,ladder:kind==='ladder',path:points,bottomY,topY,rise:topY-bottomY,margin:.001,speed:2});
  }
  // Two spirals on top of each other, guarded: up the first, across its landing and up the second.
  for(const turn of ['left','right']){
    const name=`stacked-${turn}`,room=(floorId,id)=>({op:'room.add',floorId,id,value:{minX:-6,maxX:6,minZ:-6,maxZ:6}}),stair=(floorId,id)=>({op:'stair.add',floorId,id,value:{shape:'spiral',width:2.7,steps:18,direction:'east',turn,x:1,z:1}});
    const r=applyTransaction(blank,{version:1,operations:[room('floor_1','r'),{op:'floor.add-top',id:'up',aboveFloorId:'floor_1'},room('up','u'),{op:'floor.add-top',id:'top',aboveFloorId:'up'},room('top','t'),stair('floor_1','s'),stair('up','s2'),{op:'stair.guard',floorId:'floor_1',id:'s'},{op:'stair.guard',floorId:'up',id:'s2'}]});
    assert.equal(r.ok,true,name+JSON.stringify(r.errors));
    const s=r.building.floors[0].stairs[0],{bottom,top}=stairEnds(s),line=stairPlanLines(s).path,mid=Math.hypot(bottom.x-s.x,bottom.z-s.z),off=(p,d,k)=>({x:p.x+d.x*k,z:p.z+d.z*k});
    const path=[off(line[0],bottom.dir,-.8),...line,off(line.at(-1),top.dir,mid),...line,off(line.at(-1),top.dir,.8)].map(p=>[p.x,p.z]);
    fs.writeFileSync(path_(name),exportGodotFiles(r.building,{collision:true}).tscn);
    cases.push({name,scene:`res://${name}.tscn`,ladder:false,path,bottomY:0,topY:inspectStair(r.building,1,r.building.floors[1].stairs[0]).topY,rise:0,margin:.001,speed:2});
  }
  fs.copyFileSync(path.join(root,'qa/validate-stair-shapes.gd'),path.join(temp,'check.gd'));
  const jolt=cases.filter(c=>/^(spiral|stacked)/.test(c.name)).flatMap(c=>[[.001,2],[.02,2],[.02,4.4]].map(([margin,speed])=>({...c,margin,speed})));
  for(const [engine,list,summary] of [['GodotPhysics3D',cases,/STAIR SHAPES: 68 walks; 4 ladders; 0 failures/],['Jolt Physics',jolt,/STAIR SHAPES: 60 walks; 0 ladders; 0 failures/]]){
  fs.writeFileSync(path.join(temp,'cases.json'),JSON.stringify(list));
  fs.writeFileSync(path.join(temp,'project.godot'),'config_version=5\n[application]\nconfig/name="Turning stairs"\n[physics]\n3d/physics_engine="'+engine+'"\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n[debug]\ngdscript/warnings/treat_warnings_as_errors=true\n');
  // --fixed-fps runs the walks as fast as the machine can step physics.
  const r=spawnSync(process.env.GODOT_BIN,['--headless','--fixed-fps','60','--quit-after','8000','--path',temp,'--script','check.gd'],{encoding:'utf8',timeout:90000,maxBuffer:4000000});
  assert.equal(r.status,0,r.stdout+r.stderr);assert.doesNotMatch(r.stderr||'',/SCRIPT ERROR|ERROR:/);assert.match(r.stdout,summary,engine);
  console.log(`PASS ${engine}: ${r.stdout.match(/STAIR SHAPES.*/)[0]}`);
  }
  console.log('PASS a 0.3 m capsule climbs and descends every L, U and spiral stair past its guards and two stacked spirals, also at 4.4 m/s with a 0.02 m margin; ladders have an open hatch and floor at both climb markers');
}finally{fs.rmSync(temp,{recursive:true,force:true});}
