import { elevatorLayout, elevatorYaw } from './elevators.js';
import { wallTypeFor, sampleWallType } from './wall-types.js';
import { openingShapeFor, shapedDoorLayout, doorLeafCount,isGlazedDoor} from './opening-shapes.js';
import { profileWallState, profileWallSolids } from './wall-profile-geometry.js';
import { polygonSlabFaces } from './polygon-geometry.js';
import { roofFootprintAreas, manualRoofOverhang } from './roof-outline.js';
import { applyGameLayer } from './game-layer.js';
import { areaPoints, areaSize, polygonArea, unionPolygonAreas, subtractPolygonAreas, intersectPolygonAreas, edgePlanes } from './polygon-areas.js';
import { regionAreaCells } from './regions.js';
import { coveredPlatformSupports, leanToRoof } from './platform-roof.js';
import { roofBoxParts, roofWithSupport, roofInteriorBlockers, roofAttachmentBlockers, trimRoofBox, trimmedGableEnds } from './roof-geometry.js';
import { higherFloorBlockerRectangles, exteriorFootprintRectangles, unionRectAreas, automaticRoofRectangles, automaticRoofSections, boundsOfAutomaticRoof, boundsOfBuilding, boundsOfStructuralFloor, constrainedOpening, floorElevation, floorView, findWall, manualCeilingRectanglesAtLevel, manualFloorRectanglesAtLevel, pointOnWall, rectValid, roofSectionsForFloor, stairFootprint, storyHeight, structuralFloorRectangles, subtractRectAreas, splitWallIntoSolidSegments, validateOpeningLayout, wallLength } from './model.js';
import { splitRevealFaces } from './reveal-faces.js';
import { extrudeFront, windowBend, windowLayout, windowSolids } from './window-frames.js';
import { wallSolidPlanes, unionFaceWriter, junctionMiters } from './wall-union.js';
import { stairOpenings, platformStepBoxes } from './model.js';
import { handrailSolids, platformStepRails, railingInfill, TOP_RAIL_EXTRA } from './stair-handrails.js';
import { PICKET_SPACING, RAILING_STYLES, isLadder, isStraightFlight, ladderClimb, outward, rampCollision, stairShape, stairSolids } from './stair-layouts.js';
import { assertValidBuilding } from './validation.js';
import { exportProfile, lightGroupFor } from './profiles.js';

const EPS = 1e-5;
const JOIN_EPS = 1e-4;
const T_JUNCTION_OVERLAP = 0.002;

