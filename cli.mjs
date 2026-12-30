#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { prepareDocument, inspectBuilding } from './src/diagnostics.js';
import { createCheckReport } from './src/check-report.js';
import { parseJsonText } from './src/document.js';
import { exportGodotFiles, makeStoredZip, exteriorWallOutsideSign, isExteriorWall } from './src/exporter.js';
import { exportGltfFiles } from './src/gltf-export.js';
import { resolveUnreal, prepareGlbDirectory, runUnrealChecks, renderUnrealScenes, importIntoProject, walkUnrealBuildings, UnrealError } from './unreal-check.mjs';
import { profileWallState } from './src/wall-profile-geometry.js';
import { prepareAssetDirectory, AssetCheckError } from './asset-check.mjs';
import { renderPreparedScenes, parseViews, RenderError } from './godot-render.mjs';
import { walkGodotScenes, projectPhysics } from './godot-walk.mjs';
import { parseWalker, planWalks, walkReport, walkSummary } from './src/walk-plan.js';
import { EXAMPLE_CATALOG } from './src/examples.js';
import { checkExampleExpectation } from './src/example-check.js';
import { applyTransaction } from './src/transactions.js';
import { parseGameLayer, gameLayerSurfaceGaps } from './src/game-layer.js';
import { makeEmptyBuilding, floorView, floorElevation, boundsOfBuilding } from './src/model.js';
import { reachabilityWarnings, parseRouteStarts, parseWalkerRadius } from './src/reachability.js';
import { attachmentSummary } from './src/roof-diagnostics.js';
import { runReleaseCheck, assertExternalReport } from './release-check.mjs';
import { suites } from './test-suites.mjs';

const root=path.dirname(fileURLToPath(import.meta.url));
const version=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version;
const common=['json','quiet','verbose','help'];
// Resolved plan direction of each shaped wall's positive (inward) offset.
function profileInward(building,floor){
  const i=building.floors.indexOf(floor),view=floorView(building,i);
  return (view.walls||[]).filter(w=>w.wallTypeId).map(w=>{const n=profileWallState(view,w,exteriorWallOutsideSign,isExteriorWall).n;return {wallId:w.id,inwardSide:w.inwardSide||'auto',inward:{x:Math.round(n.x*1e6)/1e6+0,z:Math.round(n.z*1e6)/1e6+0}};});
}
const specs={new:['out','name','ops','dry-run','warnings-as-errors','replace'],edit:['ops','out','dry-run','warnings-as-errors','replace'],validate:['warnings-as-errors','out','reachability','from','walker-radius'],inspect:['warnings-as-errors','entities','reachability','from','walker-radius'],export:['out','format','profile','no-collision','no-markers','placeholders','share-door-scenes','game-layer','warnings-as-errors','replace'],package:['out','format','profile','no-collision','no-markers','placeholders','share-door-scenes','game-layer','warnings-as-errors','include-json','replace'],examples:['check'],test:['suite'],'release-check':['godot','canvas','engine','unreal','unreal-engine','timeout','out'], 'godot-check':['godot','assets','project','game-layer','profile','timeout','allow-materials','require-collision','render','views','out','surface-colors','replace','walk','walker-radius','walker-height','walker-slope','walker-margin'],'unreal-check':['unreal','assets','timeout','walk','walker-radius','walker-height','walker-slope','require-collision','render','views','out','surface-colors','replace'],'unreal-import':['unreal','project','content','level','location','yaw','replace','game-layer','light-scale'],preview:['out','yaw','pitch','distance','floor','view','compare','overlay','roof','godot']};
const values=new Set(['walker-radius','walker-height','walker-slope','walker-margin','project','content','level','location','yaw','light-scale','unreal-engine','unreal','format','from','name','views','ops','out','profile','suite','godot','game-layer','assets','yaw','pitch','distance','floor','view','compare','overlay','roof','canvas','engine','timeout']);
class CliError extends Error{constructor(message,code=2){super(message);this.code=code;}}
const help=`Building Studio ${version}
Usage: node cli.mjs COMMAND [FILES...] [OPTIONS]

  new --out NEW.json [--name TEXT]   Create a blank one-floor building (floor ID floor_1)
  new --ops RECIPE --out NEW.json    Blank building plus a recipe in one step (or --dry-run)
  validate FILE... [--out NEW.json]   Validate; optionally save a check report
  inspect FILE... [--entities]   Inventory; optionally list authoring IDs/fields
    --reachability      Validate/inspect: warn about floor areas and stairs that
                        cannot be reached from outside via doors and stairs
    --from "X,Z[,FLOOR_ID][;...]"  With --reachability: also start the route
                        from these interior points (sealed ships, bunkers)
    --walker-radius M   With --reachability: walker radius in metres (0.1-1,
                        default 0.25); use your game agent's radius
  edit FILE --ops JSON --dry-run   Validate a transaction and show its diff
  edit FILE --ops JSON --out FILE  Save the validated edit to a NEW building JSON
    --replace (new/edit) overwrite an existing building JSON output (never an input)
  export FILE... --out DIR   Export TSCNs and doors to a NEW directory
  package FILE... --out ZIP  Package those assets in a NEW ZIP
    --replace (export/package) replace a previous export folder or .zip; the
                        folder's own files are replaced, others (markers.json) kept
  preview FILE --out PNG     Software 3D preview (optional canvas dependency;
                        without it, --godot PATH or GODOT_BIN renders in Godot)
  release-check          Check an isolated source copy; optionally --out NEW.json
    --canvas auto|required|skip --engine auto|required|skip (default auto)
    --godot PATH --timeout SECONDS (per gate, 1–600, default 180)
  examples [--check]    List catalog; optionally verify its expected diagnostics
  test [--suite NAME]    core (default), geometry, editor, cli, transactions,
                        preview, preview-render, assets, engine-assets, engine-unreal,
                        infrastructure, release
  unreal-import FILE.glb --project P.uproject --content /Game/... --level /Game/...
                        Import into a saved level of an existing project (closed
                        in the editor), place, set up and save; --location X,Y,Z
                        (cm) --yaw DEG --replace --game-layer FILE --light-scale K
  unreal-check --assets DIR [--unreal PATH]  Check exported .glb files in Unreal
                        Engine 5 (or set UNREAL_BIN): import, setup, slots,
                        collision, metadata, lights, elevator probes
    --require-collision --render --out NEW_DIR [--views FILE] [--surface-colors]
                        [--replace: re-render into a previous render folder] --timeout S
  unreal-check FILE.building.json...  Export the buildings to a temporary folder and
                        check them the same way; --walk as for godot-check
  godot-check [--godot PATH] Run bundled scene/physics checks; or set GODOT_BIN
    --assets DIR        Check new exported scenes (resource checks, plus elevator probes)
  godot-check FILE.building.json...  Export the buildings to a temporary folder and
                        check them the same way (--game-layer FILE with --project
                        DIR, --profile; the options below apply too)
    --walk              Building files, godot-check and unreal-check: a character walks
                        every stair, door and platform step both ways, and stands
                        on every half metre of reachable floor
    --walker-radius M --walker-height M --walker-slope DEG --walker-margin M
                        With --walk: your player's capsule (0.3, 1.8), slope limit
                        (45) and, in Godot, safe_margin (0.001)
    --timeout S         Seconds Godot may take for the checks and for the render
                        (default 90 and 300)
    --allow-materials --require-collision   Optional asset-set expectations
    --project DIR       With --assets: check a --game-layer export; every res://
                        reference must exist in this Godot project (the game's
                        own files are never loaded or run)
    --render --out NEW_DIR [--views FILE] [--replace]  Also render the checked scenes in
                        Godot (Linux: DISPLAY or xvfb-run): exterior, aerial and
                        eye-level region views unless FILE lists views
    --surface-colors    With --render: colour surfaces by type (OutsideFaces
                        grey, InsideFaces pink, exterior EdgeFaces teal,
                        interior SideA/B orange/yellow, interior EdgeFaces
                        red, RevealFaces (opening linings) navy, slab
                        tops/bottoms green/blue, roofs brown)

Global: --json (one result on stdout), --quiet, --verbose, --help, --version
Validate/inspect/export/package/edit: --warnings-as-errors
Export/package: --format tscn|glb (default tscn; glb is glTF for Unreal and other engines, see GLTF.md)
         --profile generic|get_probed --no-collision --no-markers --placeholders --share-door-scenes
         --game-layer FILE (materials, render layers, scripts, door children; see GAME_LAYER.md)
Package: --include-json (original input; never normalized silently)
Preview: --view building|floor|roofs --compare AFTER.json
         --overlay none|footprint|attachments [--roof MANUAL_ROOF_ID]
         --yaw N --pitch N --distance N (default auto-fit) --floor N (1-based)
All input paths are caller-relative. Test/example paths are installation-relative.
Multiple inputs use separate subdirectories named after input files.
Shell expands globs; unmatched literal globs are reported as missing files.
Validate --out saves diagnostics even when checks fail; exit codes remain unchanged.
Inputs are never rewritten, nor existing destinations unless --replace is given.
Missing a feature? LLM_GUIDE.md starts with a list of often-requested ones that exist.
Exit codes: 0 success, 1 validation/test failure, 2 usage, 3 I/O or dependency.
Release-check cancellation: 130 SIGINT, 143 SIGTERM.
`;

