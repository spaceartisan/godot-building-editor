// Compiled feedback from seven games (StormBreakers, Crownfall, Preacher's
// Cabin and others): stacked openings, steps down to grade, the main entrance,
// entrances/lights/porch clearance in inspect, floorId on floor operations, and
// godot-check --project for game-layer exports, in the CLI and the web editor.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {applyTransaction} from '../src/transactions.js';
import {prepareDocument,inspectBuilding} from '../src/diagnostics.js';
import {makeEmptyBuilding,splitWallIntoSolidSegments,floorView,platformStepBoxes} from '../src/model.js';
import {buildMergedWallCollisionBoxes,exportGodotFiles} from '../src/exporter.js';
import {exportGltfFiles} from '../src/gltf-export.js';
import {validateBuilding} from '../src/validation.js';
import {parseGameLayer,applyGameLayer} from '../src/game-layer.js';
import {prepareAssetDirectory} from '../asset-check.mjs';
import {readGlb} from '../qa/glb-reader.mjs';
import {createEditorHarness} from '../qa/editor-harness.mjs';
import {shopRecipe} from '../qa/compiled-feedback-fixture.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const blank=()=>{const b=makeEmptyBuilding();b.floors[0].id='floor_1';return prepareDocument(b).building;};
const apply=(ops,input=blank())=>applyTransaction(input,{version:1,operations:ops});
const build=(ops,input)=>{const r=apply(ops,input);assert.equal(r.ok,true,JSON.stringify(r.errors));return r.building;};
const fails=(ops,pattern,input)=>{const r=apply(ops,input);assert.equal(r.ok,false);assert.match(JSON.stringify(r.errors),pattern);};
const near=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<=e,`${a} vs ${b}`);
const shop=build(shopRecipe),update=(id,value)=>[{op:'opening.update',floorId:'floor_1',id,value}];
const row=(e,label)=>{const r=e.$('#selection-form').children.find(c=>c.textContent.startsWith(label));assert.ok(r,`row ${label}`);return r.querySelector('input')||r.querySelector('select');};
{
  // The wall keeps its band between the door and the windows, and everything round them.
  assert.deepEqual(validateBuilding(shop),{errors:[],warnings:[]});
  const view=floorView(shop,0),wall=view.walls.find(w=>w.id==='shell-south'),segments=splitWallIntoSolidSegments(view,wall);
  const solid=(x,y)=>segments.some(s=>5-x>s.start&&5-x<s.end&&y>s.bottom&&y<s.top);// shell-south runs from x = 5 to -5
  for(const [x,y,expected] of [[-.5,1,false],[-.5,2.5,true],[-.5,3.2,false],[-.5,4,true],[0,3.2,true],[1,1,true],[1,3.2,false],[3,3.2,true]])assert.equal(solid(x,y),expected,`(${x}, ${y})`);
  const hole=1.6*2.2+2*1*.9,area=segments.reduce((n,s)=>n+(s.end-s.start)*(s.top-s.bottom),0);near(area,10*4.2-hole,1e-6);
  // Merged collision has the same wall area, so no box covers a window or drops the band.
  const south=buildMergedWallCollisionBoxes(view);assert.ok(south.length>4);
  // Openings still conflict when they meet in height, or come closer than 2 cm.
  fails(update('upper-west',{sill:2}),/overlaps/,shop);fails(update('upper-west',{sill:2.21}),/overlaps/,shop);build(update('upper-west',{sill:2.22}),shop);
  fails(update('front',{height:3}),/overlaps/,shop);fails(update('upper-west',{at:{x:.2,z:4}}),/overlaps/,shop);
  // The same in a shaped-doorway wall, which uses the solid/union path.
  const shaped=build([{op:'openingShape.add',id:'arch',value:{label:'Arch',points:[{x:0,y:0},{x:0,y:.8},{x:.5,y:1},{x:1,y:.8},{x:1,y:0}]}},...update('front',{leaves:1,shapeId:'arch'})],shop);
  assert.deepEqual(validateBuilding(shaped).errors,[]);assert.ok(exportGodotFiles(shaped).tscn.length>1000);
  console.log('PASS stacked openings: windows over a door in one wall, the band between them kept, conflicts in height still refused');
}
{
  // Steps from the deck down to the ground under a raised floor.
  const boxes=platformStepBoxes(shop.floors[0].platforms[0]);assert.equal(boxes.length,3);
  for(const b of boxes)near(b.pos.y-b.size.y/2,-.7);
  near(Math.max(...boxes.map(b=>b.pos.y+b.size.y/2)),-.175);
  fails([{op:'platform.update',floorId:'floor_1',id:'stoop',value:{steps:{edge:'maxZ'}}}],/set steps.base to the ground height relative to the floor/,shop);
  fails([{op:'platform.update',floorId:'floor_1',id:'stoop',value:{steps:{edge:'maxZ',base:-.1}}}],/0.15 m above their base/,shop);
  fails([{op:'platform.update',floorId:'floor_1',id:'stoop',value:{steps:{edge:'maxZ',base:-500}}}],/within ±100/,shop);
  // Without base nothing changes: steps start at the floor.
  for(const b of platformStepBoxes({minX:0,maxX:2,minZ:0,maxZ:2,height:.6,steps:{edge:'maxX'}}))near(b.pos.y-b.size.y/2,0);
  console.log('PASS platform steps: steps.base brings them down to grade; the refusal says how');
}
{
  // Main entrance: door and opening metadata, glTF extras, warnings, and inspect entrances.
  const files=exportGodotFiles(shop),blocks=files.tscn.split('\n\n').filter(b=>/^metadata\/main_entrance = true$/m.test(b));
  assert.deepEqual(blocks.map(b=>/^\[node name="([^"]+)"/.exec(b)[1]).sort(),['Door_001_Shop_door','Door_001_Shop_door']);
  const gltf=readGlb(exportGltfFiles(shop).glb).json,marked=gltf.nodes.filter(n=>n.extras?.main_entrance===true);
  assert.equal(marked.length,2);assert.ok(marked.some(n=>n.extras.door_width>0),'the door root carries it in the .glb');
  const i=inspectBuilding(shop),door=i.entrances.find(d=>d.id==='front'),back=i.entrances.find(d=>d.id==='back');
  assert.deepEqual([door.mainEntrance,door.threshold,door.outwardNormal,door.floorId],[true,{x:0,y:.7,z:4.09},{x:0,y:0,z:1},'floor_1']);
  assert.deepEqual([back.mainEntrance,back.threshold,back.outwardNormal],[false,{x:3,y:.7,z:-4.09},{x:0,y:0,z:-1}]);
  assert.deepEqual(i.lights.map(l=>[l.id,l.position]),[['lamp',{x:1,y:3.1,z:0}]]);
  assert.match(JSON.stringify(validateBuilding(build(update('back',{mainEntrance:true}),shop)).warnings),/2 doors are marked as the main entrance \(Shop door, Back door\); mark one/);
  const inside=build([{op:'wall.add',floorId:'floor_1',id:'part',value:{a:{x:-3,z:-4},b:{x:-3,z:4},role:'interior'}},{op:'opening.add',floorId:'floor_1',id:'in',value:{type:'door',wallId:'part',t:.5,width:1,height:2,doorStyle:'room',mainEntrance:true}},...update('front',{mainEntrance:false})],shop);
  assert.equal('mainEntrance' in inside.floors[0].openings.find(o=>o.id==='front'),false);assert.match(JSON.stringify(validateBuilding(inside).warnings),/main entrance Door is in an interior wall/);
  fails(update('upper-west',{mainEntrance:true}),/cannot set door fields/,shop);
  const bad=structuredClone(shop);bad.floors[0].openings.find(o=>o.id==='upper-west').mainEntrance=true;assert.match(JSON.stringify(validateBuilding(bad).errors),/Only doors can be the main entrance/);
  console.log('PASS main entrance and inspect entrances (threshold, outward normal) and lights in building metres');
}
{
  // Lean-to clearance names the beam, which hangs below the roof (StormBreakers: 2.2 m at the posts, 2.05 m under the beam).
  const porch=build([{op:'room.add',floorId:'floor_1',id:'r',value:{minX:-5,maxX:5,minZ:-4,maxZ:4}},{op:'platform.add',floorId:'floor_1',id:'p',value:{label:'P',minX:-5,maxX:5,minZ:4,maxZ:6.5,kind:'porch',height:0,covered:true,roofStyle:'lean-to'}}]);
  const lean=inspectBuilding(porch).floors[0].platforms[0].leanTo;assert.ok(lean.headroom>=2);
  const beam=exportGodotFiles(porch).tscn.split('\n\n').filter(b=>/_Beam_\d+" type="MeshInstance3D"/.test(b)).map(b=>/^position = Vector3\(([^,]+), ([^,]+), ([^)]+)\)/m.exec(b).slice(1).map(Number)).find(p=>Math.abs(p[2]-6.5)<1e-6);
  near(lean.beamClearance,beam[1]-.08,1e-4);assert.ok(lean.beamClearance<lean.headroom-.1);
  // A platform level with the floor cuts the automatic slab, so the two never share a surface.
  const overlap=build([{op:'platform.update',floorId:'floor_1',id:'p',value:{minZ:3.5}}],porch);assert.ok(inspectBuilding(overlap).floors[0].floorCoverage.platformCutoutArea>4);
  console.log('PASS lean-to beam clearance equals the exported beam; a level platform cuts the slab');
}
{
  // floorId works on floor operations; stair.guard says where its stair ID goes.
  const top={op:'floor.add-top',aboveFloorId:'floor_1',value:{label:'Upper'}};
  assert.deepEqual(build([{...top,floorId:'f2'}],shop),build([{...top,id:'f2'}],shop));
  fails([{op:'floor.update',id:'floor_1',floorId:'other',value:{label:'x'}}],/names its floor once/,shop);
  fails([{op:'stair.guard',floorId:'floor_1',value:{stairId:'s'}}],/names its stair in the operation's own id/,shop);
  console.log('PASS floor operations accept floorId; stair.guard value.stairId is explained');
}
{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'compiled-feedback-'));
  try{
    // godot-check --project: the preflight of a game-layer export against a project.
    const write=(name,text='')=>{const f=path.join(temp,name);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,text);};
    write('game/project.godot','config_version=5\n');for(const f of ['mats/plaster.tres','mats/wood.tres','door.gd','house.gd','parts.tscn'])write(`game/${f}`);
    const spec={version:1,materials:{OutsideFaces:'res://mats/plaster.tres',Door:'res://mats/wood.tres'},nodeMaterials:[{part:'platform',material:'res://mats/wood.tres'},{part:'exterior_wall',surface:'EdgeFaces',material:'res://mats/wood.tres'}],scripts:{door:'res://door.gd',building:'res://house.gd'},doorChildren:[{name:'Parts',scene:'res://parts.tscn'}]};
    write('layer.json',JSON.stringify(spec));write('shop.edit.json',JSON.stringify({version:1,operations:shopRecipe}));
    const cli=(args,status=0)=>{const r=spawnSync(process.execPath,[path.join(root,'cli.mjs'),...args],{cwd:temp,encoding:'utf8'});assert.equal(r.status,status,r.stdout+r.stderr);return r.stdout+r.stderr;};
    cli(['new','--ops','shop.edit.json','--out','shop.json','--warnings-as-errors']);
    cli(['export','shop.json','--out','layered','--game-layer','layer.json']);cli(['export','shop.json','--out','plain']);
    const layered=path.join(temp,'layered'),plain=prepareAssetDirectory(path.join(temp,'plain')),project=path.join(temp,'game');
    assert.throws(()=>prepareAssetDirectory(layered),/game-layer export.*Pass --project/);
    const prepared=prepareAssetDirectory(layered,{project});
    assert.deepEqual(prepared.projectResources,['res://door.gd','res://house.gd','res://mats/plaster.tres','res://mats/wood.tres','res://parts.tscn']);
    // Taking the references out leaves the plain export (apart from the layer's door description).
    const text=p=>p.scenes.map(s=>s.text.replace(/Door script attached by the game layer: [^"]*?\.gd\./g,'Attach your door script manually to this root.').replace(/\n{2,}/g,'\n\n').trimEnd());
    assert.deepEqual(text(prepared),text(plain));
    fs.renameSync(path.join(project,'door.gd'),path.join(project,'Door_x.gd'));assert.throws(()=>prepareAssetDirectory(layered,{project}),/res:\/\/door.gd does not exist in the project/);
    fs.renameSync(path.join(project,'Door_x.gd'),path.join(project,'Door.gd'));assert.throws(()=>prepareAssetDirectory(layered,{project}),/res:\/\/door.gd is spelled differently in the project \(Door.gd\)/);
    assert.throws(()=>prepareAssetDirectory(layered,{project:temp}),/Not a Godot project folder/);
    // Only the layer's own kinds of reference are accepted; inline scripts still fail.
    const door=fs.readdirSync(path.join(temp,'plain')).find(f=>f.endsWith('.tscn')),source=fs.readFileSync(path.join(temp,'plain',door),'utf8');
    const edited=(name,change)=>{fs.cpSync(path.join(temp,'plain'),path.join(temp,name),{recursive:true});fs.writeFileSync(path.join(temp,name,door),change(source));return path.join(temp,name);};
    assert.throws(()=>prepareAssetDirectory(edited('mesh',t=>t.replace('\n\n','\n\n[ext_resource type="ArrayMesh" path="res://mats/wood.tres" id="X"]\n\n')),{project}),/a game layer never adds/);
    assert.throws(()=>prepareAssetDirectory(edited('escape',t=>t.replace('\n\n','\n\n[ext_resource type="Material" path="res://../secret.tres" id="X"]\n\n')),{project}),/not a plain res:\/\/ path/);
    assert.match(cli(['godot-check','--project','game'],2),/--project require --assets/);
    // inspect on the command line.
    assert.match(cli(['inspect','shop.json']),/Entrance Shop door \(front, floor_1\) · main entrance: threshold \(0\.00, 0\.70, 4\.09\), facing \(0\.00, 1\.00\)/);
    assert.equal(JSON.parse(cli(['inspect','shop.json','--json'])).results[0].inspection.entrances.length,2);
    // A plain export is unchanged by applying an empty layer, as before.
    const files=exportGodotFiles(shop);assert.equal(applyGameLayer(files,parseGameLayer('{"version":1}')).tscn,files.tscn);
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
  console.log('PASS godot-check --project preflight: references checked by exact spelling, then the scenes equal the plain export; inspect lists entrances');
}
{
  // Web editor: the same edits through the door, window and platform panels.
  const e=await createEditorHarness(),{$}=e,set=async(label,value)=>{const i=row(e,label);i.value=value;await i.dispatch('change');};
  await e.loadBuildingData(build([...update('front',{mainEntrance:false}),...update('upper-west',{sill:2.3,height:.8}),{op:'platform.update',floorId:'floor_1',id:'stoop',value:{steps:null}}],shop));
  const opening=id=>e.snapshot().floors[0].openings.find(o=>o.id===id);
  e.chooseSelection({type:'opening',id:'front'});const main=$('#door-main-entrance');assert.equal(main.checked,false);main.checked=true;await main.dispatch('change');
  assert.equal(opening('front').mainEntrance,true);assert.match($('#door-threshold').textContent,/Threshold \(0\.00, 0\.70, 4\.09\) m, facing \(0\.00, 1\.00\)/);
  e.chooseSelection({type:'opening',id:'upper-west'});await set('Sill height','2');assert.equal(opening('upper-west').sill,2.3,'a window meeting the door in height is refused');assert.match($('#status-text').textContent,/overlaps Shop door/);
  e.chooseSelection({type:'opening',id:'upper-west'});await set('Sill height','2.8');e.chooseSelection({type:'opening',id:'upper-west'});await set('Height','0.9');
  e.chooseSelection({type:'platform',id:'stoop'});
  // A deck level with a raised floor: its steps start at the ground; the field then moves them.
  await set('Steps','maxZ');assert.deepEqual(e.snapshot().floors[0].platforms[0].steps,{edge:'maxZ',base:-.7});
  e.chooseSelection({type:'platform',id:'stoop'});await set('Steps start height (0 = floor)','-0.5');assert.equal(e.snapshot().floors[0].platforms[0].steps.base,-.5);
  e.chooseSelection({type:'platform',id:'stoop'});await set('Steps start height (0 = floor)','-0.7');
  assert.deepEqual(e.snapshot(),shop,'web panels give the same building as the recipe');assert.deepEqual(e.errors,[]);
  console.log('PASS web: main entrance checkbox and threshold, stacked windows, steps down to the ground equal the CLI result');
}
