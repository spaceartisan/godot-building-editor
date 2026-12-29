import { platformStepBoxes, wallHeightFor, wallLength } from './model.js';
import { PICKET_SPACING, column, fillHandrail, isLadder, outward, stairLocal, stairRailLines, stairRailSide, stairSide } from './stair-layouts.js';

// Handrails on a stair's flights and landings (stair.handrail). They follow the
// slope, go round the landings of L and U stairs and round the outside of a
// spiral, in the railing styles. The exporter, previews and inspect share this.
// The rail stands `height` above the slope line of the flight, so at the top it
// is level with a guard of the same height on the floor above, and it is joined
// to that guard's end when one stands beside it. With wallRail, a side closed by
// a wall gets a slim rail on brackets instead. Platform steps are railed the same
// way (steps.handrail), up to the railing of their deck.
const RAIL_WIDTH=.08, RAIL_THICK=.06, POST=.08, BAY=1.4, JOIN=.2;
// A wall rail: a round bar this far from the wall's face to its middle, on brackets.
const WALL_GAP=.065, BAR=.022, BRACKETS=1.2, FRAME=.14; // FRAME: kept clear beside a door
const wrap=v=>Math.hypot(v.x,v.z)||1;

// Merge intervals; what is left of some after cutting others out.
const merge=list=>list.filter(([a,b])=>b-a>1e-6).sort((p,q)=>p[0]-q[0]).reduce((out,[a,b])=>{const l=out.at(-1);if(l&&a<=l[1]+1e-6)l[1]=Math.max(l[1],b);else out.push([a,b]);return out;},[]);
const cut=(list,holes)=>holes.reduce((left,[a,b])=>left.flatMap(([p,q])=>b<=p||a>=q?[[p,q]]:[[p,Math.min(q,a)],[Math.max(p,b),q]].filter(([m,n])=>n-m>1e-6)),list);
// Walls along a line from a to b (local plan), close enough to touch the flight:
// where along it they run, and how far their centre lies outside it.
function wallsAlong(view,stair,a,b,out){
  const len=wrap({x:b.x-a.x,z:b.z-a.z}),d={x:(b.x-a.x)/len,z:(b.z-a.z)/len},n={x:-out*d.z,z:out*d.x},half=(Number(view?.wallThickness)||.18)/2;
  return {len,half,walls:(view?.walls||[]).flatMap(w=>{
    const wl=wallLength(w);if(wl<1e-6)return [];
    const p=stairLocal(stair,w.a),q=stairLocal(stair,w.b),t=v=>(v.x-a.x)*d.x+(v.z-a.z)*d.z,off=(p.x-a.x)*n.x+(p.z-a.z)*n.z;
    if(Math.abs((q.x-p.x)*d.z-(q.z-p.z)*d.x)/wl>1e-3||Math.abs(off)>half+.3)return [];
    const lo=Math.max(0,Math.min(t(p),t(q))),hi=Math.min(len,Math.max(t(p),t(q)));if(hi-lo<=1e-6)return [];
    const doors=(view.openings||[]).filter(o=>o.type==='door'&&o.wallId===w.id).map(o=>{const c=t(p)+(t(q)-t(p))*o.t,r=(Number(o.width)||0)/2+FRAME;return [c-r,c+r,Number(o.height)||0];});
    return [{off,lo,hi,doors,top:wallHeightFor(view,w),shaped:!!w.wallTypeId}];
  })};
}
// A side is closed by walls that run along 80% of it and stand as high as the
// rail (or are full height).
function closing(view,stair,a,b,out,lift){
  const {len,half,walls}=wallsAlong(view,stair,a,b,out),tall=walls.filter(w=>w.top>=view.wallHeight-1e-6||w.top>=Math.max(a.y,b.y)+lift+stair.handrail.height*.9);
  return merge(tall.map(w=>[w.lo,w.hi])).reduce((sum,[p,q])=>sum+q-p,0)>=.8*len?{half,walls:tall}:null;
}
// The stretches of a line where a rail can be screwed to its wall: not across a
// door, and above the wall's top only where the floor above has a wall there too.
// null: the wall is shaped, so it has no upright face to screw to.
function wallStretches(view,stair,part,found,out,upper,lift){
  const a=part.points[0],b=part.points.at(-1),{len}=wallsAlong(view,stair,a,b,out),off=Math.min(...found.walls.map(w=>w.off)),front=found.walls.filter(w=>Math.abs(w.off-off)<1e-3);
  if(front.some(w=>w.shaped))return null;
  const slope=(b.y-a.y)/len,start=a.y+lift+stair.handrail.height,above=upper?merge(wallsAlong(upper,stair,a,b,out).walls.filter(w=>Math.abs(w.off-off)<.02&&!w.shaped).flatMap(w=>cut([[w.lo,w.hi]],w.doors))):[];
  // Where the rail reaches a height.
  const at=y=>slope>1e-9?Math.max(0,Math.min(len,(y-start)/slope)):start<y?len:0;
  const spans=front.flatMap(w=>{
    const over=at(w.top-.05),own=cut([[w.lo,Math.min(w.hi,over)]].filter(([p,q])=>q>p),w.doors.map(([p,q,h])=>[p,Math.min(q,at(h+.1))]).filter(([p,q])=>q>p));
    for(const [p,q] of above){const lo=Math.max(p,over,w.lo),hi=Math.min(q,w.hi);if(hi>lo)own.push([lo,hi]);}
    return own;
  });
  return {shift:off-found.half-WALL_GAP,spans:merge(spans).filter(([p,q])=>q-p>=.3)};
}
// The lines to rail, split where a wall closes the side. runs: rails on posts;
// wallRuns: rails on a wall, as points on the rail's line with the way to the
// wall; skipped: what was left out and why.
export function handrailRuns(view,stair,rise,upper=null){
  const rail=stair.handrail;if(!rail||isLadder(stair))return {runs:[],wallRuns:[],skipped:[]};
  const runs=[],wallRuns=[],skipped=[],lift=Number(stair.lift)||0;
  for(const line of stairRailLines(stair,rise)){
    if(['left','right'].includes(rail.sides)&&rail.sides!==line.side)continue;
    let run=[],wall=null;const close=()=>{if(run.length)runs.push({side:line.side,parts:run});run=[];};
    const closeWall=()=>{if(wall)wallRuns.push(wall);wall=null;};
    for(const part of line.parts){
      const a=part.points[0],b=part.points.at(-1),len=wrap({x:b.x-a.x,z:b.z-a.z}),short=part.name==='landing'&&len<=.3;
      const found=!part.curved&&!short&&(rail.sides==='auto'||rail.wallRail)?closing(view,stair,a,b,line.out,lift):null;
      if(!found){closeWall();run.push(part);continue;}
      close();
      const rails=rail.wallRail?wallStretches(view,stair,part,found,line.out,upper,lift):null;
      if(!rails?.spans.length){closeWall();skipped.push({side:line.side,part:part.name,by:rail.wallRail&&!rails?'shaped wall':'wall'});continue;}
      const d={x:(b.x-a.x)/len,z:(b.z-a.z)/len},n={x:-line.out*d.z,z:line.out*d.x},shift=rails.shift,at=u=>({x:a.x+d.x*u+n.x*shift,y:a.y+(b.y-a.y)*u/len,z:a.z+d.z*u+n.z*shift});
      rails.spans.forEach(([p,q],i)=>{
        // Goes on round a corner, or along the same wall, from the part before.
        const last=wall?.legs.at(-1),turn=last?last.d.x*d.x+last.d.z*d.z:-1,corner=Math.abs(turn)<1e-6;
        if(i||p>1e-6||!wall?.open||!(corner||(turn>.999&&Math.abs(last.shift-shift)<1e-3))){closeWall();wall={side:line.side,points:[at(p)],legs:[]};}
        else if(corner){const c=wall.points.at(-1);last.to=wall.points[wall.points.length-1]={x:c.x+n.x*shift,y:c.y,z:c.z+n.z*shift};}
        const from=wall.points.at(-1),to=at(q);wall.points.push(to);wall.legs.push({part:part.name,from,to,d,n,shift});wall.open=q>=len-1e-6;
      });
    }
    // The short ends of a landing edge whose flights are all closed hold nothing up.
    if(run.length&&run.every(p=>p.name==='landing'&&wrap({x:p.points[1].x-p.points[0].x,z:p.points[1].z-p.points[0].z})<=.3))run=[];
    close();closeWall();
  }
  return {runs,wallRuns,skipped};
}