const fmt = n => {
  if(!Number.isFinite(n))throw new Error('Cannot export a non-finite scene value');
  const v = Math.abs(n) < 1e-8 ? 0 : n;
  return Number(v.toFixed(5)).toString();
};
const v3 = (x,y,z) => `Vector3(${fmt(x)}, ${fmt(y)}, ${fmt(z)})`;
const packedV3 = points => `PackedVector3Array(${points.flatMap(p => [fmt(p.x), fmt(p.y), fmt(p.z)]).join(', ')})`;
const clean = s => (s || 'Building').replace(/[^A-Za-z0-9_ -]/g,'').trim() || 'Building';
const nodeClean = s => clean(s).replace(/\s+/g,'_');
// Free text inside a quoted .tscn string: Godot reads \ \" \n \t as escapes,
// so an unescaped backslash, quote or newline in a label would corrupt the scene.
export const tscnText = s => String(s).replace(/\\/g,'\\\\').replace(/"/g,'\\"').replace(/\r\n|\r|\n/g,'\\n').replace(/\t/g,'\\t');
// Export file base: the building's sceneName if set, else its slugged name.
export const exportBase = building => building?.sceneName || fileBase(building?.name);
export const fileBase = name => (name || 'building').replace(/[^A-Za-z0-9]+/g,'_').replace(/^_|_$/g,'').toLowerCase() || 'building';
// Source opening ID and label on exported openings, so games match by recipe ID
// instead of reconstructing node numbering.
// What each mesh node is (metadata/building_part, one of BUILDING_PARTS in
// game-layer.js): games can style a building by part without matching node
// names, which contain authored labels.
const partMeta = part => `\nmetadata/building_part = "${part}"`;
const openingMeta = o => `${o?.id?`\nmetadata/building_opening_id = ${JSON.stringify(String(o.id))}`:''}${o?.label?`\nmetadata/building_opening_label = ${JSON.stringify(String(o.label))}`:''}${o?.type==='door'&&o.mainEntrance===true?'\nmetadata/main_entrance = true':''}`;
const fileSlug = name => (name || 'door').replace(/[^A-Za-z0-9]+/g,'_').replace(/^_|_$/g,'').toLowerCase() || 'door';

export function isExteriorWall(building, wall) {
  if (wall.role === 'exterior') return true;
  if (wall.role === 'interior') return false;
  if (/\bexterior\b/i.test(wall.label || '')) return true;

  // Backwards compatibility for building JSON created before wall roles existed.
  // Walls lying directly on the old rectangular footprint bounds are treated as exterior.
  const b = boundsOfBuilding(building);
  const near = (a,bv) => Math.abs(a-bv) <= JOIN_EPS;
  return (
    (near(wall.a.x,b.minX) && near(wall.b.x,b.minX)) ||
    (near(wall.a.x,b.maxX) && near(wall.b.x,b.maxX)) ||
    (near(wall.a.z,b.minZ) && near(wall.b.z,b.minZ)) ||
    (near(wall.a.z,b.maxZ) && near(wall.b.z,b.maxZ))
  );
}

// Mesh-only junction miters (see junctionMiters); collision keeps the box
// extension below.
const miterCache=new WeakMap();
function wallMiters(building,wall){
  let byWall=miterCache.get(building);if(!byWall){byWall=new Map();miterCache.set(building,byWall);}
  if(!byWall.has(wall))byWall.set(wall,junctionMiters(building.walls,wall,building.wallThickness,JOIN_EPS));
  return byWall.get(wall);
}
function ownMiterPlanes(building,wall){const m=wallMiters(building,wall);return [...(m.a?.planes||[]),...(m.b?.planes||[])];}
// Vertical miter faces closing a mitered segment end (EdgeFaces, kind 'end').
function writeMiterFaces(edgeWriter,building,wall,raw){
  const m=wallMiters(building,wall),L=wallLength(wall);
  for(const [end,touches] of [['a',raw.start<=EPS],['b',raw.end>=L-EPS]]){
    if(!m[end]||!touches)continue;
    for(const side of m[end].sides){
      const {from,to}=side,n=side.plane.n,len=Math.hypot(to.x-from.x,to.z-from.z);if(len<1e-7)continue;
      // The mesh writer orders the winding from the supplied normal.
      const pts=[{x:from.x,y:raw.bottom,z:from.z},{x:to.x,y:raw.bottom,z:to.z},{x:to.x,y:raw.top,z:to.z},{x:from.x,y:raw.top,z:from.z}];
      const uvs=[{u:0,v:raw.bottom},{u:len,v:raw.bottom},{u:len,v:raw.top},{u:0,v:raw.top}];
      edgeWriter.face(pts,uvs,{x:n.x,y:0,z:n.z},'end');
    }
  }
}

// Cached per building object like wallMiters: the scan below visits every
// wall, and segments ask for the same end many times.
const joinOffsetCache=new WeakMap();
function endpointJoinOffset(building, wall, atStart, mesh = false) {
  let byWall=joinOffsetCache.get(building);if(!byWall){byWall=new Map();joinOffsetCache.set(building,byWall);}
  let cached=byWall.get(wall);if(!cached){cached=[];byWall.set(wall,cached);}
  const slot=(atStart?0:2)+(mesh?1:0);
  if(cached[slot]===undefined)cached[slot]=computeEndpointJoinOffset(building,wall,atStart,mesh);
  return cached[slot];
}
function computeEndpointJoinOffset(building, wall, atStart, mesh) {
  if (mesh) {
    const m = wallMiters(building, wall)[atStart ? 'a' : 'b'];
    if (m) return atStart ? -m.ext : m.ext;
  }
  const p = atStart ? wall.a : wall.b;
  const L = wallLength(wall);
  if (L < EPS) return 0;

  const sign = atStart ? 1 : -1;
  const dir = {
    x: ((wall.b.x - wall.a.x) / L) * sign,
    z: ((wall.b.z - wall.a.z) / L) * sign
  };

  let hasEndpointCorner = false;
  let teeTrim = null;

  for (const other of building.walls) {
    if (other === wall || other.id === wall.id) continue;
    const oL = wallLength(other);
    if (oL < EPS) continue;

    const tx = other.b.x - other.a.x;
    const tz = other.b.z - other.a.z;
    const t = Math.max(0, Math.min(1, ((p.x - other.a.x) * tx + (p.z - other.a.z) * tz) / (oL * oL)));
    const qx = other.a.x + tx * t;
    const qz = other.a.z + tz * t;
    if (Math.hypot(p.x - qx, p.z - qz) > JOIN_EPS) continue;

    const endpointTol = JOIN_EPS / Math.max(oL, EPS);
    if (t <= endpointTol || t >= 1 - endpointTol) {
      if(Math.abs(dir.x*tz-dir.z*tx)/oL>1e-4)hasEndpointCorner = true;
      continue;
    }

    const otx = tx / oL, otz = tz / oL;
    const onx = -otz, onz = otx;
    const crossing = Math.abs(dir.x * onx + dir.z * onz);
    if (crossing > 1e-4) {
      const hostHalfThickness = building.wallThickness / 2;
      const required = hostHalfThickness / crossing;
      const trim = Math.max(0, required - T_JUNCTION_OVERLAP);
      teeTrim = teeTrim == null ? trim : Math.max(teeTrim, trim);
    }
  }

  if (teeTrim != null) return 0; // union clipping resolves the receiving wall
  if (hasEndpointCorner) {
    const extension = building.wallThickness / 2;
    return atStart ? -extension : extension;
  }
  return 0;
}

function adjustedSegment(building, wall, seg, mesh = false) {
  const L = wallLength(wall);
  const startJoinOffset = endpointJoinOffset(building, wall, true, mesh);
  const endJoinOffset = endpointJoinOffset(building, wall, false, mesh);
  const s0 = seg.start + (seg.start <= EPS ? startJoinOffset : 0);
  const s1 = seg.end + (seg.end >= L - EPS ? endJoinOffset : 0);
  return { ...seg, start:s0, end:s1 };
}


function roundKey(v, step = 1e-4) {
  return Math.round(v / step) * step;
}

function canonicalAxis(dx, dz) {
  // Treat opposite directions as the same line orientation so we can merge
  // collision boxes even if walls were drawn in reverse.
  if (dx < -EPS || (Math.abs(dx) <= EPS && dz < -EPS)) return { x: -dx, z: -dz };
  return { x: dx, z: dz };
}

export function buildMergedWallCollisionBoxes(building) {
  const candidates = [];
  for (const wall of building.walls) {
    const L = wallLength(wall);
    if (L < EPS) continue;
    const dx = (wall.b.x - wall.a.x) / L;
    const dz = (wall.b.z - wall.a.z) / L;
    const axis = canonicalAxis(dx, dz);
    const normal = { x: -axis.z, z: axis.x };
    const exterior = isExteriorWall(building, wall);
    const segments = splitWallIntoSolidSegments(building, wall);
    const skirt=Math.max(0,Number(building.storyFloorSkirt ?? building.exteriorFloorSkirt)||0);
    if(skirt>EPS)segments.push({start:0,end:L,bottom:-skirt,top:0});
    for (const raw of segments) {
      const seg = adjustedSegment(building, wall, raw);
      const len = seg.end - seg.start;
      const h = seg.top - seg.bottom;
      if (len < EPS || h < EPS) continue;
      const mid = (seg.start + seg.end) / 2;
      const px = wall.a.x + dx * mid;
      const pz = wall.a.z + dz * mid;
      const py = (seg.bottom + seg.top) / 2;
      const s = px * axis.x + pz * axis.z;
      const d = px * normal.x + pz * normal.z;
      candidates.push({
        exterior,
        axis,
        normal,
        start: s - len / 2,
        end: s + len / 2,
        d,
        py,
        bottom: seg.bottom,
        top: seg.top,
        h,
        thickness: building.wallThickness
      });
    }
  }

  const groups = new Map();
  for (const c of candidates) {
    const key = [
      c.exterior ? 'E' : 'I',
      roundKey(c.axis.x),
      roundKey(c.axis.z),
      roundKey(c.d),
      roundKey(c.bottom),
      roundKey(c.top),
      roundKey(c.thickness)
    ].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }

  const merged = [];
  for (const list of groups.values()) {
    list.sort((a, b) => a.start - b.start);
    let cur = { ...list[0] };
    for (let i = 1; i < list.length; i++) {
      const next = list[i];
      if (next.start <= cur.end + JOIN_EPS) {
        cur.end = Math.max(cur.end, next.end);
      } else {
        merged.push(cur);
        cur = { ...next };
      }
    }
    merged.push(cur);
  }

  return merged.map((m, index) => {
    const len = m.end - m.start;
    const mid = (m.start + m.end) / 2;
    const px = m.axis.x * mid + m.normal.x * m.d;
    const pz = m.axis.z * mid + m.normal.z * m.d;
    const rotY = -Math.atan2(m.axis.z, m.axis.x);
    return {
      index,
      exterior: m.exterior,
      position: { x: px, y: m.py, z: pz },
      rotation: { x: 0, y: rotY, z: 0 },
      size: { x: len, y: m.h, z: m.thickness },
      bottom: m.bottom,
      top: m.top
    };
  });
}


function meshWriter() {
  const vertices=[];
  const normals=[];
  const uvs=[];
  const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
  const cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
  const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
  const normalize=n=>{
    const l=Math.hypot(n.x,n.y,n.z)||1;
    return {x:n.x/l,y:n.y/l,z:n.z/l};
  };

  const face=(pts,faceUvs,desiredNormal)=>{
    if(!Array.isArray(pts) || pts.length<3) return;
    const suppliedUvs=Array.isArray(faceUvs)&&faceUvs.length===pts.length ? faceUvs : pts.map((_,i)=>({u:(i===1||i===2)?1:0,v:i>=2?1:0}));
    let p=pts.slice(), uv=suppliedUvs.slice();
    // Boolean clipping can introduce repeated or collinear boundary vertices.
    // Remove these before choosing winding or encoding flat normals.
    for(let i=p.length-1;i>=0&&p.length>=3;i--){
      const prev=p[(i+p.length-1)%p.length],next=p[(i+1)%p.length];
      const c=cross(sub(p[i],prev),sub(next,p[i]));
      if(Math.hypot(c.x,c.y,c.z)<1e-8){p.splice(i,1);uv.splice(i,1);}
    }
    if(p.length<3)return;
    let actual=normalize(cross(sub(p[1],p[0]),sub(p[2],p[0])));
    if(dot(actual,desiredNormal)<0){
      p=[p[0],...p.slice(1).reverse()];
      uv=[uv[0],...uv.slice(1).reverse()];
      actual={x:-actual.x,y:-actual.y,z:-actual.z};
    }

    // Godot uses clockwise front-face winding. The polygon above is ordered so
    // its mathematical cross product points along the outward normal, so flip
    // each emitted triangle while keeping the supplied outward normal.
    for(let i=1;i<p.length-1;i++){
      const tri=[0,i+1,i];
      const area=cross(sub(p[i],p[0]),sub(p[i+1],p[0]));
      if(Math.hypot(area.x,area.y,area.z)<1e-8)continue;
      for(const idx of tri){
        vertices.push({...p[idx]});
        normals.push({...actual});
        uvs.push({...uv[idx]});
      }
    }
  };
  return {vertices,normals,uvs,face};
}

function addLocalBoxToMesh(writer, size, center={x:0,y:0,z:0}) {
  addLocalBoxFaces(()=>writer,size,center);
}
// Each face goes to the writer pick(normal, faceCenter) returns (null skips it).
function addLocalBoxFaces(pick, size, center={x:0,y:0,z:0}) {
  const hx=size.x/2, hy=size.y/2, hz=size.z/2;
  if(hx<EPS || hy<EPS || hz<EPS) return;
  const x0=center.x-hx,x1=center.x+hx,y0=center.y-hy,y1=center.y+hy,z0=center.z-hz,z1=center.z+hz;
  const uv=(u,v)=>({u,v});
  const put=(pts,uvs,n)=>{const c=pts.reduce((a,p)=>({x:a.x+p.x/4,y:a.y+p.y/4,z:a.z+p.z/4}),{x:0,y:0,z:0}),w=pick(n,c);if(w)w.face(pts,uvs,n);};
  put([{x:x0,y:y0,z:z0},{x:x1,y:y0,z:z0},{x:x1,y:y1,z:z0},{x:x0,y:y1,z:z0}], [uv(x0,y0),uv(x1,y0),uv(x1,y1),uv(x0,y1)], {x:0,y:0,z:-1});
  put([{x:x0,y:y0,z:z1},{x:x0,y:y1,z:z1},{x:x1,y:y1,z:z1},{x:x1,y:y0,z:z1}], [uv(x0,y0),uv(x0,y1),uv(x1,y1),uv(x1,y0)], {x:0,y:0,z:1});
  put([{x:x0,y:y0,z:z0},{x:x0,y:y1,z:z0},{x:x0,y:y1,z:z1},{x:x0,y:y0,z:z1}], [uv(z0,y0),uv(z0,y1),uv(z1,y1),uv(z1,y0)], {x:-1,y:0,z:0});
  put([{x:x1,y:y0,z:z0},{x:x1,y:y0,z:z1},{x:x1,y:y1,z:z1},{x:x1,y:y1,z:z0}], [uv(z0,y0),uv(z1,y0),uv(z1,y1),uv(z0,y1)], {x:1,y:0,z:0});
  put([{x:x0,y:y1,z:z0},{x:x1,y:y1,z:z0},{x:x1,y:y1,z:z1},{x:x0,y:y1,z:z1}], [uv(x0,z0),uv(x1,z0),uv(x1,z1),uv(x0,z1)], {x:0,y:1,z:0});
  put([{x:x0,y:y0,z:z0},{x:x0,y:y0,z:z1},{x:x1,y:y0,z:z1},{x:x1,y:y0,z:z0}], [uv(x0,z0),uv(x0,z1),uv(x1,z1),uv(x1,z0)], {x:0,y:-1,z:0});
}

// A 12-sided cylinder along `axis`, filling the box `size` around `center`.
function addLocalCylinderToMesh(writer,size,center,axis){
  const [u,v]={x:['y','z'],y:['z','x'],z:['x','y']}[axis],n=12,ha=size[axis]/2,at=(i,s)=>{const a=2*Math.PI*i/n;return {[axis]:center[axis]+s*ha,[u]:center[u]+Math.cos(a)*size[u]/2,[v]:center[v]+Math.sin(a)*size[v]/2};};
  const round=Math.PI*size[u]/n;
  for(let i=0;i<n;i++){
    const a=2*Math.PI*(i+.5)/n;
    writer.face([at(i,-1),at(i+1,-1),at(i+1,1),at(i,1)],[{u:round*i,v:-ha},{u:round*(i+1),v:-ha},{u:round*(i+1),v:ha},{u:round*i,v:ha}],{[axis]:0,[u]:Math.cos(a),[v]:Math.sin(a)});
  }
  for(const s of [-1,1]){const pts=Array.from({length:n},(_,i)=>at(i,s));writer.face(pts,pts.map(p=>({u:p[u],v:p[v]})),{[axis]:s,[u]:0,[v]:0});}
}

function addLocalRotatedBoxToMesh(writer,size,center={x:0,y:0,z:0},rotationZ=0){
  const hx=size.x/2,hy=size.y/2,hz=size.z/2;
  if(hx<EPS||hy<EPS||hz<EPS)return;
  const c=Math.cos(rotationZ),s=Math.sin(rotationZ);
  const tx=p=>({x:center.x+p.x*c-p.y*s,y:center.y+p.x*s+p.y*c,z:center.z+p.z});
  const rn=n=>({x:n.x*c-n.y*s,y:n.x*s+n.y*c,z:n.z});
  const uv=(u,v)=>({u,v});
  const corners={
    nbl:{x:-hx,y:-hy,z:-hz},nbr:{x:hx,y:-hy,z:-hz},ntl:{x:-hx,y:hy,z:-hz},ntr:{x:hx,y:hy,z:-hz},
    fbl:{x:-hx,y:-hy,z:hz},fbr:{x:hx,y:-hy,z:hz},ftl:{x:-hx,y:hy,z:hz},ftr:{x:hx,y:hy,z:hz}
  };
  const face=(pts,n)=>writer.face(pts.map(tx),[uv(0,0),uv(1,0),uv(1,1),uv(0,1)],rn(n));
  face([corners.nbl,corners.nbr,corners.ntr,corners.ntl],{x:0,y:0,z:-1});
  face([corners.fbl,corners.ftl,corners.ftr,corners.fbr],{x:0,y:0,z:1});
  face([corners.nbl,corners.ntl,corners.ftl,corners.fbl],{x:-1,y:0,z:0});
  face([corners.nbr,corners.fbr,corners.ftr,corners.ntr],{x:1,y:0,z:0});
  face([corners.ntl,corners.ntr,corners.ftr,corners.ftl],{x:0,y:1,z:0});
  face([corners.nbl,corners.fbl,corners.fbr,corners.nbr],{x:0,y:-1,z:0});
}

function addLocalRotatedBoxXToMesh(writer,size,center={x:0,y:0,z:0},rotationX=0){
  const hx=size.x/2,hy=size.y/2,hz=size.z/2;
  if(hx<EPS||hy<EPS||hz<EPS)return;
  const c=Math.cos(rotationX),s=Math.sin(rotationX);
  const tx=p=>({x:center.x+p.x,y:center.y+p.y*c-p.z*s,z:center.z+p.y*s+p.z*c});
  const rn=n=>({x:n.x,y:n.y*c-n.z*s,z:n.y*s+n.z*c});
  const uv=(u,v)=>({u,v});
  const corners={
    nbl:{x:-hx,y:-hy,z:-hz},nbr:{x:hx,y:-hy,z:-hz},ntl:{x:-hx,y:hy,z:-hz},ntr:{x:hx,y:hy,z:-hz},
    fbl:{x:-hx,y:-hy,z:hz},fbr:{x:hx,y:-hy,z:hz},ftl:{x:-hx,y:hy,z:hz},ftr:{x:hx,y:hy,z:hz}
  };
  const face=(pts,n)=>writer.face(pts.map(tx),[uv(0,0),uv(1,0),uv(1,1),uv(0,1)],rn(n));
  face([corners.nbl,corners.nbr,corners.ntr,corners.ntl],{x:0,y:0,z:-1});
  face([corners.fbl,corners.ftl,corners.ftr,corners.fbr],{x:0,y:0,z:1});
  face([corners.nbl,corners.ntl,corners.ftl,corners.fbl],{x:-1,y:0,z:0});
  face([corners.nbr,corners.fbr,corners.ftr,corners.ntr],{x:1,y:0,z:0});
  face([corners.ntl,corners.ntr,corners.ftr,corners.ftl],{x:0,y:1,z:0});
  face([corners.nbl,corners.fbl,corners.fbr,corners.nbr],{x:0,y:-1,z:0});
}

// How the wall's profile carries a window in and out over its height, or null.
function openingBend(building,opening){
  const wall=building.walls?findWall(building,opening.wallId):null,type=wall&&wallTypeFor(building,wall);if(!type)return null;
  const state=profileWallState(building,wall,exteriorWallOutsideSign,isExteriorWall);
  return windowBend(type,state.height,opening,building.wallThickness,Math.sign(state.n.z*state.d.x-state.n.x*state.d.z));
}
export function buildWindowMeshData(building, opening) {
  if(!opening || opening.type!=='window') return null;
  const safe=constrainedOpening(building,opening);
  if(safe.windowStyle==='empty') return null;
  const cfg=building.windowMesh || {};
  const width=Math.max(.02,Number(safe.width)||1);
  const height=Math.max(.02,Number(safe.height)||1);
  const style=['plain','double_hung','four_pane'].includes(safe.windowStyle)?safe.windowStyle:'plain';
  const frameWidth=Math.min(Math.max(.02,Number(cfg.frameWidth)||.08), width*.45, height*.45);
  const frameDepth=Math.max(.02,Number(cfg.frameDepth)||Math.min(.12,building.wallThickness||.18));
  const glassThickness=Math.min(frameDepth*.75,Math.max(.005,Number(cfg.glassThickness)||.018));
  const innerWidth=Math.max(.02,width-frameWidth*2);
  const innerHeight=Math.max(.02,height-frameWidth*2);
  const bend=openingBend(building,safe);
  if(bend||openingShapeFor(building,safe)){
    // Shaped or following a shaped wall: the same parts, cut at the wall's bends.
    const layout=windowLayout(building,{...safe,width,height,windowStyle:style}),mesh=parts=>{const writer=meshWriter();for(const [cells,depth] of parts)for(const f of extrudeFront(cells,height,depth,bend))writer.face(f.points,f.uvs,f.normal);return writer;};
    const collisionDepth=Math.max(.02,Math.min(frameDepth,building.wallThickness||frameDepth));
    return { frame:mesh([[layout.frame,frameDepth],...layout.bars.map(cells=>[cells,frameDepth*.9])]), glass:mesh([[layout.glass,glassThickness]]), style, width, height, frameWidth, frameDepth, glassThickness, innerWidth, innerHeight, custom:true, solids:windowSolids(layout,height,collisionDepth,bend) };
  }

  const frame=meshWriter();
  addLocalBoxToMesh(frame,{x:width,y:frameWidth,z:frameDepth},{x:0,y:(height-frameWidth)/2,z:0});
  addLocalBoxToMesh(frame,{x:width,y:frameWidth,z:frameDepth},{x:0,y:-(height-frameWidth)/2,z:0});
  addLocalBoxToMesh(frame,{x:frameWidth,y:innerHeight,z:frameDepth},{x:-(width-frameWidth)/2,y:0,z:0});
  addLocalBoxToMesh(frame,{x:frameWidth,y:innerHeight,z:frameDepth},{x:(width-frameWidth)/2,y:0,z:0});

  // Style-specific sash/muntin geometry. It stays on the frame surface so the
  // window remains a single frame ArrayMesh plus a single glass surface.
  const muntin=Math.max(.018,Math.min(frameWidth*.55,.045));
  if(style==='double_hung' || style==='four_pane'){
    addLocalBoxToMesh(frame,{x:innerWidth,y:muntin,z:frameDepth*.9},{x:0,y:0,z:0});
  }
  if(style==='four_pane'){
    addLocalBoxToMesh(frame,{x:muntin,y:innerHeight,z:frameDepth*.9},{x:0,y:0,z:0});
  }

  const glass=meshWriter();
  addLocalBoxToMesh(glass,{x:innerWidth,y:innerHeight,z:glassThickness},{x:0,y:0,z:0});
  return { frame, glass, style, width, height, frameWidth, frameDepth, glassThickness, innerWidth, innerHeight };
}


export function buildDoorMeshData(building, opening) {
  if(!opening || opening.type!=='door') return null;
  const safe=constrainedOpening(building,opening);
  if(safe.doorStyle==='empty') return null;
  if(openingShapeFor(building,safe)){
    const layout=shapedDoorLayout(building,safe);
    const extrude=(cells,depth)=>{const writer=meshWriter();for(const faces of Object.values(polygonSlabFaces(cells,depth,depth/2)))for(const f of faces)writer.face(f.points.map(p=>({x:p.x,y:p.z-safe.height/2,z:p.y})),f.uvs,{x:f.normal.x,y:f.normal.z,z:f.normal.y});return writer;};
    const xs=layout.inner.map(p=>p.x),ys=layout.inner.map(p=>p.z);
    return {...layout,custom:true,frame:extrude(layout.frameCells,layout.frameDepth),panel:extrude(layout.panelCells,layout.panelThickness),hardware:meshWriter(),width:safe.width,height:safe.height,style:safe.doorStyle||'room',innerWidth:Math.max(...xs)-Math.min(...xs),innerHeight:Math.max(...ys)-Math.min(...ys),panelCenterY:0};
  }
  if(safe.doorStyle==='rollup')return buildRollupDoorMeshData(building,safe);
  const cfg=building.doorMesh || {};
  const width=Math.max(.02,Number(safe.width)||.9);
  const height=Math.max(.02,Number(safe.height)||2.1);
  const style=['exterior','room','closet','sliding'].includes(safe.doorStyle)?safe.doorStyle:'room';
  const styleFrameScale=style==='exterior'?1.15:style==='closet'?.78:.9;
  const stylePanelScale=style==='exterior'?1.18:style==='closet'?.72:1;
  const frameWidth=Math.min(Math.max(.03,(Number(cfg.frameWidth)||.09)*styleFrameScale),width*.28,height*.18);
  const frameDepth=Math.max(.03,(Number(cfg.frameDepth)||.14)*(style==='exterior'?1.08:style==='closet'?.82:.92));
  const panelThickness=Math.max(.02,(Number(cfg.panelThickness)||.045)*stylePanelScale);
  const detailDepth=Math.max(.005,Number(cfg.detailDepth)||.018);
  const innerWidth=Math.max(.08,width-frameWidth*2);
  const innerHeight=Math.max(.08,height-frameWidth);
  const panelCenterY=-frameWidth/2;

  const frame=meshWriter();
  addLocalBoxToMesh(frame,{x:width,y:frameWidth,z:frameDepth},{x:0,y:(height-frameWidth)/2,z:0});
  addLocalBoxToMesh(frame,{x:frameWidth,y:height-frameWidth,z:frameDepth},{x:-(width-frameWidth)/2,y:-frameWidth/2,z:0});
  addLocalBoxToMesh(frame,{x:frameWidth,y:height-frameWidth,z:frameDepth},{x:(width-frameWidth)/2,y:-frameWidth/2,z:0});

  const panel=meshWriter(),glass=isGlazedDoor(safe)?meshWriter():null,strip=doorLeafCount(safe)===2?meshWriter():null;
  const frontZ=panelThickness/2+detailDepth/2;
  const backZ=-frontZ;
  if(style==='sliding'){
    for(const leaf of slidingLeaves({innerWidth},doorLeafCount(safe)))addSlidingLeaf(panel,null,leaf,{innerHeight,panelThickness,detailDepth,panelCenterY},leaf.x,glass,strip);
  }else if(style==='closet'){
    const {centerGap,leafWidth}=hingedPair(innerWidth);
    addMeetingStrip(strip,-centerGap/2,centerGap,{innerHeight,panelThickness,panelCenterY});
    addLocalBoxToMesh(panel,{x:leafWidth,y:innerHeight,z:panelThickness},{x:-(leafWidth+centerGap)/2,y:panelCenterY,z:0});
    addLocalBoxToMesh(panel,{x:leafWidth,y:innerHeight,z:panelThickness},{x:(leafWidth+centerGap)/2,y:panelCenterY,z:0});
    const bandW=Math.max(.03,leafWidth*.78),bandH=Math.max(.018,Math.min(.035,innerHeight*.025));
    for(const sx of[-1,1]) for(let i=0;i<5;i++){
      const y=panelCenterY+innerHeight*.28-i*innerHeight*.075;
      addLocalBoxToMesh(panel,{x:bandW,y:bandH,z:detailDepth},{x:sx*(leafWidth+centerGap)/2,y,z:frontZ});
      addLocalBoxToMesh(panel,{x:bandW,y:bandH,z:detailDepth},{x:sx*(leafWidth+centerGap)/2,y,z:backZ});
    }
  }else if(doorLeafCount(safe)===2){
    const {centerGap,leafWidth}=hingedPair(innerWidth);
    addMeetingStrip(strip,-centerGap/2,centerGap,{innerHeight,panelThickness,panelCenterY});
    for(const side of ['left','right'])addStyledDoorLeaf(panel,null,style,{leafWidth,innerHeight,panelThickness,detailDepth,panelCenterY},side,(side==='left'?-1:1)*(leafWidth+centerGap)/2,glass);
  }else if(glass){
    addGlazedLeaf(panel,glass,innerWidth,{innerHeight,panelThickness,panelCenterY});
  }else{
    addLocalBoxToMesh(panel,{x:innerWidth,y:innerHeight,z:panelThickness},{x:0,y:panelCenterY,z:0});
    const panelW=innerWidth*(style==='exterior'?.34:.72);
    if(style==='exterior'){
      const panelH=Math.max(.06,innerHeight*.245);
      for(const x of[-innerWidth*.22,innerWidth*.22]){
        addLocalBoxToMesh(panel,{x:panelW,y:panelH,z:detailDepth},{x,y:panelCenterY+innerHeight*.22,z:frontZ});
        addLocalBoxToMesh(panel,{x:panelW,y:panelH,z:detailDepth},{x,y:panelCenterY+innerHeight*.22,z:backZ});
        addLocalBoxToMesh(panel,{x:panelW,y:panelH*1.12,z:detailDepth},{x,y:panelCenterY-innerHeight*.20,z:frontZ});
        addLocalBoxToMesh(panel,{x:panelW,y:panelH*1.12,z:detailDepth},{x,y:panelCenterY-innerHeight*.20,z:backZ});
      }
    }else{
      addLocalBoxToMesh(panel,{x:panelW,y:innerHeight*.24,z:detailDepth},{x:0,y:panelCenterY+innerHeight*.20,z:frontZ});
      addLocalBoxToMesh(panel,{x:panelW,y:innerHeight*.24,z:detailDepth},{x:0,y:panelCenterY+innerHeight*.20,z:backZ});
      addLocalBoxToMesh(panel,{x:panelW,y:innerHeight*.32,z:detailDepth},{x:0,y:panelCenterY-innerHeight*.22,z:frontZ});
      addLocalBoxToMesh(panel,{x:panelW,y:innerHeight*.32,z:detailDepth},{x:0,y:panelCenterY-innerHeight*.22,z:backZ});
    }
  }

  const hardware=meshWriter();
  if(style==='sliding'){
    for(const leaf of slidingLeaves({innerWidth},doorLeafCount(safe)))addSlidingLeaf(null,hardware,leaf,{innerHeight,panelThickness,detailDepth,panelCenterY},leaf.x);
  }else if(style==='closet'){
    const handleX=Math.min(.08,innerWidth*.12),handleY=panelCenterY;
    const handleZ=panelThickness/2+.02;
    for(const z of [handleZ,-handleZ]){
      addLocalBoxToMesh(hardware,{x:.025,y:.18,z:.028},{x:-handleX,y:handleY,z});
      addLocalBoxToMesh(hardware,{x:.025,y:.18,z:.028},{x:handleX,y:handleY,z});
    }
  }else if(doorLeafCount(safe)===2){
    const {centerGap,leafWidth}=hingedPair(innerWidth);
    for(const side of ['left','right'])addStyledDoorLeaf(null,hardware,style,{leafWidth,innerHeight,panelThickness,detailDepth,panelCenterY},side,(side==='left'?-1:1)*(leafWidth+centerGap)/2);
  }else{
    const knobX=innerWidth/2-Math.min(.11,innerWidth*.14);
    const knobY=panelCenterY-Math.min(.08,innerHeight*.04);
    const k=style==='exterior'?.065:.055;
    const knobZ=panelThickness/2+k*.38;
    addLocalBoxToMesh(hardware,{x:k,y:k,z:k},{x:knobX,y:knobY,z:knobZ});
    addLocalBoxToMesh(hardware,{x:k,y:k,z:k},{x:knobX,y:knobY,z:-knobZ});
  }
  return { frame, panel, hardware, ...(glass?{glass}:{}), ...(strip?{strip}:{}), width, height, style, frameWidth, frameDepth, panelThickness, detailDepth, innerWidth, innerHeight, panelCenterY };
}


// Roll-up (overhead) door: side guides as the frame, a ribbed curtain pivoted
// at the opening top that hangs down by the closed height ((1 - openFraction)
// x height), and a drum housing on the inside wall face above the opening.
export function buildRollupDoorMeshData(building,safe){
  const width=Math.max(.5,Number(safe.width)||3),height=Math.max(.5,Number(safe.height)||3),guide=.08,depth=.12;
  const open=Math.max(0,Math.min(1,Number(safe.openFraction)||0)),closed=height*(1-open),innerWidth=width-2*guide,curtainThickness=.04;
  const frame=meshWriter();
  for(const sx of [-1,1])addLocalBoxToMesh(frame,{x:guide,y:height,z:depth},{x:sx*(width-guide)/2,y:0,z:0});
  const curtain=meshWriter();
  if(closed>.01){
    addLocalBoxToMesh(curtain,{x:innerWidth,y:closed,z:curtainThickness},{x:0,y:-closed/2,z:0});
    for(let y=.1;y<closed-.02;y+=.1)for(const z of [1,-1])addLocalBoxToMesh(curtain,{x:innerWidth,y:.012,z:.008},{x:0,y:-y,z:z*(curtainThickness/2+.004)});
    for(const z of [1,-1])addLocalBoxToMesh(curtain,{x:innerWidth,y:.05,z:.012},{x:0,y:-closed+.025,z:z*(curtainThickness/2+.006)});
  }
  const wall=findWall(building,safe.wallId),outside=wall&&isExteriorWall(building,wall)?exteriorWallOutsideSign(building,wall):-1;
  const insideSign=outside>0?-1:1,thickness=Number(building.wallThickness)||.18,housing={x:width+.1,y:.42,z:.42};
  return {custom:false,style:'rollup',frame,curtain,width,height,openFraction:open,closed,innerWidth,innerHeight:height,curtainThickness,
    housing,housingPos:{x:0,y:height+housing.y/2,z:insideSign*(thickness/2+housing.z/2)},insideSign,frameDepth:depth,panelThickness:curtainThickness,panelCenterY:0};
}

// One leaf of a double exterior or room door, centred at ox: the style's raised
// panels on both faces and a knob near the meeting edge (+X on the left leaf).
// A glazed leaf: 9 cm stiles and top rail, a 20 cm kick rail and one 12 mm pane.
// The pane fills the leaf's middle, so the leaf still collides as one box.
// The two leaves of a hinged pair stand a little apart. The left one carries a
// thinner strip across that distance and MEETING_LAP into the other leaf: the
// closed pair shows a groove, not a slit, and either leaf can open first. The
// strip has the frame's material, or the two leaves would look like one slab.
const MEETING_LAP=.002;
export function hingedPair(innerWidth){
  const centerGap=Math.min(.025,innerWidth*.04);
  return {centerGap,leafWidth:Math.max(.03,(innerWidth-centerGap)/2)};
}
function addMeetingStrip(writer,x,gap,{innerHeight,panelThickness,panelCenterY}){
  const width=gap+MEETING_LAP;
  addLocalBoxToMesh(writer,{x:width,y:innerHeight,z:panelThickness*.5},{x:x+width/2,y:panelCenterY,z:0});
}
function addGlazedLeaf(panel,glass,width,{innerHeight,panelThickness,panelCenterY},cx=0){
  const stile=Math.min(.09,width*.2),top=Math.min(.09,innerHeight*.12),kick=Math.min(.2,innerHeight*.15),y0=panelCenterY-innerHeight/2,paneH=innerHeight-top-kick,paneY=y0+kick+paneH/2,paneW=width-stile*2;
  for(const sx of [-1,1])addLocalBoxToMesh(panel,{x:stile,y:innerHeight,z:panelThickness},{x:cx+sx*(width-stile)/2,y:panelCenterY,z:0});
  addLocalBoxToMesh(panel,{x:paneW,y:top,z:panelThickness},{x:cx,y:y0+innerHeight-top/2,z:0});
  addLocalBoxToMesh(panel,{x:paneW,y:kick,z:panelThickness},{x:cx,y:y0+kick/2,z:0});
  addLocalBoxToMesh(glass,{x:paneW,y:paneH,z:Math.min(.012,panelThickness*.5)},{x:cx,y:paneY,z:0});
}
function addStyledDoorLeaf(panel,hardware,style,{leafWidth,innerHeight,panelThickness,detailDepth,panelCenterY},side,ox=0,glass=null){
  const frontZ=panelThickness/2+detailDepth/2,backZ=-frontZ;
  if(panel&&glass)addGlazedLeaf(panel,glass,leafWidth,{innerHeight,panelThickness,panelCenterY},ox);
  else if(panel){
    addLocalBoxToMesh(panel,{x:leafWidth,y:innerHeight,z:panelThickness},{x:ox,y:panelCenterY,z:0});
    const panelW=leafWidth*(style==='exterior'?.68:.72);
    const rows=style==='exterior'?[[innerHeight*.245,.22],[innerHeight*.245*1.12,-.20]]:[[innerHeight*.24,.20],[innerHeight*.32,-.22]];
    for(const [h,at] of rows)for(const z of [frontZ,backZ])addLocalBoxToMesh(panel,{x:panelW,y:Math.max(.06,h),z:detailDepth},{x:ox,y:panelCenterY+innerHeight*at,z});
  }
  if(hardware){
    const k=style==='exterior'?.065:.055,inset=Math.min(.11,leafWidth*.14),knobX=ox+(side==='left'?1:-1)*(leafWidth/2-inset);
    const knobY=panelCenterY-Math.min(.08,innerHeight*.04),knobZ=panelThickness/2+k*.38;
    for(const z of [knobZ,-knobZ])addLocalBoxToMesh(hardware,{x:k,y:k,z:k},{x:knobX,y:knobY,z});
  }
}
// Double exterior/room doors (leaves: 2) export like closet pairs: each leaf in
// its own hinge's local coordinates.
// Sliding (pocket) doors: one leaf, or two that part in the middle. Each leaf
// slides along the wall (local X) by `travel` toward `dir`, into the wall. The
// left leaf of a pair has a meeting strip as wide as `strip`; `travel` clears it.
export function slidingLeaves({innerWidth},count){
  if(count!==2)return [{x:0,width:innerWidth,travel:innerWidth,dir:-1}];
  const gap=Math.min(.012,innerWidth*.02),width=Math.max(.03,(innerWidth-gap)/2),travel=width+gap+MEETING_LAP;
  return [{x:-(width+gap)/2,width,travel,dir:-1,strip:gap},{x:(width+gap)/2,width,travel,dir:1}];
}
// A flat leaf with a recessed-pull look: a slim vertical bar on both faces at the leading edge.
function addSlidingLeaf(panel,hardware,leaf,{innerHeight,panelThickness,detailDepth,panelCenterY},cx=0,glass=null,strip=null){
  if(panel&&glass)addGlazedLeaf(panel,glass,leaf.width,{innerHeight,panelThickness,panelCenterY},cx);
  else if(panel){
    addLocalBoxToMesh(panel,{x:leaf.width,y:innerHeight,z:panelThickness},{x:cx,y:panelCenterY,z:0});
    const railH=Math.max(.03,Math.min(.06,innerHeight*.03));
    for(const z of [panelThickness/2+detailDepth/2,-(panelThickness/2+detailDepth/2)])addLocalBoxToMesh(panel,{x:leaf.width*.9,y:railH,z:detailDepth},{x:cx,y:panelCenterY,z});
  }
  if(strip&&leaf.strip)addMeetingStrip(strip,cx+leaf.width/2,leaf.strip,{innerHeight,panelThickness,panelCenterY});
  if(hardware){
    const pullX=cx-leaf.dir*(leaf.width/2-Math.min(.06,leaf.width*.12)),pullZ=panelThickness/2+.008;
    for(const z of [pullZ,-pullZ])addLocalBoxToMesh(hardware,{x:.022,y:Math.min(.32,innerHeight*.16),z:.016},{x:pullX,y:panelCenterY,z});
  }
}

export function buildDoubleDoorLeafMeshData(building,opening){
  const base=buildDoorMeshData(building,opening);
  if(!base||base.custom||doorLeafCount(opening)!==2)return null;
  if(base.style==='closet')return buildClosetDoorLeafMeshData(building,opening);
  const {centerGap,leafWidth}=hingedPair(base.innerWidth);
  const makeLeaf=side=>{const panel=meshWriter(),hardware=meshWriter(),glass=base.glass?meshWriter():null,strip=side==='left'?meshWriter():null;addStyledDoorLeaf(panel,hardware,base.style,{...base,leafWidth},side,0,glass);if(strip)addMeetingStrip(strip,leafWidth/2,centerGap,base);return {panel,hardware,glass,strip};};
  return {...base,centerGap,leafWidth,left:makeLeaf('left'),right:makeLeaf('right')};
}

// Closet doors are exported as two independently hinged leaves. This helper
// rebuilds each half in hinge-local coordinates while retaining the same
// two-sided slat detailing and hardware used by the full-door preview mesh.
export function buildClosetDoorLeafMeshData(building, opening) {
  const base=buildDoorMeshData(building,opening);
  if(!base || base.style!=='closet') return null;
  const {centerGap,leafWidth}=hingedPair(base.innerWidth);
  const makeLeaf=(side)=>{
    const panel=meshWriter();
    const hardware=meshWriter();
    addLocalBoxToMesh(panel,{x:leafWidth,y:base.innerHeight,z:base.panelThickness},{x:0,y:base.panelCenterY,z:0});
    const strip=side==='left'?meshWriter():null;if(strip)addMeetingStrip(strip,leafWidth/2,centerGap,base);

    const frontZ=base.panelThickness/2+base.detailDepth/2;
    const backZ=-frontZ;
    const bandW=Math.max(.03,leafWidth*.78);
    const bandH=Math.max(.018,Math.min(.035,base.innerHeight*.025));
    for(let i=0;i<5;i++){
      const y=base.panelCenterY+base.innerHeight*.28-i*base.innerHeight*.075;
      addLocalBoxToMesh(panel,{x:bandW,y:bandH,z:base.detailDepth},{x:0,y,z:frontZ});
      addLocalBoxToMesh(panel,{x:bandW,y:bandH,z:base.detailDepth},{x:0,y,z:backZ});
    }

    // Handle goes near the meeting edge: +X on the left leaf, -X on the right.
    const inset=Math.min(.08,leafWidth*.18);
    const handleX=side==='left' ? leafWidth/2-inset : -leafWidth/2+inset;
    const handleZ=base.panelThickness/2+.02;
    for(const z of [handleZ,-handleZ]){
      addLocalBoxToMesh(hardware,{x:.025,y:.18,z:.028},{x:handleX,y:base.panelCenterY,z});
    }
    return {panel,hardware,strip};
  };
  return { ...base, centerGap, leafWidth, left:makeLeaf('left'), right:makeLeaf('right') };
}

function hasEndpointWallJoin(building, wall, atStart) {
  // Treat both endpoint-to-endpoint corners and T-junctions as joined. Visual
  // end caps at either kind of join can become a thin visible strip or z-fight
  // against the receiving wall, so the unified meshes omit them.
  const p=atStart?wall.a:wall.b;
  for(const other of building.walls){
    if(other===wall || other.id===wall.id) continue;
    const oL=wallLength(other);
    if(oL<EPS) continue;
    const tx=other.b.x-other.a.x, tz=other.b.z-other.a.z;
    const t=Math.max(0,Math.min(1,((p.x-other.a.x)*tx+(p.z-other.a.z)*tz)/(oL*oL)));
    const qx=other.a.x+tx*t, qz=other.a.z+tz*t;
    if(Math.hypot(p.x-qx,p.z-qz)<=JOIN_EPS) return true;
  }
  return false;
}

// Exterior walls that lie on closed endpoint-connected loops. Open chains
// (parapets ending against a tower, free-standing screens) would otherwise add
// stray crossings to the even/odd test and flip the outside side of unrelated
// walls. Floors without any closed loop keep every exterior wall, as before.
const loopWallCache=new WeakMap();
function exteriorLoopWalls(building){
  const cached=loopWallCache.get(building);
  if(cached&&cached.walls===building.walls)return cached.result;
  const exterior=building.walls.filter(w=>isExteriorWall(building,w)&&wallLength(w)>EPS);
  const key=p=>`${Math.round(p.x/JOIN_EPS)},${Math.round(p.z/JOIN_EPS)}`;
  const degree=new Map(),alive=new Set(exterior);
  for(const w of exterior)for(const p of [w.a,w.b])degree.set(key(p),(degree.get(key(p))||0)+1);
  for(let changed=true;changed;){
    changed=false;
    for(const w of alive)if(degree.get(key(w.a))<2||degree.get(key(w.b))<2){
      alive.delete(w);for(const p of [w.a,w.b])degree.set(key(p),degree.get(key(p))-1);changed=true;
    }
  }
  const result=alive.size?[...alive]:exterior;
  loopWallCache.set(building,{walls:building.walls,result});
  return result;
}

export function pointInExteriorFootprint(building, point) {
  // Even/odd ray casting works directly on the unordered exterior wall set,
  // so concave L/U-shaped footprints do not require a pre-sorted polygon loop.
  let inside=false;
  for(const edge of exteriorLoopWalls(building)){
    const a=edge.a,b=edge.b;
    if(Math.abs(a.z-b.z)<EPS) continue;
    const crosses=(a.z>point.z)!==(b.z>point.z);
    if(!crosses) continue;
    const x=a.x+(point.z-a.z)*(b.x-a.x)/(b.z-a.z);
    if(x>point.x) inside=!inside;
  }
  return inside;
}

// Doors in outside walls: where the Threshold marker stands (the door's foot
// on the wall's outer face, building metres) and which way is out. For games
// that place ramps, steps, door markers or AI goals at the entrances.
export function exteriorDoors(building){
  return (building.floors||[]).flatMap((f,i)=>{
    const view=floorView(building,i),y=floorElevation(building,i);
    return view.openings.flatMap(raw=>{
      if(raw.type!=='door')return [];
      const o=constrainedOpening(view,raw),wall=findWall(view,o.wallId),L=wall?wallLength(wall):0;
      if(L<=EPS||!isExteriorWall(view,wall))return [];
      const out=exteriorWallOutsideSign(view,wall),n={x:-out*(wall.b.z-wall.a.z)/L,z:out*(wall.b.x-wall.a.x)/L},c=openingAnchor(view,o),half=(Number(view.wallThickness)||.18)/2,r=v=>Math.round(v*1e6)/1e6+0;
      return [{id:o.id,floorId:f.id,label:o.label||'',doorStyle:o.doorStyle||'room',width:o.width,height:o.height,mainEntrance:o.mainEntrance===true,threshold:{x:r(c.x+n.x*half),y:r(y),z:r(c.z+n.z*half)},outwardNormal:{x:r(n.x),y:0,z:r(n.z)}}];
    });
  });
}
export function exteriorWallOutsideSign(building, wall) {
  const L=wallLength(wall);
  if(L<EPS) return 1;
  const d={x:(wall.b.x-wall.a.x)/L,z:(wall.b.z-wall.a.z)/L};
  const n={x:-d.z,z:d.x};
  const mid={x:(wall.a.x+wall.b.x)/2,z:(wall.a.z+wall.b.z)/2};
  const probe=Math.max((Number(building.wallThickness)||.18)*.8,.05);
  const plus={x:mid.x+n.x*probe,z:mid.z+n.z*probe};
  const minus={x:mid.x-n.x*probe,z:mid.z-n.z*probe};
  const plusInside=pointInExteriorFootprint(building,plus);
  const minusInside=pointInExteriorFootprint(building,minus);

  // The side outside the closed exterior footprint is the siding face.
  if(plusInside!==minusInside) return plusInside ? -1 : 1;

  // Degenerate/open exterior wall sets cannot be classified by containment.
  // Keep the old bounds/centroid fallback so partially constructed buildings
  // still preview/export sensibly until their shell is closed.
  const b=boundsOfBuilding(building);
  const near=(a,v)=>Math.abs(a-v)<=JOIN_EPS;
  let outward=null;
  if(near(wall.a.x,b.minX)&&near(wall.b.x,b.minX)) outward={x:-1,z:0};
  else if(near(wall.a.x,b.maxX)&&near(wall.b.x,b.maxX)) outward={x:1,z:0};
  else if(near(wall.a.z,b.minZ)&&near(wall.b.z,b.minZ)) outward={x:0,z:-1};
  else if(near(wall.a.z,b.maxZ)&&near(wall.b.z,b.maxZ)) outward={x:0,z:1};
  if(!outward){
    const center={x:(b.minX+b.maxX)/2,z:(b.minZ+b.maxZ)/2};
    outward={x:mid.x-center.x,z:mid.z-center.z};
    const ol=Math.hypot(outward.x,outward.z)||1;
    outward.x/=ol; outward.z/=ol;
  }
  return (n.x*outward.x+n.z*outward.z)>=0 ? 1 : -1;
}

function addExteriorWallBoxToMeshes(outsideWriter, insideWriter, edgeWriter, building, wall, seg) {
  const L=wallLength(wall);
  if(L<EPS) return;
  const d={x:(wall.b.x-wall.a.x)/L,z:(wall.b.z-wall.a.z)/L};
  const n={x:-d.z,z:d.x};
  const ht=building.wallThickness/2;
  const s0=seg.start,s1=seg.end,y0=seg.bottom,y1=seg.top;
  if(s1-s0<EPS || y1-y0<EPS) return;
  const centerAt=s=>({x:wall.a.x+d.x*s,z:wall.a.z+d.z*s});
  const a=centerAt(s0), b=centerAt(s1);
  const p=(c,side,y)=>({x:c.x+n.x*ht*side,y,z:c.z+n.z*ht*side});
  const a0m=p(a,-1,y0), b0m=p(b,-1,y0), a1m=p(a,-1,y1), b1m=p(b,-1,y1);
  const a0p=p(a, 1,y0), b0p=p(b, 1,y0), a1p=p(a, 1,y1), b1p=p(b, 1,y1);
  const minusFace=[a0m,b0m,b1m,a1m];
  const minusUv=[{u:s0,v:y0},{u:s1,v:y0},{u:s1,v:y1},{u:s0,v:y1}];
  const plusFace=[a0p,a1p,b1p,b0p];
  const plusUv=[{u:s0,v:y0},{u:s0,v:y1},{u:s1,v:y1},{u:s1,v:y0}];
  const outsideSign=exteriorWallOutsideSign(building,wall);

  if(outsideSign<0){
    outsideWriter.face(minusFace,minusUv,{x:-n.x,y:0,z:-n.z},'side');
    insideWriter.face(plusFace,plusUv,{x:n.x,y:0,z:n.z},'side');
  }else{
    outsideWriter.face(plusFace,plusUv,{x:n.x,y:0,z:n.z},'side');
    insideWriter.face(minusFace,minusUv,{x:-n.x,y:0,z:-n.z},'side');
  }

  // Horizontal thickness faces and opening reveals/jambs deliberately live in
  // their own mesh. Assigning siding to OutsideFaces or plaster to InsideFaces
  // therefore cannot repaint the wall thickness around windows and doors.
  edgeWriter.face([a1m,b1m,b1p,a1p],[{u:s0,v:-ht},{u:s1,v:-ht},{u:s1,v:ht},{u:s0,v:ht}],{x:0,y:1,z:0},'cap');
  edgeWriter.face([a0m,a0p,b0p,b0m],[{u:s0,v:-ht},{u:s0,v:ht},{u:s1,v:ht},{u:s1,v:-ht}],{x:0,y:-1,z:0},'cap');

  const startsAtEndpoint=seg.start<=EPS || seg.start<0;
  const endsAtEndpoint=seg.end>=L-EPS || seg.end>L;
  {
    edgeWriter.face([a0m,a1m,a1p,a0p],[{u:-ht,v:y0},{u:-ht,v:y1},{u:ht,v:y1},{u:ht,v:y0}],{x:-d.x,y:0,z:-d.z},'end');
  }
  {
    edgeWriter.face([b0m,b0p,b1p,b1m],[{u:-ht,v:y0},{u:ht,v:y0},{u:ht,v:y1},{u:-ht,v:y1}],{x:d.x,y:0,z:d.z},'end');
  }
}

function addExteriorStorySkirt(outsideWriter, insideWriter, building, wall, depth) {
  const skirt=Math.max(0,Number(depth)||0);
  const L=wallLength(wall);
  if(skirt<=EPS||L<EPS)return;
  const d={x:(wall.b.x-wall.a.x)/L,z:(wall.b.z-wall.a.z)/L};
  const n={x:-d.z,z:d.x};
  const ht=building.wallThickness/2;
  // Match the normal wall corner/T-junction extension rules so the cover meets
  // cleanly at exterior corners without changing the actual wall collision.
  const s0=endpointJoinOffset(building,wall,true,true);
  const s1=L+endpointJoinOffset(building,wall,false,true);
  if(s1-s0<EPS)return;
  const centerAt=s=>({x:wall.a.x+d.x*s,z:wall.a.z+d.z*s});
  const a=centerAt(s0),b=centerAt(s1);
  const outsideSide=exteriorWallOutsideSign(building,wall);
  const y0=-skirt,y1=0;
  const uv=[{u:s0,v:y0},{u:s1,v:y0},{u:s1,v:y1},{u:s0,v:y1}];

  const faceAtSide=side=>{
    const point=(c,y)=>({x:c.x+n.x*ht*side,y,z:c.z+n.z*ht*side});
    return [point(a,y0),point(b,y0),point(b,y1),point(a,y1)];
  };

  // The slab-thickness band is part of the exterior shell visually, so cover
  // it on BOTH sides of an exterior wall. Previously only OutsideFaces got the
  // skirt, which made the facade correct but left a 1-floorThickness horizontal
  // hole when viewing the same exterior wall from indoors.
  outsideWriter.face(
    faceAtSide(outsideSide),uv,
    {x:n.x*outsideSide,y:0,z:n.z*outsideSide},'side'
  );
  insideWriter.face(
    faceAtSide(-outsideSide),uv,
    {x:-n.x*outsideSide,y:0,z:-n.z*outsideSide},'side'
  );
}

function addInteriorStorySkirt(sideAWriter, sideBWriter, building, wall, depth) {
  const skirt=Math.max(0,Number(depth)||0);
  const L=wallLength(wall);
  if(skirt<=EPS||L<EPS)return;
  const d={x:(wall.b.x-wall.a.x)/L,z:(wall.b.z-wall.a.z)/L};
  const n={x:-d.z,z:d.x};
  const ht=building.wallThickness/2;
  // Use the same endpoint extension/trim rules as the wall above so the seam
  // filler does not introduce little gaps at corners or T-junctions.
  const s0=endpointJoinOffset(building,wall,true,true);
  const s1=L+endpointJoinOffset(building,wall,false,true);
  if(s1-s0<EPS)return;
  const centerAt=s=>({x:wall.a.x+d.x*s,z:wall.a.z+d.z*s});
  const a=centerAt(s0),b=centerAt(s1),y0=-skirt,y1=0;
  const p=(c,side,y)=>({x:c.x+n.x*ht*side,y,z:c.z+n.z*ht*side});
  const a0m=p(a,-1,y0),b0m=p(b,-1,y0),a1m=p(a,-1,y1),b1m=p(b,-1,y1);
  const a0p=p(a,1,y0),b0p=p(b,1,y0),a1p=p(a,1,y1),b1p=p(b,1,y1);
  sideAWriter.face([a0m,b0m,b1m,a1m],[{u:s0,v:y0},{u:s1,v:y0},{u:s1,v:y1},{u:s0,v:y1}],{x:-n.x,y:0,z:-n.z},'side');
  sideBWriter.face([a0p,a1p,b1p,b0p],[{u:s0,v:y0},{u:s0,v:y1},{u:s1,v:y1},{u:s1,v:y0}],{x:n.x,y:0,z:n.z},'side');
}

function addGablePrismToMesh(writer, orient, fixedCoord, spanMin, spanMax, center, wallY, ridgeY, thickness) {
  const ht=thickness/2;
  if (orient === 'x') {
    for (const side of [-1,1]) {
      const x=fixedCoord+side*ht;
      writer.face([
        {x,y:wallY,z:spanMin},{x,y:wallY,z:spanMax},{x,y:ridgeY,z:center}
      ],[
        {u:spanMin,v:wallY},{u:spanMax,v:wallY},{u:center,v:ridgeY}
      ],{x:side,y:0,z:0});
    }
    const xm=fixedCoord-ht,xp=fixedCoord+ht;
    writer.face([{x:xm,y:wallY,z:spanMin},{x:xp,y:wallY,z:spanMin},{x:xp,y:ridgeY,z:center},{x:xm,y:ridgeY,z:center}],
      [{u:-ht,v:wallY},{u:ht,v:wallY},{u:ht,v:ridgeY},{u:-ht,v:ridgeY}],{x:0,y:0,z:-1});
    writer.face([{x:xm,y:wallY,z:spanMax},{x:xm,y:ridgeY,z:center},{x:xp,y:ridgeY,z:center},{x:xp,y:wallY,z:spanMax}],
      [{u:-ht,v:wallY},{u:-ht,v:ridgeY},{u:ht,v:ridgeY},{u:ht,v:wallY}],{x:0,y:0,z:1});
    writer.face([{x:xm,y:wallY,z:spanMin},{x:xm,y:wallY,z:spanMax},{x:xp,y:wallY,z:spanMax},{x:xp,y:wallY,z:spanMin}],
      [{u:spanMin,v:-ht},{u:spanMax,v:-ht},{u:spanMax,v:ht},{u:spanMin,v:ht}],{x:0,y:-1,z:0});
  } else {
    for (const side of [-1,1]) {
      const z=fixedCoord+side*ht;
      writer.face([
        {x:spanMin,y:wallY,z},{x:spanMax,y:wallY,z},{x:center,y:ridgeY,z}
      ],[
        {u:spanMin,v:wallY},{u:spanMax,v:wallY},{u:center,v:ridgeY}
      ],{x:0,y:0,z:side});
    }
    const zm=fixedCoord-ht,zp=fixedCoord+ht;
    writer.face([{x:spanMin,y:wallY,z:zm},{x:center,y:ridgeY,z:zm},{x:center,y:ridgeY,z:zp},{x:spanMin,y:wallY,z:zp}],
      [{u:-ht,v:wallY},{u:-ht,v:ridgeY},{u:ht,v:ridgeY},{u:ht,v:wallY}],{x:-1,y:0.5,z:0});
    writer.face([{x:spanMax,y:wallY,z:zm},{x:spanMax,y:wallY,z:zp},{x:center,y:ridgeY,z:zp},{x:center,y:ridgeY,z:zm}],
      [{u:-ht,v:wallY},{u:ht,v:wallY},{u:ht,v:ridgeY},{u:-ht,v:ridgeY}],{x:1,y:0.5,z:0});
    writer.face([{x:spanMin,y:wallY,z:zm},{x:spanMin,y:wallY,z:zp},{x:spanMax,y:wallY,z:zp},{x:spanMax,y:wallY,z:zm}],
      [{u:spanMin,v:-ht},{u:spanMin,v:ht},{u:spanMax,v:ht},{u:spanMax,v:-ht}],{x:0,y:-1,z:0});
  }
}

function addGablePrismToSplitMeshes(outsideWriter, insideWriter, edgeWriter, orient, fixedCoord, spanMin, spanMax, center, wallY, ridgeY, thickness, outsideSide) {
  const ht=thickness/2;
  if (orient === 'x') {
    const faces={};
    for (const side of [-1,1]) {
      const x=fixedCoord+side*ht;
      faces[side]=[
        {x,y:wallY,z:spanMin},{x,y:wallY,z:spanMax},{x,y:ridgeY,z:center}
      ];
    }
    const uv=[{u:spanMin,v:wallY},{u:spanMax,v:wallY},{u:center,v:ridgeY}];
    outsideWriter.face(faces[outsideSide],uv,{x:outsideSide,y:0,z:0});
    insideWriter.face(faces[-outsideSide],uv,{x:-outsideSide,y:0,z:0});

    const xm=fixedCoord-ht,xp=fixedCoord+ht;
    edgeWriter.face([{x:xm,y:wallY,z:spanMin},{x:xp,y:wallY,z:spanMin},{x:xp,y:ridgeY,z:center},{x:xm,y:ridgeY,z:center}],
      [{u:-ht,v:wallY},{u:ht,v:wallY},{u:ht,v:ridgeY},{u:-ht,v:ridgeY}],{x:0,y:0,z:-1});
    edgeWriter.face([{x:xm,y:wallY,z:spanMax},{x:xm,y:ridgeY,z:center},{x:xp,y:ridgeY,z:center},{x:xp,y:wallY,z:spanMax}],
      [{u:-ht,v:wallY},{u:-ht,v:ridgeY},{u:ht,v:ridgeY},{u:ht,v:wallY}],{x:0,y:0,z:1});
    edgeWriter.face([{x:xm,y:wallY,z:spanMin},{x:xm,y:wallY,z:spanMax},{x:xp,y:wallY,z:spanMax},{x:xp,y:wallY,z:spanMin}],
      [{u:spanMin,v:-ht},{u:spanMax,v:-ht},{u:spanMax,v:ht},{u:spanMin,v:ht}],{x:0,y:-1,z:0});
  } else {
    const faces={};
    for (const side of [-1,1]) {
      const z=fixedCoord+side*ht;
      faces[side]=[
        {x:spanMin,y:wallY,z},{x:spanMax,y:wallY,z},{x:center,y:ridgeY,z}
      ];
    }
    const uv=[{u:spanMin,v:wallY},{u:spanMax,v:wallY},{u:center,v:ridgeY}];
    outsideWriter.face(faces[outsideSide],uv,{x:0,y:0,z:outsideSide});
    insideWriter.face(faces[-outsideSide],uv,{x:0,y:0,z:-outsideSide});

    const zm=fixedCoord-ht,zp=fixedCoord+ht;
    edgeWriter.face([{x:spanMin,y:wallY,z:zm},{x:center,y:ridgeY,z:zm},{x:center,y:ridgeY,z:zp},{x:spanMin,y:wallY,z:zp}],
      [{u:-ht,v:wallY},{u:-ht,v:ridgeY},{u:ht,v:ridgeY},{u:ht,v:wallY}],{x:-1,y:0.5,z:0});
    edgeWriter.face([{x:spanMax,y:wallY,z:zm},{x:spanMax,y:wallY,z:zp},{x:center,y:ridgeY,z:zp},{x:center,y:ridgeY,z:zm}],
      [{u:-ht,v:wallY},{u:ht,v:wallY},{u:ht,v:ridgeY},{u:-ht,v:ridgeY}],{x:1,y:0.5,z:0});
    edgeWriter.face([{x:spanMin,y:wallY,z:zm},{x:spanMin,y:wallY,z:zp},{x:spanMax,y:wallY,z:zp},{x:spanMax,y:wallY,z:zm}],
      [{u:spanMin,v:-ht},{u:spanMin,v:ht},{u:spanMax,v:ht},{u:spanMax,v:-ht}],{x:0,y:-1,z:0});
  }
}

// Nonrectangular openings share the solid/union path with shaped walls.
export const hasProfileWalls=building=>building.walls.some(w=>!!wallTypeFor(building,w))||(building.openings||[]).some(o=>!!openingShapeFor(building,o));
export function openingAnchor(building,opening){
  const wall=findWall(building,opening.wallId),p=pointOnWall(wall,opening.t);if(!wallTypeFor(building,wall))return p;
  const state=profileWallState(building,wall,exteriorWallOutsideSign,isExteriorWall),y=(opening.type==='window'?(opening.sill||0):0)+opening.height/2;
  const shape=sampleWallType(state.type,y/state.height,building.wallThickness);
  return {x:p.x+state.n.x*shape.offset,z:p.z+state.n.z*shape.offset};
}
// The shaped walls of a story as convex solids (corner points), for engines
// whose collision is made of convex pieces. Slivers under 2 mm are left out:
// their neighbours cover them, and Unreal drops a mesh's hulls over one flat piece.
export function profileWallPieces(building){
  const thin=solid=>{const points=solid.faces.flatMap(f=>f.points);return solid.faces.some(({normal:n,points:[o]})=>points.every(p=>Math.abs((p.x-o.x)*n.x+(p.y-o.y)*n.y+(p.z-o.z)*n.z)<.002));};
  return hasProfileWalls(building)?profileWallSolids(building,exteriorWallOutsideSign,isExteriorWall).filter(solid=>!thin(solid)).map(solid=>{
    const points=[];for(const f of solid.faces)for(const p of f.points)if(!points.some(q=>Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z)<1e-5))points.push(p);
    return points;
  }):[];
}
export function buildProfileMeshData(building){
  const meshes=Object.fromEntries(['outside','inside','exteriorEdges','sideA','sideB','interiorEdges'].map(k=>[k,meshWriter()]));
  const solids=profileWallSolids(building,exteriorWallOutsideSign,isExteriorWall);
  // The story-seam skirt's underside lies exactly on the lower story's slab
  // underside, so it would z-fight with that ceiling. The Standard wall path
  // never emits it; skip it here too (collision is unaffected).
  const skirt=Number(building.storyFloorSkirt??building.exteriorFloorSkirt)||0;
  const skirtUnderside=face=>skirt>EPS&&face.normal.y<-1+1e-6&&face.points.every(p=>Math.abs(p.y+skirt)<1e-6);
  for(const solid of solids){
    const wall=building.walls[solid.wallIndex],length=wallLength(wall),raw={x:-(wall.b.z-wall.a.z)/length,z:(wall.b.x-wall.a.x)/length},sign=exteriorWallOutsideSign(building,wall);
    for(const face of solid.faces){
      if(skirtUnderside(face))continue;
      let key=solid.exterior?'exteriorEdges':'interiorEdges';
      if(face.tag!=='edge')key=solid.exterior?((face.normal.x*raw.x+face.normal.z*raw.z)*sign>0?'outside':'inside'):(face.normal.x*raw.x+face.normal.z*raw.z<0?'sideA':'sideB');
      unionFaceWriter(meshes[key],solid.ownerIndex,solids).face(face.points,face.uvs,face.normal);
    }
  }
  return meshes;
}

