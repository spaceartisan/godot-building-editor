# Building Studio CLI 1.5.0

> Start with the [README](README.md) (what the tool makes, and its **Scope**: what stays in Godot) and [LLM_GUIDE.md](LLM_GUIDE.md) (workflow, recipes and the export names table). This page is a reference for one part.

Version 1.2.3 rejects empty or whitespace-only preview numeric arguments with exit code 2 before loading the optional canvas backend. Explicit `--yaw 0` remains valid.

Version 1.2.2 fixes output-mode detection during argument errors: tokens after `--` are literal input names, including `--json`. For example, `test -- --json` produces a normal usage error on stderr; `test --json -- --json` produces the same exit-2 error as JSON on stdout. A real output option must precede `--`.

Version 1.2.1 accepts one leading UTF-8 BOM when parsing blueprint or transaction JSON. Source hashes and `package --include-json` retain the exact original bytes; saved edited JSON uses the existing normalized output format. Invalid JSON and future-schema rejection are unchanged.

Agent workflow: [LLM_GUIDE.md](LLM_GUIDE.md) explains capability discovery, scoped IDs, dry-run review, safe publication, diagnostics and evidence. It supplements the exact flags below and the operation definitions in [TRANSACTIONS.md](TRANSACTIONS.md).

Version 1.1 adds web diagnostic navigation. Some diagnostic JSON entries now include optional `targets` arrays with `type`, `id` and, for floor-owned entities, `floorId`. These are scoped references for inspection; they are not saved into blueprints or permission to edit. Existing diagnostic paths/messages/severity and CLI commands are unchanged. Checks without precise references may identify only a floor.

Version 1.0 completes the available-environment workflow audit: all 11 recipes, web reload/export parity, and fresh Godot resource checks. Start with [QUICKSTART.md](QUICKSTART.md) for the concise workflow and recipe-to-source index.

