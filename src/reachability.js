import { elevatorFloorRange, elevatorFootprint, elevatorSize } from './elevators.js';
import { floorView, floorElevation, stairFootprint, rectValid, platformStepBoxes, stairOpenings, wallHeightFor } from './model.js';
import { platformStepBarriers } from './stair-handrails.js';
import { isLadder, isStraightFlight, spiralPostRects, stairBlockedRects, stairEnds } from './stair-layouts.js';
import { inspectFloorCoverage } from './diagnostics.js';
import { areaPoints } from './polygon-areas.js';
import { wallTypeFor, sampleWallType } from './wall-types.js';
import { profileWallState } from './wall-profile-geometry.js';
import { exteriorWallOutsideSign, isExteriorWall } from './exporter.js';

// Static route check on the authored model: can a person walk from open ground
// outside the building to every walkable floor area through doors, empty
// passages, stairs and elevators? Each floor's walkable surface (automatic slab after
// stair/platform cutouts, platforms at their own height with their steps, and
// level manual floors; open terrain around and beneath the ground floor) is
// rasterized, walls and railings are inflated by the walker radius, doors
// reopen their clear span, and stairs link their lower entrance to their upper
// arrival. Neighbouring cells connect when their heights differ by at most
// stepHeight, so a raised platform needs steps or a lower platform beside it.
// A connectivity approximation for review, not a physics or headroom simulation.
export const REACHABILITY_DEFAULTS={cell:.1,radius:.25,minArea:1,margin:2,bodyHeight:1.8,stepHeight:.25};

// Walker radius in metres for the route check: blank is the default (0.25).
// A game can check with its own agent's radius (NOBODY CAME: a 0.32 m capsule
// could not pass a door the 0.25 m walker did). Shared by the CLI
// --walker-radius option and the web Walker radius field.
export const WALKER_RADIUS_RANGE={min:.1,max:1};
export function parseWalkerRadius(text){
  const value=String(text??'').trim();if(!value)return REACHABILITY_DEFAULTS.radius;
  const r=Number(value);
  if(!Number.isFinite(r)||r<WALKER_RADIUS_RANGE.min||r>WALKER_RADIUS_RANGE.max)throw new Error(`Walker radius "${value}": expected metres from ${WALKER_RADIUS_RANGE.min} to ${WALKER_RADIUS_RANGE.max}`);
  return r;
}

// Route start points for interiors with no opening to the outside (a sealed
// ship, a bunker): "x,z" or "x,z,floorId", several separated by ";". The
// floor defaults to the ground floor. Shared by the CLI --from option and the
// web route-start field. Empty text means no start points.
export function parseRouteStarts(text,building){
  const items=String(text??'').split(';').map(v=>v.trim()).filter(Boolean);
  if(items.length>32)throw new Error('Route start: use at most 32 points');
  return items.map(item=>{
    const parts=item.split(',').map(v=>v.trim());
    if(parts.length<2||parts.length>3||parts.slice(0,2).some(v=>v===''||!Number.isFinite(Number(v))))throw new Error(`Route start "${item}": expected x,z or x,z,floorId`);
    const floorId=parts[2]||building.floors?.[groundIndex(building)]?.id;
    if(!(building.floors||[]).some(f=>f.id===floorId))throw new Error(`Route start "${item}": unknown floor ID ${parts[2]}`);
    return {x:Number(parts[0]),z:Number(parts[1]),floorId};
  });
}

// How far a wall's material reaches on each side of its plan centreline
// (along the profile's inward normal n) between the floor and body height.
// Standard walls reach half the thickness both ways.
function wallReach(view,wall,bodyHeight){
  const half=Math.max(.02,Number(view.wallThickness)||.18)/2,type=wallTypeFor(view,wall);
  if(!type)return {n:null,pos:half,neg:half};
  const state=profileWallState(view,wall,exteriorWallOutsideSign,isExteriorWall),top=Math.min(state.height,bodyHeight);
  const heights=[0,top,...type.stations.map(q=>q.height*state.height).filter(y=>y<top)];
  let pos=-Infinity,neg=-Infinity;
  for(const y of heights){const q=sampleWallType(type,y/state.height,view.wallThickness);pos=Math.max(pos,q.offset+q.thickness/2);neg=Math.max(neg,-q.offset+q.thickness/2);}
  return {n:state.n,pos,neg};
}

