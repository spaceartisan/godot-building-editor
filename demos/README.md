# Demos: features that game builds keep missing

Small, working recipes to copy from. Each one uses features that the game projects' reports said were missing. Most were already there; turning stairs and ladders are new. Each recipe builds with no warnings, passes the route check (`validate --reachability`), and is tested in the CLI, the web editor and Godot (`tests/demos-tests.mjs`, `tests/demos-engine-tests.mjs`).

```powershell
node cli.mjs new --ops demos/storefront.edit.json --out storefront.json --warnings-as-errors
```

```powershell
node cli.mjs godot-check storefront.json --require-collision --render --out renders
node cli.mjs godot-check storefront.json --walk
```

```powershell
node cli.mjs export storefront.json --out MyGame/buildings/storefront --game-layer demos/game.layer.json
```

In the web editor, run the first command and open the result with **Open**.

## [storefront.edit.json](storefront.edit.json)

A shop raised 0.54 m off the ground, with an office behind it and railed steps up to the front doors.

| Feature | How | Often done instead |
| --- | --- | --- |
| Place openings by world point | `"at": {"x": 0, "z": 5}`, or a named point `"at": "frontDoor"` from the recipe's `points` | Computing `t` fractions in a generator script |
| A rectangle of walls in one operation | `room.add` gives walls `<id>-north`, `-south`, `-east`, `-west` | Four `wall.add` operations |
| **Sliding doors** | `doorStyle: "sliding"`: one pocket leaf, or `leaves: 2` for a pair that parts in the middle; `glazed: true` for glass | Solid hinged doors everywhere, because sliding was not known |
| Windows above a door in the same wall | Transom windows with `sill: 2.9` over the 2.3 m doors. Openings may share a wall span when they are apart in height | Adding a second storey to get upper windows |
| Main entrance | `mainEntrance: true` exports `metadata/main_entrance` on that door; `inspect` lists it | Searching for the front door by name in game code |
| Steps down to the ground from a raised floor | `platform.add` with `steps: {"edge": "maxZ", "base": -0.54}` (`base` is relative to the floor) | Stacking blocks by hand, or a dummy ground floor |
| Rails on those steps | `"handrail": {}` inside `steps`; the stoop's own `railing.add` pieces end beside it and are joined | `railing.add` along the steps, which cannot slope |
| A marker with a facing | `marker.add` `y` is above the floor; markers have no yaw, so the facing goes in `details` | Absolute heights |

## [roof_terrace.edit.json](roof_terrace.edit.json)

A house with a walkable roof terrace, a stair house with a handrail on its wall, and a raised lookout.

| Feature | How | Often done instead |
| --- | --- | --- |
| A walkable roof | `building.update` `roof: {"type": "none"}`, then a top floor whose Floor Footprint (`slab.add`) covers the whole house | Fighting the automatic roof, which covers every exposed floor |
| A roof over part of a floor | `roof.add` `type: "flat"` over the stair house. A flat roof is a 0.12 m slab with its underside at `baseY` (here the wall top, 3.18 + 2.6 m) | Guessing the height, so walls poke through |
| A stair that arrives inside a room | `stair.add` `direction` is the way it climbs (`south`: toward +Z); `x`, `z` is the flight's centre. Leave clear floor past the top and before the bottom | A flight that ends against a wall; `validate --reachability` reports it |
| A handrail on the wall beside a stair | `"handrail": {"wallRail": true}`: a slim rail on brackets on the west wall and a rail on posts on the open side; then `stair.guard` | Nothing on the wall side, or a pipe modelled in the game |
| Glass railings round the terrace, a solid one on the lookout | `railing.add` with `style: "glass"` or `"solid"`; the game layer's `Glass` material covers the panes | Railing panels modelled in the game |
| Split levels on one floor | Two `platform.add` decks, 0.54 m and 0.18 m up, touching along one edge; `steps` on the lookout; `railing.add` with `elevation: 0.54` so the rail stands on the deck | A dummy floor per level |
| A wide sliding patio door | `doorStyle: "sliding"`, `leaves: 2`, 2.4 m wide | A hinged double door that swings into furniture |

## [stairwell.edit.json](stairwell.edit.json)

A three-storey house with a roof terrace and one of every kind of stair, each with its opening guarded and handrails on the flights.

| Feature | How | Often done instead |
| --- | --- | --- |
| An L stair in a hall | `stair.add` `shape: "l"`, `turn`; `run` and `crossRun` include the landing | Two flights and a platform at half height, or a dummy floor |
| A U stair in a stairwell | `shape: "u"`; it arrives beside its entrance | A long straight flight that does not fit |
| A spiral stair | `shape: "spiral"`; `width` is the diameter (2.7 m or more is comfortable), no `run`; the post in the middle is `postRadius` | Rotated boxes in the game engine, a post added by hand |
| A ladder through a roof hatch | `style: "ladder"`; `ClimbBottom`/`ClimbTop` markers for the game's climbing | A very steep ramp |
| Placing a stair by its first step | `"entrance": "hallStair"` (a named point) or `{"x", "z"}` | Working out the footprint's centre |
| Handrails on flights and landings | `handrail` on the stair: `{}` for automatic (sides without a wall), or `sides`, `height`, `style` (`picket` on the hall stair, `cable` on the back stair) | Nothing (players walk off the side), or railings by hand, which cannot slope |
| Guards around any opening | `stair.guard` with the stair's `id`, after every stair is added: the entrance of a stair stacked on it stays open, and it takes the style and height of the handrail | Railings by hand, or `railing.remove` afterwards |
| Closer pickets and an oak rail on steel posts | `picketSpacing: 0.13` and `topRailSurface: true` on the hall stair's `handrail`; its guard takes both, and the game layer binds `TopRail` | A rail modelled in the game |

## [lift_lobby.edit.json](lift_lobby.edit.json)

A lobby with two lifts: a detailed passenger lift that skips the plant room, and a plain service lift that stops everywhere.

| Feature | How | Often done instead |
| --- | --- | --- |
| A furnished lift | `elevator.add`: new elevators are `detail: "detailed"` (door frames and sills, call buttons, floor displays, car panels, handrails, ceiling lights, a control panel with a button per stop, guide rails) | A bare box, with the fittings modelled again in the game |
| Buttons and displays a script can find | Nodes `CallUp`/`CallDown`/`IndicatorDisplay` on each landing, `Button_NN` (with `building_floor_id`), `DoorOpen`, `DoorClose` and `CarDisplay` in the car | Extra meshes placed by hand at the anchors |
| A bare lift for your own fittings | `detail: "plain"` | Deleting meshes after each export |
| An express lift | `skipFloorIds` | A lift with a landing walled up |

## [game.layer.json](game.layer.json)

A game layer covering every surface the demos export, so `export` prints no "without a material" note. It shows:

- `RevealFaces` (the lining of door and window openings) with its own trim material, so `EdgeFaces` can stay the wall material;
- the stair surfaces `Steps`, `UnderStairFill` and `Ladder`, and the lift surfaces, which are easy to miss;
- a `nodeMaterials` rule for sliding double doors only (`"door": {"style": "sliding", "leaves": 2}`);
- `collision` rules by part, door leaves on layer 4. The moved shapes keep their names and gain `metadata/building_part`;
- the `unreal` block for the same setup after a `.glb` import.

The `res://materials/...` files are placeholders: point them at your own. `godot-check FILE --game-layer demos/game.layer.json --project YOUR_PROJECT` checks that every one exists before you export.