Version 0.33 adds `floor.add-top` and guarded `floor.remove-top` transactions, with explicit floor IDs, content/stair removal options and nullable before/after structural reports. See [TRANSACTIONS.md](TRANSACTIONS.md#top-floor-creation-and-removal-033) for executable recipes. Basement/middle insertion and reordering remain web operations.

Version 0.32 refines the web doorway dialog (draft undo/redo, independent copies and live frame preview). That pass left CLI commands and exported scene geometry unchanged.

Version 0.31 supports schema-10 shared doorway outlines in `openingShapes`, referenced by `shapeId` on a door. Validation, previews and TSCN export use the outline for wall cuts and matching single panels. `opening.add/update` accepts an existing shape ID; `shapeId: null` restores a rectangle. Define shapes in the web editor or JSON. Load `custom_doorways` from the catalog. Custom panels export a movable `Panel` node; movement scripts are authored in Godot. See README for frame and wall-profile limits.

Version 0.30 adds oblique Standard-to-shaped joins at 30° or more (the smaller angle between wall lines), on continuous or matching split hosts. The same fitting applies to web-authored and CLI-edited endpoints. Validation expands corner/opening/frame clearance for the angled profile sweep and checks both partition edges for collapse. Load `angled_partitions` from the example catalog. No new transaction fields are needed.

Version 0.29's split-host fitting remains supported. The paired host sections need matching physical offsets, thickness schedules and heights; their type IDs may differ. The `split_host_junctions` example remains available. Authored sections keep their own IDs; no automatic splitting is introduced.

Version 0.28's continuous-host fitting remains supported. JSON wall IDs and opening references remain authored; fitting and union happen in shared preview/export geometry. Validation checks angle, host height, opening/corner clearance and collapsed partitions. The `fitted_partitions` example remains available.

Version 0.27's concave roof and gable clipping remains in place. `inspect` includes `roofs.wallContacts` when wall types exist; trimming does not extend an authored roof footprint. See README for supported junctions and remaining limits.

Version 0.25 preserves and validates optional building-level `wallTypes: [{id,label,stations:[{height,offset,thickness}]}]`. `height` runs from 0 to 1; offset and horizontal thickness are metres. Walls optionally reference `wallTypeId` and `inwardSide` (`auto`, `left`, `right`). The web dialog authors these types; the CLI can validate, preview, export and package the resulting JSON. There are no dedicated wall-type transaction commands in this release. Existing transaction operations preserve these fields. See the README for profile/opening/junction limits.

Version 0.24 added support for `regions[].polygon`, an ordered array of `{x,z}` corners, together with matching `minX/maxX/minZ/maxZ` bounds. Load/validate/inspect/export preserve the shape. `region.add` and `region.update` transactions accept a polygon and derive its bounds; edit polygon vertices instead of rectangular bounds. Existing rectangular regions are unchanged. See [TRANSACTIONS.md](TRANSACTIONS.md).

Version 0.23 reads `roof.type: "hip"` for automatic hipped roofs. Angled closed wall outlines now determine automatic slab geometry and coverage measurements. `inspect` coverage cells retain their rectangular bounds and may additionally contain a `polygon` vertex array; use that array for their actual outline. The supplied round example is available through `examples`. Roof selection is exposed in the web builder; manual roofs are gable/shed/flat/hip rectangles, or flat/hip polygons (see TRANSACTIONS.md).

`platform.add` and `platform.remove` now complete the platform command set. Creation requires an explicit ID, floor ID and four bounds; defaults come from the shared constructor. `platformChanges` uses `before:null` for additions and `after:null` for removals. Its optional `independentReview` is a context inventory, not an attachment or misalignment claim, and does not itself block strict mode. Shared same-height platform-overlap warnings do block strict mode. See [TRANSACTIONS.md](TRANSACTIONS.md) for the west-deck recipes.

`platform.update` edits an existing porch/deck on its owning `floorId`. `inspect --entities` includes authored platforms; `inspection.floors[].platforms` adds dimensions, absolute top/bottom heights and, for railed `steps`, which sides have a rail. `inspection.floors[].floorCoverage` measures the automatic floor slab after cuts and overrides. Transactions expose final `platformChanges` and `floorCoverageChanges`, including combined floor/stair effects. Platform kind changes reset roof coverage unless the same operation explicitly supplies `covered`. See [TRANSACTIONS.md](TRANSACTIONS.md) for limits and the east-deck recipe.

`stair.add` creates a flight using an explicit ID, owning floor and required center/width/run/direction; add `"handrail": {}` to rail its flights and landings (`{"wallRail": true}` also puts rails on the walls beside them), and `stair.guard` to rail the opening above. `stair.remove` deletes only the selected flight. `stairChanges` uses `before:null` for additions and `after:null` for removals; ordinary updates retain both objects. Net-zero membership edits produce no stair difference. See [TRANSACTIONS.md](TRANSACTIONS.md) for recipes and multiple-stair warnings.

Every web editing capability has a transaction: markers (`marker.*`), Floor Footprints (`slab.*`), manual floors and ceilings (`manualFloor.*`, `manualCeiling.*`), floor stack edits (`floor.insert`, `floor.duplicate`, `floor.move`, `floor.remove`), selection moves (`group.move`) and door/window mesh settings (`building.update` `doorMesh`/`windowMesh`). `inspect --entities` lists markers, footprints (`slabs`) and manual surfaces with their IDs. See [TRANSACTIONS.md](TRANSACTIONS.md).

Wall types and doorway shapes are shared building-level definitions: `wallType.add/update/remove` and `openingShape.add/update/remove` match the web **Wall types** and **Doorway and window shapes** dialogs, and `wall.add/update` assign `wallTypeId` with `inwardSide` or `inwardToward: {x, z}`. `inspect --entities` lists `wallTypes`, `openingShapes`, per-floor `railings` and `lights`, and `profileInward`: each shaped wall's resolved inward plan direction. See [TRANSACTIONS.md](TRANSACTIONS.md).

`stair.update` edits existing stair definitions within their owning `floorId`, preserving the adjacent upper-floor connection. `inspect --entities` includes authored `stairs`, and `inspection.floors[].stairs` reports connected levels, slope, step dimensions and footprints (and a spiral's `postRadius`). A stair with a handrail also has `handrail`: its settings, `railedSides`, `skipped` (sides that `auto` left to a wall) `wallRails` (with `wallRail`) and `clearWidth` between the rails. `inspection.floors[].platforms` reports the same under `steps.handrail`. Edit results include `stairChanges` for final before/after reviews, including effects from combined floor edits. See [TRANSACTIONS.md](TRANSACTIONS.md) for accepted fields and limits.

`inspect --json` returns one object per input under `results`, with the summary in `inspection` (not `inspections`):

```json
{"command": "inspect", "ok": true, "results": [{"file": "shop.building.json", "ok": true, "inspection": {
  "name": "Shop", "counts": {"walls": 4, "doors": 2},
  "floors": [{"id": "floor_1", "index": 1, "elevation": 0.7, "wallHeight": 4.2, "floorThickness": 0.18, "wallTop": 4.9, "stairs": [], "platforms": []}],
  "entrances": [{"id": "front", "floorId": "floor_1", "label": "Shop door", "width": 1.6, "height": 2.2, "mainEntrance": true,
                 "threshold": {"x": 0, "y": 0.7, "z": 4.09}, "outwardNormal": {"x": 0, "y": 0, "z": 1}}],
  "lights": [{"id": "lamp", "floorId": "floor_1", "position": {"x": 1, "y": 3.1, "z": 0}, "energy": 2.35, "range": 8}]}}]}
```

So a floor's elevation is `results[0].inspection.floors[i].elevation`. Other fields are left out here; stop on a missing field rather than falling back to a default.

Transactions support `floor.update` for existing labels and elevation/wall-height/slab-thickness overrides. `inspect --entities` includes `overrides` (`null` means automatic/default); `inspection.floors` includes resolved `elevation`, `wallHeight`, `floorThickness` and `wallTop`. Edit reports include `structuralChanges` for derived floor dimensions, connected stair elevations/rises and independent surfaces needing alignment review. See [TRANSACTIONS.md](TRANSACTIONS.md).

`release-check` consolidates syntax, infrastructure, catalog, preview, Godot and Unreal gates in an isolated source copy. Use `--canvas auto|required|skip`, `--engine auto|required|skip`, `--godot PATH`, `--unreal-engine auto|required|skip`, `--unreal PATH`, `--timeout SECONDS`, and optional `--out NEW.json` outside the source tree. `--json` prints the structured report. Skips are explicit; a configured broken dependency fails. See [RELEASE_CHECKS.md](RELEASE_CHECKS.md). `test --suite release` runs runner-specific regressions.

Manual roof attachment diagnostics are shared with the web editor. Prepared validation and final transactions warn about ineffective/redundant links and complete child removal; `--warnings-as-errors` uses the existing strict policy. `inspect` reports measured host contribution under `inspection.roofs.attachments`. See [ROOF_DIAGNOSTICS.md](ROOF_DIAGNOSTICS.md) for statuses, fields and limits.

Linux and Windows are tested environments (release gates on Linux with Node 22.22.2 and Windows 10 with Node 22.19.0); macOS has not been exercised. Node 20+ is the supported baseline. Core commands require no npm dependencies. The web editor remains the visual authoring interface.

## Start

From the extracted editor directory:

```bash
node cli.mjs --help
node cli.mjs examples
node cli.mjs examples --check
node cli.mjs inspect examples/farmhouse.building.json
node cli.mjs validate examples/*.building.json --warnings-as-errors
node cli.mjs export examples/farmhouse.building.json --out ./exports/farmhouse
node cli.mjs package examples/farmhouse.building.json --out ./exports/farmhouse.zip
node cli.mjs test
node cli.mjs test --suite infrastructure
node cli.mjs godot-check --godot /absolute/path/to/godot
node cli.mjs godot-check --assets ./exports/farmhouse --godot /absolute/path/to/godot
```

On Linux, `./cli.mjs` also works. An optional `npm link` exposes the package's `building-studio` binary; it is not required and is not performed automatically. `npm run cli -- validate FILE` is another entry point. `npm test` now invokes the CLI's core test runner.

Input/output paths are relative to your current working directory. Calling `/absolute/path/to/cli.mjs` from elsewhere works; bundled examples and test scripts are resolved from the installation directory. Use quotes for paths with spaces. Globs are expanded by your shell: on shells without wildcard expansion, pass explicit filenames. An unmatched wildcard produces a missing-file diagnostic, not an empty successful batch. Use `--` before filenames beginning with a dash.

## Commands

| Command | Behavior |
| --- | --- |
| `new --out NEW.json [--name TEXT]` | Writes a deterministic blank one-floor building (the web New building, floor ID `floor_1`) to a new file as a transaction starting point. |
| `new --ops RECIPE --out NEW.json` | Blank building plus a recipe in one step; the result is identical to `new` followed by `edit`. Takes `--dry-run` and `--warnings-as-errors` like `edit`. Prints a summary (operations, difference counts, result hash); `--verbose` lists every difference from the blank building and `--json` has them all. |
| `new`/`edit ... --out FILE --replace` | Re-runs a recipe onto an existing output. Only an existing building JSON file can be replaced; inputs (the edited file or the recipe), directories and other files are refused. Without `--replace`, every output path must be new. |
| `export ... --out DIR --replace`, `package ... --out ZIP --replace` | Re-exports onto a previous output: a folder holding exported scenes (`.tscn` or `.glb` at its top level) or a `.zip` package. The export's own files (`.tscn`, `.glb`, building JSON) are replaced; any other file in the folder, such as a game's `markers.json` or Godot `.import` files, is kept and listed (`kept` in JSON). Folders without exported scenes, folders holding links, and inputs are refused. The new export is written beside the old one and swapped in, so a failure leaves the old one intact. |
| `validate FILE...` | Validates original JSON, applies shared normalization to an in-memory clone, then validates again. Reports errors and warnings without changing input. |
| `inspect FILE...` | Adds per-floor counts/elevations, footprint source/area, elevators (`inspection.elevators`: ID, label, position, size, doors, `detail`, bottom and top floors, `stops` and `skipFloorIds`; one text line each), manual roof relationships, exported resource counts and separate shell node paths. |
| `validate`/`inspect FILE... --reachability` | Opt-in route check from open ground through doors, empty passages, stairs and elevators (0.1 m grid, 0.25 m walker radius; `--walker-radius M` sets 0.1–1 m, for example your game agent's capsule radius, and the web **Walker radius** field does the same). Unreachable floor areas of at least 1 m² and blocked stair ends become warnings, which `--warnings-as-errors` and `validate --out` include; JSON results add a `reachability` object with per-floor walkable/reached areas. Areas on a floor with `unreachableOk` (`floor.update`) are listed with `expected: true` and give no warning; a `validate --out` report counts them as `expectedUnreachableAreas`. Raised platforms are walked at their own height: a walker gets on by the platform's `steps`, or from a floor or another platform within 0.25 m of its height, and a taller side blocks like a wall. A raised platform with no way up is a warning that names it (`platforms` in the JSON result); one with 1.8 m clear beneath can also be walked under. Shaped walls block by their profile's reach on each side up to 1.8 m, so a profile leaning into a corridor narrows it. `--from "X,Z[,FLOOR_ID][;...]"` adds interior start points for buildings with no opening to the outside, such as a sealed ship; the floor defaults to the ground floor, and a start that is not on walkable floor becomes a warning. The web **Route start** field under **Include route check** takes the same text. |
| `inspect FILE... --entities` | Also lists normalized floor IDs/overrides, walls, openings, stairs, platforms, markers, regions, manual roofs and elevators for transaction targeting. |
| `edit FILE --ops JSON --dry-run` | Validates a version-1 transaction; reports separate import/default and authoring diffs without writing. |
| `edit FILE --ops JSON --out FILE` | Writes a validated, normalized building copy to a new file. See [TRANSACTIONS.md](TRANSACTIONS.md). |
| `export FILE... --out DIR` | Writes baked building and relative door TSCNs to a new directory. Every input must pass before output is written. |
| `package FILE... --out ZIP` | Creates a reproducible stored ZIP of those same assets and reports its SHA-256. No full Godot project. |
| `export`/`package ... --format glb` | Writes each building as one glTF binary (`<name>.glb`, named from the building's `sceneName`, else its slugged name, as for `.tscn`) instead of `.tscn` scenes, for Unreal Engine and other engines: the same nodes and meshes, a material per surface name, Unreal `UBX_`/`UCX_` collision, lights and metadata as extras. `--game-layer` and `--placeholders` are refused with it. See [GLTF.md](GLTF.md). `--format tscn` is the default. |
| `examples [--check]` | Lists the shared 33-example catalog with titles, purpose, expected warnings and absolute paths. `--check` verifies exact warning messages, door counts, attachment counts and specified footprint areas; it does not regenerate files. |
| `test [--suite NAME]` | Runs the selected JavaScript checks from the installation directory and reports each script separately. |
| `godot-check [--godot PATH]` | Runs the bundled Godot scene/physics regressions, using an explicit executable or `GODOT_BIN`. Reports engine version and check counts. |
| `godot-check FILE.building.json... [--game-layer FILE --project DIR] [--profile P]` | Exports the buildings to a temporary folder and checks them as `--assets` does (the folder is deleted afterwards); all `--assets` options, `--render` included, apply. `--game-layer` needs `--project`, since its `res://` files must exist there. Invalid buildings are reported without starting Godot. |
| `godot-check FILE.building.json... --walk`, `unreal-check FILE.building.json... --walk` | The **walking test**. A character walks every stair up and down, every door and empty passage both ways and every platform's steps, and stands on every half metre of floor that the route check reaches. In Godot it is a `CharacterBody3D`, in Unreal an engine `Character` in Play In Editor; both follow one plan. A walk that stops or falls, or a floor that is missing, fails the check (exit 1) and names the object, the place and what is in the way. Low ceilings (`LOW`) and what was not walked (`NOT WALKED`: ladders, doors narrower than the walker, ends blocked in the plan) are listed without failing. Door leaves are left out of the way. A walk through a door ends short of a stair's filled underside, flight or handrail when there is room to; one that leaves no room to get through the door still fails. JSON: `walk[]` per building with `walks`, `walked`, `probes`, `failures`, `issues` (with targets), `lowHeadroom` and `skipped`. Needs building files, not `--assets`. No display needed. Web: **Walk in Godot**, **Walk in Unreal**. |
| `... --walk --walker-radius M --walker-height M --walker-slope DEG --walker-margin M` | Your player's capsule (0.3 m, 1.8 m), slope limit (45°) and, in Godot only, `safe_margin` (0.001). The Godot walk uses Jolt, or the physics engine set in the `--project` folder. Web: **Walker size**. |
| `godot-check ... --timeout S` | Seconds (1–3600) Godot may take for the checks and, with `--render`, for the render; defaults 90 and 300. For large buildings or slow machines. |
| `godot-check --assets DIR` | Checks newly exported scene assets in Godot, using an isolated copy. Verifies loading, mesh/collision resources, material policy and trimmed-roof mesh/collision agreement. For each exported elevator in a building scene it also runs physics probes: at every stop the moved car carries a floor at the stop height, closed landing doors block the opening, the opened landing and car doors (slid by `leaf_travel`) lead into the car, and the shaft above the car is clear. It reports `Elevator probes: N elevators, M stops`. |
| `unreal-check --assets DIR [--unreal PATH]` | The Unreal counterpart of `godot-check --assets`, for `.glb` exports (`--format glb`): imports each into a disposable Unreal Engine 5 project (`--unreal` or `UNREAL_BIN`, either editor binary; nothing is downloaded), runs `unreal/building_studio_setup.py`, and checks named slots, metadata, `UBX_`/`UCX_` collision per carrier, lights, Movable moving parts, trigger boxes and elevator probes (car floor at each stop, closed and opened doors). `--require-collision` as for Godot. Exit 3 without a usable Unreal. See [GLTF.md](GLTF.md). |
| `unreal-import FILE.glb --project P.uproject --content /Game/DIR --level /Game/LEVEL [--location X,Y,Z] [--yaw DEG] [--replace] [--game-layer FILE] [--light-scale K]` | Imports a `.glb` into a saved level of an existing Unreal project (closed in the editor) headless: Interchange import into the content folder, placement (Unreal centimetres, yaw about Z), `unreal/building_studio_setup.py` with the game layer's `unreal` block, then saves. `--replace` removes earlier copies of the building and its content folder first; other actors stay. Exit 1 if setup reports missing materials or classes, 3 without a usable Unreal. The Godot counterpart is `export --out PROJECT/DIR --replace`. In Git Bash set `MSYS_NO_PATHCONV=1` so `/Game/…` arguments are not rewritten. See [GLTF.md](GLTF.md). |
| `unreal-check --assets DIR --render --out NEW_DIR [--views FILE] [--surface-colors] [--replace]` | After the checks pass, renders each building (when they fail, nothing is rendered or written and the JSON has `render.skipped`) in the Unreal editor (needs a display) with the views of `godot-check --render`; `--replace` re-renders into a previous render folder (only PNG images and `renders.json`; anything else is refused, and the old renders stay if the run fails); writes 1280 × 800 PNGs and `renders.json`. The web editor's **Render in Unreal** uses the same code through `server.mjs` started with `UNREAL_BIN`. |
| `godot-check --assets DIR --render --out NEW_DIR [--views FILE] [--replace]` | `--replace` re-renders into a previous render folder (only PNG images and `renders.json`), as for `unreal-check`. When the checks fail, nothing is rendered or written and the JSON has `render.skipped`. After the resource checks pass, renders the root scenes with Godot's Compatibility renderer (Windows and macOS render directly; Linux needs `DISPLAY` or `WAYLAND_DISPLAY`, or `xvfb-run` for a virtual display; `--headless` cannot render). Default views: four exterior diagonals, an aerial view and one eye-level view per labelled region (from the exported floor metadata, up to 64), with the camera placed at the first candidate point that is clear of collision, so it never stands inside a stair flight or wall. `--views` takes `{"views":[{"name","eye":[x,y,z],"look":[x,y,z],"fov","hide"}]}`; `hide` is an optional list of node path patterns (relative to the scene root, `*` matches anything) left out of that view only, for cutaways: `["Floor_03","Floor_02/Geometry/Ceiling*","ManualRoofs"]`, or `["*DoorLeft","*DoorRight"]` to see into lifts. `renders.json` gives `hidden`, how many nodes the view's patterns matched (0 means a pattern is wrong). `unreal-check --render` reads the same patterns against the Godot node paths kept in the `.glb`. In plain (not `--surface-colors`) renders, door leaves, frames and elevator fittings with no material get a tint so they show against grey walls; this is render-only. Writes 1280 × 800 PNGs and `renders.json` (views, engine, renderer) to a new directory. Scenes are unmodified: empty materials render as default grey; only a camera, sky, sun, ambient light and a short-range camera headlamp (so enclosed rooms are visible) are added, and exported `Glass` surfaces get a clear render-only material so windows show what they look onto. The web editor's **Render in Godot** uses the same code through `server.mjs` started with `GODOT_BIN`. |
| `godot-check ... --render --surface-colors` | Diagnostic colours by exported surface name, for reviewing lighting shells and seams: OutsideFaces grey, InsideFaces pink, exterior-wall EdgeFaces teal, interior SideAFaces orange, SideBFaces yellow and interior-wall EdgeFaces red, RevealFaces (the lining of door and window openings) navy, slab TopFaces green, BottomFaces blue, roofs brown, a separate TopRail maroon. `renders.json` records `colorMode`. Web: **Color surfaces by type** under Render in Godot. |
| `preview FILE --out PNG` | Renders the editor's software 3D view, using optional `@napi-rs/canvas`. Not a Godot screenshot or a browser layout test. Without the canvas backend, `--godot PATH` (or `GODOT_BIN`) renders the exported scene in Godot instead: an aerial view, or with `--view floor --floor N` a cutaway from above (the floors over N, its ceiling and its roofs hidden; `--yaw` and `--pitch` move the camera). `--compare` and `--overlay` need the canvas backend. |
| `preview FILE --view floor --floor 2 --out PNG` | Isolates a floor cutaway while retaining full-building stair/roof context during geometry generation. |
| `preview FILE --view roofs --compare AFTER.json --out PNG` | Compares roofs in two blueprints with a shared camera. Comparison also supports building and floor views. |
| `preview FILE --overlay footprint --out PNG` | Adds selected-floor structural coverage, authored footprint/region boundaries, measured area and fallback reasons. |
| `preview FILE --overlay attachments --roof ID --out PNG` | Adds exact manual host clipping envelope and authored roof/flush-edge guides for one roof. Omit `--roof` to show all manual roofs with host links or flush edges. |

`inspect` is an inventory, not proof that a building is watertight or walkable. A shell count of zero is legitimate when that wall type is absent. Counts include doors; shell paths identify building and gable meshes. Collision resources are not reported as having passed physics merely because they exist.

Without `--assets`, `godot-check` runs the bundled fixture-specific walking/clearance rays. With `--assets`, it checks resources in a supplied export directory; its only physics rays are the elevator probes (zero for buildings without elevators). Passing resource checks does not establish headroom or walkability: add `--walk` to building files for that. The walking test does not cover climbing ladders, riding lifts, furniture or a game's own collision. Neither establishes watertightness. Continuous concave hip valleys, dormer openings and authored polygon manual footprints remain future work.

## Options and output

- All commands accept `--json`, `--quiet`, `--verbose` and `--help`. `--json` emits exactly one result object on stdout, including errors and exit code; test process logs are embedded in that object. Quiet cannot be combined with JSON or verbose.
- `validate`, `inspect`, `export`, `package` and `edit` accept `--warnings-as-errors`. Without it, warnings remain visible but do not block export or an otherwise valid edit. Edit evaluates warnings on the completed transaction.
- `export` and `package` accept `--format tscn|glb` (default `tscn`; `glb` writes one glTF per building, see [GLTF.md](GLTF.md); it refuses `--game-layer` and `--placeholders`), `--profile generic|get_probed` (default: the blueprint's `exportProfile`; a blueprint without one exports as `generic` since 1.5.0, `get_probed` before), `--no-collision`, `--no-markers`, `--placeholders`, `--share-door-scenes` and `--game-layer FILE`. `--game-layer` applies a per-game setup file (materials by surface name, render layers, building/door scripts, extra door child scenes) to the exported scenes; see [GAME_LAYER.md](GAME_LAYER.md). Without it, material slots stay empty. By default every door gets its own scene file; `--share-door-scenes` (web: **Share identical door scenes**) writes one file per distinct door scene (same size, style, shape and frame), named `doors/<building>_door_NNN_<style>_<width>x<height>cm.tscn`, and every door instances it. Materials remain empty unless placeholders are explicitly requested. Profile overrides do not rewrite the source document.
- `package --include-json` includes the exact original source text, not an implicitly rewritten normalized file.
- `test --suite` accepts `core` (default), `geometry`, `editor`, `cli`, `transactions`, `preview`, `preview-render`, `assets`, `engine-assets`, `engine-unreal`, `release`, or `infrastructure`. Core includes CLI, transactions, preview geometry/framing, preflight, catalog and release-runner regressions. `preview-render` requires the optional canvas backend and exercises actual pixels/PNG output. `engine-unreal` requires `UNREAL_BIN` (Unreal Engine 5) and runs `unreal-check`, the Unreal setup script and `unreal-check --render` on fresh exports. `engine-assets` additionally requires `GODOT_BIN` and checks both valid and deliberately broken temporary exports, including the authored demo. Infrastructure repeats the core scripts and also checks source immutability, deterministic fixture generation in a temporary copy, HTTP routes, MIME types and traversal rejection.
- `godot-check --assets DIR --allow-materials` accepts embedded placeholder materials; default checking requires empty material slots and overrides. `--require-collision` requires at least one collision shape in the entire asset set, not one in every scene or room. Both options require `--assets`.
- No abbreviated flags, implicit `--force`, `--strict`, downloads, global installs or silent overwrites are supported. Unknown/repeated options fail.

Exit codes: **0** success, **1** validation/test failure, **2** usage error, **3** I/O or missing/unusable dependency. A validation batch examines all files and returns the highest encountered code. Invalid JSON is a validation failure; a nonexistent file is an I/O failure.

`release-check` additionally returns **130** for SIGINT and **143** for SIGTERM cancellation. A successful run can contain optional skips; inspect `complete` and the gate statuses for coverage.

## Output safety and determinism

Destinations must not exist, including ZIPs, PNGs and directories. Choose a new destination for the next build. Exports stage all files before publishing a directory; malformed input and conflicting batch names do not leave a partial exported building. Temporary staging/test directories are cleaned up by their owning operation. No unrelated output directory is recursively deleted.

For several inputs, each receives a subdirectory derived from its **input filename**, so buildings with the same authored name do not mix door dependencies. Case-insensitive filename collisions are rejected before writing. For one input, the building scene and `doors/` sit directly in the output directory/archive.

Existing IDs and references are retained. Missing import IDs receive deterministic, collision-free names. Schema versions newer than 10 are rejected instead of being silently downgraded. Existing legacy/default migration remains the same operation used by the web editor. Read/export commands normalize in memory only; `edit --out` explicitly saves a normalized copy and reports those changes separately. This is not yet a complete JSON Schema/migration framework.

TSCN bytes share the existing exporter. CLI ZIPs use fixed metadata timestamps for repeatability. The default archive contains only scene assets and door dependencies—no `project.godot`, scripts, editor source, or materials. Scene paths and generated door dependencies are checked before writing.

## Optional preview and engine

`npm install` does not install `@napi-rs/canvas` (it is optional and not in `package.json`). Install it locally if you want PNG previews (`npm install --no-save @napi-rs/canvas`), or point `CANVAS_MODULE` at an already-installed module. Nothing is downloaded by the CLI.

```bash
node cli.mjs preview examples/roof_attachment.building.json --out ./exports/roof.png --yaw 0.6 --pitch -0.5 --distance 20 --floor 1
GODOT_BIN=/absolute/path/to/godot node cli.mjs godot-check --json
```

Preview modes are `building` (default), `floor` (a cutaway) and `roofs`. `--floor` is a 1-based index: it chooses the isolated story in floor mode and the active-story shading in building mode. Roof mode shows all roofs. `--compare AFTER.json` uses a shared camera/scale for the two inputs, validating the selected floor exists in both. Camera angles are radians; omitted distance fits visible geometry and overlay guides automatically. Single images are 1100×852; comparisons are 2200×852, including labels. An active `--overlay footprint|attachments` adds an 80-pixel legend band (height 932). `--roof` requires the attachments overlay and an existing manual roof ID in both compared inputs. See [PREVIEWS.md](PREVIEWS.md) for exact scope. Plan views, collision overlays and transparent-background options remain on the roadmap.

Godot is version-probed before execution. It must be Godot 4 and must already be installed/provided. The checker creates a disposable project and treats GDScript warnings as errors. Browser checks remain separately available through `npm run test:browser` when Playwright/Chromium are installed.

## Exported-asset checking

`--assets` accepts an unzipped directory containing Building Studio format-3 TSCNs and their relative PackedScene dependencies. It accepts the editor's built-in node/resource types, including empty material slots or embedded StandardMaterial3D placeholders. This is deliberately not a general loader for edited Godot projects, scripts, shaders or external textures.

Preflight rejects missing/cyclic dependencies, external paths that leave the supplied directory, absolute/resource-URL dependencies, symlinks in the checked tree, unsupported types, scripts, object constructors, duplicate IDs and noncanonical/multiline section headers. Budgets are 1,000 scenes, 64 MiB per scene and 256 MiB total. Hidden entries and node_modules are skipped. Ordinary non-scene files, including an existing project.godot, are not copied or loaded.

`--project GODOT_PROJECT_DIR` accepts a `--game-layer` export: its `res://` materials, scripts and door children must exist in that project with the exact spelling, and are then left out of the checked copy ([GAME_LAYER.md](GAME_LAYER.md#checking)). The JSON result lists them under `preflight.projectResources`.

Only the preflighted scene text and the checker's own runner/configuration enter the temporary project. Original files are unchanged and receive no .godot imports. Preflight is a format restriction, not an operating-system sandbox for untrusted third-party content.

Godot checks nonempty finite mesh triangles, nonnull collision shapes, positive finite box dimensions, convex/triangle collision data, empty material slots/overrides unless permitted, and trimmed roof collision vertices in world space. Roof lookups are scoped to the owning story/building so repeated instances do not compare against the wrong mesh. Aggregate mesh/collision counts include each instantiated scene, including separately checked door dependencies; they are not unique resource counts.

```bash
node cli.mjs export examples/roof_attachment.building.json --out ./exports/attachment
node cli.mjs godot-check --assets ./exports/attachment --require-collision --godot /absolute/path/to/godot --json
GODOT_BIN=/absolute/path/to/godot node cli.mjs test --suite engine-assets
```

## Example expectations

The web picker and CLI share `src/examples.js`. The picker groups all 24 entries into supplied buildings, authoring examples, the legacy example and stair regressions. Descriptions identify coverage and authored intent. The original farmhouse preset intentionally retains its known warning; the separately supplied farmhouse has none.

`examples --check` passes only when actual warning messages match the catalog exactly, including the absence or unexpected disappearance of warnings. It also verifies expected door/attachment counts and declared footprint areas. Catalog tests ensure every bundled blueprint is listed once. These checks validate fixture expectations; they do not replace the engine checks.

## Assistant workflow

Use the CLI first for future audits and rebuilds: inspect inputs (add `--entities` for IDs), dry-run any authoring transaction, save it to a fresh blueprint path, export/package, then run the relevant tests and engine checker. Use the web editor for visual authoring and inspection. The explicit `edit` command owns authoring; `validate` and `export` never rewrite the blueprint.

The shipped `qa/previews/cli_roof_attachment.png` was produced with the CLI preview command.

## Named markers (0.22)

Optional per-floor `markers` contain an `id`, `label`, `position: {x,y,z}` and optional `details`. Y is relative to the owning floor. `inspect --entities` includes the names, coordinates and notes; counts include markers. Export/package always include authored Marker3D references. `--no-markers` suppresses only generated opening helpers; marker notes remain solely in JSON. Web controls author and reorder floors/markers; no new CLI edit operations are introduced in this release.

## Saved validation reports (1.2)

`node cli.mjs validate plan.building.json --out checks.json` saves the portable [check report](CHECK_REPORTS.md). Multiple inputs are supported. `--out` is optional, caller-relative and must be a new path distinct from every input, including missing inputs. Parent directories are created. Existing files, directories and dangling output symlinks are refused. Reports are saved even for invalid JSON, validation errors, missing inputs or strict warning failures; normal exit codes remain 0/1/3. A report write failure uses exit 3. Usage errors do not generate a report.

The saved file uses `kind: "building-check-report"` and `formatVersion: 1`. `--json` stdout retains the existing CLI command-response format plus `output` when saving succeeds; stdout is **not** the same envelope as the portable file. Without `--out`, existing CLI results are unchanged. CLI reports include absolute input paths. Share them accordingly.
