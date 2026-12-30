// Handrails on stair flights and landings (stair.handrail): where they run,
// which sides they leave to walls, how they join a guard, and that recipes, the
// CLI and the web panel give the same. Expected positions are worked out by
// hand. Godot shoves a character against them in handrail-engine-tests.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createEditorHarness} from '../qa/editor-harness.mjs';
import {applyTransaction} from '../src/transactions.js';
import {prepareDocument,inspectPlatform,inspectStair} from '../src/diagnostics.js';
import {validateBuilding} from '../src/validation.js';
import {floorView,makeEmptyBuilding,subtractRectAreas} from '../src/model.js';
import {buildRailingMeshData,collisionParts,exportGodotFiles,floorRectanglesForView} from '../src/exporter.js';
import {applyGameLayer,gameLayerSurfaceGaps,parseGameLayer} from '../src/game-layer.js';
import {buildGlb} from '../src/gltf-export.js';
import {handrailSolids,platformStepRails} from '../src/stair-handrails.js';
import {RAILING_STYLES,stairLocal,stairOpeningRects} from '../src/stair-layouts.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),near=(a,b,text,e=1e-6)=>assert.ok(Math.abs(a-b)<=e,`${text}: ${a}, expected ${b}`);
const blank=()=>{const b=makeEmptyBuilding();b.floors[0].id='floor_1';return prepareDocument(b).building;};
const room=(floorId,id)=>({op:'room.add',floorId,id,value:{minX:-6,maxX:6,minZ:-6,maxZ:6}});
const house=[room('floor_1','r'),{op:'floor.add-top',id:'up',aboveFloorId:'floor_1'},room('up','u')];
const base=applyTransaction(blank(),{version:1,operations:house}).building,edit=(operations,b=base)=>applyTransaction(b,{version:1,operations});
const add=(value,id='s')=>({op:'stair.add',floorId:'floor_1',id,value:{direction:'north',...value}}),guard={op:'stair.guard',floorId:'floor_1',id:'s'};
const KINDS={straight:{width:1.2,run:4,style:'steps',steps:16},ramp:{width:1.4,run:6,style:'ramp'},l:{shape:'l',width:1.2,run:3.6,crossRun:3.4,style:'steps',steps:16},u:{shape:'u',width:1.2,run:3.8,gap:.2,style:'steps',steps:16},spiral:{shape:'spiral',width:2.7,steps:16}};
const rails=b=>{const s=b.floors[0].stairs.at(-1),rise=inspectStair(b,0,s).rise;return {s,rise,solids:handrailSolids(floorView(b,0),s,rise,b.floors[1])};};
// Points of the panels, in plan from the stair's centre: node frame, climbing toward -Z.
const reach=(solids,pick)=>solids.collision.flatMap(q=>q.points).map(pick);
{
  let n=0;
  for(const [kind,value] of Object.entries(KINDS))for(const direction of ['north','south','east','west'])for(const turn of value.shape?['left','right']:[undefined])for(const style of RAILING_STYLES){
    const name=[kind,direction,turn,style].filter(Boolean).join(' '),r=edit([add({...value,direction,...(turn?{turn}:{}),x:.5,z:-.25,handrail:{sides:'both',height:.95,style}}),guard]);
    assert.equal(r.ok,true,name+JSON.stringify(r.errors));const {s,rise,solids}=rails(r.building);
    // 3 cm above its height, and a little more on a slope, where it is as thick measured across.
    const top=Math.max(...solids.visual.flatMap(q=>q.points.map(p=>p.y)));assert.ok(top>=rise+.98-1e-6&&top<rise+1,`${name}: the rail's top at the arrival, ${top-rise}`);
    assert.ok(r.building.floors[1].railings.every(q=>q.height===.95&&q.style===style),`${name}: the guard matches the handrail`);
    // Inside the opening it climbs through, so it never meets the slab above.
    const open=stairOpeningRects(s);
    for(const solid of [...solids.visual,...solids.glass,...solids.collision]){
      for(const f of solid.faces){const [a,b,c]=f.indices.map(i=>solid.points[i]),cross=(b.y-a.y)*(c.z-a.z)-(b.z-a.z)*(c.y-a.y);assert.ok(Number.isFinite(cross+f.normal.x+f.normal.y+f.normal.z),name);
        // Convex: no point lies outside any face (the mitred beams of a spiral twist by 2 or 3 mm).
        const p=solid.points[f.indices[0]];assert.ok(solid.points.every(q=>(q.x-p.x)*f.normal.x+(q.y-p.y)*f.normal.y+(q.z-p.z)*f.normal.z<4e-3),`${name}: convex, faces outward`);}
    }
    const local=q=>stairLocal(s,q),rects=open.map(o=>{const a=local({x:o.minX,z:o.minZ}),b=local({x:o.maxX,z:o.maxZ});return {minX:Math.min(a.x,b.x),maxX:Math.max(a.x,b.x),minZ:Math.min(a.z,b.z),maxZ:Math.max(a.z,b.z)};});
    const mirror=turn==='left'?-1:1;
    for(const p of solids.collision.flatMap(q=>q.points))assert.ok(rects.some(o=>mirror*p.x>=o.minX-.011&&mirror*p.x<=o.maxX+.011&&p.z>=o.minZ-.011&&p.z<=o.maxZ+.011),`${name}: a panel leaves the opening at ${JSON.stringify(p)}`);
    n++;
  }
  console.log(`PASS ${n} handrails: convex solids, the rail level with its guard, inside the opening`);
}
{
  // Sides are seen while climbing: north is -Z, so left is -X.
  const sides=(value,sides,extra=[])=>rails(edit([...extra,add({...value,x:0,z:0,handrail:{sides}})]).building).solids,xs=q=>reach(q,p=>p.x),zs=q=>reach(q,p=>p.z);
  let q=sides(KINDS.straight,'left');near(Math.min(...xs(q)),-.59,'left rail');near(Math.max(...xs(q)),-.51,'left rail only');near(Math.max(...zs(q)),2,'from the first step');near(Math.min(...zs(q)),-2,'to the floor above');
  q=sides(KINDS.straight,'right');near(Math.min(...xs(q)),.51,'right rail only');
  // Half-way up, the rail is half the rise plus its height.
  const mid=q.visual.flatMap(v=>v.points).filter(p=>Math.abs(p.z+2)<1e-6).map(p=>p.y),{rise}=rails(edit([add({...KINDS.straight,x:0,z:0,handrail:{}})]).building);near(Math.max(...mid),rise+.03*Math.hypot(4,rise)/4+1,'sloped rail at the top edge');
  // An L turning right: left is the outside, round the landing's two far edges.
  q=sides(KINDS.l,'left');near(Math.min(...xs(q)),-1.69,'outside of the L');near(Math.min(...zs(q)),-1.79,'round the back of the landing');near(Math.max(...xs(q)),1.7,'to its arrival');
  q=sides(KINDS.l,'right');near(Math.min(...xs(q)),-.59,'inside of the L');
  q=sides({...KINDS.l,turn:'left'},'left');near(Math.max(...xs(q)),.59,'turning left, left is the inside');
  // A U: the inner rail closes the landing across the gap.
  q=sides(KINDS.u,'right');near(Math.min(...xs(q)),-.19,'inner rail of the U');near(Math.max(...xs(q)),.19,'both flights');near(Math.min(...zs(q)),-1.9+1.2-.09,'across the gap');
  // A spiral: outside only, on the edge of its treads.
  q=sides(KINDS.spiral,'both');const r=reach(q,p=>Math.hypot(p.x,p.z));assert.ok(Math.min(...r)>1.35-.01&&Math.max(...r)<1.35+.06,'round the outside');
  console.log('PASS sides: left and right while climbing, round the landings and the outside of a spiral');
}
{
  // Automatic leaves a side to the wall beside it; half walls do not close a flight that climbs past them.
  const wall=(id,a,b,extra={})=>({op:'wall.add',floorId:'floor_1',id,value:{a,b,...extra}}),beside=(extra,handrail={})=>{const b=edit([wall('w',{x:-.7,z:2.4},{x:-.7,z:-2.4},extra),add({...KINDS.straight,x:0,z:0,handrail})]).building;return inspectStair(b,0,b.floors[0].stairs[0]).handrail;};
  assert.deepEqual(beside({}),{sides:'auto',height:1,style:'two_rail',railedSides:['right'],skipped:[{side:'left',part:'flight',by:'wall'}],clearWidth:1.02});
  assert.deepEqual(beside({height:1.2}).railedSides,['left','right'],'a low wall does not hold a climber at the top');
  assert.deepEqual(beside({},{sides:'both'}).railedSides,['left','right']);assert.equal(beside({},{sides:'left'}).clearWidth,1.11);
  // A U in a corner keeps its inner rail and loses the parts along the walls.
  const u=edit([wall('w',{x:-1.4,z:2.4},{x:-1.4,z:-2.4}),wall('n',{x:-1.4,z:-2},{x:2,z:-2}),add({...KINDS.u,x:0,z:0,handrail:{}})]).building,h=inspectStair(u,0,u.floors[0].stairs[0]).handrail;
  assert.deepEqual(h.skipped,[{side:'left',part:'first flight',by:'wall'},{side:'left',part:'landing',by:'wall'},{side:'left',part:'landing',by:'wall'}]);assert.deepEqual(h.railedSides,['left','right']);
  console.log('PASS automatic: a wall beside a flight or landing closes that part, a low wall does not');
}
{
  // The rail is joined to the guard's end, 0.11 m away; without a guard it stops at its own post.
  const far=ops=>Math.max(...reach(rails(edit(ops).building).solids,p=>Math.abs(p.x))),v=add({...KINDS.straight,x:0,z:0,handrail:{}});
  near(far([v]),.59,'no guard');near(far([v,guard]),.62,'up to the face of the guard');
  near(far([v,{...guard,value:{height:1.2}}]),.62,'a guard of another height still closes the gap');
  console.log('PASS the handrail meets the guard above');
}
{
  // wallRail: a slim rail on the wall instead of nothing. The wall's face is at -0.61, the bar's middle 6.5 cm from it.
  const wall=(id,a,b,floorId='floor_1',extra={})=>({op:'wall.add',floorId,id,value:{a,b,...extra}}),line=[{x:-.7,z:2.4},{x:-.7,z:-2.4}],stair=(value,handrail)=>add({...value,x:0,z:0,handrail:{wallRail:true,...handrail}});
  const see=ops=>{const b=edit(ops).building,q=rails(b);return {...q,b,h:inspectStair(b,0,q.s).handrail,wall:q.solids?q.solids.visual.flatMap(v=>v.points).filter(p=>p.x<-.4):[]};};
  let q=see([wall('w',...line),wall('up-w',...line,'up'),stair(KINDS.straight)]);
  assert.deepEqual(q.h,{sides:'auto',height:1,style:'two_rail',wallRail:true,railedSides:['right'],wallRails:[{side:'left',part:'flight'}],skipped:[],clearWidth:1.02});
  near(Math.min(...q.wall.map(p=>p.x)),-.61,'to the face of the wall');assert.ok(Math.max(...q.wall.map(p=>p.x))<-.52,'slim');near(Math.max(...q.wall.map(p=>p.y)),q.rise+1,'as high as a rail on posts',.04);
  near(Math.min(...q.wall.map(p=>p.z)),-2,'to the top',.03);near(Math.max(...q.wall.map(p=>p.z)),2,'from the first step',.03);assert.ok(q.solids.collision.flatMap(v=>v.points).every(p=>p.x>0),'the wall is its collision');
  // No wall on the floor above: it stops below the top of the one it is on.
  q=see([wall('w',...line),stair(KINDS.straight)]);assert.ok(Math.max(...q.wall.map(p=>p.y))<=2.8);near(Math.min(...q.wall.map(p=>p.z)),2-1.75*4/q.rise,'where it passes the wall',.03);
  // Not across a door: on past its frame.
  const door=(at,width)=>({op:'opening.add',floorId:'floor_1',id:'d',value:{type:'door',wallId:'w',at,width,height:2.1}});
  q=see([wall('w',...line),wall('up-w',...line,'up'),door({x:-.7,z:1.2},.8),stair(KINDS.straight)]);assert.ok(!q.wall.some(p=>p.z>.69&&p.z<1.71),'open in front of the door');assert.equal(q.h.wallRails.length,1,'0.26 m before it is too short for a rail');
  // Round the corner of an L in one piece; both sides of a stair between walls; a shaped wall has no face for it.
  const corner=['floor_1','up'].flatMap(at=>[wall(at+'-w',{x:-1.8,z:2.4},{x:-1.8,z:-1.9},at),wall(at+'-n',{x:-1.8,z:-1.9},{x:2,z:-1.9},at)]);q=see([...corner,stair(KINDS.l)]);
  assert.deepEqual(q.h.wallRails,['first flight','landing','landing','second flight'].map(part=>({side:'left',part})));assert.deepEqual([q.h.railedSides,q.h.skipped],[['right'],[]]);
  q=see([wall('w',...line),wall('e',{x:.7,z:2.4},{x:.7,z:-2.4}),stair(KINDS.straight,{sides:'both'})]);assert.deepEqual([q.h.railedSides,q.h.wallRails.map(r=>r.side),q.solids.collision],[[],['left','right'],[]]);
  assert.match(exportGodotFiles(q.b,{collision:true}).tscn,/name="Handrail" type="MeshInstance3D"/);assert.doesNotMatch(exportGodotFiles(q.b,{collision:true}).tscn,/HandrailBody/);
  assert.equal('wallRail' in edit([add({...KINDS.straight,x:0,z:0,handrail:{wallRail:false}})]).building.floors[0].stairs[0].handrail,false,'off is not stored');
  assert.match(JSON.stringify(edit([stair(KINDS.straight,{wallRail:'yes'})]).errors),/wallRail must be true or false/);
  console.log('PASS wall rails: on the face, round corners, past doors, up to the top of the wall, no collision');
}
{
  // Platform steps: 0.54 m above the ground in 3 risers, so 2 treads of 0.28 m.
  const deck=(edge,handrail,extra={})=>({op:'platform.add',floorId:'floor_1',id:'p',value:{kind:'deck',minX:8,maxX:12,minZ:-2,maxZ:2,steps:{edge,base:-.54,...(handrail===undefined?{}:{handrail})},...extra}});
  for(const edge of ['minX','maxX','minZ','maxZ']){
    const b=edit([deck(edge,{sides:'both'})]).building,view=floorView(b,0),r=platformStepRails(view,b.floors[0].platforms[0]),ys=r.solids.visual.flatMap(q=>q.points.map(p=>p.y)),pts=r.solids.collision.flatMap(q=>q.points);
    near(r.rise,.54,edge);near(Math.max(...ys),1.54+.03*Math.hypot(.56,.36)/.56,`${edge}: 1 m above the deck where it arrives`);near(Math.min(...ys),.17,`${edge}: posts stand on the first tread`);
    near(Math.max(...pts.map(p=>p.x)),.59,edge);near(Math.min(...pts.map(p=>p.x)),-.59,edge);near(Math.max(...pts.map(p=>p.z)),.28,edge);near(Math.min(...pts.map(p=>p.z)),-.28,edge);
    // Node frame: -Z climbs to the deck, on every edge.
    const {x,z,direction}=r.stair,d={north:[0,-1],south:[0,1],east:[1,0],west:[-1,0]}[direction],end=[x+d[0]*.28,z+d[1]*.28],p=b.floors[0].platforms[0];near(edge.endsWith('X')?end[0]:end[1],p[edge],`${edge}: reaches the edge`);
    const text=exportGodotFiles(b,{collision:true}).tscn;assert.match(text,/Deck_001\w*_StepRails"/);assert.equal(Object.entries(collisionParts(text)).filter(([k,v])=>k.endsWith('StepRails/HandrailBody')&&v==='railing').length,1);
    assert.doesNotMatch(exportGodotFiles(edit([deck(edge)]).building,{collision:true}).tscn,/Handrail/,'off unless asked');
  }
  // Seen while climbing: steps on the south edge climb north, so left is west.
  let b=edit([deck('maxZ',{sides:'left'})]).building,p=b.floors[0].platforms[0];assert.ok(platformStepRails(floorView(b,0),p).solids.collision.flatMap(q=>q.points).every(q=>q.x<0));
  assert.deepEqual(inspectPlatform(b,0,p).steps,{edge:'maxZ',base:-.54,handrail:{sides:'left',height:1,style:'two_rail',railedSides:['left'],skipped:[],clearWidth:1.11}});
  // The deck's own railing beside the steps is joined, at the deck's height only.
  const rail=(elevation)=>({op:'railing.add',floorId:'floor_1',id:'r',value:{a:{x:8,z:2},b:{x:9.3,z:2},elevation}}),far=ops=>{const b=edit(ops).building;return Math.min(...platformStepRails(floorView(b,0),b.floors[0].platforms[0]).solids.collision.flatMap(q=>q.points.map(p=>p.x)));};
  near(far([deck('maxZ',{}),rail(0)]),-.7,'joined to the deck railing');near(far([deck('maxZ',{}),rail(.5)]),-.59,'not to one at another height');
  // Steps beside a house wall: automatic leaves that side out, wallRail puts a rail on it.
  const beside=h=>{const b=edit([{...deck('maxZ',h),value:{...deck('maxZ',h).value,minX:6.09,maxX:8,minZ:-4,maxZ:0,steps:{edge:'maxZ',base:-.54,at:6.7,handrail:h}}}]).building;return inspectPlatform(b,0,b.floors[0].platforms[0]).steps.handrail;};
  assert.deepEqual([beside({}).railedSides,beside({}).skipped],[['right'],[{side:'left',part:'flight',by:'wall'}]]);assert.deepEqual(beside({wallRail:true}).wallRails,[{side:'left',part:'flight'}]);
  const bad=(h,re,extra)=>{const r=edit([deck('maxZ',h,extra)]);assert.equal(r.ok,false);assert.match(JSON.stringify(r.errors),re);};
  bad('both',/handrail must be an object/);bad({side:'left'},/Unknown handrail field: side/);bad({height:3},/0.4 to 2 m/);bad({},/widen the stair or rail one side/,{steps:{edge:'maxZ',base:-.54,width:.6,handrail:{}}});
  b=edit([{op:'platform.update',floorId:'floor_1',id:'p',value:{steps:{edge:'maxZ',base:-.54,handrail:null}}}],b).building;assert.deepEqual(b.floors[0].platforms[0].steps,{edge:'maxZ',base:-.54});
  // Web: the platform panel gives what platform.update does, and moving the steps to another edge keeps the rail.
  const e=await createEditorHarness();await e.loadBuildingData(structuredClone(b));e.chooseSelection({type:'platform',id:'p'});
  const row=label=>e.$('#selection-form').children.find(n=>n.textContent.startsWith(label)),change=async(label,value)=>{const n=row(label).querySelector('input, select');n.value=value;await n.dispatch('change');return e.snapshot().floors[0].platforms[0].steps;};
  const same=steps=>edit([{op:'platform.update',floorId:'floor_1',id:'p',value:{steps}}],b).building.floors[0].platforms[0].steps;
  assert.equal(row('Handrail style'),undefined);assert.deepEqual(await change('Handrail','both'),same({edge:'maxZ',base:-.54,handrail:{sides:'both'}}));assert.deepEqual(await change('Handrail style','picket'),same({edge:'maxZ',base:-.54,handrail:{sides:'both',style:'picket'}}));
  assert.deepEqual(await change('Steps','minX'),same({edge:'minX',base:-.54,handrail:{sides:'both',style:'picket'}}));assert.deepEqual(await change('Handrail',''),same({edge:'minX',base:-.54}));
  console.log('PASS platform steps: railed on every edge, joined to the deck railing, wall beside, inspect, refusals, web panel');
}
{
  // Glass, solid and cable: what is between the posts, on level railings and along flights; the collision stays the same.
  const line={floorId:'floor_1',id:'q',op:'railing.add'},level=style=>buildRailingMeshData(edit([{...line,value:{a:{x:-2,z:0},b:{x:2,z:0},style}}]).building.floors[0].railings[0]),ys=m=>m.vertices.map(p=>p.y);
  const glass=level('glass').glass;near(Math.min(...ys(glass)),.08,'pane, bottom');near(Math.max(...ys(glass)),.97,'pane, to the rail');near(Math.max(...glass.vertices.map(p=>Math.abs(p.z))),.006,'12 mm');
  const deep=m=>m.vertices.filter(p=>Math.abs(p.z)<.03).map(p=>p.y);near(Math.min(...deep(level('solid').mesh)),0,'panel to the floor');
  assert.deepEqual([...new Set(deep(level('cable').mesh).map(y=>Math.round((y+.005)*1000)))].filter(y=>y%100===10||y%100===0).length>=9,true,'nine cables');
  // Half-way along the flight of a straight stair, from the wall-less left side: heights above the slope line.
  const flight=style=>rails(edit([add({...KINDS.straight,x:0,z:0,handrail:{sides:'left',style}})]).building),plain=flight('two_rail'),nose=plain.rise/16,from=(list,rise)=>list.flatMap(q=>q.points).map(p=>p.y-rise*(2-p.z)/4);
  for(const style of ['glass','solid','cable'])assert.deepEqual(flight(style).solids.collision,plain.solids.collision,`${style}: same collision`);
  let q=flight('glass'),d=from(q.solids.glass,q.rise);near(Math.min(...d),nose+.05,'clear of the front edges of the steps');near(Math.max(...d),.97,'to the rail');assert.equal(plain.solids.glass.length,0);
  q=flight('solid');assert.ok(q.solids.visual.some(s=>{const h=from([s],q.rise);return Math.abs(Math.min(...h))<1e-6&&Math.abs(Math.max(...h)-.97)<1e-6;}),'down to the steps');
  assert.equal(flight('cable').solids.visual.length-flight('two_rail').solids.visual.length+1,Math.floor((.9-nose-.05)/.1+1e-6)+1,'a cable every 0.1 m');
  // On porch steps a solid panel reaches the back of each tread; it goes on across the joint with a railing like it, not one of another style.
  const steps=style=>{const b=edit([{op:'platform.add',floorId:'floor_1',id:'p',value:{kind:'deck',minX:8,maxX:12,minZ:-2,maxZ:2,steps:{edge:'maxZ',base:-.54,handrail:{style:'solid'}}}},{...line,value:{a:{x:8,z:2},b:{x:9.3,z:2},style}}]).building;return platformStepRails(floorView(b,0),b.floors[0].platforms[0]).solids.visual;};
  near(Math.min(...steps('solid').flatMap(s=>s.points.map(p=>p.y))),0,'to the ground at the first step');assert.equal(steps('solid').length,steps('glass').length+1,'joined');
  // Exported: glass on its own surface, translucent in the .glb; the others on Railing alone.
  for(const style of ['glass','solid','cable']){
    const b=edit([add({...KINDS.u,x:0,z:0,handrail:{style}}),guard,{...line,value:{a:{x:3,z:0},b:{x:5,z:0},style}}]).building;assert.ok(b.floors[1].railings.every(r=>r.style===style),'its guard matches');
    const out=exportGodotFiles(b,{collision:true}),count=(out.tscn.match(/"name": "Glass"/g)||[]).length,glb=buildGlb([{name:out.tscnName,text:out.tscn},...out.doors.map(f=>({name:f.filename,text:f.tscn}))],out.tscnName).bytes,json=JSON.parse(Buffer.from(glb.buffer,glb.byteOffset+20,new DataView(glb.buffer,glb.byteOffset).getUint32(12,true)).toString('utf8'));
    assert.equal(count,style==='glass'?2+b.floors[1].railings.length:0,style);const m=json.materials.find(q=>q.name==='Glass');assert.equal(m?.alphaMode,style==='glass'?'BLEND':undefined);
  }
  assert.match(JSON.stringify(edit([{...line,value:{a:{x:0,z:0},b:{x:2,z:0},style:'wood'}}]).errors),/glass/);
  // Web: the railing panel offers all six and equals railing.update.
  const start=edit([{...line,value:{a:{x:-2,z:0},b:{x:2,z:0}}}]).building,e=await createEditorHarness();await e.loadBuildingData(structuredClone(start));e.chooseSelection({type:'railing',id:'q'});
  const select=e.$('#selection-form').children.find(n=>n.textContent.startsWith('Style')).querySelector('select');select.value='cable';await select.dispatch('change');
  assert.deepEqual(e.snapshot().floors[0].railings[0],edit([{op:'railing.update',floorId:'floor_1',id:'q',value:{style:'cable'}}],start).building.floors[0].railings[0]);
  console.log('PASS glass, solid and cable: railings, flights, porch steps, joints, surfaces in the scene and the .glb, web panel');
}
{
  // Closer pickets and a top rail on a surface of its own; without the settings nothing changes.
  const line=(value={})=>({op:'railing.add',floorId:'floor_1',id:'q',value:{a:{x:-2,z:0},b:{x:2,z:0},style:'picket',...value}}),level=value=>buildRailingMeshData(edit([line(value)]).building.floors[0].railings[0]);
  // Pickets are the only pieces 35 mm wide: 36 corners a box, 4 m long.
  const middles=m=>[...new Set(m.vertices.filter(p=>Math.abs(Math.abs(p.z)-.02)<1e-6).map(p=>Math.round(p.x*1e4)/1e4))].sort((a,b)=>a-b).filter((x,i,l)=>i%2===0).map(x=>x+.0175),gaps=l=>l.slice(1).map((x,i)=>x-l[i]);
  near(Math.max(...gaps(middles(level({picketSpacing:.1}).mesh))),.1,'10 cm apart',1e-3);assert.ok(Math.max(...gaps(middles(level().mesh)))>.26,'0.28 m by default');
  const flight=h=>rails(edit([add({...KINDS.straight,x:0,z:0,handrail:{sides:'left',style:'picket',...h}})]).building).solids,uprights=q=>q.visual.filter(v=>{const x=v.points.map(p=>p.x);return Math.abs(Math.max(...x)-Math.min(...x)-.04)<1e-6;}).length;
  {const n=[uprights(flight()),uprights(flight({picketSpacing:.13}))];assert.ok(n[0]<=16&&n[1]>=1.7*n[0]&&n[1]<=32,`two on every tread but at the posts: ${n}`);}
  // The top rail moves to its own list and surface, slightly wider than the posts, and is not left behind on the other.
  let d=level({topRailSurface:true});near(Math.max(...d.top.vertices.map(p=>p.z)),.045,'5 mm past the posts');near(Math.max(...d.top.vertices.map(p=>p.x)),2.045,'over the end post');near(Math.max(...d.mesh.vertices.map(p=>p.y)),1,'posts end inside it');assert.equal(level().top.vertices.length,0);
  const plain=flight(),own=flight({topRailSurface:true});assert.equal(own.top.length+own.visual.length,plain.visual.length);assert.ok(own.top.length>=1&&plain.top.length===0);assert.deepEqual(own.collision,plain.collision);
  // On a wall: the bar on TopRail, its brackets on Railing. Guards take both settings from the handrail, or their own.
  const wall=id=>({op:'wall.add',floorId:id,id:id+'-w',value:{a:{x:-.7,z:2.4},b:{x:-.7,z:-2.4}}}),handrail={style:'picket',picketSpacing:.13,topRailSurface:true,wallRail:true},b=edit([wall('floor_1'),wall('up'),add({...KINDS.straight,x:0,z:0,handrail}),guard]).building,q=rails(b).solids;
  const side=l=>l.filter(v=>v.points.every(p=>p.x<-.5)).length;assert.deepEqual([side(q.top),side(q.visual)>3],[3,true]);assert.ok(b.floors[1].railings.length&&b.floors[1].railings.every(r=>r.picketSpacing===.13&&r.topRailSurface===true));
  const other=edit([add({...KINDS.straight,x:0,z:0,handrail}),{...guard,value:{picketSpacing:.2,topRailSurface:false}}]).building.floors[1].railings;assert.ok(other.every(r=>r.picketSpacing===.2&&!('topRailSurface' in r)));
  const out=exportGodotFiles(b,{collision:true}),names=t=>(t.match(/"name": "TopRail"/g)||[]).length;assert.equal(names(out.tscn),1+b.floors[1].railings.length);assert.equal(names(exportGodotFiles(edit([add({...KINDS.straight,x:0,z:0,handrail:{}}),guard]).building,{}).tscn),0);
  const glb=buildGlb([{name:out.tscnName,text:out.tscn},...out.doors.map(f=>({name:f.filename,text:f.tscn}))],out.tscnName).bytes,json=JSON.parse(Buffer.from(glb.buffer,glb.byteOffset+20,new DataView(glb.buffer,glb.byteOffset).getUint32(12,true)).toString('utf8'));assert.ok(json.materials.some(m=>m.name==='TopRail'));
  // A game layer that does not name TopRail gives it the Railing material; the example in TRANSACTIONS.md works.
  const layered=materials=>{const layer=parseGameLayer(JSON.stringify({version:1,materials})),t=applyGameLayer(out,layer).tscn,ids=Object.fromEntries([...t.matchAll(/path="([^"]+)" id="([^"]+)"/g)].map(m=>[m[2],m[1]]));return [[...t.matchAll(/"material": ExtResource\("([^"]+)"\),\n"name": "TopRail"/g)].map(m=>ids[m[1]]),gameLayerSurfaceGaps(out,layer).includes('TopRail')];};
  let [found,gap]=layered({Railing:'res://steel.tres'});assert.ok(found.length===names(out.tscn)&&found.every(p=>p==='res://steel.tres')&&!gap);[found]=layered({Railing:'res://steel.tres',TopRail:'res://oak.tres'});assert.ok(found.every(p=>p==='res://oak.tres'));
  const doc=fs.readFileSync(path.join(root,'TRANSACTIONS.md'),'utf8').split('### Railing styles')[1].match(/```json\r?\n([\s\S]*?)```/)[1];assert.equal(edit(JSON.parse(doc)).building.floors[0].railings[0].picketSpacing,.13);
  // Porch steps too. Defaults are not stored; null clears; wrong values are refused everywhere.
  const deck=h=>edit([{op:'platform.add',floorId:'floor_1',id:'p',value:{kind:'deck',minX:8,maxX:12,minZ:-2,maxZ:2,steps:{edge:'maxZ',base:-.54,handrail:h}}}]);assert.ok(platformStepRails(floorView(deck({topRailSurface:true}).building,0),deck({topRailSurface:true}).building.floors[0].platforms[0]).solids.top.length>=2);
  const r=edit([line({picketSpacing:.1,topRailSurface:true})]).building,cleared=edit([{op:'railing.update',floorId:'floor_1',id:'q',value:{picketSpacing:null,topRailSurface:false}}],r).building;assert.deepEqual(cleared.floors[0].railings[0],edit([line()]).building.floors[0].railings[0]);
  for(const [value,re] of [[{picketSpacing:.02},/0.08 to 0.5 m/],[{picketSpacing:'close'},/0.08 to 0.5 m/],[{topRailSurface:'oak'},/true or false/]]){
    for(const t of [edit([line(value)]),deck(value),edit([add({...KINDS.straight,x:0,z:0,handrail:value})]),edit([add({...KINDS.straight,x:0,z:0}),{...guard,value}])]){assert.equal(t.ok,false);assert.match(JSON.stringify(t.errors),re);}
    const broken=structuredClone(r);Object.assign(broken.floors[0].railings[0],value);assert.match(JSON.stringify(validateBuilding(broken).errors),re);
  }
  // Web: the railing panel and the stair panel give what the operations do.
  const e=await createEditorHarness(),panel=()=>e.$('#selection-form').children,set=async(label,value)=>{const i=panel().find(n=>n.textContent.startsWith(label)).querySelector('input');i.value=value;await i.dispatch('change');},tick=async at=>{const i=panel().filter(n=>n.className.includes('checkbox')).at(at).querySelector('input');i.checked=true;await i.dispatch('change');};
  await e.loadBuildingData(structuredClone(edit([line()]).building));e.chooseSelection({type:'railing',id:'q'});await set('Picket spacing',.1);await tick(-1);assert.deepEqual(e.snapshot().floors[0].railings[0],r.floors[0].railings[0]);
  await set('Picket spacing',3);assert.equal(e.snapshot().floors[0].railings[0].picketSpacing,.1,'refused');assert.match(e.$('#status-text').textContent,/0.08 to 0.5 m/);
  await e.loadBuildingData(structuredClone(edit([add({...KINDS.straight,x:0,z:0,handrail:{style:'picket'}})]).building));e.chooseSelection({type:'stair',id:'s'});await set('Picket spacing',.13);await tick(-2);
  assert.deepEqual(e.snapshot().floors[0].stairs[0].handrail,{sides:'auto',height:1,style:'picket',picketSpacing:.13,topRailSurface:true});
  console.log('PASS picket spacing and top rail surface: railings, flights, walls, guards, porch steps, scene, .glb, refusals, web panels');
}
{
  // Game layers tell handrails from other railings; without a handrail rule, railing takes both. In the .glb each body rides on its own mesh.
  const b=edit([add({...KINDS.straight,x:0,z:0,blockBelow:true,handrail:{}}),guard,{op:'platform.add',floorId:'floor_1',id:'p',value:{kind:'deck',minX:8,maxX:12,minZ:-2,maxZ:2,steps:{edge:'maxZ',base:-.54,handrail:{}}}}]).building,files=exportGodotFiles(b,{collision:true});
  const layered=spec=>applyGameLayer(files,parseGameLayer({version:1,...spec})).tscn,rail={part:'railing',layer:2},hand={part:'handrail',layer:8},body=(t,name)=>[...t.matchAll(new RegExp(`\\[node name="${name}" type="StaticBody3D"[^\\]]*\\]\\ncollision_layer = (\\d+)`,'g'))].map(m=>Number(m[1]));
  let t=layered({collision:[hand,rail]});assert.deepEqual(body(t,'HandrailBody'),[8,8]);assert.ok(body(t,'Collision_Layer2').length>=1);assert.equal(body(t,'Collision_Layer8').length,0);assert.deepEqual(body(t,'WalkableRamp'),[1]);
  assert.deepEqual(body(layered({collision:[rail]}),'HandrailBody'),[2,2]);assert.deepEqual(body(layered({collision:[hand]}),'HandrailBody'),[8,8]);
  assert.throws(()=>layered({collision:[rail,hand]}),/put the handrail rule before the railing rule/);
  t=layered({nodeMaterials:[{part:'handrail',material:'res://oak.tres'}],groups:[{part:'handrail',groups:['rails']}]});assert.equal((t.match(/^material_override = /gm)||[]).length,2);assert.equal((t.match(/^\[node name="Handrail"[^\]]*groups=\["rails"\]/gm)||[]).length,2);
  const glb=buildGlb([{name:files.tscnName,text:layered({collision:[hand,rail,{part:'stair_blocker',layer:32}]})}],files.tscnName).bytes,nodes=JSON.parse(Buffer.from(glb.buffer,glb.byteOffset+20,new DataView(glb.buffer,glb.byteOffset).getUint32(12,true)).toString('utf8')).nodes,layers=name=>nodes.filter(n=>(n.extras?.godot_name||n.name)===name).map(n=>n.extras?.collision_layer);
  assert.deepEqual(layers('Handrail'),[8,8]);assert.deepEqual(layers('UnderStairBlockerMesh'),[32]);assert.deepEqual(layers('Steps').concat(layers('RampMesh')),[1]);
  console.log('PASS game layer: handrail apart from railing for collision, materials and groups; own collision carriers in the .glb');
}
{
  const bad=(value,re)=>{const r=edit([add({x:0,z:0,...value})]);assert.equal(r.ok,false,JSON.stringify(value));assert.match(JSON.stringify(r.errors),re);};
  bad({...KINDS.straight,handrail:'both'},/handrail must be an object such as/);bad({...KINDS.straight,handrail:{side:'left'}},/Unknown handrail field: side. Accepted: sides, height, style, wallRail, picketSpacing, topRailSurface/);
  bad({...KINDS.straight,handrail:{sides:'inner'}},/auto, both, left, right/);bad({...KINDS.straight,handrail:{height:3}},/0.4 to 2 m/);bad({...KINDS.straight,handrail:{style:'wood'}},/two_rail, picket, cross_brace, glass, solid, cable/);
  bad({style:'ladder',handrail:{}},/ladder has no handrail/);bad({...KINDS.spiral,handrail:{sides:'right'}},/inside of a spiral is its post/);bad({...KINDS.straight,width:.6,handrail:{}},/only 0.42 m to walk between/);
  const made=edit([add({...KINDS.spiral,x:0,z:0,handrail:{sides:'left'}})]).building,update=(value,b)=>{const r=edit([{op:'stair.update',floorId:'floor_1',id:'s',value}],b);assert.equal(r.ok,true,JSON.stringify(r.errors));return r.building;};
  assert.equal(update({turn:'left'},made).floors[0].stairs[0].handrail.sides,'auto','the railed side became the inside');
  assert.equal('handrail' in update({handrail:null},made).floors[0].stairs[0],false);assert.equal('handrail' in update({style:'ladder',width:.8,run:.9,shape:'straight'},made).floors[0].stairs[0],false);
  const broken=structuredClone(made);broken.floors[0].stairs[0].handrail.height='high';assert.match(JSON.stringify(validateBuilding(broken).errors),/Handrail height/);
  console.log('PASS refusals, updates and removal');
}
{
  // Exported inside the stair's node, as the railing part; nothing changes without one.
  const v={...KINDS.l,x:0,z:0},scene=b=>exportGodotFiles(b,{collision:true}).tscn,plain=scene(edit([add(v)]).building),text=scene(edit([add({...v,handrail:{}})]).building);
  assert.doesNotMatch(plain,/Handrail/);assert.match(text,/name="Handrail" type="MeshInstance3D"/);assert.match(text,/surface_\d+\/name|"name": "Railing"/);
  const parts=Object.entries(collisionParts(text)).filter(([k])=>k.endsWith('HandrailBody'));assert.equal(parts.length,1);assert.equal(parts[0][1],'railing');
  assert.equal(plain.match(/WalkableRamp/g).length,text.match(/WalkableRamp/g).length);
  console.log('PASS export: mesh, body and building part');
}
{
  // A strip of floor left between two stair openings, however narrow, stays floor.
  const b=edit([add({...KINDS.straight,width:1.2,x:-2,z:0}),add({...KINDS.straight,width:1.2,x:-.64,z:0},'t')]).building,view=floorView(b,1),want=floorRectanglesForView(view,b.floors[0].stairs),area=l=>l.reduce((n,r)=>n+(r.maxX-r.minX)*(r.maxZ-r.minZ),0);
  assert.ok(want.some(r=>Math.abs(r.maxX-r.minX-.04)<1e-6),'the openings are 4 cm apart');near(area(subtractRectAreas(want,[])),area(want),'nothing is lost');
  assert.match(exportGodotFiles(b,{collision:true}).tscn,/size = Vector3\(0\.04, 0\.18, /,'its collision too');
  console.log('PASS narrow floor strips beside stair openings are exported');
}
{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'handrails-'));
  try{
    const cli=args=>{const r=spawnSync(process.execPath,[path.join(root,'cli.mjs'),...args],{cwd:temp,encoding:'utf8',timeout:60000});assert.equal(r.status,0,r.stdout+r.stderr);return r.stdout;};
    const operations=[...house,add({...KINDS.u,x:0,z:0,handrail:{style:'picket'}}),guard];fs.writeFileSync(path.join(temp,'s.edit.json'),JSON.stringify({version:1,operations}));
    cli(['new','--ops','s.edit.json','--out','s.json','--warnings-as-errors']);assert.deepEqual(JSON.parse(fs.readFileSync(path.join(temp,'s.json'),'utf8')),JSON.parse(JSON.stringify(applyTransaction(blank(),{version:1,operations}).building)));
    const found=JSON.parse(cli(['inspect','s.json','--json'])).results[0].inspection.floors[0].stairs[0].handrail;assert.deepEqual([found.sides,found.style,found.railedSides,found.clearWidth],['auto','picket',['left','right'],1.02]);
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
  // Web: the panel adds, changes and removes it as stair.update does.
  const start=edit([add({...KINDS.l,x:0,z:0})]).building,e=await createEditorHarness();await e.loadBuildingData(structuredClone(start));e.chooseSelection({type:'stair',id:'s'});
  const row=label=>e.$('#selection-form').children.find(n=>n.textContent.startsWith(label)),change=async(label,value)=>{const n=row(label).querySelector('input, select');n.value=value;await n.dispatch('change');return e.snapshot().floors[0].stairs[0];};
  const same=(value,b=start)=>edit([{op:'stair.update',floorId:'floor_1',id:'s',value}],b).building.floors[0].stairs[0];
  assert.equal(row('Handrail style'),undefined);assert.deepEqual(await change('Handrail','auto'),same({handrail:{}}));assert.deepEqual(await change('Handrail style','picket'),same({handrail:{style:'picket'}}));
  assert.deepEqual(await change('Handrail height',.9),same({handrail:{style:'picket',height:.9}}));let s=await change('Handrail height',5);assert.equal(s.handrail.height,.9,'refused');assert.match(e.$('#status-text').textContent,/0.4 to 2 m/);
  await e.$('#guard-stair-btn').click();assert.ok(e.snapshot().floors[1].railings.every(q=>q.style==='picket'&&q.height===.9),'its guard matches');
  {const box=e.$('#selection-form').children.filter(n=>n.className.includes('checkbox')).at(-1).querySelector('input');box.checked=true;await box.dispatch('change');assert.deepEqual(e.snapshot().floors[0].stairs[0],same({handrail:{style:'picket',height:.9,wallRail:true}}));await e.$('#undo-btn').click();e.chooseSelection({type:'stair',id:'s'});}
  s=await change('Handrail','');assert.equal('handrail' in s,false);await e.$('#undo-btn').click();assert.equal(e.snapshot().floors[0].stairs[0].handrail.style,'picket');assert.deepEqual(e.errors??[],[]);
  console.log('PASS CLI recipe and inspect; web panel adds, changes, removes and undoes the same handrail');
}
