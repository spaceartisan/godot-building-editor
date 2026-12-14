// Splits a story's wall edge mesh in two: the faces that line its door and
// window openings (jambs, heads, sills, arch soffits) become RevealFaces; wall
// tops, undersides and free ends stay EdgeFaces. Works on the finished mesh, so
// straight, shaped and arched walls share it and the geometry does not change.
import {wallLength,constrainedOpening} from './model.js';
import {openingCutters} from './opening-shapes.js';
import {wallTypeFor} from './wall-types.js';

const ON=1e-5,dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const lerp=(a,b,t)=>a+(b-a)*t;
const mix=(a,b,t)=>({p:{x:lerp(a.p.x,b.p.x,t),y:lerp(a.p.y,b.p.y,t),z:lerp(a.p.z,b.p.z,t)},uv:{u:lerp(a.uv.u,b.uv.u,t),v:lerp(a.uv.v,b.uv.v,t)}});
function split(poly,plane){
  const inside=[],outside=[];
  for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length],da=dot(a.p,plane.n)-plane.d,db=dot(b.p,plane.n)-plane.d;
    if(da<=ON)inside.push(a);
    if(da>=-ON)outside.push(a);
    if(da<-ON&&db>ON||da>ON&&db<-ON){const m=mix(a,b,da/(da-db));inside.push(m);outside.push(m);}
  }
  const solid=(side,sign)=>side.length>=3&&side.some(v=>sign*(dot(v.p,plane.n)-plane.d)>ON)?side:null;
  return {inside:solid(inside,-1),outside:solid(outside,1)};
}

// Each opening as convex cells of outward planes, bounded by its wall's thickness.
function openingCells(building){
  return (building.openings||[]).flatMap(raw=>{
    const wall=building.walls.find(w=>w.id===raw.wallId),L=wall?wallLength(wall):0;if(L<1e-6)return [];
    const o=constrainedOpening(building,raw),d={x:(wall.b.x-wall.a.x)/L,z:(wall.b.z-wall.a.z)/L},n={x:-d.z,y:0,z:d.x},across=n.x*wall.a.x+n.z*wall.a.z;
    const reach=Math.max(building.wallThickness/2,...(wallTypeFor(building,wall)?.stations||[]).map(s=>Math.abs(s.offset)+(s.thickness??building.wallThickness)/2))+1e-3;
    const band=[{n,d:across+reach},{n:{x:-n.x,y:0,z:-n.z},d:-across+reach}],sill=o.type==='window'?Number(o.sill)||0:0;
    return openingCutters(building,o,L,d,wall.a).map(planes=>({band,
      planes:planes.map(p=>({n:p.n,d:p.d+p.n.y*sill})),
      // A door has no sill: whatever lies under it is floor, not a reveal.
      lined:p=>o.type==='window'||p.n.y>-1+1e-6}));
  });
}

// Triangles written as a fan of one face, joined again so that cutting a
// whole jamb does not also cut along its diagonal.
function faces(mesh){
  const out=[],same=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<1e-9,V=mesh.vertices;
  for(let t=0;t<V.length;t+=3){
    const last=out.at(-1),normal=mesh.normals[t],v=k=>({p:V[t+k],uv:mesh.uvs[t+k]});
    if(last&&dot(last.normal,normal)>1-1e-9&&same(last.poly[0].p,V[t])){
      if(same(last.poly.at(-1).p,V[t+1])){last.poly.push(v(2));last.end=t+3;continue;}
      if(last.poly.length===3&&same(last.poly[1].p,V[t+2])){last.poly.splice(1,0,v(1));last.end=t+3;continue;}
    }
    out.push({normal,poly:[v(0),v(1),v(2)],start:t,end:t+3});
  }
  return out;
}

export function splitRevealFaces(building,mesh){
  const make=()=>({vertices:[],normals:[],uvs:[]}),edges=make(),reveals=make(),cells=openingCells(building);
  if(!cells.length)return {edges:mesh,reveals};
  const emit=(target,poly,normal)=>{
    for(let i=1;i<poly.length-1;i++){
      const [a,b,c]=[poly[0],poly[i],poly[i+1]],u={x:b.p.x-a.p.x,y:b.p.y-a.p.y,z:b.p.z-a.p.z},w={x:c.p.x-a.p.x,y:c.p.y-a.p.y,z:c.p.z-a.p.z};
      if(Math.hypot(u.y*w.z-u.z*w.y,u.z*w.x-u.x*w.z,u.x*w.y-u.y*w.x)<1e-9)continue;
      for(const v of [a,b,c]){target.vertices.push({...v.p});target.normals.push({...normal});target.uvs.push({...v.uv});}
    }
  };
  for(const face of faces(mesh)){
    let rest=[face.poly];const lining=[];
    for(const {planes,band,lined} of cells){
      // The wall's face looks into the opening, so it opposes the cell's outward plane.
      const on=planes.find(p=>lined(p)&&dot(p.n,face.normal)<-1+1e-6&&face.poly.every(v=>Math.abs(dot(v.p,p.n)-p.d)<ON));
      if(!on)continue;
      const limits=[...planes.filter(p=>p!==on),...band],next=[];
      for(const poly of rest){
        let inside=poly;const outside=[];
        for(const plane of limits){const cut=split(inside,plane);if(cut.outside)outside.push(cut.outside);inside=cut.inside;if(!inside)break;}
        if(inside){lining.push(inside);next.push(...outside);}else next.push(poly);
      }
      rest=next;
    }
    if(!lining.length){for(let i=face.start;i<face.end;i++){edges.vertices.push(mesh.vertices[i]);edges.normals.push(mesh.normals[i]);edges.uvs.push(mesh.uvs[i]);}continue;}
    for(const poly of lining)emit(reveals,poly,face.normal);
    for(const poly of rest)emit(edges,poly,face.normal);
  }
  return {edges,reveals};
}
