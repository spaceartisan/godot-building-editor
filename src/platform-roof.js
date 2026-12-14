import { rectValid, structuralFloorRectangles, roofSectionsForFloor } from './model.js';
import { roofBoxParts, roofWithSupport, roofPartPoints } from './roof-geometry.js';

// Covered porches either extend the automatic roof over themselves
// (roofStyle "extend", the default) or get their own lean-to: a shed roof that
// starts at the wall below the main eave and slopes away from the building.
// The exporter, preview and validation all use these helpers.
export const PLATFORM_ROOF_STYLES=['extend','lean-to'];
export const PORCH_BEAM_DEPTH=.16; // the beam along each open edge, under the roof
export const LEAN_TO_THICKNESS=.12, LEAN_TO_OVERHANG=.25, LEAN_TO_GAP=.03, LEAN_TO_MIN_HEADROOM=2;
const EPS=1e-5, DEG=Math.PI/180, POST=.12;
const overlap=(a0,a1,b0,b1)=>Math.max(0,Math.min(a1,b1)-Math.max(a0,b0));

export const isLeanTo=p=>!!p&&p.covered!==false&&p.roofStyle==='lean-to';

// Length of each platform edge that meets the floor's structural footprint
// (the exterior walls' centreline), and that footprint line per side. A porch
// may start on the wall's centreline or at its outer face: an edge counts as
// touching anywhere within half a wall thickness of the footprint edge.
export function platformTouching(view,plat){
  const rects=structuralFloorRectangles(view),tol=Math.max(0,Number(view.wallThickness)||0)/2+EPS,lines={};
  const len=(side,test,line,a0,a1,b0,b1)=>rects.reduce((sum,r)=>{if(!test(r))return sum;const o=overlap(r[a0],r[a1],plat[b0],plat[b1]);if(o>EPS&&lines[side]==null)lines[side]=r[line];return sum+o;},0);
  return {
    west:len('west',r=>Math.abs(r.maxX-plat.minX)<=tol,'maxX','minZ','maxZ','minZ','maxZ'),
    east:len('east',r=>Math.abs(r.minX-plat.maxX)<=tol,'minX','minZ','maxZ','minZ','maxZ'),
    north:len('north',r=>Math.abs(r.maxZ-plat.minZ)<=tol,'maxZ','minX','maxX','minX','maxX'),
    south:len('south',r=>Math.abs(r.minZ-plat.maxZ)<=tol,'minZ','minX','maxX','minX','maxX'),
    lines,
  };
}
// The outer face of the wall a platform side touches (outward from the building).
const OUTWARD={west:1,east:-1,north:1,south:-1};
const outerFace=(touching,side,th)=>touching.lines[side]+OUTWARD[side]*th/2;

export const PORCH_DOOR_CLEARANCE=.3, PORCH_POST_MIN_SPACING=1;
// Doors in the walls a platform touches, as intervals along that wall,
// widened by PORCH_DOOR_CLEARANCE: posts facing them are kept out of the way.
function doorIntervals(view,touching,th){
  const out={x:[],z:[]};
  const walls=new Map((view.walls||[]).map(w=>[w.id,w]));
  for(const o of view.openings||[]){
    const w=o.type==='door'&&walls.get(o.wallId);if(!w)continue;
    for(const side of ['west','east','north','south']){
      if(!(touching[side]>EPS))continue;
      const alongZ=side==='west'||side==='east',line=touching.lines[side],coord=alongZ?'x':'z';
      if(Math.abs(w.a[coord]-line)>th/2+EPS||Math.abs(w.b[coord]-line)>th/2+EPS)continue;
      const along=alongZ?'z':'x',c=w.a[along]+(w.b[along]-w.a[along])*(Number(o.t)||0),half=(Number(o.width)||0)/2+PORCH_DOOR_CLEARANCE;
      out[along].push([c-half,c+half]);
    }
  }
  return out;
}