function inside(r,p){
  if(!r.polygon)return p.x>=r.minX&&p.x<=r.maxX&&p.z>=r.minZ&&p.z<=r.maxZ;
  const pts=areaPoints(r);let hit=false;
  for(let i=0,j=pts.length-1;i<pts.length;j=i++){
    const a=pts[i],b=pts[j];
    if((a.z>p.z)!==(b.z>p.z)&&p.x<(b.x-a.x)*(p.z-a.z)/(b.z-a.z)+a.x)hit=!hit;
  }
  return hit;
}
const bounds=r=>{const pts=areaPoints(r);return {minX:Math.min(...pts.map(p=>p.x)),maxX:Math.max(...pts.map(p=>p.x)),minZ:Math.min(...pts.map(p=>p.z)),maxZ:Math.max(...pts.map(p=>p.z))};};

// Lowest floor at or above grade (or the lowest floor) sits on open terrain.
function groundIndex(building){
  const elevations=building.floors.map((f,i)=>floorElevation(building,i));
  let best=0;for(let i=1;i<elevations.length;i++)if(Math.abs(elevations[i])<Math.abs(elevations[best])-1e-6)best=i;
  return best;
}

// Each platform's deck and step treads as rectangles with a height above the
// floor, lowest deck first. run is the flight's own strip, wide enough at the
// foot for a walker to stand before it.
function platformSurfaces(view){
  const thickness=Math.max(0,Number(view.floorThickness)||0);
  return (view.platforms||[]).filter(rectValid).map(p=>{
    const height=Number(p.height)||0,base=p.steps?Number(p.steps.base)||0:height;
    const treads=platformStepBoxes(p).map(({size,pos})=>({minX:pos.x-size.x/2,maxX:pos.x+size.x/2,minZ:pos.z-size.z/2,maxZ:pos.z+size.z/2,height:pos.y+size.y/2}));
    let run=null;
    if(treads.length){
      run={};for(const [key,pick] of [['minX',Math.min],['maxX',Math.max],['minZ',Math.min],['maxZ',Math.max]])run[key]=pick(...treads.map(t=>t[key]));
      run[p.steps.edge]+=(p.steps.edge.startsWith('min')?-1:1)*(WALKER_RADIUS_RANGE.max+.1);
    }
    return {id:p.id,label:p.label,minX:p.minX,maxX:p.maxX,minZ:p.minZ,maxZ:p.maxZ,height,base:Math.min(base,height),thickness,treads,run};
  }).sort((a,b)=>a.height-b.height);
}

