extends SceneTree

# godot-check --walk: a character follows each building's walk plan
# (src/walk-plan.js) in the exported scene. Stairs are walked by a plain
# CharacterBody3D with a capsule (slope limit and safe margin from the plan).
# It climbs no steps, so any edge it catches on stops it. At doors and platform
# steps, whose treads are boxes, the walker also steps up: its capsule starts at
# step height and rays carry it, as a step-climbing controller does.
# Door leaves are left out (a game opens them); every other layer blocks.
const ALL: int = 0xFFFFFFFF
const LEAVES: Array[String] = ["Hinge", "Hinge2", "Slide", "Slide2", "Panel", "Curtain"]
var walker: Dictionary
var scene: Node3D

class Walk:
	var body: CharacterBody3D
	var path: Array[Vector2] = []
	var target: int = 1
	var stalled: int = 0
	var frames: int = 0
	var limit: int = 0
	var start_y: float
	var end_y: float
	var steps: bool
	var pads: Array[StaticBody3D] = []
	var blocker: String = ""
	var done: bool = false
	var fell: bool = false

func _initialize() -> void:
	call_deferred("run")

func shape_name(collider: Object, shape_index: int) -> String:
	var body: CollisionObject3D = collider as CollisionObject3D
	if body == null or not scene.is_ancestor_of(body):
		return ""
	var shape: Object = body.shape_owner_get_owner(body.shape_find_owner(shape_index)) if shape_index >= 0 else null
	return str(scene.get_path_to(shape as Node if shape is Node else body))

func start_walk(item: Dictionary) -> Walk:
	var walk: Walk = Walk.new()
	walk.start_y = item.startY
	walk.end_y = item.endY
	walk.steps = item.step
	var length: float = 0.0
	for point: Array in item.path:
		walk.path.append(Vector2(point[0], point[1]))
		if walk.path.size() > 1:
			length += walk.path[-1].distance_to(walk.path[-2])
	walk.limit = int(length / float(walker.speed) * 60.0 * 4.0) + 240
	for pad: Dictionary in item.pads:
		var ground: StaticBody3D = StaticBody3D.new()
		var ground_shape: CollisionShape3D = CollisionShape3D.new()
		var box: BoxShape3D = BoxShape3D.new()
		box.size = Vector3(pad.width, 0.3, pad.length)
		ground_shape.shape = box
		ground.add_child(ground_shape)
		var ahead: Vector3 = Vector3(pad.dir[0], 0, pad.dir[1])
		ground.transform = Transform3D(Basis(Vector3.UP.cross(ahead), Vector3.UP, ahead), Vector3(pad.x, float(pad.y) - 0.15, pad.z) + ahead * float(pad.length) / 2.0)
		root.add_child(ground)
		walk.pads.append(ground)
	var body: CharacterBody3D = CharacterBody3D.new()
	var shape: CollisionShape3D = CollisionShape3D.new()
	var capsule: CapsuleShape3D = CapsuleShape3D.new()
	var lift: float = float(walker.step) if walk.steps else 0.0
	capsule.radius = walker.radius
	capsule.height = maxf(float(walker.height) - lift, capsule.radius * 2.0)
	shape.shape = capsule
	shape.position.y = float(walker.height) - capsule.height / 2.0
	body.add_child(shape)
	body.collision_layer = 0
	body.collision_mask = ALL
	body.safe_margin = walker.margin
	body.floor_max_angle = deg_to_rad(float(walker.slope))
	body.floor_snap_length = 0.3
	if walk.steps:
		body.motion_mode = CharacterBody3D.MOTION_MODE_FLOATING
	body.position = Vector3(walk.path[0].x, walk.start_y + (0.0 if walk.steps else 0.03), walk.path[0].y)
	root.add_child(body)
	walk.body = body
	return walk

# The highest ground under the middle of the walker, within a step up or down.
func ground_under(walk: Walk) -> float:
	var best: float = -INF
	var space: PhysicsDirectSpaceState3D = scene.get_world_3d().direct_space_state
	for offset: Vector3 in [Vector3.ZERO, Vector3(0.08, 0, 0), Vector3(-0.08, 0, 0), Vector3(0, 0, 0.08), Vector3(0, 0, -0.08)]:
		var at: Vector3 = walk.body.position + offset
		var reach: float = float(walker.step) + 0.02
		var hit: Dictionary = space.intersect_ray(PhysicsRayQueryParameters3D.create(at + Vector3.UP * reach, at + Vector3.DOWN * reach, ALL))
		if not hit.is_empty():
			best = maxf(best, (hit.position as Vector3).y)
	return best