// A part's geometry along its length u.
function track(part){
  const pts=part.points,seg=pts.slice(1).map((b,i)=>({a:pts[i],b,len:wrap({x:b.x-pts[i].x,z:b.z-pts[i].z})}));
  let sum=0;for(const s of seg){s.from=sum;sum+=s.len;}
  const at=u=>{
    const s=seg.find(q=>u<=q.from+q.len+1e-9)||seg.at(-1),t=(u-s.from)/s.len;
    return {x:s.a.x+(s.b.x-s.a.x)*t,y:s.a.y+(s.b.y-s.a.y)*t,z:s.a.z+(s.b.z-s.a.z)*t,dx:(s.b.x-s.a.x)/s.len,dz:(s.b.z-s.a.z)/s.len,slope:(s.b.y-s.a.y)/s.len};
  };
  const lift=pts.at(-1).y-pts[0].y,depth=part.steps?sum/part.steps:0,nose=part.steps?lift/part.steps:0;
  // What a post at u stands on: the tread, or the ramp or landing.
  const foot=u=>part.steps?pts[0].y+nose*(Math.min(part.steps-1,Math.floor(u/depth+1e-6))+(part.onNose?0:1))-.01:at(u).y-Math.abs(at(u).slope)*POST/2-.005;
  return {seg,length:sum,at,foot,depth,nose:part.onNose?0:nose,drop:part.onNose?nose:0,steps:part.steps||0,curved:!!part.curved,level:Math.abs(lift)<1e-9};
}
// An upright on the rail line, turned along it.
function upright(p,width,depth,y0,y1){
  const u={x:p.dx*depth/2,z:p.dz*depth/2},v={x:-p.dz*width/2,z:p.dx*width/2},c=(a,b)=>({x:p.x+a*u.x+b*v.x,z:p.z+a*u.z+b*v.z});
  return column([c(-1,-1),c(1,-1),c(1,1),c(-1,1)],y0,y1);
}
// Solid beams along points (mitred where they bend gently), between two
// heights above each point, thickened on a slope so they look the same (a panel
// is as high as it says, measured upright).
function beams(points,width,center,thick,panel=false){
  const dirs=points.slice(1).map((b,i)=>{const a=points[i],l=wrap({x:b.x-a.x,z:b.z-a.z});return {x:(b.x-a.x)/l,z:(b.z-a.z)/l,l,slope:(b.y-a.y)/l};});
  const across=(i,j)=>{ // offset at point i of segment j
    const d=dirs[j],o=dirs[i===j?j-1:j+1];
    if(!o||o.x*d.x+o.z*d.z<.7)return {x:-d.z,z:d.x};
    const n={x:-d.z-o.z,z:d.x+o.x},l=n.x*-d.z+n.z*d.x;return {x:n.x/l,z:n.z/l};
  };
  return dirs.map((d,j)=>{
    const a=points[j],b=points[j+1],m=across(j,j),n=across(j+1,j),w=width/2,t=thick*(panel?1:Math.hypot(1,d.slope))/2,ys=(s)=>[a,a,b,b].map(p=>p.y+center+s*t);
    return column([{x:a.x-m.x*w,z:a.z-m.z*w},{x:a.x+m.x*w,z:a.z+m.z*w},{x:b.x+n.x*w,z:b.z+n.z*w},{x:b.x-n.x*w,z:b.z-n.z*w}],ys(-1),ys(1));
  });
}
// What fills the glass, solid and cable styles between the posts, along points
// that the rail stands H above. nose: how far steps stand above that line; drop:
// how far below it a solid panel goes to meet them. Railings use it too.
export const TOP_RAIL_EXTRA=.01;
const GLASS=.012, SOLID=.05, CABLE=.01, CABLE_GAP=.1;
export function railingInfill(points,H,style,{nose=0,drop=0}={}){
  const panel=(low,high,width)=>beams(points,width,(low+high)/2,high-low,true);
  if(style==='glass')return {visual:[],glass:panel(nose+(nose?.05:.08),H-RAIL_THICK/2,GLASS)};
  if(style==='solid')return {visual:panel(-drop,H-RAIL_THICK/2,SOLID),glass:[]};
  const visual=[];if(style==='cable')for(let y=H-CABLE_GAP;y>=nose+.05-1e-9;y-=CABLE_GAP)visual.push(...beams(points,CABLE,y,CABLE));
  return {visual,glass:[]};
}
// Where the top of a run meets a guard on the floor above (its railings).
function guardEnd(stair,end,upperRailings){
  let best=null;
  for(const r of upperRailings||[]){
    if(Number(r.elevation)||wallLength(r)<=.15)continue;
    for(const [p,o] of [[r.a,r.b],[r.b,r.a]]){
      const q=stairLocal(stair,p),away=stairLocal(stair,o),gap=Math.hypot(q.x-end.x,q.z-end.z);
      if(gap<=JOIN&&(!best||gap<best.gap))best={...q,gap,height:Number(r.height)||1,style:r.style||'two_rail',dx:(away.x-q.x)/wallLength(r),dz:(away.z-q.z)/wallLength(r)};
    }
  }
  return best;
}
// A round bar along points, mitred at every bend, with upright ends.
function bar(points,radius){
  const dirs=points.slice(1).map((b,i)=>{const a=points[i],l=wrap({x:b.x-a.x,z:b.z-a.z});return {x:(b.x-a.x)/l,z:(b.z-a.z)/l,slope:(b.y-a.y)/l};}),sides=8,all=Array.from({length:sides},(_,k)=>k);
  const ring=(p,d,o)=>{
    let m={x:-d.z,z:d.x};if(o){const n={x:-d.z-o.z,z:d.x+o.x},l=n.x*-d.z+n.z*d.x;if(l>.3)m={x:n.x/l,z:n.z/l};}
    return all.map(k=>{const q=(k+.5)*2*Math.PI/sides,c=Math.cos(q)*radius,h=Math.sin(q)*radius*Math.hypot(1,d.slope);return {x:p.x+m.x*c,y:p.y+h,z:p.z+m.z*c};});
  };
  return dirs.map((d,i)=>({points:[...ring(points[i],d,dirs[i-1]),...ring(points[i+1],d,dirs[i+1])],faces:[all,all.map(k=>k+sides),...all.map(k=>[k,(k+1)%sides,(k+1)%sides+sides,k+sides])]}));
}
// A rail on a wall: the bar, turned into the wall at both ends, and brackets.
function wallRail({points,legs},H,top,visual){
  const raised=points.map(p=>({...p,y:p.y+H})),end=(p,{n})=>top.push(...bar([p,{x:p.x+n.x*WALL_GAP,y:p.y,z:p.z+n.z*WALL_GAP}],BAR));
  top.push(...bar(raised,BAR));end(raised[0],legs[0]);end(raised.at(-1),legs.at(-1));
  for(const {from,to,d,n} of legs){
    const len=wrap({x:to.x-from.x,z:to.z-from.z}),inset=Math.min(.25,len/4),count=Math.max(2,Math.ceil((len-2*inset)/BRACKETS)+1);
    for(let i=0;i<count;i++){
      const u=inset+(len-2*inset)*i/(count-1),p={x:from.x+d.x*u,y:from.y+(to.y-from.y)*u/len+H,z:from.z+d.z*u},w=k=>({x:p.x+n.x*k,y:p.y-.075,z:p.z+n.z*k,dx:d.x,dz:d.z});
      visual.push(...beams([w(WALL_GAP),{...p,y:p.y-BAR*.6}],.016,0,.012),upright(w(WALL_GAP-.004),.008,.05,p.y-.12,p.y-.03));
    }
  }
}
// Solids in the stair node's frame: `visual`, `top` (the top rail, when it has a
// surface of its own), `glass`, and `collision` as upright panels
// under the rails on posts, or null when the stair has no handrail to build. A
// rail on a wall has no collision: the wall holds the walker. `upper` is the
// floor above ({walls, openings, railings}).
const onView=(view,upper)=>upper&&{...upper,wallThickness:view.wallThickness,wallHeight:view.wallHeight};
export function handrailSolids(view,stair,rise,upper=null){
  const {runs,wallRuns}=handrailRuns(view,stair,rise,onView(view,upper));if(!runs.length&&!wallRuns.length)return null;
  const {height:H,style,picketSpacing=PICKET_SPACING,topRailSurface}=stair.handrail,visual=[],top=topRailSurface?[]:visual,glass=[],collision=[];
  // On its own surface the top rail is a little wider, so its sides are not flush with the posts'.
  const railWidth=RAIL_WIDTH+(topRailSurface?TOP_RAIL_EXTRA:0);
  for(const run of wallRuns)wallRail(run,H,top,visual);
  const fill=(points,options)=>{const f=railingInfill(points,H,style,options);visual.push(...f.visual);glass.push(...f.glass);};
  for(const {parts} of runs){
    const tracks=parts.map(track),posts=[];
    const post=(p,y0,y1)=>{if(posts.some(q=>Math.hypot(q.x-p.x,q.z-p.z)<.15&&Math.abs(q.y-p.y)<.5))return;posts.push(p);visual.push(upright(p,POST,POST,y0,y1));};
    const last=tracks.at(-1),end=parts.at(-1).points.at(-1),arrives=Math.abs(end.y-rise)<1e-6&&parts.at(-1).last;
    const guard=arrives?guardEnd(stair,end,upper?.railings):null;
    // Corners of a landing first, then the ends, then the bays between.
    tracks.forEach((t,i)=>{const n=tracks[i+1];if(!n)return;const a=t.at(t.length),b=n.at(0);if(a.dx*b.dx+a.dz*b.dz<.7)post({...b,x:a.x,z:a.z},a.y-.005,a.y+H);});
    const first=tracks[0];post(first.at(Math.min(.04,first.length/2)),first.foot(.04),first.at(.04).y+H);
    if(!(guard&&guard.gap<.07)){const u=last.length-.04;post(last.at(u),last.foot(u),last.at(u).y+H);}
    tracks.forEach((t,i)=>{const n=tracks[i+1];if(n&&t.level!==n.level){const on=t.level?t:n,u=t.level?Math.max(0,t.length-.04):Math.min(.04,n.length);post(on.at(u),on.foot(u),on.at(u).y+H);}});
    for(const t of tracks){
      // Posts, on the middle of a tread. Between two neighbours: a bay.
      const bays=Math.max(1,Math.ceil(t.length/BAY-1e-6)),us=[];
      for(let k=1;k<bays;k++){let u=t.length*k/bays;if(t.steps)u=(Math.floor(u/t.depth)+.5)*t.depth;us.push(u);post(t.at(u),t.foot(u),t.at(u).y+H);}
      if(style==='picket'){
        const spots=[];
        if(t.steps)for(let i=0;i<t.steps;i++){const m=Math.max(1,Math.ceil(t.depth/picketSpacing-1e-6));for(let j=0;j<m;j++)spots.push((i+(j+.5)/m)*t.depth);}
        else{const m=Math.max(1,Math.ceil(t.length/picketSpacing));for(let j=1;j<m;j++)spots.push(t.length*j/m);}
        for(const u of spots){const p=t.at(u);if(!posts.some(q=>Math.hypot(q.x-p.x,q.z-p.z)<.09))visual.push(upright(p,.04,.035,t.steps?t.foot(u):p.y+H*.18,p.y+H-.02));}
      }
      // A bottom rail clears the noses of the steps, which stand above the slope.
      const low=Math.max(H*.2,t.nose+.05),points=t.seg.flatMap((s,i)=>i?[s.b]:[s.a,s.b]);
      top.push(...beams(points,railWidth,H,RAIL_THICK));fill(points,t);
      if(style==='two_rail')visual.push(...beams(points,RAIL_WIDTH,H*.55,RAIL_THICK));
      if(style==='picket'&&!t.steps)visual.push(...beams(points,RAIL_WIDTH*.8,H*.18,.055));
      if(style==='cross_brace'){
        const stops=[0,...us,t.length];
        for(let i=0;i+1<stops.length;i++){const a=t.at(stops[i]),b=t.at(stops[i+1]);if(stops[i+1]-stops[i]<.3)continue;for(const [p,q] of [[low,H*.78],[H*.78,low]])visual.push(...beams([{...a,y:a.y+p},{...b,y:b.y+q}],.055,0,.055));}
      }
      // Round a spiral the panels stand outside the treads, which are narrow enough.
      const grow=t.curved?1+.025/Math.hypot(t.seg[0].a.x,t.seg[0].a.z):1,out=p=>({x:p.x*grow,y:p.y,z:p.z*grow});
      for(const s of t.seg)collision.push(...beams([out(s.a),out(s.b)],t.curved?RAIL_WIDTH/2:RAIL_WIDTH,(H+RAIL_THICK/2-.02)/2,(H+RAIL_THICK/2+.02)/Math.hypot(1,(s.b.y-s.a.y)/s.len)));
    }
    if(guard){
      // A guard running past sideways is met at its face, one in line at its end.
      const to={x:guard.x-end.x,z:guard.z-end.z},l=wrap(to),d={x:to.x/l,z:to.z/l},cut=Math.abs(d.x*guard.dx+d.z*guard.dz)<.7?RAIL_WIDTH/2:0,from={x:end.x-(last.at(last.length).dx||0)*RAIL_WIDTH/2,y:rise,z:end.z-(last.at(last.length).dz||0)*RAIL_WIDTH/2};
      const along={x:last.at(last.length).dx,z:last.at(last.length).dz},shift=Math.abs(d.x*along.x+d.z*along.z)<.7;
      const a=shift?from:{x:end.x,y:rise,z:end.z},reach=l-cut,b={x:a.x+d.x*reach,y:rise,z:a.z+d.z*reach};
      if(reach>.01){
        if(Math.abs(guard.height-H)<.02)top.push(...beams([a,b],railWidth,H,RAIL_THICK));
        if(style==='two_rail'&&guard.style==='two_rail'&&Math.abs(guard.height-H)<.02)visual.push(...beams([a,b],RAIL_WIDTH,H*.55,RAIL_THICK));
        if(guard.style===style&&Math.abs(guard.height-H)<.02)fill([a,b]);
        const high=Math.min(H,guard.height);collision.push(...beams([a,b],RAIL_WIDTH,high/2,high));
      }
    }
  }
  const q=stairSide(stair),finish=list=>list.map(solid=>outward({points:solid.points.map(p=>({x:q*p.x,y:p.y,z:p.z})),faces:solid.faces}));
  return {visual:finish(visual),top:topRailSurface?finish(top):[],glass:finish(glass),collision:finish(collision)};
}
// For inspect: what the handrail came to.
export function handrailReport(view,stair,rise,upper=null){
  if(!stair.handrail)return null;
  const {runs,wallRuns,skipped}=handrailRuns(view,stair,rise,onView(view,upper)),railed=[...new Set(runs.map(r=>r.side))];
  return {...stair.handrail,railedSides:railed,...(stair.handrail.wallRail?{wallRails:wallRuns.flatMap(r=>r.legs.map(l=>({side:r.side,part:l.part})))}:{}),skipped};
}

