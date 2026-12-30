// Turning stairs (L, U, spiral) and ladders: plan geometry, solids, openings,
// guards, checks, exports, the CLI and the web editor. Expected points come
// from hand-written dimensions. Godot walks them in stair-shape-engine-tests.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {applyTransaction} from '../src/transactions.js';
import {prepareDocument,inspectStair} from '../src/diagnostics.js';
import {validateBuilding} from '../src/validation.js';
import {floorView,makeEmptyBuilding} from '../src/model.js';
import {buildStairMeshData,exportGodotFiles} from '../src/exporter.js';
import {exportGltfFiles} from '../src/gltf-export.js';
import {reachabilityWarnings} from '../src/reachability.js';
import {stairPickDistance} from '../src/selection.js';
import {stairEnds,stairOpeningRects,stairRects,stairSolids,stairFlights,rampCollision,rampLevel,ladderClimb} from '../src/stair-layouts.js';
import {readGlb} from '../qa/glb-reader.mjs';
import {createEditorHarness} from '../qa/editor-harness.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const near=(a,b,m)=>assert.ok(Math.abs(a-b)<1e-6,`${m||''} ${a} != ${b}`);
const nearPoint=(p,x,z,m)=>{near(p.x,x,m);near(p.z,z,m);};
const blank=()=>{const b=makeEmptyBuilding();b.floors[0].id='floor_1';return prepareDocument(b).building;};
const house=[{op:'room.add',floorId:'floor_1',id:'r',value:{minX:-6,maxX:6,minZ:-6,maxZ:6}},{op:'opening.add',floorId:'floor_1',id:'d',value:{type:'door',wallId:'r-south',at:{x:5,z:6},width:1,height:2.1}},{op:'floor.add-top',id:'up',aboveFloorId:'floor_1'},{op:'room.add',floorId:'up',id:'u',value:{minX:-6,maxX:6,minZ:-6,maxZ:6}}];
const add=(value,id='s')=>({op:'stair.add',floorId:'floor_1',id,value:{direction:'north',...value}});
const edit=(operations,input=base,options)=>applyTransaction(input,{version:1,operations},options);
const base=applyTransaction(blank(),{version:1,operations:house}).building;
const KINDS={l:{shape:'l',width:1.2,run:3.4,crossRun:3.2,style:'steps',steps:16},u:{shape:'u',width:1.2,run:4,gap:.2,style:'steps',steps:16},ramp:{shape:'u',width:1.2,run:5},spiral:{shape:'spiral',width:2.4},ladder:{style:'ladder'}};
const DIRECTIONS={north:[0,-1],south:[0,1],east:[1,0],west:[-1,0]};
{
  // Entrance and arrival, right turn, climbing north: worked out by hand.
  const at=v=>stairEnds({x:0,z:0,direction:'north',turn:'right',...v});
  let e=at(KINDS.l);nearPoint(e.bottom,-1,1.7,'L entrance');nearPoint(e.top,1.6,-1.1,'L arrival');nearPoint(e.top.dir,1,0);
  e=at(KINDS.u);nearPoint(e.bottom,-.7,2,'U entrance');nearPoint(e.top,.7,2,'U arrives beside its entrance');nearPoint(e.top.dir,0,1);
  e=at(KINDS.spiral);nearPoint(e.bottom,-.6,0,'spiral entrance');nearPoint(e.top,0,.6,'spiral arrival');nearPoint(e.top.dir,-1,0);
  e=at({...KINDS.spiral,postRadius:.3});nearPoint(e.bottom,-.75,0,'entrance between the post and the edge');nearPoint(e.top,0,.75);near(e.top.width,.9);
  e=stairEnds({x:0,z:0,direction:'north',turn:'left',...KINDS.l});nearPoint(e.bottom,1,1.7);nearPoint(e.top,-1.6,-1.1);nearPoint(e.top.dir,-1,0);
  e=stairEnds({x:2,z:3,direction:'east',turn:'right',...KINDS.l});nearPoint(e.bottom,2-1.7,3-1,'east');nearPoint(e.top,2+1.1,3+1.6,'east, right is south');nearPoint(e.top.dir,0,1);
  let n=0;
  for(const [kind,value] of Object.entries(KINDS))for(const direction of Object.keys(DIRECTIONS))for(const turn of kind==='ladder'?[undefined]:['left','right']){
    const name=`${kind} ${direction} ${turn||''}`,r=edit([add({...value,direction,...(turn?{turn}:{}),x:0,z:0}),{op:'stair.guard',floorId:'floor_1',id:'s'}]);
    assert.equal(r.ok,true,name+JSON.stringify(r.errors));assert.deepEqual(r.warnings,[],name);
    assert.deepEqual(reachabilityWarnings(r.building,{radius:.3}).warnings,[],`${name}: the floor above is reached past the guards`);
    const s=r.building.floors[0].stairs[0],rise=inspectStair(r.building,0,s).rise,{visual,collision,blocker,fill}=stairSolids(s,rise,.18),{bottom}=stairEnds(s);
    nearPoint(bottom.dir,...DIRECTIONS[direction],name);
    // Every solid stands on the stair's own rectangles and between its floors; every face points outward.
    const across=Math.max(...stairRects({...s,x:0,z:0,direction:'north'}).flatMap(q=>[-q.minX,q.maxX])),along=Math.max(...stairRects({...s,x:0,z:0,direction:'north'}).flatMap(q=>[-q.minZ,q.maxZ]));
    for(const solid of [...visual,...collision,...blocker,...fill]){
      for(const p of solid.points){assert.ok(Math.abs(p.x)<=across+1e-6&&Math.abs(p.z)<=along+1e-6,`${name}: inside its footprint`);assert.ok(p.y<=rise+(s.postRadius&&Math.hypot(p.x,p.z)<s.postRadius*1.02?1.05:0)+1e-6&&p.y>=-.35,`${name}: height ${p.y}`);}
      if(!collision.includes(solid)||kind!=='spiral')for(const {indices,normal:q} of solid.faces){const p=solid.points[indices[0]],d=q.x*p.x+q.y*p.y+q.z*p.z;for(const v of solid.points)assert.ok(q.x*v.x+q.y*v.y+q.z*v.z<=d+1e-6,`${name}: convex, faces outward`);}
    }
    near(Math.max(...visual.flatMap(q=>q.points.filter(p=>!s.postRadius||Math.hypot(p.x,p.z)>s.postRadius*1.02).map(p=>p.y))),rise,`${name}: the last step meets the floor`);
    assert.equal(blocker.length>0,s.blockBelow);assert.equal(s.blockBelow,!['spiral','ladder'].includes(kind),`${name}: spirals and ladders are open beneath by default`);
    // Same document again: normalizing changes nothing.
    assert.deepEqual(prepareDocument(r.building).building,r.building);n++;
  }
  console.log(`PASS ${n} turning stairs and ladders: entrances, arrivals, convex solids inside the footprint, no warnings, reachable past their guards`);
}
{
  // The closed space beneath a stair: everything under the walking surface is
  // either stair or fill (else a gap shows) and never both (else it flickers).
  const shapes={straight:{width:1.2,run:4},l:{shape:'l',width:1.2,run:3.8,crossRun:3.6},u:{shape:'u',width:1.2,run:3.6,gap:.2},spiral:{shape:'spiral',width:2.4}};
  const inside=({points,faces},p)=>faces.every(({indices,normal:n})=>{const q=points[indices[0]];return n.x*(p.x-q.x)+n.y*(p.y-q.y)+n.z*(p.z-q.z)<0;});
  let n=0,cases=0;
  for(const [kind,value] of Object.entries(shapes))for(const style of kind==='spiral'?['steps']:['steps','ramp'])for(const steps of [9,16,23])for(const turn of kind==='straight'?[undefined]:['left','right']){
    const name=`${kind} ${style} ${steps} ${turn||''}`,s={direction:'north',x:0,z:0,style,steps,blockBelow:true,...value,...(turn?{turn}:{})},{visual,fill}=stairSolids(s,3,.18);
    assert.ok(fill.length,name);assert.deepEqual(stairSolids({...s,blockBelow:false},3,.18).fill,[],`${name}: open beneath`);
    // Whole fill pieces only: nothing leaves out the top a replaced stair mesh would show.
    const box=[...visual,...fill].flatMap(q=>q.points),span=k=>[Math.min(...box.map(p=>p[k])),Math.max(...box.map(p=>p[k]))],[x0,x1]=span('x'),[z0,z1]=span('z');
    for(let i=0;i<13;i++)for(let j=0;j<61;j++){
      // The first and last samples lie 1 mm inside the sides, where the faults showed.
      const x=x0+.001+(x1-x0-.002)*i/12,z=z0+.001+(z1-z0-.002)*j/60;let top=-1;
      const hits=[];for(let k=0;k<100;k++){const p={x,y:.0137+k*.03,z},seen=visual.some(q=>inside(q,p)),under=fill.filter(q=>inside(q,p)).length;if(seen||under)top=k;hits.push([seen,under]);}
      hits.slice(0,top+1).forEach(([seen,under],k)=>{const at=`${name} at ${x.toFixed(3)}, ${(.0137+k*.03).toFixed(3)}, ${z.toFixed(3)}`;assert.ok(seen||under,`${at}: a gap`);assert.ok(under+(seen?1:0)<2,`${at}: stair and fill overlap`);n++;});
    }
    cases++;
  }
  // The straight stair's exported meshes: the first riser stands at the foot, and a ramp's fill ends at its slab.
  const b=edit([add({width:1.2,run:4,style:'steps',steps:16,x:0,z:0})]).building,view=floorView(b,0),s=b.floors[0].stairs[0],data=buildStairMeshData(view,s);
  assert.ok(data.mesh.vertices.some(p=>Math.abs(p.z-2)<1e-6&&Math.abs(p.y)<1e-6),'a riser at the entrance, down to the floor');
  const ramp=buildStairMeshData(view,{...s,style:'ramp'}),drop=ramp.rampThickness/Math.cos(ramp.angle);
  near(Math.max(...ramp.blockerMesh.vertices.map(p=>p.y)),ramp.rise-drop,'the fill meets the underside of the ramp');
  console.log(`PASS the fill beneath ${cases} stairs meets their steps, slabs and landings: no gap and no overlap at ${n} points`);
}
{
  // The inner corner of an L and the landing quarter of a spiral stay floor.
  const covers=(s,x,z)=>stairOpeningRects({x:0,z:0,direction:'north',turn:'right',...s}).some(q=>x>q.minX&&x<q.maxX&&z>q.minZ&&z<q.maxZ);
  assert.equal(covers(KINDS.l,1,1),false);assert.equal(covers(KINDS.l,-1,1),true);assert.equal(covers(KINDS.l,1,-1.1),true);
  assert.equal(covers(KINDS.spiral,-.6,.6),false);assert.equal(covers(KINDS.spiral,.6,.6),true);assert.equal(covers(KINDS.u,0,1.9),true);
  const l=edit([add({...KINDS.l,x:0,z:0}),{op:'stair.guard',floorId:'floor_1',id:'s'}]).building;
  assert.deepEqual(l.floors[1].railings.map(q=>q.id),['s-guard-north','s-guard-west','s-guard-south','s-guard-west-2','s-guard-north-2']);
  assert.equal(edit([{op:'stair.guard',floorId:'floor_1',id:'s'}],l).ok,true,'guarding twice skips what is railed');
  // A second stair may stand in the L's free corner, not on its steps.
  const small={style:'ladder',direction:'north'};
  assert.deepEqual(edit([add({...KINDS.l,x:0,z:0}),add({...small,x:1.1,z:1.2},'t')]).warnings,[]);
  assert.match(JSON.stringify(edit([add({...KINDS.l,x:0,z:0}),add({...small,x:-1,z:1},'t')])),/overlap/i);
  const s=l.floors[0].stairs[0];assert.equal(stairPickDistance(s,{x:1,z:1.2},50),null,'a click in the free corner is not the stair');assert.ok(stairPickDistance(s,{x:-1,z:1},50)<1);
  console.log('PASS openings: the L corner and the spiral landing stay floor; guards, overlap and picking follow the real outline');
}
{
  const ok=v=>{const r=edit([add(v)]);assert.equal(r.ok,true,JSON.stringify(r.errors));return r;};
  const bad=(v,pattern)=>{const r=edit([add(v)]);assert.equal(r.ok,false,JSON.stringify(v));assert.match(JSON.stringify(r.errors),pattern);};
  let s=ok({shape:'l',entrance:{x:-3,z:4},width:1.2,run:3.6}).building.floors[0].stairs[0];
  assert.equal(s.turn,'right');assert.equal(s.crossRun,3.6);assert.equal('entrance' in s,false);nearPoint(stairEnds(s).bottom,-3,4,'entrance places the stair');
  s=ok({shape:'spiral',x:0,z:0,width:2}).building.floors[0].stairs[0];assert.deepEqual([s.run,s.style,s.steps,s.turn,s.postRadius],[2,'steps',16,'right',.1]);
  for(const [width,post] of [[1.4,.1],[2.4,.3],[2.7,.45],[5,.45]])near(ok({shape:'spiral',x:0,z:0,width}).building.floors[0].stairs[0].postRadius,post,`default post of a ${width} m spiral`);
  assert.equal(ok({shape:'spiral',x:0,z:0,width:2.4,postRadius:.2}).building.floors[0].stairs[0].postRadius,.2);
  bad({shape:'spiral',x:0,z:0,width:2.4,postRadius:.7},/postRadius of a spiral 2.4 m wide must be 0.05 to 0.6/);bad({shape:'l',x:0,z:0,width:1.2,run:3.6,postRadius:.2},/postRadius applies to/);
  s=ok({style:'ladder',x:0,z:0}).building.floors[0].stairs[0];assert.deepEqual([s.width,s.run,s.label,s.blockBelow],[.8,.9,'Ladder',false]);
  s=ok({shape:'straight',x:0,z:0,width:1.2,run:4}).building.floors[0].stairs[0];assert.equal('shape' in s,false,'a straight stair is stored as before');
  const named=applyTransaction(base,{version:1,points:{foot:{x:-3,z:4}},operations:[add({shape:'l',entrance:'foot',width:1.2,run:3.6})]});assert.equal(named.ok,true,JSON.stringify(named.errors));
  nearPoint(stairEnds(ok({entrance:{x:1,z:3},width:1.2,run:4}).building.floors[0].stairs[0]).bottom,1,3,'straight stairs take entrance too');
  bad({shape:'l',entrance:{x:0,z:0},x:0,z:0,width:1.2,run:3.6},/either entrance or x and z/);
  bad({shape:'z',x:0,z:0,width:1.2,run:4},/one of|must be/);bad({shape:'u',x:0,z:0,width:1.2,run:1.5},/includes its landing/);bad({shape:'l',x:0,z:0,width:1.2,run:3,crossRun:1.4},/crossRun/);
  bad({shape:'spiral',x:0,z:0,width:1.2},/diameter/);bad({shape:'spiral',x:0,z:0,width:2,run:3},/leave run out/);bad({shape:'spiral',x:0,z:0,width:2,style:'ramp'},/steps, not a ramp/);bad({shape:'spiral',x:0,z:0,width:2,steps:4},/at least 8 steps/);
  bad({style:'ladder',x:0,z:0,blockBelow:true},/no space beneath/);bad({style:'ladder',shape:'l',x:0,z:0},/no shape/);bad({x:0,z:0,width:1.2,run:4,turn:'left'},/turn applies to/);bad({shape:'l',x:0,z:0,width:1.2,run:4,gap:1},/gap applies to/);bad({x:0,z:0,width:1.2,run:.6},/at least 1 m|1/);
  // Updates between shapes drop the fields the new shape does not have.
  let b=ok({shape:'u',x:0,z:0,width:1.2,run:4,gap:.3}).building;
  const update=value=>{const r=edit([{op:'stair.update',floorId:'floor_1',id:'s',value}],b);assert.equal(r.ok,true,JSON.stringify(r.errors));b=r.building;return b.floors[0].stairs[0];};
  s=update({shape:'l'});assert.deepEqual([s.crossRun,'gap' in s],[4,false]);s=update({shape:'spiral',width:2.4,steps:16});assert.equal(s.postRadius,.3);s=update({width:3});assert.equal(s.postRadius,.45,'an unchosen post follows the width');
  s=update({postRadius:.25});s=update({width:2.6});assert.equal(s.postRadius,.25,'a chosen one stays');s=update({shape:'l',width:1.2,run:4});assert.equal('postRadius' in s,false);
  s=update({shape:'straight'});assert.deepEqual(['shape','turn','crossRun','gap','postRadius'].filter(k=>k in s),[]);
  // A spiral saved before postRadius keeps its thin post, ending under the floor above.
  const old=edit([add({shape:'spiral',x:0,z:0,width:2.4})]).building;delete old.floors[0].stairs[0].postRadius;const kept=prepareDocument(old).building.floors[0].stairs[0];
  assert.equal('postRadius' in kept,false);near(Math.max(...stairSolids(kept,3,.18).visual.flatMap(q=>q.points.map(p=>p.y))),3);nearPoint(stairEnds(kept).bottom,-.6,0);
  // Files with impossible shapes are errors, and too steep ones warnings.
  const broken=structuredClone(b);Object.assign(broken.floors[0].stairs[0],{shape:'l',width:3,run:2});assert.ok(validateBuilding(broken).errors.some(e=>/landing/.test(e.message)));
  broken.floors[0].stairs[0].shape='zigzag';assert.ok(validateBuilding(broken).errors.some(e=>/shape must be/.test(e.message)));
  assert.match(ok({shape:'u',x:0,z:0,width:1.2,run:2}).warnings.map(w=>w.message).join(),/exceeds 45 degrees/);
  assert.deepEqual(ok({style:'ladder',x:0,z:0}).warnings,[],'a ladder is meant to be steep');
  console.log('PASS stair.add/update: entrance points, defaults, shape changes, refusals and slope warnings');
}
{
  // Straight flights walk on a ramp whose last 8 cm is level, shorter where it would pass 44.5 degrees.
  for(const [run,level] of [[6.5,.08],[4,.08],[3.08,3.08-3/Math.tan(44.5*Math.PI/180)],[3,0],[2.4,0]]){
    const plan=(a,b)=>[{x:-.6,z:-a},{x:.6,z:-a},{x:.6,z:-b},{x:-.6,z:-b}],points=rampCollision(plan,run,0,3,.2),top=points.filter(p=>p.y===3).map(p=>-p.z);
    near(rampLevel(run,3),level);near(Math.max(...top)-Math.min(...top),level);assert.equal(points.length,level?10:8);
    const tucked=rampCollision(plan,run,0,3,.2,.1);near(Math.max(...tucked.map(p=>-p.z)),run+.1);assert.ok(tucked.filter(p=>-p.z>run+1e-9).every(p=>p.y<3-.05),'only below the floor above');
    const [flight]=stairFlights({shape:'straight',width:1.2,run,steps:12},3),authored=Math.atan2(3,run)*180/Math.PI;near(flight.slopeDegrees,Math.atan2(3,run-level)*180/Math.PI);assert.ok(flight.slopeDegrees<=Math.max(44.5,authored)+1e-6);
  }
  // Exports: Godot nodes, and the same collision as convex pieces in the .glb for Unreal.
  for(const [kind,value] of Object.entries(KINDS)){
    const b=edit([add({...value,x:0,z:0})]).building,s=b.floors[0].stairs[0],rise=inspectStair(b,0,s).rise,solids=stairSolids(s,rise,.18),scene=exportGodotFiles(b,{collision:true}).tscn,ladder=kind==='ladder';
    const body=ladder?'LadderBody':'WalkableRamp',at=name=>scene.split('[node ').filter(t=>new RegExp(`parent="[^"]*/${name}"`).test(t)&&/type="CollisionShape3D"/.test(t)).length;
    assert.equal(at(body),solids.collision.length,kind);assert.equal(at('UnderStairBlocker'),solids.blocker.length,kind);
    assert.match(scene,new RegExp(`name="${ladder?'Ladder':'Staircase'}_001_`));assert.match(scene,new RegExp(`metadata/building_part = "${ladder?'ladder':'stair'}"`));assert.doesNotMatch(scene,/NaN|Infinity|undefined/);
    assert.equal(/name="ClimbBottom" type="Marker3D"/.test(scene)&&/metadata\/climb_height/.test(scene),ladder);
    const off=exportGodotFiles(b,{collision:false}).tscn;assert.doesNotMatch(off,new RegExp(`name="${body}"`));
    const {json}=readGlb(exportGltfFiles(b,{collision:true}).glb),names=json.nodes.map(n=>n.name);
    const mesh=ladder?'LadderMesh':value.shape==='u'&&!value.style?'RampMesh':'Steps';assert.ok(names.some(n=>n.startsWith(mesh)),`${kind}: ${mesh} in the .glb`);
    const pieces=names.filter(n=>/^UCX_/.test(n)&&new RegExp(`(${mesh}|${body})`).test(n)).length;assert.ok(pieces>=solids.collision.length,`${kind}: ${pieces} convex pieces for ${solids.collision.length} solids`);
  }
  const climb=ladderClimb({...KINDS.ladder,width:.8,run:.9,direction:'north'},3);assert.ok(climb.bottom.z>climb.top.z&&climb.top.y===3);
  console.log('PASS exports: one convex shape per ramp, landing or part of a tread in Godot and in the .glb; ladders have climb markers');
}
{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'stair-shapes-'));
  try{
    const cli=(args,expected=0)=>{const r=spawnSync(process.execPath,[path.join(root,'cli.mjs'),...args],{cwd:temp,encoding:'utf8',timeout:60000,maxBuffer:3e7});assert.equal(r.status,expected,r.stdout+r.stderr);return r.stdout;};
    const operations=[...house,add({...KINDS.l,x:-3,z:0}),add({...KINDS.spiral,x:3,z:-2},'sp'),add({...KINDS.ladder,x:3,z:3},'la')];
    fs.writeFileSync(path.join(temp,'s.edit.json'),JSON.stringify({version:1,operations}));
    const text=cli(['new','--ops','s.edit.json','--out','s.json','--warnings-as-errors','--verbose']);assert.match(text,/l right steps/);assert.match(text,/ladder/);
    const made=JSON.parse(fs.readFileSync(path.join(temp,'s.json'),'utf8'));assert.deepEqual(made,JSON.parse(JSON.stringify(applyTransaction(blank(),{version:1,operations}).building)));
    const stairs=JSON.parse(cli(['inspect','s.json','--json'])).results[0].inspection.floors[0].stairs;
    assert.deepEqual(stairs.map(s=>s.shape??s.style),['l','spiral','ladder']);nearPoint(stairs[0].entrance,-4,1.7,'inspect gives the entrance');nearPoint(stairs[0].arrival,-1.4,-1.1,'and the arrival');assert.equal(stairs[0].flights.length,2);
    assert.deepEqual(JSON.parse(cli(['validate','s.json','--reachability','--json'])).results[0].warnings,[]);
    console.log('PASS CLI: new --ops, inspect entrances and flights, route check');
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
}
{
  // Web: the tool draws each kind and the panel edits it, through the same code.
  const e=await createEditorHarness(),{$}=e,set=async(id,value)=>{const n=$(id);n.value=String(value);await n.dispatch('change');};
  await e.loadBuildingData(structuredClone(base));
  await set('#new-stair-style','steps');await set('#new-stair-shape','l');assert.equal($('#new-stair-turn-row').hidden,false);assert.equal($('#new-stair-shape-row').hidden,false);
  await set('#new-stair-shape','spiral');assert.equal($('#new-stair-steps').value,'16');
  await set('#new-stair-style','ladder');assert.equal($('#new-stair-shape-row').hidden,true);assert.equal($('#new-stair-block-row').hidden,true);assert.equal($('#new-stair-width').value,'0.8');
  // Drags: the entrance is where the drag starts; spirals and ladders take only the direction from it.
  const point=async(type,x,z)=>{const p=e.coordinates({x,z});await $('#plan-canvas').dispatch(type,{clientX:p.x,clientY:p.y});};
  const draw=async(style,shape,width,x,z,X,Z)=>{
    await e.loadBuildingData(structuredClone(base));await $('[data-tool="stair"]').click();
    await set('#new-stair-style',style);if(style!=='ladder')await set('#new-stair-shape',shape);await set('#new-stair-width',width);
    await point('pointerdown',x,z);await point('pointermove',X,Z);await point('pointerup',X,Z);return e.snapshot().floors[0].stairs[0];
  };
  let d=await draw('steps','l',1.5,-3,3,-3,-1);assert.deepEqual([d.shape,d.run,d.crossRun,d.direction,d.turn],['l',4,4,'north','right']);nearPoint(stairEnds(d).bottom,-3,3,'L drawn from its entrance');
  d=await draw('steps','u',1.5,-3,-2,-3,2);assert.deepEqual([d.shape,d.run,d.direction],['u',4,'south']);nearPoint(stairEnds(d).bottom,-3,-2,'U drawn from its entrance');
  d=await draw('steps','spiral',2.5,0,0,1,0);assert.deepEqual([d.shape,d.width,d.run,d.direction],['spiral',2.5,2.5,'east']);near(d.postRadius,.35);nearPoint(stairEnds(d).bottom,0,0);
  d=await draw('ladder','',.8,1,1,1,0);assert.deepEqual([d.style,d.x,d.z,d.run,d.direction],['ladder',1,1,.9,'north']);
  d=await draw('steps','u',1.5,0,0,0,1);assert.equal(d,undefined,'a run with no room for its landing is refused');assert.match($('#status-text').textContent,/landing/);
  const start=edit([add({...KINDS.u,x:0,z:0})]).building;await e.loadBuildingData(structuredClone(start));e.chooseSelection({type:'stair',id:'s'});
  const field=label=>{const row=$('#selection-form').children.find(n=>n.textContent.startsWith(label));assert.ok(row,label);return row.querySelector('input, select');},change=async(label,value)=>{const n=field(label);n.value=value;await n.dispatch('change');return e.snapshot().floors[0].stairs[0];};
  assert.deepEqual(await change('Turn','left'),edit([{op:'stair.update',floorId:'floor_1',id:'s',value:{turn:'left'}}],start).building.floors[0].stairs[0],'the panel and stair.update agree');
  let s=await change('Gap between flights',.4);assert.equal(s.gap,.4);
  s=await change('Run',1);assert.equal(s.run,4,'an impossible run is refused');assert.match($('#status-text').textContent,/landing/);
  s=await change('Shape','l');assert.deepEqual([s.shape,s.crossRun,'gap' in s],['l',4,false]);s=await change('Cross run',3);assert.equal(s.crossRun,3);
  s=await change('Shape','spiral');assert.deepEqual([s.shape,s.run,s.steps,s.postRadius],['spiral',s.width,16,.3]);
  s=await change('Post radius',.2);assert.equal(s.postRadius,.2);s=await change('Post radius',2);assert.equal(s.postRadius,.2,'a post that fills the stair is refused');assert.match($('#status-text').textContent,/postRadius/);
  s=await change('Shape','straight');assert.equal('shape' in s,false);s=await change('Style','ladder');assert.deepEqual([s.style,s.width,s.run],['ladder',.8,.9]);
  assert.deepEqual(validateBuilding(e.snapshot()).errors,[]);await $('#undo-btn').click();assert.equal(e.snapshot().floors[0].stairs[0].style,'steps');assert.deepEqual(e.errors??[],[]);
  console.log('PASS web: tool settings, the selection panel, refusals and undo');
}
{
  // Stairs stacked in a stairwell: the guard leaves the next stair's entrance open.
  const three=applyTransaction(base,{version:1,operations:[{op:'floor.add-top',id:'top',aboveFloorId:'up'},{op:'room.add',floorId:'top',id:'t',value:{minX:-6,maxX:6,minZ:-6,maxZ:6}}]}).building;
  const guard=(floorId,id)=>({op:'stair.guard',floorId,id});let n=0;
  for(const [kind,value] of Object.entries({...KINDS,straight:{width:1.2,run:4}}))for(const direction of Object.keys(DIRECTIONS))for(const turn of ['ladder','straight'].includes(kind)?[undefined]:['left','right']){
    // Ladders and straight flights stacked in place would arrive in the next opening.
    if(['ladder','straight','l'].includes(kind))continue;
    const name=`${kind} ${direction} ${turn}`,v={...value,direction,turn,x:0,z:0},r=edit([add(v),{...add(v,'s2'),floorId:'up'},guard('floor_1','s'),guard('up','s2')],three);
    assert.equal(r.ok,true,name+JSON.stringify(r.errors));assert.deepEqual(reachabilityWarnings(r.building,{radius:.3}).warnings,[],`${name}: every floor is reached`);
    const alone=edit([add(v),guard('floor_1','s')],three).building.floors[1].railings;
    assert.equal(r.building.floors[1].railings.length,alone.length-(kind==='u'?0:1),`${name}: only the entrance opens (a U keeps a short rail in its 0.2 m gap)`);
    assert.equal(r.building.floors[2].railings.length,alone.length,`${name}: the top opening is railed all round`);
    const again=edit([guard('floor_1','s')],r.building);assert.equal(again.ok,true,name+JSON.stringify(again.errors));assert.deepEqual(again.building.floors[1].railings,r.building.floors[1].railings,'guarding twice adds nothing');n++;
  }
  // In a recipe the guard may come before the next stair (MedievalPubg's lighthouse), unless the recipe takes the rail away itself.
  for(const kind of ['spiral','u'])for(const direction of Object.keys(DIRECTIONS)){
    const v={...KINDS[kind],direction,x:0,z:0},next={...add(v,'s2'),floorId:'up'},after=edit([add(v),next,guard('floor_1','s'),guard('up','s2')],three),before=edit([add(v),guard('floor_1','s'),next,guard('up','s2')],three);
    assert.equal(before.ok,true,JSON.stringify(before.errors));assert.deepEqual(before.building,after.building,`${kind} ${direction}: the same in either order`);assert.deepEqual(before.warnings,after.warnings);
    const all=edit([add(v),guard('floor_1','s')],three).building.floors[1].railings.map(q=>q.id),gone=all.filter(id=>!after.building.floors[1].railings.some(q=>q.id===id));
    for(const id of gone){const old=edit([add(v),guard('floor_1','s'),next,{op:'railing.remove',floorId:'up',id}],three);assert.equal(old.ok,true,JSON.stringify(old.errors));assert.equal(old.building.floors[1].railings.length,all.length-1);}
  }
  assert.match(JSON.stringify(edit([add({...KINDS.spiral,x:0,z:0}),guard('floor_1','s'),{op:'stair.add',floorId:'up',id:'s2',value:{x:0}}],three).errors),/operations\/2/,'a later stair that does not fit is reported at its own operation');
  // A stair that starts beside the rail but climbs away from the opening leaves it closed.
  const away=edit([add({...KINDS.spiral,x:0,z:0}),{op:'stair.add',floorId:'up',id:'s2',value:{entrance:{x:-.75,z:.1},direction:'south',width:1,run:4}},guard('floor_1','s')],three).building;
  assert.equal(away.floors[1].railings.length,edit([add({...KINDS.spiral,x:0,z:0}),guard('floor_1','s')],three).building.floors[1].railings.length);
  // The post goes on as a newel, unless the next spiral's post stands on it.
  const spiral=(b,fi)=>stairSolids(b.floors[fi].stairs[0],3,.18,b.floors[fi+1]?.stairs).collision.at(-1).points.reduce((m,p)=>Math.max(m,p.y),0);
  const v={...KINDS.spiral,x:0,z:0},stacked=edit([add(v),{...add(v,'s2'),floorId:'up'}],three).building;near(spiral(stacked,0),3);near(spiral(stacked,1),4.05);
  const strip=list=>list.map(({id,...q})=>q);
  const e=await createEditorHarness();await e.loadBuildingData(structuredClone(stacked));e.chooseSelection({type:'stair',id:'s'});
  await e.$('#guard-stair-btn').click();
  assert.deepEqual(strip(e.snapshot().floors[1].railings),strip(edit([guard('floor_1','s')],stacked).building.floors[1].railings),'the web button and stair.guard agree');
  console.log(`PASS stacked stairs: ${n} pairs keep the next entrance open and every floor reachable; posts join; web and CLI agree`);
}