function wallUnionSolids(building) {
  return building.walls.flatMap((wall,ownerIndex)=>{
    const segments=splitWallIntoSolidSegments(building,wall);
    const skirt=Number(building.storyFloorSkirt ?? building.exteriorFloorSkirt)||0;
    if(skirt>EPS)segments.push({start:0,end:wallLength(wall),bottom:-skirt,top:0});
    const miters=ownMiterPlanes(building,wall);
    return segments.map(raw=>({ownerIndex,planes:[...wallSolidPlanes(wall,adjustedSegment(building,wall,raw,true),building.wallThickness),...miters]}));
  });
}

export function buildTrimmedGableMeshData(parts){
  const meshes={outside:meshWriter(),inside:meshWriter(),edges:meshWriter()};
  for(const part of parts)for(const face of part.faces){
    const isSide=offset=>face.points.every(p=>Math.abs(p[part.axis]-(part.at+offset*part.thickness/2))<1e-6);
    const key=isSide(part.side)?'outside':isSide(-part.side)?'inside':'edges';meshes[key].face(face.points,face.uvs,face.normal);
  }
  return meshes;
}
export function buildExteriorMeshData(building) {
  const profiled=hasProfileWalls(building)?buildProfileMeshData(building):null;
  const outside=profiled?.outside||meshWriter();
  const inside=profiled?.inside||meshWriter();
  const edges=profiled?.exteriorEdges||meshWriter();
  const exteriorWalls=building.walls.filter(w=>isExteriorWall(building,w));
  const storySkirt=Math.max(0,Number(building.storyFloorSkirt ?? building.exteriorFloorSkirt)||0);
  const solids=profiled?[]:wallUnionSolids(building);
  for(const wall of profiled?[]:exteriorWalls) {
    const clipped=[outside,inside,edges].map(w=>unionFaceWriter(w,building.walls.indexOf(wall),solids,ownMiterPlanes(building,wall)));
    for(const raw of splitWallIntoSolidSegments(building,wall)) {
      const seg=adjustedSegment(building,wall,raw,true);
      addExteriorWallBoxToMeshes(...clipped,building,wall,seg);
      writeMiterFaces(clipped[2],building,wall,raw);
    }
    if(storySkirt>EPS) addExteriorStorySkirt(clipped[0],clipped[1],building,wall,storySkirt);
  }

  if(exteriorWalls.length && building.roof?.type !== 'none') {
    const explicit=(building.roofSections||[]).filter(rectValid);
    const sections=explicit.length?explicit:automaticRoofSections(building);
    for(const rs of sections){
      if((rs.type||building.roof.type)!=='gable') continue;
      const pitch=(Number(rs.pitch)||building.roof.pitch||35)*Math.PI/180;
      const w=rs.maxX-rs.minX,d=rs.maxZ-rs.minZ;
      if(w<=.05||d<=.05) continue;
      const dir=rs.direction|| (w>=d?'x':'z');
      const origin=building._roofOrigin||0,source=building._roofSource||building;
      const clipped=trimmedGableEnds({...rs,direction:dir,pitch:Number(rs.pitch)||building.roof.pitch||35},building.wallHeight,building.wallThickness,roofInteriorBlockers(source,rs,origin+building.wallHeight,origin));
      if(clipped){const m=buildTrimmedGableMeshData(clipped);for(const [target,data] of [[outside,m.outside],[inside,m.inside],[edges,m.edges]]){target.vertices.push(...data.vertices);target.normals.push(...data.normals);target.uvs.push(...data.uvs);}continue;}

      if(dir==='x'){
        const ridgeRise=(d/2)*Math.tan(pitch),ridgeY=building.wallHeight+ridgeRise,center=(rs.minZ+rs.maxZ)/2;
        if(!rs.suppressMin)addGablePrismToSplitMeshes(outside,inside,edges,'x',rs.minX,rs.minZ,rs.maxZ,center,building.wallHeight,ridgeY,building.wallThickness,-1);
        if(!rs.suppressMax)addGablePrismToSplitMeshes(outside,inside,edges,'x',rs.maxX,rs.minZ,rs.maxZ,center,building.wallHeight,ridgeY,building.wallThickness,1);
      }else{
        const ridgeRise=(w/2)*Math.tan(pitch),ridgeY=building.wallHeight+ridgeRise,center=(rs.minX+rs.maxX)/2;
        if(!rs.suppressMin)addGablePrismToSplitMeshes(outside,inside,edges,'z',rs.minZ,rs.minX,rs.maxX,center,building.wallHeight,ridgeY,building.wallThickness,-1);
        if(!rs.suppressMax)addGablePrismToSplitMeshes(outside,inside,edges,'z',rs.maxZ,rs.minX,rs.maxX,center,building.wallHeight,ridgeY,building.wallThickness,1);
      }
    }
  }
  for(const mesh of [outside,inside,edges])offsetWallUvs(mesh,building);
  return {outside,inside,edges};
}

function offsetWallUvs(mesh,building){
  // Continuous texture coordinates through the inter-story band; keep the
  // existing separate mesh instances for per-mesh lighting/material control.
  const elevation=Number(building.wallUvElevation)||0;
  mesh.uvs.forEach(uv=>{uv.v+=elevation;});
}

function addInteriorWallBoxToMeshes(sideAWriter, sideBWriter, edgeWriter, building, wall, seg) {
  const L=wallLength(wall); if(L<EPS)return;
  const d={x:(wall.b.x-wall.a.x)/L,z:(wall.b.z-wall.a.z)/L},n={x:-d.z,z:d.x},ht=building.wallThickness/2;
  const s0=seg.start,s1=seg.end,y0=seg.bottom,y1=seg.top;if(s1-s0<EPS||y1-y0<EPS)return;
  const centerAt=s=>({x:wall.a.x+d.x*s,z:wall.a.z+d.z*s}),a=centerAt(s0),b=centerAt(s1),p=(c,side,y)=>({x:c.x+n.x*ht*side,y,z:c.z+n.z*ht*side});
  const a0m=p(a,-1,y0),b0m=p(b,-1,y0),a1m=p(a,-1,y1),b1m=p(b,-1,y1),a0p=p(a,1,y0),b0p=p(b,1,y0),a1p=p(a,1,y1),b1p=p(b,1,y1);
  sideAWriter.face([a0m,b0m,b1m,a1m],[{u:s0,v:y0},{u:s1,v:y0},{u:s1,v:y1},{u:s0,v:y1}],{x:-n.x,y:0,z:-n.z},'side');
  sideBWriter.face([a0p,a1p,b1p,b0p],[{u:s0,v:y0},{u:s0,v:y1},{u:s1,v:y1},{u:s1,v:y0}],{x:n.x,y:0,z:n.z},'side');
  edgeWriter.face([a1m,b1m,b1p,a1p],[{u:s0,v:-ht},{u:s1,v:-ht},{u:s1,v:ht},{u:s0,v:ht}],{x:0,y:1,z:0},'cap');
  edgeWriter.face([a0m,a0p,b0p,b0m],[{u:s0,v:-ht},{u:s0,v:ht},{u:s1,v:ht},{u:s1,v:-ht}],{x:0,y:-1,z:0},'cap');
  const startsAtEndpoint=seg.start<=EPS||seg.start<0,endsAtEndpoint=seg.end>=L-EPS||seg.end>L;
  edgeWriter.face([a0m,a1m,a1p,a0p],[{u:-ht,v:y0},{u:-ht,v:y1},{u:ht,v:y1},{u:ht,v:y0}],{x:-d.x,y:0,z:-d.z},'end');
  edgeWriter.face([b0m,b0p,b1p,b1m],[{u:-ht,v:y0},{u:ht,v:y0},{u:ht,v:y1},{u:-ht,v:y1}],{x:d.x,y:0,z:d.z},'end');
}

export function buildInteriorSplitMeshData(building) {
  if(hasProfileWalls(building)){const m=buildProfileMeshData(building),out={sideA:m.sideA,sideB:m.sideB,edges:m.interiorEdges};for(const mesh of Object.values(out))offsetWallUvs(mesh,building);return out;}
  const sideA=meshWriter(),sideB=meshWriter(),edges=meshWriter();
  const storySkirt=Math.max(0,Number(building.storyFloorSkirt ?? building.exteriorFloorSkirt)||0);
  const solids=wallUnionSolids(building);
  for(const wall of building.walls.filter(w=>!isExteriorWall(building,w))){
    const clipped=[sideA,sideB,edges].map(w=>unionFaceWriter(w,building.walls.indexOf(wall),solids,ownMiterPlanes(building,wall)));
    for(const raw of splitWallIntoSolidSegments(building,wall)){addInteriorWallBoxToMeshes(...clipped,building,wall,adjustedSegment(building,wall,raw,true));writeMiterFaces(clipped[2],building,wall,raw);}
    if(storySkirt>EPS)addInteriorStorySkirt(clipped[0],clipped[1],building,wall,storySkirt);
  }
  for(const mesh of [sideA,sideB,edges])offsetWallUvs(mesh,building);
  return {sideA,sideB,edges};
}

function bytesToBase64(bytes){
  if(typeof Buffer!=='undefined') return Buffer.from(bytes).toString('base64');
  let out='';
  const chunk=0x8000;
  for(let i=0;i<bytes.length;i+=chunk) out+=String.fromCharCode(...bytes.subarray(i,i+chunk));
  return btoa(out);
}

function flatNormalsFromFinalTriangles(vertices){
  if(vertices.length%3!==0) throw new Error('Triangle mesh vertex count must be divisible by 3.');
  const out=new Array(vertices.length);
  for(let i=0;i<vertices.length;i+=3){
    const v0=vertices[i],v1=vertices[i+1],v2=vertices[i+2];
    // Godot treats clockwise triangles as front-facing. A conventional
    // (v1-v0)x(v2-v0) therefore points opposite the rendered front face for
    // the non-indexed clockwise triangles written by meshWriter(). Reverse
    // the operands so the stored flat normal points out of the visible face.
    const a={x:v2.x-v0.x,y:v2.y-v0.y,z:v2.z-v0.z};
    const b={x:v1.x-v0.x,y:v1.y-v0.y,z:v1.z-v0.z};
    let n={x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x};
    const len=Math.hypot(n.x,n.y,n.z);
    if(len<=EPS) n={x:0,y:1,z:0};
    else n={x:n.x/len,y:n.y/len,z:n.z/len};
    out[i]={...n};out[i+1]={...n};out[i+2]={...n};
  }
  return out;
}

// Matches Godot Vector3::octahedron_encode(): X/Y are stored in the encoded
// Vector2 and Z chooses the lower-hemisphere fold. The previous exporter used
// X/Z with Y as the fold axis, which remapped Z-facing wall normals onto Y and
// produced the broken flashlight lighting seen in-game.
export function encodeOctNormal(n){
  let x=n.x,y=n.y,z=n.z;
  const l=Math.hypot(x,y,z)||1;
  x/=l;y/=l;z/=l;
  const inv=1/(Math.abs(x)+Math.abs(y)+Math.abs(z)||1);
  x*=inv;y*=inv;z*=inv;
  let ox,oy;
  if(z>=0){
    ox=x;oy=y;
  }else{
    ox=(1-Math.abs(y))*(x>=0?1:-1);
    oy=(1-Math.abs(x))*(y>=0?1:-1);
  }
  ox=ox*.5+.5;
  oy=oy*.5+.5;
  const ux=Math.max(0,Math.min(65535,Math.trunc(ox*65535)));
  const uy=Math.max(0,Math.min(65535,Math.trunc(oy*65535)));
  return ((uy<<16)|ux)>>>0;
}

