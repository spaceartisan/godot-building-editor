// Window frames and glass that follow a shaped wall, and windows with a shared
// outline. Parts are drawn as cells of the front view (x along the wall, z up
// from the sill) and given depth; at each bend of the wall's profile the cells
// are cut, and every piece lies in the wall's own plane at that height. Depth
// is measured horizontally, as wall thickness is.
import {sampleWallType} from './wall-types.js';
import {areaPoints,cleanPolygon,clipPolygon,intersectPolygonAreas,subtractPolygonAreas} from './polygon-areas.js';
import {polygonSlabFaces} from './polygon-geometry.js';
import {insetOutline,openingOutline,openingShapeFor,outlineCells} from './opening-shapes.js';
const EPS=1e-6;

// How a wall profile moves across a window: null where it stays put. `sign`
// turns the profile's inward offset into the window's local depth direction.
export function windowBend(type,wallHeight,opening,thickness,sign){
  if(!type)return null;
  const low=Number(opening.sill)||0,offset=y=>sampleWallType(type,(low+y)/wallHeight,thickness).offset,middle=offset(opening.height/2);
  const cuts=type.stations.map(p=>p.height*wallHeight-low).filter(y=>y>EPS&&y<opening.height-EPS);
  if([0,opening.height,...cuts].every(y=>Math.abs(offset(y)-middle)<=1e-5))return null;
  return {cuts,depthAt:y=>sign*(offset(y)-middle)};
}
export function windowFrameWidth(building,opening){
  return Math.min(Math.max(.02,Number(building.windowMesh?.frameWidth)||.08),opening.width*.45,opening.height*.45);
}
// The cells of a window's frame bars, glazing bars and glass.
export function windowLayout(building,opening){
  const {width:w,height:h}=opening,frameWidth=windowFrameWidth(building,opening),shaped=!!openingShapeFor(building,opening);
  const outline=cleanPolygon(openingOutline(building,opening)),inner=insetOutline(outline,frameWidth,false);
  const glass=outlineCells(inner),frame=subtractPolygonAreas(outlineCells(outline),glass),bar=Math.max(.018,Math.min(frameWidth*.55,.045)),bars=[];
  if(['double_hung','four_pane'].includes(opening.windowStyle))bars.push({minX:-w/2,maxX:w/2,minZ:(h-bar)/2,maxZ:(h+bar)/2});
  if(opening.windowStyle==='four_pane')bars.push({minX:-bar/2,maxX:bar/2,minZ:0,maxZ:h});
  return {shaped,outline,inner,frameWidth,frame,glass,solid:outlineCells(outline),bars:bars.map(b=>intersectPolygonAreas(glass,[b]))};
}
const bands=(cells,height,cuts)=>{
  const levels=[0,...cuts,height].sort((a,b)=>a-b);
  return levels.slice(1).map((high,i)=>({low:levels[i],high,cells:cells.flatMap(cell=>{
    const p=clipPolygon(clipPolygon(areaPoints(cell),{x:0,z:-1},-levels[i]),{x:0,z:1},high);
    return p.length>=3?[{polygon:p}]:[];
  })}));
};
const without=(spans,holes)=>holes.reduce((list,[a,b])=>list.flatMap(([p,q])=>b<=p||a>=q?[[p,q]]:[[p,a],[b,q]].filter(([u,v])=>v-u>EPS)),spans);
// Faces of cells given a depth, in the window's local axes: x along the wall,
// y up from its middle, z across the wall.
export function extrudeFront(cells,height,depth,bend=null){
  const parts=bands(cells,height,bend?.cuts||[]),out=[],flat=f=>Math.abs(Math.abs(f.normal.z)-1)<1e-9&&!f.normal.y;
  const faces=parts.map(b=>b.cells.length?polygonSlabFaces(b.cells,depth,depth/2):{top:[],bottom:[],edges:[]});
  const spans=(i,level,up)=>(faces[i]?.edges||[]).filter(f=>flat(f)&&f.normal.z*up>0&&f.points.every(p=>Math.abs(p.z-level)<EPS)).map(f=>[Math.min(...f.points.map(p=>p.x)),Math.max(...f.points.map(p=>p.x))]);
  const put=f=>{
    const points=f.points.map(p=>({x:p.x,y:p.z-height/2,z:p.y+(bend?.depthAt(p.z)||0)}));
    const [a,b]=points,c=points.at(-1),u={x:b.x-a.x,y:b.y-a.y,z:b.z-a.z},v={x:c.x-a.x,y:c.y-a.y,z:c.z-a.z};
    let n={x:u.y*v.z-u.z*v.y,y:u.z*v.x-u.x*v.z,z:u.x*v.y-u.y*v.x};
    const l=Math.hypot(n.x,n.y,n.z);if(l<1e-10)return;
    const s=n.x*f.normal.x+n.y*f.normal.z+n.z*f.normal.y<0?-1/l:1/l;n={x:n.x*s,y:n.y*s,z:n.z*s};
    out.push({points,normal:n,uvs:points.map(p=>Math.abs(f.normal.y)>.5?{u:p.x,v:p.y}:Math.abs(f.normal.x)>.7?{u:p.z,v:p.y}:{u:p.x,v:p.z})});
  };
  parts.forEach((part,i)=>{
    for(const f of [...faces[i].top,...faces[i].bottom])put(f);
    for(const f of faces[i].edges){
      // Where two pieces meet at a bend, the cut between them is inside the bar.
      const level=f.points[0].z,up=f.normal.z>0,inside=flat(f)&&(up?i<parts.length-1&&Math.abs(level-part.high)<EPS:i>0&&Math.abs(level-part.low)<EPS);
      if(!inside){put(f);continue;}
      const own=[Math.min(...f.points.map(p=>p.x)),Math.max(...f.points.map(p=>p.x))];
      for(const [a,b] of without([own],spans(up?i+1:i-1,level,up?-1:1)))put({...f,points:[{x:a,y:-depth/2,z:level},{x:b,y:-depth/2,z:level},{x:b,y:depth/2,z:level},{x:a,y:depth/2,z:level}]});
    }
  });
  return out;
}
// Convex pieces that make the whole window solid, one or more per bend.
export function windowSolids(layout,height,depth,bend=null){
  // A bend within a rounding error of the sill or head leaves a sliver: too thin
  // to stop anything, and Unreal drops it. The pieces beside it close up to 5 mm.
  return bands(layout.solid,height,bend?.cuts||[]).filter(b=>b.high-b.low>.005).flatMap(b=>b.cells.map(cell=>areaPoints(cell).flatMap(p=>[-1,1].map(s=>({x:p.x,y:p.z-height/2,z:s*depth/2+(bend?.depthAt(p.z)||0)})))));
}
