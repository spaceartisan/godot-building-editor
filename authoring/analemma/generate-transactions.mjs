// Analemma: a solar observatory whose storeys turn 15 degrees each, the angle
// the sun moves in an hour. Writes analemma.edit.json, one recipe for `new --ops`.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import storeys from './storeys.mjs';
const here=path.dirname(fileURLToPath(import.meta.url)),operations=[];
const op=(name,floorId,id,value)=>operations.push({op:name,...(floorId?{floorId}:{}),...(id?{id}:{}),...(value?{value}:{})});
const r9=v=>Math.round(v*1e9)/1e9+0,r3=v=>Math.round(v*1e3)/1e3+0,at=(radius,deg)=>({x:r3(radius*Math.sin(deg*Math.PI/180)),z:r3(-radius*Math.cos(deg*Math.PI/180))});// 0 = north, clockwise
// A regular polygon by its apothem, with a side's middle facing north.
const ring=(n,apothem,turn=0)=>Array.from({length:n},(_,i)=>at(apothem/Math.cos(Math.PI/n),turn+(i+.5)*360/n));
const ORIGIN={x:0,z:0},WALL=.2,SLAB=.3;

// ---- Building, shared profiles and doorway outlines ----
op('building.update',null,null,{name:'Analemma',sceneName:'analemma',wallHeight:4.2,wallThickness:WALL,floorThickness:SLAB,roof:{type:'none'},doorMesh:{frameWidth:.07},windowMesh:{frameWidth:.05,frameDepth:.1}});
const HALL=5.2,DOME=9.6,DRUM=8.6,CAP=1.5,UPRIGHT=2.9;// UPRIGHT: straight foot of the dome, for its doors
op('wallType.add',null,'lantern',{label:'Lantern belly',stations:[[0,0],[.12,-.34],[.3,-.72],[.5,-.86],[.7,-.72],[.88,-.34],[1,0]].map(([height,offset])=>({height,offset,thickness:WALL}))});
op('wallType.add',null,'buttress',{label:'Battered cistern wall',stations:[{height:0,offset:0,thickness:WALL},{height:.12,offset:.2,thickness:.6},{height:.3,offset:.28,thickness:.76},{height:.8,offset:.05,thickness:.3},{height:1,offset:0,thickness:WALL}]});
const DOME_BENDS=[],RISE=DOME-UPRIGHT,SWEEP=Math.acos(CAP/DRUM);
const domeRadius=y=>y<=UPRIGHT?DRUM:DRUM*Math.cos(Math.asin(Math.min(1,(y-UPRIGHT)/RISE*Math.sin(SWEEP))));
{ // Upright for the doors, then part of an ellipse in to the cap.
  const stations=[{height:0,offset:0,thickness:WALL}];
  for(let i=0;i<=8;i++){const a=i/8*SWEEP;stations.push({height:r3((UPRIGHT+RISE*Math.sin(a)/Math.sin(SWEEP))/DOME),offset:r3(DRUM-DRUM*Math.cos(a)),thickness:WALL});}
  DOME_BENDS.push(...stations.slice(1,-1).map(s=>s.height*DOME));
  op('wallType.add',null,'dome',{label:'Observatory dome',stations});
}
op('openingShape.add',null,'ogee',{label:'Dawn arch',points:[[0,0],[1,0],[1,.56],[.95,.7],[.84,.81],[.68,.88],[.56,.94],[.5,1],[.44,.94],[.32,.88],[.16,.81],[.05,.7],[0,.56]].map(([x,y])=>({x,y}))});
op('openingShape.add',null,'moon',{label:'Moon gate',points:[[.28,0],[.72,0],...[-45,-22.5,0,22.5,45,67.5,90,112.5,135,157.5,180,202.5,225].map(d=>{const a=d*Math.PI/180;return [.5+.5*Math.cos(a),.5+.5*Math.sin(a)];})].map(([x,y])=>({x:r3(Math.min(1,Math.max(0,x))),y:r3(Math.min(1,Math.max(0,y)))}))});