func step(walk: Walk, delta: float) -> void:
	walk.frames += 1
	var body: CharacterBody3D = walk.body
	var to: Vector2 = walk.path[walk.target] - Vector2(body.position.x, body.position.z)
	if to.length() < 0.06:
		walk.target += 1
		if walk.target >= walk.path.size():
			walk.done = true
		return
	var heading: Vector2 = to.normalized() * minf(float(walker.speed), to.length() / delta)
	var before: Vector3 = body.position
	if walk.steps:
		body.velocity = Vector3(heading.x, 0, heading.y)
		body.move_and_slide()
		var ground: float = ground_under(walk)
		if ground == -INF:
			walk.fell = true
			walk.done = true
			return
		# Its feet stay on the ground: where the headroom does not allow that, it stays put.
		var hit: KinematicCollision3D = body.move_and_collide(Vector3(0, ground - body.position.y, 0))
		if hit != null and body.position.y < ground - 0.03:
			walk.blocker = shape_name(hit.get_collider(), hit.get_collider_shape_index())
			body.position = before
	else:
		body.velocity = Vector3(heading.x, -1.0 if body.is_on_floor() else body.velocity.y - 9.8 * delta, heading.y)
		body.move_and_slide()
	# What stopped it: the contact facing the walker most.
	var against: float = -0.2
	var ahead: Vector3 = Vector3(heading.x, 0, heading.y).normalized()
	for index: int in body.get_slide_collision_count():
		var contact: KinematicCollision3D = body.get_slide_collision(index)
		if contact.get_normal().dot(ahead) < against:
			against = contact.get_normal().dot(ahead)
			walk.blocker = shape_name(contact.get_collider(), contact.get_collider_shape_index())
	walk.stalled = walk.stalled + 1 if body.position.distance_to(before) < 0.002 else 0
	if body.position.y < minf(walk.start_y, walk.end_y) - 0.5:
		walk.fell = true
	walk.done = walk.fell or walk.stalled >= 60 or walk.frames > walk.limit

func probe(plan: Dictionary, result: Dictionary) -> void:
	var space: PhysicsDirectSpaceState3D = scene.get_world_3d().direct_space_state
	for index: int in (plan.probes as Array).size():
		var place: Array = plan.probes[index]
		var at: Vector3 = Vector3(place[0], place[1], place[2])
		var floor_hit: Dictionary = space.intersect_ray(PhysicsRayQueryParameters3D.create(at + Vector3.UP * 0.4, at + Vector3.DOWN * 0.06, ALL))
		if floor_hit.is_empty(): # a ray can slip between two floor pieces that touch; no walker can
			var beside: Vector3 = at + Vector3(0.02, 0, 0.02)
			floor_hit = space.intersect_ray(PhysicsRayQueryParameters3D.create(beside + Vector3.UP * 0.4, beside + Vector3.DOWN * 0.06, ALL))
		if floor_hit.is_empty():
			result.missing.append(index)
			continue
		# Headroom over the middle of the walker; standing against a post or a wall is no fault.
		var above: Dictionary = space.intersect_ray(PhysicsRayQueryParameters3D.create(at + Vector3.UP * 0.05, at + Vector3.UP * float(walker.height), ALL))
		if not above.is_empty():
			result.low.append([index, (above.position as Vector3).y - at.y, shape_name(above.collider, above.shape)])

func run() -> void:
	var plans: Array = JSON.parse_string(FileAccess.get_file_as_string("res://walks.json"))
	for plan: Dictionary in plans:
		walker = plan.walker
		scene = (load(plan.scene) as PackedScene).instantiate() as Node3D
		root.add_child(scene)
		for node: Node in scene.find_children("*", "AnimatableBody3D", true, false):
			if str(node.get_parent().name) in LEAVES:
				for shape: Node in node.find_children("*", "CollisionShape3D", true, false):
					(shape as CollisionShape3D).disabled = true
		await physics_frame
		await physics_frame
		var result: Dictionary = {"walks": [], "missing": [], "low": []}
		probe(plan, result)
		var walks: Array[Walk] = []
		for item: Dictionary in plan.walks:
			walks.append(start_walk(item))
		# Each walk stands on its own pads only.
		for walk: Walk in walks:
			for other: Walk in walks:
				for ground: StaticBody3D in other.pads:
					if other != walk:
						walk.body.add_collision_exception_with(ground)
		await physics_frame
		await physics_frame
		var moving: bool = true
		while moving:
			await physics_frame
			moving = false
			for walk: Walk in walks:
				if not walk.done:
					step(walk, 1.0 / 60.0)
					moving = true
		for walk: Walk in walks:
			var at: Vector3 = walk.body.position
			var ok: bool = not walk.fell and walk.target >= walk.path.size() and absf(at.y - walk.end_y) < 0.1 + walk.body.safe_margin
			result.walks.append({"ok": ok, "at": [at.x, at.y, at.z], "fell": walk.fell, "blocker": walk.blocker})
			for ground: StaticBody3D in walk.pads:
				ground.free()
			walk.body.free()
		print("WALK_RESULT ", JSON.stringify(result))
		scene.free()
	quit(0)
