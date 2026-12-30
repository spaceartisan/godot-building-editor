// Sliding (pocket) doors, requested after many game builds left every door
// hinged: doorStyle "sliding" with one leaf or two that part in the middle, in
// transactions, the web editor, the CLI, Godot scenes and the glTF for Unreal.
// Physics (leaves slide open and clear the doorway) is in door-hinge-engine-tests.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {applyTransaction} from '../src/transactions.js';
import {prepareDocument} from '../src/diagnostics.js';
import {makeEmptyBuilding} from '../src/model.js';
import {exportGodotFiles,slidingLeaves} from '../src/exporter.js';
import {exportGltfFiles} from '../src/gltf-export.js';
import {parseGameLayer,applyGameLayer} from '../src/game-layer.js';
import {readGlb} from '../qa/glb-reader.mjs';
import {rollupDoorProblem,doorLeafCount} from '../src/opening-shapes.js';
import {createEditorHarness} from '../qa/editor-harness.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const blank=()=>{const b=makeEmptyBuilding();b.floors[0].id='floor_1';return prepareDocument(b).building;};
const door=(id,x,extra)=>({op:'opening.add',floorId:'floor_1',id,value:{type:'door',wallId:'r-north',at:{x,z:-4},width:1,height:2.1,doorStyle:'sliding',...extra}});
const recipe=[{op:'room.add',floorId:'floor_1',id:'r',value:{minX:-6,maxX:6,minZ:-4,maxZ:4}},door('one',-3),door('two',2,{width:1.8,leaves:2})];
const run=ops=>applyTransaction(blank(),{version:1,operations:ops});
const built=run(recipe);assert.equal(built.ok,true,JSON.stringify(built.errors));assert.deepEqual(built.warnings,[]);
{
  // Leaf layout: one leaf travels its full width; a pair parts in the middle.
  const [one]=slidingLeaves({innerWidth:.82},1),[a,b]=slidingLeaves({innerWidth:1.62},2);
  assert.deepEqual([one.x,one.width,one.travel,one.dir],[0,.82,.82,-1]);
  assert.equal(a.dir,-1);assert.equal(b.dir,1);assert.ok(a.x<0&&b.x>0&&Math.abs(a.x+b.x)<1e-9);
  assert.ok(a.travel>=a.width&&a.x-a.width/2>=-.81-1e-9,'each half slides fully clear and starts inside the frame');
  // Rules: sliding takes leaves 1 or 2, but not a custom doorway outline.
  assert.equal(run([...recipe,{op:'opening.update',floorId:'floor_1',id:'two',value:{leaves:1}}]).ok,true);
  assert.match(rollupDoorProblem({type:'door',doorStyle:'sliding',shapeId:'arch'}),/Sliding doors use a rectangular opening/);
  assert.equal(doorLeafCount({type:'door',doorStyle:'sliding',leaves:2}),2);
  const r=run([{op:'opening.add',floorId:'floor_1',id:'x',value:{type:'door',wallId:'nope',t:.5,width:1,height:2,doorStyle:'slide'}}]);
  assert.equal(r.ok,false);assert.match(JSON.stringify(r.errors),/sliding/,'the error lists sliding among the styles');
  console.log('PASS sliding doors in transactions: leaf layout, leaves 1 or 2, rectangle only, listed among the door styles');
}
{
  // Godot scenes: Slide (and Slide2) with leaf_travel and slide_direction, the leaf body inside.
  const files=exportGodotFiles(built.building),scenes=files.doors.filter(d=>d.kind!=='elevator').map(d=>d.tscn);
  assert.equal(scenes.length,2);
  const single=scenes.find(t=>/door_leaves = 1/.test(t)),pair=scenes.find(t=>/door_leaves = 2/.test(t));
  for(const t of [single,pair]){assert.match(t,/metadata\/door_style = "sliding"/);assert.doesNotMatch(t,/name="Hinge/);assert.match(t,/\[node name="AnimatableBody3D" type="AnimatableBody3D" parent="Slide"\]\nsync_to_physics = false/);}
  assert.match(single,/\[node name="Slide" type="Node3D" parent="\."\]\nposition = Vector3\(0, 0, 0\)\neditor_description = "Slides along local -X by leaf_travel to open\."\nmetadata\/leaf_travel = 0\.8\d*\nmetadata\/slide_direction = -1/);
  assert.doesNotMatch(single,/name="Slide2"/);
  assert.match(pair,/\[node name="Slide2" type="Node3D" parent="\."\][^[]*metadata\/slide_direction = 1/);
  assert.match(pair,/Sliding double door\./);
  // Game layer: door filters and part rules see sliding doors like any other.
  const layer=parseGameLayer(JSON.stringify({version:1,nodeMaterials:[{part:'door_leaf',material:'res://m/glass_slider.tres',door:{style:'sliding',leaves:2}}]}));
  const layered=applyGameLayer(files,layer).doors.filter(d=>d.kind!=='elevator').map(d=>d.tscn);
  assert.equal(layered.filter(t=>/glass_slider/.test(t)).length,1,'only the two-leaf sliding door matches');
  // glTF for Unreal: the same nodes, with the travel as extras.
  const gltf=readGlb(exportGltfFiles(built.building).glb).json,slides=gltf.nodes.filter(n=>/^Slide2?$/.test(n.extras?.godot_name??n.name));
  assert.equal(slides.length,3);assert.ok(slides.every(n=>n.extras.leaf_travel>0&&Math.abs(n.extras.slide_direction)===1),JSON.stringify(slides.map(n=>n.extras)));
  console.log('PASS sliding doors exported: Slide/Slide2 with leaf_travel and slide_direction in Godot scenes and glTF extras; game-layer door filters match style sliding');
}
{
  // CLI: the same recipe through new --ops and export.
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'sliding-doors-'));
  try{
    const cli=args=>{const r=spawnSync(process.execPath,[path.join(root,'cli.mjs'),...args,'--json'],{cwd:temp,encoding:'utf8',timeout:60000});assert.equal(r.status,0,r.stdout+r.stderr);return JSON.parse(r.stdout);};
    fs.writeFileSync(path.join(temp,'s.edit.json'),JSON.stringify({version:1,operations:recipe}));
    cli(['new','--ops','s.edit.json','--out','s.json','--warnings-as-errors']);cli(['export','s.json','--out','out']);
    const texts=fs.readdirSync(path.join(temp,'out','doors')).map(n=>fs.readFileSync(path.join(temp,'out','doors',n),'utf8'));
    assert.deepEqual(texts.sort(),exportGodotFiles(built.building).doors.filter(d=>d.kind!=='elevator').map(d=>d.tscn).sort(),'CLI door scenes equal the shared exporter');
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
  console.log('PASS sliding doors in the CLI: new --ops and export write the same door scenes');
}
{
  // Web editor: Sliding door in the Door tool's type list and in the selection's Door type.
  const e=await createEditorHarness(),{$}=e;
  assert.ok($('#new-door-style').children.some(o=>o.value==='sliding'),'Door tool offers Sliding door');
  await e.loadBuildingData(run([...recipe.slice(0,2),{op:'opening.update',floorId:'floor_1',id:'one',value:{doorStyle:'room'}}]).building);
  e.chooseSelection({type:'opening',id:'one'});
  const row=$('#selection-form').children.find(c=>c.textContent.startsWith('Door type')),select=row.querySelector('select');
  select.value='sliding';await select.dispatch('change');
  assert.equal(e.snapshot().floors[0].openings.find(o=>o.id==='one').doorStyle,'sliding');
  console.log('PASS web: Sliding door offered by the Door tool and set from the selection');
}
