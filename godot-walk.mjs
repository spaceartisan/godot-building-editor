import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { RenderError, withSceneFiles } from './godot-render.mjs';
import { checkWalkPlan } from './src/walk-plan.js';

// godot-check --walk and the web editor's Walk in Godot: runs
// qa/walk-buildings.gd over exported scenes and their walk plans.
const source=path.dirname(fileURLToPath(import.meta.url));

// The physics engine a game uses; a new Godot project has Jolt.
export const DEFAULT_PHYSICS='Jolt Physics';
export function projectPhysics(project){
  if(!project)return DEFAULT_PHYSICS;
  let text;try{text=fs.readFileSync(path.join(project,'project.godot'),'utf8');}catch{return DEFAULT_PHYSICS;}
  const name=/^3d\/physics_engine="([^"\n]*)"/m.exec(text)?.[1];
  return !name||name==='DEFAULT'?'GodotPhysics3D':/^[A-Za-z0-9 _.-]{1,64}$/.test(name)?name:DEFAULT_PHYSICS;
}

// Web editor route: one building's scene files (checked as for a render) and its plan.
export async function walkSceneFiles({executable,files,main,plan,timeoutSeconds=300}){
  return withSceneFiles(files,prepared=>{
    if(!prepared.scenes.some(s=>s.name===main))throw new RenderError('main must name one of the scene files',2);
    return walkGodotScenes({executable,buildings:[{files:prepared.scenes.map(s=>({name:s.name,text:s.text})),main,plan}],timeoutSeconds})[0];
  });
}

// buildings: [{files:[{name,text}], main, plan}], as the exporter wrote them
// without a game layer. Returns one raw result per building, for walkReport().
export function walkGodotScenes({executable,buildings,physics=DEFAULT_PHYSICS,timeoutSeconds=300}){
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'building-walk-'));
  try{
    const jobs=buildings.map((b,i)=>{
      for(const f of b.files){const target=path.join(temp,`b${i}`,...f.name.split('/'));fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,f.text);}
      let plan;try{plan=checkWalkPlan(b.plan);}catch(e){throw new RenderError(e.message,2);}
      return {...plan,scene:`res://b${i}/${b.main}`};
    });
    fs.writeFileSync(path.join(temp,'walks.json'),JSON.stringify(jobs));
    fs.copyFileSync(path.join(source,'qa/walk-buildings.gd'),path.join(temp,'walk.gd'));
    fs.writeFileSync(path.join(temp,'project.godot'),`config_version=5\n[application]\nconfig/name="Building walk"\n[physics]\n3d/physics_engine="${physics}"\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n`);
    // --fixed-fps runs the walks as fast as the machine can step physics.
    const r=spawnSync(executable,['--headless','--fixed-fps','60','--path',temp,'--script','walk.gd'],{encoding:'utf8',timeout:timeoutSeconds*1000,maxBuffer:64*1024*1024});
    const results=(r.stdout||'').split('\n').filter(l=>l.startsWith('WALK_RESULT ')).map(l=>JSON.parse(l.slice(12)));
    if(r.error||r.status!==0||results.length!==jobs.length||/SCRIPT ERROR/.test(r.stderr||''))throw new RenderError(`Godot walking test failed (exit ${r.status}${r.signal?`, signal ${r.signal}`:''}): ${(r.error?.message||r.stderr||r.stdout||'').trim().split('\n').slice(-6).join(' | ')}`);
    return results;
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
}