function parse(args){
  const command=args.shift(),options={},files=[];
  if(!Object.hasOwn(specs,command))throw new CliError(`Unknown command: ${command||'(none)'}. Use --help.`);
  let positional=false;
  for(let i=0;i<args.length;i++){
    const arg=args[i];if(arg==='--'&&!positional){positional=true;continue;}
    if(!positional&&arg.startsWith('-')){
      if(!arg.startsWith('--'))throw new CliError(`Unknown option: ${arg}`);
      const [key,...rest]=arg.slice(2).split('=');
      if(![...common,...specs[command]].includes(key))throw new CliError(`Unknown option for ${command}: --${key}`);
      if(Object.hasOwn(options,key))throw new CliError(`Repeated option: --${key}`);
      if(values.has(key)){
        const value=rest.length?rest.join('='):args[++i];
        if(value===undefined||value===''||value.startsWith('--'))throw new CliError(`--${key} requires a value`);
        options[key]=value;
      }else{if(rest.length)throw new CliError(`--${key} does not accept a value`);options[key]=true;}
    }else files.push(path.resolve(arg));
  }
  if(options.help)return {command,options,files};
  if(options.quiet&&(options.json||options.verbose))throw new CliError('--quiet cannot be combined with --json or --verbose');
  const needsFiles=['validate','inspect','export','package','preview','edit','unreal-import'].includes(command);
  if(needsFiles&&!files.length)throw new CliError(`${command} requires an input file`);
  if(!needsFiles&&files.length&&!['godot-check','unreal-check'].includes(command))throw new CliError(`${command} does not accept input files`);
  if(['export','package','preview'].includes(command)&&!options.out)throw new CliError(`${command} requires --out`);
  if(command==='new'){
    if((options['dry-run']||options['warnings-as-errors'])&&!options.ops)throw new CliError('--dry-run and --warnings-as-errors with new need --ops RECIPE');
    if(!options.out&&!options['dry-run'])throw new CliError('new requires --out (or --dry-run with --ops)');
    if(options.out&&options['dry-run'])throw new CliError('new takes --out or --dry-run, not both');
  }
  if(options.replace&&options['dry-run'])throw new CliError('--replace writes a file; it cannot be combined with --dry-run');
  if(command==='preview'&&files.length!==1)throw new CliError('preview accepts exactly one input');
  if(options.format&&!['tscn','glb'].includes(options.format))throw new CliError('Unknown --format; use tscn or glb');
  if(options.format==='glb'&&options['game-layer'])throw new CliError('--game-layer is applied in Godot at export; for Unreal, run unreal/building_studio_setup.py with it after import (see GLTF.md)');
  if(command==='godot-check'){
    // Building files are exported to a temporary folder and checked like --assets.
    if(files.length&&options.assets)throw new CliError('godot-check takes building files or --assets DIR, not both');
    if((options['game-layer']||options.profile)&&!files.length)throw new CliError('--game-layer and --profile apply to building files given to godot-check (an --assets folder is checked as exported)');
    if(options['game-layer']&&!options.project)throw new CliError('--game-layer needs --project GODOT_PROJECT_DIR: the res:// files it names must exist there');
    if((options['allow-materials']||options['require-collision']||options.project)&&!options.assets&&!files.length)throw new CliError('--allow-materials, --require-collision and --project require --assets or building files');
    if(options.timeout!==undefined&&(!/^\d+$/.test(options.timeout)||Number(options.timeout)<1||Number(options.timeout)>3600))throw new CliError('--timeout must be an integer from 1 through 3600 seconds');
  }
  if(options['game-layer']){
    let text;try{text=fs.readFileSync(path.resolve(options['game-layer']),'utf8');}catch(e){throw new CliError(`--game-layer: ${e.message}`,2);}
    try{options.gameLayer=parseGameLayer(text);}catch(e){throw new CliError(`--game-layer: ${e.message}`,2);}
  }
  if(options.view&&!['building','floor','roofs'].includes(options.view))throw new CliError('Unknown preview view; use building, floor or roofs');
  if(options.overlay&&!['none','footprint','attachments'].includes(options.overlay))throw new CliError('Unknown preview overlay; use none, footprint or attachments');
  if(options.roof&&options.overlay!=='attachments')throw new CliError('--roof requires --overlay attachments');
  if(command==='edit'){
    if(files.length!==1)throw new CliError('edit accepts exactly one input');
    if(!options.ops)throw new CliError('edit requires --ops with a transaction JSON file');
    if(!!options.out===!!options['dry-run'])throw new CliError('edit requires exactly one of --dry-run or --out');
  }
  if(command==='release-check'){
    for(const key of ['canvas','engine','unreal-engine'])if(options[key]&&!['auto','required','skip'].includes(options[key]))throw new CliError(`--${key} must be auto, required or skip`);
    if(options.unreal&&options['unreal-engine']==='skip')throw new CliError('--unreal cannot be combined with --unreal-engine skip');
    if(options.timeout!==undefined&&(!/^\d+$/.test(options.timeout)||Number(options.timeout)<1||Number(options.timeout)>600))throw new CliError('--timeout must be an integer from 1 through 600 seconds');
    if(options.godot&&options.engine==='skip')throw new CliError('--godot cannot be combined with --engine skip');
  }
  if(options.profile&&!['generic','get_probed'].includes(options.profile))throw new CliError('Unknown export profile');
  if(options.suite&&!Object.hasOwn(suites,options.suite))throw new CliError(`Unknown test suite: ${options.suite}`);
  if(command==='unreal-import'){
    if(files.length!==1)throw new CliError('unreal-import takes exactly one .glb file');
    if(!options.project||!options.content||!options.level)throw new CliError('unreal-import requires --project PATH.uproject, --content /Game/... and --level /Game/... (a saved level)');
    if(options.location!==undefined&&!/^-?\d+(\.\d+)?,-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(options.location))throw new CliError('--location must be X,Y,Z in Unreal centimetres');
    for(const key of ['yaw','light-scale'])if(options[key]!==undefined&&!Number.isFinite(Number(options[key])))throw new CliError(`--${key} must be a number`);
  }
  if(command==='unreal-check'){
    if(files.length&&options.assets)throw new CliError('unreal-check takes building files or --assets DIR, not both');
    if(!options.assets&&!files.length)throw new CliError('unreal-check requires --assets DIR (a folder of .glb files from export --format glb) or building files');
    if(options.timeout!==undefined&&(!/^\d+$/.test(options.timeout)||Number(options.timeout)<1||Number(options.timeout)>3600))throw new CliError('--timeout must be an integer from 1 through 3600 seconds');
    if((options.views||options.out||options['surface-colors']||options.replace)&&!options.render)throw new CliError('--views, --out, --surface-colors and --replace require --render');
    if(options.render&&!options.out)throw new CliError('--render requires --out');
  }
  if(['godot-check','unreal-check'].includes(command)){
    // The walking test needs the plan, which only the building file has.
    if(options.walk&&!files.length)throw new CliError(`--walk needs building files (${command} FILE.building.json --walk): the walks are planned from the building, not from an export`);
    const given=['radius','height','slope','margin'].filter(k=>options[`walker-${k}`]!==undefined);
    if(given.length&&!options.walk)throw new CliError(`--walker-${given[0]} requires --walk`);
    if(options.walk)try{options.walker=parseWalker(Object.fromEntries(given.map(k=>[k,options[`walker-${k}`]])));}catch(e){throw new CliError(e.message);}
  }
  if(command==='godot-check'&&(options.render||options.views||options.out||options['surface-colors']||options.replace)){
    if(!options.render)throw new CliError('--views, --out, --surface-colors and --replace require --render');
    if(!(options.assets||files.length)||!options.out)throw new CliError('--render requires --out and --assets or building files');
  }
  return {command,options,files:[...new Set(files)]};
}