// Glass that fills a dome facet: as wide as the facet at every height, less a rib.
const gore=(id,label,sill,height)=>{
  const half=y=>domeRadius(y)*Math.tan(Math.PI/16)-.24,bends=DOME_BENDS;// corners at the wall's own bends
  const levels=[sill,...bends.filter(y=>y>sill+.05&&y<sill+height-.05),sill+height];
  const wide=half(sill),x=(y,s)=>r3(.5+s*half(y)/wide/2),at=y=>r9((y-sill)/height);
  op('openingShape.add',null,id,{label,points:[...levels.map(y=>({x:x(y,1),y:at(y)})),...levels.reverse().map(y=>({x:x(y,-1),y:at(y)}))]});
  return {type:'window',shapeId:id,sill,height,width:r3(wide*2),windowStyle:'plain'};
};
const GORES={tall:gore('gore','Dome gore',.35,8.3),short:gore('gore-high','Dome gore over a door',3.1,5.55)};
// The moon over half a month, as windows: lit from the right, then from the left.
const MOONS=[['crescent',-.45],['half',0],['gibbous',.5],['full',1]].map(([id,k])=>{
  const n=10,arc=(s,from,to)=>Array.from({length:n+1},(_,i)=>{const a=(from+(to-from)*i/n)*Math.PI/180;return [s*Math.cos(a),Math.sin(a)];});
  const tip=k<0?70:90,arcs=[...arc(1,-tip,tip),...arc(-k,tip,-tip)],top=Math.sin(tip*Math.PI/180);// a crescent's tips are cut square, wide enough to frame
  const list=arcs.map(([x,y])=>[x,y/top]).filter(([x,y],i,all)=>!i||Math.hypot(x-all[i-1][0],y-all[i-1][1])>1e-6).filter(([x,y],i,all)=>i<all.length-1||Math.hypot(x-all[0][0],y-all[0][1])>1e-6);
  const min=Math.min(...list.map(p=>p[0])),w=1-min;
  for(const flip of k===1?[false]:[false,true])op('openingShape.add',null,id+(flip?'-waning':''),{label:`Moon, ${flip?'waning ':'waxing '}${id}`.replace('waxing full','full'),points:list.map(([x,y])=>{const u=(x-min)/w;return {x:r3(flip?1-u:u),y:r3((y+1)/2)};})});
  return {id,ratio:w/2};
});
// The figure the noon sun draws over a year, fattened into a window.
{ const right=Array.from({length:15},(_,i)=>{const y=i/14,t=(y-.62)/(y<.62?.62:.38);return [.12+.88*Math.abs(Math.sin(Math.PI*t))**.8*(y<.62?1:.62),y];}),top=right.map(([x,y],i)=>[i===0||i===14?.18:x,y]),wide=Math.max(...top.map(p=>p[0]));
  op('openingShape.add',null,'analemma',{label:'Analemma',points:[...top.map(([x,y])=>({x:r3(.5+x/wide/2),y:r3(y)})),...top.slice().reverse().map(([x,y])=>({x:r3(.5-x/wide/2),y:r3(y)}))]}); }

// ---- Floors ----
const LEVELS=[
  {id:'floor_1',label:'Lantern hall',height:HALL},
  {id:'h06',label:'06:00 Garden terrace',hour:6},{id:'h07',label:'07:00 Library',hour:7},{id:'h08',label:'08:00 Workshops',hour:8},
  {id:'h09',label:'09:00 Gallery',hour:9},{id:'h10',label:'10:00 Sky garden',hour:10},{id:'h11',label:'11:00 Astronomer',hour:11},{id:'h12',label:'12:00 Observatory',hour:12,height:DOME}];
op('floor.update',null,'floor_1',{label:LEVELS[0].label,wallHeight:HALL,autoCeiling:false});
LEVELS.slice(1).forEach((f,i)=>operations.push({op:'floor.add-top',id:f.id,aboveFloorId:LEVELS[i].id,value:{label:f.label,autoCeiling:false,...(f.height?{wallHeight:f.height}:{}),...(f.id==='h10'?{boundaryMode:'intentional_open'}:{})}}));
operations.push({op:'floor.insert',id:'night',belowFloorId:'floor_1',value:{label:'Night cistern',wallHeight:4.4,autoCeiling:false}});

const walls=(floor,id,points,extra={})=>points.map((a,i)=>{const wall=`${id}-${i}`;op('wall.add',floor,wall,{a,b:points[(i+1)%points.length],...extra});return wall;});
const mid=(a,b)=>({x:r3((a.x+b.x)/2),z:r3((a.z+b.z)/2)});
const light=(floor,id,p,y,[r,g,b],energy=2,range=9,shadows=false)=>op('light.add',floor,id,{label:id,position:{x:p.x,y,z:p.z},color:{r,g,b},energy,range,shadows});
const marker=(floor,id,label,p,y=0,details='')=>op('marker.add',floor,id,{label,position:{x:p.x,y,z:p.z},details});
const rail=(floor,id,a,b,value={})=>op('railing.add',floor,id,{a,b,height:1.1,style:'glass',topRailSurface:true,...value});