export function analyzeReachability(building,options={}){
  const {cell,radius,minArea,margin,bodyHeight,stepHeight,starts=[]}={...REACHABILITY_DEFAULTS,...options};
  const floors=building.floors||[];
  if(!floors.length)return {ok:true,settings:{cell,radius,minArea},floors:[],unreachable:[],stairIssues:[],...(options.probe?{probe:{extent:null,at:()=>[]}}:{})};
  const ground=groundIndex(building);
  const views=floors.map((f,i)=>floorView(building,i));
  // Shared grid over everything authored, plus terrain margin.
  const extent={minX:Infinity,maxX:-Infinity,minZ:Infinity,maxZ:-Infinity};
  const grow=(x,z)=>{extent.minX=Math.min(extent.minX,x);extent.maxX=Math.max(extent.maxX,x);extent.minZ=Math.min(extent.minZ,z);extent.maxZ=Math.max(extent.maxZ,z);};
  const platforms=views.map(platformSurfaces);
  const surfaces=floors.map((f,i)=>{
    const view=views[i],topY=floorElevation(building,i),coverage=inspectFloorCoverage(building,i).rectangles.slice();
    for(const p of view.platforms||[])if(rectValid(p)&&Math.abs(Number(p.height)||0)<.02)coverage.push(p);
    for(const m of building.manualFloors||[])if(rectValid(m)&&Math.abs((Number(m.topY)||0)-topY)<.05)coverage.push(m);
    for(const r of [...coverage,...platforms[i].flatMap(p=>[p,...p.treads])]){const b=bounds(r);grow(b.minX,b.minZ);grow(b.maxX,b.maxZ);}
    for(const w of view.walls)for(const p of [w.a,w.b])grow(p.x,p.z);
    return coverage;
  });
  if(!Number.isFinite(extent.minX))return {ok:true,settings:{cell,radius,minArea},floors:[],unreachable:[],stairIssues:[],...(options.probe?{probe:{extent:null,at:()=>[]}}:{})};
  const x0=extent.minX-margin,z0=extent.minZ-margin,nx=Math.ceil((extent.maxX+margin-x0)/cell),nz=Math.ceil((extent.maxZ+margin-z0)/cell),n=nx*nz;
  const centre=(i,j)=>({x:x0+(i+.5)*cell,z:z0+(j+.5)*cell});
  const cellOf=p=>{const i=Math.floor((p.x-x0)/cell),j=Math.floor((p.z-z0)/cell);return i<0||j<0||i>=nx||j>=nz?-1:j*nx+i;};
  const forCells=(b,fn)=>{
    const i0=Math.max(0,Math.floor((b.minX-x0)/cell)),i1=Math.min(nx-1,Math.floor((b.maxX-x0)/cell)),j0=Math.max(0,Math.floor((b.minZ-z0)/cell)),j1=Math.min(nz-1,Math.floor((b.maxZ-z0)/cell));
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++)fn(j*nx+i,centre(i,j));
  };

  // One level per floor, plus a second one where a platform is high enough to
  // walk beneath. lo/hi hold each cell's surface height above its floor; only
  // open terrain has a range (its grade is not authored).
  const levels=[],terrains=floors.map(()=>null);
  const addLevel=fi=>{const level={fi,grid:new Uint8Array(n),lo:new Float64Array(n),hi:new Float64Array(n)};return levels.push(level)-1;};
  floors.forEach((f,fi)=>addLevel(fi));
  const upper=floors.map((f,fi)=>platforms[fi].some(p=>overhead(p))?addLevel(fi):-1);
  const floorLevels=fi=>upper[fi]<0?[fi]:[fi,upper[fi]];
  function overhead(p){return p.height-p.thickness>=bodyHeight;}
  floors.forEach((f,fi)=>{
    const {grid,lo,hi}=levels[fi],view=views[fi];
    for(const r of surfaces[fi])forCells(bounds(r),(k,p)=>{if(inside(r,p))grid[k]=1;});
    if(fi===ground){
      // Open terrain outside the ground floor's slab, and in unslabbed courtyards.
      const covered=new Uint8Array(n);
      for(const r of surfaces[fi])forCells(bounds(r),(k,p)=>{if(inside(r,p))covered[k]=1;});
      const below=fi>0?floors[fi-1].stairs:[];
      // Its height is anywhere between the floor and the lowest thing built down to grade.
      const grade=-floorElevation(building,fi),low=Math.min(0,grade,...platforms[fi].flatMap(p=>[p.height,p.base])),high=Math.max(0,grade);
      const terrain=terrains[fi]=new Uint8Array(n);
      for(let k=0;k<n;k++)if(!covered[k]){grid[k]=terrain[k]=1;lo[k]=low;hi[k]=high;}
      // Openings for stairs arriving from a basement are holes, not terrain.
      for(const s of below)for(const r of isStraightFlight(s)?[stairFootprint(s,.06)]:stairOpenings(s))forCells(r,k=>{grid[k]=0;});
    }
    // Platforms replace the floor at their own height; the highest one wins. One
    // with walking room beneath it goes on the floor's second level instead.
    const put=(level,k,height)=>{level.grid[k]=1;level.lo[k]=level.hi[k]=height;if(level===levels[fi]&&terrains[fi])terrains[fi][k]=0;};
    for(const p of platforms[fi]){
      const level=levels[overhead(p)?upper[fi]:fi];
      forCells(p,(k,c)=>{if(inside(p,c))put(level,k,p.height);});
    }
    for(const p of platforms[fi])for(const t of p.treads)forCells(t,(k,c)=>{if(inside(t,c)&&(!grid[k]||t.height>hi[k]))put(levels[fi],k,t.height);});
    const grids=floorLevels(fi).map(l=>levels[l]);
    const clear=k=>{for(const l of grids)l.grid[k]=0;};
    // A platform's sides, and its steps' sides, stop a walker on anything more
    // than a step below. Its own flight stays open, from the foot to the deck.
    for(const p of platforms[fi])for(const r of [p,...p.treads]){
      forCells({minX:r.minX-radius,maxX:r.maxX+radius,minZ:r.minZ-radius,maxZ:r.maxZ+radius},(k,c)=>{
        if(Math.hypot(Math.max(r.minX-c.x,0,c.x-r.maxX),Math.max(r.minZ-c.z,0,c.z-r.maxZ))>=radius)return;
        if(p.run&&inside(p.run,c))return;
        for(const l of grids)if(l.grid[k]&&r.height-l.hi[k]>stepHeight+1e-6&&!(r===p&&p.height-p.thickness-l.hi[k]>=bodyHeight))l.grid[k]=0;
      });
    }
    // Stair flights occupy their footprint on their own floor; elevator shafts on every floor they serve.
    // A ladder leaves the floor of its hatch free: the climber stands there.
    for(const s of view.stairs)for(const r of isStraightFlight(s)?[stairFootprint(s)]:stairBlockedRects(s))forCells(r,isStraightFlight(s)?clear:(k,c)=>{if(inside(r,c)||isLadder(s))clear(k);});
    // The post of a spiral goes on past the floor it climbs to.
    for(const s of building.floors[fi-1]?.stairs||[])for(const r of spiralPostRects(s))forCells(r,(k,c)=>{if(inside(r,c))clear(k);});
    for(const e of building.elevators||[]){const {bottom,top}=elevatorFloorRange(building,e);if(fi>=bottom&&fi<=top)forCells(elevatorFootprint(e),clear);}
    // Walls and railings block, inflated by the walker radius; doors and
    // empty passages reopen their clear span.
    // Shaped walls use their profile's reach on each side up to body height,
    // so a profile leaning into a corridor narrows it here too.
    const barriers=[...view.walls.map(w=>({w,...wallReach(view,w,bodyHeight),bottom:0,top:wallHeightFor(view,w),doors:view.openings.filter(o=>o.type==='door'&&o.wallId===w.id)})),...[...(view.railings||[]),...(view.platforms||[]).flatMap(p=>rectValid(p)?platformStepBarriers(view,p):[])].map(w=>({w,n:null,pos:.04,neg:.04,bottom:Number(w.elevation)||0,top:(Number(w.elevation)||0)+(Number(w.height)||1),doors:[]}))];
    for(const {w,n:normal,pos,neg,bottom,top,doors} of barriers){
      const dx=w.b.x-w.a.x,dz=w.b.z-w.a.z,length=Math.hypot(dx,dz);if(length<1e-6)continue;
      const reach=Math.max(pos,neg)+radius,spans=doors.map(o=>{const c=o.t*length,h=Math.max(0,(Number(o.width)||0)/2-radius);return [c-h,c+h];});
      forCells({minX:Math.min(w.a.x,w.b.x)-reach,maxX:Math.max(w.a.x,w.b.x)+reach,minZ:Math.min(w.a.z,w.b.z)-reach,maxZ:Math.max(w.a.z,w.b.z)+reach},(k,p)=>{
        const s=((p.x-w.a.x)*dx+(p.z-w.a.z)*dz)/length,sc=Math.max(0,Math.min(length,s));
        const qx=w.a.x+dx*sc/length,qz=w.a.z+dz*sc/length;
        if(normal){
          // Signed offset across the wall along its inward normal; ends stay round.
          const across=(p.x-qx)*normal.x+(p.z-qz)*normal.z,along=Math.hypot(p.x-qx-across*normal.x,p.z-qz-across*normal.z);
          const side=across>=0?pos:neg,beyond=Math.max(0,Math.abs(across)-side);
          if(Math.hypot(beyond,along)>=radius)return;
        }else if(Math.hypot(p.x-qx,p.z-qz)>=reach)return;
        if(spans.some(([a,b])=>s>a&&s<b))return;
        // A railing on a high deck clears the walker beneath it, and a wall or
        // railing that ends below a deck does not reach the walker on top.
        for(const l of grids)if(bottom<l.hi[k]+bodyHeight&&(l.hi[k]<=stepHeight?top>0:top>l.lo[k]+stepHeight))l.grid[k]=0;
      });
    }
  });
  // Stairs and elevators meet the floor itself, not a platform raised above it.
  const atFloor=(fi,k)=>k>=0&&levels[fi].grid[k]&&levels[fi].lo[k]<=stepHeight&&levels[fi].hi[k]>=-stepHeight;

  // Stair links: sample across the width just beyond each end (a walker can
  // stand at the foot or head of a flight, which meets the floor there).
  const links=new Map(),stairIssues=[];
  const link=(a,b)=>{for(const [u,v] of [[a,b],[b,a]]){if(!links.has(u))links.set(u,[]);links.get(u).push(v);}};
  floors.forEach((f,fi)=>{
    for(const s of views[fi].stairs){
      if(!floors[fi+1]){stairIssues.push({floorId:f.id,stairId:s.id,label:s.label||s.id,issue:'no-upper-floor'});continue;}
      const horizontal=['east','west'].includes(s.direction),positive=['east','south'].includes(s.direction),half=Math.max(.05,Number(s.width)/2-radius);
      const end=(top,offset)=>{const sign=(top===positive)?1:-1,d=Number(s.run)/2+cell*1.5;return {x:s.x+(horizontal?sign*d:offset),z:s.z+(horizontal?offset:sign*d)};};
      const ends=isStraightFlight(s)?null:stairEnds(s);
      const beyond=(top,share)=>{const e=top?ends.top:ends.bottom,d=(top?1:-1)*cell*1.5,o=share*Math.max(.05,e.width/2-radius);return {x:e.x+e.dir.x*d+Math.abs(e.dir.z)*o,z:e.z+e.dir.z*d+Math.abs(e.dir.x)*o};};
      const lower=[],upper=[];
      for(const share of [-1,0,1]){
        const lo=cellOf(ends?beyond(false,share):end(false,share*half)),up=cellOf(ends?beyond(true,share):end(true,share*half));
        if(atFloor(fi,lo))lower.push(fi*n+lo);
        if(atFloor(fi+1,up))upper.push((fi+1)*n+up);
      }
      if(!lower.length)stairIssues.push({floorId:f.id,stairId:s.id,label:s.label||s.id,issue:'lower-entrance-blocked'});
      if(!upper.length)stairIssues.push({floorId:f.id,stairId:s.id,label:s.label||s.id,issue:'upper-arrival-blocked'});
      for(const a of lower)for(const b of upper)link(a,b);
    }
  });

  // Elevators link the cells just outside their landing doors on every served floor.
  for(const e of building.elevators||[]){
    const {served}=elevatorFloorRange(building,e);if(served.length<2)continue;
    const fp=elevatorFootprint(e),{doorWidth,doorSide}=elevatorSize(e),half=Math.max(.05,doorWidth/2-radius),out=cell*1.5+radius;
    const landing=offset=>doorSide==='minZ'?{x:e.x+offset,z:fp.minZ-out}:doorSide==='maxZ'?{x:e.x+offset,z:fp.maxZ+out}:doorSide==='minX'?{x:fp.minX-out,z:e.z+offset}:{x:fp.maxX+out,z:e.z+offset};
    const stops=[];
    for(const fi of served){
      const cells=[-half,0,half].map(o=>cellOf(landing(o))).filter(k=>atFloor(fi,k)).map(k=>fi*n+k);
      if(!cells.length)stairIssues.push({floorId:floors[fi].id,elevatorId:e.id,label:e.label||e.id,issue:'elevator-landing-blocked'});
      stops.push(cells);
    }
    for(let a=0;a<stops.length;a++)for(let b=a+1;b<stops.length;b++)for(const u of stops[a])for(const v of stops[b])link(u,v);
  }

  // Cells beside cell g, on either level of its floor, within one step of its height.
  const neighbours=(g,fn)=>{
    const level=levels[Math.floor(g/n)],k=g%n,i=k%nx,j=(k-i)/nx;
    for(const q of [i>0?k-1:-1,i<nx-1?k+1:-1,j>0?k-nx:-1,j<nz-1?k+nx:-1])if(q>=0)for(const l of floorLevels(level.fi)){
      const other=levels[l];
      if(other.grid[q]&&level.lo[k]<=other.hi[q]+stepHeight+1e-6&&other.lo[q]<=level.hi[k]+stepHeight+1e-6)fn(l*n+q);
    }
  };
  // Flood from the terrain margin of the ground floor.
  const reached=new Uint8Array(n*levels.length),queue=new Int32Array(n*levels.length);let head=0,tail=0;
  const push=g=>{if(!reached[g]&&levels[Math.floor(g/n)].grid[g%n]){reached[g]=1;queue[tail++]=g;}};
  for(let i=0;i<nx;i++){push(ground*n+i);push(ground*n+(nz-1)*nx+i);}
  for(let j=0;j<nz;j++){push(ground*n+j*nx);push(ground*n+j*nx+nx-1);}
  // Optional interior start points; one that is not on walkable floor is reported.
  const startReport=starts.map(s=>{const fi=floors.findIndex(f=>f.id===s.floorId),k=fi<0?-1:cellOf(s);const on=k<0?[]:floorLevels(fi).filter(l=>levels[l].grid[k]);if(on.length)push(on[0]*n+k);return {...s,ok:on.length>0};});
  while(head<tail){
    const g=queue[head++];neighbours(g,push);
    for(const t of links.get(g)||[])push(t);
  }

  // Group unreached walkable cells into components and name them by region labels.
  const cellArea=cell*cell,report=[],unreachable=[];
  floors.forEach((f,fi)=>{
    const seen=new Set();let walkableCells=0,reachedCells=0;
    const isTerrain=g=>g<floors.length*n&&!!terrains[fi]?.[g%n];
    for(const l of floorLevels(fi))for(let g=l*n;g<(l+1)*n;g++){
      if(!levels[l].grid[g%n]||isTerrain(g))continue;walkableCells++;if(reached[g]){reachedCells++;continue;}
      if(seen.has(g))continue;
      const stack=[g],cells=[];seen.add(g);let count=0,sx=0,sz=0;const box={minX:Infinity,maxX:-Infinity,minZ:Infinity,maxZ:-Infinity};
      while(stack.length){
        const at=stack.pop(),c=at%n,i=c%nx,j=(c-i)/nx,p={...centre(i,j),height:levels[Math.floor(at/n)].hi[c]};count++;sx+=p.x;sz+=p.z;cells.push(p);
        box.minX=Math.min(box.minX,p.x-cell/2);box.maxX=Math.max(box.maxX,p.x+cell/2);box.minZ=Math.min(box.minZ,p.z-cell/2);box.maxZ=Math.max(box.maxZ,p.z+cell/2);
        neighbours(at,q=>{if(!seen.has(q)&&!reached[q]&&!isTerrain(q)){seen.add(q);stack.push(q);}});
      }
      const area=count*cellArea;if(area<minArea)continue;
      const centroid={x:sx/count,z:sz/count};
      // Name the area by the labelled regions it mostly covers (at least half
      // of the region, or at least half of the area), largest overlap first.
      const labels=[...new Set((f.regions||[]).filter(r=>r.label).map(r=>{
        const b=bounds(r),overlap=cells.filter(p=>p.x>=b.minX&&p.x<=b.maxX&&p.z>=b.minZ&&p.z<=b.maxZ&&inside(r,p)).length*cellArea;
        const regionArea=Math.max(cellArea,(b.maxX-b.minX)*(b.maxZ-b.minZ));
        return {label:r.label,overlap,share:Math.max(overlap/regionArea,overlap/area)};
      }).filter(q=>q.share>=.5).sort((a,b)=>b.overlap-a.overlap).map(q=>q.label))].slice(0,6);
      // An area that is mostly raised platform names those platforms, largest first.
      const decks=platforms[fi].filter(p=>Math.abs(p.height)>stepHeight).map(p=>({p,cells:cells.filter(c=>Math.abs(c.height-p.height)<1e-3&&inside(p,c)).length})).filter(d=>d.cells).sort((a,b)=>b.cells-a.cells);
      const raised=decks.reduce((sum,d)=>sum+d.cells,0)>count/2?decks.map(({p})=>({id:p.id,label:p.label||p.id,height:p.height})):[];
      // A floor marked unreachableOk (a parapet roof slab, a sealed tower) still reports its areas, as expected ones.
      unreachable.push({floorId:f.id,floorLabel:f.label||`Floor ${fi+1}`,floorIndex:fi+1,...(f.unreachableOk===true?{expected:true}:{}),area:Math.round(area*100)/100,
        centroid:{x:Math.round(centroid.x*100)/100,z:Math.round(centroid.z*100)/100},
        bounds:Object.fromEntries(Object.entries(box).map(([key,v])=>[key,Math.round(v*100)/100])),regionLabels:labels,...(raised.length?{platforms:raised}:{})});
    }
    report.push({floorId:f.id,label:f.label||`Floor ${fi+1}`,index:fi+1,ground:fi===ground,walkableArea:Math.round(walkableCells*cellArea*100)/100,reachedArea:Math.round(reachedCells*cellArea*100)/100});
  });
  // For the walking test (walk-plan.js): what a walker can stand on at a plan
  // point of a floor, heights above that floor, lowest level first.
  const probe=options.probe?{extent,at(fi,x,z){const k=cellOf({x,z});return k<0?[]:floorLevels(fi).filter(l=>levels[l].grid[k]).map(l=>({level:l,height:levels[l].hi[k],terrain:l<floors.length&&!!terrains[fi]?.[k],reached:!!reached[l*n+k]}));}}:null;
  return {ok:!unreachable.some(u=>!u.expected)&&startReport.every(s=>s.ok),settings:{cell,radius,minArea,bodyHeight,stepHeight},starts:startReport,floors:report,unreachable,stairIssues,
    note:'Static connectivity from open ground (and any route start points) through doors, empty passages, stairs, platform steps and elevators; walls/railings are inflated by the walker radius, shaped walls by their profile up to body height. Not a physics, headroom or door-swing check (godot-check --walk and unreal-check --walk are).',...(probe?{probe}:{})};
}

