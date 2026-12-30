# unreal-check --walk: the Unreal counterpart of godot-check --walk.
# unreal-check.mjs copies this file into a disposable project as
# Content/Python/init_unreal.py and starts the editor without rendering; it does
# nothing unless BUILDING_UNREAL_WALK_JOB is set. It imports every .glb into one
# level, side by side, runs building_studio_setup.py, places an engine Character
# for each walk of the buildings' plans (src/walk-plan.js), starts Play In
# Editor and moves the characters along their paths with movement input: the
# real CharacterMovementComponent with its default 45 cm step height, on the
# imported simple collision. Door leaves are left out (a game opens them).
# Plans use Godot/glTF space (metres, Y up). Writes a JSON report and quits.
import importlib.util, json, math, os, re, sys, traceback
import unreal
sys.dont_write_bytecode = True  # no __pycache__ beside the tool's own files

JOB_FILE = os.environ.get("BUILDING_UNREAL_WALK_JOB")
LEAVES = re.compile(r"^(Hinge2?|Slide2?|Panel|Curtain)$")

# Unreal can run startup scripts twice; register the test only once per editor.
if JOB_FILE and not getattr(unreal, "_building_walk_registered", False):
    unreal._building_walk_registered = True
    job = json.load(open(JOB_FILE))
    spec = importlib.util.spec_from_file_location("building_studio_setup", job["setup"])
    bs = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(bs)
    actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    levels = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    state = {"phase": "load", "next": 30, "tick": 0, "walks": []}
    results = []

    def to_unreal(plan, x, y, z):
        return unreal.Vector(x * 100.0 + plan["offset"], z * 100.0, y * 100.0)

    def from_unreal(plan, v):
        return [(v.x - plan["offset"]) / 100.0, v.z / 100.0, v.y / 100.0]

    def subtree(actor):
        out, stack = [], [actor]
        while stack:
            a = stack.pop()
            out.append(a)
            stack.extend(a.get_attached_actors())
        return out

    def load_buildings():
        for actor in actors.get_all_level_actors():
            if not isinstance(actor, unreal.WorldSettings) and (actor.get_components_by_class(unreal.PrimitiveComponent) or actor.get_components_by_class(unreal.LightComponentBase)):
                actors.destroy_actor(actor)
        cube = unreal.EditorAssetLibrary.load_asset("/Engine/BasicShapes/Cube")
        for index, plan in enumerate(job["buildings"]):
            before = set(actors.get_all_level_actors())
            params = unreal.ImportAssetParameters()
            params.is_automated = True
            if not unreal.InterchangeManager.get_interchange_manager_scripted().import_scene("/Game/BuildingWalk/%d" % index, unreal.InterchangeManager.create_source_data(plan["glb"]), params):
                raise RuntimeError("Interchange import failed: %s" % plan["glb"])
            nodes = bs.glb_nodes(bs.read_glb(plan["glb"]))
            roots = [a for a in actors.get_all_level_actors() if a not in before and a.get_actor_label() == nodes[0]["label"]]
            if not roots:
                raise RuntimeError("No %s actor after import" % nodes[0]["label"])
            bs.setup(plan["glb"], roots[0])
            by_label = bs.actors_under(roots[0])
            for node in nodes:
                if node["kind"] == "door" and LEAVES.match(node["godot"]) and node["label"] in by_label:
                    for leaf in subtree(by_label[node["label"]]):
                        leaf.set_actor_enable_collision(False)
            home = roots[0].get_actor_location()
            for actor in subtree(roots[0]):  # a static actor moves with its root in the editor
                actor.modify()
            roots[0].set_actor_location(unreal.Vector(home.x + plan["offset"], home.y, home.z), False, False)
            walker = plan["walker"]
            for number, walk in enumerate(plan["walks"]):
                pads = []
                for k, pad in enumerate(walk["pads"]):
                    middle = pad["length"] / 2.0
                    at = to_unreal(plan, pad["x"] + pad["dir"][0] * middle, pad["y"] - 0.15, pad["z"] + pad["dir"][1] * middle)
                    ground = actors.spawn_actor_from_object(cube, at, unreal.Rotator(roll=0, pitch=0, yaw=math.degrees(math.atan2(pad["dir"][1], pad["dir"][0]))))
                    ground.set_actor_scale3d(unreal.Vector(pad["length"], pad["width"], 0.3))
                    ground.tags = ["walk_%d_%d_pad" % (index, number)]
                start = walk["path"][0]
                half = walker["height"] * 50.0
                spot = to_unreal(plan, start[0], walk["startY"], start[1])
                body = actors.spawn_actor_from_class(unreal.Character, unreal.Vector(spot.x, spot.y, spot.z + half + 3.0))
                body.tags = ["walk_%d_%d" % (index, number)]
                capsule = body.get_component_by_class(unreal.CapsuleComponent)
                capsule.set_capsule_size(walker["radius"] * 100.0, half)
                # Characters pass through each other; the building stops them.
                capsule.set_collision_response_to_channel(unreal.CollisionChannel.ECC_PAWN, unreal.CollisionResponseType.ECR_IGNORE)
                move = body.get_component_by_class(unreal.CharacterMovementComponent)
                move.set_editor_property("run_physics_with_no_controller", True)
                move.set_editor_property("max_walk_speed", walker["speed"] * 100.0)
                move.set_walkable_floor_angle(walker["slope"])

    def play_world():
        return unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_game_world()

    def label(actor):
        return actor.get_actor_label() if actor else ""

    def trace(world, start, end, ignore):
        result = unreal.SystemLibrary.line_trace_single(world, start, end, unreal.TraceTypeQuery.TRACE_TYPE_QUERY1, False, ignore, unreal.DrawDebugTrace.NONE, True)
        if result is None:
            return None, None
        hit = result.to_tuple()
        return (hit[4], hit[9]) if hit[0] else (None, None)

    def begin(world):
        found = {}
        for actor in unreal.GameplayStatics.get_all_actors_of_class(world, unreal.Actor):
            for tag in actor.tags:
                if str(tag).startswith("walk_"):
                    found.setdefault(str(tag), []).append(actor)
        grounds = {tag[:-4]: list_ for tag, list_ in found.items() if tag.endswith("_pad")}
        helpers = [a for list_ in found.values() for a in list_]
        for index, plan in enumerate(job["buildings"]):
            result = {"walks": [], "missing": [], "low": []}
            results.append(result)
            for i, (x, y, z, _) in enumerate(plan["probes"]):
                at, who = trace(world, to_unreal(plan, x, y + 0.4, z), to_unreal(plan, x, y - 0.06, z), helpers)
                if at is None:  # a ray can slip between two floor pieces that touch; no walker can
                    at, who = trace(world, to_unreal(plan, x + 0.02, y + 0.4, z + 0.02), to_unreal(plan, x + 0.02, y - 0.06, z + 0.02), helpers)
                if at is None:
                    result["missing"].append(i)
                    continue
                at, who = trace(world, to_unreal(plan, x, y + 0.05, z), to_unreal(plan, x, y + plan["walker"]["height"], z), helpers)
                if at is not None:
                    result["low"].append([i, at.z / 100.0 - y, label(who)])
            for number, walk in enumerate(plan["walks"]):
                tag = "walk_%d_%d" % (index, number)
                if tag not in found:
                    raise RuntimeError("No character for %s" % tag)
                body = found[tag][0]
                capsule = body.get_component_by_class(unreal.CapsuleComponent)
                for other, list_ in grounds.items():
                    if other != tag:
                        for ground in list_:
                            capsule.ignore_actor_when_moving(ground, True)
                length = sum(math.dist(a, b) for a, b in zip(walk["path"], walk["path"][1:]))
                item = {"plan": plan, "walk": walk, "body": body, "capsule": capsule, "target": 1, "stalled": 0, "frames": 0, "last": None, "wait": 15, "helpers": helpers,
                        "limit": length / plan["walker"]["speed"] * 60 * 4 + 240, "out": {"ok": False, "at": [0, 0, 0], "fell": False, "blocker": ""}, "done": False}
                result["walks"].append(item["out"])
                state["walks"].append(item)

    def finish(item, world):
        plan, walk, body = item["plan"], item["walk"], item["body"]
        half = plan["walker"]["height"] / 2.0
        at = from_unreal(plan, body.get_actor_location())
        at[1] -= half
        out = item["out"]
        out["at"] = [round(v, 3) for v in at]
        # A character floats about 2 cm above its floor.
        out["ok"] = item["target"] >= len(walk["path"]) and abs(at[1] - walk["endY"]) < 0.13
        if not out["ok"] and not out["fell"]:
            goal = walk["path"][min(item["target"], len(walk["path"]) - 1)]
            heading = unreal.Vector(goal[0] - at[0], goal[1] - at[2], 0)
            size = max(1e-6, math.hypot(heading.x, heading.y))
            here = body.get_actor_location()
            ahead = unreal.Vector(here.x + heading.x / size * 20, here.y + heading.y / size * 20, here.z)
            hit = unreal.SystemLibrary.capsule_trace_single(world, here, ahead, plan["walker"]["radius"] * 100.0, half * 100.0, unreal.TraceTypeQuery.TRACE_TYPE_QUERY1, False, item["helpers"], unreal.DrawDebugTrace.NONE, True)
            if hit is not None:
                out["blocker"] = label(hit.to_tuple()[9])
        item["done"] = True

    def advance(item, world):
        plan, walk, body = item["plan"], item["walk"], item["body"]
        if item["wait"] > 0:  # settle on the floor first
            item["wait"] -= 1
            return
        item["frames"] += 1
        here = body.get_actor_location()
        at = from_unreal(plan, here)
        goal = walk["path"][item["target"]]
        dx, dz = goal[0] - at[0], goal[1] - at[2]
        distance = math.hypot(dx, dz)
        if distance < 0.12:
            item["target"] += 1
            if item["target"] >= len(walk["path"]):
                finish(item, world)
            return
        # Slow down near a point, so that it is not overshot.
        body.add_movement_input(unreal.Vector(dx / distance, dz / distance, 0), min(1.0, max(0.25, distance / 0.4)), True)
        if at[1] - plan["walker"]["height"] / 2.0 < min(walk["startY"], walk["endY"]) - 0.5:
            item["out"]["fell"] = True
            finish(item, world)
            return
        last = item["last"]
        item["stalled"] = item["stalled"] + 1 if last is not None and (here - last).length() < 0.2 else 0
        item["last"] = here
        if item["stalled"] >= 60 or item["frames"] > item["limit"]:
            finish(item, world)

    def close(error=None):
        with open(job["report"], "w") as fh:
            json.dump({"engine": unreal.SystemLibrary.get_engine_version(), "error": error, "results": results}, fh)
        unreal.unregister_slate_post_tick_callback(handle)
        unreal.SystemLibrary.quit_editor()

    def tick(dt):
        # At most one step per engine frame (the callback can fire twice).
        frame = unreal.SystemLibrary.get_frame_count()
        if frame == state.get("frame"):
            return
        state["frame"] = frame
        state["tick"] += 1
        if state["tick"] < state["next"]:
            return
        try:
            if state["phase"] == "load":
                load_buildings()
                levels.editor_request_begin_play()
                state["phase"], state["next"], state["deadline"] = "start", state["tick"] + 10, state["tick"] + 3600
            elif state["phase"] == "start":
                world = play_world()
                if world is not None:
                    begin(world)
                    state["phase"] = "walk"
                elif state["tick"] > state["deadline"]:
                    raise RuntimeError("Play In Editor did not start")
            elif state["phase"] == "walk":
                world = play_world()
                if world is None:
                    raise RuntimeError("Play In Editor stopped early")
                moving = [item for item in state["walks"] if not item["done"]]
                for item in moving:
                    advance(item, world)
                if not moving:
                    levels.editor_request_end_play()
                    state["phase"], state["next"] = "end", state["tick"] + 10
            else:
                close()
        except Exception:
            unreal.log_error("Building walk failed: %s" % traceback.format_exc())
            close(traceback.format_exc().strip().splitlines()[-1])

    handle = unreal.register_slate_post_tick_callback(tick)
