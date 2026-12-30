// The storeys of Analemma: the turning terraces, the drums and their rooms, the
// observatory dome and the cistern below.
export default function storeys({op,at,ring,walls,mid,light,marker,rail,LEVELS,ORIGIN,GORES,MOONS,DRUM,PODIUM,r3}){
  const N=16,step=360/N,drum=ring(N,DRUM);
  const HALF={7:12.4,8:12,9:11.6,10:11.2,11:10.8,12:10.4};
  // Sky colours from dawn to noon.
  const SKY={6:[1,.5,.32],7:[1,.6,.36],8:[1,.7,.45],9:[1,.8,.58],10:[1,.88,.72],11:[1,.94,.85],12:[.86,.93,1]};
  for(const f of LEVELS.slice(1)){
    const {id,hour}=f,turn=(hour-6)*15;
    // The terrace: a round one on the hall, then squares that turn with the sun.
    const n=hour===6?24:4,edge=hour===6?PODIUM+.1:HALF[hour];
    op('region.add',id,`${id}-terrace`,{label:`${f.label} terrace`,kind:'porch',effect:'solid',polygon:ring(n,edge,n===4?turn+45:0)});
    const line=ring(n,edge-.12,n===4?turn+45:0);line.forEach((a,i)=>rail(id,`${id}-edge-${i}`,a,line[(i+1)%n],hour===6?{style:'cable'}:{}));
    const corners=n===4?[0,1,2,3].map(k=>(turn+45+45+k*90)%360):[45,135,225,315];
    corners.forEach((deg,k)=>light(id,`${id}-corner-${k}`,at(hour===6?11.6:DRUM+2.2,deg),2.6,SKY[hour],hour===12?.6:1.6,7));
    for(const [k,p] of [{x:6.2,z:-3},{x:-6.2,z:3}].entries())if(hour<12)light(id,`${id}-room-${k}`,p,3.4,SKY[hour],2,8);
    if(hour===10)continue;
    const dome=hour===12,skin=walls(id,`${id}-drum`,drum,{role:'exterior',...(dome?{wallTypeId:'dome',inwardToward:ORIGIN}:{})});
    // Doors open towards the terrace's corners, which move round with the hours.
    const doors=new Set(corners.map(d=>((Math.round(d/step)-1)%N+N)%N));
    skin.forEach((wall,i)=>{
      const p=mid(drum[i],drum[(i+1)%N]);
      if(dome)op('opening.add',id,`${id}-gore-${i}`,{label:`Dome glass ${i}`,wallId:wall,at:p,...(doors.has(i)?GORES.short:GORES.tall)});
      if(doors.has(i))op('opening.add',id,`${id}-door-${i}`,{type:'door',label:`Terrace door ${i}`,wallId:wall,at:p,width:2,height:dome?2.4:2.5,doorStyle:'sliding',leaves:2});
      else if(dome)return;
      else if(hour===11){// The moon wanes round the storey, full in the south.
        const from=Math.min(3,Math.floor(Math.abs(i-7)/2)),moon=MOONS[3-from],size=2;
        op('opening.add',id,`${id}-moon-${i}`,{type:'window',label:`Moon ${i}`,wallId:wall,at:p,width:r3(size*moon.ratio),height:size,sill:1.1,windowStyle:'plain',shapeId:moon.id+(from&&i>7?'-waning':'')});
      }else if(hour===9&&i%4===3)op('opening.add',id,`${id}-analemma-${i}`,{type:'window',label:`Analemma ${i}`,wallId:wall,at:p,width:1.7,height:3.5,sill:.35,windowStyle:'plain',shapeId:'analemma'});
      else op('opening.add',id,`${id}-glass-${i}`,{type:'window',label:`Glazing ${i}`,wallId:wall,at:p,width:2.7,height:3.4,sill:.35,windowStyle:hour===7?'four_pane':'plain'});
    });
  }
  const fin=(floor,id,deg,from,to,value={})=>op('wall.add',floor,id,{a:at(from,deg),b:at(to,deg),...value});
  // 07:00 Library: bookcase fins between the windows and a reading dais.
  for(let k=0;k<16;k++){const deg=(k+.5)*step;if(![1,5,9,13].some(q=>Math.abs(k-q)<.5||k===q-1))fin('h07',`stack-${k}`,deg,6.7,8.4,{label:'Bookcase',height:2.7});}
  // 08:00 Workshops: four corner rooms behind a square corridor.
  const C=5.5;
  for(const [k,[sx,sz]] of [[1,-1],[1,1],[-1,1],[-1,-1]].entries()){
    const corner={x:sx*C,z:sz*C};
    const nx={x:0+sx*1.9,z:sz*C},nz={x:sx*C,z:sz*1.9};
    op('wall.add','h08',`shop-${k}-a`,{a:nx,b:corner,label:'Workshop front'});op('wall.add','h08',`shop-${k}-b`,{a:corner,b:nz,label:'Workshop front'});
    op('wall.add','h08',`shop-${k}-c`,{a:nx,b:{x:nx.x,z:r3(sz*(DRUM-.08))}});op('wall.add','h08',`shop-${k}-d`,{a:nz,b:{x:r3(sx*(DRUM-.08)),z:nz.z}});
    op('opening.add','h08',`shop-${k}-door`,{type:'door',label:`Workshop ${k+1} door`,wallId:`shop-${k}-a`,at:{x:sx*3.7,z:sz*C},width:1.1,height:2.2,doorStyle:'sliding'});
  }
  // 09:00 Gallery: moon gates on the diagonals.
  for(let k=0;k<4;k++){const deg=11.25+k*90;fin('h09',`screen-${k}`,deg,5.4,8.7,{label:'Gallery screen'});op('opening.add','h09',`moon-${k}`,{type:'door',label:`Moon gate ${k+1}`,wallId:`screen-${k}`,at:at(7,deg),width:2.3,height:2.4,doorStyle:'empty',shapeId:'moon'});}
  // 10:00 Sky garden: no walls, only piers that carry the storeys above.
  for(let k=0;k<16;k++)fin('h10',`pier-${k}`,(k+.5)*step,7.2,8.8,{label:'Pier'});
  for(let k=0;k<4;k++){// Low planters out on the terrace corners.
    const c=at(12,60+45+k*90),h=1.1,q=[[-h,-h],[h,-h],[h,h],[-h,h]].map(([x,z])=>({x:r3(c.x+x),z:r3(c.z+z)}));
    walls('h10',`planter-${k}`,q,{label:'Planter',height:.5});
  }
  // 12:00 The telescope stage, lit from the floor.
  op('platform.add','h12','telescope',{label:'Telescope stage',kind:'deck',minX:0,maxX:4.6,minZ:-2.3,maxZ:2.3,height:.9,steps:{edge:'minZ',width:1.6,handrail:{style:'glass',topRailSurface:true}}});
  for(const [k,a,b] of [['w',{x:.06,z:-2.24},{x:.06,z:2.24}],['s',{x:.06,z:2.24},{x:4.54,z:2.24}],['e',{x:4.54,z:2.24},{x:4.54,z:-2.24}],['n1',{x:.06,z:-2.24},{x:1.5,z:-2.24}],['n2',{x:3.1,z:-2.24},{x:4.54,z:-2.24}]])rail('h12',`stage-${k}`,a,b,{elevation:.9});
  marker('h12','telescope-mount','Telescope mount',{x:2.3,z:0},.9,'Stand the telescope here; the glass runs from the floor to the crown.');
  for(let k=0;k<8;k++)light('h12',`dome-star-${k}`,at(6.9,k*45+22.5),.35,[1,.82,.55],1.1,5);
  // Night cistern.
  op('stair.add','night','cistern-spiral',{label:'Cistern spiral',shape:'spiral',turn:'right',x:4.8,z:3.4,width:3.6,direction:'north',steps:24,style:'steps',blockBelow:false,handrail:{sides:'both',style:'cable',height:1}});
  op('stair.guard','night','cistern-spiral',{style:'cable',height:1.1});
  op('platform.add','night','water-stage',{label:'Water stage',kind:'deck',minX:-2.4,maxX:2.4,minZ:-9.4,maxZ:-6.4,height:.6,steps:{edge:'maxZ',width:2,handrail:{style:'picket',picketSpacing:.12}}});
  for(let k=0;k<12;k++){fin('night',`pillar-${k}`,15+k*30,8.1,9.1,{label:'Cistern pillar'});if(k%2)light('night',`water-${k}`,at(8.6,k*30),.8,[.15,.75,1],2.2,7);}
  for(let k=0;k<4;k++)light('night',`night-${k}`,at(5,45+k*90),3.6,[.35,.45,1],1.4,8);
  // The hall's inner ring stands under the drum: twelve dawn arches.
  walls('floor_1','ring',ring(12,DRUM),{label:'Arcade',role:'interior'}).forEach((wall,i)=>{const p=ring(12,DRUM);op('opening.add','floor_1',`arch-${i}`,{type:'door',label:`Arcade arch ${i+1}`,wallId:wall,at:mid(p[i],p[(i+1)%12]),width:2.8,height:4.2,doorStyle:'empty',shapeId:'ogee'});});
  for(let k=0;k<12;k++)light('floor_1',`lantern-glow-${k}`,at(11.7,15+k*30),2.6,[1,.42,.2],2.4,6.5);
  for(let k=0;k<4;k++)light('floor_1',`hall-${k}`,at(6.2,45+k*90),4,[1,.62,.4],1.8,8);
  marker('floor_1','arrival','Arrival',{x:0,z:12},0,'Inside the south gate.');
  const cistern=ring(16,11);walls('night','tank',cistern,{role:'exterior',wallTypeId:'buttress',inwardToward:ORIGIN});
}
