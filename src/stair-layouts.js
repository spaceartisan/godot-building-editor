// Plan and solid geometry of every stair kind: straight flights, L and U
// stairs with a landing, spiral stairs and ladders. The model, exporter,
// previews, validation, guards and route check all read this file, so a stair
// is the same everywhere. It imports nothing.
//
// A stair's x/z is the centre of its footprint and `direction` is the way its
// first flight climbs (a ladder: the way the climber faces and steps off).
// `turn` is the side it turns to, seen while climbing.
// - straight: width x run.
// - l: `run` along the direction (first flight + landing), `crossRun` across
//   it (landing + second flight). The landing is width x width.
// - u: two flights `gap` apart, side by side, and a landing `width` deep at
//   the far end of `run`. It arrives beside its entrance.
// - spiral: `width` is the diameter of its square footprint. The treads take
//   three quarters of it; the last quarter is floor at both ends: the walker
//   enters from it below and steps off onto it above.
// - ladder (style): a hatch width x run, with the ladder on its far edge.
export const STAIR_SHAPES=['straight','l','u','spiral'];
export const STAIR_STYLES=['ramp','steps','ladder'];
export const STAIR_TURNS=['left','right'];
export const STAIR_SHAPE_LABELS={straight:'Straight',l:'L (quarter turn)',u:'U (half turn)',spiral:'Spiral'};
export const LADDER_DEFAULTS={width:.8,run:.9};
export const U_GAP=.1, SPIRAL_MIN_WIDTH=1.4, SPIRAL_MIN_STEPS=8, SPIRAL_POLE=.1, SPIRAL_SWEEP=Math.PI*1.5, MIN_FLIGHT=.5;
const LADDER_MAX_WIDTH=.6, LADDER_DEPTH=.05, LADDER_INSET=.05, RUNG_SPACING=.3, CLIMB_STANDOFF=.35;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

export const isLadder=s=>s?.style==='ladder';
export const stairShape=s=>!isLadder(s)&&STAIR_SHAPES.includes(s?.shape)?s.shape:'straight';
// Straight ramps and steps keep their original geometry code and node layout.
export const isStraightFlight=s=>!isLadder(s)&&stairShape(s)==='straight';
export const defaultStairLabel=s=>isLadder(s)?'Ladder':s?.style==='steps'?'Staircase':'Ramp';
const sizes=s=>{
  const width=Math.max(.1,Number(s.width)||2.4),run=Math.max(.1,Number(s.run)||6.5);
  return {width,run,cross:Math.max(.1,Number(s.crossRun)||run),gap:Math.max(0,Number(s.gap??U_GAP)||0)};
};

// Fill the defaults of a stair's own shape and drop fields that belong to
// another one, so a saved stair says only what it is.
export function normalizeStairShape(s){
  if(isLadder(s)){delete s.shape;s.blockBelow=false;}
  if(s.shape==='straight')delete s.shape;
  const shape=stairShape(s);
  if(shape==='straight'){if(s.shape===undefined)for(const k of ['turn','crossRun','gap'])delete s[k];return s;}
  s.turn??='right';
  if(shape==='l')s.crossRun??=s.run;else delete s.crossRun;
  if(shape==='u')s.gap??=U_GAP;else delete s.gap;
  if(shape==='spiral'){s.style='steps';s.run=s.width;}
  return s;
}

// Why a stair's sizes do not fit its shape, or null.
export function stairShapeProblem(s){
  if(s.shape!==undefined&&!STAIR_SHAPES.includes(s.shape))return `Stair shape must be ${STAIR_SHAPES.join(', ')}.`;
  if(s.turn!==undefined&&!STAIR_TURNS.includes(s.turn))return 'Stair turn must be left or right.';
  if(isLadder(s)){
    if(s.shape!==undefined&&s.shape!=='straight')return 'A ladder has no shape: it always climbs straight up.';
    if(!(s.width>=.6&&s.width<=3&&s.run>=.6&&s.run<=3))return `A ladder's width and run are the hatch it climbs through, 0.6 to 3 m each (for example ${LADDER_DEFAULTS.width} x ${LADDER_DEFAULTS.run}).`;
    return null;
  }
  const shape=stairShape(s);if(shape==='straight')return null;
  const w=Number(s.width),run=Number(s.run),least=w+MIN_FLIGHT-1e-9;
  if(shape==='spiral'){
    if(!(w>=SPIRAL_MIN_WIDTH&&w<=20))return `A spiral stair's width is its diameter, ${SPIRAL_MIN_WIDTH} to 20 m.`;
    if(s.style==='ramp')return 'A spiral stair has steps, not a ramp.';
    if(Number(s.steps)<SPIRAL_MIN_STEPS)return `A spiral stair needs at least ${SPIRAL_MIN_STEPS} steps.`;
    return null;
  }
  if(!(run>=least))return `The run of ${shape==='l'?'an L':'a U'} stair includes its landing (${w} m deep, the stair's width), so it must be at least ${Number((w+MIN_FLIGHT).toFixed(3))} m.`;
  if(shape==='l'&&!(Number(s.crossRun)>=least&&Number(s.crossRun)<=10000))return `The crossRun of an L stair includes its landing, so it must be ${Number((w+MIN_FLIGHT).toFixed(3))} to 10000 m.`;
  if(shape==='u'&&!(Number(s.gap)>=0&&Number(s.gap)<=100))return 'The gap of a U stair must be 0 to 100 m.';
  return null;
}

