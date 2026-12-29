extends SceneTree

# A capsule walks up and back down every turning stair along the plan's walking
# line, past the exported guards; ladders are probed at both climb markers.
var failures: int = 0
var walks: int = 0
var ladders: int = 0

func _initialize() -> void:
	call_deferred("run_checks")

func check(condition: bool, message: String) -> void:
	if not condition:
		failures += 1
		push_error(message)

# One walker: its building's offset, the path it follows and how far it got.
class Walk:
	var body: CharacterBody3D
	var path: Array
	var target: int = 1
	var stalled: int = 0
	var end_y: float
	var item: String
	var speed: float

func start_walk(offset: Vector3, path: Array, start_y: float, end_y: float, item: String, margin: float, speed: float) -> Walk:
	walks += 1
	var walk: Walk = Walk.new()
	walk.body = CharacterBody3D.new()
	var shape: CollisionShape3D = CollisionShape3D.new()
	var capsule: CapsuleShape3D = CapsuleShape3D.new()
	capsule.radius = 0.3
	capsule.height = 1.7
	shape.shape = capsule
	shape.position.y = 0.85
	walk.body.add_child(shape)
	# Walkers pass through each other: only the building (layer 1) stops them.
	walk.body.collision_layer = 0
	walk.body.collision_mask = 1
	# floor_max_angle stays at Godot's default, 45 degrees.
	walk.body.floor_snap_length = 0.3
	walk.body.safe_margin = margin
	walk.speed = speed
	for point: Array in path:
		walk.path.append(Vector2(point[0] + offset.x, point[1] + offset.z))
	walk.end_y = end_y
	walk.item = item
	var first: Vector2 = walk.path[0]
	walk.body.position = Vector3(first.x, start_y + 0.05, first.y)
	root.add_child(walk.body)
	return walk

# True while it still has somewhere to go.
func step(walk: Walk, delta: float) -> bool:
	if walk.target >= walk.path.size() or walk.stalled >= 120:
		return false
	var goal: Vector2 = walk.path[walk.target]
	var to: Vector2 = goal - Vector2(walk.body.position.x, walk.body.position.z)
	if to.length() < 0.06:
		walk.target += 1
		return true
	var heading: Vector2 = to.normalized() * minf(walk.speed, to.length() / delta)
	var before: Vector3 = walk.body.position
	walk.body.velocity = Vector3(heading.x, -1.0 if walk.body.is_on_floor() else walk.body.velocity.y - 9.8 * delta, heading.y)
	walk.body.move_and_slide()
	walk.stalled = walk.stalled + 1 if walk.body.position.distance_to(before) < 0.002 else 0
	return true

func run_checks() -> void:
	var cases: Array = JSON.parse_string(FileAccess.get_file_as_string("res://cases.json"))
	var loaded: Array[Node3D] = []
	for item: Dictionary in cases:
		var packed: PackedScene = load(item.scene)
		check(packed != null, "Cannot load " + item.name)
		if packed == null:
			quit(1)
			return
		var instance: Node3D = packed.instantiate()
		# Every building stands in the same world, so all walks run at once.
		var offset: Vector3 = Vector3(40.0 * loaded.size(), 0, 0)
		instance.position = offset
		root.add_child(instance)
		loaded.append(instance)
	await physics_frame
	await physics_frame
	var running: Array[Walk] = []
	for index: int in loaded.size():
		var item: Dictionary = cases[index]
		var instance: Node3D = loaded[index]
		if item.ladder:
			ladders += 1
			var ladder: Node3D = instance.find_child("Ladder_*", true, false) as Node3D
			check(ladder != null, item.name + ": no ladder node")
			if ladder != null:
				check(absf(float(ladder.get_meta("climb_height")) - float(item.rise)) < 0.001, item.name + ": climb height")
				var space: PhysicsDirectSpaceState3D = instance.get_world_3d().direct_space_state
				for marker: String in ["ClimbBottom", "ClimbTop"]:
					var at: Vector3 = (ladder.get_node(marker) as Node3D).global_position
					var hit: Dictionary = space.intersect_ray(PhysicsRayQueryParameters3D.create(at + Vector3(0, 0.5, 0), at - Vector3(0, 0.3, 0), 1))
					check(not hit.is_empty() and absf((hit.position as Vector3).y - at.y) < 0.06, item.name + ": no floor at " + marker)
				# Straight up from the foot the hatch is open; the rungs block a body.
				var foot: Vector3 = (ladder.get_node("ClimbBottom") as Node3D).global_position
				var up: Dictionary = space.intersect_ray(PhysicsRayQueryParameters3D.create(foot + Vector3(0, 0.5, 0), foot + Vector3(0, float(item.rise) + 1.0, 0), 1))
				check(up.is_empty(), item.name + ": the hatch is blocked")
				var ahead: Dictionary = space.intersect_ray(PhysicsRayQueryParameters3D.create(foot + Vector3(0, 1, 0), foot + Vector3(0, 1, 0) + ladder.global_basis * Vector3(0, 0, -0.5), 1))
				check(not ahead.is_empty(), item.name + ": the ladder does not block")
		else:
			var path: Array = item.path
			var back: Array = path.duplicate()
			back.reverse()
			running.append(start_walk(instance.position, path, float(item.bottomY), float(item.topY), item.name + " up", float(item.margin), float(item.speed)))
			running.append(start_walk(instance.position, back, float(item.topY), float(item.bottomY), item.name + " down", float(item.margin), float(item.speed)))
	for frame: int in 3600:
		await physics_frame
		var moving: bool = false
		for walk: Walk in running:
			moving = step(walk, 1.0 / 60.0) or moving
		if not moving:
			break
	for walk: Walk in running:
		check(walk.target == walk.path.size(), walk.item + ": stopped at " + str(walk.body.position) + " before point " + str(walk.target))
		check(absf(walk.body.position.y - walk.end_y) < 0.06 + walk.body.safe_margin, walk.item + ": ended at height " + str(walk.body.position.y) + ", not " + str(walk.end_y))
	print("STAIR SHAPES: ", walks, " walks; ", ladders, " ladders; ", failures, " failures")
	quit(0 if failures == 0 else 1)
