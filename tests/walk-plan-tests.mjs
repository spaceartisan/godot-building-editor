// The walking test without an engine: the shared plan (stairs, doors, platform
// steps, standing probes), walker settings, the report's wording, CLI usage
// errors, the server's endpoints and the web editor's request and results.
// The walks themselves: walk-engine-tests.mjs and unreal-engine-tests.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn,spawnSync} from 'node:child_process';
import {WALKER_DEFAULTS,checkWalkPlan,parseWalker,planWalks,walkReport,walkSummary} from '../src/walk-plan.js';
import {projectPhysics} from '../godot-walk.mjs';
import {createEditorHarness} from '../qa/editor-harness.mjs';
import {badBuilding,badRecipe,besideRecipe,build,goodRecipe} from '../qa/walk-fixture.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'walk-plan-'));
const env={...process.env};delete env.GODOT_BIN;delete env.UNREAL_BIN;
try{
  const good=build(goodRecipe),plan=planWalks(good),names=plan.walks.map(w=>w.name);
  for(const name of ['Floor 1: Main stair, up','Floor 1: Main stair, down','Floor 1: Spiral, up','Floor 2: Upper spiral, down','Floor 1: Front door, one way','Floor 1: Front door, the other way','Floor 1: steps of Stage, up','Floor 1: steps of Stage, down'])assert.ok(names.includes(name),name+names.join('; '));
  assert.equal(names.length,12);assert.deepEqual(plan.skipped.map(s=>s.name),['Floor 2: Ladder']);
  const find=name=>plan.walks.find(w=>w.name===name),up=find('Floor 1: Main stair, up'),down=find('Floor 1: Main stair, down'),front=find('Floor 1: Front door, one way');
  assert.deepEqual(up.path.slice().reverse(),down.path);assert.deepEqual([up.startY,up.endY],[down.endY,down.startY]);assert.ok(up.endY>2.5&&!up.step,'stairs are walked without stepping up');
  assert.equal(front.pads.length,1,'open ground is not exported: the outside end gets one pad');assert.ok(front.pads[0].y<front.startY&&front.step);
  assert.ok(find('Floor 1: steps of Stage, up').endY-find('Floor 1: steps of Stage, up').startY>.59);
  assert.ok(plan.probes.length>800&&new Set(plan.probes.map(p=>p[3])).size===3);assert.deepEqual(planWalks(good),plan,'the plan is repeatable');
  assert.equal(planWalks(build([goodRecipe[0]])).skipped.at(-1).name,'Places to stand','a closed box says why nothing was probed');
  const bad=planWalks(badBuilding());assert.match(bad.skipped.find(s=>/Thin door/.test(s.name)).reason,/0\.55 m wide, too narrow for a 0\.6 m wide walker/);
  assert.ok(planWalks(badBuilding(),parseWalker({radius:.2})).walks.some(w=>/Thin door/.test(w.name)),'a slimmer walker tries the thin door');
  console.log(`PASS walk plan: ${plan.walks.length} walks both ways over stairs, doors and platform steps, ${plan.probes.length} standing places on 3 floors, ladders and thin doors listed`);

  // Walks end short of a stair's filled space and its handrail, a body's width clear; without them they go on.
  const reach=(b,label)=>Math.min(...planWalks(b).walks.filter(w=>w.name===`Floor 1: ${label}, one way`).flatMap(w=>w.path.map(p=>Math.abs(p[0])))),beside=build(besideRecipe());
  const open=structuredClone(beside);open.floors[0].stairs[0].blockBelow=false;delete open.floors[0].stairs[0].handrail;
  const railless=structuredClone(beside);delete railless.floors[0].stairs[0].handrail;
  for(const [b,label,clear] of [[beside,'Store door',.6],[railless,'Store door',.6],[beside,'Workshop door',.6]]){const x=reach(b,label);assert.ok(x>clear+.3&&x<clear+.75,`${label}: ${x}`);}
  assert.ok(reach(open,'Store door')<=reach(beside,'Store door')+1e-9);
  // A stair that leaves no room to get through the door is not planned away: the walk still runs into it.
  const tight=build(besideRecipe(.35)),into=reach(tight,'Store door');assert.ok(into<.9,`${into}`);assert.equal(planWalks(tight).walks.length,planWalks(beside).walks.length);
  console.log('PASS doors beside a stair: walks end clear of the filled space and the handrail, and still run into a stair that blocks the door');

  assert.deepEqual(parseWalker({radius:' ',height:undefined}),WALKER_DEFAULTS);assert.deepEqual(parseWalker({radius:'.4',margin:'0.02',slope:'50',height:'2'}),{...WALKER_DEFAULTS,radius:.4,margin:.02,slope:50,height:2});
  for(const [values,message] of [[{radius:2},/radius must be a number from 0\.1 to 1/],[{height:'tall'},/height/],[{slope:90},/slope/],[{margin:1},/margin/],[{radius:.5,height:.8},/twice its radius/]])assert.throws(()=>parseWalker(values),message);
  assert.equal(checkWalkPlan(JSON.parse(JSON.stringify(plan))).walks.length,12);
  for(const change of [p=>{p.version=2;},p=>{p.walks[0].path=[[0,0]];},p=>{p.walks[0].path[0]=[0,'x'];},p=>{p.walks[0].pads=[{}];},p=>{p.probes[0]=[0,0];},p=>{p.walker.radius=9;},p=>{p.walks=null;}]){const p=JSON.parse(JSON.stringify(plan));change(p);assert.throws(()=>checkWalkPlan(p),/Walk plan/);}
  fs.writeFileSync(path.join(temp,'project.godot'),'[physics]\n3d/physics_engine="GodotPhysics3D"\n');assert.equal(projectPhysics(temp),'GodotPhysics3D');assert.equal(projectPhysics(null),'Jolt Physics');
  fs.writeFileSync(path.join(temp,'project.godot'),'[physics]\n');assert.equal(projectPhysics(temp),'GodotPhysics3D');
  console.log('PASS walker settings, refused plans, and the physics engine of --project');

  const result=()=>({walks:plan.walks.map(w=>({ok:true,at:[0,0,0],fell:false,blocker:''})),missing:[],low:[]});
  let r=walkReport(plan,result());assert.equal(r.ok,true);assert.match(walkSummary(r),/^12 of 12 walks finished · \d+ places to stand checked · 0 failures · 1 not walked$/);
  const broken=result();broken.walks[0]={ok:false,at:[1,.5,-2],fell:false,blocker:'Post'};broken.walks[1]={ok:false,at:[1,-3,-2],fell:true,blocker:'Post'};broken.missing=[0,1];broken.low=[[2,1.7,'Beam'],[3,1.2,'Duct']];
  r=walkReport(plan,broken);assert.equal(r.ok,false);assert.equal(r.failures.length,3);
  assert.equal(r.failures[0],`${names[0]}: the walker stopped at (1, 0.5, -2) against Post`);assert.match(r.failures[1],/fell through at \(1, -3, -2\)$/);assert.match(r.failures[2],/no floor to stand on at 2 of its probes \(about 0\.5 m²\)/);
  assert.equal(r.lowHeadroom.length,1);assert.match(r.lowHeadroom[0],/1\.20 m clear \(Duct\)/);assert.deepEqual(r.issues[0].target,plan.walks[0].target);
  assert.throws(()=>walkReport(plan,{walks:[]}),/reported 0 of 12/);
  console.log('PASS report: stopped, fell through, missing floor and low headroom, the same words for both engines');

  fs.writeFileSync(path.join(temp,'bad.json'),JSON.stringify(badBuilding()));
  const run=(args,status)=>{const c=spawnSync(process.execPath,[path.join(root,'cli.mjs'),...args,'--json'],{cwd:temp,env,encoding:'utf8',timeout:60000});assert.equal(c.status,status,c.stdout+c.stderr);return JSON.parse(c.stdout).error;};
  for(const command of ['godot-check','unreal-check']){
    assert.match(run([command,'--assets','x','--walk'],2),/--walk needs building files/);assert.match(run([command,'bad.json','--walker-height','2'],2),/--walker-height requires --walk/);
    assert.match(run([command,'bad.json','--walk','--walker-slope','99'],2),/slope must be a number from 10 to 80/);assert.match(run([command,'bad.json','--walk'],3),/_BIN/);
    assert.match(run([command,'bad.json','--assets','x'],2),/not both/);
  }
  run(['unreal-check','bad.json','--walk','--walker-margin','0.02'],2);
  console.log('PASS CLI: --walk and --walker-* usage errors for godot-check and unreal-check');

  const server=spawn(process.execPath,[path.join(root,'server.mjs')],{env:{...env,PORT:'0'},stdio:['ignore','pipe','pipe']});
  try{
    const base=await new Promise((resolve,reject)=>{let out='';server.stdout.on('data',d=>{out+=d;const m=/http:\/\/\S+/.exec(out);if(m)resolve(m[0]);});server.on('exit',c=>reject(new Error(`server exited ${c}`)));setTimeout(()=>reject(new Error('server start timeout')),15000).unref();});
    for(const [engine,variable] of [['godot','GODOT_BIN'],['unreal','UNREAL_BIN']]){
      const post=await fetch(`${base}/api/${engine}-walk`,{method:'POST',headers:{'X-Building-Editor':'1','Content-Type':'application/json'},body:'{}'});
      assert.equal(post.status,503);assert.match((await post.json()).error,new RegExp(`${variable}.*to walk in`));
      assert.equal((await fetch(`${base}/api/${engine}-walk`,{method:'POST',body:'{}'})).status,403);
    }
  }finally{server.kill();}
  console.log('PASS server: /api/godot-walk and /api/unreal-walk need the engine and the editor header');

  // Web: the posted plan is the CLI's; the answer is listed with buttons to the faulty objects.
  const calls=[],e=await createEditorHarness({fetch:async(url,init)=>{const body=JSON.parse(init.body);calls.push({url,body});
    return {ok:true,status:200,json:async()=>({ok:true,engineVersion:'9.9',result:{walks:body.plan.walks.map(w=>({ok:!/Low door/.test(w.name),at:[3,0,4.6],fell:false,blocker:'Lintel'})),missing:[],low:[[0,1.5,'Beam']]}})};}});
  await e.loadBuildingData(badBuilding());
  await e.$('#godot-walk-btn').click();
  assert.equal(calls[0].url,'/api/godot-walk');assert.deepEqual(calls[0].body.plan,JSON.parse(JSON.stringify(planWalks(e.snapshot()))),'the web posts the plan the CLI walks');
  assert.ok(calls[0].body.files.some(f=>f.name===calls[0].body.main));
  assert.match(e.$('#walk-status').textContent,/Walking test failed in Godot 9\.9: 6 of 8 walks finished/);
  const lines=e.$('#walk-results').children;assert.equal(lines.length,4);assert.match(lines[0].children[0].textContent,/Low door, one way: the walker stopped at \(3, 0, 4\.6\) against Lintel/);assert.ok(lines[0].children.length>1,'a button leads to the door');
  assert.match(lines[2].children[0].textContent,/Low headroom\. Floor 1/);assert.match(lines[3].children[0].textContent,/Not walked\. Floor 1: Thin door/);
  e.$('#walker-radius').value='0.2';e.$('#walker-slope').value='60';await e.$('#unreal-walk-btn').click();
  assert.equal(calls[1].url,'/api/unreal-walk');assert.ok(calls[1].body.glb.length>1000);assert.equal(calls[1].body.plan.walker.radius,.2);assert.equal(calls[1].body.plan.walker.slope,60);assert.match(e.$('#walk-status').textContent,/Unreal Engine 9\.9/);
  e.$('#walker-radius').value='7';await e.$('#godot-walk-btn').click();assert.equal(calls.length,2);assert.match(e.$('#walk-status').textContent,/radius must be a number/);
  assert.deepEqual(e.errors,[]);
  console.log('PASS web: Walk in Godot and Walk in Unreal post the CLI plan and the walker fields, and list faults with a button to each object');
}finally{fs.rmSync(temp,{recursive:true,force:true});}