// Local plan: right turns, first flight climbing toward -Z, footprint centred
// on the origin. m is a clearance around the opening; the arrival edge stays
// flush so the last step meets the floor above.
function localPlan(s,m=0){
  const {width:w,run:R,cross:C,gap:g}=sizes(s),shape=stairShape(s),r=(minX,maxX,minZ,maxZ)=>({minX,maxX,minZ,maxZ}),p=(x,z)=>({x,z});
  if(shape==='l'){
    const x0=-C/2,z0=-R/2;
    return {across:C,along:R,rects:[r(x0,x0+w,z0,R/2),r(x0+w,C/2,z0,z0+w)],opening:[r(x0-m,x0+w+m,z0-m,R/2+m),r(x0+w+m,C/2,z0-m,z0+w+m)],
      bottom:{...p(x0+w/2,R/2),dir:p(0,-1),width:w},top:{...p(C/2,z0+w/2),dir:p(1,0),width:w},
      outline:[p(C/2,z0+w+m),p(x0+w+m,z0+w+m),p(x0+w+m,R/2+m),p(x0-m,R/2+m),p(x0-m,z0-m),p(C/2,z0-m)]};
  }
  if(shape==='u'){
    const X=w+g/2,z0=-R/2,c=(w+g)/2;
    return {across:2*X,along:R,rects:[r(-X,X,z0,R/2)],opening:[r(-X-m,X+m,z0-m,R/2)],bottom:{...p(-c,R/2),dir:p(0,-1),width:w},top:{...p(c,R/2),dir:p(0,1),width:w},
      outline:[p(g/2,R/2),p(-X-m,R/2),p(-X-m,z0-m),p(X+m,z0-m),p(X+m,R/2)]};
  }
  if(shape==='spiral'){
    const h=w/2;
    return {across:w,along:w,rects:[r(-h,h,-h,0),r(0,h,0,h)],opening:[r(-h-m,h+m,-h-m,0),r(0,h+m,0,h+m)],bottom:{...p(-h/2,0),dir:p(0,-1),width:h},top:{...p(0,h/2),dir:p(-1,0),width:h},
      outline:[p(0,0),p(-h-m,0),p(-h-m,-h-m),p(h+m,-h-m),p(h+m,h+m),p(0,h+m)]};
  }
  const x=w/2,z=R/2,foot=isLadder(s)?-z+LADDER_INSET+LADDER_DEPTH:z;
  return {across:w,along:R,rects:[r(-x,x,-z,z)],opening:[r(-x-m,x+m,-z,z+m)],bottom:{...p(0,foot),dir:p(0,-1),width:w},top:{...p(0,-z),dir:p(0,-1),width:w},
    outline:[p(-x-m,-z),p(-x-m,z+m),p(x+m,z+m),p(x+m,-z)]};
}
const side=s=>stairShape(s)!=='straight'&&s.turn==='left'?-1:1;
// Quarter turns from the local plan (climbing toward -Z) to the world.
const spin=(s,p)=>s.direction==='south'?{x:-p.x,z:-p.z}:s.direction==='east'?{x:-p.z,z:p.x}:s.direction==='west'?{x:p.z,z:-p.x}:{x:p.x,z:p.z};
const flip=(s,p)=>({x:side(s)*p.x,z:p.z});
const place=(s,p)=>{const q=spin(s,flip(s,p));return {x:Number(s.x)+q.x,z:Number(s.z)+q.z};};
const turned=(s,p)=>spin(s,flip(s,p));
function placeRect(s,r){const a=place(s,{x:r.minX,z:r.minZ}),b=place(s,{x:r.maxX,z:r.maxZ});return {minX:Math.min(a.x,b.x),maxX:Math.max(a.x,b.x),minZ:Math.min(a.z,b.z),maxZ:Math.max(a.z,b.z)};}