// A platform's steps as a small stair that climbs to the deck's edge, so that
// steps.handrail is built by the same code. base is the height it stands at; the
// deck's railings at its height stand in for a guard.
const CLIMB={minX:'east',maxX:'west',minZ:'south',maxZ:'north'};
export function platformStepStair(plat,railings=[]){
  const boxes=plat?.steps?.handrail?platformStepBoxes(plat):[];if(!boxes.length)return null;
  const base=Number(plat.steps.base)||0,height=Number(plat.height)||0,span=axis=>[Math.min(...boxes.map(b=>b.pos[axis]-b.size[axis]/2)),Math.max(...boxes.map(b=>b.pos[axis]+b.size[axis]/2))],[x0,x1]=span('x'),[z0,z1]=span('z'),alongX=!plat.steps.edge.endsWith('X');
  const stair={x:(x0+x1)/2,z:(z0+z1)/2,direction:CLIMB[plat.steps.edge],width:alongX?x1-x0:z1-z0,run:alongX?z1-z0:x1-x0,style:'steps',steps:boxes.length,nose:(height-base)/(boxes.length+1),lift:base,handrail:fillHandrail(plat.steps.handrail)};
  return {stair,base,rise:height-base,upper:{railings:railings.filter(r=>Math.abs((Number(r.elevation)||0)-height)<.02).map(r=>({...r,elevation:0}))}};
}
export function platformStepRails(view,plat){
  const steps=platformStepStair(plat,view.railings);if(!steps)return null;
  const solids=handrailSolids(view,steps.stair,steps.rise,steps.upper);return solids&&{...steps,solids};
}
// The railed sides of a platform's steps as plain railings, for the route check.
export function platformStepBarriers(view,plat){
  const steps=platformStepStair(plat,view.railings);if(!steps)return [];
  const {stair,rise,base}=steps;
  return handrailRuns(view,stair,rise).runs.map(({side})=>({...stairRailSide(stair,side),elevation:base,height:rise+stair.handrail.height}));
}
