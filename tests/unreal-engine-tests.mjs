// Optional engine-unreal suite (needs UNREAL_BIN: Unreal Engine 5): the Unreal
// counterpart of the Godot engine suites. unreal-check passes on good exports
// (import, slots, collision, metadata, lights, no translucent Nanite meshes,
// elevator probes) and fails on a
// broken one; building_studio_setup.py applies a full game-layer unreal block
// (qa/validate-unreal-setup.py); unreal-import places a building in a saved
// level and --replace swaps it (qa/unreal-import-level.py); unreal-check
// --render writes every view.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn,spawnSync} from 'node:child_process';
import {createEditorHarness} from '../qa/editor-harness.mjs';
import {badBuilding,besideRecipe,build,goodRecipe} from '../qa/walk-fixture.mjs';
import {elevatorRecipe} from '../qa/elevator-fixture.mjs';
import {curvedWindowFixture} from '../qa/curved-window-fixture.mjs';
import {resolveUnreal,autoViews} from '../unreal-check.mjs';
import {shopRecipe} from '../qa/compiled-feedback-fixture.mjs';
import {readGlb} from '../qa/glb-reader.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
if(!process.env.UNREAL_BIN)throw new Error('Set UNREAL_BIN for the Unreal engine suite');
const unreal=resolveUnreal(process.env.UNREAL_BIN);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'unreal-engine-'));
const cli=(args,expected=0)=>{const r=spawnSync(process.execPath,[path.join(root,'cli.mjs'),...args,'--json'],{cwd:temp,encoding:'utf8',timeout:1800000,maxBuffer:64*1024*1024});assert.equal(r.status,expected,r.stdout+r.stderr);return JSON.parse(r.stdout);};
try{
  fs.writeFileSync(path.join(temp,'lift.edit.json'),JSON.stringify({version:1,operations:elevatorRecipe}));
  cli(['new','--ops','lift.edit.json','--out','lift.json']);
  cli(['export',path.join(root,'examples/farmhouse.building.json'),'--format','glb','--profile','get_probed','--out','good/farmhouse']);
  cli(['export',path.join(root,'examples/stair_ramp_north.building.json'),'--format','glb','--out','good/ramp']);
  cli(['export',path.join(root,'examples/shaped_walls.building.json'),'--format','glb','--out','good/shaped']);
  cli(['export','lift.json','--format','glb','--out','good/lift']);
  // Windows that lean in with a dome: one convex piece of collision per bend.
  fs.writeFileSync(path.join(temp,'dome.json'),JSON.stringify(curvedWindowFixture()));cli(['export','dome.json','--format','glb','--out','good/dome']);
  // L, U and spiral stairs and a ladder: each convex piece must arrive as one in Unreal.
  cli(['new','--ops',path.join(root,'demos/stairwell.edit.json'),'--out','stairwell.json']);cli(['export','stairwell.json','--format','glb','--out','good/stairwell']);
  // 2.2 m landing doors: a probe along the seam between the leaves missed them (MegaCorp).
  fs.writeFileSync(path.join(temp,'lift22.edit.json'),JSON.stringify({version:1,operations:elevatorRecipe.map(o=>o.op==='elevator.add'?{...o,value:{...o.value,doorHeight:2.2}}:o)}));
  cli(['new','--ops','lift22.edit.json','--out','lift22.json']);cli(['export','lift22.json','--format','glb','--out','good/lift22']);
  const ok=cli(['unreal-check','--assets','good','--require-collision']);
  const c=ok.unrealChecks;
  assert.equal(ok.ok,true,JSON.stringify(ok.failures));assert.equal(c.files,7);assert.equal(c.elevators,2);assert.ok(c.elevatorStops>=2&&c.physicsRays===c.elevatorStops*4,'four probes per stop: car floor, each closed landing leaf, the open doorway');
  assert.ok(c.collisionPieces>100&&c.lights>0&&c.meshes>50);
  assert.ok(c.naniteOff>0,'window glass meshes have Nanite off (Nanite cannot draw translucent materials)');
  console.log(`PASS unreal-check (Unreal Engine ${ok.unrealVersion}): ${c.files} buildings, ${c.meshes} meshes, ${c.collisionPieces} collision pieces, ${c.lights} lights, ${c.naniteOff} glass meshes without Nanite, ${c.elevatorStops} elevator stops / ${c.physicsRays} probes, 0 failures`);
  cli(['export','lift.json','--format','glb','--no-collision','--out','broken']);
  const bad=cli(['unreal-check','--assets','broken','--render','--out','broken-renders'],1);
  assert.equal(bad.render.skipped,'checks failed; nothing was rendered or written');assert.equal(fs.existsSync(path.join(temp,'broken-renders')),false);
  assert.ok(bad.failures.some(f=>/car floor not found/.test(f))&&bad.failures.some(f=>/closed landing door \w+ does not block/.test(f)),'a collision-less elevator fails its probes');
  // One folder, a good and a broken copy of the same building (same root name, both at the origin):
  // each is probed against its own import, so the broken one still fails and the good one passes.
  fs.mkdirSync(path.join(temp,'mixed'));
  fs.copyFileSync(path.join(temp,'good','lift','new_building.glb'),path.join(temp,'mixed','a_good.glb'));
  fs.copyFileSync(path.join(temp,'broken','new_building.glb'),path.join(temp,'mixed','b_broken.glb'));
  const mixed=cli(['unreal-check','--assets','mixed'],1);
  assert.ok(mixed.failures.length>0&&mixed.failures.every(f=>f.startsWith('b_broken.glb:')),JSON.stringify(mixed.failures));
  console.log(`PASS unreal-check fails a broken export (${bad.failures.length} probe failures without collision), also beside a good copy of the same building`);

  // building_studio_setup.py with a full unreal block, run twice.
  // The top-level collision rules (NOBODY CAME) put exterior walls on layer 2 and floors on layer 8, which the
  // collisionProfiles layer rules then see; a door filter adds a Pair child to double doors only.
  const layer={version:1,collision:[{part:'exterior_wall',layer:2},{part:'floor',layer:8},{part:'handrail',layer:16},{part:'railing',layer:32}],unreal:{materials:{OutsideFaces:'/Engine/BasicShapes/BasicShapeMaterial',EdgeFaces:'/Engine/BasicShapes/BasicShapeMaterial'},
    // Interior reveals get their own material, exterior ones fall back to EdgeFaces; the first matching rule wins, as in Godot.
    nodeMaterials:[{part:'door_leaf',material:'/Engine/EngineMaterials/WorldGridMaterial'},{part:'door_leaf',material:'/Engine/BasicShapes/BasicShapeMaterial'},{part:'interior_wall',surface:'RevealFaces',material:'/Engine/EngineMaterials/WorldGridMaterial'}],tags:[{part:'roof',tags:['roofs']}],
    collisionProfiles:[{layer:4,profile:'BlockAllDynamic'},{layer:2,profile:'InvisibleWall'},{layer:8,profile:'OverlapAllDynamic'},{layer:16,profile:'OverlapAll'},{layer:32,profile:'BlockAll'}],scripts:{door:'/Script/Engine.ArrowComponent',elevator:'/Script/Engine.BillboardComponent'},
    doorChildren:[{name:'Use',actor:'/Script/Engine.TargetPoint'},{name:'Pair',actor:'/Script/Engine.TargetPoint',door:{leaves:2}}]}};
  fs.writeFileSync(path.join(temp,'layer.json'),JSON.stringify(layer));
  cli(['export',path.join(root,'examples/farmhouse.building.json'),'--out','layer-check','--game-layer',path.join(temp,'layer.json')]);// the same file is valid for Godot too
  const work=path.join(temp,'setup');fs.mkdirSync(work);
  // Sliding doors: Slide and Slide2 are moving parts too.
  const slideDoor=(id,x,extra)=>({op:'opening.add',floorId:'floor_1',id,value:{type:'door',wallId:'r-north',at:{x,z:-4},width:1,height:2.1,doorStyle:'sliding',...extra}});
  fs.writeFileSync(path.join(temp,'slide.edit.json'),JSON.stringify({version:1,operations:[{op:'building.update',value:{name:'Sliders'}},{op:'room.add',floorId:'floor_1',id:'r',value:{minX:-6,maxX:6,minZ:-4,maxZ:4}},slideDoor('one',-3),slideDoor('two',2,{width:1.8,leaves:2})]}));
  cli(['new','--ops','slide.edit.json','--out','slide.json']);cli(['export','slide.json','--format','glb','--out','slide']);
  fs.writeFileSync(path.join(temp,'beside.json'),JSON.stringify({...build(besideRecipe()),name:'Beside'}));cli(['export','beside.json','--format','glb','--out','beside']);
  const files=['good/farmhouse/farmhouse.glb','good/ramp/stair_ramp_north.glb','good/lift/new_building.glb','slide/sliders.glb','beside/beside.glb'].map(f=>path.join(temp,f));
  const uproject=path.join(work,'SetupCheck.uproject');
  fs.writeFileSync(uproject,JSON.stringify({FileVersion:3,Plugins:[{Name:'PythonScriptPlugin',Enabled:true},{Name:'Interchange',Enabled:true},{Name:'InterchangeEditor',Enabled:true}]}));
  fs.writeFileSync(path.join(work,'job.json'),JSON.stringify({files,layer,setup:path.join(root,'unreal','building_studio_setup.py')}));
  const report=path.join(work,'report.json');
  const r=spawnSync(unreal.cmd,[uproject,'-run=pythonscript',`-script=${path.join(root,'qa','validate-unreal-setup.py')}`,'-unattended','-nop4','-nosplash','-stdout'],{env:{...process.env,BUILDING_UNREAL_JOB:path.join(work,'job.json'),BUILDING_UNREAL_REPORT:report},encoding:'utf8',timeout:1800000,maxBuffer:256*1024*1024});
  assert.ok(fs.existsSync(report),(r.stdout||'').split('\n').filter(l=>/LogPython: Error/.test(l)).join('\n'));
  const b=JSON.parse(fs.readFileSync(report,'utf8')).buildings;
  const farm=b['farmhouse.glb'],ramp=b['stair_ramp_north.glb'],lift=b['new_building.glb'],sliders=b['sliders.glb'];
  const {handrails,handrails_profiled,guards,guards_profiled}=b['beside.glb'];assert.deepEqual([handrails,handrails_profiled,guards>0,guards_profiled],[1,1,true,guards],'a handrail rule sets handrails apart from guards');
  assert.equal(sliders.moving,6,'one Slide and a Slide/Slide2 pair, each with its DoorMesh, are Movable');
  for(const [name,x] of Object.entries(b)){
    assert.equal(x.moving_static,0,`${name}: moving parts Movable`);assert.equal(x.group_tagged,x.group_nodes,`${name}: groups become tags`);
    assert.equal(x.outside_bound,x.outside_slots,`${name}: slot materials`);assert.equal(x.door_leaves_bound,x.door_leaves,`${name}: part materials`);
    assert.equal(x.reveal_bound,x.reveal_slots,`${name}: reveals take their own material, else the EdgeFaces one`);
    assert.equal(x.roof_tagged,x.roofs,`${name}: tag rules`);assert.equal(x.door_components,x.door_roots,`${name}: door components`);assert.equal(x.door_children,x.door_roots,`${name}: door children`);
    assert.equal(x.elevator_components,x.elevator_roots,`${name}: elevator components`);assert.equal(x.triggers,x.trigger_nodes,`${name}: trigger boxes`);
    assert.equal(x.layer4_profiled,x.layer4_carriers,`${name}: collision profiles by layer`);
    assert.equal(x.wall_profiled,x.wall_carriers,`${name}: exterior wall carriers profiled through the collision rules`);assert.equal(x.floor_profiled,x.floor_carriers,`${name}: floor carriers too`);
    assert.equal(x.pair_children,x.double_roots,`${name}: double doors get the Pair child`);assert.equal(x.pair_on_single,0,`${name}: single doors do not`);
    assert.deepEqual([x.second.movable,x.second.tags,x.second.triggers,x.second.components,x.second.children],[0,0,0,0,0],`${name}: running again adds nothing`);
  }
  assert.equal(farm.reveal_slots,2,'the one-story farmhouse has exterior and interior reveals');
  assert.ok(farm.group_nodes>=10&&farm.trigger_nodes>0&&farm.layer4_carriers>0&&farm.door_roots>0,'GET PROBED farmhouse: window groups, door triggers, door-layer carriers');
  assert.ok(farm.wall_carriers>0&&farm.floor_carriers>0&&farm.double_roots>0,'the farmhouse has wall and floor carriers and a double door');
  assert.ok(ramp.first.lights>0&&lift.elevator_roots===1&&lift.moving>10);
  console.log(`PASS building_studio_setup.py: tags, Movable parts, ${farm.triggers} trigger boxes, slot/part materials, collision profiles (also through the collision rules), ${farm.door_components} door components and children (Pair on ${farm.double_roots} double doors only), elevator component; idempotent`);

  // unreal-import into an existing project and saved level, then again with --replace.
  const town=path.join(temp,'town');fs.mkdirSync(town);
  const townProject=path.join(town,'Town.uproject');fs.copyFileSync(uproject,townProject);
  const levelScript=path.join(root,'qa','unreal-import-level.py').split(path.sep).join('/');
  const glbFile=path.join(temp,'good','farmhouse','farmhouse.glb'),gltf=readGlb(fs.readFileSync(glbFile)).json,rootName=gltf.nodes[gltf.scenes[0].nodes[0]].name;
  const levelStep=(mode,report)=>{const s=spawnSync(unreal.cmd,[townProject,'-run=pythonscript',`-script=${levelScript}`,'-unattended','-nop4','-nosplash','-stdout'],{env:{...process.env,BUILDING_UNREAL_LEVEL_MODE:mode,BUILDING_UNREAL_LEVEL:'/Game/Maps/Town',BUILDING_UNREAL_ROOT:rootName,BUILDING_UNREAL_CONTENT:'/Game/Buildings/farmhouse',BUILDING_UNREAL_REPORT:report||''},encoding:'utf8',timeout:1800000,maxBuffer:256*1024*1024});
    if(report)assert.ok(fs.existsSync(report),(s.stdout||'').split('\n').filter(l=>/LogPython: Error/.test(l)).join('\n'));};
  levelStep('make');
  const importArgs=['unreal-import',glbFile,'--project',townProject,'--content','/Game/Buildings/farmhouse','--level','/Game/Maps/Town','--location','5000,2000,0','--yaw','90'];
  const first=cli(importArgs).unrealImport;
  assert.equal(first.removed,0);assert.ok(first.actors>20&&first.saved);assert.ok(first.setup.nanite_off>0,'glass meshes set to non-Nanite');
  const again=cli([...importArgs,'--replace','--game-layer',path.join(temp,'layer.json')]).unrealImport;
  assert.ok(again.removed>=first.actors-1,'--replace removes the earlier copy');
  const levelReport=path.join(town,'level.json');levelStep('inspect',levelReport);
  const placed=JSON.parse(fs.readFileSync(levelReport,'utf8'));
  assert.equal(placed.roots.length,1,'one copy after --replace');assert.equal(placed.scene_actors,1);assert.equal(placed.existing,true,'the level keeps its own actors');
  assert.deepEqual(placed.roots[0].location.map(Math.round),[5000,2000,0]);assert.ok(Math.abs(placed.roots[0].yaw-90)<1e-3);
  assert.ok(placed.assets>0&&placed.hinges>0&&placed.hinges_movable,'saved meshes and Movable door hinges');
  console.log(`PASS unreal-import: into a saved level at (5000, 2000, 0) cm, yaw 90; --replace leaves one copy (${again.removed} actors removed), keeps the level's actors, ${placed.assets} assets saved`);

  // The import script's --no-save: the result lists what is left to save; the main entrance is tagged.
  fs.writeFileSync(path.join(temp,'shop.edit.json'),JSON.stringify({version:1,operations:shopRecipe}));
  cli(['new','--ops','shop.edit.json','--out','shop.json']);cli(['export','shop.json','--format','glb','--out','shop']);
  const shopGlb=path.join(temp,'shop',fs.readdirSync(path.join(temp,'shop')).find(f=>f.endsWith('.glb'))),unsavedReport=path.join(town,'unsaved.json');
  const u=spawnSync(unreal.cmd,[townProject,'-run=pythonscript',`-script=${path.join(root,'qa','unreal-import-unsaved.py').split(path.sep).join('/')}`,'-unattended','-nop4','-nosplash','-stdout'],{env:{...process.env,BUILDING_UNREAL_GLB:shopGlb.split(path.sep).join('/'),BUILDING_UNREAL_CONTENT:'/Game/Buildings/shop',BUILDING_UNREAL_LEVEL:'/Game/Maps/Town',BUILDING_UNREAL_REPORT:unsavedReport},encoding:'utf8',timeout:1800000,maxBuffer:256*1024*1024});
  assert.ok(fs.existsSync(unsavedReport),(u.stdout||'').split('\n').filter(l=>/LogPython: Error/.test(l)).join('\n'));
  const unsaved=JSON.parse(fs.readFileSync(unsavedReport,'utf8'));
  assert.equal(unsaved.saved,false);assert.ok(unsaved.unsaved.includes('/Game/Maps/Town')&&unsaved.unsaved.filter(p=>p.startsWith('/Game/Buildings/shop/')).length>5,JSON.stringify(unsaved.unsaved));
  assert.equal(unsaved.main_entrance.length,2,JSON.stringify(unsaved.main_entrance));assert.deepEqual(first.unsaved,[]);
  console.log(`PASS unreal import --no-save: ${unsaved.unsaved.length} packages left to save are listed (the level and its assets); the main entrance door and its marker are tagged main_entrance`);

  // unreal-check FILE --walk: an engine Character walks the same plans as godot-check --walk; the
  // web's Walk in Unreal goes through the local server.
  fs.writeFileSync(path.join(temp,'walk-good.json'),JSON.stringify(build(goodRecipe)));fs.writeFileSync(path.join(temp,'walk-bad.json'),JSON.stringify(badBuilding()));
  const walked=cli(['unreal-check','walk-bad.json','walk-good.json','beside.json','stairwell.json','lift.json',path.join(root,'examples/twostory.building.json'),'--walk'],1).walk;
  assert.deepEqual(walked[0].failures.map(m=>m.split(': the walker')[0]).sort(),['Floor 1: Low door, one way','Floor 1: Low door, the other way','Floor 1: Steep stair, up']);
  assert.equal(walked[1].walked,12);assert.ok(walked.slice(1).every(w=>w.ok&&w.probes>0),JSON.stringify(walked.map(w=>w.failures)));
  const web=spawn(process.execPath,[path.join(root,'server.mjs')],{env:{...process.env,PORT:'0'},stdio:['ignore','pipe','pipe']});
  try{
    const base=await new Promise((resolve,reject)=>{let out='';web.stdout.on('data',d=>{out+=d;const m=/http:\/\/\S+/.exec(out);if(m)resolve(m[0]);});web.on('exit',c=>reject(new Error(`server exited ${c}`)));});
    const e=await createEditorHarness({fetch:(url,init)=>fetch(base+url,init)});await e.loadBuildingData(badBuilding());await e.$('#unreal-walk-btn').click();
    assert.match(e.$('#walk-status').textContent,/Walking test failed in Unreal Engine 5\..*5 of 8 walks finished/);
    assert.deepEqual(e.$('#walk-results').children.slice(0,3).map(li=>li.children[0].textContent.split(': the walker')[0]).sort(),walked[0].failures.map(m=>m.split(': the walker')[0]).sort());
  }finally{web.kill();}
  console.log(`PASS unreal-check --walk: ${walked.reduce((n,w)=>n+w.walked,0)} walks by an Unreal Character over 6 buildings, stacked spirals and doors beside a filled stair included; a low door and a steep stair stop it; the web lists the same`);

  // unreal-check --render: every default view of a building with labelled rooms.
  cli(['export',path.join(root,'examples/courtyard_regions.building.json'),'--format','glb','--out','render-in']);
  const expected=autoViews(readGlb(fs.readFileSync(path.join(temp,'render-in','courtyard_regions.glb'))).json).length;
  fs.writeFileSync(path.join(temp,'one-view.json'),JSON.stringify({views:[{name:'aerial',eye:[20,25,20],look:[0,0,0]},{name:'cut',eye:[20,25,20],look:[0,0,0],hide:['Floor_01']},{name:'leaves',eye:[20,25,20],look:[0,0,0],hide:['*/Hinge']},{name:'typo',eye:[20,25,20],look:[0,0,0],hide:['Flor_01']}]}));
  const rendered=cli(['unreal-check','--assets','render-in','--render','--out','render-out']);
  assert.equal(rendered.render.images,expected);assert.ok(fs.readdirSync(path.join(temp,'render-out')).filter(f=>f.endsWith('.png')).length===expected);
  cli(['export',path.join(root,'examples/twostory.building.json'),'--format','glb','--out','render-doors']);
  const hinges=readGlb(fs.readFileSync(path.join(temp,'render-doors','twostory.glb'))).json.nodes.filter(n=>(n.extras?.godot_name??n.name)==='Hinge').length;
  const rerun=cli(['unreal-check','--assets','render-doors','--render','--out','render-out','--replace','--views',path.join(temp,'one-view.json')]);
  assert.equal(rerun.render.images,4);assert.equal(fs.readdirSync(path.join(temp,'render-out')).filter(f=>f.endsWith('.png')).length,4,'--replace swaps the whole folder');
  const shots=fs.readdirSync(path.join(temp,'render-out')).filter(f=>f.endsWith('.png')).sort(),shot=n=>fs.readFileSync(path.join(temp,'render-out',shots.find(f=>f.endsWith(n))));
  assert.notDeepEqual(shot('__cut.png'),shot('__aerial.png'),'a view hide pattern hides the floor in Unreal too');
  const hidden=Object.fromEntries(JSON.parse(fs.readFileSync(path.join(temp,'render-out','renders.json'),'utf8')).views.map(v=>[v.file.replace(/^.*__|\.png$/g,''),v.hidden]));
  assert.ok(hinges>0&&hidden.leaves===hinges&&hidden.cut===1&&hidden.typo===0&&hidden.aerial===undefined,`hide patterns reach nodes inside door scenes: ${JSON.stringify(hidden)}`);
  console.log(`PASS unreal-check --render: ${expected} views (exterior diagonals, aerial, labelled regions); --replace re-renders into the folder; a view's hide patterns hide nodes`);
}finally{fs.rmSync(temp,{recursive:true,force:true});}
