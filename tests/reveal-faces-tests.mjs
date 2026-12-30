// RevealFaces: the lining of door and window openings is its own slot in the
// wall EdgeFaces meshes; wall tops and free ends stay EdgeFaces.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {makeEmptyBuilding,floorView} from '../src/model.js';
import {prepareDocument} from '../src/diagnostics.js';
import {applyTransaction} from '../src/transactions.js';
import {buildExteriorMeshData,buildInteriorSplitMeshData,exportGodotFiles} from '../src/exporter.js';
import {splitRevealFaces} from '../src/reveal-faces.js';
import {applyGameLayer,parseGameLayer,gameLayerSurfaceGaps} from '../src/game-layer.js';
import {EXAMPLE_CATALOG} from '../src/examples.js';

const H=2.8,T=.2;
const blankBuilding=()=>{const b=makeEmptyBuilding();b.floors[0].id='floor_1';return prepareDocument(b).building;};
const build=operations=>{const r=applyTransaction(blankBuilding(),{version:1,operations});assert.equal(r.ok,true,JSON.stringify(r.errors));return r.building;};
const tris=m=>Array.from({length:m.vertices.length/3},(_,i)=>m.vertices.slice(i*3,i*3+3));
const area=m=>tris(m).reduce((n,[a,b,c])=>{const u={x:b.x-a.x,y:b.y-a.y,z:b.z-a.z},v={x:c.x-a.x,y:c.y-a.y,z:c.z-a.z};return n+Math.hypot(u.y*v.z-u.z*v.y,u.z*v.x-u.x*v.z,u.x*v.y-u.y*v.x)/2;},0);
const close=(a,b,what,e=1e-6)=>assert.ok(Math.abs(a-b)<e,`${what}: ${a} is not ${b}`);
const room=(...more)=>[{op:'building.update',value:{wallHeight:H,wallThickness:T,roof:{type:'none'}}},{op:'room.add',floorId:'floor_1',id:'r',value:{minX:-5,maxX:5,minZ:-4,maxZ:4,role:'exterior'}},...more];
const opening=(id,wallId,at,value)=>({op:'opening.add',floorId:'floor_1',id,value:{wallId,at,...value}});
const split=b=>{const v=floorView(b,0),mesh=buildExteriorMeshData(v).edges;return {mesh,...splitRevealFaces(v,mesh)};};
const slots=text=>[...text.matchAll(/^"name": "([^"]+)",$/gm)].map(m=>m[1]);

