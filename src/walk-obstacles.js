import { floorElevation, floorView } from './model.js';
import { buildHandrailMeshData, buildStairMeshData, stairYaw } from './exporter.js';
import { platformStepRails } from './stair-handrails.js';

// What stairs put in a walker's way beyond the route check's grid, which keeps
// only a walker's middle off a flight: handrails, the filled space beneath
// (blockBelow) and the flights themselves, as the convex shapes the export
// gives them. For the walking test's choice of where a walk ends (walk-plan.js).
const EPS=1e-6;
// The outline in plan of the part of a convex solid between two heights.
function slice(points,low,high){
  const kept=points.filter(p=>p.y>=low-EPS&&p.y<=high+EPS).map(({x,z})=>({x,z}));
  for(const y of [low,high])points.forEach((a,i)=>{for(const b of points.slice(i+1))if((a.y-y)*(b.y-y)<0){const t=(y-a.y)/(b.y-a.y);kept.push({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t});}});
  const sorted=kept.sort((a,b)=>a.x-b.x||a.z-b.z),turn=(o,a,b)=>(a.x-o.x)*(b.z-o.z)-(a.z-o.z)*(b.x-o.x);
  const chain=list=>{const out=[];for(const p of list){while(out.length>1&&turn(out.at(-2),out.at(-1),p)<=1e-12)out.pop();out.push(p);}return out.slice(0,-1);};
  return sorted.length<2?sorted:[...chain(sorted),...chain(sorted.slice().reverse())];
}
function distance(p,outline){
  let best=Infinity,inside=outline.length>2;
  outline.forEach((a,i)=>{
    const b=outline[(i+1)%outline.length],dx=b.x-a.x,dz=b.z-a.z,t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.z-a.z)*dz)/(dx*dx+dz*dz||1)));
    if(dx*(p.z-a.z)-dz*(p.x-a.x)<0)inside=false;
    best=Math.min(best,Math.hypot(p.x-a.x-dx*t,p.z-a.z-dz*t));
  });
  return inside?0:best;
}
// hit(p, bottom, top, reach, own): whether a body of radius `reach` standing at
// plan point p touches one of them between two heights of the building. A stair
// (`own`) is not in the way of its own walk, but its handrail is.
export function stairObstacles(building){
  const solids=[],add=(points,at,y,own=null)=>{
    const yaw=stairYaw(at.direction),c=Math.cos(yaw),s=Math.sin(yaw),placed=points.map(p=>({x:at.x+p.x*c+p.z*s,y:y+p.y,z:at.z-p.x*s+p.z*c})),span=axis=>[Math.min(...placed.map(p=>p[axis])),Math.max(...placed.map(p=>p[axis]))];
    solids.push({points:placed,x:span('x'),y:span('y'),z:span('z'),own,slices:new Map()});
  };
  (building.floors||[]).forEach((f,fi)=>{
    const view=floorView(building,fi),y=floorElevation(building,fi),upper=building.floors[fi+1];
    for(const s of view.stairs||[]){
      const at={x:Number(s.x)||0,z:Number(s.z)||0,direction:s.direction},data=buildStairMeshData(view,s,upper?.stairs);
      if(data.solids)for(const {points} of [...data.solids.collision,...data.solids.blocker])add(points,at,y,s);
      else{
        const w=data.width/2,r=data.run/2,wedge=(low,high)=>[-w,w].flatMap(x=>[{x,y:0,z:r},{x,y:low,z:-r},{x,y:high,z:-r}]);
        add(data.blockBelow?wedge(0,data.rise):wedge(Math.max(0,data.rise-data.rampThickness/Math.cos(data.angle)),data.rise),at,y,s);
      }
      for(const {points} of buildHandrailMeshData(view,s,upper)?.collision||[])add(points,at,y);
    }
    for(const p of view.platforms||[]){
      const rails=platformStepRails(view,p);
      for(const {points} of rails?.solids.collision||[])add(points,rails.stair,y+rails.base);
    }
  });
  return {hit:(p,bottom,top,reach,own=null)=>solids.some(q=>{
    if(own&&q.own===own||q.y[0]>=top||q.y[1]<=bottom||p.x<q.x[0]-reach||p.x>q.x[1]+reach||p.z<q.z[0]-reach||p.z>q.z[1]+reach)return false;
    const key=`${bottom.toFixed(4)}/${top.toFixed(4)}`;if(!q.slices.has(key))q.slices.set(key,slice(q.points,bottom,top));
    const outline=q.slices.get(key);return outline.length>0&&distance(p,outline)<reach;
  })};
}
