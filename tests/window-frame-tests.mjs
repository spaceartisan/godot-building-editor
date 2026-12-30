// Windows on shaped walls and windows with a shared outline: the frame and
// glass follow the wall, through the CLI's operations and the web editor.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {prepareDocument} from '../src/diagnostics.js';
import {curvedWindowFixture} from '../qa/curved-window-fixture.mjs';
import {createEditorHarness} from '../qa/editor-harness.mjs';
import {readGlb} from '../qa/glb-reader.mjs';
import {applyTransaction} from '../src/transactions.js';
import {buildProfileMeshData,buildWindowMeshData,collisionParts,exportGodotFiles,openingAnchor,profileWallPieces} from '../src/exporter.js';
import {exportGltfFiles} from '../src/gltf-export.js';
import {findWall,floorView,makeEmptyBuilding} from '../src/model.js';
import {openingShapePreset} from '../src/opening-shapes.js';
import {Preview3D} from '../src/preview.js';
import {validateBuilding} from '../src/validation.js';

const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z,cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const key=p=>[p.x,p.y,p.z].map(v=>Math.round(v*1e5)).join();
const volume=vertices=>{let v=0;for(let i=0;i<vertices.length;i+=3)v-=dot(vertices[i],cross(vertices[i+1],vertices[i+2]))/6;return v;};
const placed=(view,o,vertices)=>{const w=findWall(view,o.wallId),l=Math.hypot(w.b.x-w.a.x,w.b.z-w.a.z),d={x:(w.b.x-w.a.x)/l,z:(w.b.z-w.a.z)/l},p=openingAnchor(view,o);return vertices.map(q=>({x:p.x+d.x*q.x-d.z*q.z,y:o.sill+o.height/2+q.y,z:p.z+d.z*q.x+d.x*q.z}));};

