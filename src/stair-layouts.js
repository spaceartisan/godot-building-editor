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
//   enters from it below and steps off onto it above. It winds round a post of
//   `postRadius` (0.1 m in files saved without one).
// - ladder (style): a hatch width x run, with the ladder on its far edge.
export const STAIR_SHAPES=['straight','l','u','spiral'];
export const STAIR_STYLES=['ramp','steps','ladder'];
export const STAIR_TURNS=['left','right'];
export const STAIR_SHAPE_LABELS={straight:'Straight',l:'L (quarter turn)',u:'U (half turn)',spiral:'Spiral'};
export const LADDER_DEFAULTS={width:.8,run:.9};
export const U_GAP=.1, SPIRAL_MIN_WIDTH=1.4, SPIRAL_MIN_STEPS=8, SPIRAL_POLE=.1, SPIRAL_MIN_POST=.05, SPIRAL_MIN_LANE=.6, SPIRAL_SWEEP=Math.PI*1.5, MIN_FLIGHT=.5;
const NEWEL_HEIGHT=1.05, SPIRAL_DIP=.015, SPIRAL_LEVEL=.5, RAMP_LEVEL=.08, RAMP_LEVEL_SLOPE=44.5;
const LADDER_MAX_WIDTH=.6, LADDER_DEPTH=.05, LADDER_INSET=.05, RUNG_SPACING=.3, CLIMB_STANDOFF=.35;
// A handrail: which sides (seen while climbing; auto leaves out a side with a
// wall beside it), its height above the slope of the flight and its style.
export const HANDRAIL_SIDES=['auto','both','left','right'], RAILING_STYLE_LABELS={two_rail:'Two rail',picket:'Picket',cross_brace:'Cross brace',glass:'Glass',solid:'Solid',cable:'Cable'}, RAILING_STYLES=Object.keys(RAILING_STYLE_LABELS);
export const HANDRAIL_DEFAULTS={sides:'auto',height:1,style:'two_rail'};
// Optional settings of any railing, kept only when they differ from the default:
// picketSpacing, metres between the middles of pickets, and topRailSurface, which
// puts the top rail on a surface of its own (TopRail) for another material.
export const PICKET_SPACING=.28;
export function tidyRailing(r){
  if(r.picketSpacing===null||r.picketSpacing===undefined||r.picketSpacing===PICKET_SPACING)delete r.picketSpacing;
  if(r.topRailSurface===null||r.topRailSurface===undefined||r.topRailSurface===false)delete r.topRailSurface;
  return r;
}
export function railingOptionsProblem(r){
  if(r.picketSpacing!=null&&!(typeof r.picketSpacing==='number'&&r.picketSpacing>=.08&&r.picketSpacing<=.5))return 'picketSpacing must be 0.08 to 0.5 m.';
  if(r.topRailSurface!=null&&typeof r.topRailSurface!=='boolean')return 'topRailSurface must be true or false.';
  return null;
}
// wallRail (kept only when true): a side beside a wall gets a slim rail on brackets.
export function fillHandrail(h){
  if(!h||typeof h!=='object'||Array.isArray(h))return h;
  const {wallRail,...rest}={...HANDRAIL_DEFAULTS,...h};
  return tidyRailing(wallRail===undefined||wallRail===false?rest:{...rest,wallRail});
}
export const HANDRAIL_INSET=.05, HANDRAIL_CLEAR=.5;
const HANDRAIL_TAKES=.09;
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

// A spiral's post. Beside a thin one the treads are too steep to climb, so a new
// spiral gets a post up to 0.45 m thick that leaves treads 0.9 m wide.
const spiralPost=s=>Number(s.postRadius)||SPIRAL_POLE;
export const defaultSpiralPost=width=>Number(Math.max(SPIRAL_POLE,Math.min(.45,width/2-.9)).toFixed(3));
// The post of a spiral that is new or became one. A post nobody chose follows
// a new width (`before` is the stair as it was).
export function fitSpiralPost(s,before,chosen=false){
  if(stairShape(s)!=='spiral'||chosen)return s;
  const was=before&&stairShape(before)==='spiral';
  if(!was||(before.width!==s.width&&before.postRadius===defaultSpiralPost(before.width)))s.postRadius=defaultSpiralPost(s.width);
  return s;
}

