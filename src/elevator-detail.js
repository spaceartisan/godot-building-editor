// Fittings of a detailed elevator (`detail: "detailed"`): what a passenger sees
// at the landings and in the car, and what shows in the shaft. They are drawn
// on top of the plain assembly in elevators.js, which stays exactly as it is:
// no fitting has collision, and none reaches into the space the car, its doors
// or the landing doors move through (the car door leaves run in the 4 mm grooves
// of their sill). Imports nothing.
//
// Pieces are {surface, size, pos}; `axis` makes a round one (a 12-sided
// cylinder along that axis, inside the same box). Local frame as in
// elevatorLayout: +Z toward the doors; seen from the landing +X is right, seen
// from inside the car -X is.
export const ELEVATOR_DETAILS=['detailed','plain'];
export const ELEVATOR_DETAIL_LABELS={detailed:'Detailed (frames, panels, rails, controls)',plain:'Plain (bare shaft and car)'};
export const isDetailedElevator=e=>e?.detail==='detailed';

const CASING=.09,CASING_DEEP=.03,PANEL=.008,KICK=.12,GUIDE_DEEP=.03;
const box=(surface,x0,x1,y0,y1,z0,z1,extra)=>({surface,size:{x:x1-x0,y:y1-y0,z:z1-z0},pos:{x:(x0+x1)/2,y:(y0+y1)/2,z:(z0+z1)/2},...extra});
const solid=b=>b.size.x>.002&&b.size.y>.002&&b.size.z>.0005;
// Split a..b into equal panels of about `about` metres with a gap between them.
function split(a,b,about,gap=.012){
  const n=Math.max(1,Math.round((b-a)/about)),w=(b-a-gap*(n-1))/n;
  return Array.from({length:n},(_,i)=>[a+i*(w+gap),a+i*(w+gap)+w]);
}

