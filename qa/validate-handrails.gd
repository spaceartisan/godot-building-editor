extends SceneTree
# Shoves a capsule sideways off stairs. cases.json: [{name, scene, at:[x,y,z],
# push:[x,z], railed}]. With a handrail it must stay up; without one it must
# fall, which proves that the shove is a real one.
var cases: Array
var index := -1
var body: CharacterBody3D
var scene: Node3D
var ticks := 0
var failures := 0

func _initialize() -> void:
	cases = JSON.parse_string(FileAccess.get_file_as_string("res://cases.json"))
	next()

func next() -> void:
	if scene != null:
		scene.free()
		body.free()
	index += 1
	ticks = 0
	if index >= cases.size():
		print("HANDRAILS: %d shoves; %d failures" % [cases.size(), failures])
		quit(1 if failures > 0 else 0)
		return
	var c: Dictionary = cases[index]
	scene = load(c.scene).instantiate()
	root.add_child(scene)
	body = CharacterBody3D.new()
	var shape := CollisionShape3D.new()
	var capsule := CapsuleShape3D.new()
	capsule.radius = 0.3
	capsule.height = 1.8
	shape.shape = capsule
	shape.position.y = 0.9
	body.add_child(shape)
	root.add_child(body)
	body.position = Vector3(c.at[0], c.at[1] + 0.1, c.at[2])

func _physics_process(_delta: float) -> bool:
	if index >= cases.size():
		return true
	ticks += 1
	var c: Dictionary = cases[index]
	var fall := body.velocity.y - 0.3
	var speed := 4.0 if ticks > 20 else 0.0
	body.velocity = Vector3(c.push[0] * speed, 0.0 if body.is_on_floor() else fall, c.push[1] * speed)
	body.move_and_slide()
	if ticks >= 110:
		var held: bool = body.position.y > c.at[1] - 0.45
		if held != bool(c.railed):
			failures += 1
			printerr("%s: %s at %s" % [c.name, "held" if held else "fell", body.position])
		next()
	return false