function load(file){
  let bytes;
  try{bytes=fs.readFileSync(file);}catch(e){throw new CliError(`${file}: ${e.message}`,3);}
  const source=bytes.toString('utf8');
  try{return {source,bytes,data:parseJsonText(source)};}catch(e){throw new CliError(`${file}: invalid JSON: ${e.message}`,1);}
}
function documents(files,strict){
  const loaded=[];let exitCode=0;
  for(const file of files){
    try{
      const input=load(file),prepared=prepareDocument(input.data);
      const ok=!prepared.errors.length&&(!strict||!prepared.warnings.length);
      if(!ok)exitCode=Math.max(exitCode,1);
      loaded.push({file,source:input.source,rawBuilding:input.data,...prepared,ok});
    }catch(e){const code=e instanceof CliError?e.code:1;exitCode=Math.max(exitCode,code);loaded.push({file,ok:false,errors:[{message:e.message}],warnings:[],building:null});}
  }
  return {loaded,exitCode};
}
const publicDocument=d=>({file:d.file,ok:d.ok,normalized:d.normalized??false,errors:d.errors,warnings:d.warnings});
const exportOptions=o=>({profile:o.profile,collision:!o['no-collision'],markers:!o['no-markers'],placeholderMaterials:!!o.placeholders,shareDoorScenes:!!o['share-door-scenes'],gameLayer:o.gameLayer});

// Preflight every artifact and input before making any output visible. Batch
// directories use input names, not authored building names, to prevent collisions.
function artifacts(loaded,options,includeJson=false,notes=[]){
  const entries=[],names=new Set(),prefixes=new Set();
  for(const doc of loaded){
    const glb=options.format==='glb';
    const result=glb?exportGltfFiles(doc.building,exportOptions(options)):exportGodotFiles(doc.building,exportOptions(options));
    let prefix='';
    if(loaded.length>1){
      const stem=path.basename(doc.file).replace(/(?:\.building)?\.json$/i,'').replace(/[^a-zA-Z0-9_-]/g,'_')||'building';
      if(prefixes.has(stem.toLowerCase()))throw new CliError(`Batch input names collide: ${stem}. Rename one input or export separately.`);
      prefixes.add(stem.toLowerCase());prefix=stem+'/';
    }
    const add=(name,data)=>{
      if(path.posix.isAbsolute(name)||name.split('/').some(s=>s==='..'||s===''||s==='.')||name.includes('\\')||names.has((prefix+name).toLowerCase()))throw new CliError(`Unsafe or duplicate output path: ${prefix+name}`,1);
      names.add((prefix+name).toLowerCase());entries.push({name:prefix+name,data});
    };
    if(glb){add(result.glbName,result.glb);if(includeJson)add(result.base+'.building.json',doc.source);continue;}
    add(result.tscnName,result.tscn);for(const door of result.doors)add(door.filename,door.tscn);
    const gaps=gameLayerSurfaceGaps(result,options.gameLayer);
    if(gaps.length)notes.push(`${loaded.length>1?prefix:''}game layer leaves these surfaces without a material: ${gaps.join(', ')} (add them to materials, or cover them with nodeMaterials)`);
    if(includeJson)add(result.base+'.building.json',doc.source);
    for(const match of result.tscn.matchAll(/\[ext_resource type="PackedScene" path="([^"]+)"/g)){
      if(!result.doors.some(d=>d.filename===match[1]))throw new CliError(`Missing door dependency: ${match[1]}`,1);
    }
  }
  return entries;
}
function destination(value,replaceable=true){
  const out=path.resolve(value);
  try{fs.lstatSync(out);throw new CliError(`Destination already exists; ${replaceable?'add --replace to replace a previous output, or ':''}choose a new path: ${out}`,3);}catch(e){if(e.code!=='ENOENT')throw e;}
  return out;
}
function canonicalLocation(value){
  let current=path.resolve(value);const missing=[];
  while(!fs.existsSync(current)){
    missing.unshift(path.basename(current));const parent=path.dirname(current);
    if(parent===current)break;current=parent;
  }
  return path.resolve(fs.realpathSync(current),...missing);
}
function writeDirectory(out,entries){
  const parent=path.dirname(out);fs.mkdirSync(parent,{recursive:true});
  const stage=fs.mkdtempSync(path.join(parent,'.building-stage-'));
  try{
    for(const entry of entries){const file=path.join(stage,entry.name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,entry.data,{flag:'wx'});}
    destination(out);fs.renameSync(stage,out);
  }finally{if(fs.existsSync(stage))fs.rmSync(stage,{recursive:true,force:true});}
}
function writeNewFile(out,data){
  fs.mkdirSync(path.dirname(out),{recursive:true});let fd;
  try{fd=fs.openSync(out,'wx');fs.writeFileSync(fd,data);}catch(e){if(fd!==undefined){fs.closeSync(fd);fd=undefined;fs.unlinkSync(out);}throw e;}finally{if(fd!==undefined)fs.closeSync(fd);}
}
// --replace (new/edit): overwrite an existing building JSON output, never an
// input, a directory or a file that is not a building document.
// export/package --replace: only a previous export (a folder with .tscn scenes
// or .glb files) or a .zip package. The tool's own files (.tscn, .glb, the
// building JSON) are replaced; anything else the game keeps there (markers.json,
// Godot's .import files, notes) stays where it was.
function replaceableExport(value,command,inputs=[]){
  const out=path.resolve(value);let stat;
  try{stat=fs.lstatSync(out);}catch(e){if(e.code==='ENOENT')return out;throw e;}
  if(inputs.some(i=>{try{const real=fs.realpathSync(i);return real===fs.realpathSync(out)||real.startsWith(fs.realpathSync(out)+path.sep);}catch{return false;}}))throw new CliError('--replace cannot overwrite an input file; export to another path',3);
  if(command==='package'){
    if(!stat.isFile()||!/\.zip$/i.test(out)||fs.readFileSync(out).subarray(0,2).toString()!=='PK')throw new CliError(`--replace only replaces a .zip package: ${out}`,3);
    return out;
  }
  if(!stat.isDirectory())throw new CliError(`--replace only replaces a previous export folder: ${out}`,3);
  const files=[],walk=dir=>{for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())walk(p);else files.push({p,link:e.isSymbolicLink(),name:e.name});}};walk(out);
  const top=fs.readdirSync(out).filter(n=>/\.(tscn|glb)$/i.test(n));
  if(!top.length)throw new CliError(`--replace only replaces a previous export folder (one with .tscn scenes or .glb files); this one has none: ${out}`,3);
  if(files.some(f=>f.link))throw new CliError(`--replace does not replace a folder holding links: ${out}`,3);
  return out;
}
// Files in a previous export folder that the tool did not write, relative to it.
function keptFiles(out){
  const kept=[],walk=(dir,rel)=>{for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,e.name),r=rel?rel+'/'+e.name:e.name;if(e.isDirectory())walk(p,r);else if(!/\.(tscn|glb|building\.json)$/i.test(e.name))kept.push(r);}};
  walk(out,'');return kept.sort();
}
function replaceDirectory(out,entries,keep=[]){
  // Write the new export beside the old one, then swap, so a failed write leaves the old export intact.
  const fresh=out+'.building-new-'+process.pid;writeDirectory(fresh,entries);
  for(const rel of keep){const to=path.join(fresh,...rel.split('/'));fs.mkdirSync(path.dirname(to),{recursive:true});fs.copyFileSync(path.join(out,...rel.split('/')),to,fs.constants.COPYFILE_EXCL);}
  const old=out+'.building-old-'+process.pid;fs.renameSync(out,old);
  try{fs.renameSync(fresh,out);}catch(e){fs.renameSync(old,out);throw e;}
  fs.rmSync(old,{recursive:true,force:true});
}
// godot-check/unreal-check --render --out DIR --replace: only a previous render
// folder (PNG images and renders.json, nothing else) can be replaced.
function renderDestination(value,replace){
  if(!replace)return destination(value);
  const out=path.resolve(value);let stat;
  try{stat=fs.lstatSync(out);}catch(e){if(e.code==='ENOENT')return out;throw e;}
  const names=stat.isDirectory()?fs.readdirSync(out,{withFileTypes:true}):null;
  if(names&&!names.length)return out; // an empty folder, such as one made for the first render
  if(!names||!names.some(e=>e.name==='renders.json')||names.some(e=>!e.isFile()||!/^(renders\.json|.+\.png)$/i.test(e.name)))throw new CliError(`--replace only replaces a previous render folder (PNG images and renders.json only): ${out}`,3);
  return out;
}
function writeRenders(out,entries){if(fs.existsSync(out))replaceDirectory(out,entries);else writeDirectory(out,entries);}
function replaceableOutput(value,inputs=[]){
  const out=path.resolve(value);let stat;
  try{stat=fs.lstatSync(out);}catch(e){if(e.code==='ENOENT')return out;throw e;}
  if(!stat.isFile())throw new CliError(`--replace only replaces a building JSON file: ${out}`,3);
  if(inputs.some(i=>{try{return fs.realpathSync(i)===fs.realpathSync(out);}catch{return false;}}))throw new CliError('--replace cannot overwrite an input file; write the result to another path',3);
  let data;try{data=JSON.parse(fs.readFileSync(out,'utf8').replace(/^\uFEFF/,''));}catch{data=null;}
  if(!data||!Array.isArray(data.floors)||typeof data.version!=='number')throw new CliError(`--replace only replaces a building JSON file (this one is not): ${out}`,3);
  return out;
}
function replaceEditFile(out,data){
  const parent=path.dirname(out);fs.mkdirSync(parent,{recursive:true});
  const stage=fs.mkdtempSync(path.join(parent,'.building-edit-'));
  try{const file=path.join(stage,'document.json');fs.writeFileSync(file,data,{flag:'wx'});fs.renameSync(file,out);}
  finally{fs.rmSync(stage,{recursive:true,force:true});}
}
function writeEditFile(out,data){
  const parent=path.dirname(out);fs.mkdirSync(parent,{recursive:true});
  const stage=fs.mkdtempSync(path.join(parent,'.building-edit-'));
  try{
    const file=path.join(stage,'document.json');fs.writeFileSync(file,data,{flag:'wx'});
    // Same-filesystem hard-link publication is atomic and refuses an existing
    // destination, including one created after preflight. No rename overwrite.
    fs.linkSync(file,out);
  }finally{fs.rmSync(stage,{recursive:true,force:true});}
}

