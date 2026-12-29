import { wallHeightFor, wallLength } from './model.js';
import { column, isLadder, outward, stairLocal, stairRailLines, stairSide } from './stair-layouts.js';

// Handrails on a stair's flights and landings (stair.handrail). They follow the
// slope, go round the landings of L and U stairs and round the outside of a
// spiral, in the railing styles. The exporter, previews and inspect share this.
// The rail stands `height` above the slope line of the flight, so at the top it
// is level with a guard of the same height on the floor above, and it is joined
// to that guard's end when one stands beside it.
const RAIL_WIDTH=.08, RAIL_THICK=.06, POST=.08, BAY=1.4, PICKET_GAP=.28, JOIN=.2;
const wrap=v=>Math.hypot(v.x,v.z)||1;

// A side is closed by a wall when one runs along 80% of it, close enough to
// touch the flight, and stands as high as the rail (or is full height).
function wallBeside(view,stair,a,b,thickness){
  const len=wrap({x:b.x-a.x,z:b.z-a.z}),d={x:(b.x-a.x)/len,z:(b.z-a.z)/len};
  return (view.walls||[]).some(w=>{
    if(wallLength(w)<1e-6)return false;
    const p=stairLocal(stair,w.a),q=stairLocal(stair,w.b),wl=wallLength(w);
    if(Math.abs((q.x-p.x)*d.z-(q.z-p.z)*d.x)/wl>1e-3)return false;
    if(Math.abs((p.x-a.x)*d.z-(p.z-a.z)*d.x)>thickness/2+.3)return false;
    const t=v=>(v.x-a.x)*d.x+(v.z-a.z)*d.z,lo=Math.max(0,Math.min(t(p),t(q))),hi=Math.min(len,Math.max(t(p),t(q)));
    const tall=wallHeightFor(view,w);
    return hi-lo>=.8*len&&(tall>=view.wallHeight-1e-6||tall>=Math.max(a.y,b.y)+stair.handrail.height*.9);
  });
}
// The lines to rail, split where a wall closes the side. sides: which are
// railed; skipped: what automatic left out and why.
export function handrailRuns(view,stair,rise){
  const rail=stair.handrail;if(!rail||isLadder(stair))return {runs:[],skipped:[]};
  const runs=[],skipped=[];
  for(const line of stairRailLines(stair,rise)){
    if(['left','right'].includes(rail.sides)&&rail.sides!==line.side)continue;
    let run=[];const close=()=>{if(run.length)runs.push({side:line.side,parts:run});run=[];};
    for(const part of line.parts){
      const a=part.points[0],b=part.points.at(-1);
      if(rail.sides==='auto'&&!part.curved&&wrap({x:b.x-a.x,z:b.z-a.z})>.3&&wallBeside(view,stair,a,b,Number(view.wallThickness)||.18)){
        close();skipped.push({side:line.side,part:part.name,by:'wall'});
      }else run.push(part);
    }
    // The short ends of a landing edge whose flights are all closed hold nothing up.
    if(run.length&&run.every(p=>p.points.length===2&&wrap({x:p.points[1].x-p.points[0].x,z:p.points[1].z-p.points[0].z})<=.3))run=[];
    close();
  }
  return {runs,skipped};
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
  const foot=u=>part.steps?pts[0].y+nose*Math.min(part.steps,Math.floor(u/depth+1e-6)+1)-.01:at(u).y-Math.abs(at(u).slope)*POST/2-.005;
  return {seg,length:sum,at,foot,depth,nose,steps:part.steps||0,curved:!!part.curved,level:Math.abs(lift)<1e-9};
}
// An upright on the rail line, turned along it.
function upright(p,width,depth,y0,y1){
  const u={x:p.dx*depth/2,z:p.dz*depth/2},v={x:-p.dz*width/2,z:p.dx*width/2},c=(a,b)=>({x:p.x+a*u.x+b*v.x,z:p.z+a*u.z+b*v.z});
  return column([c(-1,-1),c(1,-1),c(1,1),c(-1,1)],y0,y1);
}
// Solid beams along points (mitred where they bend gently), between two
// heights above each point, thickened on a slope so they look the same.
function beams(points,width,center,thick){
  const dirs=points.slice(1).map((b,i)=>{const a=points[i],l=wrap({x:b.x-a.x,z:b.z-a.z});return {x:(b.x-a.x)/l,z:(b.z-a.z)/l,l,slope:(b.y-a.y)/l};});
  const across=(i,j)=>{ // offset at point i of segment j
    const d=dirs[j],o=dirs[i===j?j-1:j+1];
    if(!o||o.x*d.x+o.z*d.z<.7)return {x:-d.z,z:d.x};
    const n={x:-d.z-o.z,z:d.x+o.x},l=n.x*-d.z+n.z*d.x;return {x:n.x/l,z:n.z/l};
  };
  return dirs.map((d,j)=>{
    const a=points[j],b=points[j+1],m=across(j,j),n=across(j+1,j),w=width/2,t=thick*Math.hypot(1,d.slope)/2,ys=(s)=>[a,a,b,b].map(p=>p.y+center+s*t);
    return column([{x:a.x-m.x*w,z:a.z-m.z*w},{x:a.x+m.x*w,z:a.z+m.z*w},{x:b.x+n.x*w,z:b.z+n.z*w},{x:b.x-n.x*w,z:b.z-n.z*w}],ys(-1),ys(1));
  });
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
// Solids in the stair node's frame: `visual`, and `collision` as upright panels
// under the rail, or null when the stair has no handrail to build.
export function handrailSolids(view,stair,rise,upperRailings=[]){
  const {runs}=handrailRuns(view,stair,rise);if(!runs.length)return null;
  const {height:H,style}=stair.handrail,visual=[],collision=[];
  for(const {parts} of runs){
    const tracks=parts.map(track),posts=[];
    const post=(p,y0,y1)=>{if(posts.some(q=>Math.hypot(q.x-p.x,q.z-p.z)<.15&&Math.abs(q.y-p.y)<.5))return;posts.push(p);visual.push(upright(p,POST,POST,y0,y1));};
    const last=tracks.at(-1),end=parts.at(-1).points.at(-1),arrives=Math.abs(end.y-rise)<1e-6&&parts.at(-1).last;
    const guard=arrives?guardEnd(stair,end,upperRailings):null;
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
        if(t.steps)for(let i=0;i<t.steps;i++){const m=Math.max(1,Math.ceil(t.depth/PICKET_GAP-1e-6));for(let j=0;j<m;j++)spots.push((i+(j+.5)/m)*t.depth);}
        else{const m=Math.max(1,Math.ceil(t.length/PICKET_GAP));for(let j=1;j<m;j++)spots.push(t.length*j/m);}
        for(const u of spots){const p=t.at(u);if(!posts.some(q=>Math.hypot(q.x-p.x,q.z-p.z)<.09))visual.push(upright(p,.04,.035,t.steps?t.foot(u):p.y+H*.18,p.y+H-.02));}
      }
      // A bottom rail clears the noses of the steps, which stand above the slope.
      const low=Math.max(H*.2,t.nose+.05),points=t.seg.flatMap((s,i)=>i?[s.b]:[s.a,s.b]);
      visual.push(...beams(points,RAIL_WIDTH,H,RAIL_THICK));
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
        if(Math.abs(guard.height-H)<.02)visual.push(...beams([a,b],RAIL_WIDTH,H,RAIL_THICK));
        if(style==='two_rail'&&guard.style==='two_rail'&&Math.abs(guard.height-H)<.02)visual.push(...beams([a,b],RAIL_WIDTH,H*.55,RAIL_THICK));
        const top=Math.min(H,guard.height);collision.push(...beams([a,b],RAIL_WIDTH,top/2,top));
      }
    }
  }
  const q=stairSide(stair),finish=list=>list.map(solid=>outward({points:solid.points.map(p=>({x:q*p.x,y:p.y,z:p.z})),faces:solid.faces}));
  return {visual:finish(visual),collision:finish(collision)};
}
// For inspect: what the handrail came to.
export function handrailReport(view,stair,rise){
  if(!stair.handrail)return null;
  const {runs,skipped}=handrailRuns(view,stair,rise),railed=[...new Set(runs.map(r=>r.side))];
  return {...stair.handrail,railedSides:railed,skipped};
}
