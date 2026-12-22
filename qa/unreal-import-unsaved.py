# unreal-engine-tests.mjs: runs building_studio_import.py with --no-save, then
# writes its result and the actors tagged main_entrance to the report file.
import importlib.util, json, os, sys, unreal
sys.dont_write_bytecode = True  # no __pycache__ beside the tool's own files
here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("building_studio_import", os.path.join(here, "..", "unreal", "building_studio_import.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
env = os.environ
report = env["BUILDING_UNREAL_REPORT"]
module.main(["--glb", env["BUILDING_UNREAL_GLB"], "--content", env["BUILDING_UNREAL_CONTENT"], "--level", env["BUILDING_UNREAL_LEVEL"], "--no-save", "--report", report])
with open(report) as fh:
    result = json.load(fh)
actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors()
result["main_entrance"] = sorted(a.get_actor_label() for a in actors if "main_entrance" in [str(t) for t in a.tags])
with open(report, "w") as fh:
    json.dump(result, fh)