function runScript(script,env={},seconds=null){
  // Generous per-file limit: the infrastructure test regenerates every example
  // (about 90 s idle) and slows down on a busy machine.
  const limit=Math.max(600,(seconds||0)+60)*1000,child=spawnSync(process.execPath,[path.join(root,script)],{cwd:root,env:{...process.env,...env},encoding:'utf8',timeout:limit,maxBuffer:16*1024*1024});
  const timedOut=child.error?.code==='ETIMEDOUT';
  return {name:script,ok:child.status===0&&!child.error,exitCode:child.status,signal:child.signal||null,stdout:child.stdout||'',stderr:child.stderr||'',error:timedOut?`timed out after ${limit/1000} s`:child.error?.message};
}
function listExamples(){
  return EXAMPLE_CATALOG.map(entry=>({...entry,name:entry.title,file:path.join(root,entry.file)}));
}
async function preview(docs,options,out){
  const numeric=(key,fallback,min,max)=>{const raw=options[key],n=raw===undefined?fallback:Number(raw);if(raw?.trim()===''||!Number.isFinite(n)||n<min||n>max)throw new CliError(`--${key} must be between ${min} and ${max}`);return n;};
  const yaw=numeric('yaw',.6,-100,100),pitch=numeric('pitch',options.view==='floor'?-1.1:-.5,-1.5,-.05),distance=options.distance===undefined?undefined:numeric('distance',25,1,10000),floor=numeric('floor',1,1,Math.min(...docs.map(d=>d.building.floors.length)));
  if(!Number.isInteger(floor))throw new CliError('--floor must be an integer');
  if(options.roof)for(const doc of docs)if(!doc.building.roofSections.some(r=>r.id===options.roof))throw new CliError(`${doc.file}: unknown manual roof ID ${options.roof}`);
  const require=createRequire(import.meta.url);let createCanvas;
  const godot=options.godot||process.env.GODOT_BIN;
  try{({createCanvas}=require(process.env.CANVAS_MODULE||'@napi-rs/canvas'));}catch{
    if(godot&&docs.length===1&&!options.compare&&!options.overlay)return godotPreview(docs[0],godot,{view:options.view||'building',floor,yaw,pitch},out);
    throw new CliError('Preview needs @napi-rs/canvas, or a Godot executable (--godot PATH or GODOT_BIN) for a Godot aerial render instead. Install it (for example: npm install --prefix ../canvas-backend @napi-rs/canvas) and set CANVAS_MODULE to the installed package directory (../canvas-backend/node_modules/@napi-rs/canvas).',3);}
  const {renderReview}=await import('./src/preview-review.js');
  const {canvas,report}=renderReview(docs.map(d=>d.building),createCanvas,{view:options.view||'building',floor,yaw,pitch,distance,overlay:options.overlay||'none',roof:options.roof});
  writeNewFile(out,canvas.toBuffer('image/png'));
  return {...report,floor,inputs:docs.map(d=>d.file)};
}

// Without the canvas backend, preview falls back to one Godot render of the
// exported scene (same safety preparation as godot-check --render): the aerial
// view, or with --view floor a cutaway of that floor (the floors above, its
// ceiling and roofs hidden) seen from --yaw and --pitch.
function godotPreviewView(building,{view='building',floor=1,yaw=.6,pitch}={}){
  const n=building.floors.length,cut=view==='floor'?floor-1:n-1;
  const top=floorElevation(building,cut)+(Number(floorView(building,cut).wallHeight)||0),box=boundsOfBuilding(building);
  const base=view==='floor'?floorElevation(building,cut):0,c=[(box.minX+box.maxX)/2,view==='floor'?base:top/2,(box.minZ+box.maxZ)/2];
  const r=Math.max(4,Math.hypot(box.maxX-box.minX,box.maxZ-box.minZ,view==='floor'?0:top)/2);
  if(view!=='floor')return {name:'aerial',eye:[c[0]+Math.sin(yaw)*r*1.9,c[1]+r*1.1,c[2]+Math.cos(yaw)*r*1.9],look:c,fov:45};
  const p=pitch??-1.1,d=r*2.4,nn=k=>`Floor_${String(k).padStart(2,'0')}`;
  return {name:`floor-${String(floor).padStart(2,'0')}`,eye:[c[0]+Math.sin(yaw)*Math.cos(p)*d,c[1]-Math.sin(p)*d,c[2]+Math.cos(yaw)*Math.cos(p)*d],look:c,fov:45,
    hide:[...Array.from({length:n-floor},(_,i)=>nn(floor+1+i)),`${nn(floor)}/Geometry/Ceiling*`,`${nn(floor)}/Geometry/Roof`,`${nn(floor)}/Geometry/Platforms/*_Roof`,'ManualRoofs','ManualCeilings']};
}
function godotPreview(doc,executable,shot,out){
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'building-preview-'));
  try{
    const result=exportGodotFiles(doc.building,{});
    fs.writeFileSync(path.join(temp,result.tscnName),result.tscn);
    for(const door of result.doors){const target=path.join(temp,...door.filename.split('/'));fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,door.tscn);}
    const views=parseViews(JSON.stringify({views:[godotPreviewView(doc.building,shot)]}));
    let prepared;try{prepared=prepareAssetDirectory(temp);}catch(e){throw new CliError(e.message,1);}
    let render;try{render=renderPreparedScenes({executable,prepared,views});}catch(e){throw new CliError(e.message,e.code||3);}
    writeNewFile(out,render.entries[0].data);
    return {renderer:'godot',view:shot.view==='floor'?'floor':'building',floor:shot.view==='floor'?shot.floor:null,note:shot.view==='floor'?`Godot cutaway of floor ${shot.floor} (@napi-rs/canvas is not installed): the floors above, its ceiling and roofs are hidden; --yaw and --pitch set the camera.`:'Godot aerial render (@napi-rs/canvas is not installed); --view floor --floor N gives a cutaway, --yaw turns the camera.',engineRenderer:render.renderer,virtualDisplay:render.virtualDisplay,inputs:[doc.file]};
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
}

