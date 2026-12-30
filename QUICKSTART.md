# Building Studio 1.5.0 — quickstart

If the local server reports that its port is already in use, stop the existing server or launch with `PORT=5174 node server.mjs` on Linux. `PORT=0 node server.mjs` selects an available port and prints the URL. Without `PORT`, the default is 5173.

Save JSON now shows a download-request status or a failure message. Check your browser downloads to confirm the file was saved; the editor cannot confirm completion of the browser's save dialog.

Loading cleanup: wait for file/example loading to complete before editing the imported building. Another load, committed edit, New/preset or Undo/Redo supersedes a pending load so its late result cannot replace your work. Failed loads preserve the current building. UTF-8 JSON with a leading BOM is accepted in the web builder and CLI.

Automating with an LLM? Read [AGENTS.md](AGENTS.md) and [LLM_GUIDE.md](LLM_GUIDE.md) for a verified CLI workflow and the limits of each authoring route.

Build reusable houses, interiors and other structures in the web editor; use the CLI (Node 20+; used on Windows and Linux) for repeatable edits and exports. The output is a building `.tscn` and its relative door (and elevator) scenes. It does not include a game project or runtime geometry generator.

## Web builder

1. Extract the ZIP, open a terminal inside `building-editor`, and run `npm run dev` with Node 20 or newer. Open the local address printed by the server. No npm install is needed for the editor.
2. Pick an **Example**, or use **Load JSON** for an existing blueprint. Drawing tools and their options are on the left; the tabs on the right hold the selected object's **Properties**, the **Floor**, the **Building**, lists of **Objects**, **Checks** and **Export**. **Pop out** turns a tab into a floating window, and **SIDE BY SIDE** shows the 3D preview next to the plan. Shift-click or drag a selection box to select multiple objects; use **Move selection** or exact offsets to move them together.
3. Use **Floors** to add above/below, duplicate, reorder or delete floors. The active floor carries its own contents. Changed stair connections can block a stack edit. Top-floor deletion also removes incoming stairs; other affected connections require **Remove affected stairs**. Undo restores the complete edit. Independent manual roofs/floors/ceilings keep their authored absolute heights.
4. For a lift, choose the **Elevator** tool and click the shaft centre on the lower floor it starts from; select the shaft to drag it, or set its size, door side, detail, floors and **Stops at** in Selection (all lifts are also listed under **Elevators**).
5. For stairs, choose the **Stairs / Ramp** tool and drag from the lower end. Then select the stair: **Handrail** rails its flights and landings (`Automatic` leaves out sides with a wall; **Rail on walls beside it** puts a slim rail there), and **Guard opening above** rails the hole in the floor above. **Handrail style** and the **Railing** tool's style include glass, solid and cable; a selected railing or stair also has **Picket spacing** and **Top rail has its own material**. The steps of a porch or deck have a **Handrail** field too, once **Steps** is set.
6. For doors, choose the **Door** tool, then select the door and pick its **Door type** (sliding, roll-up and more) in Properties. **Glass panels** gives an exterior, room or sliding door glass leaves, as a shop, lobby or patio wants. Mark the front door with **Main entrance**.
7. Use **3D Preview** and its floor/roof views to inspect geometry. The preview uses illustrative colors; exported material slots are empty by default.
8. The **Checks** button near Export shows errors or authoring warnings. Click it or **Check building** to open the results in the **Checks** tab. Errors block export; warnings allow export and remain visible for review. Use an issue’s **Show…** buttons to select and center its object, or open the affected floor. These inspection actions cancel unfinished drawing without adding undo steps. Ordinary background updates do not move keyboard focus. Invalid numeric building settings roll back without adding an undo step.
9. Use **Save JSON** to keep your editable source. Then use **Export .tscn ZIP**. The exported scene is not a replacement for your editable blueprint; this tool does not reimport edited TSCNs.

## Unreal Engine and other engines

**Export .glb** (CLI `export --format glb`) writes the building as one glTF file with named material slots, Unreal collision, door hinges and building metadata. Import it into Unreal with **Import Into Level**; see [GLTF.md](GLTF.md).

## Bring the asset into Godot

Extract the asset ZIP inside a folder in your Godot project, keeping the building scene, `doors/` and (when the building has lifts) `elevators/` in their relative locations. Open or instance the main `.tscn`. Geometry and collision are baked and visible in the editor. Assign your materials to the named mesh surfaces.

Exterior walls retain **OutsideFaces**, **InsideFaces**, and **EdgeFaces**. Interior walls retain **SideAFaces**, **SideBFaces**, and **EdgeFaces**, organized per story. Keep those intentional lighting boundaries when integrating the scene. Custom shaped doors expose a **Panel** pivot with matching collision; add movement in Godot. Marker names and positions export as Marker3D nodes; their notes remain in JSON. No furniture or gameplay implementation is generated.

### Then, in Godot