// Footprint across and along the direction of climb.
export const stairPlanSize=s=>{const {across,along}=localPlan(s);return {across,along};};
// Rectangles the stair stands on, and the ones it opens in the floor above.
export const stairRects=s=>localPlan(s).rects.map(r=>placeRect(s,r));
export const stairOpeningRects=(s,margin=.06)=>localPlan(s,margin).opening.map(r=>placeRect(s,r));
// Rectangles a walker on the lower floor cannot stand on: the whole stair, but
// only the ladder itself in a hatch.
export function stairBlockedRects(s){
  if(!isLadder(s))return stairRects(s);
  const {width,run}=sizes(s),x=ladderWidth(width)/2;
  return [placeRect(s,{minX:-x,maxX:x,minZ:-run/2,maxZ:-run/2+LADDER_INSET+LADDER_DEPTH})];
}
// Middle of the first step's front edge and of the edge that meets the floor
// above, each with the way the walker is heading there (dir) and its width.
export function stairEnds(s){
  const {bottom,top}=localPlan(s),end=e=>({...place(s,e),dir:turned(s,e.dir),width:e.width});
  return {bottom:end(bottom),top:end(top)};
}
// Edges of the opening above that need a guard: all but the arrival.
export function stairOpeningEdges(s,margin=.06){
  const pts=localPlan(s,margin).outline.map(p=>place(s,p));
  return pts.slice(1).map((b,i)=>({a:pts[i],b})).filter(e=>Math.hypot(e.b.x-e.a.x,e.b.z-e.a.z)>1e-6);
}
// Centre x/z that puts the middle of the first step's front edge at a point.
export function stairCentreForEntrance(s,entrance){
  const {bottom}=stairEnds({...s,x:0,z:0});
  return {x:Number(entrance.x)-bottom.x,z:Number(entrance.z)-bottom.z};
}

// A spiral is walked 60% of the way from its pole to its outer edge. Its
// collision is as steep as at 90% of that radius anywhere a walker there touches.
const spiralWalk=w=>SPIRAL_POLE+(w/2-SPIRAL_POLE)*.6;
const ladderWidth=width=>Math.min(LADDER_MAX_WIDTH,width-.1);
const stepCount=s=>Math.max(2,Math.round(Number(s.steps)||12));
// Flights in climbing order: steps, plan length and heights. A spiral's length
// is measured where a walker on it feels the steepest slope.
export function stairFlights(s,rise){
  const {width:w,run:R,cross:C}=sizes(s),shape=stairShape(s),n=stepCount(s);
  const flight=(steps,length,y0,y1)=>({steps,length,y0,y1,slopeDegrees:Math.atan2(y1-y0,length)*180/Math.PI,treadDepth:length/steps});
  if(isLadder(s))return [];
  if(shape==='straight')return [flight(n,R,0,rise)];
  if(shape==='spiral')return [flight(n,SPIRAL_SWEEP*spiralWalk(w)*.9,0,rise)];
  const first=R-w,second=shape==='l'?C-w:first,n1=clamp(Math.round(n*first/(first+second)),1,n-1),y=rise*n1/n;
  return [flight(n1,first,0,y),flight(n-n1,second,y,rise)];
}

// A convex solid over plan points with a bottom and top height at each.
function column(plan,bottom,top){
  const n=plan.length,at=(v,i)=>Array.isArray(v)?v[i]:v;
  const points=[...plan.map((p,i)=>({x:p.x,y:at(bottom,i),z:p.z})),...plan.map((p,i)=>({x:p.x,y:at(top,i),z:p.z}))];
  const faces=[plan.map((_,i)=>i),plan.map((_,i)=>n+i),...plan.map((_,i)=>{const j=(i+1)%n;return [i,j,n+j,n+i];})];
  return {points,faces};
}
const box=(x0,x1,z0,z1,y0,y1)=>column([{x:x0,z:z0},{x:x1,z:z0},{x:x1,z:z1},{x:x0,z:z1}],y0,y1);
// Turn each face so its cross product points out of the solid.
function outward(solid){
  const {points}=solid,c=points.reduce((q,p)=>({x:q.x+p.x/points.length,y:q.y+p.y/points.length,z:q.z+p.z/points.length}),{x:0,y:0,z:0});
  const faces=[];
  for(const face of solid.faces){
    // Newell normal: works with the repeated points of a wedge's thin end.
    const n={x:0,y:0,z:0},m={x:0,y:0,z:0};
    face.forEach((k,i)=>{const a=points[k],b=points[face[(i+1)%face.length]];n.x+=(a.y-b.y)*(a.z+b.z);n.y+=(a.z-b.z)*(a.x+b.x);n.z+=(a.x-b.x)*(a.y+b.y);m.x+=a.x/face.length;m.y+=a.y/face.length;m.z+=a.z/face.length;});
    const l=Math.hypot(n.x,n.y,n.z);if(l<1e-9)continue;
    const out=n.x*(m.x-c.x)+n.y*(m.y-c.y)+n.z*(m.z-c.z)>=0;
    faces.push({indices:out?face:face.slice().reverse(),normal:{x:(out?n.x:-n.x)/l,y:(out?n.y:-n.y)/l,z:(out?n.z:-n.z)/l}});
  }
  return {points,faces};
}