// Posts at the open edges of a covered platform and a beam along each open
// edge. An edge stops at the outer face of a wall it meets, with no post there
// (the wall carries the beam). A door in the wall the platform touches leaves
// a gap in the posts facing it (its width plus PORCH_DOOR_CLEARANCE each side);
// the stretches either side get posts at most 2.4 m apart, and a stretch
// shorter than PORCH_POST_MIN_SPACING joins the gap instead of doubling a post.
export function coveredPlatformSupports(view,plat){
  if(!rectValid(plat)||plat.covered===false)return {sides:[],posts:[]};
  const th=Math.max(0,Number(view.wallThickness)||0),touching=platformTouching(view,plat),sides=[];
  const end=(side,fallback)=>touching[side]>EPS?{v:outerFace(touching,side,th),wall:true}:{v:fallback,wall:false};
  if(touching.west<=EPS){const a=end('north',plat.minZ),b=end('south',plat.maxZ);sides.push({axis:'z',x:plat.minX,z0:a.v,z1:b.v,walls:[a.wall,b.wall]});}
  if(touching.east<=EPS){const a=end('north',plat.minZ),b=end('south',plat.maxZ);sides.push({axis:'z',x:plat.maxX,z0:a.v,z1:b.v,walls:[a.wall,b.wall]});}
  if(touching.north<=EPS){const a=end('west',plat.minX),b=end('east',plat.maxX);sides.push({axis:'x',z:plat.minZ,x0:a.v,x1:b.v,walls:[a.wall,b.wall]});}
  if(touching.south<=EPS){const a=end('west',plat.minX),b=end('east',plat.maxX);sides.push({axis:'x',z:plat.maxZ,x0:a.v,x1:b.v,walls:[a.wall,b.wall]});}
  const doors=doorIntervals(view,touching,th),posts=[],seen=new Set();
  const addPost=(x,z)=>{const k=`${x.toFixed(4)},${z.toFixed(4)}`;if(seen.has(k))return;seen.add(k);posts.push({x,z});};
  for(const s of sides){
    const [lo,hi]=s.axis==='x'?[s.x0,s.x1]:[s.z0,s.z1];if(hi-lo<=EPS)continue;
    // Door gaps on this side (merged), then the solid stretches between them.
    const gaps=[];
    for(const [d0,d1] of doors[s.axis].map(([a,b])=>[Math.max(lo,a),Math.min(hi,b)]).filter(([a,b])=>b-a>EPS).sort((a,b)=>a[0]-b[0]))
      if(gaps.length&&d0<=gaps.at(-1)[1]+EPS)gaps.at(-1)[1]=Math.max(gaps.at(-1)[1],d1);else gaps.push([d0,d1]);
    const solids=[];let at=lo;
    for(const [g0,g1] of gaps){if(g0-at>EPS)solids.push([at,g0]);at=g1;}
    if(hi-at>EPS)solids.push([at,hi]);
    const values=[];
    for(const [a,b] of solids){
      const atLo=Math.abs(a-lo)<EPS,atHi=Math.abs(b-hi)<EPS;
      if(b-a<PORCH_POST_MIN_SPACING-EPS){
        // Too short for two posts: at a corner the door gap runs on to the corner post; between doors, one post in the middle.
        if(atLo&&!s.walls[0])values.push(lo);else if(atHi&&!s.walls[1])values.push(hi);else if(!atLo&&!atHi)values.push((a+b)/2);
        continue;
      }
      const count=Math.max(2,Math.ceil((b-a)/2.4)+1);
      for(let i=0;i<count;i++){
        if((i===0&&atLo&&s.walls[0])||(i===count-1&&atHi&&s.walls[1]))continue;
        values.push(a+(b-a)*i/(count-1));
      }
    }
    for(const v of [...new Set(values.map(v=>Math.round(v*1e6)/1e6))].sort((a,b)=>a-b)){if(s.axis==='x')addPost(v,s.z);else addPost(s.x,v);}
  }
  return {sides,posts};
}

// Edge descriptors: the high (wall) side of a lean-to and the way it slopes.
const SIDES={
  west:{axis:'x',sign:1,edge:'minX',far:'maxX'},east:{axis:'x',sign:-1,edge:'maxX',far:'minX'},
  north:{axis:'z',sign:1,edge:'minZ',far:'maxZ'},south:{axis:'z',sign:-1,edge:'maxZ',far:'minZ'},
};

// The lowest point of this floor's automatic roof, in floor-local metres.
function mainRoofLowY(building,floorIndex,wallTop){
  if(building.roof?.type==='none')return Infinity;
  let low=Infinity;
  for(const [i,rs] of roofSectionsForFloor(building,floorIndex).entries())
    for(const part of roofBoxParts(rs,roofWithSupport(building),wallTop,i))
      if(!/Ridge/.test(part.name))for(const p of roofPartPoints(part))low=Math.min(low,p.y);
  return low;
}