// --walk: each building's walk plan with its plain export (no game layer), then
// the engine's results in one wording (src/walk-plan.js).
function walkBuildings(loaded,options,run){
  const jobs=loaded.map(doc=>({doc,plan:planWalks(doc.building,options.walker)}));
  const raw=run(jobs.map(({doc,plan})=>({building:doc.building,plan})));
  return jobs.map(({doc,plan},i)=>({file:doc.file,...walkReport(plan,raw[i])}));
}
// godot-check: bundled fixtures, an --assets folder, or building files exported to `exported`.
async function godotCheck(command,options,exported,loaded=[]){
  const assets=exported||options.assets,timeoutSeconds=options.timeout===undefined?null:Number(options.timeout);
    const prepared=assets?prepareAssetDirectory(assets,{project:options.project||null}):null;
    const renderOut=options.render?renderDestination(options.out,options.replace):null;
    const views=options.views?parseViews(load(path.resolve(options.views)).source):null;
    const executable=options.godot||process.env.GODOT_BIN;
    if(!executable)throw new CliError('Set GODOT_BIN or pass --godot /path/to/godot. No executable is downloaded automatically.',3);
    const probe=spawnSync(executable,['--version'],{encoding:'utf8',timeout:10000});
    if(probe.error||probe.status!==0)throw new CliError(`Cannot run Godot: ${probe.error?.message||probe.stderr||probe.signal||probe.status}`,3);
    const engineVersion=probe.stdout.trim();if(!/^4\./.test(engineVersion))throw new CliError(`Godot 4 required, found ${engineVersion}`,3);
    const result=runScript('tests/godot-tests.mjs',{GODOT_BIN:executable.includes('/')||executable.includes('\\')?path.resolve(executable):executable,BUILDING_ASSET_DIR:prepared?.root||'',BUILDING_PROJECT_DIR:prepared?.project||'',BUILDING_ALLOW_MATERIALS:options['allow-materials']?'1':'0',BUILDING_REQUIRE_COLLISION:options['require-collision']?'1':'0',...(timeoutSeconds?{BUILDING_GODOT_TIMEOUT:String(timeoutSeconds)}:{})},timeoutSeconds);
    if(prepared){
      const line=/^ASSET_RESULT: (.+)$/m.exec(result.stdout);
      const checks=line?JSON.parse(line[1]):null;
      const assetsOk=result.ok&&!!checks&&checks.scenes===prepared.sceneCount&&checks.failures===0;
      const walk=options.walk&&assetsOk?walkBuildings(loaded,options,buildings=>walkGodotScenes({executable:executable.includes('/')||executable.includes('\\')?path.resolve(executable):executable,physics:projectPhysics(options.project),...(timeoutSeconds?{timeoutSeconds}:{}),
        buildings:buildings.map(({building,plan})=>{const x=exportGodotFiles(building,{collision:true,profile:options.profile});return {plan,main:x.tscnName,files:[{name:x.tscnName,text:x.tscn},...x.doors.map(d=>({name:d.filename,text:d.tscn}))]};})})):null;
      const ok=assetsOk&&!walk?.some(w=>!w.ok);
      let render=null;
      // Render only scenes that passed the resource checks.
      if(renderOut&&assetsOk){
        const rendered=renderPreparedScenes({executable:executable.includes('/')||executable.includes('\\')?path.resolve(executable):executable,prepared,views,colorMode:options['surface-colors']?'surfaces':'materials',...(timeoutSeconds?{timeoutSeconds}:{})});
        const manifest={engineVersion,colorMode:rendered.colorMode,renderer:rendered.renderer,virtualDisplay:rendered.virtualDisplay,scenes:rendered.roots,views:rendered.manifest,
          note:(prepared.project?'Game-layer materials, scripts and child scenes were left out; empty ':'Scenes loaded unmodified (empty ')+'materials render as default grey'+(prepared.project?'':')')+'; only camera, sky, sun, ambient light and a camera headlamp were added; exported Glass surfaces render with a clear material. Lighting in a game scene will differ.'};
        writeRenders(renderOut,[...rendered.entries,{name:'renders.json',data:JSON.stringify(manifest,null,2)+'\n'}]);
        render={output:renderOut,images:rendered.entries.length,renderer:rendered.renderer,virtualDisplay:rendered.virtualDisplay,files:rendered.manifest.map(v=>v.file)};
      }
      if(renderOut&&!assetsOk)render={skipped:'checks failed; nothing was rendered or written',output:renderOut};
      return {command,ok,engineVersion,checks,...(walk?{walk}:{}),...(render?{render}:{}),mode:'assets',scope:walk?'Exported asset resource checks and a walking test of each building':'Exported asset resource checks only; no walking test (building files with --walk)',preflight:{root:prepared.root,scenes:prepared.sceneCount,dependencies:prepared.dependencyCount,bytes:prepared.bytes,...(prepared.project?{project:prepared.project,projectResources:prepared.projectResources}:{})},results:[result],exitCode:ok?0:1};
    }
    const counts=/RESULT: (\d+) scenes; (\d+) physics rays; (\d+) trimmed mesh\/collision comparisons; (\d+) failures/.exec(result.stdout);
    const checks=counts?{scenes:Number(counts[1]),physicsRays:Number(counts[2]),trimmedMeshComparisons:Number(counts[3]),failures:Number(counts[4])}:null;
    const ok=result.ok&&!!checks&&checks.scenes>0&&checks.failures===0;
    return {command,ok,engineVersion,checks,mode:'fixtures',scope:'Bundled example scenes and authored collision probes',results:[result],exitCode:ok?0:1};
}