// Validation-style warnings for callers that opt in (CLI validate --reachability).
export function reachabilityWarnings(building,options){
  const result=analyzeReachability(building,options),warnings=[];
  const from=result.starts.length?' or the route start':'';
  for(const s of result.starts.filter(s=>!s.ok))warnings.push({path:`Floor ${floorIndexOf(building,s.floorId)}`,message:`Floor ${floorIndexOf(building,s.floorId)}: route start (${s.x}, ${s.z}) is not on walkable floor (inside a wall, stair or railing clearance, or off the floor)`,targets:[{type:'floor',floorId:s.floorId}]});
  for(const u of result.unreachable.filter(u=>!u.expected)){
    if(u.platforms){
      const names=u.platforms.slice(0,4).map(p=>`${p.label} (${Number(p.height.toFixed(2))} m)`).join(', ')+(u.platforms.length>4?` and ${u.platforms.length-4} more`:'');
      warnings.push({path:`Floor ${u.floorIndex}`,message:`Floor ${u.floorIndex}: ${u.area.toFixed(1)} m² of raised platform near (${u.centroid.x}, ${u.centroid.z}) cannot be reached from outside${from}: ${names}. Give it steps from a floor that can be reached, or a platform within ${result.settings.stepHeight} m of its height beside it`,targets:u.platforms.map(p=>({type:'platform',id:p.id,floorId:u.floorId}))});
      continue;
    }
    const where=u.regionLabels.length?` (${u.regionLabels.join(', ')})`:'';
    warnings.push({path:`Floor ${u.floorIndex}`,message:`Floor ${u.floorIndex}: ${u.area.toFixed(1)} m² of floor near (${u.centroid.x}, ${u.centroid.z})${where} cannot be reached from outside${from} through doors, passages${building.elevators?.length?', stairs and elevators':' and stairs'}`,targets:[{type:'floor',floorId:u.floorId}]});
  }
  for(const s of result.stairIssues){
    const text={'no-upper-floor':'has no upper floor','lower-entrance-blocked':'lower entrance is blocked or has no floor','upper-arrival-blocked':'upper arrival is blocked or has no floor','elevator-landing-blocked':'landing in front of the elevator doors is blocked or has no floor'}[s.issue];
    warnings.push({path:`Floor ${floorIndexOf(building,s.floorId)}`,message:`Floor ${floorIndexOf(building,s.floorId)}: ${s.label} ${text}`,targets:[s.elevatorId?{type:'elevator',id:s.elevatorId}:{type:'stair',id:s.stairId,floorId:s.floorId}]});
  }
  return {result,warnings};
}
const floorIndexOf=(building,id)=>building.floors.findIndex(f=>f.id===id)+1;
