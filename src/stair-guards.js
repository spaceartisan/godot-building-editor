import { floorView, stairOpeningFootprint, wallLength } from './model.js';
import { RAILING_STYLES, isStraightFlight, stairEnds, stairOpeningEdges, stairOpeningRects, stairShape, tidyRailing } from './stair-layouts.js';

// Railings around the opening a stair cuts in the floor above: both long
// sides and the entry end, on the model's opening footprint (0.06 m outside
// the flight, flush at the top landing, which stays open). Turning stairs and
// spirals are railed along every edge of their opening but the arrival; a side
// with two edges numbers the second (`...-west-2`). Sides already
// closed by a wall or railing along them are skipped, and where a stair of the
// floor above starts over the opening (stairs stacked in a stairwell) its
// entrance stays open. Shared by the web
// stair panel's Guard opening and the stair.guard transaction.
export const GUARD_DEFAULTS={height:1.0,style:'two_rail'};
const SIDE_NAMES={minX:'west',maxX:'east',minZ:'north',maxZ:'south'};
function closedBy(segment,lines,reach){
  const len=Math.hypot(segment.b.x-segment.a.x,segment.b.z-segment.a.z),d={x:(segment.b.x-segment.a.x)/len,z:(segment.b.z-segment.a.z)/len};
  return lines.some(l=>{
    const ll=Math.hypot(l.b.x-l.a.x,l.b.z-l.a.z);if(ll<1e-6)return false;
    if(Math.abs(((l.b.x-l.a.x)*d.z-(l.b.z-l.a.z)*d.x)/ll)>1e-3)return false; // not parallel
    const off=Math.abs((l.a.x-segment.a.x)*d.z-(l.a.z-segment.a.z)*d.x);if(off>reach)return false;
    const t=p=>(p.x-segment.a.x)*d.x+(p.z-segment.a.z)*d.z,lo=Math.max(0,Math.min(t(l.a),t(l.b))),hi=Math.min(len,Math.max(t(l.a),t(l.b)));
    return hi-lo>=.8*len;
  });
}
// The parts of an edge left to rail beside the entrances of the stairs that
// start there and climb over the opening, whose first step closes the gap.
function besideEntrances({a,b},stair,upperStairs){
  const length=Math.hypot(b.x-a.x,b.z-a.z),d={x:(b.x-a.x)/length,z:(b.z-a.z)/length},over=stairOpeningRects(stair);
  let parts=[[0,length]];
  for(const next of upperStairs){
    // A spiral's own post closes the rest of its entrance.
    const {bottom}=stairEnds(stairShape(next)==='spiral'?{...next,postRadius:undefined}:next),{dir}=bottom,ahead={x:bottom.x+dir.x*.3,z:bottom.z+dir.z*.3};
    if(Math.abs(d.x*dir.x+d.z*dir.z)>1e-6||Math.abs((bottom.x-a.x)*dir.x+(bottom.z-a.z)*dir.z)>.12)continue;
    if(!over.some(r=>ahead.x>r.minX&&ahead.x<r.maxX&&ahead.z>r.minZ&&ahead.z<r.maxZ))continue;
    const t=(bottom.x-a.x)*d.x+(bottom.z-a.z)*d.z,lo=t-bottom.width/2,hi=t+bottom.width/2;
    parts=parts.flatMap(([from,to])=>hi<=from||lo>=to?[[from,to]]:[[from,lo],[hi,to]].filter(([p,q])=>q-p>.15));
  }
  const at=t=>({x:a.x+d.x*t,z:a.z+d.z*t});
  return parts.map(([from,to])=>from===0&&to===length?{a,b}:{a:from===0?a:at(from),b:to===length?b:at(to)});
}
export function stairGuardRailings(building,floorIndex,stairId,{idPrefix,height,style,label,picketSpacing,topRailSurface}={}){
  const floor=building.floors?.[floorIndex],upper=building.floors?.[floorIndex+1];
  const stair=floor?.stairs?.find(s=>s.id===stairId);
  if(!stair)return {ok:false,reason:`Unknown stair: ${stairId}`};
  // A guard matches the stair's own handrail, so the two join.
  height??=stair.handrail?.height??GUARD_DEFAULTS.height;style??=stair.handrail?.style??GUARD_DEFAULTS.style;
  picketSpacing??=stair.handrail?.picketSpacing;topRailSurface??=stair.handrail?.topRailSurface;
  if(!upper)return {ok:false,reason:'The stair has no floor above to guard'};
  if(upper.autoFloor===false)return {ok:false,reason:`Floor ${upper.label||upper.id} has no automatic floor, so the stair cuts no opening to guard`};
  if(!Number.isFinite(height)||height<.4)return {ok:false,reason:'Guard height must be at least 0.4 m'};
  if(!RAILING_STYLES.includes(style))return {ok:false,reason:`Guard style must be ${RAILING_STYLES.join(', ')}`};
  const plain=isStraightFlight(stair),r=stairOpeningFootprint(stair),top={north:'minZ',south:'maxZ',east:'maxX',west:'minX'}[stair.direction]||'minZ';
  const sides={minX:{a:{x:r.minX,z:r.minZ},b:{x:r.minX,z:r.maxZ}},maxX:{a:{x:r.maxX,z:r.minZ},b:{x:r.maxX,z:r.maxZ}},minZ:{a:{x:r.minX,z:r.minZ},b:{x:r.maxX,z:r.minZ}},maxZ:{a:{x:r.minX,z:r.maxZ},b:{x:r.maxX,z:r.maxZ}}};
  const upperView=floorView(building,upper,floorIndex+1===building.floors.length-1),walls=(upper.walls||[]).filter(w=>wallLength(w)>1e-6);
  const wallReach=(Number(upperView.wallThickness)||.18)/2+.25;
  const prefix=idPrefix||`${stair.id}-guard`,base=label||`${stair.label||'Stair'} guard`,railings=[],skipped=[];
  const edges=plain?['minX','maxX','minZ','maxZ'].filter(key=>key!==top).map(key=>({name:SIDE_NAMES[key],...sides[key]})):[];
  if(!plain)for(const {a,b} of stairOpeningEdges(stair)){
    // Named by the side of the stair's centre the edge lies on.
    const alongX=Math.abs(b.x-a.x)>Math.abs(b.z-a.z),side=alongX?((a.z<stair.z)?'north':'south'):((a.x<stair.x)?'west':'east');
    const same=edges.filter(e=>e.side===side).length;edges.push({side,name:same?`${side}-${same+1}`:side,a,b});
  }
  for(const {name,a,b} of edges){
    const seg={a,b};
    if(Math.hypot(b.x-a.x,b.z-a.z)<=.15)continue; // shorter than a railing can be
    if(closedBy(seg,walls,wallReach)){skipped.push({side:name,by:'wall'});continue;}
    const parts=besideEntrances(seg,stair,upper.stairs||[]);
    if(!parts.length)skipped.push({side:name,by:'stair'});
    parts.forEach((q,i)=>{
      if(closedBy(q,upper.railings||[],.05))skipped.push({side:name,by:'railing'});
      else railings.push(tidyRailing({id:`${prefix}-${name}${i?'-b':''}`,label:`${base} ${name.replace('-',' ')}${i?' b':''}`,a:{...q.a},b:{...q.b},height,style,picketSpacing,topRailSurface}));
    });
  }
  const taken=new Set(['walls','openings','lights','markers','stairs','regions','slabs','platforms','railings'].flatMap(k=>(upper[k]||[]).map(o=>o.id)));
  const clash=railings.find(q=>taken.has(q.id));
  if(clash)return {ok:false,reason:`ID already exists on ${upper.id}: ${clash.id}`};
  return {ok:true,floorId:upper.id,railings,skipped};
}