// Matches Godot Vector3::octahedron_tangent_encode(sign): the tangent's
// octahedron with Y biased and folded into one half by the binormal sign.
export function encodeOctTangent(t,sign){
  const packed=encodeOctNormal(t),ux=packed&0xffff;
  let oy=((packed>>>16)&0xffff)/65535;
  oy=Math.max(oy,1/32767);
  oy=oy*.5+.5;
  if(sign<0)oy=1-oy;
  const uy=Math.max(0,Math.min(65535,Math.trunc(oy*65535)));
  return ((uy<<16)|ux)>>>0;
}
export function decodeOctTangent(value){
  const ux=value&0xffff;let oy=((value>>>16)&0xffff)/65535;
  const sign=oy<.5?-1:1;oy=sign<0?1-oy:oy;oy=(oy-.5)*2;
  return {...decodeOctNormal(((Math.round(oy*65535)&0xffff)<<16)|ux),w:sign};
}

// One tangent per final triangle, like the flat normals: dP/du made
// perpendicular to the normal, with w the binormal sign in Godot's convention
// (binormal = cross(N, T) * w points toward decreasing V). Degenerate UVs get
// any frame perpendicular to the normal.
function flatTangentsFromFinalTriangles(vertices,uvs,normals){
  const out=new Array(vertices.length);
  const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),scale=(a,k)=>({x:a.x*k,y:a.y*k,z:a.z*k}),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
  const cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x}),unit=a=>{const l=Math.hypot(a.x,a.y,a.z);return l>EPS?scale(a,1/l):null;};
  for(let i=0;i<vertices.length;i+=3){
    const p0=vertices[i],p1=vertices[i+1],p2=vertices[i+2],q0=uvs[i],q1=uvs[i+1],q2=uvs[i+2],n=normals[i];
    const e1=sub(p1,p0),e2=sub(p2,p0),du1=q1.u-q0.u,dv1=q1.v-q0.v,du2=q2.u-q0.u,dv2=q2.v-q0.v,det=du1*dv2-du2*dv1;
    let t=null,b=null;
    if(Math.abs(det)>1e-12){const r=1/det;t=scale(sub(scale(e1,dv2),scale(e2,dv1)),r);b=scale(sub(scale(e2,du1),scale(e1,du2)),r);}
    t=t&&unit(sub(t,scale(n,dot(n,t))));
    if(!t){t=unit(cross(Math.abs(n.y)<.9?{x:0,y:1,z:0}:{x:1,y:0,z:0},n));b=cross(n,t);}
    const w=dot(cross(n,t),b||cross(n,t))<0?1:-1,tangent={...t,w};
    out[i]=tangent;out[i+1]=tangent;out[i+2]=tangent;
  }
  return out;
}

export function decodeOctNormal(value){
  const ux=value&0xffff,uy=(value>>>16)&0xffff;
  const fx=ux/65535*2-1,fy=uy/65535*2-1;
  let n={x:fx,y:fy,z:1-Math.abs(fx)-Math.abs(fy)};
  const t=Math.max(0,Math.min(1,-n.z));
  n.x+=n.x>=0?-t:t;
  n.y+=n.y>=0?-t:t;
  const l=Math.hypot(n.x,n.y,n.z)||1;
  return {x:n.x/l,y:n.y/l,z:n.z/l};
}

export function packExteriorMesh(mesh){
  const count=mesh.vertices.length;
  if(count===0) return null;
  if(mesh.uvs.length!==count) throw new Error('Mesh attribute count mismatch.');
  // Never trust precomputed/editor-space normals at the serialization boundary.
  // All ArrayMesh surfaces are non-indexed hard-surface triangles, so deriving
  // one normal per final triangle also preserves the intended flat shading.
  const finalNormals=flatNormalsFromFinalTriangles(mesh.vertices);

  const finalTangents=flatTangentsFromFinalTriangles(mesh.vertices,mesh.uvs,finalNormals);

  // Godot 4's ArrayMesh surface format (checked against SurfaceTool output in
  // 4.5.1 and 4.7) stores float32 positions first in vertex_data, then per
  // vertex an octahedron-compressed uint32 normal and uint32 tangent,
  // interleaved. UV1 remains two float32 values per vertex in attribute_data.
  // Tangents let normal-mapped and triplanar materials render without warnings.
  const vertexBytes=new Uint8Array(count*20);
  const vv=new DataView(vertexBytes.buffer);
  for(let i=0;i<count;i++){
    const p=mesh.vertices[i];
    const o=i*12;
    vv.setFloat32(o,p.x,true);vv.setFloat32(o+4,p.y,true);vv.setFloat32(o+8,p.z,true);
  }
  const normalBase=count*12;
  for(let i=0;i<count;i++){
    vv.setUint32(normalBase+i*8,encodeOctNormal(finalNormals[i]),true);
    vv.setUint32(normalBase+i*8+4,encodeOctTangent(finalTangents[i],finalTangents[i].w),true);
  }

  const attributeBytes=new Uint8Array(count*8);
  const av=new DataView(attributeBytes.buffer);
  for(let i=0;i<count;i++){
    av.setFloat32(i*8,mesh.uvs[i].u,true);
    av.setFloat32(i*8+4,mesh.uvs[i].v,true);
  }

  let minX=Infinity,minY=Infinity,minZ=Infinity,maxX=-Infinity,maxY=-Infinity,maxZ=-Infinity;
  for(const p of mesh.vertices){
    minX=Math.min(minX,p.x);minY=Math.min(minY,p.y);minZ=Math.min(minZ,p.z);
    maxX=Math.max(maxX,p.x);maxY=Math.max(maxY,p.y);maxZ=Math.max(maxZ,p.z);
  }
  return {
    count,
    normalStride:8,
    vertexBytes,
    attributeBytes,
    vertexBase64:bytesToBase64(vertexBytes),
    attributeBase64:bytesToBase64(attributeBytes),
    aabb:{x:minX,y:minY,z:minZ,w:maxX-minX,h:maxY-minY,d:maxZ-minZ}
  };
}

function surfaceObject(mesh, materialId, surfaceName){
  const packed=packExteriorMesh(mesh);
  if(!packed) return null;
  const format=34359738368 + 1 + 2 + 4 + 16; // vertex, normal, tangent, UV1
  const a=packed.aabb;
  return {
    packed,
    text:`{
"aabb": AABB(${fmt(a.x)}, ${fmt(a.y)}, ${fmt(a.z)}, ${fmt(a.w)}, ${fmt(a.h)}, ${fmt(a.d)}),
"attribute_data": PackedByteArray("${packed.attributeBase64}"),
"format": ${format},
"material": SubResource("${materialId}"),
"name": "${surfaceName}",
"primitive": 3,
"uv_scale": Vector4(0, 0, 0, 0),
"vertex_count": ${packed.count},
"vertex_data": PackedByteArray("${packed.vertexBase64}")
}`
  };
}

function multiSurfaceArrayMeshResource(surfaceDefs, resourceId){
  const surfaces=surfaceDefs.map(d=>surfaceObject(d.mesh,d.materialId,d.surfaceName)).filter(Boolean);
  if(!surfaces.length) return null;
  return {
    packed:surfaces.map(s=>s.packed),
    text:`[sub_resource type="ArrayMesh" id="${resourceId}"]
_surfaces = [${surfaces.map(s=>s.text).join(',\n')} ]
blend_shape_mode = 0`
  };
}

function arrayMeshResource(mesh, materialId, resourceId, surfaceName){
  const result=multiSurfaceArrayMeshResource([{mesh,materialId,surfaceName}],resourceId);
  if(!result) return null;
  return { packed:result.packed[0], text:result.text };
}

// Wall edges export as one mesh with two slots: EdgeFaces (wall tops and free
// ends) and RevealFaces (the lining of door and window openings).
function edgeMeshResource(building,mesh,materialId,resourceId){
  const {edges,reveals}=splitRevealFaces(building,mesh);
  return multiSurfaceArrayMeshResource([{mesh:edges,materialId,surfaceName:'EdgeFaces'},{mesh:reveals,materialId,surfaceName:'RevealFaces'}],resourceId);
}
function exteriorArrayMeshResources(building, outsideMaterialId, insideMaterialId, edgeMaterialId, prefix=''){
  const data=buildExteriorMeshData(building);
  return {
    data,
    outside:arrayMeshResource(data.outside,outsideMaterialId,`${prefix}ExteriorOutsideMesh`,'OutsideFaces'),
    inside:arrayMeshResource(data.inside,insideMaterialId,`${prefix}ExteriorInsideMesh`,'InsideFaces'),
    edges:edgeMeshResource(building,data.edges,edgeMaterialId,`${prefix}ExteriorEdgeMesh`),
    ids:{outside:`${prefix}ExteriorOutsideMesh`,inside:`${prefix}ExteriorInsideMesh`,edges:`${prefix}ExteriorEdgeMesh`}
  };
}

function interiorArrayMeshResources(building, sideAMaterialId, sideBMaterialId, edgeMaterialId, prefix=''){
  const data=buildInteriorSplitMeshData(building);
  return {data,sideA:arrayMeshResource(data.sideA,sideAMaterialId,`${prefix}InteriorSideAMesh`,'SideAFaces'),sideB:arrayMeshResource(data.sideB,sideBMaterialId,`${prefix}InteriorSideBMesh`,'SideBFaces'),edges:edgeMeshResource(building,data.edges,edgeMaterialId,`${prefix}InteriorEdgeMesh`),ids:{sideA:`${prefix}InteriorSideAMesh`,sideB:`${prefix}InteriorSideBMesh`,edges:`${prefix}InteriorEdgeMesh`}};
}

function windowArrayMeshResource(building, opening, frameMaterialId, glassMaterialId, resourceId){
  const data=buildWindowMeshData(building,opening);
  if(!data) return null;
  const resource=multiSurfaceArrayMeshResource([
    {mesh:data.frame,materialId:frameMaterialId,surfaceName:'Frame'},
    {mesh:data.glass,materialId:glassMaterialId,surfaceName:'Glass'}
  ],resourceId);
  return resource ? {...resource,data} : null;
}

function doorSceneDescriptors(building) {
  const cfg=building.doorMesh || {enabled:true};
  if(!cfg.enabled) return [];
  const base=exportBase(building);
  const floors=Array.isArray(building.floors)&&building.floors.length?building.floors:[{walls:building.walls||[],openings:building.openings||[],lights:building.lights||[],stairs:[]}];
  const out=[];
  for(let fi=0;fi<floors.length;fi++){
    const view=floorView(building,floors[fi],fi===floors.length-1);
    const floorDoors=view.openings.filter(o=>o.type==='door'&&o.doorStyle!=='empty'&&findWall(view,o.wallId));
    for(let di=0;di<floorDoors.length;di++){
      const opening=floorDoors[di];
      const fn=String(fi+1).padStart(2,'0');
      const dn=String(di+1).padStart(3,'0');
      const label=fileSlug(opening.label||opening.doorStyle||`door_${dn}`);
      out.push({
        opening,
        floorIndex:fi,
        view,
        index:di,
        number:dn,
        extId:`F${fn}_DoorScene_${dn}`,
        filename:`doors/${base}_f${fn}_door_${dn}_${label}.tscn`
      });
    }
  }
  return out;
}


// The handrail of a stair as meshes and convex collision (stair-handrails.js).
export function buildHandrailMeshData(view,stair,upper=null){
  const solids=handrailSolids(view,stair,storyHeight(view),upper);
  return solids&&{mesh:solidsMesh(solids.visual),top:solidsMesh(solids.top),glass:solidsMesh(solids.glass),collision:solids.collision};
}
function solidsMesh(list,w=meshWriter()){
  for(const {points,faces} of list)for(const {indices,normal:n} of faces){
    const along=Math.hypot(n.x,n.z)||1,flat=Math.abs(n.y)>=.5,pts=indices.map(i=>points[i]);
    w.face(pts,pts.map(p=>flat?{u:p.x,v:p.z}:{u:(p.x*-n.z+p.z*n.x)/along,v:p.y}),n);
  }
  return w;
}

export function buildStairMeshData(building, stair, above=[]) {
  const width=Math.max(.5,Number(stair.width)||2.4);
  const run=Math.max(1,Number(stair.run)||6.5);
  const rise=storyHeight(building);
  const style=stair.style==='steps'?'steps':'ramp';
  const steps=Math.max(2,Math.round(Number(stair.steps)||12));
  const blockBelow=stair.blockBelow!==false;
  const writer=meshWriter();
  if(!isStraightFlight(stair)){
    // Turning stairs, spirals and ladders come as convex solids (stair-layouts.js).
    const thickness=Math.max(.06,Math.min(.18,Number(building.floorThickness)||.18)),solids=stairSolids(stair,rise,thickness,above);
    return {mesh:solidsMesh(solids.visual),blockerMesh:solids.fill.length?solidsMesh(solids.fill):null,solids,rise,style:isLadder(stair)?'ladder':style,shape:stairShape(stair),steps,blockBelow:solids.blocker.length>0};
  }
  const rampThickness=Math.max(.06,Math.min(.18,Number(building.floorThickness)||.18));
  const slope=Math.hypot(run,rise),angle=Math.atan2(rise,run),c=Math.cos(angle),s=Math.sin(angle);
  const rampCenter={x:0,y:rise/2-rampThickness*c/2,z:-rampThickness*s/2};

  // What is seen comes from stair-layouts.js, like the turning stairs, but a
  // ramp stays a thin inclined slab. The collision is a smooth ramp either way,
  // and the underside is open unless blockBelow fills it.
  const solids=stairSolids(stair,rise,rampThickness,above);
  if(style==='steps')solidsMesh(solids.visual,writer);
  else addLocalRotatedBoxXToMesh(writer,{x:width,y:rampThickness,z:slope},rampCenter,angle);
  const blockerMesh=solids.fill.length?solidsMesh(solids.fill):null;
  const blockerRise=blockBelow?Math.max(.05,rise-Math.max(.035,rampThickness*.65)):0;
  return {mesh:writer,blockerMesh,width,run,rise,style,steps,blockBelow,rampThickness,slope,angle,rampCenter,blockerRise};
}

export function stairYaw(direction){
  if(direction==='south') return Math.PI;
  if(direction==='east') return -Math.PI/2;
  if(direction==='west') return Math.PI/2;
  return 0;
}

function clippedStairHoles(bounds, stairs, margin=.04){
  const out=[];
  for(const stair of stairs||[])for(const h of stairOpenings(stair,margin)){
    const minX=Math.max(bounds.minX,h.minX),maxX=Math.min(bounds.maxX,h.maxX);
    const minZ=Math.max(bounds.minZ,h.minZ),maxZ=Math.min(bounds.maxZ,h.maxZ);
    if(maxX-minX>EPS&&maxZ-minZ>EPS) out.push({minX,maxX,minZ,maxZ});
  }
  return out;
}

function clippedRectHoles(bounds, rects){
  const out=[];
  for(const r of rects||[]){
    if(!rectValid(r))continue;
    const minX=Math.max(bounds.minX,r.minX),maxX=Math.min(bounds.maxX,r.maxX);
    const minZ=Math.max(bounds.minZ,r.minZ),maxZ=Math.min(bounds.maxZ,r.maxZ);
    if(maxX-minX>EPS&&maxZ-minZ>EPS)out.push({minX,maxX,minZ,maxZ});
  }
  return out;
}

export function slabRectangles(bounds, holes=[]) {
  if(bounds.width<=EPS||bounds.depth<=EPS) return [];
  const clipped=holes.map(h=>({
    minX:Math.max(bounds.minX,h.minX),maxX:Math.min(bounds.maxX,h.maxX),
    minZ:Math.max(bounds.minZ,h.minZ),maxZ:Math.min(bounds.maxZ,h.maxZ)
  })).filter(h=>h.maxX-h.minX>EPS&&h.maxZ-h.minZ>EPS);
  if(!clipped.length) return [{minX:bounds.minX,maxX:bounds.maxX,minZ:bounds.minZ,maxZ:bounds.maxZ}];
  const xs=[bounds.minX,bounds.maxX],zs=[bounds.minZ,bounds.maxZ];
  for(const h of clipped){xs.push(h.minX,h.maxX);zs.push(h.minZ,h.maxZ);}
  xs.sort((a,b)=>a-b);zs.sort((a,b)=>a-b);
  const ux=xs.filter((v,i,a)=>i===0||Math.abs(v-a[i-1])>EPS);
  const uz=zs.filter((v,i,a)=>i===0||Math.abs(v-a[i-1])>EPS);
  const cells=[];
  for(let xi=0;xi<ux.length-1;xi++)for(let zi=0;zi<uz.length-1;zi++){
    const minX=ux[xi],maxX=ux[xi+1],minZ=uz[zi],maxZ=uz[zi+1];
    if(maxX-minX<=EPS||maxZ-minZ<=EPS)continue;
    const cx=(minX+maxX)/2,cz=(minZ+maxZ)/2;
    if(clipped.some(h=>cx>h.minX-EPS&&cx<h.maxX+EPS&&cz>h.minZ-EPS&&cz<h.maxZ+EPS))continue;
    cells.push({minX,maxX,minZ,maxZ});
  }
  // Merge neighboring cells horizontally, then vertically, to keep the exported scene tidy.
  let rows=[];
  cells.sort((a,b)=>a.minZ-b.minZ||a.maxZ-b.maxZ||a.minX-b.minX);
  for(const c of cells){
    const last=rows[rows.length-1];
    if(last&&Math.abs(last.minZ-c.minZ)<EPS&&Math.abs(last.maxZ-c.maxZ)<EPS&&Math.abs(last.maxX-c.minX)<EPS) last.maxX=c.maxX;
    else rows.push({...c});
  }
  const merged=[];
  rows.sort((a,b)=>a.minX-b.minX||a.maxX-b.maxX||a.minZ-b.minZ);
  for(const r of rows){
    const last=merged[merged.length-1];
    if(last&&Math.abs(last.minX-r.minX)<EPS&&Math.abs(last.maxX-r.maxX)<EPS&&Math.abs(last.maxZ-r.minZ)<EPS) last.maxZ=r.maxZ;
    else merged.push({...r});
  }
  return merged;
}


// writers.top may replace the top-face writer (e.g. a clipping writer).
export function buildSlabFaceMeshData(rects, thickness, topY = 0, writers = {}) {
  const top=writers.top||meshWriter(),bottom=meshWriter(),edges=meshWriter();
  const t=Math.max(.001,Number(thickness)||.18), y1=Number(topY)||0, y0=y1-t;
  if(rects.some(r=>r.polygon)){
    const faces=polygonSlabFaces(unionPolygonAreas(rects),t,y1);
    for(const [key,writer] of Object.entries({top,bottom,edges}))for(const f of faces[key])writer.face(f.points,f.uvs,f.normal);
    return {top,bottom,edges};
  }
  const uv=(u,v)=>({u,v});
  const pieces=unionRectangles(rects);
  for(const r of pieces){
    const x0=Number(r.minX),x1=Number(r.maxX),z0=Number(r.minZ),z1=Number(r.maxZ);
    if(x1-x0<=EPS||z1-z0<=EPS)continue;
    top.face([
      {x:x0,y:y1,z:z0},{x:x1,y:y1,z:z0},{x:x1,y:y1,z:z1},{x:x0,y:y1,z:z1}
    ],[uv(x0,z0),uv(x1,z0),uv(x1,z1),uv(x0,z1)],{x:0,y:1,z:0});
    bottom.face([
      {x:x0,y:y0,z:z0},{x:x0,y:y0,z:z1},{x:x1,y:y0,z:z1},{x:x1,y:y0,z:z0}
    ],[uv(x0,z0),uv(x0,z1),uv(x1,z1),uv(x1,z0)],{x:0,y:-1,z:0});
    // Only the union boundary is exposed. Slab decomposition around stairs
    // must not emit opposing internal faces (including partial T joins).
    for(const [axis,fixed,lo,hi,sign] of [['x',z0,x0,x1,-1],['x',z1,x0,x1,1],['z',x0,z0,z1,-1],['z',x1,z0,z1,1]]){
      let spans=[[lo,hi]];
      for(const q of pieces){
        if(q===r)continue;
        const across=fixed+sign*EPS*2;
        const covers=axis==='x'?across>q.minZ&&across<q.maxZ:across>q.minX&&across<q.maxX;
        if(!covers)continue;
        const qlo=axis==='x'?q.minX:q.minZ,qhi=axis==='x'?q.maxX:q.maxZ;
        spans=spans.flatMap(([a,b])=>qhi<=a||qlo>=b?[[a,b]]:[[a,Math.min(b,qlo)],[Math.max(a,qhi),b]].filter(([s,e])=>e-s>EPS));
      }
      for(const [a,b] of spans){
        const p=(s,y)=>axis==='x'?{x:s,y,z:fixed}:{x:fixed,y,z:s};
        edges.face([p(a,y0),p(b,y0),p(b,y1),p(a,y1)],[uv(a,y0),uv(b,y0),uv(b,y1),uv(a,y1)],axis==='x'?{x:0,y:0,z:sign}:{x:sign,y:0,z:0});
      }
    }
  }
  return {top,bottom,edges};
}



function floorBaseRects(view, bounds) {
  const rects=structuralFloorRectangles(view);
  return rects; // An empty result can be an intentional full-region cutout.
}

function unionRectangles(rects=[]) {
  const valid=(rects||[]).filter(r=>r&&r.maxX-r.minX>EPS&&r.maxZ-r.minZ>EPS);
  if(!valid.length) return [];
  const xs=[...new Set(valid.flatMap(r=>[r.minX,r.maxX]))].sort((a,b)=>a-b);
  const zs=[...new Set(valid.flatMap(r=>[r.minZ,r.maxZ]))].sort((a,b)=>a-b);
  const cells=[];
  for(let xi=0;xi<xs.length-1;xi++)for(let zi=0;zi<zs.length-1;zi++){
    const minX=xs[xi],maxX=xs[xi+1],minZ=zs[zi],maxZ=zs[zi+1];
    if(maxX-minX<=EPS||maxZ-minZ<=EPS) continue;
    const cx=(minX+maxX)/2,cz=(minZ+maxZ)/2;
    if(valid.some(r=>cx>r.minX-EPS&&cx<r.maxX+EPS&&cz>r.minZ-EPS&&cz<r.maxZ+EPS)) cells.push({minX,maxX,minZ,maxZ});
  }
  let rows=[];
  cells.sort((a,b)=>a.minZ-b.minZ||a.maxZ-b.maxZ||a.minX-b.minX);
  for(const c of cells){const last=rows[rows.length-1];if(last&&Math.abs(last.minZ-c.minZ)<EPS&&Math.abs(last.maxZ-c.maxZ)<EPS&&Math.abs(last.maxX-c.minX)<EPS)last.maxX=c.maxX;else rows.push({...c});}
  const merged=[];
  rows.sort((a,b)=>a.minX-b.minX||a.maxX-b.maxX||a.minZ-b.minZ);
  for(const r of rows){const last=merged[merged.length-1];if(last&&Math.abs(last.minX-r.minX)<EPS&&Math.abs(last.maxX-r.maxX)<EPS&&Math.abs(last.maxZ-r.minZ)<EPS)last.maxZ=r.maxZ;else merged.push({...r});}
  return merged;
}

function slabRectanglesForBases(bases, holes = []) {
  if(bases.some(r=>r.polygon))return subtractPolygonAreas(unionPolygonAreas(bases),holes);
  const out = [];
  for (const base of unionRectangles(bases)) out.push(...slabRectangles({ ...base, width: base.maxX-base.minX, depth: base.maxZ-base.minZ }, holes));
  return out;
}

// The automatic ceiling hangs inside the story (wall top − ceiling thickness …
// wall top) over the whole story footprint, including where the next floor's
// slab covers it, so a room's ceiling height is the same everywhere. It stays
// open only where something higher covers the story without a slab directly
// above: stair openings and upper floors with autoFloor off. (A void region
// upstairs is not a blocker, so the story below closes it as an exposed area,
// as before.)
export function storyCeilingRectangles(building, fi) {
  const floors=building.floors||[],floor=floors[fi];if(!floor)return [];
  const view=floorView(building,floor,fi===floors.length-1),structural=structuralFloorRectangles(view);
  const blockers=higherFloorBlockerRectangles(building,fi);
  const upper=floors[fi+1],cover=[];
  if(upper){
    const upperView=floorView(building,upper,fi+1===floors.length-1),upperY=floorElevation(building,fi+1);
    if(upperView.autoFloor!==false)cover.push(...floorRectanglesForView(upperView,floor.stairs||[]));
    for(const p of upperView.platforms||[])if(rectValid(p))cover.push({minX:p.minX,maxX:p.maxX,minZ:p.minZ,maxZ:p.maxZ});
    cover.push(...manualFloorRectanglesAtLevel(building,upperY,Math.max(.05,(Number(upperView.floorThickness)||.18)*.6)));
  }
  const openAbove=cover.length?subtractRectAreas(blockers,unionRectAreas(cover,true)):blockers;
  const ceiling=subtractRectAreas(structural,openAbove);
  if(building.roof?.type!=='none')return ceiling;
  // Without an automatic roof, floor coverage outside the closed exterior
  // wall outline with nothing above it is open sky (a terrace or roof deck):
  // it keeps a ceiling only under an independent roof, ceiling or floor at or
  // above this story's wall top. Inside the outline the ceiling still closes
  // the rooms; an open or branched outline keeps the previous behaviour.
  const hasExterior=view.walls.some(w=>isExteriorWall(view,w)),outline=hasExterior?exteriorFootprintRectangles(view):[];
  if(hasExterior&&!outline.length)return ceiling;
  const storyTop=floorElevation(building,fi)+(Number(view.wallHeight)||0),tolerance=.05;
  const exposed=subtractRectAreas(subtractRectAreas(structural,blockers),outline);
  if(!exposed.length)return ceiling;
  const independent=[
    ...(building.roofSections||[]).filter(r=>rectValid(r)&&Number(r.baseY)>=storyTop-tolerance).flatMap(r=>roofFootprintAreas(r,manualRoofOverhang(r,building.roof))),
    ...[...(building.manualCeilings||[]),...(building.manualFloors||[])].filter(r=>rectValid(r)&&Number(r.topY)>=storyTop-tolerance).map(r=>({minX:r.minX,maxX:r.maxX,minZ:r.minZ,maxZ:r.maxZ}))];
  const sky=independent.length?subtractRectAreas(exposed,unionRectAreas(independent,true)):exposed;
  return sky.length?subtractRectAreas(ceiling,sky):ceiling;
}