// Solids of a turning stair or ladder in its node's frame (turned by its
// direction's yaw): `visual`, `collision` (smooth ramps and flat landings, as
// for straight steps) and `blocker` (the fill beneath, when blockBelow is on).
export function stairSolids(s,rise,thickness){
  const {width:w,run:R,cross:C,gap:g}=sizes(s),shape=stairShape(s),steps=s.style==='steps',fill=s.blockBelow!==false&&!isLadder(s);
  const visual=[],collision=[],blocker=[],n=stepCount(s),h=rise/n,clearance=Math.max(.035,thickness*.65);
  const board=Math.max(.035,Math.min(.08,h*.28)),riser=depth=>Math.max(.025,Math.min(.055,depth*.18));
  if(isLadder(s)){
    const x=ladderWidth(w)/2,z=-R/2+LADDER_INSET,rungs=Math.max(2,Math.round(rise/RUNG_SPACING));
    for(const q of [-1,1])visual.push(box(q*x-(q>0?.05:0),q*x+(q>0?0:.05),z,z+LADDER_DEPTH,0,rise));
    for(let i=1;i<=rungs;i++)visual.push(box(-x+.05,x-.05,z+.008,z+LADDER_DEPTH-.008,rise*i/rungs-.034,rise*i/rungs));
    collision.push(box(-x,x,z,z+LADDER_DEPTH,0,rise));
  }else if(shape==='spiral'){
    const outer=w/2,step=SPIRAL_SWEEP/n,at=(r,a)=>({x:-r*Math.cos(a),z:-r*Math.sin(a)});
    for(let i=0;i<n;i++){
      const a=i*step,b=a+step,mid=(a+b)/2,plan=[at(SPIRAL_POLE,a),at(outer,a),at(outer,mid),at(outer,b),at(SPIRAL_POLE,b)],top=h*(i+1),slope=drop=>[h*i,h*i,h*(i+.5),top,top].map(y=>Math.max(0,y-drop));
      visual.push(column(plan,top-board,top));
      const back=riser(step*outer)/outer;
      visual.push(column([at(SPIRAL_POLE,a),at(outer,a),at(outer,a+back),at(SPIRAL_POLE,a+back)],top-h,top-board));
      // The ramp over a tread is twisted, and engines take the convex hull of a
      // shape: one hull per tread would carry the steep part beside the pole
      // across the walking line, so the tread is split into rings there.
      const rings=[SPIRAL_POLE,spiralWalk(w)*.7,spiralWalk(w)*.9,outer];
      for(let k=0;k<3;k++)collision.push(column([at(rings[k],a),at(rings[k+1],a),at(rings[k+1],b),at(rings[k],b)],[h*i,h*i,top,top].map(y=>y-thickness),[h*i,h*i,top,top]));
      if(fill)for(const k of [[0,1,3],[0,3,4]])blocker.push(column(k.map(j=>plan[j]),0,k.map(j=>slope(clearance)[j])));
    }
    // The pole ends just under the floor above, whose corner it touches.
    const pole=column(Array.from({length:8},(_,i)=>at(SPIRAL_POLE/Math.cos(Math.PI/8),(i+.5)*Math.PI/4)),0,rise-.01);
    visual.push(pole);collision.push(pole);
  }else{
    const [one,two]=stairFlights(s,rise);
    const flight=({x,z},dir,f)=>{
      const across={x:-dir.z,z:dir.x},pt=(u,d)=>({x:x+across.x*u+dir.x*d,z:z+across.z*u+dir.z*d}),plan=(d0,d1)=>[pt(-w/2,d0),pt(w/2,d0),pt(w/2,d1),pt(-w/2,d1)];
      const L=f.length,lift=f.y1-f.y0,t=thickness*Math.hypot(L,lift)/L,slab=column(plan(0,L),[f.y0-t,f.y0-t,f.y1-t,f.y1-t],[f.y0,f.y0,f.y1,f.y1]);
      collision.push(slab);
      if(!steps)visual.push(slab);
      else for(let i=0;i<f.steps;i++){
        const depth=L/f.steps,top=f.y0+lift*(i+1)/f.steps;
        visual.push(column(plan(i*depth,(i+1)*depth),top-board,top),column(plan(i*depth,i*depth+riser(depth)),top-lift/f.steps,top-board));
      }
      if(fill){const lo=Math.max(0,f.y0-clearance),hi=Math.max(.05,f.y1-clearance);blocker.push(column(plan(0,L),0,[lo,lo,hi,hi]));}
    };
    const landing=(x0,x1,z0,z1,y)=>{const slab=box(x0,x1,z0,z1,y-thickness,y);visual.push(slab);collision.push(slab);if(fill&&y-thickness>.01)blocker.push(box(x0,x1,z0,z1,0,y-thickness));};
    const z0=-R/2;
    if(shape==='l'){
      const x0=-C/2;
      flight({x:x0+w/2,z:R/2},{x:0,z:-1},one);landing(x0,x0+w,z0,z0+w,one.y1);flight({x:x0+w,z:z0+w/2},{x:1,z:0},two);
    }else{
      const c=(w+g)/2;
      flight({x:-c,z:R/2},{x:0,z:-1},one);landing(-w-g/2,w+g/2,z0,z0+w,one.y1);flight({x:c,z:z0+w},{x:0,z:1},two);
    }
  }
  const q=side(s),finish=list=>list.map(solid=>outward({points:solid.points.map(p=>({x:q*p.x,y:p.y,z:p.z})),faces:solid.faces}));
  return {visual:finish(visual),collision:finish(collision),blocker:finish(blocker)};
}
// Where a climber stands at the foot of a ladder and after stepping off, in
// the ladder node's frame (it faces -Z).
export function ladderClimb(s,rise){
  const {run}=sizes(s),z=-run/2;
  return {bottom:{x:0,y:0,z:z+LADDER_INSET+LADDER_DEPTH+CLIMB_STANDOFF},top:{x:0,y:rise,z:z-CLIMB_STANDOFF}};
}
// Lines of the plan symbol: tread edges, and the walking line from the
// entrance to the arrival.
export function stairPlanLines(s){
  const {width:w,run:R,cross:C,gap:g}=sizes(s),shape=stairShape(s),p=(x,z)=>({x,z}),treads=[];let path;
  if(isLadder(s)){
    const x=ladderWidth(w)/2,z=-R/2+LADDER_INSET;treads.push([p(-x,z),p(x,z)],[p(-x,z+LADDER_DEPTH),p(x,z+LADDER_DEPTH)]);path=[p(0,R/2),p(0,-R/2)];
  }else if(shape==='spiral'){
    const n=stepCount(s),at=(r,k)=>p(-r*Math.cos(SPIRAL_SWEEP*k),-r*Math.sin(SPIRAL_SWEEP*k)),h=w/2;
    for(let i=0;i<=n;i++)treads.push([at(SPIRAL_POLE,i/n),at(h,i/n)]);
    for(let i=0;i<n;i++)treads.push([at(h,i/n),at(h,(i+1)/n)]);
    path=Array.from({length:19},(_,i)=>at(spiralWalk(w),i/18));
  }else{
    const flights=stairFlights(s,1),lines=(x,z,dx,dz,f)=>{for(let i=s.style==='steps'?0:f.steps;i<=f.steps;i++){const d=f.length*i/f.steps,a=p(x+dx*d,z+dz*d);treads.push([p(a.x-dz*w/2,a.z+dx*w/2),p(a.x+dz*w/2,a.z-dx*w/2)]);}};
    const z0=-R/2,x0=shape==='l'?-C/2+w/2:shape==='u'?-(w+g)/2:0;
    if(shape==='straight'){lines(0,R/2,0,-1,flights[0]);path=[p(0,R/2),p(0,-R/2)];}
    else{
      lines(x0,R/2,0,-1,flights[0]);
      if(shape==='l'){lines(-C/2+w,z0+w/2,1,0,flights[1]);path=[p(x0,R/2),p(x0,z0+w/2),p(C/2,z0+w/2)];}
      else{lines(-x0,z0+w,0,1,flights[1]);path=[p(x0,R/2),p(x0,z0+w/2),p(-x0,z0+w/2),p(-x0,R/2)];}
    }
  }
  return {treads:treads.map(l=>l.map(q=>place(s,q))),path:path.map(q=>place(s,q))};
}