// ---- The atrium: a square well, a lift standing free in it, stairs that cross it ----
const WELL=3.6,BRIDGE=1.45,FLIGHT=1.4,FX=2.6;// FX: middle of a flight
const LIFT={width:2.6,depth:2.2};
op('elevator.add',null,'lift',{label:'Sun lift',x:0,z:0,...LIFT,doorSide:'minZ',bottomFloorId:'night',topFloorId:'h11'});
LEVELS.forEach((f,i)=>{
  const up=LEVELS[i+1];
  if(up){// Even storeys climb north on the west side, odd ones south on the east side.
    const west=i%2===0;
    op('stair.add',f.id,`flight-${i}`,{label:`Crossing ${i+1}`,x:west?-FX:FX,z:0,width:FLIGHT,run:WELL*2,direction:west?'north':'south',style:'steps',steps:i===0?30:26,blockBelow:false,handrail:{sides:'both',style:'glass',height:1.1,topRailSurface:true}});
  }
  if(!i)return;
  if(!up){// The last hour is climbed on foot: one opening for the flight, and a clear floor under the dome.
    const [x0,x1]=[-WELL,-WELL+2*(WELL-FX)],e=.06;
    op('region.add',f.id,`${f.id}-well`,{label:'Last flight',kind:'courtyard',effect:'void',polygon:[{x:x0,z:-WELL},{x:x1,z:-WELL},{x:x1,z:WELL},{x:x0,z:WELL}]});
    rail(f.id,`${f.id}-well-w`,{x:x0-e,z:-WELL-e},{x:x0-e,z:WELL+e});rail(f.id,`${f.id}-well-s`,{x:x0-e,z:WELL+e},{x:x1+e,z:WELL+e});rail(f.id,`${f.id}-well-e`,{x:x1+e,z:WELL+e},{x:x1+e,z:-WELL-e});
    return;
  }
  op('region.add',f.id,`${f.id}-well`,{label:'Atrium well',kind:'courtyard',effect:'void',polygon:[
    {x:BRIDGE,z:-WELL},{x:WELL,z:-WELL},{x:WELL,z:WELL},{x:-WELL,z:WELL},{x:-WELL,z:-WELL},{x:-BRIDGE,z:-WELL},{x:-BRIDGE,z:-LIFT.depth/2},{x:-LIFT.width/2,z:-LIFT.depth/2},{x:-LIFT.width/2,z:LIFT.depth/2},{x:LIFT.width/2,z:LIFT.depth/2},{x:LIFT.width/2,z:-LIFT.depth/2},{x:BRIDGE,z:-LIFT.depth/2}]});
  const e=WELL+.06,arrivesNorth=i%2===1,gap=x=>[x-FLIGHT/2,x+FLIGHT/2];
  // Gaps where flights meet the storey: arrival, and departure when there is one.
  const north=[[-BRIDGE,BRIDGE]],south=[];
  (arrivesNorth?north:south).push(gap(arrivesNorth?-FX:FX));if(up)(arrivesNorth?north:south).push(gap(arrivesNorth?FX:-FX));
  for(const [side,z,gaps] of [['n',-e,north],['s',e,south]]){
    let from=-e,k=0;for(const [a,b] of [...gaps.sort((p,q)=>p[0]-q[0]),[e,e]]){if(a-from>.16)rail(f.id,`${f.id}-well-${side}${++k}`,{x:r3(from),z},{x:r3(a),z});from=b;}
  }
  rail(f.id,`${f.id}-well-w`,{x:-e,z:-e},{x:-e,z:e});rail(f.id,`${f.id}-well-e`,{x:e,z:-e},{x:e,z:e});
  for(const s of [-1,1])rail(f.id,`${f.id}-bridge-${s<0?'w':'e'}`,{x:s*(BRIDGE-.06),z:-e},{x:s*(BRIDGE-.06),z:-LIFT.depth/2-.03});
});

// ---- Lantern hall: 24 bulging bays on a plinth, pointed doors at the compass points ----
const PODIUM=14.6,bays=ring(24,PODIUM),hall=walls('floor_1','bay',bays,{role:'exterior',wallTypeId:'lantern',inwardToward:ORIGIN});
hall.forEach((wall,i)=>{
  const deg=((i+1)*15)%360,p=mid(bays[i],bays[(i+1)%24]);
  if(deg%90===0)op('opening.add','floor_1',`gate-${deg}`,{type:'door',label:['North','East','South','West'][deg/90]+' gate',wallId:wall,at:p,width:2.4,height:3.6,doorStyle:'empty',shapeId:'ogee',...(deg===180?{mainEntrance:true}:{})});
  else op('opening.add','floor_1',`lantern-${deg}`,{type:'window',label:`Lantern ${deg}`,wallId:wall,at:p,width:1.5,height:3.2,sill:1,windowStyle:'four_pane'});
});
storeys({op,operations,at,ring,walls,mid,light,marker,rail,LEVELS,ORIGIN,GORES,MOONS,DRUM,PODIUM,r3});
fs.writeFileSync(path.join(here,'analemma.edit.json'),JSON.stringify({version:1,operations},null,1)+'\n');
console.log(`${operations.length} operations`);
