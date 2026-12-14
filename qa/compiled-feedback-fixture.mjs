// Compiled feedback from seven games: shared by compiled-feedback-tests.mjs and
// compiled-feedback-engine-tests.mjs. A shop on 0.7 m piers: a double front door
// with two windows above it in the same wall, and a stoop with steps down to grade.
export const shopRecipe=[
  {op:'floor.update',floorId:'floor_1',value:{elevation:.7,wallHeight:4.2}},
  {op:'room.add',floorId:'floor_1',id:'shell',value:{minX:-5,maxX:5,minZ:-4,maxZ:4}},
  {op:'opening.add',floorId:'floor_1',id:'front',value:{type:'door',wallId:'shell-south',at:{x:0,z:4},width:1.6,height:2.2,leaves:2,doorStyle:'exterior',label:'Shop door',mainEntrance:true}},
  {op:'opening.add',floorId:'floor_1',id:'upper-west',value:{type:'window',wallId:'shell-south',at:{x:-.7,z:4},width:1,height:.9,sill:2.8}},
  {op:'opening.add',floorId:'floor_1',id:'upper-east',value:{type:'window',wallId:'shell-south',at:{x:.7,z:4},width:1,height:.9,sill:2.8}},
  {op:'opening.add',floorId:'floor_1',id:'back',value:{type:'door',wallId:'shell-north',at:{x:3,z:-4},width:1,height:2.1,doorStyle:'exterior',label:'Back door'}},
  {op:'light.add',floorId:'floor_1',id:'lamp',value:{label:'Lamp',position:{x:1,y:2.4,z:0}}},
  {op:'platform.add',floorId:'floor_1',id:'stoop',value:{label:'Stoop',minX:-1.5,maxX:1.5,minZ:4,maxZ:5.5,kind:'deck',height:0,steps:{edge:'maxZ',base:-.7}}}];
