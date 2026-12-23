# Broadside Armada — Codebase Map

Vanilla JS + Three.js (r172, vendored) naval-combat prototype. No bundler, no framework, no test suite. `index.html` loads `src/main.js` as a module; Three is resolved through an import map to `vendor/three.module.min.js`.

`GAME_DESIGN.md` is a future-design backlog (town, fuel, fog of war, shipyard). None of that is implemented. This file describes the code that runs.

## Run

```bash
npm start          # node server.mjs, http://127.0.0.1:5173
```

`server.mjs` is a static file server with no-cache headers. Open the page, pick a mode, press **Set Sail**. The gear button opens the debug panel. There is no build step; edit a file and reload.

## Frame

`src/main.js` owns the scene, renderer, camera, game state, input, and the animation loop. Each frame, while not paused:

1. `environment.update` — water time, clouds, rain, lighthouse, braziers
2. `coverManager.update` — turtles, icebergs, pillars (Bomber Sea only)
3. `updateShipAI` for every non-player ship, then `ship.update` for every ship
4. `coverManager.resolveShipCollisions`
5. `combat.update` — projectiles, splashes, blast shadows
6. `monsters.update` — bomb fish, fish schools, octopuses
7. `itemManager.update` — bobbing buoys and pickups
8. `deliveryManager.update` — cargo crates, trailer chain, harbor delivery zone, speed boosts, hard wave timer (Uber Delivery only)
9. wave check: when no enemy ships or octopuses remain, the next wave spawns (timed hard waves in Uber Delivery)
10. `hud.update`
11. camera framing, then `post.render` (HDR scene target, bloom, depth of field, grade)

```mermaid
flowchart LR
  html[index.html HUD and menus] --> main[src/main.js]
  main --> env[environment.js]
  main --> ships[ship.js plus ai.js]
  main --> combat[combat.js]
  main --> monsters[monsters.js]
  main --> items[items.js]
  main --> cover[cover.js]
  main --> delivery[delivery.js]
  main --> crazy[crazyDelivery.js]
  main --> spawnField[spawnField.js]
  main --> spawnMap[spawnMapEditor.js]
  main --> hud[hud.js]
  env --> water[water.js]
  env --> toon[toon.js]
  env --> town[islandTown.js]
  main --> post[post.js]
  ships --> planet[planet.js]
  combat --> planet
  cover --> planet
  config[config.js] --> main
  config --> planet
```

## Modes and state

`mode` is `'skirmish' | 'solo' | 'bomber' | 'uber' | 'crazy'`. `phase` is `'menu' | 'playing' | 'paused' | 'gameover'`.

| Mode | Topology | What spawns |
| --- | --- | --- |
| Fleet Skirmish | sphere | Player, enemy ships, 2 blue allies, monsters, pickups |
| Solo Captain | sphere | Player, enemy ships, monsters, pickups |
| Bomber Sea | flat board | Player flagship, wide self-hit blasts, turtles, icebergs, brazier pillars |
| Uber Delivery | sphere | Player flagship, fixed harbor delivery zone beside lighthouse island (`requiredQuota = maxCargo - 4`), towable cargo & enemy-towed VIP Cargo (VIP auto-swap on full, over-limit `MAX!` flash-detach, struck-crate scatter with `14s` sink timer), Cash + on-demand Harbor Upgrade Shop, sequential harbor upgrade cash-out, booster/time pickups, Ironclad Galleons & monsters, timed hard waves, Bomber Sea turquoise palette, intro tutorial video (`assets/uber_tutorial.webm`) |
| Crazy Delivery | sphere / toggleable board | Big archipelago (18 themed islands, reef pillars, `worldScale = 3.1`), *Crazy Taxi*-style dual timers (Master Clock + per-contract timer), obstacle-aware minimum delivery time, slot-backed overlapping radial probability spawn clusters (`spawnField.js` + floating `SPAWN MAP` editor), 2-state territory leash, blinking Sea-Chart Mission Dispatch modal with 3 color-coded delivery contracts + route threat summaries + periodic 2× Cash Special Missions (`🛡️ Island Defense`, `🐙 Alpha Bounty`), 2-step Reward Count-Up screen, 3D overhead bow arrow, elastic tow train, Monster Hunt multiplier |

The menu background is a live demo (`startBackgroundDemo`): AI ships sail with no player. Changing the mode button while on the menu rebuilds that demo.

`applyModeTopology` switches `planet.js` and the environment together and restores the saved camera for that topology.

## Dual topology

`src/planet.js` is the only place that knows whether the sea is a sphere or a square board. Everything else calls it.

- Sphere: positions are `up * planetRadius`. Distances are great-circle arcs. `advanceWorldPose`, `worldTangentDirection`, and `setSurfaceQuaternion` keep ships on the surface.
- Board: positions are `(x, 0, z)` inside `±getBoardHalfSize()` (base 54, times `worldScale`). Walls bounce or clamp. The corner at `(-half + 7.5, -half + 7.5)` is the harbor bastion and is solid.