{
  // A door (1 x 2.1) and a window (1.2 x 1, sill 0.9) line exactly their own sides.
  const b=build(room(opening('d','r-south',{x:-2,z:4},{type:'door',width:1,height:2.1}),opening('w','r-south',{x:2,z:4},{type:'window',width:1.2,height:1,sill:.9})));
  const {mesh,edges,reveals}=split(b);
  close(area(reveals),T*(2.1*2+1)+T*2*(1.2+1),'reveal area');
  close(area(edges)+area(reveals),area(mesh),'nothing lost or doubled');
  for(const t of tris(reveals))for(const p of t)assert.ok(p.y>-1e-6&&p.y<2.1+1e-6&&Math.abs(p.z-4)<T/2+1e-6&&(Math.abs(p.x+2)<.5+1e-6||Math.abs(p.x-2)<.6+1e-6),JSON.stringify(p));
  const tops=tris(edges).filter(t=>t.every(p=>Math.abs(p.y-H)<1e-6));assert.ok(tops.length>=2,'wall tops stay EdgeFaces');
  console.log('PASS RevealFaces hold exactly the jambs, heads and sills; wall tops and buried faces stay EdgeFaces; total area unchanged');
}
{
  // Stacked openings, an angled wall and an interior passage.
  const b=build(room(opening('d','r-south',{x:0,z:4},{type:'door',width:1.6,height:1.5}),opening('w','r-south',{x:0,z:4},{type:'window',width:1,height:.8,sill:1.8}),
    {op:'wall.add',floorId:'floor_1',id:'slant',value:{a:{x:-3,z:-2},b:{x:1,z:1},role:'interior'}},{op:'opening.add',floorId:'floor_1',id:'p',value:{wallId:'slant',t:.5,type:'door',width:.9,height:2,doorStyle:'empty'}}));
  close(area(split(b).reveals),T*(1.5*2+1.6)+T*2*(1+.8),'stacked openings');
  const v=floorView(b,0),inner=splitRevealFaces(v,buildInteriorSplitMeshData(v).edges);
  close(area(inner.reveals),T*(2*2+.9),'angled interior passage');
  console.log('PASS RevealFaces: stacked openings and a passage in an angled interior wall');
}
{
  // Shaped walls and arches go through the same split.
  let arched=0,shaped=0;
  for(const example of EXAMPLE_CATALOG){
    const b=prepareDocument(JSON.parse(fs.readFileSync(new URL('../'+example.file,import.meta.url),'utf8'))).building,custom=b.openingShapes?.length,profiled=b.wallTypes?.length;
    b.floors.forEach((f,i)=>{
      const v=floorView(b,i);
      for(const [mesh,outer] of [[buildExteriorMeshData(v).edges,true],[buildInteriorSplitMeshData(v).edges,false]]){
        const {edges,reveals}=splitRevealFaces(v,mesh);close(area(edges)+area(reveals),area(mesh),`${example.id} story ${i+1}`,1e-5);
        if(outer&&f.openings.some(o=>v.walls.find(w=>w.id===o.wallId&&w.role==='exterior')))assert.ok(area(reveals)>0,`${example.id}: openings without reveals`);
        if(area(reveals)>0){if(custom)arched++;if(profiled)shaped++;}
      }
    });
  }
  assert.ok(arched&&shaped);
  console.log(`PASS RevealFaces on all ${EXAMPLE_CATALOG.length} examples, with shaped walls and custom doorway outlines: same total area`);
}
{
  const b=build(room(opening('d','r-south',{x:-2,z:4},{type:'door',width:1,height:2.1}))),files=exportGodotFiles(b),blank=exportGodotFiles(build(room()));
  const edge=t=>t.split('\n\n').find(x=>x.startsWith('[sub_resource type="ArrayMesh" id="F01_ExteriorEdgeMesh"'));
  assert.deepEqual(slots(edge(files.tscn)),['EdgeFaces','RevealFaces']);assert.deepEqual(slots(edge(blank.tscn)),['EdgeFaces'],'no openings, no empty slot');
  assert.equal((files.tscn.match(/name="EdgeFaces" type="MeshInstance3D"/g)||[]).length,(blank.tscn.match(/name="EdgeFaces" type="MeshInstance3D"/g)||[]).length,'no extra mesh');
  const apply=spec=>{const layer=parseGameLayer(JSON.stringify({version:1,...spec}));return {layer,tscn:applyGameLayer(files,layer).tscn};};
  const ext=t=>Object.fromEntries([...t.matchAll(/\[ext_resource type="Material" path="([^"]+)" id="([^"]+)"\]/g)].map(m=>[m[2],m[1]]));
  // Materials of the exterior edge mesh, slot by slot, as Godot resolves them.
  const resolve=t=>{const ids=ext(t),surfaces=edge(t).split('"name": ').slice(0,-1).map(s=>ids[/"material": ExtResource\("([^"]+)"\),\n$/.exec(s)?.[1]]??null);
    const node=t.split('\n\n').find(x=>x.startsWith('[node name="EdgeFaces"')&&x.includes('ExteriorWalls'));
    for(const m of node.matchAll(/^surface_material_override\/(\d+) = ExtResource\("([^"]+)"\)/gm))surfaces[m[1]]=ids[m[2]];return surfaces;};
  const E='res://edge.tres',R='res://trim.tres';
  const old=apply({materials:{EdgeFaces:E}});assert.deepEqual(resolve(old.tscn),[E,E],'a layer from before the split keeps its look');assert.ok(!gameLayerSurfaceGaps(files,old.layer).includes('RevealFaces'));
  assert.deepEqual(resolve(apply({materials:{EdgeFaces:E,RevealFaces:R}}).tscn),[E,R]);
  assert.deepEqual(resolve(apply({nodeMaterials:[{part:'exterior_wall',surface:'EdgeFaces',material:E}]}).tscn),[E,E],'node rules fall back too');
  assert.deepEqual(resolve(apply({materials:{RevealFaces:R},nodeMaterials:[{part:'exterior_wall',surface:'EdgeFaces',material:E}]}).tscn),[E,R]);
  assert.deepEqual(resolve(apply({nodeMaterials:[{part:'exterior_wall',surface:'RevealFaces',material:R}]}).tscn),[null,R]);
  console.log('PASS RevealFaces in a game layer: own material, else the EdgeFaces one; one mesh with two slots');
}