export function floorRectanglesForView(view, belowStairs=[]) {
  const structureBounds=boundsOfStructuralFloor(view);
  if(structureBounds.width<=EPS||structureBounds.depth<=EPS)return [];
  const holes=[...clippedStairHoles(structureBounds,belowStairs,.06),...clippedRectHoles(structureBounds,view.platforms||[]),...clippedRectHoles(structureBounds,view.elevatorHoles||[])];
  return slabRectanglesForBases(floorBaseRects(view,structureBounds),holes);
}

export function buildRailingMeshData(railing) {
  const len = Math.hypot(railing.b.x - railing.a.x, railing.b.z - railing.a.z);
  if (len <= EPS) return null;
  const writer = meshWriter();
  const h = Math.max(0.4, Number(railing.height) || 1.0);
  const style=RAILING_STYLES.includes(railing.style)?railing.style:'two_rail';
  const railW = 0.08;
  const postW = 0.08;
  const topY = h;
  const makeBox=(cx,cy,cz,sx,sy,sz)=>addLocalBoxToMesh(writer,{x:sx,y:sy,z:sz},{x:cx,y:cy,z:cz});

  // All variants keep a top rail and structural posts.
  // A top rail on its own surface is a little wider than the posts and reaches
  // over the end ones, so that no two faces with different materials are flush.
  const top=meshWriter(),own=railing.topRailSurface===true;
  if(own)addLocalBoxToMesh(top,{x:len+postW+TOP_RAIL_EXTRA,y:0.06,z:railW+TOP_RAIL_EXTRA},{x:0,y:topY,z:0});
  else makeBox(0,topY,0,len,0.06,railW);
  const posts=Math.max(2,Math.ceil(len/1.4)+1);
  for(let i=0;i<posts;i++){
    const t=posts===1?0:i/(posts-1),x=-len/2+len*t;
    makeBox(x,h/2,0,postW,h,postW);
  }

  if(style==='two_rail'){
    makeBox(0,h*.55,0,len,0.06,railW);
  }else if(style==='picket'){
    // Denser, slimmer balusters with a low bottom rail.
    makeBox(0,h*.18,0,len,0.055,railW*.8);
    const count=Math.max(3,Math.ceil(len/(Number(railing.picketSpacing)||PICKET_SPACING))+1);
    for(let i=1;i<count-1;i++){
      const x=-len/2+len*i/(count-1);
      makeBox(x,h*.56,0,.035,h*.76,.04);
    }
  }else if(style==='cross_brace'){
    // X braces between each structural post bay.
    for(let i=0;i<posts-1;i++){
      const x0=-len/2+len*i/(posts-1),x1=-len/2+len*(i+1)/(posts-1);
      const bay=x1-x0,cx=(x0+x1)/2,dy=h*.58,cy=h*.49;
      const braceLen=Math.hypot(bay,dy),angle=Math.atan2(dy,bay);
      addLocalRotatedBoxToMesh(writer,{x:braceLen,y:.055,z:.055},{x:cx,y:cy,z:0},angle);
      addLocalRotatedBoxToMesh(writer,{x:braceLen,y:.055,z:.055},{x:cx,y:cy,z:0},-angle);
    }
  }
  const fill=railingInfill([{x:-len/2,y:0,z:0},{x:len/2,y:0,z:0}],h,style);
  solidsMesh(fill.visual.map(outward),writer);
  return {mesh:writer,top,glass:solidsMesh(fill.glass.map(outward)),style};
}