for(const options of [{},{angle:.4,reversed:true}]){
  const b=curvedWindowFixture(options);assert.deepEqual(validateBuilding(b).errors,[]);
  const view=floorView(b,b.floors[0],true),type=b.wallTypes[0],wallAt=y=>{const i=type.stations.findIndex((s,n)=>n&&s.height*4>=y-1e-9),p=type.stations[i-1],q=type.stations[i];return 4-(p.offset+(q.offset-p.offset)*(y/4-p.height)/(q.height-p.height));};
  for(const o of view.openings){
    const data=buildWindowMeshData(view,o);assert.ok(data.custom&&data.solids.length>1,`${o.id} is cut at the bends`);
    const wall=findWall(view,o.wallId),mid={x:(wall.a.x+wall.b.x)/2,z:(wall.a.z+wall.b.z)/2},l=Math.hypot(mid.x,mid.z),out={x:mid.x/l,z:mid.z/l};
    for(const [part,depth] of [['frame',data.frameDepth],['glass',data.glassThickness]]){
      const m=data[part];assert.ok(m.vertices.length>0);
      // Every corner lies half the part's depth from the middle of the wall at its own height.
      for(const p of placed(view,o,m.vertices)){const off=Math.abs(p.x*out.x+p.z*out.z-wallAt(p.y));assert.ok(off<=depth/2+1e-6&&off>=depth*.45-1e-6,`${o.id} ${part} at ${p.y}: ${off}`);}
      for(let i=0;i<m.vertices.length;i+=3){const [p,q,r]=m.vertices.slice(i,i+3);assert.ok(dot(cross(sub(q,p),sub(r,p)),m.normals[i])<0,'faces look outwards');}
      assert.ok(volume(m.vertices)>0);
    }
    // No seam inside the glass at a bend: its only horizontal faces are its ends.
    const flat=data.glass.normals.flatMap((n,i)=>Math.abs(n.y)>1-1e-9?[data.glass.vertices[i].y]:[]),ends=data.glass.vertices.map(p=>p.y);
    assert.ok(flat.every(y=>Math.abs(y-Math.min(...ends))<1e-6||Math.abs(y-Math.max(...ends))<1e-6),`${o.id} glass has no seams`);
  }
  const files=exportGodotFiles(b),parts=Object.entries(collisionParts(files.tscn)).filter(([,part])=>part==='window');
  assert.equal(parts.length,view.openings.reduce((n,o)=>n+buildWindowMeshData(view,o).solids.length,0),'every piece of collision counts as window');
  assert.ok(parts.some(([path])=>/_Collision_2$/.test(path)));
  const {json}=readGlb(exportGltfFiles(b).glb);
  for(const o of view.openings){const node=json.nodes.find(n=>new RegExp(`^Window_\\d+_${o.id}$`).test(n.name));assert.equal(node.extras.collision_pieces,buildWindowMeshData(view,o).solids.length,'pieces ride on their own window');}
}
{ // The facet narrows above a tall tapered window: neighbours still meet, nothing pokes out.
  const b=curvedWindowFixture(),v=floorView(b,b.floors[0],true),m=buildProfileMeshData(v);
  for(const list of Object.values(m))for(const p of list.vertices)assert.ok(Math.hypot(p.x,p.z)<=(4+.1)/Math.cos(Math.PI/8)+1e-6);
  const wide=structuredClone(b);Object.assign(wide.floors[0].openings[1],{shapeId:undefined,width:1.7});delete wide.floors[0].openings[1].shapeId;
  assert.ok(validateBuilding(wide).errors.some(e=>/too close to a shaped wall corner/.test(e.message)),'a rectangle that wide leaves the facet near its top');
}
{ // Operations: a round window works, a round door does not; frames have to fit.
  const base=curvedWindowFixture(),run=operations=>applyTransaction(base,{version:1,operations});
  const added=run([{op:'opening.add',floorId:'floor',id:'port',value:{type:'window',wallId:'wall_1',t:.5,width:.8,height:.8,sill:1.2,shapeId:'round'}}]);
  assert.equal(added.ok,true,JSON.stringify(added.errors));
  const why=r=>(assert.equal(r.ok,false),JSON.stringify(r));
  assert.match(why(run([{op:'opening.add',floorId:'floor',id:'d',value:{type:'door',wallId:'wall_1',t:.5,width:1,height:2,doorStyle:'empty',shapeId:'round'}}])),/flat bottom edge/);
  assert.match(why(run([{op:'opening.add',floorId:'floor',id:'d',value:{type:'door',wallId:'wall_1',t:.5,width:1,height:2,doorStyle:'room'}}])),/Door frames need/);
  assert.equal(run([{op:'opening.update',floorId:'floor',id:'Round',value:{shapeId:null}}]).building.floors[0].openings[2].shapeId,undefined);
}
{ // A shaped window in a straight wall lies flat and keeps its outline's own collision.
  const b=curvedWindowFixture();delete b.wallTypes;for(const w of b.floors[0].walls)delete w.wallTypeId;assert.deepEqual(validateBuilding(b).errors,[]);
  const v=floorView(b,b.floors[0],true),[plain,,round]=v.openings;assert.equal(buildWindowMeshData(v,plain).custom,undefined);
  const d=buildWindowMeshData(v,round);assert.ok(Math.max(...d.frame.vertices.map(p=>Math.abs(p.z)))<=d.frameDepth/2+1e-9);
  assert.ok(Math.abs(Math.max(...d.frame.vertices.map(p=>Math.hypot(p.x,p.y)))-.6)<1e-6);
}
{ // Web: the preview draws them, the panel and dialog edit them.
  const b=curvedWindowFixture(),preview=Object.assign(Object.create(Preview3D.prototype),{building:b,activeFloor:0}),glass=preview.objects().filter(o=>o.glass);assert.equal(glass.length,4);assert.ok(glass.every(o=>o.mesh?.vertices.length));
  const e=await createEditorHarness();e.loadBuildingData(b);e.chooseSelection({type:'opening',id:'Plain'});
  const shape=()=>e.$('#selection-form').querySelectorAll('select').find(s=>s.children.some(o=>o.value==='round'));
  assert.ok(shape(),'windows offer every shape');shape().value='round';await shape().dispatch('change');assert.equal(e.snapshot().floors[0].openings[0].shapeId,'round');
  const edit=e.$('#selection-form').children.find(q=>q.tagName==='BUTTON'&&/shared window shape/.test(q.textContent));await edit.click();
  assert.match(e.$('#opening-shape-frame-status').textContent,/Window frame fits/);
  e.$('#opening-shape-preset').value='taper';await e.$('#opening-shape-preset').dispatch('change');await e.$('#opening-shape-save').click();
  assert.deepEqual(e.snapshot().openingShapes[1].points,openingShapePreset('taper'));assert.deepEqual(e.errors,[]);
  e.loadBuildingData(b);assert.ok(!e.$('#new-opening-shape').children.some(o=>o.value==='round'),'new doors are not offered an outline without a flat bottom');
}
{ // The Analemma showcase is exactly its recipe, with no warnings; its dome stays affordable as Unreal hulls.
  const read=name=>JSON.parse(fs.readFileSync(new URL(`../authoring/analemma/${name}`,import.meta.url),'utf8')),blank=makeEmptyBuilding();blank.floors[0].id='floor_1';
  const stored=read('output/analemma.building.json'),r=applyTransaction(prepareDocument(blank).building,{version:1,operations:read('analemma.edit.json').operations});
  assert.equal(r.ok,true,JSON.stringify(r.errors));assert.deepEqual(r.building.floors,stored.floors);assert.deepEqual(r.building.openingShapes,stored.openingShapes);
  assert.deepEqual(validateBuilding(stored),{errors:[],warnings:[]});
  const pieces=profileWallPieces(floorView(stored,stored.floors.at(-1),true));assert.ok(pieces.length>200&&pieces.length<450,`${pieces.length} pieces`);
}
console.log('PASS window frames follow shaped walls and shared outlines (mesh, collision, glTF, operations, web)');
