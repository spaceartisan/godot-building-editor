// Glazed doors (opening.glazed): the leaves are stiles and rails round a pane of
// glass, in Godot scenes, glTF (Unreal), the browser preview, the CLI and the web
// editor. Also the checks that came with the refreshed showcases: walls on a wider
// foot, open-topped shaped walls below the top story, eaves over a covered void,
// flat roofs on top of shaped walls, window collision and per-room walls without slivers, and asset
// checks of very long scene strings.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {applyTransaction} from '../src/transactions.js';
import {prepareDocument} from '../src/diagnostics.js';
import {makeEmptyBuilding} from '../src/model.js';
import {buildDoorMeshData,buildDoubleDoorLeafMeshData,buildInteriorSplitMeshData,slidingLeaves,exportGodotFiles,wallMeshPiecesByRoom} from '../src/exporter.js';
import {floorView} from '../src/model.js';
import {exportGltfFiles} from '../src/gltf-export.js';
import {validateBuilding} from '../src/validation.js';
import {prepareAssetDirectory} from '../asset-check.mjs';
import {readGlb} from '../qa/glb-reader.mjs';
import {createEditorHarness} from '../qa/editor-harness.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const blank=()=>{const b=makeEmptyBuilding();b.floors[0].id='floor_1';return prepareDocument(b).building;};
const apply=(ops,input=blank())=>applyTransaction(input,{version:1,operations:ops});
const build=(ops,input)=>{const r=apply(ops,input);assert.equal(r.ok,true,JSON.stringify(r.errors));return r.building;};
const fails=(ops,pattern,input)=>{const r=apply(ops,input);assert.equal(r.ok,false);assert.match(JSON.stringify(r.errors),pattern);};
const door=(id,x,z,value)=>({op:'opening.add',floorId:'floor_1',id,value:{type:'door',wallId:z>0?'shop-south':'shop-north',at:{x,z},height:2.2,...value}});
const base=[{op:'room.add',floorId:'floor_1',id:'shop',value:{label:'Shop',minX:-6,maxX:6,minZ:-4,maxZ:4}},
  door('slide2',-3,4,{width:1.8,doorStyle:'sliding',leaves:2}),door('slide1',0,4,{width:1,doorStyle:'sliding'}),door('swing2',3,4,{width:1.8,doorStyle:'exterior',leaves:2}),
  door('swing1',-3,-4,{width:1,doorStyle:'room'}),door('solid',3,-4,{width:1,doorStyle:'exterior'})];