// g: the plain layout's measures, see elevatorLayout.
export function elevatorFittings(g){
  const {hw,hd,wall:t,doorWidth:W,doorHeight:H,topY,stops,car,leaf}=g,half=W/2;
  const landings=stops.map((stop,k)=>{
    // Casing around the opening on the landing face, and a grooved sill plate.
    const head=CASING+.02,side=Math.min(CASING,hw-half-.01),z0=hd,z1=hd+CASING_DEEP,fittings=[
      box('LandingFrame',-half-side,-half,0,H+head,z0,z1),box('LandingFrame',half,half+side,0,H+head,z0,z1),box('LandingFrame',-half,half,H,H+head,z0,z1)];
    for(const [a,b] of split(hd-t-.002,hd,.045,.008))fittings.push(box('Sill',-half,half,0,.004,a,b));
    // Call station right of the doors, seen from the landing.
    const {x,y}=g.callButton,up=k<stops.length-1,down=k>0;
    fittings.push(box('ButtonPlate',x-.045,x+.045,y-.13,y+.13,hd,hd+.01));
    const button=(name,by,meta)=>({name,meta,piece:box('Button',-.018,.018,-.018,.018,0,.01,{axis:'z'}),pos:{x,y:by,z:hd+.01}});
    const buttons=[];
    if(up)buttons.push(button('CallUp',y+(down?.045:0),{direction:'up'}));
    if(down)buttons.push(button('CallDown',y-(up?.045:0),{direction:'down'}));
    // Floor display over the doors: a housing and its screen.
    const dw=Math.min(.32,W*.45)/2,dy=H+head+.045; // stays within the 0.2 m of wall above every opening
    fittings.push(box('ButtonPlate',-dw,dw,dy-.035,dy+.035,hd,hd+.02));
    const display={name:'IndicatorDisplay',piece:box('Display',-dw+.02,dw-.02,-.022,.022,0,.003),pos:{x:0,y:dy,z:hd+.02}};
    // Behind the wall: the door track, and an apron under each upper landing.
    const inner=hw-t-.02;
    fittings.push(box('ShaftSteel',-inner,inner,H+.06,H+.15,hd-t-.05,hd-t));
    if(k)fittings.push(box('ShaftSteel',-half-.05,half+.05,-.32,-.025,hd-t-.008,hd-t));
    return {fittings:fittings.filter(solid),buttons,display};
  });

  // Shaft: a guide rail on each side wall with brackets, and a beam round the
  // back and sides at every floor line. The car clears the walls by 5 cm.
  const x=hw-t,shaft=[],cz=car.z;
  for(const s of [-1,1]){
    const along=(a,b,y0,y1,z0,z1)=>shaft.push(box('ShaftSteel',s<0?-x+a:x-b,s<0?-x+b:x-a,y0,y1,z0,z1));
    along(0,.008,0,topY,cz-.06,cz+.06);along(.008,GUIDE_DEEP,0,topY,cz-.008,cz+.008);
    for(let y=1;y<topY-.1;y+=2)along(0,.014,y-.05,y+.05,cz-.13,cz+.13);
    for(const y of g.floorLines)if(y>.3)for(const [a,b] of [[-hd+t,cz-.14],[cz+.14,hd-t-.06]])along(0,.014,y-.22,y-.04,a,b);
  }
  for(const y of g.floorLines)if(y>.3)shaft.push(box('ShaftSteel',-x+.014,x-.014,y-.22,y-.04,-hd+t,-hd+t+.014));

  // Car. Inner faces of its walls; the doors slide in the last 0.12 m.
  const cx=car.width/2-car.wall,back=car.z-car.depth/2+car.wall,front=car.z+car.depth/2-car.wall,clear=front-.12,ceil=car.height-car.wall,parts=[];
  const RAIL=.9,low=[KICK+.012,RAIL-.06],high=[RAIL-.048,ceil-.07];
  const wallPiece=(where,surface,a,b,y0,y1,deep)=>parts.push(where==='back'?box(surface,a,b,y0,y1,back,back+deep):where==='left'?box(surface,-cx,-cx+deep,y0,y1,a,b):box(surface,cx-deep,cx,y0,y1,a,b));
  for(const [where,a,b] of [['back',-cx,cx],['left',back,clear],['right',back,clear]]){
    const from=where==='back'?a:a+PANEL*2; // corners: the back wall's panels run through
    wallPiece(where,'CarTrim',from,b,0,KICK,PANEL*1.5);
    for(const [p,q] of split(from,b,.62))for(const [y0,y1] of [low,high])if(y1-y0>.1)wallPiece(where,'CarPanels',p,q,y0,y1,PANEL);
    wallPiece(where,'CarTrim',from,b,ceil-.058,ceil,PANEL*1.5);
  }
  // Handrails on the back wall and both sides, short of the control panel.
  const R=.019,off=.05,panelZ=g.carPanel.z,plate=.14,rail=(axis,a,b,fixed)=>{
    parts.push(axis==='x'?box('Handrail',a,b,RAIL-R,RAIL+R,fixed-R,fixed+R,{axis:'x'}):box('Handrail',fixed-R,fixed+R,RAIL-R,RAIL+R,a,b,{axis:'z'}));
    for(const at of [a+.08,b-.08])parts.push(axis==='x'?box('Handrail',at-.011,at+.011,RAIL-.011,RAIL+.011,back,fixed,{axis:'z'}):box('Handrail',Math.min(fixed,Math.sign(fixed)*cx),Math.max(fixed,Math.sign(fixed)*cx),RAIL-.011,RAIL+.011,at-.011,at+.011,{axis:'x'}));
  };
  rail('x',-cx+.12,cx-.12,back+off);
  if(clear-.06-(back+.12)>.3)rail('z',back+.12,clear-.06,cx-off);
  if(panelZ-plate-.06-(back+.12)>.3)rail('z',back+.12,panelZ-plate-.06,-cx+off);
  // Ceiling: a frame with two light panels set into it.
  const m=.1,lx=cx-m,lz0=back+m,lz1=clear-.03,mid=(lz0+lz1)/2;
  for(const [a,b] of [[lz0,mid-.03],[mid+.03,lz1]])if(b-a>.1){
    parts.push(box('CarLight',-lx+.03,lx-.03,ceil-.012,ceil,a+.03,b-.03));
    for(const q of [box('CarTrim',-lx,lx,ceil-.02,ceil,a,a+.03),box('CarTrim',-lx,lx,ceil-.02,ceil,b-.03,b),box('CarTrim',-lx,-lx+.03,ceil-.02,ceil,a+.03,b-.03),box('CarTrim',lx-.03,lx,ceil-.02,ceil,a+.03,b-.03)])parts.push(q);
  }
  // Sill under the car doors, the track cover over them, and the roof beam that
  // carries the car (it clears the shaft top as the car itself does).
  for(const [a,b] of split(front-.1,front+car.wall,.045,.008))parts.push(box('Sill',-half,half,0,.004,a,b));
  if(ceil-(H+.055)>.05)parts.push(box('CarTrim',-cx,cx,H+.055,Math.min(ceil-.02,H+.22),front-.085,front));
  for(const s of [-1,1])parts.push(box('ShaftSteel',-car.width/2+.02,car.width/2-.02,car.height,car.height+.07,car.z+(s<0?-.09:.05),car.z+(s<0?-.05:.09)));

  // Control panel right of the doors, seen from inside: display, one button per
  // stop from the bottom up, then the door buttons.
  const px=-cx,n=stops.length,cols=n<=10?1:n<=24?2:n<=48?3:4,rows=Math.ceil(n/cols),base=.98,top=Math.min(1.62,ceil-.35),pitch=Math.min(.075,(top-base)/Math.max(1,rows-1)),wide=Math.min(.075,.24/cols),r=Math.min(.018,pitch*.42,wide*.42);
  const topButton=base+pitch*(rows-1),screenY=topButton+.12;
  parts.push(box('ButtonPlate',px,px+.016,.78,screenY+.09,panelZ-plate,panelZ+plate));
  const carButton=(name,y,z,meta,radius=r)=>({name,meta,piece:box('Button',0,.008,-radius,radius,-radius,radius,{axis:'x'}),pos:{x:px+.016,y,z}});
  // Facing the panel, the doors (+Z) are on the left, so columns run toward -Z.
  const buttons=stops.map((stop,i)=>carButton(`Button_${String(i+1).padStart(2,'0')}`,base+pitch*Math.floor(i/cols),panelZ-wide*(i%cols-(cols-1)/2),{building_floor_id:stop.floorId,building_floor_label:stop.label}));
  buttons.push(carButton('DoorOpen',.87,panelZ+.045,{},.016),carButton('DoorClose',.87,panelZ-.045,{},.016));
  const display={name:'CarDisplay',piece:box('Display',0,.003,-.035,.035,-.09,.09),pos:{x:px+.016,y:screenY,z:panelZ}};
  // Door leaves: a raised panel on both faces, 4 mm proud.
  const lx2=leaf.x/2-.07,ly=leaf.y/2,panels=[1,-1].map(s=>box('DoorPanel',-lx2,lx2,-ly+.13,ly-.13,s>0?leaf.z/2:-leaf.z/2-.004,s>0?leaf.z/2+.004:-leaf.z/2));
  return {landings,shaft:shaft.filter(solid),car:{fittings:parts.filter(solid),buttons,display},leaf:panels.filter(solid)};
}