export function exportDoorTscn(building, opening, options={}) {
  const data=buildDoorMeshData(building,opening);
  const profile=exportProfile(building,options);
  if(!data) return null;
  const resources=[];
  const addRes=(type,id,props)=>resources.push(`[sub_resource type="${type}" id="${id}"]\n${props.join('\n')}`);
  const matFrame='Material_DoorFrame', matDoor='Material_Door', matHardware='Material_DoorHardware';
  const doorColor=data.style==='exterior'?'0.36, 0.20, 0.12':data.style==='closet'?'0.66, 0.61, 0.50':'0.55, 0.45, 0.31';
  const doorRoughness=data.style==='exterior'?'0.86':data.style==='closet'?'0.94':'0.92';
  addRes('StandardMaterial3D',matFrame,['albedo_color = Color(0.25, 0.20, 0.14, 1)','roughness = 0.9']);
  addRes('StandardMaterial3D',matDoor,[`albedo_color = Color(${doorColor}, 1)`,`roughness = ${doorRoughness}`]);
  addRes('StandardMaterial3D',matHardware,['albedo_color = Color(0.58, 0.48, 0.24, 1)','metallic = 0.45','roughness = 0.38']);

  if(data.glass)addRes('StandardMaterial3D','Material_DoorGlass',['transparency = 1','albedo_color = Color(0.30, 0.50, 0.58, 0.32)','roughness = 0.12']);
  const pane=glass=>glass?[{mesh:glass,materialId:'Material_DoorGlass',surfaceName:'Glass'}]:[],meeting=strip=>strip?[{mesh:strip,materialId:matFrame,surfaceName:'Frame'}]:[];

  const frameRes=arrayMeshResource(data.frame,matFrame,'DoorFrameMesh','Frame');
  if(frameRes) resources.push(frameRes.text);

  const nodes=[];
  const isDouble=!data.custom&&doorLeafCount(opening)===2;
  const styleName=data.style==='rollup'?'Roll-up':(data.style==='exterior'?'Exterior':data.style==='closet'?'Closet':data.style==='sliding'?'Sliding':'Room')+(isDouble&&data.style!=='closet'?' double':'');
  const hingeHint=data.style==='sliding'?` To open, move ${isDouble?'Slide and Slide2':'Slide'} along local X by slide_direction × leaf_travel (their metadata); the leaf slides into the wall.`:data.style==='rollup'?` Curtain is pivoted at the opening top and hangs ${data.closed.toFixed(2)} m (open fraction ${data.openFraction}); to animate, scale Curtain on Y and resize Curtain/AnimatableBody3D/CollisionShape3D. Housing is fixed.`:data.custom?' Custom outline: Panel is the movable pivot. Add sliding or other movement in Godot; no movement script is included.':exportProfile(building,options).windowGroup==='scare_sight_transparent'
    ? (isDouble?' Set double_hinge = true; expected hinge paths: $Hinge and $Hinge2.':' Default single hinge; expected hinge path: $Hinge.')
    : (isDouble?' Two independent hinge pivots: Hinge and Hinge2.':' Single hinge pivot: Hinge.');
  // Get Probed doors use a stationary Area3D at the doorway root so the
  // interaction target remains available even when the moving leaf collider
  // is disabled while the door is open. The supplied in-game door scenes use
  // a 0.42 m deep box and pad the leaf clear width by the building wall
  // thickness.
  const interactionDepth=.42;
  const interactionWidthPadding=Math.max(.01,Number(building.wallThickness)||.18);
  let interactionWidth=data.innerWidth+interactionWidthPadding;
  let interactionHeight=data.innerHeight;
  let interactionY=data.innerHeight/2;
  // Opening size and leaf count for game scripts (interaction areas, sounds),
  // as elevators carry door_width/door_height.
  const doorLeaves=data.style==='rollup'?1:data.custom?1:isDouble?2:1;
  nodes.push(`[node name="Door" type="Node3D"]\neditor_description = "${styleName} door. Attach your door script manually to this root.${hingeHint}"\nmetadata/door_width = ${fmt(data.width)}\nmetadata/door_height = ${fmt(data.height)}\nmetadata/door_leaves = ${doorLeaves}\nmetadata/door_style = ${JSON.stringify(data.custom?'custom':data.style)}${data.glass?'\nmetadata/door_glazed = true':''}`);
  if(frameRes) nodes.push(`[node name="Frame" type="MeshInstance3D" parent="."]\nposition = ${v3(0,data.height/2,0)}\nmesh = SubResource("DoorFrameMesh")${partMeta('door_frame')}`);

  if(data.style==='rollup'){
    const curtainRes=arrayMeshResource(data.curtain,matDoor,'DoorCurtainMesh','Door');if(curtainRes)resources.push(curtainRes.text);
    nodes.push(`[node name="Curtain" type="Node3D" parent="."]\nposition = ${v3(0,data.height,0)}`);
    if(curtainRes)nodes.push(`[node name="CurtainMesh" type="MeshInstance3D" parent="Curtain"]\nmesh = SubResource("DoorCurtainMesh")${partMeta('door_leaf')}`);
    if(data.closed>.01){
      addRes('BoxShape3D','CurtainShape',[`size = ${v3(data.innerWidth,data.closed,data.curtainThickness)}`]);
      nodes.push(`[node name="AnimatableBody3D" type="AnimatableBody3D" parent="Curtain"]\nsync_to_physics = false\ncollision_layer = ${profile.doorLayer}\ncollision_mask = ${profile.bodyMask}`);
      nodes.push(`[node name="CollisionShape3D" type="CollisionShape3D" parent="Curtain/AnimatableBody3D"]\nposition = ${v3(0,-data.closed/2,0)}\nshape = SubResource("CurtainShape")`);
    }
    const housingMesh=meshWriter();addLocalBoxToMesh(housingMesh,data.housing,{x:0,y:0,z:0});
    const housingRes=arrayMeshResource(housingMesh,matFrame,'DoorHousingMesh','Frame');if(housingRes)resources.push(housingRes.text);
    if(housingRes)nodes.push(`[node name="Housing" type="MeshInstance3D" parent="."]\nposition = ${v3(data.housingPos.x,data.housingPos.y,data.housingPos.z)}\nmesh = SubResource("DoorHousingMesh")${partMeta('door_housing')}`);
    addRes('BoxShape3D','HousingShape',[`size = ${v3(data.housing.x,data.housing.y,data.housing.z)}`]);
    nodes.push(`[node name="FrameBody" type="StaticBody3D" parent="."]\ncollision_layer = ${profile.doorLayer}\ncollision_mask = ${profile.bodyMask}`);
    nodes.push(`[node name="CollisionShape3D" type="CollisionShape3D" parent="FrameBody"]\nposition = ${v3(data.housingPos.x,data.housingPos.y,data.housingPos.z)}\nshape = SubResource("HousingShape")`);
  }else if(data.style==='sliding'){
    // Pocket leaves: Slide (and Slide2) move along X; sync_to_physics off as for hinged leaves.
    const leafY=data.height/2,collisionY=data.height/2+data.panelCenterY;interactionY=collisionY;
    slidingLeaves(data,isDouble?2:1).forEach((leaf,i)=>{
      const node=i?'Slide2':'Slide',panel=meshWriter(),hardware=meshWriter(),glass=data.glass?meshWriter():null,strip=leaf.strip?meshWriter():null,meshId=`DoorLeaf${i?'Right':''}Mesh`,shapeId=`DoorShape${i?'Right':''}`,lap=leaf.strip?leaf.strip+MEETING_LAP:0;
      addSlidingLeaf(panel,hardware,leaf,data,0,glass,strip);
      const res=multiSurfaceArrayMeshResource([{mesh:panel,materialId:matDoor,surfaceName:'Door'},{mesh:hardware,materialId:matHardware,surfaceName:'Hardware'},...pane(glass),...meeting(strip)],meshId);if(res)resources.push(res.text);
      addRes('BoxShape3D',shapeId,[`size = ${v3(leaf.width+lap,data.innerHeight,data.panelThickness)}`]);
      nodes.push(`[node name="${node}" type="Node3D" parent="."]\nposition = ${v3(leaf.x,0,0)}\neditor_description = "Slides along local ${leaf.dir<0?'-':'+'}X by leaf_travel to open."\nmetadata/leaf_travel = ${fmt(leaf.travel)}\nmetadata/slide_direction = ${leaf.dir}`);
      if(res)nodes.push(`[node name="DoorMesh" type="MeshInstance3D" parent="${node}"]\nposition = ${v3(0,leafY,0)}\nmesh = SubResource("${meshId}")${partMeta('door_leaf')}`);
      nodes.push(`[node name="AnimatableBody3D" type="AnimatableBody3D" parent="${node}"]\nsync_to_physics = false\ncollision_layer = ${profile.doorLayer}\ncollision_mask = ${profile.bodyMask}`);
      nodes.push(`[node name="CollisionShape3D" type="CollisionShape3D" parent="${node}/AnimatableBody3D"]\nposition = ${v3(lap/2,collisionY,0)}\nshape = SubResource("${shapeId}")`);
    });
  }else if(data.custom){
    const leafRes=arrayMeshResource(data.panel,matDoor,'DoorLeafMesh','Door');if(leafRes)resources.push(leafRes.text);
    nodes.push(`[node name="Panel" type="Node3D" parent="."]`);
    if(leafRes)nodes.push(`[node name="DoorMesh" type="MeshInstance3D" parent="Panel"]\nposition = ${v3(0,data.height/2,0)}\nmesh = SubResource("DoorLeafMesh")${partMeta('door_leaf')}`);
    nodes.push(`[node name="AnimatableBody3D" type="AnimatableBody3D" parent="Panel"]\nsync_to_physics = false\ncollision_layer = ${profile.doorLayer}\ncollision_mask = ${profile.bodyMask}`);
    data.panelCells.forEach((cell,i)=>{
      const id=`DoorShape_${i+1}`,points=areaPoints(cell).flatMap(p=>[-1,1].map(side=>({x:p.x,y:p.z,z:side*data.panelThickness/2})));
      addRes('ConvexPolygonShape3D',id,[`points = ${packedV3(points)}`]);
      nodes.push(`[node name="Collision_${i+1}" type="CollisionShape3D" parent="Panel/AnimatableBody3D"]\nshape = SubResource("${id}")`);
    });
    if(data.frame.vertices.length){
      addRes('ConcavePolygonShape3D','FrameShape',[`data = ${packedV3(data.frame.vertices.map(p=>({...p,y:p.y+data.height/2})))}`,'backface_collision = true']);
      nodes.push(`[node name="FrameBody" type="StaticBody3D" parent="."]\ncollision_layer = ${profile.doorLayer}\ncollision_mask = ${profile.bodyMask}`);
      nodes.push(`[node name="CollisionShape3D" type="CollisionShape3D" parent="FrameBody"]\nshape = SubResource("FrameShape")`);
    }
  }else if(isDouble){
    const pair=buildDoubleDoorLeafMeshData(building,opening);
    const leftRes=multiSurfaceArrayMeshResource([
      {mesh:pair.left.panel,materialId:matDoor,surfaceName:'Door'},
      {mesh:pair.left.hardware,materialId:matHardware,surfaceName:'Hardware'},...pane(pair.left.glass),...meeting(pair.left.strip)
    ],'DoorLeafLeftMesh');
    const rightRes=multiSurfaceArrayMeshResource([
      {mesh:pair.right.panel,materialId:matDoor,surfaceName:'Door'},
      {mesh:pair.right.hardware,materialId:matHardware,surfaceName:'Hardware'},...pane(pair.right.glass)
    ],'DoorLeafRightMesh');
    if(leftRes) resources.push(leftRes.text);
    if(rightRes) resources.push(rightRes.text);
    // The left leaf's box takes in its meeting strip: closed doors leave no slit for a ray.
    const strip=pair.centerGap+MEETING_LAP;
    addRes('BoxShape3D','DoorShapeLeft',[`size = ${v3(pair.leafWidth+strip,pair.innerHeight,pair.panelThickness)}`]);
    addRes('BoxShape3D','DoorShapeRight',[`size = ${v3(pair.leafWidth,pair.innerHeight,pair.panelThickness)}`]);

    const leftHingeX=-pair.innerWidth/2;
    const rightHingeX=pair.innerWidth/2;
    const leftLeafX=pair.leafWidth/2;
    const rightLeafX=-pair.leafWidth/2;
    const leafY=pair.height/2;
    const collisionY=pair.height/2+pair.panelCenterY;
    interactionWidth=pair.innerWidth+interactionWidthPadding;
    interactionHeight=pair.innerHeight;
    interactionY=collisionY;

    nodes.push(`[node name="Hinge" type="Node3D" parent="."]\nposition = ${v3(leftHingeX,0,0)}`);
    if(leftRes) nodes.push(`[node name="DoorMesh" type="MeshInstance3D" parent="Hinge"]\nposition = ${v3(leftLeafX,leafY,0)}\nmesh = SubResource("DoorLeafLeftMesh")${partMeta('door_leaf')}`);
    nodes.push(`[node name="AnimatableBody3D" type="AnimatableBody3D" parent="Hinge"]\nsync_to_physics = false\ncollision_layer = ${profile.doorLayer}\ncollision_mask = ${profile.bodyMask}`);
    nodes.push(`[node name="CollisionShape3D" type="CollisionShape3D" parent="Hinge/AnimatableBody3D"]\nposition = ${v3(leftLeafX+strip/2,collisionY,0)}\nshape = SubResource("DoorShapeLeft")`);

    nodes.push(`[node name="Hinge2" type="Node3D" parent="."]\nposition = ${v3(rightHingeX,0,0)}`);
    if(rightRes) nodes.push(`[node name="DoorMesh" type="MeshInstance3D" parent="Hinge2"]\nposition = ${v3(rightLeafX,leafY,0)}\nmesh = SubResource("DoorLeafRightMesh")${partMeta('door_leaf')}`);
    nodes.push(`[node name="AnimatableBody3D" type="AnimatableBody3D" parent="Hinge2"]\nsync_to_physics = false\ncollision_layer = ${profile.doorLayer}\ncollision_mask = ${profile.bodyMask}`);
    nodes.push(`[node name="CollisionShape3D" type="CollisionShape3D" parent="Hinge2/AnimatableBody3D"]\nposition = ${v3(rightLeafX,collisionY,0)}\nshape = SubResource("DoorShapeRight")`);
  }else{
    const leafRes=multiSurfaceArrayMeshResource([
      {mesh:data.panel,materialId:matDoor,surfaceName:'Door'},
      {mesh:data.hardware,materialId:matHardware,surfaceName:'Hardware'},...pane(data.glass)
    ],'DoorLeafMesh');
    if(leafRes) resources.push(leafRes.text);
    addRes('BoxShape3D','DoorShape',[`size = ${v3(data.innerWidth,data.innerHeight,data.panelThickness)}`]);

    const hingeX=-data.innerWidth/2;
    const leafX=data.innerWidth/2;
    const leafY=data.height/2;
    const collisionY=data.height/2+data.panelCenterY;
    interactionY=collisionY;
    // Leaf bodies follow their rotating Hinge (sync_to_physics off): a synced
    // AnimatableBody3D only follows its own local transform.
    nodes.push(`[node name="Hinge" type="Node3D" parent="."]\nposition = ${v3(hingeX,0,0)}`);
    if(leafRes) nodes.push(`[node name="DoorMesh" type="MeshInstance3D" parent="Hinge"]\nposition = ${v3(leafX,leafY,0)}\nmesh = SubResource("DoorLeafMesh")${partMeta('door_leaf')}`);
    nodes.push(`[node name="AnimatableBody3D" type="AnimatableBody3D" parent="Hinge"]\nsync_to_physics = false\ncollision_layer = ${profile.doorLayer}\ncollision_mask = ${profile.bodyMask}`);
    nodes.push(`[node name="CollisionShape3D" type="CollisionShape3D" parent="Hinge/AnimatableBody3D"]\nposition = ${v3(leafX,collisionY,0)}\nshape = SubResource("DoorShape")`);
  }

  if(profile.interactionArea){
  addRes('BoxShape3D','DoorInteractionShape_GP',[`size = ${v3(interactionWidth,interactionHeight,interactionDepth)}`]);
  nodes.push(`[node name="InteractionArea" type="Area3D" parent="."]\neditor_description = "Stationary doorway interaction target. Remains targetable while the physical door leaf is open and its moving collider is disabled."\ncollision_layer = 4\ncollision_mask = 0`);
  nodes.push(`[node name="CollisionShape3D" type="CollisionShape3D" parent="InteractionArea"]\nposition = ${v3(0,interactionY,0)}\nshape = SubResource("DoorInteractionShape_GP")`);

  }

  const sceneNodes=options.collision===false?nodes.filter(n=>!/^\[node[^\n]*type="(?:StaticBody3D|AnimatableBody3D|CollisionShape3D|Area3D)"/.test(n)):nodes;
  const sceneResources=options.collision===false?resources.filter(r=>!/^\[sub_resource type="(?:BoxShape3D|ConvexPolygonShape3D|ConcavePolygonShape3D)"/.test(r)):resources;
  const loadSteps=sceneResources.length+1;
  return finalizeScene(`[gd_scene load_steps=${loadSteps} format=3]\n\n${sceneResources.join('\n\n')}\n\n${sceneNodes.join('\n\n')}\n`,options);
}

// building.slabsByRoom: split a story's automatic floor/ceiling areas by its
// labelled solid or label regions (first region wins an overlap). Pieces are
// named after the region; the rest keeps the plain name. Off: one piece.
// Labelled solid/label regions of a story, in order, with unique node-name
// suffixes (shared by the floor, ceiling and wall-face splits).
// The exact region label and ID on per-room nodes: node names drop characters
// outside A–Z a–z 0–9 _ - space, so games should match rooms by this metadata.
const roomMeta=region=>`\nmetadata/building_room = ${JSON.stringify(String(region.label))}\nmetadata/building_region_id = ${JSON.stringify(String(region.id))}`;
function storyRooms(view){
  const used=new Set(),usedIds=new Set();
  return (view.regions||[]).filter(r=>r.effect!=='void'&&typeof r.label==='string'&&r.label.trim()&&rectValid(r)).map(region=>{
    let suffix='_'+nodeClean(region.label),n=2;while(used.has(suffix.toLowerCase()))suffix=`_${nodeClean(region.label)}_${n++}`;used.add(suffix.toLowerCase());
    // Godot sub-resource IDs allow only letters, digits and underscores; node names keep the hyphen.
    let idSuffix=suffix.replace(/[^A-Za-z0-9_]/g,'_');n=2;while(usedIds.has(idSuffix.toLowerCase()))idSuffix=`${suffix.replace(/[^A-Za-z0-9_]/g,'_')}_${n++}`;usedIds.add(idSuffix.toLowerCase());
    return {suffix,idSuffix,room:region.label.replace(/["\\]/g,''),meta:roomMeta(region),cells:regionAreaCells(region)};
  });
}
export function slabPiecesByRoom(building,view,areas){
  if(building.slabsByRoom!==true)return [{suffix:'',room:null,areas}];
  const rooms=storyRooms(view);
  if(!rooms.length)return [{suffix:'',room:null,areas}];
  const out=[];let rest=areas.map(a=>a.polygon?a:polygonArea(areaPoints(a))).filter(Boolean);
  for(const room of rooms){
    const inside=intersectPolygonAreas(rest,room.cells).filter(a=>areaSize(a)>1e-6);
    if(!inside.length)continue;
    rest=subtractPolygonAreas(rest,room.cells);
    out.push({suffix:room.suffix,idSuffix:room.idSuffix,room:room.room,meta:room.meta,areas:inside});
  }
  return rest.some(a=>areaSize(a)>1e-6)?[...out,{suffix:'',room:null,areas:rest.filter(a=>areaSize(a)>1e-6)}]:out;
}
// slabsByRoom also splits room-facing wall meshes (InsideFaces, SideAFaces,
// SideBFaces): each triangle is clipped by every room's plan cells; a face
// is tested a few millimetres out along its normal, so a face on a room
// boundary belongs to the room it faces. Returns [{suffix, room, mesh}].
export function wallMeshPiecesByRoom(building,view,mesh){
  if(building.slabsByRoom!==true||!mesh?.vertices?.length)return [{suffix:'',room:null,mesh}];
  const rooms=storyRooms(view);if(!rooms.length)return [{suffix:'',room:null,mesh}];
  const pieces=rooms.map(r=>({suffix:r.suffix,idSuffix:r.idSuffix,room:r.room,meta:r.meta,mesh:{vertices:[],normals:[],uvs:[]}})),rest={suffix:'',room:null,mesh:{vertices:[],normals:[],uvs:[]}};
  const lerp=(a,b,t)=>({p:{x:a.p.x+(b.p.x-a.p.x)*t,y:a.p.y+(b.p.y-a.p.y)*t,z:a.p.z+(b.p.z-a.p.z)*t},uv:{u:a.uv.u+(b.uv.u-a.uv.u)*t,v:a.uv.v+(b.uv.v-a.uv.v)*t}});
  const clip=(poly,n,d)=>{const out=[];for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length],da=n.x*a.p.x+n.z*a.p.z-d,db=n.x*b.p.x+n.z*b.p.z-d;if(da<=1e-9)out.push(a);if((da>1e-9)!==(db>1e-9))out.push(lerp(a,b,da/(da-db)));}return out.length>=3?out:[];};
  const emit=(target,poly,normal)=>{for(let i=1;i<poly.length-1;i++)for(const v of [poly[0],poly[i],poly[i+1]]){target.vertices.push({...v.p});target.normals.push({...normal});target.uvs.push({...v.uv});}};
  for(let t=0;t<mesh.vertices.length;t+=3){
    const normal=mesh.normals[t],shift=.005;
    let remaining=[[0,1,2].map(k=>({p:mesh.vertices[t+k],uv:mesh.uvs[t+k]}))];
    rooms.forEach((room,ri)=>{
      for(const cell of room.cells){
        const next=[];
        for(const poly of remaining){
          let inside=poly;
          for(const {n,d} of edgePlanes(areaPoints(cell))){
            const dd=d-shift*(n.x*normal.x+n.z*normal.z);
            // Cut only a face that lies on both sides. One that merely touches the
            // line would leave a zero-width sliver, doubled again by each later line.
            const far=inside.map(v=>n.x*v.p.x+n.z*v.p.z-dd);
            if(Math.max(...far)<=1e-6)continue;
            if(Math.min(...far)>=-1e-6){next.push(inside);inside=[];break;}
            next.push(clip(inside,{x:-n.x,z:-n.z},-dd));inside=clip(inside,n,dd);
          }
          if(inside.length)emit(pieces[ri].mesh,inside,normal);
        }
        remaining=next;
      }
    });
    for(const poly of remaining)emit(rest.mesh,poly,normal);
  }
  return [...pieces,rest].filter(p=>p.mesh.vertices.length);
}

// Elevator scenes (elevators/<building>_elevator_NNN_<label>.tscn), instanced
// under the building root's Elevators node like door scenes.
export function elevatorSceneDescriptors(building){
  const base=exportBase(building);
  return (building.elevators||[]).map((elevator,i)=>{const n=String(i+1).padStart(3,'0');return {elevator,number:n,extId:`ElevatorScene_${n}`,filename:`elevators/${base}_elevator_${n}_${fileSlug(elevator.label||elevator.id)}.tscn`};});
}
// The static elevator assembly; the game moves Car between the Stops markers
// and slides the landing doors (no script is included, as with doors).
export function exportElevatorTscn(building,elevator,options={}){
  const profile=exportProfile(building,options),layout=elevatorLayout(building,elevator),resources=[],nodes=[];
  const addRes=(type,id,props)=>resources.push(`[sub_resource type="${type}" id="${id}"]\n${props.join('\n')}`);
  const matShaft='Material_ElevatorShaft',matCar='Material_ElevatorCar',matDoor='Material_ElevatorDoor';
  addRes('StandardMaterial3D',matShaft,['albedo_color = Color(0.55, 0.55, 0.57, 1)','roughness = 0.9']);
  addRes('StandardMaterial3D',matCar,['albedo_color = Color(0.62, 0.58, 0.5, 1)','roughness = 0.6']);
  addRes('StandardMaterial3D',matDoor,['albedo_color = Color(0.7, 0.72, 0.75, 1)','metallic = 0.6','roughness = 0.35']);
  const mesh=boxes=>{const w=meshWriter();for(const b of boxes)addLocalBoxToMesh(w,b.size,b.pos);return w;};
  // Separate surfaces for a game layer: shaft ShaftOutside/ShaftInside/ShaftEdges
  // (faces on the shaft's outer or inner boundary, the rest), car CarFloor/CarWalls/CarCeiling.
  const {width,depth}=layout.size,hw=width/2,hd=depth/2,t=layout.shaftWall,near=(a,b)=>Math.abs(a-b)<1e-6;
  const shaftSurfaces={ShaftOutside:meshWriter(),ShaftInside:meshWriter(),ShaftEdges:meshWriter()};
  const shaftSurface=(n,c)=>n.y?'ShaftEdges':n.x?(near(c.x,n.x*hw)?'ShaftOutside':near(c.x,-n.x*(hw-t))?'ShaftInside':'ShaftEdges'):(near(c.z,n.z*hd)?'ShaftOutside':near(c.z,-n.z*(hd-t))?'ShaftInside':'ShaftEdges');
  for(const b of layout.shaft)addLocalBoxFaces((n,c)=>shaftSurfaces[shaftSurface(n,c)],b.size,b.pos);
  const carSurfaces={CarFloor:meshWriter(),CarWalls:meshWriter(),CarCeiling:meshWriter()};
  for(const b of layout.car)addLocalBoxToMesh(carSurfaces[b.surface],b.size,b.pos);
  let shapes=0;const shape=(parent,box)=>{const id=`ElevatorShape_${++shapes}`;addRes('BoxShape3D',id,[`size = ${v3(box.size.x,box.size.y,box.size.z)}`]);nodes.push(`[node name="CollisionShape_${shapes}" type="CollisionShape3D" parent="${parent}"]\nposition = ${v3(box.pos.x,box.pos.y,box.pos.z)}\nshape = SubResource("${id}")`);};
  const label=String(elevator.label||elevator.id).replace(/["\\]/g,'');
  nodes.push(`[node name="Elevator" type="Node3D"]\neditor_description = "${label}: elevator with ${layout.stops.length} stops. Move Car on Y between the Stops markers (Stop_NN.position.y); open by sliding the car's CarDoorLeft/CarDoorRight and the Landing's DoorLeft/DoorRight outward along X by leaf_travel. CallButton, Indicator and CarPanel markers are anchors for the game's controls. No script is included."\nmetadata/building_elevator_id = ${JSON.stringify(elevator.id)}\nmetadata/shaft_size = ${v3(width,layout.topY,depth)}\nmetadata/door_width = ${fmt(layout.size.doorWidth)}\nmetadata/door_height = ${fmt(layout.size.doorHeight)}`);
  const shaftRes=multiSurfaceArrayMeshResource(Object.entries(shaftSurfaces).map(([surfaceName,mesh])=>({mesh,materialId:matShaft,surfaceName})),'ElevatorShaftMesh');if(shaftRes)resources.push(shaftRes.text);
  if(shaftRes)nodes.push(`[node name="Shaft" type="MeshInstance3D" parent="."]\nmesh = SubResource("ElevatorShaftMesh")${partMeta('elevator_shaft')}`);
  nodes.push(`[node name="ShaftBody" type="StaticBody3D" parent="."]`);
  for(const b of layout.shaft)shape('ShaftBody',b);
  const carRes=multiSurfaceArrayMeshResource(Object.entries(carSurfaces).map(([surfaceName,mesh])=>({mesh,materialId:matCar,surfaceName})),'ElevatorCarMesh');if(carRes)resources.push(carRes.text);
  // Car and door leaves are the moving bodies themselves: AnimatableBody3D
  // follows its own transform, so moving Car (or a DoorLeft) moves its collision.
  const moving=options.collision===false?'Node3D':'AnimatableBody3D';
  nodes.push(`[node name="Car" type="${moving}" parent="."]\neditor_description = "Car floor at the bottom stop. Move this node on Y between the Stops markers; its collision and doors move with it."${options.collision===false?'':`\ncollision_layer = 1\ncollision_mask = ${profile.bodyMask}`}\nmetadata/leaf_travel = ${fmt(layout.carDoors.leafTravel)}`);
  if(carRes)nodes.push(`[node name="CarMesh" type="MeshInstance3D" parent="Car"]\nmesh = SubResource("ElevatorCarMesh")${partMeta('elevator_car')}`);
  for(const b of layout.car)shape('Car',b);
  const leafRes=arrayMeshResource(mesh([{size:layout.carDoors.leaves[0].size,pos:{x:0,y:0,z:0}}]),matDoor,'ElevatorDoorLeafMesh','Door');if(leafRes)resources.push(leafRes.text);
  // Door leaves are bodies too. The car's ride with it, so they follow their
  // parent's global transform (sync_to_physics off); landing leaves are moved directly.
  const doorLeaf=(parent,name,l,riding)=>{
    nodes.push(`[node name="${name}" type="${moving}" parent="${parent}"]\nposition = ${v3(l.pos.x,l.pos.y,l.pos.z)}${options.collision===false?'':`\ncollision_layer = ${profile.doorLayer}\ncollision_mask = ${profile.bodyMask}${riding?'\nsync_to_physics = false':''}`}`);
    nodes.push(`[node name="DoorMesh" type="MeshInstance3D" parent="${parent}/${name}"]\nmesh = SubResource("ElevatorDoorLeafMesh")${partMeta('elevator_door')}`);
    shape(`${parent}/${name}`,{size:l.size,pos:{x:0,y:0,z:0}});
  };
  for(const l of layout.carDoors.leaves)doorLeaf('Car',`CarDoor${l.side}`,l,true);
  nodes.push(`[node name="CarPanel" type="Marker3D" parent="Car"]\nposition = ${v3(layout.carPanel.x,layout.carPanel.y,layout.carPanel.z)}\neditor_description = "Anchor for the car's button panel (on the side wall right of the doors, seen from inside)."`);
  nodes.push(`[node name="Stops" type="Node3D" parent="."]`);
  for(const st of layout.stops)nodes.push(`[node name="${st.name}" type="Marker3D" parent="Stops"]\nposition = ${v3(0,st.y,0)}\nmetadata/building_floor_id = ${JSON.stringify(st.floorId)}\nmetadata/building_floor_label = ${JSON.stringify(st.label)}`);
  nodes.push(`[node name="Landings" type="Node3D" parent="."]`);
  for(const landing of layout.landings){
    const parent=`Landings/${landing.name}`;
    nodes.push(`[node name="${landing.name}" type="Node3D" parent="Landings"]\nposition = ${v3(0,landing.y,0)}\neditor_description = "Landing doors on ${String(landing.label).replace(/["\\]/g,'')}."\nmetadata/leaf_travel = ${fmt(landing.leafTravel)}\nmetadata/building_floor_id = ${JSON.stringify(landing.floorId)}`);
    for(const l of landing.leaves)doorLeaf(parent,`Door${l.side}`,l,false);
    nodes.push(`[node name="CallButton" type="Marker3D" parent="${parent}"]\nposition = ${v3(landing.callButton.x,landing.callButton.y,landing.callButton.z)}\neditor_description = "Anchor for the call button, right of the doors seen from the landing."`);
    nodes.push(`[node name="Indicator" type="Marker3D" parent="${parent}"]\nposition = ${v3(landing.indicator.x,landing.indicator.y,landing.indicator.z)}\neditor_description = "Anchor for the floor indicator above the doors."`);
  }
  if(layout.fittings){
    // Fittings are extra meshes beside the plain assembly's nodes, with no
    // collision. Buttons and displays are nodes of their own, so a game can
    // light or replace each one.
    const matFitting='Material_ElevatorFitting',matLit='Material_ElevatorLit',matDark='Material_ElevatorDisplay',lit={Button:matLit,CarLight:matLit,Display:matDark,CarPanels:matCar};
    addRes('StandardMaterial3D',matFitting,['albedo_color = Color(0.72, 0.74, 0.77, 1)','metallic = 0.7','roughness = 0.35']);
    addRes('StandardMaterial3D',matLit,['albedo_color = Color(1, 0.95, 0.82, 1)','emission_enabled = true','emission = Color(1, 0.93, 0.78, 1)']);
    addRes('StandardMaterial3D',matDark,['albedo_color = Color(0.05, 0.08, 0.1, 1)','roughness = 0.2']);
    const seen=new Map(),fitting=(pieces,id)=>{
      const key=JSON.stringify(pieces);if(seen.has(key))return seen.get(key);
      const bySurface={};
      for(const q of pieces){const w=bySurface[q.surface]??=meshWriter();if(q.axis)addLocalCylinderToMesh(w,q.size,q.pos,q.axis);else addLocalBoxToMesh(w,q.size,q.pos);}
      const r=multiSurfaceArrayMeshResource(Object.entries(bySurface).map(([surfaceName,mesh])=>({mesh,materialId:lit[surfaceName]||matFitting,surfaceName})),id);
      if(r)resources.push(r.text);seen.set(key,r?id:null);return seen.get(key);
    };
    const add=(parent,name,pieces,id,part,pos,extra='')=>{const mesh=pieces.length?fitting(pieces,id):null;if(mesh)nodes.push(`[node name="${name}" type="MeshInstance3D" parent="${parent}"]${pos?`\nposition = ${v3(pos.x,pos.y,pos.z)}`:''}\nmesh = SubResource("${mesh}")${extra}${partMeta(part)}`);};
    const meta=m=>Object.entries(m||{}).map(([k,v])=>`\nmetadata/${k} = ${JSON.stringify(v)}`).join('');
    const controls=(parent,set,id)=>{
      for(const q of set.buttons)add(parent,q.name,[q.piece],`${id}${q.name}Mesh`,'elevator_button',q.pos,meta(q.meta));
      add(parent,set.display.name,[set.display.piece],`${id}DisplayMesh`,'elevator_display',set.display.pos);
    };
    const {shaft,car,landings,leaf}=layout.fittings;
    add('.','ShaftFittings',shaft,'ElevatorShaftFittingsMesh','elevator_fitting');
    add('Car','CarFittings',car.fittings,'ElevatorCarFittingsMesh','elevator_fitting');controls('Car',car,'ElevatorCar');
    for(const s of ['Left','Right'])add(`Car/CarDoor${s}`,'DoorPanels',leaf,'ElevatorDoorPanelsMesh','elevator_door');
    landings.forEach((set,k)=>{
      const parent=`Landings/${layout.landings[k].name}`;
      add(parent,'LandingFittings',set.fittings,`ElevatorLandingFittingsMesh_${k+1}`,'elevator_fitting');controls(parent,set,`ElevatorLanding${k+1}`);
      for(const s of ['Left','Right'])add(`${parent}/Door${s}`,'DoorPanels',leaf,'ElevatorDoorPanelsMesh','elevator_door');
    });
  }
  const sceneNodes=options.collision===false?nodes.filter(n=>!/^\[node[^\n]*type="(?:StaticBody3D|CollisionShape3D)"/.test(n)):nodes;
  const sceneResources=options.collision===false?resources.filter(r=>!/^\[sub_resource type="BoxShape3D"/.test(r)):resources;
  return finalizeScene(`[gd_scene load_steps=${sceneResources.length+1} format=3]\n\n${sceneResources.join('\n\n')}\n\n${sceneNodes.join('\n\n')}\n`,options);
}

export function exportGodotTscn(building, options={collision:true, markers:true}, suppliedDoorScenes=null) {
  options={collision:true,markers:true,...options};
  assertValidBuilding(building);
  const profile=exportProfile(building,options);
  const floors=Array.isArray(building.floors)&&building.floors.length
    ? building.floors
    : [{id:'legacy_floor',label:'Floor 1',walls:building.walls||[],openings:building.openings||[],lights:building.lights||[],stairs:[]}];

  for(let fi=0;fi<floors.length;fi++){
    const view=floorView(building,floors[fi],fi===floors.length-1);
    const issues=validateOpeningLayout(view).filter(i=>i.type==='overlap'||i.type==='missing_wall');
    if(issues.length) throw new Error(`Floor ${fi+1}: ${issues[0].message}`);
  }

  const resources=[];
  const extResources=[];
  const nodes=[];
  let rid=0;
  const resId=prefix=>`${prefix}_${++rid}`;
  const addRes=(type,id,props)=>resources.push(`[sub_resource type="${type}" id="${id}"]\n${props.join('\n')}`);

  const matWall='Material_ExteriorWall', matExteriorInside='Material_ExteriorWallInside', matExteriorEdge='Material_ExteriorWallEdge';
  const matInteriorA='Material_InteriorWallA', matInteriorB='Material_InteriorWallB', matInteriorEdge='Material_InteriorWallEdge';
  const matFloorTop='Material_FloorTop', matFloorBottom='Material_FloorBottom', matFloorEdge='Material_FloorEdge';
  const matCeilingBottom='Material_CeilingBottom', matCeilingTop='Material_CeilingTop', matCeilingEdge='Material_CeilingEdge', matRoof='Material_Roof';
  const matWindowFrame='Material_WindowFrame', matWindowGlass='Material_WindowGlass', matStairs='Material_Stairs', matPlatform='Material_Platform', matPlatformSupport='Material_PlatformSupport', matRailing='Material_Railing';
  addRes('StandardMaterial3D',matWall,['albedo_color = Color(0.55, 0.50, 0.40, 1)','roughness = 0.9']);
  addRes('StandardMaterial3D',matExteriorInside,['albedo_color = Color(0.64, 0.61, 0.54, 1)','roughness = 0.95']);
  addRes('StandardMaterial3D',matExteriorEdge,['albedo_color = Color(0.58, 0.55, 0.49, 1)','roughness = 0.95']);
  addRes('StandardMaterial3D',matInteriorA,['albedo_color = Color(0.64, 0.61, 0.54, 1)','roughness = 0.95']);
  addRes('StandardMaterial3D',matInteriorB,['albedo_color = Color(0.64, 0.61, 0.54, 1)','roughness = 0.95']);
  addRes('StandardMaterial3D',matInteriorEdge,['albedo_color = Color(0.58, 0.55, 0.49, 1)','roughness = 0.95']);
  addRes('StandardMaterial3D',matFloorTop,['albedo_color = Color(0.32, 0.29, 0.23, 1)','roughness = 1.0']);
  addRes('StandardMaterial3D',matFloorBottom,['albedo_color = Color(0.70, 0.68, 0.61, 1)','roughness = 1.0']);
  addRes('StandardMaterial3D',matFloorEdge,['albedo_color = Color(0.42, 0.39, 0.33, 1)','roughness = 1.0']);
  addRes('StandardMaterial3D',matCeilingBottom,['albedo_color = Color(0.70, 0.68, 0.61, 1)','roughness = 1.0']);
  addRes('StandardMaterial3D',matCeilingTop,['albedo_color = Color(0.48, 0.46, 0.41, 1)','roughness = 1.0']);
  addRes('StandardMaterial3D',matCeilingEdge,['albedo_color = Color(0.58, 0.56, 0.51, 1)','roughness = 1.0']);
  addRes('StandardMaterial3D',matRoof,['albedo_color = Color(0.23, 0.18, 0.16, 1)','roughness = 0.95']);
  addRes('StandardMaterial3D',matWindowFrame,['albedo_color = Color(0.24, 0.20, 0.15, 1)','roughness = 0.88']);
  addRes('StandardMaterial3D',matWindowGlass,['transparency = 1','albedo_color = Color(0.30, 0.50, 0.58, 0.32)','roughness = 0.12']);
  addRes('StandardMaterial3D',matStairs,['albedo_color = Color(0.38, 0.31, 0.22, 1)','roughness = 0.95']);
  addRes('StandardMaterial3D',matPlatform,['albedo_color = Color(0.48, 0.41, 0.30, 1)','roughness = 0.97']);
  addRes('StandardMaterial3D',matPlatformSupport,['albedo_color = Color(0.37, 0.29, 0.20, 1)','roughness = 0.96']);
  addRes('StandardMaterial3D',matRailing,['albedo_color = Color(0.76, 0.70, 0.58, 1)','roughness = 0.9']);

  const doorScenes=suppliedDoorScenes||doorSceneDescriptors(building);
  const doorExtIds=new Set();
  for(const d of doorScenes) if(!doorExtIds.has(d.extId)){doorExtIds.add(d.extId);extResources.push(`[ext_resource type="PackedScene" path="${d.filename}" id="${d.extId}"]`);}
  const elevatorScenes=elevatorSceneDescriptors(building);
  for(const d of elevatorScenes)extResources.push(`[ext_resource type="PackedScene" path="${d.filename}" id="${d.extId}"]`);

  nodes.push(`[node name="${building.sceneName||nodeClean(building.name)}" type="Node3D"]`);
  if(elevatorScenes.length){
    nodes.push(`[node name="Elevators" type="Node3D" parent="."]\neditor_description = "Elevator assemblies: shaft, movable car, landing doors and stop markers (no scripts)."`);
    for(const d of elevatorScenes)nodes.push(`[node name="Elevator_${d.number}_${nodeClean(d.elevator.label||d.elevator.id)}" parent="Elevators" instance=ExtResource("${d.extId}")]\nposition = ${v3(d.elevator.x,elevatorLayout(building,d.elevator).base,d.elevator.z)}\nrotation = ${v3(0,elevatorYaw(d.elevator),0)}`);
  }

  const addBoxNode=(parent,name,size,position,rotation,materialId,collisionParent=null,part='roof')=>{
    const meshId=resId('BoxMesh');
    addRes('BoxMesh',meshId,[`material = SubResource("${materialId}")`,`size = ${v3(size.x,size.y,size.z)}`]);
    nodes.push(`[node name="${name}" type="MeshInstance3D" parent="${parent}"]\nposition = ${v3(position.x,position.y,position.z)}\nrotation = ${v3(rotation?.x||0,rotation?.y||0,rotation?.z||0)}\nmesh = SubResource("${meshId}")${partMeta(`${part}`)}`);
    if(options.collision&&collisionParent){
      const shapeId=resId('BoxShape');
      addRes('BoxShape3D',shapeId,[`size = ${v3(size.x,size.y,size.z)}`]);
      nodes.push(`[node name="${name}_Collision" type="CollisionShape3D" parent="${collisionParent}"]\nposition = ${v3(position.x,position.y,position.z)}\nrotation = ${v3(rotation?.x||0,rotation?.y||0,rotation?.z||0)}\nshape = SubResource("${shapeId}")`);
    }
  };


  // Roof part names carry no labels, so the ridge cap is recognisable by name.
  const addRoofBox=(parent,part,blockers,collisionParent,kind=/^RidgeCap_|_Ridge$/.test(part.name)?'ridge':'roof')=>{
    const faces=trimRoofBox(part,blockers);
    if(faces===null){addBoxNode(parent,part.name,part.size,part.pos,part.rot,matRoof,collisionParent,kind);return;}
    const mesh=meshWriter();
    for(const f of faces)mesh.face(f.points,f.uvs,f.normal);
    if(!mesh.vertices.length)return;
    const meshId=resId('RoofMesh'),res=arrayMeshResource(mesh,matRoof,meshId,'RoofFaces');
    if(!res)return;
    resources.push(res.text);
    nodes.push(`[node name="${part.name}" type="MeshInstance3D" parent="${parent}"]\nmesh = SubResource("${meshId}")${partMeta(`${kind}`)}`);
    if(options.collision&&collisionParent){
      const shapeId=resId('RoofShape');
      addRes('ConcavePolygonShape3D',shapeId,[`data = ${packedV3(mesh.vertices)}`,'backface_collision = true']);
      nodes.push(`[node name="${part.name}_Collision" type="CollisionShape3D" parent="${collisionParent}"]\nshape = SubResource("${shapeId}")`);
    }
  };


  const addClippedGableCollision=(parent,name,data)=>{
    if(!options.collision)return;const points=Object.values(data).flatMap(m=>m.vertices);if(!points.length)return;
    const shapeId=resId('GableShape');addRes('ConcavePolygonShape3D',shapeId,[`data = ${packedV3(points)}`,'backface_collision = true']);nodes.push(`[node name="${name}_Trimmed" type="CollisionShape3D" parent="${parent}"]\nshape = SubResource("${shapeId}")`);
  };
  const addGableCollision=(parent,name,rs,baseY,ridgeY,thickness)=>{
    const dir=rs.direction==='z'?'z':'x';
    const w=rs.maxX-rs.minX,d=rs.maxZ-rs.minZ,h=ridgeY-baseY;
    const ends=rs.gableEnds||'both';
    for(const side of ['min','max']){
      if(ends==='none'||(ends!=='both'&&ends!==side)||rs[side==='min'?'suppressMin':'suppressMax'])continue;
      const position={x:dir==='x'?rs[side==='min'?'minX':'maxX']:(rs.minX+rs.maxX)/2,
        y:baseY+h/2,z:dir==='z'?rs[side==='min'?'minZ':'maxZ']:(rs.minZ+rs.maxZ)/2};
      addPrismCollision(parent,name+'_'+side,{x:dir==='x'?d:w,y:h,z:thickness},position,{y:dir==='x'?Math.PI/2:0});
    }
  };

  const addPrismCollision=(parent,name,size,position,rotation)=>{
    if(!options.collision)return;
    const hx=size.x/2,hy=size.y/2,hz=size.z/2;
    const shapeId=resId('ConvexShape');
    addRes('ConvexPolygonShape3D',shapeId,[`points = ${packedV3([
      {x:-hx,y:-hy,z:-hz},{x:hx,y:-hy,z:-hz},{x:0,y:hy,z:-hz},
      {x:-hx,y:-hy,z:hz},{x:hx,y:-hy,z:hz},{x:0,y:hy,z:hz}
    ])}`]);
    nodes.push(`[node name="${name}" type="CollisionShape3D" parent="${parent}"]\nposition = ${v3(position.x,position.y,position.z)}\nrotation = ${v3(rotation?.x||0,rotation?.y||0,rotation?.z||0)}\nshape = SubResource("${shapeId}")`);
  };

  for(let fi=0;fi<floors.length;fi++){
    const floor=floors[fi];
    const topFloor=fi===floors.length-1;
    const floorRoofSections=building.roof?.type!=='none'?roofSectionsForFloor(building,fi):[];
    const view=floorView(building,floor,floorRoofSections.length>0);
    view.roofSections=floorRoofSections;
    // Floor nodes are spaced by wall height + the default slab thickness. On
    // upper floors, cover the visible slab edge with exterior facade. If this
    // story uses a thicker manual floor at the same elevation, extend the skirt
    // far enough to cover that manual slab too.
    const storyTopY=floorElevation(building,fi),surfaceTol=Math.max(.05,(Number(view.floorThickness)||.18)*.6);
    const manualStoryFloorThickness=Math.max(0,...(building.manualFloors||[]).filter(r=>rectValid(r)&&Math.abs((Number(r.topY)||0)-storyTopY)<=surfaceTol).map(r=>Math.max(.01,Number(r.thickness)||0)));
    const automaticStoryFloorThickness=view.autoFloor!==false?Math.max(.01,Number(view.floorThickness)||.18):0;
    view.storyFloorSkirt=fi>0?Math.max(Number(view.floorThickness)||.18,automaticStoryFloorThickness,manualStoryFloorThickness):0;
    // Keep the old name as a compatibility alias for older helper code/tests.
    view.exteriorFloorSkirt=view.storyFloorSkirt;
    const exposedCeilingRects=storyCeilingRectangles(building,fi);
    const fn=String(fi+1).padStart(2,'0');
    const prefix=`F${fn}_`;
    const floorName=`Floor_${fn}`;
    const elevation=floorElevation(building,fi);
    view._roofSource=building;view._roofOrigin=elevation;
    const exteriorWalls=view.walls.filter(w=>isExteriorWall(view,w));
    const interiorWalls=view.walls.filter(w=>!isExteriorWall(view,w));

    // Floor_NN follows the stack order; the floor ID stays put when floors are inserted (Dirtscape).
    nodes.push(`[node name="${floorName}" type="Node3D" parent="."]${elevation?`\nposition = ${v3(0,elevation,0)}`:''}\neditor_description = "${tscnText(floor.label||`Floor ${fi+1}`)}; elevation ${fmt(elevation)}m"${floor.id?`\nmetadata/building_floor_id = ${JSON.stringify(String(floor.id))}`:''}${floor.label?`\nmetadata/building_floor_label = ${JSON.stringify(String(floor.label))}`:''}`);
    // Editor metadata only: no region meshes, scripts, or gameplay markers.
    if(floor.regions?.length) nodes[nodes.length-1]+='\nmetadata/building_regions = '+JSON.stringify(floor.regions.map(r=>({id:r.id,label:r.label||'Region',kind:r.kind||'room',effect:r.effect||'label',minX:r.minX,maxX:r.maxX,minZ:r.minZ,maxZ:r.maxZ,...(r.polygon?{polygon:r.polygon}:{} )})));

    nodes.push(`[node name="Geometry" type="Node3D" parent="${floorName}"]`);
    nodes.push(`[node name="Walls" type="Node3D" parent="${floorName}/Geometry"]`);
    if(options.collision) nodes.push(`[node name="Collision" type="StaticBody3D" parent="${floorName}"]`);
    if(options.markers) nodes.push(`[node name="Openings" type="Node3D" parent="${floorName}"]`);
    // Authored references always export; options.markers controls only the
    // generated opening helpers. Notes are intentionally JSON-only.
    if(floor.markers?.length){
      nodes.push(`[node name="Markers" type="Node3D" parent="${floorName}"]`);
      floor.markers.forEach((marker,i)=>{
        const markerName=`Marker_${String(i+1).padStart(3,'0')}_${nodeClean(marker.label)}`,p=marker.position;
        nodes.push(`[node name="${markerName}" type="Marker3D" parent="${floorName}/Markers"]\nposition = ${v3(p.x,p.y,p.z)}\nmetadata/building_marker_id = ${JSON.stringify(marker.id||'')}\nmetadata/building_marker_name = ${JSON.stringify(marker.label)}`);
      });
    }

    const exteriorResources=exteriorWalls.length?exteriorArrayMeshResources(view,matWall,matExteriorInside,matExteriorEdge,prefix):null;
    const interiorResources=interiorWalls.length?interiorArrayMeshResources(view,matInteriorA,matInteriorB,matInteriorEdge,prefix):null;
    if(exteriorResources){
      if(exteriorResources.outside)resources.push(exteriorResources.outside.text);
      if(exteriorResources.inside)resources.push(exteriorResources.inside.text);
      if(exteriorResources.edges)resources.push(exteriorResources.edges.text);
      nodes.push(`[node name="ExteriorWalls" type="Node3D" parent="${floorName}/Geometry/Walls"]`);
      if(exteriorResources.outside)nodes.push(`[node name="OutsideFaces" type="MeshInstance3D" parent="${floorName}/Geometry/Walls/ExteriorWalls"]\nmesh = SubResource("${exteriorResources.ids.outside}")\neditor_description = "Outward-facing exterior faces."${partMeta('exterior_wall')}`);
      if(exteriorResources.inside&&building.slabsByRoom===true){
        // Room-facing faces per labelled room (slabsByRoom); the rest keeps the plain name.
        resources.splice(resources.indexOf(exteriorResources.inside.text),1);
        for(const piece of wallMeshPiecesByRoom(building,view,exteriorResources.data.inside)){
          const id=`${exteriorResources.ids.inside}${piece.idSuffix||''}`,res=arrayMeshResource(piece.mesh,matExteriorInside,id,'InsideFaces');if(!res)continue;resources.push(res.text);
          nodes.push(`[node name="InsideFaces${piece.suffix}" type="MeshInstance3D" parent="${floorName}/Geometry/Walls/ExteriorWalls"]\nmesh = SubResource("${id}")\neditor_description = "${piece.room?`Inward-facing exterior faces in ${piece.room}.`:'Inward-facing faces of the exterior shell.'}"${piece.meta||''}${partMeta('exterior_wall')}`);
        }
      }else if(exteriorResources.inside)nodes.push(`[node name="InsideFaces" type="MeshInstance3D" parent="${floorName}/Geometry/Walls/ExteriorWalls"]\nmesh = SubResource("${exteriorResources.ids.inside}")\neditor_description = "Inward-facing faces of the exterior shell."${partMeta('exterior_wall')}`);
      if(exteriorResources.edges)nodes.push(`[node name="EdgeFaces" type="MeshInstance3D" parent="${floorName}/Geometry/Walls/ExteriorWalls"]\nmesh = SubResource("${exteriorResources.ids.edges}")\neditor_description = "Surfaces: EdgeFaces (wall tops and free ends), RevealFaces (the sides, top and sill of door and window openings)."${partMeta('exterior_wall')}`);
    }
    if(interiorResources){
      if(interiorResources.sideA)resources.push(interiorResources.sideA.text);
      if(interiorResources.sideB)resources.push(interiorResources.sideB.text);
      if(interiorResources.edges)resources.push(interiorResources.edges.text);
      nodes.push(`[node name="InteriorWalls" type="Node3D" parent="${floorName}/Geometry/Walls"]`);
      for(const [key,surface,material,description] of [['sideA','SideAFaces',matInteriorA,'One face direction of the baked interior walls.'],['sideB','SideBFaces',matInteriorB,'Opposite face direction of the baked interior walls.']]){
        if(!interiorResources[key])continue;
        if(building.slabsByRoom!==true){nodes.push(`[node name="${surface}" type="MeshInstance3D" parent="${floorName}/Geometry/Walls/InteriorWalls"]\nmesh = SubResource("${interiorResources.ids[key]}")\neditor_description = "${description}"${partMeta('interior_wall')}`);continue;}
        resources.splice(resources.indexOf(interiorResources[key].text),1);
        for(const piece of wallMeshPiecesByRoom(building,view,interiorResources.data[key])){
          const id=`${interiorResources.ids[key]}${piece.idSuffix||''}`,res=arrayMeshResource(piece.mesh,material,id,surface);if(!res)continue;resources.push(res.text);
          nodes.push(`[node name="${surface}${piece.suffix}" type="MeshInstance3D" parent="${floorName}/Geometry/Walls/InteriorWalls"]\nmesh = SubResource("${id}")\neditor_description = "${piece.room?`Interior wall faces in ${piece.room}.`:description}"${piece.meta||''}${partMeta('interior_wall')}`);
        }
      }
      if(interiorResources.edges)nodes.push(`[node name="EdgeFaces" type="MeshInstance3D" parent="${floorName}/Geometry/Walls/InteriorWalls"]
mesh = SubResource("${interiorResources.ids.edges}")
editor_description = "Surfaces: EdgeFaces (wall tops, bottoms and exposed ends), RevealFaces (the sides and top of openings)."${partMeta('interior_wall')}`);
    }

    const windowCfg=building.windowMesh||{enabled:true};
    const windows=windowCfg.enabled?view.openings.filter(o=>o.type==='window'&&o.windowStyle!=='empty'&&findWall(view,o.wallId)):[];
    if(windows.length)nodes.push(`[node name="Windows" type="Node3D" parent="${floorName}/Geometry"]`);
    for(let wi=0;wi<windows.length;wi++){
      const opening=windows[wi], safe=constrainedOpening(view,opening);
      const resourceId=`${prefix}WindowMesh_${String(wi+1).padStart(3,'0')}`;
      const resource=windowArrayMeshResource(view,safe,matWindowFrame,matWindowGlass,resourceId);
      if(!resource)continue;
      resources.push(resource.text);
      const wall=findWall(view,safe.wallId),p=openingAnchor(view,safe),L=wallLength(wall),rotY=L>EPS?-Math.atan2(wall.b.z-wall.a.z,wall.b.x-wall.a.x):0;
      const y=safe.sill+safe.height/2;
      const name=`Window_${String(wi+1).padStart(3,'0')}${safe.label?'_'+nodeClean(safe.label):''}`;
      nodes.push(`[node name="${name}" type="MeshInstance3D" parent="${floorName}/Geometry/Windows"]\nposition = ${v3(p.x,y,p.z)}\nrotation = ${v3(0,rotY,0)}\nmesh = SubResource("${resourceId}")${openingMeta(safe)}${partMeta('window')}`);
      if(options.collision&&resource.data.custom)resource.data.solids.forEach((points,i)=>{
        const shapeId=resId('WindowShape');addRes('ConvexPolygonShape3D',shapeId,[`points = ${packedV3(points)}`]);
        nodes.push(`[node name="${name}_Collision${i?'_'+(i+1):''}" type="CollisionShape3D" parent="${floorName}/Collision" groups=["${profile.windowGroup}"]]\nposition = ${v3(p.x,y,p.z)}\nrotation = ${v3(0,rotY,0)}\nshape = SubResource("${shapeId}")`);
      });
      else if(options.collision){
        const shapeId=resId('WindowShape'),depth=Math.max(.02,Math.min(resource.data.frameDepth,building.wallThickness||resource.data.frameDepth));
        addRes('BoxShape3D',shapeId,[`size = ${v3(resource.data.width,resource.data.height,depth)}`]);
        nodes.push(`[node name="${name}_Collision" type="CollisionShape3D" parent="${floorName}/Collision" groups=["${profile.windowGroup}"]]\nposition = ${v3(p.x,y,p.z)}\nrotation = ${v3(0,rotY,0)}\nshape = SubResource("${shapeId}")`);
      }
    }

    const floorDoors=doorScenes.filter(d=>d.floorIndex===fi);
    if(floorDoors.length)nodes.push(`[node name="Doors" type="Node3D" parent="${floorName}/Geometry"]`);
    for(const d of floorDoors){
      const safe=constrainedOpening(view,d.opening),wall=findWall(view,safe.wallId);if(!wall)continue;
      const p=openingAnchor(view,safe),L=wallLength(wall),rotY=L>EPS?-Math.atan2(wall.b.z-wall.a.z,wall.b.x-wall.a.x):0;
      const name=`Door_${d.number}${safe.label?'_'+nodeClean(safe.label):''}`;
      nodes.push(`[node name="${name}" parent="${floorName}/Geometry/Doors" instance=ExtResource("${d.extId}")]\nposition = ${v3(p.x,0,p.z)}\nrotation = ${v3(0,rotY,0)}${openingMeta(safe)}`);
    }

    const lights=Array.isArray(floor.lights)?floor.lights:[];
    if(lights.length)nodes.push(`[node name="Lights" type="Node3D" parent="${floorName}"]`);
    for(let li=0;li<lights.length;li++){
      const light=lights[li]||{},pos=light.position||{x:0,y:2.2,z:0},c=light.color||{r:1,g:.65,b:.34,a:1};
      const energy=Math.max(0,Number.isFinite(Number(light.energy))?Number(light.energy):2.35),range=Math.max(.1,Number.isFinite(Number(light.range))?Number(light.range):8);
      const shadows=typeof light.shadows==='boolean'?light.shadows:true,group=lightGroupFor(light,profile);
      const name=`Light_${String(li+1).padStart(3,'0')}_${nodeClean(light.label||'Light')}`;
      nodes.push(`[node name="${name}" type="OmniLight3D" parent="${floorName}/Lights" groups=["${group}"]]\nposition = ${v3(Number(pos.x)||0,Number(pos.y)||0,Number(pos.z)||0)}\nlight_color = Color(${fmt(c.r??1)}, ${fmt(c.g??.65)}, ${fmt(c.b??.34)}, ${fmt(c.a??1)})\nlight_energy = ${fmt(energy)}\nshadow_enabled = ${shadows?'true':'false'}\nomni_range = ${Number.isInteger(range)?range.toFixed(1):fmt(range)}`);
    }

    if(options.collision){
      let ic=0,ec=0;
      if(hasProfileWalls(view)){
        const data=buildProfileMeshData(view),points=Object.values(data).flatMap(m=>m.vertices);
        if(points.length){const shapeId=resId('ProfileWallShape');addRes('ConcavePolygonShape3D',shapeId,[`data = ${packedV3(points)}`,'backface_collision = true']);nodes.push(`[node name="ShapedWallCollision" type="CollisionShape3D" parent="${floorName}/Collision"]\nshape = SubResource("${shapeId}")`);}
      }
      for(const box of hasProfileWalls(view)?[]:buildMergedWallCollisionBoxes(view)){
        const shapeId=resId('BoxShape');addRes('BoxShape3D',shapeId,[`size = ${v3(box.size.x,box.size.y,box.size.z)}`]);
        const name=box.exterior?`ExteriorCollision_${String(++ec).padStart(3,'0')}`:`WallCollision_${String(++ic).padStart(3,'0')}`;
        nodes.push(`[node name="${name}" type="CollisionShape3D" parent="${floorName}/Collision"]\nposition = ${v3(box.position.x,box.position.y,box.position.z)}\nrotation = ${v3(box.rotation.x,box.rotation.y,box.rotation.z)}\nshape = SubResource("${shapeId}")`);
      }
    }

    const bounds=boundsOfBuilding(view),structureBounds=boundsOfStructuralFloor(view),autoRoofBounds=boundsOfAutomaticRoof(view),cx=(bounds.minX+bounds.maxX)/2,cz=(bounds.minZ+bounds.maxZ)/2;
    if((view.walls.length||(view.slabs||[]).some(rectValid)||(view.regions||[]).some(r=>r.effect==='solid'&&rectValid(r)))&&structureBounds.width>.05&&structureBounds.depth>.05){
      const belowStairs=fi>0?(floors[fi-1].stairs||[]):[];
      const surfaceTol=Math.max(.05,(Number(view.floorThickness)||.18)*.6);
      if(view.autoFloor!==false){
        const manualFloorOverrides=manualFloorRectanglesAtLevel(building,elevation,surfaceTol);
        const floorRects=subtractRectAreas(floorRectanglesForView(view,belowStairs),manualFloorOverrides);
        // slabsByRoom: one mesh per labelled room region (materials per room,
        // fewer lights per mesh); collision below stays whole.
        for(const piece of slabPiecesByRoom(building,view,floorRects)){
          const floorFaces=buildSlabFaceMeshData(piece.areas,view.floorThickness,0);
          const floorMeshId=`${prefix}FloorMesh${piece.idSuffix||''}`;
          const floorRes=multiSurfaceArrayMeshResource([
            {mesh:floorFaces.top,materialId:matFloorTop,surfaceName:'TopFaces'},
            {mesh:floorFaces.bottom,materialId:matFloorBottom,surfaceName:'BottomFaces'},
            {mesh:floorFaces.edges,materialId:matFloorEdge,surfaceName:'EdgeFaces'}
          ],floorMeshId);
          if(floorRes)resources.push(floorRes.text);
          if(floorRes)nodes.push(`[node name="FloorSlab${piece.suffix}" type="MeshInstance3D" parent="${floorName}/Geometry"]
mesh = SubResource("${floorMeshId}")
editor_description = "${piece.room?`Automatic floor of ${piece.room}. `:'Automatic floor mesh after independent manual-floor overrides. '}Surfaces: TopFaces, BottomFaces, EdgeFaces."${piece.meta||''}${partMeta('floor')}`);
        }
        if(options.collision){
          for(let pi=0;pi<floorRects.length;pi++){
            if(floorRects[pi].polygon){
              const shapeId=resId('FloorShape'),points=areaPoints(floorRects[pi]).flatMap(p=>[{...p,y:0},{...p,y:(0)-(view.floorThickness)}]);
              addRes('ConvexPolygonShape3D',shapeId,[`points = ${packedV3(points)}`]);
              nodes.push(`[node name="FloorCollision_${String(pi+1).padStart(3,'0')}" type="CollisionShape3D" parent="${floorName}/Collision"]\nshape = SubResource("${shapeId}")`);continue;
            }
            const r=floorRects[pi],w=r.maxX-r.minX,d=r.maxZ-r.minZ,px=(r.minX+r.maxX)/2,pz=(r.minZ+r.maxZ)/2,shapeId=resId('FloorShape');
            addRes('BoxShape3D',shapeId,[`size = ${v3(w,view.floorThickness,d)}`]);
            nodes.push(`[node name="FloorCollision_${String(pi+1).padStart(3,'0')}" type="CollisionShape3D" parent="${floorName}/Collision"]
position = ${v3(px,-view.floorThickness/2,pz)}
shape = SubResource("${shapeId}")`);
          }
        }
      }

      // Only exposed parts of a story receive an automatic ceiling. Manual
      // ceilings at the same absolute top height replace the overlapping area.
      const ceiling=building.ceiling||{thickness:.12};
      if(view.autoCeiling!==false&&exposedCeilingRects.length){
        const t=Math.max(.02,Number(ceiling.thickness)||.12),ceilingTopAbs=elevation+view.wallHeight;
        const manualCeilingOverrides=manualCeilingRectanglesAtLevel(building,ceilingTopAbs,Math.max(.05,t*.6));
        const ceilingRects=subtractRectAreas(exposedCeilingRects,manualCeilingOverrides);
        // With roof none the ceiling's top is open to view, and it lies in the
        // plane of the wall-top caps where it runs under the walls; clip it out
        // there so the two do not z-fight.
        const openTop=building.roof?.type==='none'&&view.walls.length;
        const wallSolids=openTop?(hasProfileWalls(view)?profileWallSolids(view,exteriorWallOutsideSign,isExteriorWall):wallUnionSolids(view)):null;
        for(const piece of slabPiecesByRoom(building,view,ceilingRects)){
          const ceilingTop=meshWriter(),topWriter=openTop?unionFaceWriter(ceilingTop,Infinity,wallSolids):ceilingTop;
          const ceilingFaces={...buildSlabFaceMeshData(piece.areas,t,view.wallHeight,{top:topWriter}),top:ceilingTop};
          const ceilingMeshId=`${prefix}CeilingMesh${piece.idSuffix||''}`;
          const ceilingRes=multiSurfaceArrayMeshResource([
            {mesh:ceilingFaces.bottom,materialId:matCeilingBottom,surfaceName:'RoomFaces'},
            {mesh:ceilingFaces.top,materialId:matCeilingTop,surfaceName:'RoofSideFaces'},
            {mesh:ceilingFaces.edges,materialId:matCeilingEdge,surfaceName:'EdgeFaces'}
          ],ceilingMeshId);
          if(ceilingRes)resources.push(ceilingRes.text);
          if(ceilingRes)nodes.push(`[node name="Ceiling${piece.suffix}" type="MeshInstance3D" parent="${floorName}/Geometry"]
mesh = SubResource("${ceilingMeshId}")
editor_description = "${piece.room?`Automatic ceiling of ${piece.room}. `:'Automatic ceiling mesh after independent manual-ceiling overrides. '}Surfaces: RoomFaces, RoofSideFaces, EdgeFaces."${piece.meta||''}${partMeta('ceiling')}`);
        }
        if(options.collision){
          for(let pi=0;pi<ceilingRects.length;pi++){
            if(ceilingRects[pi].polygon){
              const shapeId=resId('CeilingShape'),points=areaPoints(ceilingRects[pi]).flatMap(p=>[{...p,y:view.wallHeight},{...p,y:(view.wallHeight)-(t)}]);
              addRes('ConvexPolygonShape3D',shapeId,[`points = ${packedV3(points)}`]);
              nodes.push(`[node name="CeilingCollision_${String(pi+1).padStart(3,'0')}" type="CollisionShape3D" parent="${floorName}/Collision"]\nshape = SubResource("${shapeId}")`);continue;
            }
            const r=ceilingRects[pi],w=r.maxX-r.minX,d=r.maxZ-r.minZ,px=(r.minX+r.maxX)/2,pz=(r.minZ+r.maxZ)/2,shapeId=resId('CeilingShape');
            addRes('BoxShape3D',shapeId,[`size = ${v3(w,t,d)}`]);
            nodes.push(`[node name="CeilingCollision_${String(pi+1).padStart(3,'0')}" type="CollisionShape3D" parent="${floorName}/Collision"]
position = ${v3(px,view.wallHeight-t/2,pz)}
shape = SubResource("${shapeId}")`);
          }
        }
      }
    }


    // The glass of a glass railing is a surface of its own, as in windows.
    const railMeshResource=(data,id)=>multiSurfaceArrayMeshResource([{mesh:data.mesh,materialId:matRailing,surfaceName:'Railing'},...(data.top.vertices.length?[{mesh:data.top,materialId:matRailing,surfaceName:'TopRail'}]:[]),...(data.glass.vertices.length?[{mesh:data.glass,materialId:matWindowGlass,surfaceName:'Glass'}]:[])],id);
    // A handrail in its stair's (or platform steps') node: one mesh and one body.
    const addRailNodes=(data,at,id,description)=>{
      const res=data&&railMeshResource(data,id);if(!res)return;
      resources.push(res.text);
      nodes.push(`[node name="Handrail" type="MeshInstance3D" parent="${at}"]
mesh = SubResource("${id}")
editor_description = "${description}"${partMeta('railing')}`);
      if(!options.collision||!data.collision.length)return;
      nodes.push(`[node name="HandrailBody" type="StaticBody3D" parent="${at}"]
collision_layer = 1
collision_mask = ${profile.bodyMask}`);
      data.collision.forEach((solid,i)=>{
        const shapeId=resId('HandrailShape');addRes('ConvexPolygonShape3D',shapeId,[`points = ${packedV3(solid.points)}`]);
        nodes.push(`[node name="Shape_${String(i+1).padStart(3,'0')}" type="CollisionShape3D" parent="${at}/HandrailBody"]
shape = SubResource("${shapeId}")`);
      });
    };
    const platforms=Array.isArray(floor.platforms)?floor.platforms.filter(rectValid):[];
    if(platforms.length) nodes.push(`[node name="Platforms" type="Node3D" parent="${floorName}/Geometry"]`);
    for(let pi=0;pi<platforms.length;pi++){
      const plat=platforms[pi];
      const meshId=`${prefix}PlatformMesh_${String(pi+1).padStart(3,'0')}`;
      const faces=buildSlabFaceMeshData([plat],view.floorThickness,Number(plat.height)||0);
      const res=multiSurfaceArrayMeshResource([
        {mesh:faces.top,materialId:matPlatform,surfaceName:'TopFaces'},
        {mesh:faces.bottom,materialId:matFloorBottom,surfaceName:'BottomFaces'},
        {mesh:faces.edges,materialId:matFloorEdge,surfaceName:'EdgeFaces'}
      ],meshId);
      if(res) resources.push(res.text);
      const name=`${plat.kind==='deck'?'Deck':'Porch'}_${String(pi+1).padStart(3,'0')}${plat.label?'_'+nodeClean(plat.label):''}`;
      if(res) nodes.push(`[node name="${name}" type="MeshInstance3D" parent="${floorName}/Geometry/Platforms"]
mesh = SubResource("${meshId}")${partMeta('platform')}`);
      if(options.collision){
        const shapeId=resId('PlatformShape');
        addRes('BoxShape3D',shapeId,[`size = ${v3(plat.maxX-plat.minX,view.floorThickness,plat.maxZ-plat.minZ)}`]);
        nodes.push(`[node name="${name}_Collision" type="CollisionShape3D" parent="${floorName}/Collision"]
position = ${v3((plat.minX+plat.maxX)/2,(Number(plat.height)||0)-view.floorThickness/2,(plat.minZ+plat.maxZ)/2)}
shape = SubResource("${shapeId}")`);
      }
      const support=coveredPlatformSupports(view,plat),leanTo=leanToRoof(building,fi,view,plat);
      if(leanTo)addRoofBox(`${floorName}/Geometry/Platforms`,{...leanTo.part,name:`${name}_Roof`},[],options.collision?`${floorName}/Collision`:null,'roof');
      if((support.posts||[]).length || (support.sides||[]).length){
        const supportParent=`${floorName}/Geometry/Platforms`;
        // Under the main roof the supports reach the wall top; under a lean-to, its underside.
        const topY=Number(plat.height)||0, postTopAt=pt=>leanTo?leanTo.postTop(pt):view.wallHeight, beamYAt=side=>(leanTo?leanTo.beamTop(side):view.wallHeight)-0.08;
        for(let si=0;si<support.posts.length;si++){
          const pt=support.posts[si],postH=Math.max(0.2, postTopAt(pt)-topY);
          addBoxNode(supportParent,`${name}_Post_${String(si+1).padStart(3,'0')}`,{x:0.12,y:postH,z:0.12},{x:pt.x,y:topY+postH/2,z:pt.z},{x:0,y:0,z:0},matPlatformSupport,options.collision?`${floorName}/Collision`:null,'post');
        }
        for(let si=0;si<support.sides.length;si++){
          const side=support.sides[si],beamY=beamYAt(side);
          if(side.axis==='x'){
            const len=side.x1-side.x0; if(len<=0.05) continue;
            addBoxNode(supportParent,`${name}_Beam_${String(si+1).padStart(3,'0')}`,{x:len+0.12,y:0.16,z:0.12},{x:(side.x0+side.x1)/2,y:beamY,z:side.z},{x:0,y:0,z:0},matPlatformSupport,options.collision?`${floorName}/Collision`:null,'beam');
          } else {
            const len=side.z1-side.z0; if(len<=0.05) continue;
            addBoxNode(supportParent,`${name}_Beam_${String(si+1).padStart(3,'0')}`,{x:0.12,y:0.16,z:len+0.12},{x:side.x,y:beamY,z:(side.z0+side.z1)/2},{x:0,y:0,z:0},matPlatformSupport,options.collision?`${floorName}/Collision`:null,'beam');
          }
        }
      }
      // Optional steps up to the deck, from the floor or from steps.base (platform.steps).
      const stepRails=platformStepRails(view,plat);
      if(stepRails){
        const node=`${name}_StepRails`,{stair,base,solids}=stepRails;
        nodes.push(`[node name="${node}" type="Node3D" parent="${floorName}/Geometry/Platforms"]
position = ${v3(stair.x,base,stair.z)}
rotation = ${v3(0,stairYaw(stair.direction),0)}`);
        addRailNodes({mesh:solidsMesh(solids.visual),top:solidsMesh(solids.top),glass:solidsMesh(solids.glass),collision:solids.collision},`${floorName}/Geometry/Platforms/${node}`,`${prefix}StepRailMesh_${String(pi+1).padStart(3,'0')}`,'Handrail of the steps up to this platform.');
      }
      platformStepBoxes(plat).forEach((step,si)=>addBoxNode(`${floorName}/Geometry/Platforms`,`${name}_Step_${String(si+1).padStart(2,'0')}`,step.size,step.pos,{x:0,y:0,z:0},matPlatform,options.collision?`${floorName}/Collision`:null,'step'));
    }

    const railings=Array.isArray(floor.railings)?floor.railings:[];
    if(railings.length) nodes.push(`[node name="Railings" type="Node3D" parent="${floorName}/Geometry"]`);
    for(let ri=0;ri<railings.length;ri++){
      const rail=railings[ri],len=Math.hypot(rail.b.x-rail.a.x, rail.b.z-rail.a.z); if(len<=EPS) continue;
      const railingData=buildRailingMeshData(rail); if(!railingData) continue;
      const meshId=`${prefix}RailingMesh_${String(ri+1).padStart(3,'0')}`;
      const res=railMeshResource(railingData,meshId); if(res) resources.push(res.text);
      const cx=(rail.a.x+rail.b.x)/2, cz=(rail.a.z+rail.b.z)/2, yaw=-Math.atan2(rail.b.z-rail.a.z, rail.b.x-rail.a.x), railElevation=Number(rail.elevation)||0;
      const name=`Railing_${String(ri+1).padStart(3,'0')}${rail.label?'_'+nodeClean(rail.label):''}`;
      if(res) nodes.push(`[node name="${name}" type="MeshInstance3D" parent="${floorName}/Geometry/Railings"]
position = ${v3(cx,railElevation,cz)}
rotation = ${v3(0,yaw,0)}
mesh = SubResource("${meshId}")${partMeta('railing')}`);
      if(options.collision){
        const shapeId=resId('RailingShape');
        addRes('BoxShape3D',shapeId,[`size = ${v3(len, Math.max(0.4, Number(rail.height)||1), 0.12)}`]);
        nodes.push(`[node name="${name}_Collision" type="CollisionShape3D" parent="${floorName}/Collision"]
position = ${v3(cx,railElevation+Math.max(0.4, Number(rail.height)||1)/2,cz)}
rotation = ${v3(0,yaw,0)}
shape = SubResource("${shapeId}")`);
      }
    }

    const stairs=Array.isArray(floor.stairs)?floor.stairs:[];
    if(stairs.length)nodes.push(`[node name="Stairs" type="Node3D" parent="${floorName}/Geometry"]`);
    // Turning stairs, spirals and ladders: one mesh, one body with a convex
    // shape per ramp, landing or part of a spiral tread, and the optional fill.
    const addSolidStair=(stair,data,si,sid)=>{
      const nnn=String(si+1).padStart(3,'0'),ladder=data.style==='ladder',part=ladder?'ladder':'stair';
      const name=`${ladder?'Ladder':'Staircase'}_${nnn}${stair.label?'_'+nodeClean(stair.label):''}`,at=`${floorName}/Geometry/Stairs/${name}`;
      const meshName=ladder?'LadderMesh':data.style==='steps'?'Steps':'RampMesh',surface=ladder?'Ladder':data.style==='steps'?'Steps':'Ramp';
      const res=arrayMeshResource(data.mesh,matStairs,sid,surface);if(res)resources.push(res.text);
      const blockerId=`${prefix}UnderStairMesh_${nnn}`,blockerRes=data.blockerMesh?arrayMeshResource(data.blockerMesh,matStairs,blockerId,'UnderStairFill'):null;if(blockerRes)resources.push(blockerRes.text);
      nodes.push(`[node name="${name}" type="Node3D" parent="${floorName}/Geometry/Stairs"]
position = ${v3(Number(stair.x)||0,0,Number(stair.z)||0)}
rotation = ${v3(0,stairYaw(stair.direction),0)}
metadata/${ladder?`climb_height = ${fmt(data.rise)}`:`stair_shape = "${data.shape}"`}`);
      if(res)nodes.push(`[node name="${meshName}" type="MeshInstance3D" parent="${at}"]
mesh = SubResource("${sid}")
editor_description = "${ladder?'Ladder. Climb between the ClimbBottom and ClimbTop markers (no script is included).':`${{l:'L-shaped',u:'U-shaped',spiral:'Spiral'}[data.shape]} ${data.style==='steps'?`${data.steps}-step staircase`:'ramp'} with smooth walking collision.`}"${partMeta(part)}`);
      if(blockerRes)nodes.push(`[node name="UnderStairBlockerMesh" type="MeshInstance3D" parent="${at}"]
mesh = SubResource("${blockerId}")
editor_description = "Visible fill closing the space beneath this staircase."${partMeta('stair_blocker')}`);
      if(options.collision)for(const [body,solids] of [[ladder?'LadderBody':'WalkableRamp',data.solids.collision],['UnderStairBlocker',data.solids.blocker]]){
        if(!solids.length)continue;
        nodes.push(`[node name="${body}" type="StaticBody3D" parent="${at}"]
collision_layer = 1
collision_mask = ${profile.bodyMask}`);
        solids.forEach((solid,i)=>{
          const shapeId=resId('StairShape');addRes('ConvexPolygonShape3D',shapeId,[`points = ${packedV3(solid.points)}`]);
          nodes.push(`[node name="Shape_${String(i+1).padStart(3,'0')}" type="CollisionShape3D" parent="${at}/${body}"]
shape = SubResource("${shapeId}")`);
        });
      }
      if(ladder){
        const climb=ladderClimb(stair,data.rise);
        for(const [marker,q,text] of [['ClimbBottom',climb.bottom,'Where a climber stands at the foot, facing -Z to the ladder.'],['ClimbTop',climb.top,'Where a climber stands after stepping off onto the floor above.']])
          nodes.push(`[node name="${marker}" type="Marker3D" parent="${at}"]\nposition = ${v3(q.x,q.y,q.z)}\neditor_description = "${text}"`);
      }
      return name;
    };
    const addHandrail=(stair,si,name)=>addRailNodes(buildHandrailMeshData(view,stair,building.floors[fi+1]),`${floorName}/Geometry/Stairs/${name}`,`${prefix}HandrailMesh_${String(si+1).padStart(3,'0')}`,'Handrail of this staircase, along its flights and landings.');
    for(let si=0;si<stairs.length;si++){
      const stair=stairs[si],data=buildStairMeshData(view,stair,building.floors[fi+1]?.stairs),sid=`${prefix}StairMesh_${String(si+1).padStart(3,'0')}`;
      if(data.solids){addHandrail(stair,si,addSolidStair(stair,data,si,sid));continue;}
      const stairRes=arrayMeshResource(data.mesh,matStairs,sid,data.style==='steps'?'Steps':'Ramp');if(stairRes)resources.push(stairRes.text);
      const blockerId=`${prefix}UnderStairMesh_${String(si+1).padStart(3,'0')}`;
      const blockerRes=data.blockerMesh?arrayMeshResource(data.blockerMesh,matStairs,blockerId,'UnderStairFill'):null;if(blockerRes)resources.push(blockerRes.text);
      const name=`Staircase_${String(si+1).padStart(3,'0')}${stair.label?'_'+nodeClean(stair.label):''}`,yaw=stairYaw(stair.direction);
      nodes.push(`[node name="${name}" type="Node3D" parent="${floorName}/Geometry/Stairs"]
position = ${v3(Number(stair.x)||0,0,Number(stair.z)||0)}
rotation = ${v3(0,yaw,0)}`);
      if(stairRes)nodes.push(`[node name="${data.style==='steps'?'Steps':'RampMesh'}" type="MeshInstance3D" parent="${floorName}/Geometry/Stairs/${name}"]
mesh = SubResource("${sid}")
editor_description = "${data.style==='steps'?`Visible ${data.steps}-step staircase with smooth ramp walking collision.`:'Thin smooth ramp slab with matching walking collision.'}"${partMeta('stair')}`);
      if(blockerRes)nodes.push(`[node name="UnderStairBlockerMesh" type="MeshInstance3D" parent="${floorName}/Geometry/Stairs/${name}"]
mesh = SubResource("${blockerId}")
editor_description = "Visible fill closing the space beneath this ${data.style==='steps'?'staircase':'ramp'}."${partMeta('stair_blocker')}`);
      if(options.collision){
        const rampShapeId=resId('StairRampShape');
        const rx=data.width/2,rz=data.run/2,rampPlan=(d0,d1)=>[{x:-rx,z:rz-d0},{x:rx,z:rz-d0},{x:rx,z:rz-d1},{x:-rx,z:rz-d1}];
        addRes('ConvexPolygonShape3D',rampShapeId,[`points = ${packedV3(rampCollision(rampPlan,data.run,0,data.rise,data.rampThickness/Math.cos(data.angle),data.rampThickness*Math.sin(data.angle)))}`]);
        nodes.push(`[node name="WalkableRamp" type="StaticBody3D" parent="${floorName}/Geometry/Stairs/${name}"]
collision_layer = 1
collision_mask = ${profile.bodyMask}`);
        nodes.push(`[node name="CollisionShape3D" type="CollisionShape3D" parent="${floorName}/Geometry/Stairs/${name}/WalkableRamp"]
shape = SubResource("${rampShapeId}")`);
        if(data.blockBelow){
          const blockerShapeId=resId('UnderStairShape'),hw=data.width/2,hr=data.run/2;
          addRes('ConvexPolygonShape3D',blockerShapeId,[`points = ${packedV3([
            {x:-hw,y:0,z:hr},{x:hw,y:0,z:hr},{x:-hw,y:0,z:-hr},{x:hw,y:0,z:-hr},
            {x:-hw,y:data.blockerRise,z:-hr},{x:hw,y:data.blockerRise,z:-hr}
          ])}`]);
          nodes.push(`[node name="UnderStairBlocker" type="StaticBody3D" parent="${floorName}/Geometry/Stairs/${name}"]
collision_layer = 1
collision_mask = ${profile.bodyMask}`);
          nodes.push(`[node name="CollisionShape3D" type="CollisionShape3D" parent="${floorName}/Geometry/Stairs/${name}/UnderStairBlocker"]
shape = SubResource("${blockerShapeId}")`);
        }
      }
      addHandrail(stair,si,name);
    }

    if(options.markers){
      let oi=0;
      for(const raw of view.openings){
        const safe=constrainedOpening(view,raw),wall=findWall(view,safe.wallId);if(!wall)continue;
        const p=openingAnchor(view,safe),L=wallLength(wall),rotY=L>EPS?-Math.atan2(wall.b.z-wall.a.z,wall.b.x-wall.a.x):0;
        const y=safe.type==='door'?safe.height/2:safe.sill+safe.height/2;
        const name=`${safe.type==='door'?'Door':'Window'}_${String(++oi).padStart(3,'0')}${safe.label?'_'+nodeClean(safe.label):''}`;
        // Exterior doors: the outward normal, and a Threshold marker at the door's
        // foot on the wall's outer face, its -Z facing out (Dirtscape: terrain steps).
        const exteriorDoor=safe.type==='door'&&L>EPS&&isExteriorWall(view,wall),out=exteriorDoor?exteriorWallOutsideSign(view,wall):0;
        const normal=exteriorDoor?{x:-out*(wall.b.z-wall.a.z)/L,z:out*(wall.b.x-wall.a.x)/L}:null;
        nodes.push(`[node name="${name}" type="Marker3D" parent="${floorName}/Openings"]\nposition = ${v3(p.x,y,p.z)}\nrotation = ${v3(0,rotY,0)}${openingMeta(safe)}${normal?`\nmetadata/outward_normal = ${v3(normal.x,0,normal.z)}`:''}`);
        if(exteriorDoor)nodes.push(`[node name="Threshold" type="Marker3D" parent="${floorName}/Openings/${name}"]\nposition = ${v3(0,-y,out*(Number(view.wallThickness)||.18)/2)}\nrotation = ${v3(0,out>0?Math.PI:0,0)}`);
      }
    }

    if(building.roof?.type!=='none'&&floorRoofSections.length){
      nodes.push(`[node name="Roof" type="Node3D" parent="${floorName}/Geometry"]`);
      const roofSections=floorRoofSections;
      for(let rsi=0;rsi<roofSections.length;rsi++){
        const rs=roofSections[rsi],dir=rs.direction||'x',type=rs.type||building.roof.type;
        const parts=roofBoxParts(rs,roofWithSupport(building),view.wallHeight,rsi);
        if(!parts.length)continue;
        if(type==='gable'&&exteriorWalls.length){
          const rise=(dir==='x'?rs.maxZ-rs.minZ:rs.maxX-rs.minX)/2*Math.tan((Number(rs.pitch)||building.roof.pitch||35)*Math.PI/180);
          const gables=trimmedGableEnds({...rs,pitch:Number(rs.pitch)||building.roof.pitch||35},view.wallHeight,building.wallThickness,roofInteriorBlockers(building,rs,elevation+view.wallHeight,elevation));
          if(gables)addClippedGableCollision(`${floorName}/Collision`,`GableCollision_${rsi+1}`,buildTrimmedGableMeshData(gables));
          else addGableCollision(`${floorName}/Collision`,`GableCollision_${rsi+1}`,rs,view.wallHeight,view.wallHeight+rise,building.wallThickness);
        }
        const blockers=roofInteriorBlockers(building,rs,elevation+view.wallHeight,elevation);
        for(const part of parts)addRoofBox(`${floorName}/Geometry/Roof`,part,blockers,options.collision?`${floorName}/Collision`:null);
      }
    }
  }

  // Independent floor and ceiling slabs use absolute world heights, just like
  // manual roofs. They are not owned by Floor_XX and can span any footprint.
  const exportManualSlabs=(list,kind)=>{
    const items=(list||[]).filter(rectValid);if(!items.length)return;
    const isCeiling=kind==='ceiling',nodeName=isCeiling?'ManualCeilings':'ManualFloors',collisionName=isCeiling?'ManualCeilingCollision':'ManualFloorCollision';
    nodes.push(`[node name="${nodeName}" type="Node3D" parent="."]
editor_description = "Independent ${kind} slabs with absolute top heights; not owned by floors."`);
    if(options.collision)nodes.push(`[node name="${collisionName}" type="StaticBody3D" parent="."]`);
    for(let si=0;si<items.length;si++){
      const s=items[si],idx=String(si+1).padStart(3,'0'),t=Math.max(.01,Number(s.thickness)||(isCeiling?Number(building.ceiling?.thickness)||.12:Number(building.floorThickness)||.18)),topY=Number(s.topY)||0;
      const meshId=`${isCeiling?'ManualCeiling':'ManualFloor'}Mesh_${idx}`,faces=buildSlabFaceMeshData([s],t,topY);
      const res=multiSurfaceArrayMeshResource(isCeiling?[
        {mesh:faces.bottom,materialId:matCeilingBottom,surfaceName:'RoomFaces'},
        {mesh:faces.top,materialId:matCeilingTop,surfaceName:'TopFaces'},
        {mesh:faces.edges,materialId:matCeilingEdge,surfaceName:'EdgeFaces'}
      ]:[
        {mesh:faces.top,materialId:matFloorTop,surfaceName:'TopFaces'},
        {mesh:faces.bottom,materialId:matFloorBottom,surfaceName:'BottomFaces'},
        {mesh:faces.edges,materialId:matFloorEdge,surfaceName:'EdgeFaces'}
      ],meshId);
      if(res){resources.push(res.text);nodes.push(`[node name="${isCeiling?'ManualCeiling':'ManualFloor'}_${idx}${s.label?'_'+nodeClean(s.label):''}" type="MeshInstance3D" parent="${nodeName}"]
mesh = SubResource("${meshId}")${partMeta(`${isCeiling?'ceiling':'floor'}`)}`);}
      if(options.collision){const w=s.maxX-s.minX,d=s.maxZ-s.minZ,shapeId=resId(isCeiling?'ManualCeilingShape':'ManualFloorShape');addRes('BoxShape3D',shapeId,[`size = ${v3(w,t,d)}`]);nodes.push(`[node name="${isCeiling?'ManualCeiling':'ManualFloor'}Collision_${idx}" type="CollisionShape3D" parent="${collisionName}"]
position = ${v3((s.minX+s.maxX)/2,topY-t/2,(s.minZ+s.maxZ)/2)}
shape = SubResource("${shapeId}")`);}
    }
  };
  exportManualSlabs(building.manualFloors,'floor');
  exportManualSlabs(building.manualCeilings,'ceiling');

  // Manual roofs are building-level objects with their own absolute base height.
  // They intentionally live outside Floor_XX so a roof can cover any footprint
  // at any height without being repositioned by floor ownership.
  const manualRoofs=(building.roofSections||[]).filter(rectValid);
  if(manualRoofs.length){
    nodes.push(`[node name="ManualRoofs" type="Node3D" parent="."]\neditor_description = "Independent roof footprints with absolute base heights; not owned by floors."`);
    if(options.collision)nodes.push(`[node name="ManualRoofCollision" type="StaticBody3D" parent="."]`);
    for(let ri=0;ri<manualRoofs.length;ri++){
      const rs=manualRoofs[ri],idx=String(ri+1).padStart(3,'0'),cx=(rs.minX+rs.maxX)/2,cz=(rs.minZ+rs.maxZ)/2,w=rs.maxX-rs.minX,d=rs.maxZ-rs.minZ;
      if(w<=.05||d<=.05)continue;
      const type=['gable','shed','flat','hip'].includes(rs.type)?rs.type:'gable',dir=rs.direction==='z'?'z':'x';
      const baseY=Number.isFinite(Number(rs.baseY))?Number(rs.baseY):(Number(building.wallHeight)||2.8);
      const pitch=Math.max(5,Math.min(70,Number(rs.pitch)||Number(building.roof?.pitch)||35))*Math.PI/180;
      const parent='ManualRoofs',collisionParent=options.collision?'ManualRoofCollision':null;
      const blockers=[...roofInteriorBlockers(building,rs,baseY),...roofAttachmentBlockers(building,rs)];
      for(const part of roofBoxParts(rs,roofWithSupport(building),baseY,ri,true))addRoofBox(parent,part,blockers,collisionParent);
      if(type==='gable'){
        const clipped=trimmedGableEnds({...rs,direction:dir,pitch:pitch*180/Math.PI},baseY,Math.max(.04,Number(building.wallThickness)||.18),blockers);
        if(clipped){
          const data=buildTrimmedGableMeshData(clipped),group=`ManualRoof_${idx}_GableFill`;
          if(Object.values(data).some(m=>m.vertices.length))nodes.push(`[node name="${group}" type="Node3D" parent="ManualRoofs"]`);
          for(const [key,face,material] of [['outside','OutsideFaces',matWall],['inside','InsideFaces',matExteriorInside],['edges','EdgeFaces',matExteriorEdge]]){const gid=`ManualRoofGableMesh_${idx}_${face}`,res=arrayMeshResource(data[key],material,gid,face);if(res){resources.push(res.text);nodes.push(`[node name="${face}" type="MeshInstance3D" parent="ManualRoofs/${group}"]\nmesh = SubResource("${gid}")${partMeta('gable')}`);}}
          addClippedGableCollision('ManualRoofCollision',`ManualGableCollision_${idx}`,data);continue;
        }
        const ridgeY=baseY+(dir==='x'?d:w)/2*Math.tan(pitch);

        const ends=['both','min','max','none'].includes(rs.gableEnds)?rs.gableEnds:'both';
        if(ends!=='none'){
          const outside=meshWriter(),inside=meshWriter(),edges=meshWriter(),thickness=Math.max(.04,Number(building.wallThickness)||.18);
          if(dir==='x'){
            const center=(rs.minZ+rs.maxZ)/2;
            if(ends==='both'||ends==='min')addGablePrismToSplitMeshes(outside,inside,edges,'x',rs.minX,rs.minZ,rs.maxZ,center,baseY,ridgeY,thickness,-1);
            if(ends==='both'||ends==='max')addGablePrismToSplitMeshes(outside,inside,edges,'x',rs.maxX,rs.minZ,rs.maxZ,center,baseY,ridgeY,thickness,1);
          }else{
            const center=(rs.minX+rs.maxX)/2;
            if(ends==='both'||ends==='min')addGablePrismToSplitMeshes(outside,inside,edges,'z',rs.minZ,rs.minX,rs.maxX,center,baseY,ridgeY,thickness,-1);
            if(ends==='both'||ends==='max')addGablePrismToSplitMeshes(outside,inside,edges,'z',rs.maxZ,rs.minX,rs.maxX,center,baseY,ridgeY,thickness,1);
          }
          addGableCollision('ManualRoofCollision',`ManualGableCollision_${idx}`,rs,baseY,ridgeY,thickness);
          const group=`ManualRoof_${idx}_GableFill`;
          nodes.push(`[node name="${group}" type="Node3D" parent="ManualRoofs"]`);
          for(const [mesh,face,material] of [[outside,'OutsideFaces',matWall],[inside,'InsideFaces',matExteriorInside],[edges,'EdgeFaces',matExteriorEdge]]){
            const gid=`ManualRoofGableMesh_${idx}_${face}`,res=arrayMeshResource(mesh,material,gid,face);
            if(res){resources.push(res.text);nodes.push(`[node name="${face}" type="MeshInstance3D" parent="ManualRoofs/${group}"]\nmesh = SubResource("${gid}")${partMeta('gable')}`);}
          }
        }
      }
    }
  }

  const loadSteps=resources.length+extResources.length+1;
  const header=`[gd_scene load_steps=${loadSteps} format=3]\n\n`;
  const extBlock=extResources.length?extResources.join('\n')+'\n\n':'';
  return finalizeScene(header+extBlock+resources.join('\n\n')+'\n\n'+nodes.join('\n\n')+'\n',options);
}

// Bodies that hold the collision of many parts: each floor's Collision and the
// building-level manual surface bodies. Every other body belongs to one part.
export const SHARED_COLLISION_BODY=/^(?:Floor_\d+\/Collision|ManualRoofCollision|ManualFloorCollision|ManualCeilingCollision)$/;
const SHAPE_PARTS=[[/^ExteriorCollision_|^ShapedWallCollision$/,'exterior_wall'],[/^WallCollision_/,'interior_wall'],[/^(?:Manual)?FloorCollision_/,'floor'],[/^(?:Manual)?CeilingCollision_/,'ceiling'],[/^(?:Manual)?GableCollision_/,'gable']];
// Part of a shared-body shape that is not named after a mesh.
export const sharedShapePart=name=>SHAPE_PARTS.find(([re])=>re.test(name))?.[1]||null;
const BODY_PARTS={WalkableRamp:'stair',HandrailBody:'railing',LadderBody:'ladder',UnderStairBlocker:'stair_blocker',FrameBody:'door_frame',ShaftBody:'elevator_shaft',Car:'elevator_car'};
// The building part (metadata/building_part values) of every collision shape in
// a shared body and of every other collision body in an exported scene, by node
// path. Shapes and bodies carry no part metadata of their own, so exports are
// unchanged; game-layer collision rules and the glTF collision carriers use this.
// A "<mesh>_Collision" shape takes that mesh's part; shaped-wall collision is
// one shape for all shaped walls on a floor and counts as exterior_wall.
export function collisionParts(text){
  const nodes=String(text).split('\n\n').flatMap(block=>{
    const h=/^\[node name="([^"]+)"(?: type="([^"]+)")?(?: parent="([^"]+)")?/.exec(block);if(!h)return [];
    const [,name,type,parent]=h;
    return [{name,type,parent:parent??null,path:parent===undefined?'.':parent==='.'?name:`${parent}/${name}`,part:/^metadata\/building_part = "([^"]+)"$/m.exec(block)?.[1]||null}];
  });
  const meshes=nodes.filter(n=>n.type==='MeshInstance3D'&&n.part),parts={};
  const isBody=n=>/^(?:StaticBody3D|AnimatableBody3D|RigidBody3D|CharacterBody3D)$/.test(n.type||'');
  for(const body of nodes.filter(isBody)){
    if(SHARED_COLLISION_BODY.test(body.path)){
      const scope=body.path.startsWith('Floor_')?body.path.split('/')[0]+'/':null;
      for(const shape of nodes.filter(n=>n.type==='CollisionShape3D'&&n.parent===body.path)){
        const named=/^(.+)_Collision(?:_\d+)?$/.exec(shape.name)?.[1];
        const mesh=named&&meshes.find(m=>m.name===named&&(scope?m.path.startsWith(scope):!m.path.startsWith('Floor_')));
        parts[shape.path]=mesh?.part||sharedShapePart(shape.name);
      }
      continue;
    }
    // A dedicated body: by name, else the part of a mesh beside or inside it (door leaf bodies sit next to DoorMesh).
    const near=meshes.find(m=>m.parent===body.path)||meshes.find(m=>m.parent===body.parent);
    parts[body.path]=BODY_PARTS[body.name]||near?.part||null;
  }
  return parts;
}

// Colors in the browser are an authoring aid. Named surfaces stay available
// in Godot with empty slots by default; optional placeholders preserve old looks.
function finalizeScene(text,options){
  if(options.placeholderMaterials===true)return text;
  const blocks=text.split(/\n\n/).filter(b=>!b.startsWith('[sub_resource type="StandardMaterial3D"'));
  let result=blocks.join('\n\n').replace(/^"material": SubResource\("[^"]+"\),\n/gm,'').replace(/^material = SubResource\("[^"]+"\)\n/gm,'');
  const count=(result.match(/\[(?:sub_resource|ext_resource) /g)||[]).length+1;
  return result.replace(/load_steps=\d+/, 'load_steps='+count);
}

export function exportGodotFiles(building, options={collision:true,markers:true}) {
  options={collision:true,markers:true,...options};
  const validation=assertValidBuilding(building);
  const base=exportBase(building),tscnName=`${base}.tscn`;
  const doorScenes=doorSceneDescriptors(building);
  let doors=doorScenes.map(d=>({filename:d.filename,tscn:exportDoorTscn(d.view,d.opening,options),opening:d.opening,floorIndex:d.floorIndex}));
  if(options.shareDoorScenes===true){
    // Opt-in: doors whose scenes are byte-identical (same size, style, shape
    // and frame) instance one shared file. Off by default, so each door keeps
    // its own editable scene and existing exports are unchanged.
    const shared=new Map();
    doorScenes.forEach((d,i)=>{
      const text=doors[i].tscn;if(text==null)return;
      let scene=shared.get(text);
      if(!scene){const n=String(shared.size+1).padStart(3,'0');scene={filename:`doors/${base}_door_${n}_${fileSlug(d.opening.doorStyle||'door')}_${Math.round(d.opening.width*100)}x${Math.round(d.opening.height*100)}cm.tscn`,extId:`DoorScene_${n}`,text,users:[]};shared.set(text,scene);}
      d.filename=scene.filename;d.extId=scene.extId;scene.users.push(d.opening);
    });
    doors=[...[...shared.values()].map(q=>({filename:q.filename,tscn:q.text,openings:q.users,shared:q.users.length})),...doors.filter(d=>d.tscn==null)];
  }
  // Elevator scenes travel with the door scenes (kind: 'elevator').
  doors=[...doors,...elevatorSceneDescriptors(building).map(d=>({filename:d.filename,tscn:exportElevatorTscn(building,d.elevator,options),kind:'elevator',elevator:d.elevator}))];
  const files={base,tscnName,tscn:exportGodotTscn(building,options,doorScenes),doors,warnings:validation.warnings};
  // Optional game layer (materials, render layers, scripts, door children).
  return options.gameLayer?applyGameLayer(files,options.gameLayer):files;
}


function downloadBlob(filename,blob,delay=500){
  const url=URL.createObjectURL(blob);
  try{
    const a=document.createElement('a');a.href=url;a.download=filename;a.click();
  }finally{
    // Keep the normal handoff delay, but also release failed downloads.
    setTimeout(()=>URL.revokeObjectURL(url),delay);
  }
}

export function downloadBinary(filename, blob) {
  downloadBlob(filename,blob,1000);
}

export function downloadText(filename, text, mime='text/plain') {
  downloadBlob(filename,new Blob([text],{type:mime}));
}

function crc32(bytes){
  let crc=0xffffffff;
  for(const b of bytes){
    crc^=b;
    for(let k=0;k<8;k++) crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  return (crc^0xffffffff)>>>0;
}
function u16(v){return [v&255,(v>>>8)&255];}
function u32(v){return [v&255,(v>>>8)&255,(v>>>16)&255,(v>>>24)&255];}
function dosDateTime(date=new Date()){
  const year=Math.max(1980,date.getFullYear());
  const time=(date.getHours()<<11)|(date.getMinutes()<<5)|(date.getSeconds()>>1);
  const day=(year-1980)<<9 | (date.getMonth()+1)<<5 | date.getDate();
  return {time,day};
}
export function makeStoredZip(files,{date=new Date()}={}){
  const enc=new TextEncoder();
  const local=[]; const central=[]; let offset=0;
  const {time,day}=dosDateTime(date);
  for(const f of files){
    const name=enc.encode(f.name);
    const data=typeof f.data==='string'?enc.encode(f.data):f.data;
    const crc=crc32(data);
    const lh=new Uint8Array([
      ...u32(0x04034b50),...u16(20),...u16(0x0800),...u16(0),...u16(time),...u16(day),
      ...u32(crc),...u32(data.length),...u32(data.length),...u16(name.length),...u16(0),...name,...data
    ]);
    local.push(lh);
    const ch=new Uint8Array([
      ...u32(0x02014b50),...u16(20),...u16(20),...u16(0x0800),...u16(0),...u16(time),...u16(day),
      ...u32(crc),...u32(data.length),...u32(data.length),...u16(name.length),...u16(0),...u16(0),...u16(0),...u16(0),...u32(0),...u32(offset),...name
    ]);
    central.push(ch); offset+=lh.length;
  }
  const centralSize=central.reduce((n,a)=>n+a.length,0);
  const end=new Uint8Array([
    ...u32(0x06054b50),...u16(0),...u16(0),...u16(files.length),...u16(files.length),
    ...u32(centralSize),...u32(offset),...u16(0)
  ]);
  return new Blob([...local,...central,end],{type:'application/zip'});
}

export function downloadGodotPackage(building, options={collision:true,markers:true}) {
  const f=exportGodotFiles(building,options);
  const packageFiles=[{name:f.tscnName,data:f.tscn},...f.doors.map(d=>({name:d.filename,data:d.tscn}))];
  const blob=makeStoredZip(packageFiles);
  downloadBlob(`${f.base}_godot.zip`,blob,1000);
  return f;
}

// Backwards-compatible name used by older editor code. The export is now a
// package because the building scene instances separate door .tscn files.
export const downloadGodotTscn = downloadGodotPackage;