`worldScale` (debug slider, 0.55–2.2) rescales both. Live changes go through `applyWorldScaleLive` in `main.js`, which tells the environment, cover, monsters, and every ship to resnap.

## Modules

| File | Role |
| --- | --- |
| `src/main.js` | Scene, loop, input, modes, waves, debug wiring, camera |
| `src/config.js` | `BASE_SHIP_STATS`, `DEFAULT_SHIP_STATS`, `DIFFICULTY_CURVE_DEFS`, `ITEM_TYPES`, `ISLANDS`, planet radius, localStorage hydrate |
| `src/curveEditor.js` | `DifficultyCurveEditor`: floating/scalable multi-channel progression curve graph (`CURVES` tab) with per-enemy unlock tracks, double-click intervals, and left-margin click-to-spawn icons |
| `src/tutorialRecorder.js` | Lazy-loaded (`?recordTutorial=1`) choreographed Uber Delivery tutorial video recorder (`assets/uber_tutorial.webm`) |
| `src/planet.js` | Topology switch and all surface math |
| `src/ship.js` | `Ship`: hull mesh (including Ironclad Galleon), stats, upgrades (`damage`, `maxHp`, `splashShield`, `resetLevelsToBaseline`), movement, wakes, aim guides, energy ring |
| `src/wakeVfx.js` | `WakeRibbon` 2-layer wake (clean under-wash ribbon + instanced stylized foam puffs), bow spray, dual sailing flank wave crests, curling drift splash shield shader |
| `src/ai.js` | `updateShipAI`: steering, targeting, firing for non-player ships |
| `src/combat.js` | `CombatSystem`: broadsides (including Ironclad `linear`/`staggered`/`wedge`/`diagonal`/`ripple`/`random` patterns), mortar shots, cannonballs, bomber kegs, splash, wave bomb, VFX |
| `src/cover.js` | `CoverManager`: turtles, icebergs, pillars, blast-shadow rays, ship push-out |
| `src/delivery.js` | `DeliveryManager`: fixed harbor orders (`maxCargo - 4`), floating/towed cargo trailer chain, `MAX!` overflow detach, VIP auto-swap, struck-crate scatter + `14s` sinking timer, sequential upgrade cash-out into Cash & Score, enemy-towed VIP drops, time & boost pickups, hard wave timer |
| `src/crazyDelivery.js` | `CrazyDeliveryManager`: archipelago islands, pier harbors with 4× taller flashing beacons, reef obstacles, anchored mortar forts, drive-by broadside switches & 90°-rotating spike walls, dual timers (Master + Mission), obstacle-aware time budget, 3-tier delivery contracts + route-threat sampling + periodic Special Missions (`Island Defense`, `Alpha Bounty`), 3D overhead bow arrow, elastic tow train, Monster Hunt multiplier |
| `src/spawnField.js` | `SpawnFieldManager`: overlapping radial probability clusters (`gaussian` / `smoothstep` / `linear` with exact 2D disk integral), independent Sphere & Board centers, persistent obstacle-excluded slot homes, per-slot respawn timers + post-clear lull, forward-cone off-screen spawning + hysteresis despawn, route-threat evaluator, `localStorage` persistence (`broadside_spawn_map_v1_crazy`), and JSON import/export |
| `src/spawnMapEditor.js` | `SpawnMapEditor`: floating/draggable/resizable Developer Spawn Map Editor (`SPAWN MAP` button) with live additive radial heatmap, Sphere (Equirectangular / Ship-Centered) & Flat Board projections, click/double-click add, drag-move, drag-rim/wheel resize, per-cluster Inspector (`radius`, `peakDensity`, `falloff`, `maxActive`, `leashMult`, `respawnSec`, `hpMult`, `speedMult`, `damageMult`, `aggroRange`, `timeRewardBonus`), layer toggles, undo/redo, live Respawn, and JSON import/export |
| `src/monsters.js` | `MonsterManager`: bomb fish, fish schools, octopuses, jumping electric eels (launch & landing AoE shock zones), plus 1-draw-call shared instanced foam trail pool |
| `src/items.js` | `ItemManager`: buoys, weighted loot table, pickup |
| `src/hud.js` | `HudController`: DOM HUD, Cash & vertical left-side Upgrade Cash-Out Tray, off-screen directional edge arrows with distance fade, toasts, minimap canvas |
| `src/audio.js` | `sound`: WebAudio one-shots, mute |
| `src/environment.js` | Lights, studio IBL, both seas, islands, clouds, rain, lighthouse, braziers, cutaway slab |
| `src/islandTown.js` | `IslandTown`, `TOWN_SLOTS`, `TOWN_PALETTES`, `DISTRICT_RULES`: data-driven Townscaper-style growing Harbor Island town synced to Uber Delivery upgrades and deliveries |
| `src/water.js` | `createWaterMaterial`: lit ocean shader (foam web, shores, rain, waves) |
| `src/toon.js` | `toonMat` (PBR surface presets), `glowMat`, wet-line band, faint edge lines, `enableRealShadows` |
| `src/post.js` | `createPostPipeline`: MSAA HDR target, bloom, tilt-shift DOF, filmic grade |
| `src/style.css` | HUD, menus, debug panel |
| `index.html` | DOM for HUD, menus, and every debug control |
| `server.mjs` | Static server with `.webm`/`.mp4` MIME & HTTP `Range` support |