async function execute({command,options,files}){
  if(options.help)return {command,ok:true,help,exitCode:0};
  if(command==='release-check'){
    const out=options.out?destination(options.out,false):null;
    if(out){try{assertExternalReport(root,out);}catch(e){throw new CliError(e.message,2);}}
    const controller=new AbortController();let interruptCode=130;
    const interrupt=()=>controller.abort(),terminate=()=>{interruptCode=143;controller.abort();};
    process.on('SIGINT',interrupt);process.on('SIGTERM',terminate);
    try{
      const result=await runReleaseCheck({root,canvas:options.canvas,engine:options.engine,godot:options.godot,unrealEngine:options['unreal-engine'],unreal:options.unreal,timeoutSeconds:options.timeout===undefined?180:Number(options.timeout),signal:controller.signal});
      if(controller.signal.aborted)result.exitCode=interruptCode;
      if(out){result.output=out;writeNewFile(out,JSON.stringify(result,null,2)+'\n');}
      return result;
    }finally{process.removeListener('SIGINT',interrupt);process.removeListener('SIGTERM',terminate);}
  }
  if(command==='new'){
    // Deterministic blank document: the web editor's New building with a
    // stable floor ID, so a first transaction can reference it immediately.
    const blank=makeEmptyBuilding();blank.floors[0].id='floor_1';
    if(options.name!==undefined){if(!options.name.trim()||options.name.length>1024)throw new CliError('--name must be nonempty text of at most 1024 characters');blank.name=options.name;}
    const prepared=prepareDocument(blank);
    if(prepared.errors.length)throw new CliError(prepared.errors[0].message,1);
    // new --ops: start from the blank document and apply a recipe in one step.
    let building=prepared.building,report={warnings:prepared.warnings};
    if(options.ops){
      const transaction=load(path.resolve(options.ops)),result=applyTransaction(prepared.building,transaction.data,{warningsAsErrors:!!options['warnings-as-errors']});
      const {building:edited,...rest}=result;report={...rest,transaction:path.resolve(options.ops)};
      if(!result.ok)return {command,...report,dryRun:!!options['dry-run'],exitCode:1};
      building=edited;
    }
    const output=JSON.stringify(building,null,2)+'\n',resultSha256=createHash('sha256').update(output).digest('hex');
    if(options['dry-run'])return {command,ok:true,...report,floorId:'floor_1',dryRun:true,resultSha256,exitCode:0};
    const out=options.replace?replaceableOutput(options.out):destination(options.out);
    if(options.replace&&fs.existsSync(out))replaceEditFile(out,output);else writeEditFile(out,output);
    return {command,ok:true,...report,output:out,floorId:'floor_1',resultSha256,exitCode:0};
  }
  if(command==='edit'){
    const input=load(files[0]),transaction=load(path.resolve(options.ops));
    const sourceSha256=createHash('sha256').update(input.bytes).digest('hex');
    const result=applyTransaction(input.data,transaction.data,{warningsAsErrors:!!options['warnings-as-errors'],sourceSha256});
    const {building,...report}=result;
    const response={command,...report,source:files[0],sourceSha256,transaction:path.resolve(options.ops),dryRun:!!options['dry-run'],exitCode:result.ok?0:1};
    if(!result.ok)return response;
    const output=JSON.stringify(building,null,2)+'\n';
    response.resultSha256=createHash('sha256').update(output).digest('hex');
    if(!options['dry-run']){
      const out=options.replace?replaceableOutput(options.out,[files[0],options.ops]):destination(options.out);
      if(!fs.readFileSync(files[0]).equals(input.bytes))throw new CliError('Source changed during editing; review and retry',1);
      if(options.replace&&fs.existsSync(out))replaceEditFile(out,output);else writeEditFile(out,output);response.output=out;
    }
    return response;
  }
  if(command==='examples'){
    const examples=listExamples();
    if(!options.check)return {command,ok:true,examples,exitCode:0};
    const {loaded,exitCode}=documents(examples.map(e=>e.file),false);
    const results=loaded.map((doc,i)=>({file:doc.file,...checkExampleExpectation(EXAMPLE_CATALOG[i],doc)}));
    const ok=!exitCode&&results.every(r=>r.ok);
    return {command,ok,examples,results,exitCode:ok?0:exitCode||1};
  }
  if(command==='test'){
    const results=suites[options.suite||'core'].map(script=>runScript(script));
    return {command,ok:results.every(r=>r.ok),suite:options.suite||'core',results,exitCode:results.every(r=>r.ok)?0:1};
  }
  if(command==='unreal-import'){
    // Scripted "Import Into Level" for an existing project (the Godot counterpart is export --out into the project folder).
    try{
      const unreal=resolveUnreal(options.unreal||process.env.UNREAL_BIN);
      if(options['game-layer'])parseGameLayer(fs.readFileSync(path.resolve(options['game-layer']),'utf8'));
      const result=importIntoProject({unreal,glb:files[0],project:options.project,content:options.content,level:options.level||null,location:options.location?options.location.split(',').map(Number):null,yaw:Number(options.yaw||0),replace:!!options.replace,gameLayer:options['game-layer']||null,lightScale:options['light-scale']!==undefined?Number(options['light-scale']):null});
      return {command,ok:result.setup.missing.length===0,unrealVersion:unreal.version,unrealImport:result,exitCode:result.setup.missing.length?1:0};
    }catch(e){if(e instanceof UnrealError)throw new CliError(e.message,e.code);throw e;}
  }
  if(command==='unreal-check'){
    // The Unreal counterpart of godot-check --assets (and --render): see unreal-check.mjs.
    let exported=null,loaded=[];
    if(files.length){
      let exitCode;({loaded,exitCode}=documents(files,false));
      if(exitCode)return {command,ok:false,results:loaded.map(publicDocument),exitCode};
      exported=fs.mkdtempSync(path.join(os.tmpdir(),'building-unreal-check-'));
      fs.rmSync(exported,{recursive:true});writeDirectory(exported,artifacts(loaded,{...options,format:'glb'}));
    }
    try{
      const timeout=options.timeout===undefined?{}:{timeoutSeconds:Number(options.timeout)};
      const prepared=prepareGlbDirectory(exported||options.assets),renderOut=options.render?renderDestination(options.out,options.replace):null;
      const views=options.views?parseViews(load(path.resolve(options.views)).source):null;
      const unreal=resolveUnreal(options.unreal||process.env.UNREAL_BIN);
      const report=runUnrealChecks({unreal,prepared,...timeout});
      const sum=k=>report.files.reduce((n,f)=>n+(f[k]||0),0);
      const checks={files:report.files.length,meshes:sum('meshes'),collisionPieces:sum('collisionPieces'),naniteOff:sum('naniteOff'),lights:sum('lights'),elevators:sum('elevators'),elevatorStops:sum('stops'),physicsRays:sum('rays'),failures:sum('failures')||report.files.reduce((n,f)=>n+(f.failures?.length||0),0)};
      const failures=report.files.flatMap(f=>(f.failures||[]).map(m=>`${f.file}: ${m}`));checks.failures=failures.length;
      if(options['require-collision']&&!checks.collisionPieces)failures.push('No collision pieces in the asset set (--require-collision)');
      const assetsOk=failures.length===0;let render=null;
      const walk=options.walk&&assetsOk?walkBuildings(loaded,options,buildings=>walkUnrealBuildings({unreal,...timeout,buildings:buildings.map(({building,plan})=>({plan,glb:exportGltfFiles(building,{collision:true}).glb}))})):null;
      const ok=assetsOk&&!walk?.some(w=>!w.ok);
      if(renderOut&&assetsOk){
        const rendered=renderUnrealScenes({unreal,prepared,views,...timeout,colorMode:options['surface-colors']?'surfaces':'materials'});
        writeRenders(renderOut,[...rendered.entries,{name:'renders.json',data:JSON.stringify({engine:`Unreal Engine ${unreal.version}`,colorMode:rendered.colorMode,views:rendered.manifest,note:'Buildings imported with Interchange and set up with building_studio_setup.py, no game layer; only a sun, sky light, atmosphere and a camera headlamp were added.'},null,2)+'\n'}]);
        render={output:renderOut,images:rendered.entries.length,files:rendered.manifest.map(v=>v.file)};
      }
      if(renderOut&&!assetsOk)render={skipped:'checks failed; nothing was rendered or written',output:renderOut};
      return {command,ok,unrealVersion:unreal.version,unrealEngine:report.engine,unrealChecks:checks,failures,...(walk?{walk}:{}),...(render?{render}:{}),preflight:{root:prepared.root,files:prepared.files.length,bytes:prepared.bytes},exitCode:ok?0:1};
    }catch(e){if(e instanceof UnrealError)throw new CliError(e.message,e.code);throw e;}finally{if(exported)fs.rmSync(exported,{recursive:true,force:true});}
  }
  if(command==='godot-check'){
    let exported=null,walked=[];
    if(files.length){
      const {loaded,exitCode}=documents(files,false);
      if(exitCode)return {command,ok:false,results:loaded.map(publicDocument),exitCode};
      walked=loaded;exported=fs.mkdtempSync(path.join(os.tmpdir(),'building-godot-check-'));
      fs.rmSync(exported,{recursive:true});writeDirectory(exported,artifacts(loaded,{...options,format:'tscn'}));
    }
    try{return await godotCheck(command,options,exported,walked);}finally{if(exported)fs.rmSync(exported,{recursive:true,force:true});}
  }
  let {loaded,exitCode}=documents(command==='preview'&&options.compare?[...files,path.resolve(options.compare)]:files,options['warnings-as-errors']);
  if(options.from&&!options.reachability)throw new CliError('--from requires --reachability');
  if(options['walker-radius']!==undefined&&!options.reachability)throw new CliError('--walker-radius requires --reachability');
  let radius;try{radius=parseWalkerRadius(options['walker-radius']);}catch(e){throw new CliError(e.message);}
  if(options.reachability){
    // Opt-in route check: its findings join the document warnings, so strict
    // mode and saved check reports treat them like any other warning.
    for(const doc of loaded)if(doc.building&&!doc.errors.length){
      let starts;try{starts=parseRouteStarts(options.from,doc.building);}catch(e){throw new CliError(e.message);}
      const {result,warnings}=reachabilityWarnings(doc.building,{starts,radius});
      doc.reachability=result;doc.warnings=[...doc.warnings,...warnings];
      doc.ok=!options['warnings-as-errors']||!doc.warnings.length;if(!doc.ok)exitCode=Math.max(exitCode,1);
    }
  }
  const response={command,ok:exitCode===0,results:loaded.map(d=>({...publicDocument(d),...(d.reachability?{reachability:d.reachability}:{})})),exitCode};
  if(command==='validate'){
    if(options.out){
      const out=destination(options.out,false);
      if(files.some(file=>canonicalLocation(file)===canonicalLocation(out)))throw new CliError('Report destination must differ from every input path',3);
      // Portable report: input paths relative to the report's own directory.
      const report=createCheckReport(loaded.map(d=>({...d,file:path.relative(path.dirname(out),d.file).split(path.sep).join('/')||path.basename(d.file),building:d.building||d.rawBuilding,validationStage:d.building?'prepared-document':d.rawBuilding!==undefined?'raw-document':'unreadable-input'})),{warningsAsErrors:!!options['warnings-as-errors']});
      writeNewFile(out,JSON.stringify(report,null,2)+'\n');response.output=out;
    }
    return response;
  }
  if(command==='inspect'){
    response.results.forEach((r,i)=>{if(loaded[i].building&&!loaded[i].errors.length){
      const b=loaded[i].building;r.inspection=inspectBuilding(b);
      if(options.entities)r.entities={floors:b.floors.map(f=>({id:f.id,label:f.label,overrides:{elevation:f.elevation??null,wallHeight:f.wallHeight??null,floorThickness:f.floorThickness??null},walls:f.walls,openings:f.openings,regions:f.regions,stairs:f.stairs,platforms:f.platforms,railings:f.railings||[],lights:f.lights||[],markers:f.markers||[],slabs:f.slabs||[],profileInward:profileInward(b,f)})),roofs:b.roofSections,manualFloors:b.manualFloors||[],manualCeilings:b.manualCeilings||[],elevators:b.elevators||[],wallTypes:b.wallTypes||[],openingShapes:b.openingShapes||[]};
    }});return response;
  }
  if(exitCode)return response; // All input documents must pass before any write.
  const out=options.replace&&command!=='preview'?replaceableExport(options.out,command,files):destination(options.out,command!=='preview');
  if(command==='preview')response.preview=await preview(loaded,options,out);
  else{
    const notes=[],entries=artifacts(loaded,options,options['include-json'],notes);
    if(command==='package'){
      const buffer=Buffer.from(await makeStoredZip(entries,{date:new Date(1980,0,1)}).arrayBuffer());
      if(options.replace&&fs.existsSync(out))fs.writeFileSync(out,buffer);else writeNewFile(out,buffer);
      response.bytes=buffer.length;response.sha256=createHash('sha256').update(buffer).digest('hex');
    }else if(options.replace&&fs.existsSync(out)){const kept=keptFiles(out);replaceDirectory(out,entries,kept);if(kept.length)response.kept=kept;}else writeDirectory(out,entries);
    response.generated=entries.map(e=>e.name);if(notes.length)response.notes=notes;
  }
  response.output=out;return response;
}