// The lean-to roof of a covered platform, or null. It slopes away from the
// longest wall the platform touches (a freestanding platform slopes across
// its short side, away from the building). Its high edge sits just below the
// main roof's lowest eave, so the two never intersect. The pitch defaults to
// the steepest of 5 to 15 degrees that keeps 2.2 m under the roof at the posts.
export function leanToRoof(building,floorIndex,view,plat){
  if(!rectValid(plat)||!isLeanTo(plat))return null;
  const touching=platformTouching(view,plat),th=Math.max(0,Number(building.wallThickness)||0),T=LEAN_TO_THICKNESS,OV=LEAN_TO_OVERHANG;
  let high=Object.keys(SIDES).filter(k=>touching[k]>EPS).sort((a,b)=>touching[b]-touching[a])[0];
  const attached=!!high;
  if(!high){
    const rects=structuralFloorRectangles(view),w=plat.maxX-plat.minX,d=plat.maxZ-plat.minZ,axis=w<=d?'x':'z';
    let centre=axis==='x'?(plat.minX+plat.maxX)/2:(plat.minZ+plat.maxZ)/2;
    if(rects.length){const lo=Math.min(...rects.map(r=>axis==='x'?r.minX:r.minZ)),hi=Math.max(...rects.map(r=>axis==='x'?r.maxX:r.maxZ));centre=(lo+hi)/2;}
    const mid=axis==='x'?(plat.minX+plat.maxX)/2:(plat.minZ+plat.maxZ)/2;
    high=axis==='x'?(centre<=mid?'west':'east'):(centre<=mid?'north':'south');
  }
  const {axis,sign,edge,far}=SIDES[high],cross=axis==='x'?['minZ','maxZ']:['minX','maxX'],crossSides=axis==='x'?['north','south']:['west','east'];
  const crossTouch=crossSides.map(s=>touching[s]);
  // Attached edges start at the wall's outer face, wherever the porch was drawn from (centreline or face).
  const c0=crossTouch[0]>EPS?outerFace(touching,crossSides[0],th):plat[cross[0]]-OV,c1=crossTouch[1]>EPS?outerFace(touching,crossSides[1],th):plat[cross[1]]+OV;
  const deck=Number(plat.height)||0,wallTop=Number(view.wallHeight)||0;
  // roofHeight (above the floor) lowers the high edge, e.g. to sit just above a door; it never rises above the main eave.
  const eaveY=Math.min(wallTop,mainRoofLowY(building,floorIndex,wallTop))-LEAN_TO_GAP,asked=plat.roofHeight==null?null:Number(plat.roofHeight);
  const highY=Number.isFinite(asked)?Math.min(eaveY,asked):eaveY,capped=Number.isFinite(asked)&&asked>eaveY+1e-6;
  const start=attached?outerFace(touching,high,th):plat[edge]-sign*OV,postLine=plat[far],end=postLine+sign*OV,postRun=Math.abs(postLine-start);
  const explicit=Number(plat.roofPitch);
  const pitch=Number.isFinite(explicit)&&plat.roofPitch!=null?Math.max(3,Math.min(45,explicit)):
    Math.max(5,Math.min(15,postRun>EPS?Math.atan((highY-deck-T-2.2)/postRun)/DEG:15));
  const p=pitch*DEG,tan=Math.tan(p);
  // The slab's end face is square to the slope, so its lower corner leans
  // into the wall; keep that corner inside the wall's outer half.
  const a0=start+(attached?sign*Math.max(0,T*Math.sin(p)-th/2+.005):0),run=Math.abs(end-a0);
  if(run<=.05||c1-c0<=.05)return null;
  const underside=a=>highY-Math.max(0,sign*(a-a0))*tan-T/Math.cos(p);
  const centreA=a0+sign*(run/2-T/2*Math.sin(p)),centreY=highY-run/2*tan-T/2*Math.cos(p),centreC=(c0+c1)/2,length=run/Math.cos(p);
  const part={name:'Roof',size:axis==='x'?{x:length,y:T,z:c1-c0}:{x:c1-c0,y:T,z:length},
    pos:axis==='x'?{x:centreA,y:centreY,z:centreC}:{x:centreC,y:centreY,z:centreA},
    rot:axis==='x'?{x:0,y:0,z:-sign*p}:{x:sign*p,y:0,z:0}};
  // Posts and beams reach the roof's underside on their high side, so they
  // tuck into the slab rather than leaving a wedge of light.
  const at=pt=>axis==='x'?pt.x:pt.z;
  const postTop=pt=>Math.max(deck+.2,underside(at(pt)-sign*POST/2));
  const beamTop=side=>{
    const along=(side.axis==='x')===(axis==='x');
    if(!along)return postTop(side.axis==='x'?{x:0,z:side.z}:{x:side.x,z:0});
    return postTop(axis==='x'?{x:postLine,z:0}:{x:0,z:postLine});
  };
  // undersideAt/topAt take the coordinate along the slope axis (x or z).
  return {part,highSide:high,attached,axis,pitch,highY,eaveY,capped,lowY:highY-run*tan,headroom:underside(postLine)-deck,beamClearance:beamTop(axis==='x'?{axis:'z',x:postLine}:{axis:'x',z:postLine})-PORCH_BEAM_DEPTH-deck,undersideAt:underside,topAt:a=>underside(a)+T/Math.cos(p),postTop,beamTop};
}

// Validation and inspection: a lean-to too low to walk under, or a roofHeight above the main eave.
export function leanToProblem(building,floorIndex,view,plat){
  const roof=leanToRoof(building,floorIndex,view,plat);
  if(!roof)return null;
  if(roof.capped)return `lean-to roofHeight ${Number(plat.roofHeight).toFixed(2)} m is above the main roof's eave; the roof is held at ${roof.eaveY.toFixed(2)} m. Lower roofHeight or clear it.`;
  if(roof.headroom>=LEAN_TO_MIN_HEADROOM-1e-6)return null;
  return `lean-to roof leaves ${roof.headroom.toFixed(2)} m headroom at the porch edge (under ${LEAN_TO_MIN_HEADROOM} m). Lower the deck, raise the walls, shorten the porch or set a lower roofPitch${plat.roofHeight!=null?' or a higher roofHeight':''}.`;
}
