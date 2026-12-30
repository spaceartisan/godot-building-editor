// Engine suite: a --game-layer export loads in a Godot project that holds the
// referenced materials, scripts and door child scene. godot-check deliberately
// rejects scripts and project resources, so this uses its own small project.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { nobodyCameRecipe, collisionLayerSpec } from '../qa/nobody-came-fixture.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),cli=path.join(root,'cli.mjs');
if(!process.env.GODOT_BIN)throw new Error('Set GODOT_BIN for the engine suite');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'building-game-layer-'));
const run=args=>{const r=spawnSync(process.execPath,[cli,...args],{cwd:temp,encoding:'utf8',timeout:600000});assert.equal(r.status,0,r.stdout+r.stderr);};
const write=(name,text)=>{const target=path.join(temp,'project',name);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,text);};
try{
  write('project.godot','config_version=5\n[application]\nconfig/name="Game layer check"\n');
  write('materials/siding.tres','[gd_resource type="StandardMaterial3D" format=3]\n\n[resource]\nalbedo_color = Color(0.8, 0.2, 0.2, 1)\n');
  write('materials/quarry.tres','[gd_resource type="StandardMaterial3D" format=3]\n\n[resource]\nalbedo_color = Color(0.6, 0.3, 0.2, 1)\n');
  write('materials/door.tres','[gd_resource type="StandardMaterial3D" format=3]\n\n[resource]\nalbedo_color = Color(0.2, 0.2, 0.8, 1)\n');
  write('scripts/building.gd','extends Node3D\nconst TAG := "building"\n');
  write('scripts/door.gd','extends Node3D\nconst TAG := "door"\n');
  write('scenes/receiver.tscn','[gd_scene format=3]\n\n[node name="Receiver" type="Node3D"]\n');
  fs.writeFileSync(path.join(temp,'layer.json'),JSON.stringify({version:1,
    materials:{OutsideFaces:'res://materials/siding.tres',Door:'res://materials/door.tres'},
    nodeMaterials:[{match:'*FloorSlab_Kitchen',surface:'TopFaces',material:'res://materials/quarry.tres'},{match:'*SideAFaces_Kitchen',surface:'SideAFaces',material:'res://materials/quarry.tres'},{match:'*SideBFaces_Kitchen',surface:'SideBFaces',material:'res://materials/quarry.tres'},{match:'*Roof/*',material:'res://materials/door.tres'}],
    layers:[{match:'*ExteriorWalls/OutsideFaces',layers:2},{match:'*',layers:4,in:'building'},{match:'*',layers:6,in:'doors'}],
    scripts:{building:'res://scripts/building.gd',door:'res://scripts/door.gd'},
    doorChildren:[{name:'UVResidue',scene:'res://scenes/receiver.tscn'}],
    groups:[{part:'roof',groups:['roofs','weather']},{match:'Floor_01/Collision/Window_*',groups:['breakable']}],
    unreal:{materials:{OutsideFaces:'/Game/M/M_Siding'},tags:[{part:'roof',tags:['roofs']}]}}));
  run(['export',path.join(root,'examples/farmhouse.building.json'),'--out',path.join(temp,'project','building'),'--game-layer',path.join(temp,'layer.json')]);
  const scene=fs.readdirSync(path.join(temp,'project','building')).find(n=>n.endsWith('.tscn'));
  // A diner split by room (slabsByRoom): only the kitchen floor gets quarry tile.
  fs.writeFileSync(path.join(temp,'diner.edit.json'),JSON.stringify({version:1,operations:[{op:'building.update',value:{slabsByRoom:true}},
    {op:'room.add',floorId:'floor_1',id:'d',value:{minX:-12,maxX:12,minZ:-8,maxZ:8}},{op:'wall.add',floorId:'floor_1',id:'k',value:{a:{x:4,z:-8},b:{x:4,z:8}}},
    {op:'opening.add',floorId:'floor_1',id:'kd',value:{type:'door',wallId:'k',at:{x:4,z:0},width:.9,height:2.1}},
    {op:'region.add',floorId:'floor_1',id:'kitchen',value:{minX:4,maxX:12,minZ:-8,maxZ:8,label:'Kitchen'}},{op:'region.add',floorId:'floor_1',id:'dining',value:{minX:-12,maxX:4,minZ:-8,maxZ:8,label:'Dining'}}]}));
  run(['new','--ops',path.join(temp,'diner.edit.json'),'--out',path.join(temp,'diner.json')]);
  run(['export',path.join(temp,'diner.json'),'--out',path.join(temp,'project','diner'),'--game-layer',path.join(temp,'layer.json')]);
  const dinerScene=fs.readdirSync(path.join(temp,'project','diner')).find(n=>n.endsWith('.tscn'));
  write('check.gd',`extends SceneTree
func _initialize() -> void:
	var building: Node3D = (load("res://building/${scene}") as PackedScene).instantiate()
	var report := {}
	report["building_script"] = building.get_script() != null and building.TAG == "building"
	var outside: MeshInstance3D = building.find_children("OutsideFaces", "MeshInstance3D", true, false)[0]
	report["outside_layers"] = outside.layers
	report["outside_material"] = outside.mesh.surface_get_material(0).resource_path
	var side: MeshInstance3D = building.find_children("SideAFaces", "MeshInstance3D", true, false)[0]
	report["side_layers"] = side.layers
	report["side_material_empty"] = side.mesh.surface_get_material(0) == null
	var doors := building.find_children("Door_*", "Node3D", true, false).filter(func(n): return n.get_script() != null)
	report["doors_with_script"] = doors.size()
	report["doors_with_child"] = doors.filter(func(n): return n.has_node("UVResidue")).size()
	var door_mesh: MeshInstance3D = doors[0].find_children("DoorMesh", "MeshInstance3D", true, false)[0]
	report["door_layers"] = door_mesh.layers
	var diner: Node3D = (load("res://diner/${dinerScene}") as PackedScene).instantiate()
	var kitchen: MeshInstance3D = diner.find_children("FloorSlab_Kitchen", "MeshInstance3D", true, false)[0]
	var dining: MeshInstance3D = diner.find_children("FloorSlab_Dining", "MeshInstance3D", true, false)[0]
	report["kitchen_floor"] = kitchen.get_surface_override_material(0).resource_path
	report["dining_floor_empty"] = dining.get_surface_override_material(0) == null and dining.mesh.surface_get_material(0) == null
	var kitchen_walls := diner.find_children("Side*Faces_Kitchen", "MeshInstance3D", true, false)
	report["kitchen_walls"] = kitchen_walls.size()
	report["kitchen_walls_tiled"] = kitchen_walls.filter(func(n): return n.get_surface_override_material(0) != null and n.get_surface_override_material(0).resource_path == "res://materials/quarry.tres").size()
	var roofs := building.find_children("*", "MeshInstance3D", true, false).filter(func(n): return str(n.get_parent().name) == "Roof")
	report["roof_nodes"] = roofs.size()
	report["roof_nodes_with_material"] = roofs.filter(func(n): return n.material_override != null and n.material_override.resource_path == "res://materials/door.tres").size()
	var roof_parts := roofs.filter(func(n): return n.get_meta("building_part", "") == "roof")
	report["roof_parts"] = roof_parts.size()
	report["roofs_in_group"] = roof_parts.filter(func(n): return n.is_in_group("roofs") and n.is_in_group("weather")).size()
	report["ridges_in_group"] = roofs.filter(func(n): return n.get_meta("building_part", "") == "ridge" and n.is_in_group("roofs")).size()
	var windows := building.find_children("Window_*_Collision", "CollisionShape3D", true, false)
	report["windows"] = windows.size()
	report["windows_breakable_and_exported_group"] = windows.filter(func(n): return n.is_in_group("breakable") and n.get_groups().size() >= 2).size()
	diner.free()
	print("GAME_LAYER " + JSON.stringify(report))
	building.free()
	quit(0)
`);
  const result=spawnSync(process.env.GODOT_BIN,['--headless','--path',path.join(temp,'project'),'--script','check.gd'],{encoding:'utf8',timeout:300000});
  const line=(result.stdout||'').split('\n').find(l=>l.startsWith('GAME_LAYER '));
  assert.ok(line,result.stdout+result.stderr);
  // Exit-time leak notices from the headless dummy renderer are not load errors.
  const errors=(result.stdout+result.stderr).split('\n').filter(l=>/ERROR/.test(l)&&!/leaked at exit|in use at exit|at exit in PagedAllocator/.test(l));
  assert.deepEqual(errors,[],'Godot loads the game layer without errors');
  const report=JSON.parse(line.slice('GAME_LAYER '.length));
  assert.equal(report.building_script,true,'building root script attached');
  assert.equal(report.outside_layers,2);assert.equal(report.outside_material,'res://materials/siding.tres');
  assert.equal(report.side_layers,4);assert.equal(report.side_material_empty,true,'unmapped surfaces keep empty slots');
  assert.ok(report.doors_with_script>0);assert.equal(report.doors_with_child,report.doors_with_script,'every door gets the extra child');
  assert.equal(report.door_layers,6);
  assert.equal(report.kitchen_floor,'res://materials/quarry.tres','per-room material via nodeMaterials');assert.equal(report.dining_floor_empty,true);
  assert.ok(report.kitchen_walls>=1);assert.equal(report.kitchen_walls_tiled,report.kitchen_walls,'kitchen wall faces take their own finish');
  assert.ok(report.roof_nodes>=4);assert.equal(report.roof_nodes_with_material,report.roof_nodes,'whole-node rules reach every roof part, including plain boxes');
  assert.ok(report.roof_parts>0);assert.equal(report.roofs_in_group,report.roof_parts,'groups rules add Godot groups by part');assert.equal(report.ridges_in_group,0,'other parts are untouched');
  assert.ok(report.windows>0);assert.equal(report.windows_breakable_and_exported_group,report.windows,'groups rules by path keep the exported groups');
  console.log(`PASS game layer in Godot: materials by surface, render layers, groups, building/door scripts and door children on ${report.doors_with_script} doors (its unreal block is ignored by the Godot export)`);
  {
    // NOBODY CAME: walls on layer 2 and floors on layer 1, checked with physics rays;
    // single and double doors get their own child scene through door filters.
    write('scenes/parts.tscn','[gd_scene format=3]\n\n[node name="Parts" type="Node3D"]\nmetadata/kind = "single"\n');
    write('scenes/parts_double.tscn','[gd_scene format=3]\n\n[node name="Parts" type="Node3D"]\nmetadata/kind = "double"\n');
    fs.writeFileSync(path.join(temp,'collision.layer.json'),JSON.stringify({...collisionLayerSpec,doorChildren:[{name:'Parts',scene:'res://scenes/parts_double.tscn',door:{leaves:2}},{name:'Parts',scene:'res://scenes/parts.tscn'}]}));
    fs.writeFileSync(path.join(temp,'house.edit.json'),JSON.stringify({version:1,operations:nobodyCameRecipe}));
    run(['new','--ops',path.join(temp,'house.edit.json'),'--out',path.join(temp,'house.json')]);
    run(['export',path.join(temp,'house.json'),'--out',path.join(temp,'project','house'),'--game-layer',path.join(temp,'collision.layer.json')]);
    const houseScene=fs.readdirSync(path.join(temp,'project','house')).find(n=>n.endsWith('.tscn'));
    write('collision_check.gd',`extends SceneTree
func _initialize() -> void:
	_run.call_deferred()
func _hit(space: PhysicsDirectSpaceState3D, from: Vector3, to: Vector3, mask: int) -> String:
	var query := PhysicsRayQueryParameters3D.create(from, to, mask)
	var hit := space.intersect_ray(query)
	return str(hit.collider.name) if hit else ""
func _run() -> void:
	var house: Node3D = (load("res://house/${houseScene}") as PackedScene).instantiate()
	root.add_child(house)
	await physics_frame
	await physics_frame
	var space := house.get_world_3d().direct_space_state
	var report := {}
	# Down onto the floor and across the east wall (x = 5), with each mask.
	report["floor_mask1"] = _hit(space, Vector3(3, 1, -2), Vector3(3, -1, -2), 1)
	report["floor_mask2"] = _hit(space, Vector3(3, 1, -2), Vector3(3, -1, -2), 2)
	report["wall_mask2"] = _hit(space, Vector3(3, 1, 0), Vector3(7, 1, 0), 2)
	report["wall_mask1"] = _hit(space, Vector3(3, 1, 0), Vector3(7, 1, 0), 1)
	report["partition_mask2"] = _hit(space, Vector3(3, 1, -2), Vector3(-1, 1, -2), 2)
	var ramp: StaticBody3D = house.find_children("WalkableRamp", "StaticBody3D", true, false)[0]
	report["ramp_layer"] = ramp.collision_layer
	var moved := {}
	for shape in house.find_children("*", "CollisionShape3D", true, false):
		if str(shape.get_parent().name).begins_with("Collision_Layer"):
			moved[str(shape.get_meta("building_part", "(none)"))] = true
	report["moved_parts"] = moved.keys()
	var parts := house.find_children("Parts", "Node3D", true, false)
	report["parts"] = parts.map(func(n): return str(n.get_meta("kind")) + ":" + str(n.get_parent().get_meta("door_leaves")))
	print("COLLISION_LAYER " + JSON.stringify(report))
	house.queue_free()
	quit(0)
`);
    const r=spawnSync(process.env.GODOT_BIN,['--headless','--path',path.join(temp,'project'),'--script','collision_check.gd'],{encoding:'utf8',timeout:300000});
    const out=(r.stdout||'').split('\n').find(l=>l.startsWith('COLLISION_LAYER '));assert.ok(out,r.stdout+r.stderr);
    const errors=(r.stdout+r.stderr).split('\n').filter(l=>/ERROR/.test(l)&&!/leaked at exit|in use at exit|at exit in PagedAllocator/.test(l));assert.deepEqual(errors,[]);
    const c=JSON.parse(out.slice('COLLISION_LAYER '.length));
    assert.equal(c.floor_mask1,'Collision_Layer1','the floor is on layer 1');assert.equal(c.floor_mask2,'','a layer-2 ray passes through the floor');
    assert.equal(c.wall_mask2,'Collision_Layer2','walls are on layer 2');assert.equal(c.wall_mask1,'','a layer-1 ray passes through the walls');
    assert.equal(c.partition_mask2,'Collision_Layer2','partitions too');assert.equal(c.ramp_layer,8);
    assert.ok(c.moved_parts.length&&!c.moved_parts.includes('(none)')&&c.moved_parts.includes('floor')&&c.moved_parts.includes('exterior_wall'),'every moved shape carries building_part: '+c.moved_parts);
    assert.deepEqual(c.parts.sort(),['double:2','single:1'],'each door gets the child scene for its leaf count');
    console.log('PASS game layer collision in Godot: physics rays hit walls only on layer 2 and floors only on layer 1; stair ramp on layer 8; single and double doors get their own child; moved shapes keep building_part');
  }
}finally{fs.rmSync(temp,{recursive:true,force:true});}
