import {makeEmptyBuilding} from '../src/model.js';
import {openingShapePreset} from '../src/opening-shapes.js';

export const DOME={sides:8,radius:4,height:4,cap:1};
// An eight-sided dome room. Four facets hold framed windows that lean in with
// the wall: rectangular, tapered to the facet, round and four-pane.
export function curvedWindowFixture({angle=0,reversed=false}={}){
  const b=makeEmptyBuilding();b.version=10;b.name='Curved windows';b.roof.type='none';b.wallHeight=DOME.height;b.floors[0].id='floor';b.floors[0].autoCeiling=false;b.floors[0].label='Dome';
  const step=Math.PI*2/DOME.sides,corner=DOME.radius/Math.cos(step/2),p=Array.from({length:DOME.sides},(_,i)=>({x:corner*Math.cos((i+.5)*step+angle),z:corner*Math.sin((i+.5)*step+angle)}));
  const top=Math.acos(DOME.cap/DOME.radius);
  b.wallTypes=[{id:'dome',label:'Dome',stations:Array.from({length:7},(_,i)=>({height:Math.sin(top*i/6)/Math.sin(top),offset:DOME.radius-DOME.radius*Math.cos(top*i/6),thickness:.18}))}];
  b.wallTypes[0].stations.at(-1).height=1;
  b.floors[0].walls=p.map((a,i)=>{const q=p[(i+1)%p.length];return {id:`wall_${i}`,label:`Facet ${i}`,a:{...(reversed?q:a)},b:{...(reversed?a:q)},role:'exterior',height:null,wallTypeId:'dome'};});
  b.openingShapes=[{id:'taper',label:'Tapered',points:openingShapePreset('taper')},{id:'round',label:'Round',points:openingShapePreset('round')}];
  const window=(i,label,value)=>({id:label,type:'window',label,wallId:`wall_${i}`,t:.5,windowStyle:'plain',...value});
  b.floors[0].openings=[
    window(0,'Plain',{width:1,height:2.4,sill:.5}),
    window(2,'Tapered',{width:1.7,height:3,sill:.5,shapeId:'taper'}),
    window(4,'Round',{width:1.2,height:1.2,sill:1,shapeId:'round'}),
    window(6,'Panes',{width:1,height:2.4,sill:.5,windowStyle:'four_pane'})];
  return b;
}