The export is the building shell. These are done in Godot or by the game, not by Building Studio (see the README's [Scope](README.md#scope-what-the-tool-makes-and-what-stays-in-godot)):

- materials and textures (or a [game layer](GAME_LAYER.md) that assigns them on every export);
- navigation: bake a navmesh from the exported collision, and link lift landings (for example with `NavigationLink3D`), since a navmesh cannot ride a lift;
- door scripts and animation (the `Hinge`/`Hinge2` pivots, sliding `Slide`/`Slide2` leaves with `leaf_travel`, and the roll-up `Curtain` are ready for them);
- elevator scripts: moving `Car` between the `Stop_NN` markers and sliding the car and landing door leaves by `leaf_travel`; the `CallButton`, `Indicator` and `CarPanel` markers are anchors for the controls, and a detailed elevator has a mesh per button and display (`CallUp`, `Button_NN`, `CarDisplay`, …) to light or draw on;
- lighting: exported lights are placeholders marking positions; replace or tune them, and set up environment, GI and lightmaps;
- gameplay nodes, furniture and props, terrain and placement.

Keep these outside the generated scenes (a parent or inherited scene), since re-exporting replaces the `.tscn` files.

## CLI loop

Run these commands from the extracted `building-editor` folder, choosing output paths that do not already exist:

```bash
node cli.mjs examples --check
node cli.mjs inspect examples/stair_ramp_north.building.json --entities
node cli.mjs edit examples/stair_ramp_north.building.json --ops examples/transactions/add-third-floor.edit.json --dry-run --json
node cli.mjs edit examples/stair_ramp_north.building.json --ops examples/transactions/add-third-floor.edit.json --out ../third-floor.building.json --warnings-as-errors
node cli.mjs export ../third-floor.building.json --out ../third-floor-assets --warnings-as-errors
node cli.mjs godot-check --assets ../third-floor-assets --godot /absolute/path/to/godot --require-collision
node cli.mjs godot-check ../third-floor.building.json --godot /absolute/path/to/godot --walk
```

The last command walks a character over every stair and through every door. The engine commands need an existing Godot 4 executable; replace the placeholder path. PNG previews need the optional canvas dependency described in [CLI.md](CLI.md). Neither is needed for basic CLI editing/exporting. Input files are never rewritten, and existing outputs only when you add `--replace`.

The CLI edits the whole floor stack: `floor.add-top`/`remove-top`, `floor.insert` (basements and middle floors), `floor.duplicate`, `floor.move` and `floor.remove`, as the web Floor panel does. For tested recipes of features that are easy to miss (sliding doors, windows over a door, steps to the ground, roof terraces, split levels, L, U and spiral stairs, handrails on posts and walls, glass and cable railings, ladders, detailed and express lifts, a full game layer), copy from [demos/](demos/README.md). Saved doorway shapes can be assigned through transactions; use the web shape editor or JSON to define the shapes. Read [TRANSACTIONS.md](TRANSACTIONS.md) for operation fields, limits and report meanings.

## Shipped recipe index

All recipes are in `examples/transactions/`. Removal recipes must use the output of their matching addition recipe, not the untouched source example.

| Recipe | Starting input | Result |
| --- | --- | --- |
| `porch-entry.edit.json` | `examples/roof_attachment.building.json` | Extend the layout, add a partition, doors, window and named region; adjust roofs. |
| `twostory-levels.edit.json` | `examples/twostory.building.json` | Change labels and floor dimensions with derived stair-rise reporting. |
| `stair-refresh.edit.json` | `examples/stair_ramp_north.building.json` | Edit an existing flight. |
| `add-second-stair.edit.json` | `examples/stair_ramp_north.building.json` | Add a second flight. |
| `remove-second-stair.edit.json` | Output of `add-second-stair` | Restore the original scene. |
| `east-deck.edit.json` | `examples/roof_junctions.building.json` | Resize and change an existing platform to a deck. |
| `add-west-deck.edit.json` | `examples/roof_attachment.building.json` | Add an independent west deck. |
| `remove-west-deck.edit.json` | Output of `add-west-deck` | Restore the original scene. |
| `add-third-floor.edit.json` | `examples/stair_ramp_north.building.json` | Add a story, walls, passage, region and connecting stair. |
| `remove-third-floor.edit.json` | Output of `add-third-floor` | Restore the original scene, explicitly removing contents and incoming stairs. |
| `ineffective-attachment.edit.json` | `examples/roof_attachment.building.json` | Deliberately produce a roof-attachment warning for review. Strict mode rejects it. |

`examples --check` checks all 33 catalog entries against their documented expectations. The original farmhouse preset has a known stair/wall-clearance warning; the supplied `examples/farmhouse.building.json` is a different plan. A deliberate warning example is not a promise of playable geometry.

## Verification and limits

The v1 audit exercises every recipe through CLI authoring, web reload and exact scene export comparison. Fresh engine exports cover 27 scenes and 524 collision shapes; this resource check is separate from the fixture-specific physics-ray suites in the release report. It does not certify your character's headroom, slope handling or gameplay movement.

Tested environments: release gates on Linux (Node 22.22.2, Godot 4.5.1) and Windows 10 (Node 22.19.0, Godot 4.7 stable), and both browser suites in Chromium 141; macOS is unverified. The included software previews are not browser or Godot screenshots. Test the exported building with your game's character and lights.

The v1 scope is complete for the available checks. Remaining expansion includes continuous concave hip-roof valleys, additional shaped-wall junctions and shaped paired doors. See [ROADMAP.md](ROADMAP.md); these are not implied by the v1 label.

### Sharing a check result

In the **Checks** tab, choose **Download check report**. Attach that `.checks.json` together with your saved `.building.json` when reporting an issue. The report records checks at download time; it does not update after later edits and cannot replace the editable building. For automation, use `node cli.mjs validate your.building.json --out new-report.json`. See [CHECK_REPORTS.md](CHECK_REPORTS.md).