`toonMat` keeps its old name. It builds a `MeshStandardMaterial` with procedural mottling and bump, not cel shading. Presets: `stone`, `wood`, `cloth`, `metal`, `ice`, `gem`, `skin`.

## Ships and combat

A ship pose is `position`, `up`, and `forward`. Blue is the player side, yellow is the enemy side. `Ship.getMaxSpeed` and `Ship.getBallSpeed` read `shipSpeed` / `ballSpeed` for blue and `enemySpeed` / `enemyBallSpeed` for yellow, then apply upgrade levels.

Upgrades live on `ship.levels` and come from `ITEM_TYPES` in `config.js`: ship speed, reload, ball speed, cannons per side, blast radius, cannon range, plus one-shot repair and wave bomb. Levels cap at 8.

Firing: hold Q (port), E (starboard), Space (both), or the mouse on a side. `chargeState` in `main.js` oscillates the power bar; release calls `combat.fireBroadside`. Range scales with the charge. In Bomber Sea the shot is a wide blast that can hurt the shooter; `CoverManager.computeBlastShadow` casts 72 rays and cuts the blast off behind turtles, icebergs, pillars, and the bastion.

## Cover (Bomber Sea)

`CoverManager.populateBomberArena` fills the board. Turtles swim at `BASE_SHIP_STATS.turtleSpeed` plus a small per-turtle jitter; `setTurtleCount` adds or removes them live. Icebergs shatter in one blast and drop a pickup. Pillars are fixed stone stacks with a brazier.

## Rendering

`createEnvironment(scene, renderer)` builds a PMREM studio environment, a warm shadow-casting key (4096 map, frustum refit per topology), a cool fill, and a rim light. `enableRealShadows` marks every `MeshStandardMaterial` mesh under a newly added scene child as casting and receiving.

Water is one `MeshStandardMaterial` (`src/water.js`) with two defines: sphere (triplanar, island shores, 8 cloud dirs) and board (square, bastion shore, 4 clouds, glassy front lip). Palette is `createWaterPalette()` in `environment.js`.

`post.js` settings (`exposure`, `bloomStrength`, `vignette`, `focusRange`, `focusFalloff`, `maxBlur`) are code constants, not debug sliders. The canvas itself is not tone-mapped; the composite pass does ACES, the grade, and sRGB.

## Debug and saved state

The debug panel is `#debug-panel` in `index.html`. Slider keys are listed in `debugSliderKeys` in `main.js` and must exist on `DEFAULT_SHIP_STATS` with matching `dbg-<key>` / `val-<key>` elements. Checkboxes are wired separately (`rainEnabled`, `godMode`, the `enable*` enemy toggles).

Save writes `BASE_SHIP_STATS` to `localStorage` under `broadside_debug_tuning_v2_<mode>` (per game mode). Unknown or wrong-typed keys in old saves are ignored. Reset restores `getModeDefaults(mode)`.

Camera defaults persist separately: `broadside_default_camera_v2` (sphere) and `broadside_board_camera_v1` (board).

## Where to change things

| Want to… | Edit |
| --- | --- |
| Tune a default stat | `DEFAULT_SHIP_STATS` in `src/config.js`, and the matching slider `min`/`max`/`value` in `index.html` |
| Add a debug slider | Add the key to `DEFAULT_SHIP_STATS`, a row in `index.html`, and the key to `debugSliderKeys`. If it must apply mid-game (spawn/despawn), add a branch next to `enemyCount` / `turtleCount` in the slider handler |
| Add a pickup | `ITEM_TYPES` in `config.js`, then HUD level row in `index.html` and `hud.js` if it is a leveled stat |
| Change water look | `src/water.js` for pattern and waves, `createWaterPalette()` for colours |
| Change lighting, bloom, or DOF | Lights in `createEnvironment`, grade and lens in `src/post.js` `settings` |
| Change movement or collision | `src/planet.js` for the surface rules, `Ship.update` and `CoverManager.resolveShipCollisions` for who uses them |
| Add a monster | New class in `src/monsters.js`, a spawn path in `MonsterManager`, and an `enable*` flag if it should be togglable |
