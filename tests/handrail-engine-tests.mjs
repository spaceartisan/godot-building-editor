// Godot shoves a character sideways off the flights, landings and spirals of
// stairs with and without a handrail: the rail holds it, and without one it
// falls. Then it walks every railed stair up and down. Needs GODOT_BIN.
// Shape, sides, CLI and web checks: handrail-tests.mjs.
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
import {parseWalker,planWalks,walkReport} from '../src/walk-plan.js';
import {walkGodotScenes} from '../godot-walk.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');if(!process.env.GODOT_BIN)throw new Error('Set GODOT_BIN for the handrail shoves');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'handrails-engine-')),blank=makeEmptyBuilding();blank.floors[0].id='floor_1';
const room=(floorId,id)=>({op:'room.add',floorId,id,value:{minX:-7,maxX:7,minZ:-7,maxZ:7}});
// Where to stand (from the centre, climbing north) and which way each shove goes; f is the part of the rise.
// The storey is tall, so that a head does not meet the floor above instead.
const KINDS={
  straight:{value:{width:1.2,run:6,style:'steps',steps:24},spots:[[0,0,.5,-1,0],[0,0,.5,1,0]]},
  ramp:{value:{width:1.6,run:8,style:'ramp'},spots:[[0,0,.5,-1,0],[0,0,.5,1,0]]},
  l:{value:{shape:'l',width:1.2,run:5,crossRun:5,style:'steps',steps:24},spots:[[-1.9,-1.9,.5,-1,0],[-1.9,-1.9,.5,0,-1],[-1.9,-1.9,.5,-.7,-.7],[-.9,-1.9,.5+.5*.4/3.8,0,1]]},
  u:{value:{shape:'u',width:1.2,run:5,gap:.9,style:'steps',steps:24},spots:[[0,-1.9,.5,0,1],[0,-1.9,.5,0,-1],[-1,-1.9,.5,-1,0]]},
  spiral:{value:{shape:'spiral',width:4.2,steps:24},spots:[[0,-1.3,1/3,0,-1],[.9,-.9,.5,.7,-.7],[-.9,-.9,1/6,-.7,-.7]]}};
try{
  const buildings=[],cases=[];
  for(const [kind,{value,spots}] of Object.entries(KINDS))for(const railed of [true,false])for(const style of railed?['two_rail','picket']:['two_rail']){
    const name=`${kind}-${railed?style:'open'}`,r=applyTransaction(prepareDocument(blank).building,{version:1,operations:[{op:'floor.update',floorId:'floor_1',value:{wallHeight:5}},room('floor_1','r'),{op:'floor.add-top',id:'up',aboveFloorId:'floor_1'},room('up','u'),{op:'stair.add',floorId:'floor_1',id:'s',value:{...value,x:0,z:0,direction:'north',blockBelow:false,...(railed?{handrail:{style}}:{})}},{op:'stair.guard',floorId:'floor_1',id:'s'}]});
    assert.equal(r.ok,true,name+JSON.stringify(r.errors));const {rise}=inspectStair(r.building,0,r.building.floors[0].stairs[0]),out=exportGodotFiles(r.building,{collision:true});
    fs.writeFileSync(path.join(temp,`${name}.tscn`),out.tscn);if(railed)buildings.push({name,building:r.building,main:out.tscnName,files:[{name:out.tscnName,text:out.tscn}]});
    spots.forEach(([x,z,f,px,pz],i)=>cases.push({name:`${name} ${i+1}`,scene:`res://${name}.tscn`,at:[x,rise*f,z],push:[px,pz],railed}));
  }
  // A porch 1.26 m above the ground: shoved off the middle of its steps. The ground is only under the steps' foot.
  for(const railed of [true,false])for(const [edge,centre,push] of [['maxZ',[10,2.84],[1,0]],['maxX',[12.84,0],[0,1]]]){
    const name=`porch-${edge}-${railed?'railed':'open'}`,r=applyTransaction(prepareDocument(blank).building,{version:1,operations:[room('floor_1','r'),{op:'platform.add',floorId:'floor_1',id:'p',value:{kind:'deck',minX:8,maxX:12,minZ:-2,maxZ:2,height:1.26,steps:{edge,width:1.4,...(railed?{handrail:{sides:'both'}}:{})}}}]});
    assert.equal(r.ok,true,name+JSON.stringify(r.errors));const out=exportGodotFiles(r.building,{collision:true});fs.writeFileSync(path.join(temp,`${name}.tscn`),out.tscn);
    if(railed)buildings.push({name,building:r.building,main:out.tscnName,files:[{name:out.tscnName,text:out.tscn}]});
    for(const s of [1,-1])cases.push({name:`${name} ${s}`,scene:`res://${name}.tscn`,at:[centre[0],.72,centre[1]],push:push.map(v=>v*s),railed});
  }
  // A stair between two walls with rails on both: the walls hold a shove, and the slim rails leave room to walk.
  {
    const wall=(floorId,id,x)=>({op:'wall.add',floorId,id,value:{a:{x,z:2.6},b:{x,z:-2.6}}}),r=applyTransaction(prepareDocument(blank).building,{version:1,operations:[room('floor_1','r'),{op:'floor.add-top',id:'up',aboveFloorId:'floor_1'},room('up','u'),...['floor_1','up'].flatMap(f=>[wall(f,f+'w',-.6),wall(f,f+'e',.6)]),{op:'stair.add',floorId:'floor_1',id:'s',value:{width:1.2,run:4.4,style:'steps',steps:17,x:0,z:0,direction:'north',handrail:{wallRail:true}}}]});
    assert.equal(r.ok,true,JSON.stringify(r.errors));const h=inspectStair(r.building,0,r.building.floors[0].stairs[0]).handrail;assert.equal(h.wallRails.length,2);const out=exportGodotFiles(r.building,{collision:true});buildings.push({name:'wall-rails',building:r.building,main:out.tscnName,files:[{name:out.tscnName,text:out.tscn}]});
  }
  fs.writeFileSync(path.join(temp,'cases.json'),JSON.stringify(cases));fs.copyFileSync(path.join(root,'qa/validate-handrails.gd'),path.join(temp,'check.gd'));
  for(const engine of ['GodotPhysics3D','Jolt Physics']){
    fs.writeFileSync(path.join(temp,'project.godot'),`config_version=5\n[application]\nconfig/name="Handrails"\n[physics]\n3d/physics_engine="${engine}"\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n`);
    const r=spawnSync(process.env.GODOT_BIN,['--headless','--fixed-fps','60','--quit-after','9000','--path',temp,'--script','check.gd'],{encoding:'utf8',timeout:90000,maxBuffer:4000000});
    assert.equal(r.status,0,r.stdout+r.stderr);assert.doesNotMatch(r.stderr||'',/SCRIPT ERROR|ERROR:/);assert.match(r.stdout,new RegExp(`HANDRAILS: ${cases.length} shoves; 0 failures`));
    for(const margin of ['0.001','0.02']){
      const plans=buildings.map(b=>({...b,plan:planWalks(b.building,parseWalker({margin}))})),results=walkGodotScenes({executable:process.env.GODOT_BIN,buildings:plans,physics:engine});
      plans.forEach((b,i)=>{const report=walkReport(b.plan,results[i]);assert.deepEqual(report.failures,[],`${engine} ${margin} ${b.name}`);assert.ok(b.plan.walks.length>=2,b.name);});
    }
    console.log(`PASS ${engine}: ${cases.length} shoves held by a handrail and falling without one; ${buildings.length} railed stairs walked up and down at two collision margins`);
  }
}finally{fs.rmSync(temp,{recursive:true,force:true});}