// Fill the defaults of a stair's own shape and drop fields that belong to
// another one, so a saved stair says only what it is.
export function normalizeStairShape(s){
  if(isLadder(s)){delete s.shape;s.blockBelow=false;}
  if(s.handrail===null||isLadder(s))delete s.handrail;
  else if(s.handrail&&typeof s.handrail==='object'&&!Array.isArray(s.handrail)){
    s.handrail=fillHandrail(s.handrail);
    // The inside of a spiral is its post.
    if(stairShape(s)==='spiral'&&s.handrail.sides===(s.turn==='left'?'left':'right'))s.handrail.sides='auto';
  }
  if(s.shape==='straight')delete s.shape;
  const shape=stairShape(s);
  if(shape==='straight'){delete s.postRadius;if(s.shape===undefined)for(const k of ['turn','crossRun','gap'])delete s[k];return s;}
  s.turn??='right';
  if(shape==='l')s.crossRun??=s.run;else delete s.crossRun;
  if(shape==='u')s.gap??=U_GAP;else delete s.gap;
  if(shape==='spiral'){s.style='steps';s.run=s.width;}else delete s.postRadius;
  return s;
}

// Why a stair's handrail is not one, or null.
export function handrailProblem(s){
  const h=s.handrail;if(h===undefined||h===null)return null;
  if(typeof h!=='object'||Array.isArray(h))return 'handrail must be an object such as {"sides": "auto"}, or null for none.';
  const unknown=Object.keys(h).find(k=>!['wallRail','picketSpacing','topRailSurface'].includes(k)&&!(k in HANDRAIL_DEFAULTS));if(unknown)return `Unknown handrail field: ${unknown}. Accepted: sides, height, style, wallRail, picketSpacing, topRailSurface.`;
  if(h.wallRail!==undefined&&typeof h.wallRail!=='boolean')return 'Handrail wallRail must be true or false.';
  if(h.sides!==undefined&&!HANDRAIL_SIDES.includes(h.sides))return `Handrail sides must be ${HANDRAIL_SIDES.join(', ')}.`;
  if(h.style!==undefined&&!RAILING_STYLES.includes(h.style))return `Handrail style must be ${RAILING_STYLES.join(', ')}.`;
  if(h.height!==undefined&&!(typeof h.height==='number'&&h.height>=.4&&h.height<=2))return 'Handrail height must be 0.4 to 2 m.';
  {const problem=railingOptionsProblem(h);if(problem)return `Handrail ${problem}`;}
  if(isLadder(s))return 'A ladder has no handrail.';
  const clear=handrailClearWidth(s);if(clear<HANDRAIL_CLEAR-1e-9)return `Handrails would leave only ${Number(clear.toFixed(3))} m to walk between; widen the stair or rail one side.`;
  return null;
}
// Width left to walk on when every side it may have is railed. The rail of a
// spiral stands on the very edge of its treads and takes none of it.
export function handrailClearWidth(s){
  if(stairShape(s)==='spiral')return Number(s.width)/2-spiralPost(s);
  return Number(s.width)-(s.handrail?HANDRAIL_TAKES*(['auto','both',undefined].includes(s.handrail.sides)?2:1):0);
}
// Why a stair's sizes do not fit its shape, or null.
export const stairShapeProblem=s=>shapeProblem(s)||handrailProblem(s);
function shapeProblem(s){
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
    if(s.postRadius!==undefined&&!(typeof s.postRadius==='number'&&s.postRadius>=SPIRAL_MIN_POST&&s.postRadius<=w/2-SPIRAL_MIN_LANE+1e-9))return `The postRadius of a spiral ${w} m wide must be ${SPIRAL_MIN_POST} to ${Number((w/2-SPIRAL_MIN_LANE).toFixed(3))} m, which leaves treads at least ${SPIRAL_MIN_LANE} m wide.`;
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
    // The middle of the treads between the post and the outer edge.
    const h=w/2,post=s.postRadius===undefined?0:spiralPost(s),mid=(h+post)/2;
    return {across:w,along:w,rects:[r(-h,h,-h,0),r(0,h,0,h)],opening:[r(-h-m,h+m,-h-m,0),r(0,h+m,0,h+m)],bottom:{...p(-mid,0),dir:p(0,-1),width:h-post},top:{...p(0,mid),dir:p(-1,0),width:h-post},
      outline:[p(0,0),p(-h-m,0),p(-h-m,-h-m),p(h+m,-h-m),p(h+m,h+m),p(0,h+m)]};
  }
  const x=w/2,z=R/2,foot=isLadder(s)?-z+LADDER_INSET+LADDER_DEPTH:z;
  return {across:w,along:R,rects:[r(-x,x,-z,z)],opening:[r(-x-m,x+m,-z,z+m)],bottom:{...p(0,foot),dir:p(0,-1),width:w},top:{...p(0,-z),dir:p(0,-1),width:w},
    outline:[p(-x-m,-z),p(-x-m,z+m),p(x+m,z+m),p(x+m,-z)]};
}
export const stairSide=s=>stairShape(s)!=='straight'&&s.turn==='left'?-1:1;
// Quarter turns from the local plan (climbing toward -Z) to the world.
const spin=(s,p)=>s.direction==='south'?{x:-p.x,z:-p.z}:s.direction==='east'?{x:-p.z,z:p.x}:s.direction==='west'?{x:p.z,z:-p.x}:{x:p.x,z:p.z};
const flip=(s,p)=>({x:stairSide(s)*p.x,z:p.z});
const place=(s,p)=>{const q=spin(s,flip(s,p));return {x:Number(s.x)+q.x,z:Number(s.z)+q.z};};
// A world point in the local plan.
export function stairLocal(s,q){
  const p={x:q.x-Number(s.x),z:q.z-Number(s.z)},r=s.direction==='south'?{x:-p.x,z:-p.z}:s.direction==='east'?{x:p.z,z:-p.x}:s.direction==='west'?{x:-p.z,z:p.x}:p;
  return flip(s,r);
}
const turned=(s,p)=>spin(s,flip(s,p));
function placeRect(s,r){const a=place(s,{x:r.minX,z:r.minZ}),b=place(s,{x:r.maxX,z:r.maxZ});return {minX:Math.min(a.x,b.x),maxX:Math.max(a.x,b.x),minZ:Math.min(a.z,b.z),maxZ:Math.max(a.z,b.z)};}