function human(result,verbose){
  if(result.help)return result.help;
  const lines=[`${result.ok?'PASS':'FAIL'} ${result.command}`];
  if(result.error)lines.push('ERROR '+result.error);
  if(result.command==='release-check'&&result.gates){
    lines[0]=`${result.status.toUpperCase()} release-check`;
    for(const gate of result.gates){lines.push(`${gate.status.toUpperCase()} ${gate.id} · ${gate.durationMs} ms${gate.reason?' · '+gate.reason:''}${gate.changedFiles?': '+gate.changedFiles.join(', '):''}`);
      if(gate.error)lines.push('  '+gate.error);
      if(verbose||['failed','timed-out'].includes(gate.status))for(const text of [gate.stdout,gate.stderr])if(text)lines.push(text.trim());}
    lines.push(`${result.counts.passed} passed · ${result.counts.failed} failed · ${result.counts.skipped} skipped`,
      'Not checked: '+result.notChecked.join('; '));
    if(result.output)lines.push('Report: '+result.output);return lines.join('\n')+'\n';
  }
  if(result.command==='edit'||(result.command==='new'&&result.transaction)){
    for(const e of result.errors||[])lines.push(`ERROR ${e.path||''}: ${e.message}`);
    for(const w of result.warnings||[])lines.push('WARNING '+w.message);
    if(result.sourceSha256)lines.push('Source SHA-256: '+result.sourceSha256);
    if(result.operations)lines.push(`${result.operations.length} operations processed · ${result.changes.length} edit differences · ${result.normalizationChanges.length} import/default differences`);
    // Long values (a whole duplicated floor is ~20 KB) are summarised by shape;
    // --json keeps the full value.
    const value=v=>{const text=JSON.stringify(v);if(text.length<=300)return text;
      if(v===null||typeof v!=='object')return `${text.slice(0,120)}…" (${text.length.toLocaleString('en-US')} characters; --json shows it in full)`;
      const shape=Array.isArray(v)?`[${v.length} items]`:`{${Object.entries(v).map(([k,x])=>Array.isArray(x)?`${k}: ${x.length}`:`${k}${x!==null&&typeof x==='object'?': {…}':`: ${JSON.stringify(x).slice(0,40)}`}`).join(', ')}}`;
      return `${shape} (${text.length.toLocaleString('en-US')} characters; --json shows it in full)`;};
    const show=d=>lines.push(`  ${d.op} ${d.path||'/'}${d.id!==undefined?` [${d.id} @ ${d.index}]`:''}: ${Object.hasOwn(d,'before')?value(d.before):'(absent)'} → ${Object.hasOwn(d,'after')?value(d.after):'(absent)'}`);
    // new --ops: every line would be a difference from a blank building, so only the summary unless --verbose.
    const details=lines.length;
    for(const d of result.changes||[])show(d);
    const metres=n=>Number(n.toFixed(4))+' m';
    const level=v=>v===null?'(absent)':`base ${metres(v.elevation)}, walls ${metres(v.wallHeight)}, slab ${metres(v.floorThickness)}, wall top ${metres(v.wallTop)}`;
    const flight=v=>v===null?'(unconnected)':`${metres(v.bottomY)} to ${metres(v.topY)}, rise ${metres(v.rise)}`;
    // floor.add-top/remove-top report aboveFloorId; insert/duplicate/move/remove act on any floor.
    for(const change of result.floorStackChanges||[]){
      const where=change.anchorFloorId?` (${change.position==='duplicate'?`copy of ${change.anchorFloorId}, placed above it`:`${change.position} ${change.anchorFloorId}`})`:'';
      lines.push(`  ${change.aboveFloorId?'Top floor':'Floor'} ${change.action}: ${change.floorId}${where}; removed ${change.removedEntities.length} owned entities and ${change.removedIncomingStairs.length} incoming stairs`);
    }
    for(const f of result.structuralChanges?.floors||[])lines.push(`  Resolved floor ${f.id}: ${level(f.before)} → ${level(f.after)}`);
    for(const s of result.structuralChanges?.stairs||[])lines.push(`  Stair ${s.id} (${s.floorId} → ${s.upperFloorId}): ${flight(s.before)} → ${flight(s.after)}`);
    for(const s of result.stairChanges||[]){
      if(!s.after){lines.push(`  Stair removed ${s.id}: review restored automatic surfaces`);continue;}
      lines.push(`  Stair ${s.before?'review':'added'} ${s.id}: ${s.after.shape?`${s.after.shape} ${s.after.turn} `:''}${s.after.style}, ${metres(s.after.width)} wide, ${metres(s.after.run)} run, ${s.after.direction}, slope ${s.after.slopeDegrees===null?'unconnected':Number(s.after.slopeDegrees.toFixed(2))+'°'}, underside ${s.after.blockBelow?'blocked':'open'}`);
    }
    for(const p of result.platformChanges||[]){
      if(!p.after)lines.push(`  Platform removed ${p.id}: review restored floor and automatic roof coverage`);
      else lines.push(`  Platform ${p.before?'':'added '}${p.id}: ${p.after.kind}, ${metres(p.after.width)} × ${metres(p.after.depth)}, top ${metres(p.after.topY)}, roof coverage ${p.after.covered?'on':'off'}`);
      if(p.independentReview)lines.push(`    Independent context (${p.independentReview.pieces.length} pieces): ${p.independentReview.pieces.map(r=>r.kind+' '+r.id).join(', ')}. Review alignment; these are not inferred attachments.`);
    }
    const coverage=(value,key)=>value===null?'absent':Number(value[key].toFixed(4));
    for(const f of result.floorCoverageChanges||[])lines.push(`  Automatic floor ${f.floorId}: ${coverage(f.before,'area')} → ${coverage(f.after,'area')} m²; platform cutouts ${coverage(f.before,'platformCutoutArea')} → ${coverage(f.after,'platformCutoutArea')} m² (not walkable area)`);
    if(result.command==='new'&&!verbose&&lines.length>details){lines.splice(details);lines.push('  (--verbose lists every difference from the blank building; --json has them all)');}
    if(verbose)for(const d of result.normalizationChanges||[])show(d);
    if(result.resultSha256)lines.push('Result SHA-256: '+result.resultSha256);
    if(result.dryRun)lines.push('Dry run: no files written.');
    else if(!result.ok)lines.push('Transaction rejected: no building saved.');
  }
  if(result.examples&&!result.results)for(const e of result.examples)lines.push(`${e.name} [${e.group}]\n  ${e.file}\n  ${e.description}\n  Expected warnings: ${e.expected.warnings.length}`);
  for(const r of result.results||[]){
    lines.push(`${r.ok?'PASS':'FAIL'} ${r.file||r.name}`);
    for(const d of r.errors||[])lines.push('  ERROR '+d.message);
    for(const d of r.warnings||[])lines.push('  WARNING '+d.message);
    if(r.normalized)lines.push('  INFO In-memory defaults/migration applied; input unchanged.');
    if(r.inspection){
      const i=r.inspection;lines.push(`  ${i.name} · schema ${i.schemaVersion} · ${i.profile}`,`  ${i.floors.length} floors · ${i.counts.walls} walls · ${i.counts.doors} doors · ${i.counts.windows} windows${i.counts.elevators?` · ${i.counts.elevators} elevators`:''}`);
      for(const r of i.roofs.attachments)lines.push('  Attachment: '+attachmentSummary(r));
      for(const f of i.floors)lines.push(`  Floor ${f.index}: ${f.footprint.source}, ${f.footprint.area.toFixed(1)} m²${f.footprint.reason?' — '+f.footprint.reason:''}`);
      for(const e of i.elevators)lines.push(`  Elevator ${e.label} (${e.id}): ${e.stops.length} stops, ${e.bottomFloorId} to ${e.topFloorId}${e.skipFloorIds.length?`, skips ${e.skipFloorIds.join(', ')}`:''}`);
      for(const d of i.entrances)lines.push(`  Entrance ${d.label||d.id} (${d.id}, ${d.floorId})${d.mainEntrance?' · main entrance':''}: threshold (${[d.threshold.x,d.threshold.y,d.threshold.z].map(v=>v.toFixed(2)).join(', ')}), facing (${d.outwardNormal.x.toFixed(2)}, ${d.outwardNormal.z.toFixed(2)})`);
      lines.push(`  ${i.roofs.manual.length} manual roofs · ${i.roofs.manual.filter(r=>r.hostRoofId).length} attachments`,
        `  Export: ${i.export.meshInstances} mesh instances · ${i.export.collisionShapes} collision shapes · ${i.export.doorScenes} door scenes`,
        '  Shell mesh instances: '+Object.entries(i.export.shells).map(([k,v])=>`${k}=${v.length}`).join(', '),`  ${i.export.verification}`);
    }
    if(r.entities){
      for(const t of r.entities.wallTypes)lines.push(`  wallType: ${JSON.stringify(t)}`);
      for(const s of r.entities.openingShapes)lines.push(`  openingShape: ${JSON.stringify(s)}`);
      for(const f of r.entities.floors){lines.push(`  Floor ID ${f.id} (${f.label})`, `    overrides: ${JSON.stringify(f.overrides)} (null = automatic/default)`);for(const k of ['walls','openings','regions','stairs','platforms','railings','lights','markers','slabs'])for(const entity of f[k])lines.push(`    ${k}: ${JSON.stringify(entity)}`);for(const q of f.profileInward)lines.push(`    profile inward: ${q.wallId} (${q.inwardSide}) → ${JSON.stringify(q.inward)}`);}
      for(const roof of r.entities.roofs)lines.push(`  roof: ${JSON.stringify(roof)}`);
      for(const k of ['manualFloors','manualCeilings','elevators'])for(const s of r.entities[k])lines.push(`  ${k}: ${JSON.stringify(s)}`);
    }
    if(verbose||!r.ok){if(r.stdout)lines.push(r.stdout.trimEnd());if(r.stderr)lines.push(r.stderr.trimEnd());if(r.error)lines.push(r.error);}
  }
  if(result.engineVersion)lines.push('Godot '+result.engineVersion);
  if(result.unrealVersion)lines.push(`Unreal Engine ${result.unrealVersion}`);
  if(result.unrealImport){const r=result.unrealImport;lines.push(`Imported ${r.root} into ${r.level||'the open level'} at (${r.location.join(', ')}) cm, yaw ${r.yaw}; ${r.actors} actors, ${r.removed} removed from an earlier import; meshes in ${r.content}; ${r.setup.slots} material slots bound, ${r.setup.nanite_off??0} translucent meshes set to non-Nanite${r.saved?'; saved':''}`);}
  if(result.unrealChecks){const c=result.unrealChecks;lines.push(`${c.files} buildings · ${c.meshes} meshes · ${c.collisionPieces} collision pieces · ${c.naniteOff??0} translucent meshes with Nanite off · ${c.lights} lights · ${c.elevators} elevators / ${c.elevatorStops} stops · ${c.physicsRays} physics rays · ${c.failures} failures`);for(const f of result.failures||[])lines.push('FAIL '+f);}
  if(result.preview?.renderer==='godot'){
    const p=result.preview;lines.push(`Preview: Godot aerial render · ${p.engineRenderer||'renderer unknown'}${p.virtualDisplay?' · virtual display':''}`,p.note);
  }else if(result.preview){
    const p=result.preview;lines.push(`Preview: ${p.view} · ${p.width} × ${p.height}${p.panels.length===2?' · shared camera':''}`);
    for(const [i,panel] of p.panels.entries())lines.push(`  ${p.panels.length===2?(i?'After':'Before'):'View'}: ${panel.objectCount} preview objects · ${panel.hiddenObjectCount} hidden${panel.empty?' · no geometry':''}`);
    for(const panel of p.panels)if(panel.overlay?.kind!=='none'){
      const o=panel.overlay;lines.push(`  Overlay ${o.kind}: ${o.lineCount} guide lines`);
      if(o.kind==='footprint')lines.push(`  ${o.source} · ${o.area.toFixed(2)} m² structural coverage (before stair/platform cutouts)`,...(o.reason?['  '+o.reason]:[]));
      else lines.push('  '+o.status,...o.relationships.map(r=>`  ${r.roofId} → ${r.hostRoofId||'no host'} · flush: ${r.flushEdges.join(', ')||'none'}`));
    }
    lines.push(p.note);
  }
  if(result.mode==='assets'&&!result.walk)lines.push('Asset resource checks only; add --walk to building files to walk a character through them.');
  for(const w of result.walk||[]){
    lines.push(`${w.ok?'PASS':'FAIL'} walk ${w.file}: ${walkSummary(w)}`,...w.failures.map(m=>'  FAIL '+m),...w.lowHeadroom.map(m=>'  LOW '+m),...w.skipped.map(q=>`  NOT WALKED ${q.name}: ${q.reason}`));
  }
  if(result.preflight?.project)lines.push(`Project references: ${result.preflight.projectResources.length} res:// files found in ${result.preflight.project} (existence only; the game's files were not loaded)`);
  if(result.mode==='assets'&&result.checks?.elevators)lines.push(`Elevator probes: ${result.checks.elevators} elevators, ${result.checks.elevatorStops} stops (car floor at each stop, closed and opened doors, clear shaft)`);
  if(result.render?.skipped)lines.push(`Renders skipped: ${result.render.skipped}`);
  else if(result.render)lines.push(`Rendered ${result.render.images} views${result.render.virtualDisplay?' (virtual display)':''}${result.render.renderer?' · '+result.render.renderer:''}: ${result.render.output}`);
  if(result.checks)lines.push(`${result.checks.scenes} scenes · ${result.checks.physicsRays} physics rays · ${result.checks.trimmedMeshComparisons} trimmed mesh comparisons · ${result.checks.failures} failures`);
  if(result.output)lines.push('Output: '+result.output);
  for(const note of result.notes||[])lines.push('NOTE '+note);
  if(result.generated)lines.push(`${result.generated.length} files`,...(verbose?result.generated:[]));
  if(result.kept)lines.push(`Kept ${result.kept.length} files the export does not write: ${result.kept.slice(0,8).join(', ')}${result.kept.length>8?', …':''}`);
  if(result.sha256)lines.push('SHA-256: '+result.sha256);
  return lines.join('\n')+'\n';
}