const glazedIds=['slide2','slide1','swing2','swing1'],glaze=glazedIds.map(id=>({op:'opening.update',floorId:'floor_1',id,value:{glazed:true}}));
const solid=build(base),shop=build(glaze,solid);
const area=w=>{let s=0;for(let i=0;i<w.vertices.length;i+=3){const [a,b,c]=w.vertices.slice(i,i+3),u=[b.x-a.x,b.y-a.y,b.z-a.z],v=[c.x-a.x,c.y-a.y,c.z-a.z];s+=Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])/2;}return s;};
const box=w=>['x','y','z'].map(k=>{const v=w.vertices.map(p=>p[k]);return [Math.min(...v),Math.max(...v)].map(n=>Math.round(n*1e6)/1e6);});
{
  assert.deepEqual(validateBuilding(shop),{errors:[],warnings:[]});
  for(const id of glazedIds){
    const at=b=>buildDoorMeshData(b,b.floors[0].openings.find(o=>o.id===id)),g=at(shop),s=at(solid);
    assert.equal(s.glass,undefined);assert.ok(area(g.glass)>1.5,`${id} has a pane`);
    const [gx,gy]=box(g.panel),half=g.innerWidth/2;assert.ok(Math.abs(gx[0]+half)<1e-5&&Math.abs(gx[1]-half)<1e-5,'the leaf keeps its width');
    assert.ok(Math.abs(gy[1]-gy[0]-g.innerHeight)<1e-5,'and its height');
    const pane=box(g.glass);assert.ok(pane[2][1]-pane[2][0]<=.0121&&pane[0][0]>gx[0]&&pane[1][0]>gy[0]);
  }
  // Clearing the mark gives the solid building back.
  assert.deepEqual(build(glazedIds.map(id=>({op:'opening.update',floorId:'floor_1',id,value:{glazed:false}})),shop),solid);
  const set=(id,value)=>[{op:'opening.update',floorId:'floor_1',id,value}];
  fails(set('solid',{glazed:'yes'}),/Expected a boolean/,solid);
  fails(set('solid',{doorStyle:'rollup',glazed:true}),/Exterior, room and sliding doors can be glazed/,solid);
  fails(set('swing1',{doorStyle:'closet'}),/can be glazed/,shop);
  fails([{op:'opening.add',floorId:'floor_1',id:'w',value:{type:'window',wallId:'shop-north',at:{x:0,z:-4},width:1,height:1,glazed:true}}],/Window edits cannot set door fields/,solid);
  fails([{op:'openingShape.add',id:'arch',value:{label:'Arch',points:[{x:0,y:0},{x:1,y:0},{x:1,y:.8},{x:.5,y:1},{x:0,y:.8}]}},...set('swing1',{shapeId:'arch'})],/rectangular opening/,shop);
  const bad=structuredClone(solid);bad.floors[0].openings[0].glazed=1;assert.match(JSON.stringify(validateBuilding(bad).errors),/glazed must be true or false/);
  console.log('PASS glazed doors: same leaf size with a pane inside, add/clear, clear refusals');
}
{
  const plain=exportGodotFiles(solid),files=exportGodotFiles(shop),scene=(f,id)=>f.doors[solid.floors[0].openings.findIndex(o=>o.id===id)].tscn;
  assert.equal(files.doors.length,5);assert.equal(scene(files,'solid'),scene(plain,'solid'),'solid doors export as before');
  for(const id of glazedIds){
    const text=scene(files,id),leaves=id.endsWith('2')?2:1;
    assert.equal((text.match(/"name": "Glass"/g)||[]).length,leaves,'one pane surface per leaf');
    assert.match(text,/metadata\/door_glazed = true/);assert.equal((text.match(/name="DoorMesh"/g)||[]).length,leaves);
    const shapes=t=>[...t.matchAll(/type="BoxShape3D"[^\]]*\]\nsize = ([^\n]*)/g)].map(m=>m[1]);
    assert.deepEqual(shapes(text),shapes(scene(plain,id)),'the leaf collides as before');
  }
  const json=readGlb(exportGltfFiles(shop).glb).json,names=json.materials.map(m=>m.name),glass=names.indexOf('Glass');assert.ok(glass>=0,`materials ${names}`);assert.equal(json.materials[glass].alphaMode,'BLEND');
  assert.equal(json.meshes.filter(m=>m.primitives.some(p=>p.material===glass)).length>0,true,'Unreal gets the pane too');
  assert.ok(json.nodes.some(n=>n.extras?.door_glazed===true));
  console.log('PASS glazed doors export: glass surface and metadata per leaf in Godot scenes and glTF, collision unchanged');
}
{
  // Closed pairs leave no slit: looking straight through anywhere between the
  // jambs meets a leaf, a groove shows where they meet, and so does collision.
  const pairs=build([door('swing',-4,-4,{width:1.8,doorStyle:'exterior',leaves:2}),door('room',-1,-4,{width:1.5,doorStyle:'room',leaves:2}),door('closet',2,-4,{width:1.4,doorStyle:'closet'}),
    door('slide',-4,4,{width:1.8,doorStyle:'sliding',leaves:2}),door('narrow',0,4,{width:.5,doorStyle:'room',leaves:2}),door('glass',3,4,{width:1.8,doorStyle:'exterior',leaves:2,glazed:true})],build(base.slice(0,1)));
  const files=exportGodotFiles(pairs,{collision:true});
  // Widths of the panel's front faces along a line at knee height, moved by dx.
  const spans=(mesh,dx=0)=>{const out=[];for(let i=0;i<mesh.vertices.length;i+=3){const t=mesh.vertices.slice(i,i+3);if(mesh.normals[i].z<.99)continue;const xs=[];for(let k=0;k<3;k++){const a=t[k],b=t[(k+1)%3],y=-.8137;if((a.y-y)*(b.y-y)<0)xs.push(a.x+(b.x-a.x)*(y-a.y)/(b.y-a.y));}if(xs.length===2)out.push({a:Math.min(...xs)+dx,b:Math.max(...xs)+dx,z:t[0].z});}return out.sort((p,q)=>p.a-q.a);};
  const seen=({panel,glass,strip},dx)=>[panel,glass,strip].filter(Boolean).flatMap(m=>spans(m,dx)).sort((p,q)=>p.a-q.a);
  const closed=(list,half,name)=>{let end=-half;for(const {a,b} of list){assert.ok(a<=end+1e-6,`${name}: a slit from ${end} to ${a}`);end=Math.max(end,b);}assert.ok(Math.abs(end-half)<1e-5,`${name}: closed to the jamb`);};
  pairs.floors[0].openings.forEach((o,i)=>{
    const data=buildDoorMeshData(pairs,o),half=data.innerWidth/2,text=files.doors[i].tscn;
    closed(seen(data),half,`${o.id} drawn whole`);
    const front=Math.max(...seen(data).filter(s=>s.a<.0001&&s.b>-.0001).map(s=>s.z));assert.ok(front>0&&front<data.panelThickness/2-.005,`${o.id}: a groove shows where the leaves meet`);assert.equal((text.match(/"name": "Frame"/g)||[]).length,2,`${o.id}: the frame and the strip share a surface name`);
    if(o.doorStyle!=='sliding'){const two=buildDoubleDoorLeafMeshData(pairs,o),at=half-two.leafWidth/2;closed([...seen(two.left,-at),...seen(two.right,at)].sort((p,q)=>p.a-q.a),half,`${o.id} exported leaves`);}
    else for(const leaf of slidingLeaves(data,2)){const edge=Math.abs(leaf.x)-leaf.width/2-(leaf.strip||0);assert.ok(edge+leaf.travel>=half-1e-9,`${o.id}: an open leaf clears the doorway`);}
    // Collision boxes of the exported scene, side by side.
    const parts=text.split(/\n(?=\[)/),find=(...bits)=>parts.find(p=>bits.every(q=>p.includes(q))),x=(p,key)=>Number(new RegExp(`${key} = Vector3\\(([^,]+)`).exec(p)[1]);
    const boxes=(o.doorStyle==='sliding'?['Slide','Slide2']:['Hinge','Hinge2']).map(name=>{const shape=find(`parent="${name}/AnimatableBody3D"`),c=x(find(`[node name="${name}"`),'position')+x(shape,'position'),w=x(find('type="BoxShape3D"',`id="${/SubResource\("([^"]+)"/.exec(shape)[1]}"`),'size');return {a:c-w/2,b:c+w/2};});
    assert.ok(boxes[0].b>boxes[1].a+.0015&&boxes[0].b<boxes[1].a+.0025,`${o.id}: the leaves' collision laps ${JSON.stringify(boxes)}`);assert.ok(Math.abs(boxes[0].a+half)<1e-4&&Math.abs(boxes[1].b-half)<1e-4);assert.ok(Math.abs(boxes[0].b)>.004,'off the middle, where a ray is most likely');
  });
  console.log('PASS double, closet and sliding pairs close without a slit, in what is seen and in collision, and open clear');
}
{
  // CLI and web reach the same building.
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'glazed-'));
  try{
    fs.writeFileSync(path.join(temp,'solid.json'),JSON.stringify(solid));fs.writeFileSync(path.join(temp,'ops.json'),JSON.stringify({version:1,operations:glaze}));
    const r=spawnSync(process.execPath,[path.join(root,'cli.mjs'),'edit','solid.json','--ops','ops.json','--out','shop.json','--warnings-as-errors'],{cwd:temp,encoding:'utf8'});assert.equal(r.status,0,r.stdout+r.stderr);
    const e=await createEditorHarness(),{$}=e;await e.loadBuildingData(structuredClone(solid));
    for(const id of glazedIds){e.chooseSelection({type:'opening',id});const c=$('#door-glazed');assert.equal(c.checked,false);c.checked=true;await c.dispatch('change');}
    const plain=o=>JSON.parse(JSON.stringify(o));
    assert.deepEqual(plain(e.snapshot()),plain(prepareDocument(JSON.parse(fs.readFileSync(path.join(temp,'shop.json'),'utf8'))).building));
    // Choosing a type that cannot be glazed clears the mark instead of leaving an error.
    e.chooseSelection({type:'opening',id:'swing1'});const row=e.$('#selection-form').children.find(c=>c.textContent.startsWith('Door type')).querySelector('select');row.value='closet';await row.dispatch('change');
    const closet=e.snapshot().floors[0].openings.find(o=>o.id==='swing1');assert.equal(closet.doorStyle,'closet');assert.equal(closet.glazed,undefined);assert.deepEqual(e.errors,[]);
    // The asset checker reads scenes with very long strings (mesh data is one string).
    const assets=path.join(temp,'assets');fs.mkdirSync(assets);
    fs.writeFileSync(path.join(assets,'big.tscn'),`[gd_scene format=3]\n\n[node name="Root" type="Node3D"]\nmetadata/data = "${'A'.repeat(2e7)}\\"${'B'.repeat(1e6)}"\n`);
    const prepared=prepareAssetDirectory(assets);assert.ok(prepared);
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
  console.log('PASS glazed doors: Glass panels checkbox equals the CLI; the asset checker reads a 21 MB scene string');
}
{
  // A battered foot is fine on the lowest story only, and only if it covers the wall's own band.
  const type=(id,stations)=>({op:'wallType.add',id,value:{label:id,stations:stations.map(([height,offset,thickness])=>({height,offset,thickness}))}});
  const T=blank().wallThickness,foot=(o,t)=>[type('foot',[[0,o,t],[.4,0,T],[1,0,T]]),{op:'room.add',floorId:'floor_1',id:'r',value:{label:'R',minX:-4,maxX:4,minZ:-4,maxZ:4}},{op:'wall.update',floorId:'floor_1',id:'r-south',value:{wallTypeId:'foot'}}];
  const warnings=ops=>validateBuilding(build(ops)).warnings.map(w=>w.message||w).join('\n');
  assert.doesNotMatch(warnings(foot(-.3,T+.6)),/profile changes/);assert.match(warnings(foot(-.3,T)),/profile changes the floor\/top edge/);
  const up=f=>[{op:'floor.add-top',id:'up',aboveFloorId:'floor_1',value:{}},{op:'room.add',floorId:'up',id:'u',value:{label:'U',minX:-4,maxX:4,minZ:-4,maxZ:4}},{op:'wall.update',floorId:'up',id:'u-south',value:{wallTypeId:f}}];
  assert.match(warnings([...foot(-.3,T+.6),...up('foot')]),/profile changes/,'not on an upper story');
  // An open top may lean in where nothing automatic is above it, below the top story too.
  const lid=[{op:'building.update',value:{roof:{type:'none'}}},type('lean',[[0,0,T],[1,.8,T]]),{op:'room.add',floorId:'floor_1',id:'r',value:{label:'R',minX:-4,maxX:4,minZ:-4,maxZ:4}},{op:'floor.update',id:'floor_1',value:{autoCeiling:false}},{op:'floor.add-top',id:'up',aboveFloorId:'floor_1',value:{}}];
  const lean={op:'wall.update',floorId:'floor_1',id:'r-south',value:{wallTypeId:'lean'}},room=(minX,maxX)=>({op:'room.add',floorId:'up',id:'u',value:{label:'U',minX,maxX,minZ:-4,maxZ:4}});
  assert.doesNotMatch(warnings([...lid,lean,room(6,10)]),/profile changes/,'open sky over it');
  assert.match(warnings([...lid,lean,room(-4,4)]),/profile changes/,'a floor stands on it');
  console.log('PASS shaped-wall edges: a wider foot on the lowest story and an open top on any story need no review');
}
{
  // A double-height room under more floors has no eaves over its void; the top story does.
  const room=(floorId,id)=>({op:'room.add',floorId,id,value:{label:id,minX:-6,maxX:6,minZ:-4,maxZ:4}}),hole=floorId=>({op:'region.add',floorId,id:`v-${floorId}`,value:{label:'Void',minX:-3,maxX:3,minZ:-2,maxZ:3.9,effect:'void'}});
  const stack=[{op:'building.update',value:{roof:{type:'flat',overhang:.4}}},room('floor_1','a'),{op:'floor.add-top',id:'l2',aboveFloorId:'floor_1',value:{}},room('l2','b'),{op:'floor.add-top',id:'l3',aboveFloorId:'l2',value:{}},room('l3','c')];
  const eaves=id=>JSON.stringify(validateBuilding(build([...stack,hole(id)])).warnings).includes('eaves can overhang');
  assert.equal(eaves('l2'),false);assert.equal(eaves('l3'),true);
  console.log('PASS eaves over voids: only the story that has the roof warns');
}
{
  // Halcyon's skylight glass starts within a rounding error of a bend. No piece of its collision is a sliver, which Unreal would drop.
  const halcyon=JSON.parse(fs.readFileSync(path.join(root,'authoring/halcyon/output/halcyon.building.json'),'utf8')),{json}=readGlb(exportGltfFiles(halcyon).glb);
  const hulls=json.nodes.filter(n=>/^UCX_Window.*Skylight_pane/.test(n.name));assert.equal(hulls.length,16*4);
  for(const n of hulls){const a=json.accessors[json.meshes[n.mesh].primitives[0].attributes.POSITION];assert.ok(a.max[1]-a.min[1]>.005,n.name);}
  // A flat roof that lies on a curved bridge, and a bay roof beside a skylight, need no review.
  assert.deepEqual(validateBuilding(halcyon),{errors:[],warnings:[]});
  console.log('PASS window collision: no slivers at a bend; roofs on or beside shaped walls stay quiet');
}
{
  // Per-room walls (slabsByRoom): splitting keeps every face's area and adds no zero-area triangles. The hotel's lobby walls once doubled into 131,000.
  const hotel=JSON.parse(fs.readFileSync(path.join(root,'authoring/hotel/output/meridian_hotel.building.json'),'utf8'));
  const measure=mesh=>{let area=0,flat=0,count=0;for(let i=0;i<mesh.vertices.length;i+=3){const [a,b,c]=mesh.vertices.slice(i,i+3),u=[b.x-a.x,b.y-a.y,b.z-a.z],v=[c.x-a.x,c.y-a.y,c.z-a.z],s=Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])/2;area+=s;count++;if(s<1e-9)flat++;}return {area,flat,count};};
  for(let f=0;f<hotel.floors.length;f++){
    const view=floorView(hotel,hotel.floors[f]),split=buildInteriorSplitMeshData(view);
    for(const key of ['sideA','sideB']){
      const whole=measure(split[key]),parts=wallMeshPiecesByRoom(hotel,view,split[key]).map(p=>measure(p.mesh)),sum=k=>parts.reduce((n,p)=>n+p[k],0);
      assert.ok(Math.abs(sum('area')-whole.area)<1e-3,`floor ${f+1} ${key}: ${sum('area')} m2 of ${whole.area}`);
      assert.equal(sum('flat'),whole.flat);assert.ok(sum('count')<whole.count*20,`floor ${f+1} ${key}: ${sum('count')} triangles from ${whole.count}`);
    }
  }
  console.log('PASS per-room walls: every face keeps its area, with no zero-area triangles');
}
