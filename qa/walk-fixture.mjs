// Buildings for the walking tests: a stairwell of everything a walker uses, and
// a house whose faults the plan-only checks do not see.
import {applyTransaction} from '../src/transactions.js';
import {prepareDocument} from '../src/diagnostics.js';
import {makeEmptyBuilding} from '../src/model.js';
const room=(floorId,id)=>({op:'room.add',floorId,id,value:{minX:-6,maxX:6,minZ:-5,maxZ:5}});
const door=(id,label,x,width,height)=>({op:'opening.add',floorId:'floor_1',id,value:{type:'door',label,wallId:'a-south',at:{x,z:5},width,height}});
export const goodRecipe=[
  room('floor_1','a'),door('front','Front door',3,1.1,2.1),door('side','Side door',-4.5,.9,2),
  {op:'floor.add-top',id:'f2',aboveFloorId:'floor_1'},room('f2','b'),{op:'floor.add-top',id:'f3',aboveFloorId:'f2'},room('f3','c'),
  {op:'stair.add',floorId:'floor_1',id:'main',value:{label:'Main stair',x:-3,z:0,width:1.2,run:4,direction:'north',style:'steps'}},
  {op:'stair.add',floorId:'floor_1',id:'s1',value:{label:'Spiral',shape:'spiral',x:3,z:0,width:2.8,steps:18,direction:'north'}},
  {op:'stair.add',floorId:'f2',id:'s2',value:{label:'Upper spiral',shape:'spiral',x:3,z:0,width:2.8,steps:18,direction:'north'}},
  {op:'stair.add',floorId:'f2',id:'ladder',value:{label:'Ladder',style:'ladder',x:-1,z:-3,direction:'north'}},
  {op:'stair.guard',floorId:'floor_1',id:'main'},{op:'stair.guard',floorId:'floor_1',id:'s1'},{op:'stair.guard',floorId:'f2',id:'s2'},
  {op:'platform.add',floorId:'floor_1',id:'stage',value:{label:'Stage',minX:-1,maxX:1,minZ:-4.8,maxZ:-3,height:.6,steps:{edge:'maxZ'}}},
];
export const badRecipe=[
  room('floor_1','a'),door('ok','Good door',-3,1.1,2.1),door('low','Low door',3,1.1,1.6),door('thin','Thin door',0,.55,2.1),
  {op:'floor.add-top',id:'f2',aboveFloorId:'floor_1'},room('f2','b'),
  {op:'stair.add',floorId:'floor_1',id:'steep',value:{label:'Steep stair',x:-3,z:0,width:1.2,run:2.4,direction:'north'}},
  {op:'stair.add',floorId:'floor_1',id:'old',value:{label:'Spiral',shape:'spiral',x:3,z:0,width:2.7,steps:18,direction:'north'}},
];
// Doors that open towards a stair: 1.05 m from the tall end of its filled space,
// and the same distance from its handrail. gap 0.35 m really is too tight.
export const besideRecipe=(gap=1.05)=>[
  room('floor_1','a'),door('front','Front door',4,1.1,2.1),{op:'floor.add-top',id:'f2',aboveFloorId:'floor_1'},room('f2','b'),
  {op:'stair.add',floorId:'floor_1',id:'main',value:{label:'Main stair',x:0,z:0,width:1.2,run:4,direction:'north',style:'steps',blockBelow:true,handrail:{}}},
  {op:'stair.guard',floorId:'floor_1',id:'main'},
  ...[['tall',.69+gap,-1.2],['foot',-.69-gap,1.4]].flatMap(([id,x,z])=>[
    {op:'wall.add',floorId:'floor_1',id:`w-${id}`,value:{role:'interior',a:{x,z:-3.5},b:{x,z:3.5}}},
    {op:'opening.add',floorId:'floor_1',id,value:{type:'door',label:id==='tall'?'Store door':'Workshop door',wallId:`w-${id}`,at:{x,z},width:.9,height:2}}]),
];
export function build(recipe){
  const b=makeEmptyBuilding();b.floors[0].id='floor_1';
  const r=applyTransaction(prepareDocument(b).building,{version:1,operations:recipe});
  if(!r.ok)throw new Error(JSON.stringify(r.errors));
  return r.building;
}
// The spiral as saved before postRadius: its pieces catch a wide collision margin.
export function badBuilding(){const b=build(badRecipe);delete b.floors[0].stairs.find(s=>s.id==='old').postRadius;return b;}