// Footprint across and along the direction of climb.
export const stairPlanSize=s=>{const {across,along}=localPlan(s);return {across,along};};
// Rectangles the stair stands on, and the ones it opens in the floor above.
export const stairRects=s=>localPlan(s).rects.map(r=>placeRect(s,r));
export const stairOpeningRects=(s,margin=.06)=>localPlan(s,margin).opening.map(r=>placeRect(s,r));
// Where a chosen post stands in the corner of a spiral's landings, on both floors.
export function spiralPostRects(s){
  if(stairShape(s)!=='spiral'||s.postRadius===undefined)return [];
  const post=spiralPost(s);return [placeRect(s,{minX:-post,maxX:0,minZ:0,maxZ:post})];
}
// Rectangles a walker on the lower floor cannot stand on: the whole stair, but
// only the ladder itself in a hatch.
export function stairBlockedRects(s){
  if(!isLadder(s))return [...stairRects(s),...spiralPostRects(s)];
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

// A spiral is walked 60% of the way from its post to its outer edge. A walker
// there touches it as far in as 90% of that radius, where it is steeper.
// With a handrail, a walker of a given radius keeps clear of it.
const spiralWalk=(s,radius=0)=>{const post=spiralPost(s),outer=sizes(s).width/2,walk=post+(outer-post)*.6;return s.handrail&&radius?Math.max(post,Math.min(walk,outer-radius-.05)):walk;};
const ladderWidth=width=>Math.min(LADDER_MAX_WIDTH,width-.1);
const stepCount=s=>Math.max(2,Math.round(Number(s.steps)||12));
// The smooth ramp under a straight flight ends level: a body that is still on
// the slope when it reaches the edge of the floor or landing above catches on
// that edge, at a collision margin of 0.01 m or more, or on a steep stair. The
// rest of the ramp is a little steeper for it, so the level end is shorter on a
// steep flight and gone on one steeper than RAMP_LEVEL_SLOPE: it never takes a
// stair past the usual 45 degree limit.
export const rampLevel=(length,lift)=>{const level=Math.min(RAMP_LEVEL,length-lift/Math.tan(RAMP_LEVEL_SLOPE*Math.PI/180));return level>.005?level:0;};
// Its convex collision, as points: `plan(d0,d1)` gives the corners of the
// flight between two distances from its foot, t is the thickness measured
// straight down. `tuck` carries the underside on below the floor above, so that
// a ray straight down the seam between the two still hits something.
export function rampCollision(plan,length,y0,y1,t,tuck=0){
  const level=rampLevel(length,y1-y0),at=(list,ys)=>list.map((p,i)=>({x:p.x,y:ys[i],z:p.z})),ends=plan(0,length);
  return [...at(plan(0,length+tuck),[y0-t,y0-t,...Array(2).fill(y1-t+tuck*(y1-y0)/length)]),...at(ends,[y0,y0,y1,y1]),...(level?at(plan(length-level,length-level).slice(0,2),[y1,y1]):[])];
}
// Flights in climbing order: steps, plan length and heights, and the slope of
// the ramp a walker is on. A spiral's length is measured where a walker on it
// feels the steepest slope.
export function stairFlights(s,rise){
  const {width:w,run:R,cross:C}=sizes(s),shape=stairShape(s),n=stepCount(s);
  const flight=(steps,length,y0,y1)=>({steps,length,y0,y1,slopeDegrees:Math.atan2(y1-y0,length-rampLevel(length,y1-y0))*180/Math.PI,treadDepth:length/steps});
  if(isLadder(s))return [];
  if(shape==='straight')return [flight(n,R,0,rise)];
  if(shape==='spiral'){
    // The level end of its ramp (spiralRamp) leaves the rest to climb the rise.
    const length=SPIRAL_SWEEP*spiralWalk(s)*.9,climb=s.postRadius===undefined?length:length*(1-SPIRAL_LEVEL/n);
    return [{...flight(n,length,0,rise),slopeDegrees:Math.atan2(rise,climb)*180/Math.PI}];
  }
  const first=R-w,second=shape==='l'?C-w:first,n1=clamp(Math.round(n*first/(first+second)),1,n-1),y=rise*n1/n;
  return [flight(n1,first,0,y),flight(n-n1,second,y,rise)];
}

// The lines a handrail can follow, in the local plan and climbing order: one per
// side (a spiral: only the outside). Each part is a flight, on its slope, or a
// level edge of the landing; `out` is the side of the local plan it is on (-1 is
// left of the climb there); `last` is the one that arrives on the floor above.
export function stairRailLines(s,rise){
  if(isLadder(s))return [];
  const {width:w,run:R,cross:C,gap:g}=sizes(s),shape=stairShape(s),i=HANDRAIL_INSET,flights=stairFlights(s,rise),steps=s.style==='steps',left=stairSide(s)<0;
  const flight=(f,a,b,name,last)=>({name,...(steps?{steps:f.steps}:{}),last,points:[{...a,y:f.y0},{...b,y:f.y1}]}),p=(x,z)=>({x,z});
  // The local plan turns right, so its left is the outside of the turn.
  const outer=left?'right':'left',inner=left?'left':'right';
  // A platform's steps (stair-handrails.js): the rail starts at the nose of the
  // first step and reaches the deck at its edge, which is the last riser.
  if(s.nose)return [-1,1].map(q=>({side:q<0?'left':'right',out:q,parts:[{name:'flight',steps:s.steps,onNose:true,last:true,points:[{x:q*(w/2-i),y:s.nose,z:R/2},{x:q*(w/2-i),y:rise,z:-R/2}]}]}));
  if(shape==='straight')return [-1,1].map(q=>({side:q<0?'left':'right',out:q,parts:[flight(flights[0],p(q*(w/2-i),R/2),p(q*(w/2-i),-R/2),'flight',true)]}));
  if(shape==='spiral'){
    const n=stepCount(s),r=w/2,cut=Math.max(1,Math.ceil(SPIRAL_SWEEP/n/(Math.PI/12))),m=n*cut;
    return [{side:outer,out:-1,parts:[{name:'flight',curved:true,steps:n,last:true,points:Array.from({length:m+1},(_,k)=>{const a=SPIRAL_SWEEP*k/m;return {x:-r*Math.cos(a),y:rise*k/m,z:-r*Math.sin(a)};})}]}];
  }
  const [one,two]=flights,y=one.y1,z0=-R/2,edge=(...pts)=>pts.slice(1).map((b,k)=>({name:'landing',last:false,points:[{...pts[k],y},{...b,y}]}));
  const line=(which,a,b,corners,c,d)=>({side:which,out:which===outer?-1:1,parts:[flight(one,a,b,'first flight',false),...edge(b,...corners,c),flight(two,c,d,'second flight',true)]});
  if(shape==='l'){
    const x0=-C/2;
    return [line(outer,p(x0+i,R/2),p(x0+i,z0+w),[p(x0+i,z0+i)],p(x0+w,z0+i),p(C/2,z0+i)),line(inner,p(x0+w-i,R/2),p(x0+w-i,z0+w),[p(x0+w-i,z0+w-i)],p(x0+w,z0+w-i),p(C/2,z0+w-i))];
  }
  const X=w+g/2,k=g/2+i;
  return [line(outer,p(-X+i,R/2),p(-X+i,z0+w),[p(-X+i,z0+i),p(X-i,z0+i)],p(X-i,z0+w),p(X-i,R/2)),line(inner,p(-k,R/2),p(-k,z0+w),[p(-k,z0+w-i),p(k,z0+w-i)],p(k,z0+w),p(k,R/2))];
}

// A convex solid over plan points with a bottom and top height at each.
export function column(plan,bottom,top){
  const n=plan.length,at=(v,i)=>Array.isArray(v)?v[i]:v;
  const points=[...plan.map((p,i)=>({x:p.x,y:at(bottom,i),z:p.z})),...plan.map((p,i)=>({x:p.x,y:at(top,i),z:p.z}))];
  const faces=[plan.map((_,i)=>i),plan.map((_,i)=>n+i),...plan.map((_,i)=>{const j=(i+1)%n;return [i,j,n+j,n+i];})];
  return {points,faces};
}
const box=(x0,x1,z0,z1,y0,y1)=>column([{x:x0,z:z0},{x:x1,z:z0},{x:x1,z:z1},{x:x0,z:z1}],y0,y1);
// Turn each face so its cross product points out of the solid.
export function outward(solid){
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

// The ramp a spiral is walked on, in convex pieces: three rings per tread. The
// ramp is twisted and engines take the convex hull of a shape, so one hull per
// tread would carry the steep part beside the post across the walking line.
// Each piece also reaches a tread into both neighbours, a little below their
// surface: where pieces only meet, a body with a wide collision margin catches
// the hidden edge of the next one. Half of the last tread is level, so a body
// has left the slope before it touches the edge of the floor above. A spiral
// saved without a post keeps the plain pieces it always had.
function spiralRamp(s,rise,thickness,at){
  const {width:w}=sizes(s),post=spiralPost(s),outer=w/2,n=stepCount(s),step=SPIRAL_SWEEP/n,walk=spiralWalk(s);
  const plain=s.postRadius===undefined,height=i=>rise*Math.min(1,i/(n-(plain?0:SPIRAL_LEVEL))),rings=[post,Math.max(walk*.7,(post+walk*.9)/2),walk*.9,outer],pieces=[];
  for(let i=0;i<n;i++)for(let k=0;k<3;k++){
    if(plain){
      const h=rise/n,a=i*step,b=a+step,plan=[at(rings[k],a),at(rings[k+1],a),at(rings[k+1],b),at(rings[k],b)],tops=[h*i,h*i,h*(i+1),h*(i+1)];
      pieces.push({points:column(plan,tops.map(y=>y-thickness),tops).points,faces:[]});continue;
    }
    const points=[],put=(r,j,drop)=>{const p=at(r,j*step);points.push({x:p.x,y:height(j)-drop,z:p.z});};
    for(const r of [rings[k],rings[k+1]]){
      for(const j of i<n-1?[i,i+1]:[i,n-SPIRAL_LEVEL,n]){put(r,j,0);put(r,j,thickness);}
      if(i>0)put(r,i-1,SPIRAL_DIP);
      if(i<n-1)put(r,i+2,SPIRAL_DIP);
    }
    pieces.push({points,faces:[]});
  }
  return pieces;
}
// How high a spiral's post stands above its foot. It goes on past the floor
// above like a rail post, or a body would come to rest on its rim, unless
// another spiral stands on it (`above`: the stairs of that floor).
function spiralPostTop(s,rise,above=[]){
  if(s.postRadius===undefined)return rise-.01;
  const next=above.find(o=>o!==s&&stairShape(o)==='spiral'&&Math.hypot(o.x-s.x,o.z-s.z)<.01);
  return !next?rise+NEWEL_HEIGHT:spiralPost(next)>=spiralPost(s)?rise:rise-.01;
}
// Solids of a stair or ladder in its node's frame (turned by its direction's
// yaw): `visual`, `collision` (smooth ramps and flat landings; ramps are hulls
// of points, without faces) and, when blockBelow is on, the closed space
// beneath: `fill` is what is seen, up to the underside of every tread, riser or
// slab, touching them but never overlapping (an overlap flickers, a distance
// shows as a gap), and `blocker` is its smooth collision.
export function stairSolids(s,rise,thickness,above=[]){
  const {width:w,run:R,cross:C,gap:g}=sizes(s),shape=stairShape(s),steps=s.style==='steps',fill=s.blockBelow!==false&&!isLadder(s);
  const visual=[],collision=[],blocker=[],filled=[],n=stepCount(s),h=rise/n,clearance=Math.max(.035,thickness*.65);
  const board=Math.max(.035,Math.min(.08,h*.28)),riser=depth=>Math.max(.025,Math.min(.055,depth*.18));
  if(isLadder(s)){
    const x=ladderWidth(w)/2,z=-R/2+LADDER_INSET,rungs=Math.max(2,Math.round(rise/RUNG_SPACING));
    for(const q of [-1,1])visual.push(box(q*x-(q>0?.05:0),q*x+(q>0?0:.05),z,z+LADDER_DEPTH,0,rise));
    for(let i=1;i<=rungs;i++)visual.push(box(-x+.05,x-.05,z+.008,z+LADDER_DEPTH-.008,rise*i/rungs-.034,rise*i/rungs));
    collision.push(box(-x,x,z,z+LADDER_DEPTH,0,rise));
  }else if(shape==='spiral'){
    const post=spiralPost(s),outer=w/2,step=SPIRAL_SWEEP/n,at=(r,a)=>({x:-r*Math.cos(a),z:-r*Math.sin(a)});
    const back=riser(step*outer)/outer,behind=a=>at(outer*Math.cos(step/4)/Math.cos(back-step/4),a+back); // On the tread's straight outer edge.
    for(let i=0;i<n;i++){
      const a=i*step,b=a+step,mid=(a+b)/2,plan=[at(post,a),at(outer,a),at(outer,mid),at(outer,b),at(post,b)],top=h*(i+1),slope=drop=>[h*i,h*i,h*(i+.5),top,top].map(y=>Math.max(0,y-drop));
      visual.push(column(plan,top-board,top));
      visual.push(column([at(post,a),at(outer,a),behind(a),at(post,a+back)],Math.max(0,top-h-board),top-board));
      if(fill)filled.push(column([at(post,a+back),behind(a),at(outer,mid),at(outer,b),...(i<n-1?[behind(b),at(post,b+back)]:[at(post,b)])],0,top-board));
      if(fill)for(const k of [[0,1,3],[0,3,4]])blocker.push(column(k.map(j=>plan[j]),0,k.map(j=>slope(clearance)[j])));
    }
    const sides=post>.15?20:8,pole=column(Array.from({length:sides},(_,i)=>at(post/Math.cos(Math.PI/sides),(i+.5)*2*Math.PI/sides)),0,spiralPostTop(s,rise,above));
    visual.push(pole);collision.push(...spiralRamp(s,rise,thickness,at),pole);
  }else{
    const [one,two]=stairFlights(s,rise);
    const flight=({x,z},dir,f)=>{
      const across={x:-dir.z,z:dir.x},pt=(u,d)=>({x:x+across.x*u+dir.x*d,z:z+across.z*u+dir.z*d}),plan=(d0,d1)=>[pt(-w/2,d0),pt(w/2,d0),pt(w/2,d1),pt(-w/2,d1)];
      const L=f.length,lift=f.y1-f.y0,t=thickness*Math.hypot(L,lift)/L,slab=column(plan(0,L),[f.y0-t,f.y0-t,f.y1-t,f.y1-t],[f.y0,f.y0,f.y1,f.y1]);
      collision.push({points:rampCollision(plan,L,f.y0,f.y1,t),faces:[]});
      if(!steps)visual.push(slab);
      else for(let i=0;i<f.steps;i++){
        const depth=L/f.steps,top=f.y0+lift*(i+1)/f.steps;
        // The riser stands at the front of its tread and reaches down behind the one before.
        visual.push(column(plan(i*depth,(i+1)*depth),top-board,top),column(plan(i*depth,i*depth+riser(depth)),Math.max(0,top-lift/f.steps-board),top-board));
        if(fill)filled.push(column(plan(i*depth+riser(depth),Math.min(L,(i+1)*depth+riser(depth))),0,top-board));
      }
      if(fill&&steps&&f.y0-board>.001)filled.push(column(plan(0,riser(L/f.steps)),0,f.y0-board));
      if(fill&&!steps&&f.y1-t>.001){const from=Math.max(0,(t-f.y0)*L/lift),low=Math.max(0,f.y0-t);filled.push(column(plan(from,L),0,[low,low,f.y1-t,f.y1-t]));}
      if(fill){const lo=Math.max(0,f.y0-clearance),hi=Math.max(.05,f.y1-clearance);blocker.push(column(plan(0,L),0,[lo,lo,hi,hi]));}
    };
    const landing=(x0,x1,z0,z1,y)=>{const slab=box(x0,x1,z0,z1,y-thickness,y);visual.push(slab);collision.push(slab);if(fill&&y-thickness>.01){const under=box(x0,x1,z0,z1,0,y-thickness);blocker.push(under);filled.push(under);}};
    const z0=-R/2;
    if(shape==='straight')flight({x:0,z:R/2},{x:0,z:-1},one);
    else if(shape==='l'){
      const x0=-C/2;
      flight({x:x0+w/2,z:R/2},{x:0,z:-1},one);landing(x0,x0+w,z0,z0+w,one.y1);flight({x:x0+w,z:z0+w/2},{x:1,z:0},two);
    }else{
      const c=(w+g)/2;
      flight({x:-c,z:R/2},{x:0,z:-1},one);landing(-w-g/2,w+g/2,z0,z0+w,one.y1);flight({x:c,z:z0+w},{x:0,z:1},two);
    }
  }
  const q=stairSide(s),finish=list=>list.map(solid=>outward({points:solid.points.map(p=>({x:q*p.x,y:p.y,z:p.z})),faces:solid.faces}));
  return {visual:finish(visual),collision:finish(collision),blocker:finish(blocker),fill:finish(filled)};
}
// Where a climber stands at the foot of a ladder and after stepping off, in
// the ladder node's frame (it faces -Z).
export function ladderClimb(s,rise){
  const {run}=sizes(s),z=-run/2;
  return {bottom:{x:0,y:0,z:z+LADDER_INSET+LADDER_DEPTH+CLIMB_STANDOFF},top:{x:0,y:rise,z:z-CLIMB_STANDOFF}};
}
// The ends of one side's line, in the world.
export function stairRailSide(s,which){const {parts}=stairRailLines(s,1).find(l=>l.side===which);return {a:place(s,parts[0].points[0]),b:place(s,parts.at(-1).points.at(-1))};}
// The handrail lines of the plan symbol, before walls close any of them.
export const stairRailPlan=s=>s.handrail?stairRailLines(s,1).filter(l=>!['left','right'].includes(s.handrail.sides)||l.side===s.handrail.sides).map(l=>[l.parts[0].points[0],...l.parts.flatMap(q=>q.points.slice(1))].map(q=>place(s,q))):[];
// Lines of the plan symbol: tread edges, and the walking line from the
// entrance to the arrival.
export function stairPlanLines(s,radius=0){
  const {width:w,run:R,cross:C,gap:g}=sizes(s),shape=stairShape(s),p=(x,z)=>({x,z}),treads=[];let path;
  if(isLadder(s)){
    const x=ladderWidth(w)/2,z=-R/2+LADDER_INSET;treads.push([p(-x,z),p(x,z)],[p(-x,z+LADDER_DEPTH),p(x,z+LADDER_DEPTH)]);path=[p(0,R/2),p(0,-R/2)];
  }else if(shape==='spiral'){
    const n=stepCount(s),post=spiralPost(s),at=(r,k)=>p(-r*Math.cos(SPIRAL_SWEEP*k),-r*Math.sin(SPIRAL_SWEEP*k)),h=w/2;
    for(let i=0;i<=n;i++)treads.push([at(post,i/n),at(h,i/n)]);
    for(let i=0;i<n;i++)treads.push([at(h,i/n),at(h,(i+1)/n)]);
    path=Array.from({length:19},(_,i)=>at(spiralWalk(s,radius),i/18));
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