const args=process.argv.slice(2);
// Even parse failures must respect the end-of-options marker. Arguments
// after it are literal filenames, including ones named --json or --quiet.
const separator=args.indexOf('--'),optionArgs=separator<0?args:args.slice(0,separator);
let options={json:optionArgs.includes('--json'),quiet:optionArgs.includes('--quiet')},command=args[0]||'help';
try{
  if(!args.length||args.length===1&&['--help','help','--version'].includes(args[0])){process.stdout.write(args[0]==='--version'?version+'\n':help);}
  else{
    const parsed=parse(args);options=parsed.options;command=parsed.command;
    const result=await execute(parsed);process.exitCode=result.exitCode;
    if(options.json)process.stdout.write(JSON.stringify(result,null,2)+'\n');
    else if(!options.quiet)process.stdout.write(human(result,options.verbose));
    else if(!result.ok)process.stderr.write(human(result,false));
  }
}catch(e){
  const exitCode=e instanceof CliError||e instanceof AssetCheckError||e instanceof RenderError?e.code:e.code&&typeof e.code==='string'?3:1;
  const result={command,ok:false,error:e.message,exitCode};process.exitCode=exitCode;
  if(options.json)process.stdout.write(JSON.stringify(result,null,2)+'\n');else process.stderr.write(human(result,false));
}
