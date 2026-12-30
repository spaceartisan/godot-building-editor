import fs from 'node:fs';
import path from 'node:path';

// This is an allowlisted Building Studio export reader, not a general Godot
// project loader or a security sandbox for arbitrary third-party scenes.
const nodeTypes=new Set(['Node3D','MeshInstance3D','AnimatableBody3D','CollisionShape3D','Area3D','StaticBody3D','Marker3D','OmniLight3D']);
const resourceTypes=new Set(['ArrayMesh','BoxMesh','BoxShape3D','ConvexPolygonShape3D','ConcavePolygonShape3D','StandardMaterial3D']);
const keys={gd_scene:['load_steps','format'],sub_resource:['type','id'],ext_resource:['type','path','id'],node:['name','type','parent','groups','instance']};
export class AssetCheckError extends Error{constructor(message,code=1){super(message);this.code=code;}}
const fail=message=>{throw new AssetCheckError(message);};
// A game-layer export refers to the game's own materials, scripts and scenes
// (res://). Given the project folder, each reference is checked to exist there
// with the exact spelling (exported games are case-sensitive), then taken out of
// the text, so the geometry and collision are checked without loading or running
// anything of the game's.
const projectTypes={Material:/\.(?:tres|res|material)$/i,Script:/\.(?:gd|cs)$/i,PackedScene:/\.(?:tscn|scn|glb|gltf|fbx|blend)$/i};
export function prepareProject(input){
  const root=path.resolve(input);let stat;
  try{stat=fs.statSync(root);}catch{fail(`Project folder not found: ${root}`);}
  if(!stat.isDirectory()||!fs.existsSync(path.join(root,'project.godot')))fail(`Not a Godot project folder (no project.godot): ${root}`);
  const listings=new Map(),list=dir=>{if(!listings.has(dir))listings.set(dir,new Set(fs.readdirSync(dir)));return listings.get(dir);};
  return {root,problem(ref){
    const parts=ref.slice('res://'.length).split('/');
    if(parts.some(p=>!p||p==='.'||p==='..'||p.includes('\\')||p.includes(':')))return 'is not a plain res:// path';
    let dir=root;
    for(const [i,part] of parts.entries()){
      if(!list(dir).has(part)){const near=[...list(dir)].find(n=>n.toLowerCase()===part.toLowerCase());return near?`is spelled differently in the project (${near}); exported games are case-sensitive`:`does not exist in the project (looked for ${path.join(root,...parts)})`;}
      dir=path.join(dir,part);
      if(fs.statSync(dir).isDirectory()!==(i<parts.length-1))return 'is not a file in the project';
    }
    return null;
  }};
}
function withoutProjectResources(scene,project,found){
  const ids=new Set(),problems=[];
  let text=scene.text.replace(/^\[ext_resource type="([^"\n]+)" path="(res:\/\/[^"\n]*)" id="([^"\n]+)"\]\n/gm,(line,type,ref,id)=>{
    const problem=!Object.hasOwn(projectTypes,type)?`has type ${type}, which a game layer never adds (was the scene edited after export?)`:!projectTypes[type].test(ref)?`does not look like a ${type}`:project.problem(ref);
    if(problem)problems.push(`${ref} ${problem}`);
    ids.add(id);found.add(ref);return '';
  });
  if(problems.length)fail(`${scene.name}: ${problems.join('; ')}`);
  if(!ids.size)return scene.text;
  const ours=id=>ids.has(id);
  text=text.replace(/^\[node name="[^"\n]+" parent="\." instance=ExtResource\("([^"\n]+)"\)\]\n*/gm,(block,id)=>ours(id)?'':block)
    .replace(/^(?:script|material_override|surface_material_override\/\d+) = ExtResource\("([^"\n]+)"\)(?:\n|$)/gm,(line,id)=>ours(id)?'':line)
    .replace(/^"material": ExtResource\("([^"\n]+)"\),\n/gm,(line,id)=>ours(id)?'':line);
  return text.replace(/load_steps=\d+/,`load_steps=${(text.match(/^\[(?:sub_resource|ext_resource) /gm)||[]).length+1}`);
}
export function prepareAssetDirectory(input,{project:projectInput=null}={}){
  const project=projectInput?prepareProject(projectInput):null,projectResources=new Set();
  const root=path.resolve(input),scenes=new Map(),caseNames=new Set();let bytes=0;
  const rootStat=fs.lstatSync(root);
  if(rootStat.isSymbolicLink()||!rootStat.isDirectory())fail('Assets must be a real directory, not a file, ZIP or symbolic link');
  function visit(dir){
    for(const entry of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
      if(entry.name.startsWith('.')||entry.name==='node_modules')continue;
      const file=path.join(dir,entry.name),stat=fs.lstatSync(file),name=path.relative(root,file).split(path.sep).join('/');
      if(stat.isSymbolicLink())fail(`Symbolic links are not allowed in asset input: ${name}`);
      if(stat.isDirectory()){visit(file);continue;}
      if(!entry.name.endsWith('.tscn'))continue;
      if(!stat.isFile())fail(`Not a regular scene file: ${name}`);
      bytes+=stat.size;
      if(stat.size>64*1024*1024||bytes>256*1024*1024||scenes.size>=1000)fail('Asset budget exceeded (64 MiB/scene, 256 MiB total, 1000 scenes)');
      if(caseNames.has(name.toLowerCase()))fail(`Case-insensitive scene name collision: ${name}`);
      caseNames.add(name.toLowerCase());scenes.set(name,{name,text:fs.readFileSync(file,'utf8'),dependencies:[]});
    }
  }
  visit(root);if(!scenes.size)fail('No .tscn scenes found in asset directory');
  let dependencyCount=0;
  for(const scene of scenes.values()){
    const error=message=>fail(`${scene.name}: ${message}`);
    if(project)scene.text=withoutProjectResources(scene,project,projectResources);
    else if(/^\[ext_resource [^\n]*path="res:\/\//m.test(scene.text))error('this is a game-layer export: it refers to the game\'s own resources (res://). Pass --project GODOT_PROJECT_DIR to check them against the project, or check a plain export');
    const text=scene.text;
    if(!/^\[gd_scene\b/.test(text))error('expected a text Godot scene header');
    const outsideStrings=text.replace(/"[^"\\]*(?:\\.[^"\\]*)*"/g,'""');
    if(/\b(?:Object|Resource)\s*\(/.test(outsideStrings)||/^\s*(?:script|"script"|&"script")\s*=/m.test(text))error('scripts/object constructors are not accepted');
    const ext=new Map(),subs=new Set();let sceneHeaders=0,nodeHeaders=0;
    for(const line of text.split('\n'))if(/^\s*\[\s*[A-Za-z_]/.test(line)&&!/^\s*\[[A-Za-z_]\w*\b[^\n]*\]\s*$/.test(line))error('multiline/noncanonical scene headers are not accepted');
    for(const match of text.matchAll(/^\s*\[([A-Za-z_]\w*)\b([^\n]*)\]\s*$/gm)){
      const kind=match[1],body=match[2];if(!Object.hasOwn(keys,kind))error(`unsupported scene section: ${kind}`);
      const attributes=[...body.replace(/"[^"\\]*(?:\\.[^"\\]*)*"/g,'""').matchAll(/([A-Za-z_]\w*)\s*=/g)].map(m=>m[1]);
      if(new Set(attributes).size!==attributes.length||attributes.some(a=>!keys[kind].includes(a)))error(`unsupported/duplicate ${kind} attributes`);
      const get=key=>new RegExp(`\\b${key}\\s*=\\s*"([^"\\\\]*)"`).exec(body)?.[1];
      const type=get('type'),id=get('id');
      if(kind==='gd_scene'){sceneHeaders++;if(!/\bformat\s*=\s*3\b/.test(body))error('only exported format-3 scenes are supported');}
      if(kind==='sub_resource'){
        if(!resourceTypes.has(type))error(`unsupported resource type: ${type}`);
        if(!id||subs.has(id))error('missing/duplicate subresource ID');subs.add(id);
      }
      if(kind==='ext_resource'){
        if(type!=='PackedScene')error(`only relative PackedScene dependencies are accepted (found ${type})`);
        const ref=get('path');
        if(!ref||ref.includes(':')||ref.includes('\\')||ref.startsWith('/')||!ref.endsWith('.tscn'))error('dependency must be a relative .tscn path');
        const resolved=path.posix.normalize(path.posix.join(path.posix.dirname(scene.name),ref));
        if(resolved==='..'||resolved.startsWith('../'))error('dependency escapes asset directory');
        if(!scenes.has(resolved))error(`missing dependency: ${ref}`);
        if(!id||ext.has(id))error('missing/duplicate external resource ID');
        ext.set(id,resolved);scene.dependencies.push(resolved);dependencyCount++;
      }
      if(kind==='node'){
        nodeHeaders++;if(type&&!nodeTypes.has(type))error(`unsupported node type: ${type}`);
        if(!attributes.includes('parent')&&type!=='Node3D')error('exported scene roots must be Node3D');
        if(!type&&!/\binstance\s*=\s*ExtResource\s*\(/.test(body))error('node must have an allowed type or PackedScene instance');
      }
    }
    if(sceneHeaders!==1||!nodeHeaders)error('expected exactly one scene header and at least one node');
    for(const match of text.matchAll(/\b(ExtResource|SubResource)\s*\(\s*"([^"\\]+)"\s*\)/g))if(!(match[1]==='ExtResource'?ext:subs).has(match[2]))error(`unresolved ${match[1]}: ${match[2]}`);
  }
  const done=new Set(),active=new Set();
  function graph(name,depth=0){
    if(active.has(name))fail(`Scene dependency cycle: ${name}`);
    if(depth>128)fail('Scene dependency nesting exceeds 128 levels');
    if(done.has(name))return;active.add(name);
    for(const dependency of scenes.get(name).dependencies)graph(dependency,depth+1);
    active.delete(name);done.add(name);
  }
  for(const name of scenes.keys())graph(name);
  return {root,scenes:[...scenes.values()],sceneCount:scenes.size,dependencyCount,bytes,...(project?{project:project.root,projectResources:[...projectResources].sort()}:{})};
}
