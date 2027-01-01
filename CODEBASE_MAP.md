# Broadside Armada — Codebase Map

Vanilla JS + Three.js (r172, vendored) naval-combat prototype. No bundler, no framework, no test suite. `index.html` loads `src/main.js` as a module; Three is resolved through an import map to `vendor/three.module.min.js`.

`GAME_DESIGN.md` is a future-design backlog (town, fuel, fog of war, shipyard). None of that is implemented. This file describes the code that runs.

## Run

```bash
npm start          # node server.mjs, http://127.0.0.1:5173
```

`server.mjs` is a static file server with no-cache headers plus a shared local persistence API (`GET/POST /api/storage` backed by `saved_settings.json`). Open the page, pick a mode, press **Set Sail**. The gear button opens the debug panel. There is no build step; edit a file and reload.

## Frame

`src/main.js` owns the scene, renderer, camera, game state, input, and the animation loop. Each frame, while not paused:

1. `environment.update` — water time, clouds, rain, lighthouse, braziers
2. `coverManager.update` — turtles, icebergs, pillars (Bomber Sea only)
3. `updateShipAI` for every non-player ship (driven by `modeCfg.enemyBehavior.ship` + mode islands), then `ship.update` for every ship
4. `coverManager.resolveShipCollisions` and `crazyDelivery.resolveShipCollisions` (via `FieldObstacleManager`)
5. `combat.update` — projectiles, splashes, blast shadows (delegating mode-specific hits/blasts via `combat.setModeHooks`)
6. `monsters.update` — bomb fish, fish schools, octopuses, jumping electric eels, saw sharks, bullet turtles
7. `itemManager.update` — bobbing buoys, pickups, mode/monster-driven jewelry (`syncMonsterJewelry`, `syncSpikeWallGems`) & Gem Roulette gauge
8. `deliveryManager.update` / `crazyDelivery.update` / `spawnField.update` (driven by `modeCfg.spawnMap.enabled`)
9. wave check: when `modeCfg.gameplay.waveAutoSpawn` is enabled and no enemy ships or octopuses remain, the next wave spawns
10. `hud.update` — DOM HUD, radar (with generic `{ spawnField, obstacles, islands }` overlay)
11. camera framing, then `post.render` (HDR scene target, bloom, depth of field, grade)

```mermaid
flowchart LR
  html[index.html HUD and menus] --> main[src/main.js]
  modeCfg[modes/modeConfigs.js] --> main
  modeCfg --> ai[ai.js]
  modeCfg --> debug[debugPanel.js]
  modeCfg --> items[items.js]
  modeCfg --> monsters[monsters/monsterManager.js]
  main --> debug
  debug --> curveEd[curveEditor.js]
  debug --> spawnMap[spawnMapEditor.js]
  main --> env[environment.js]
  main --> ships[ship.js plus ai.js]
  main --> combat[combat.js]
  main --> monsters[monsters/monsterManager.js]
  monsters --> mTypes[monsters/bombFish, fishSchool, octopus, electricEel, sawShark, bulletTurtle]
  main --> items[items.js]
  main --> cover[cover.js]
  main --> delivery[delivery.js]
  main --> crazy[crazyDelivery.js]
  main --> neon[neonMode.js]
  main --> wake[wakeWorld.js]
  crazy --> obstacles[obstacles.js]
  main --> spawnField[spawnField.js]
  main --> hud[hud.js]
  env --> water[water.js]
  env --> toon[toon.js]
  env --> town[islandTown.js]
  main --> post[post.js]
  ships --> planet[planet.js]
  combat --> planet
  cover --> planet
  obstacles --> planet
  config[config.js] --> modeCfg
  config --> main
  config --> planet
```

## Modes and state

`mode` is `'skirmish' | 'solo' | 'bomber' | 'uber' | 'crazy' | 'neon' | 'wake'`. `phase` is `'menu' | 'playing' | 'paused' | 'gameover'`.

| Mode | Topology | What spawns |
| --- | --- | --- |
| Fleet Skirmish | sphere | Player, enemy ships, 2 blue allies, monsters with tethered back/Eel-midpoint prizes (power-up cap + `bonusPoints` gold stars, no ambient/ship-drop upgrades, prizes sink if monster dies) |
| Solo Captain | sphere | Player, enemy ships, monsters, pickups |
| Bomber Sea | flat board | Player flagship, wide self-hit blasts, turtles, icebergs, brazier pillars |
| Uber Delivery | sphere | Player flagship, fixed harbor delivery zone beside lighthouse island (`requiredQuota = maxCargo - 4`), towable cargo & enemy-towed VIP Cargo (VIP auto-swap on full, over-limit `MAX!` flash-detach, struck-crate scatter with `14s` sink timer), Cash + on-demand Harbor Upgrade Shop, sequential harbor upgrade cash-out, booster/time pickups, Ironclad Galleons & monsters, timed hard waves, Bomber Sea turquoise palette, intro tutorial video (`assets/uber_tutorial.webm`) |
| Crazy Delivery | sphere / toggleable board | Big archipelago (18 themed islands, reef pillars, `worldScale = 3.1`), *Crazy Taxi*-style dual timers (Master Clock + camera-space delivery countdown timer between ship & top HUD), obstacle-aware minimum delivery time, slot-backed overlapping radial probability spawn clusters (`spawnField.js` + floating `SPAWN MAP` editor), 2-state territory leash, seamless in-world glowing mission harbors (`$120`/`$260`/`$480` + periodic Boss Stages `🛡️ Island Defense` / `🐙 Alpha Bounty`) marked on HUD radar & price-badged screen-edge arrows (auto-starts on sail-in), non-blocking payout/fail banner, 3D overhead bow arrow, elastic tow train, Monster Hunt multiplier |
| Neon Mode | sphere | Midnight bioluminescent 18-island archipelago (`worldScale = 2.2`, HDR bloom & neon Voronoi ocean), 3 glowing Island Beacons per sector (`1.0×`/`1.5×`/`2.2×` Flux, permanent claimed sky spires), chain-combo scoring, magnetic Flux Shards, Boost Gates, 12 synergistic roguelite Relics (`Arc Capacitor`, `Plasma Wake`, `Volatile Fuse`, etc.), Neon Overdrive (`F`/`Shift`), eclipse **Sector Leviathan** boss fights, and post-boss **Extraction Portal (2.0× Victory Bonus) vs Greed Loop** |
| Wake the World | sphere | Nintendo-style toybox voyage (`worldScale = 1.9`) transforming a stormy twilight ocean planet into golden *Wind Waker* sunshine: splash/tap Bomb Fish dizzy & bowl them like shells, lasso & tow Electric Eels to Dark Lighthouses, bait Saw Sharks through Iron Sea-Gates, Drift-Splash Volcano Lava Vents, shatter Crystal Bell Locks, defeat the **3-Heart Storm Kraken**, and earn **Medals** (`Pacifist Captain`, `Bowling Ace`, etc.) |

The menu background is a live demo (`startBackgroundDemo`): AI ships sail with no player. Changing the mode button while on the menu rebuilds that demo.

`applyModeTopology` switches `planet.js` and the environment together and restores the saved camera for that topology.

## Dual topology

`src/planet.js` is the only place that knows whether the sea is a sphere or a square board. Everything else calls it.

- Sphere: positions are `up * planetRadius`. Distances are great-circle arcs. `advanceWorldPose`, `worldTangentDirection`, and `setSurfaceQuaternion` keep ships on the surface.
- Board: positions are `(x, 0, z)` inside `±getBoardHalfSize()` (base 54, times `worldScale`). Walls bounce or clamp. The corner at `(-half + 7.5, -half + 7.5)` is the harbor bastion and is solid.

`worldScale` (debug slider, 0.55–12.0) rescales both. Live changes go through `applyWorldScaleLive` in `main.js`, which tells the environment, cover, monsters, and every ship to resnap.

## Modules

| File | Role |
| --- | --- |
| `src/main.js` | Scene, animation loop, input, mode orchestration, waves, camera |
| `src/modes/modeConfigs.js` | Declarative per-mode registry (`MODE_CONFIGS`), `DEFAULT_SHIP_BEHAVIOR`, `DEFAULT_MONSTER_JEWELRY_RULES` (`normalizeMonsterLootConfig`, `getMonsterJewelryRule`, `getEntityGemRate`), `getModeConfig`, `getModeIslands`, `resolveModeTopology`, `getModeCurveDefs`, and unified `evaluateModeCurves` |
| `src/config.js` | `BASE_SHIP_STATS`, `DEFAULT_SHIP_STATS`, `PLAYER_SHIP_TYPES`, `SHIP_TAB_KEYS`, `shipTypeProfiles` (`saveCurrentShipProfile`, `switchPlayerShipType`), `DIFFICULTY_CURVE_DEFS`, `MODE_CURVE_OVERRIDES`, `MODE_UNLOCK_OVERRIDES`, `ITEM_TYPES`, `ISLANDS`, `CRAZY_ISLAND_DEFS`, `ISLAND_THEMES`, `MAX_WATER_ISLANDS = 48`, planet radius, `localStorage` + explicit `/api/storage` shared sync (`hydrateSharedStorageFromServer`, `syncStorageToServer`) |
| `src/islandField.js` | `IslandFieldManager`: scale-invariant archipelago manager (unit `dir` + `boardFrac` coords, never world meters), island-local `customCorals` (`addCustomCoral`, `removeCustomCoralsInRadius`, `clearCustomCorals`), add/remove/duplicate/move/edit islands (`2..48`), farthest-point sphere `+Add N` generator, live pairwise clearance/overlap checks, undo/redo, `localStorage` draft + explicit `/api/storage` named save slots, JSON import/export, zero-regression in-place sync into `CRAZY_ISLANDS` |
| `src/islandEditorPanel.js` | `IslandEditorController`: UI & canvas interaction for Island Editor mode (add/drag islands, live pier rotation, **`🪸 Paint Coral`** 3D brush mode with Paint/Erase/Clear, live `Brush Size`/`Coral Scale`/`Spikiness` sliders & swatches, theme/color/radius/height/palms/lighthouse inspector, scale-invariant angular `θ°` & meter readouts, overlap warnings, named save/load drawer) |
| `src/globeLiveOverlay.js` | `GlobeLiveOverlay`: 3D in-world Live Edit overlay rendering curved geodesic rings, soft fills, pier ticks, overlap rings, and distance-scaled billboard labels for all visible islands & clusters directly on the globe/board, plus surface raycast picking & dragging |
| `src/debugPanel.js` | `DebugPanelController`: `#debug-panel` tabs (`WORLD`, `OCEAN`, `SHIP`, `OBSTACLES`, `MONSTERS`, `BULLET FISH`, `ENEMY SHIPS`, `ITEMS`, `CURVES`, `SPAWN MAP`), sliders & toggles (auto-saving on `change`), Save/Reset, per-ship-type profile switching, floating `DifficultyCurveEditor` & `SpawnMapEditor` windows (including **`⧉ Pop Out` / `↙ Dock`** separate OS window), live category counts, debug keyboard shortcuts |
| `src/curveEditor.js` | `DifficultyCurveEditor`: mode-configurable (`setModeConfig`) floating/scalable multi-channel progression curve graph (`CURVES` tab) with per-enemy unlock tracks, double-click intervals, and left-margin click-to-spawn icons |
| `src/tutorialRecorder.js` | Lazy-loaded (`?recordTutorial=1`) choreographed Uber Delivery tutorial video recorder (`assets/uber_tutorial.webm`) |
| `src/planet.js` | Topology switch and all surface math |
| `src/ship.js` | `Ship`: dual player ship types (`broadside` Frigate & `bowCannon` Vanguard via `setShipType`), hull mesh (including Ironclad Galleon & armored bow-cannon turret), `bowChargeVfx` inward energy-sucking charge vortex, stats, upgrades (`damage`, `maxHp`, `splashShield`, `resetLevelsToBaseline`), post-hit `invulnTimer` blink (`hitInvulnDuration`), electric stun VFX (`{ electric: true }` crackling lightning bolts/rings/sparks + hull strobe/jitter), movement, wakes, aim guides (side & forward parabolic), energy ring |
| `src/wakeVfx.js` | `WakeRibbon` 2-layer wake (clean under-wash ribbon + instanced stylized foam puffs), bow spray, dual sailing flank wave crests, curling drift splash shield shader |
| `src/ai.js` | `updateShipAI`: config-driven steering, targeting, firing, and multi-island avoidance (both Sphere & Board) reading `modeCtx.shipBehavior` & `modeCtx.islands` |
| `src/combat.js` | `CombatSystem`: broadsides (including Ironclad patterns), charged front bow cannon (`side === 'bow'` scaled projectile, muzzle shockwave, double-ring impact, `1.0×→1.85×` blast, `1.0×→2.4×` damage), mortar shots, cannonballs, bomber kegs, splash, wave bomb, VFX, and mode-agnostic hook dispatch (`setModeHooks`, `checkBombFishContact`) |
| `src/cover.js` | `CoverManager`: turtles, icebergs, pillars, blast-shadow rays, ship push-out (Bomber Sea) |
| `src/obstacles.js` | `FieldObstacleManager`: mode-agnostic field obstacles synced incrementally per cluster from any `SpawnFieldManager` — Reef Pillars, Rotating Spike Walls (`switch`/`interval`/`constant` with pre-rotation crystal blink on `interval`, proportional `minDistMult` spacing, live in-place `updateSpikeClusterLive()`, push-out + damage on collision, and player pass-through while `invulnTimer > 0`) + Broadside Switches, Anchored Mortar Forts, and Erupting **Volcanoes** (periodic rumble/lava telegraph launching multiple flaming stones via `fireMortarShot`) |
| `src/delivery.js` | `DeliveryManager`: fixed harbor orders (`maxCargo - 4`), floating/towed cargo trailer chain, `MAX!` overflow detach, VIP auto-swap, struck-crate scatter + `14s` sinking timer, sequential upgrade cash-out into Cash & Score, enemy-towed VIP drops, time & boost pickups, hard wave timer |
| `src/crazyDelivery.js` | `CrazyDeliveryManager`: archipelago islands, glowing mission harbors (`startMissionFromHarbor`, `getMissionTargetsForHud`) with price signs & single destination glow once picked, delegates field obstacles to `FieldObstacleManager`, dual timers (Master + Mission), obstacle-aware leg-2 time budget, periodic Boss Stages (`Island Defense`, `Alpha Bounty`), 3D overhead bow arrow, elastic tow train, Monster Hunt multiplier |
| `src/neonMode.js` | `NeonModeManager`, `NEON_RELICS`: Neon Mode bioluminescent extraction & chain-reaction roguelite — 3-tier Island Beacons, claimed sky spires, Boost Gates, Magnetic Flux Shards, 3D jagged chain lightning & resonance arcs, Wake Mines, 12 roguelite relics, Overdrive, eclipse Leviathan boss fights, and Extraction Portal / Greed Loop |
| `src/wakeWorld.js` | `WakeWorldManager`, `WAKE_MEDALS`: Nintendo-style *Wake the World* toybox adventure — 5 awakening island shrines (Cracked Vault, Dark Lighthouse, Volcano Vents, Iron Sea-Gate, Crystal Bell Reef), dizzy/bowled Bomb Fish, towed Electric Eels, Saw Shark gate slicing, Jet Slipstream Hoops, storm-to-sunshine planet transformation, 3-Heart Storm Kraken finale, and Medal mastery |
| `src/spawnField.js` | `SpawnFieldManager`: mode-parameterized (`setModeConfig`) overlapping radial probability clusters (`gaussian` / `smoothstep` / `linear` with exact 2D disk integral), speed- & map-size-scaled procedural ocean generator (`computeProceduralMetrics`, `generateProceduralSpawnClusters`), independent Sphere & Board centers, ship-relative Forward Ship-Window Density Field (`_sampleForwardPointInCluster`, rim-to-core `localDesired` scaling), persistent obstacle-excluded slot homes for obstacles, live ship-location helpers (`worldPointToCoords`, `getClustersAtPoint`, `spawnClusterImmediate`), per-slot respawn timers + post-clear lull, hysteresis despawn, route-threat evaluator, per-mode `localStorage` + `/api/storage` persistence, multi-file named save slots (`savedSlotsKey`), and JSON bundle import/export |
| `src/spawnMapEditor.js` | `SpawnMapEditor`: unified floating/draggable/resizable (and pop-out OS window capable) Developer Map Editor (`SPAWN MAP` & `🏝️ Island Editor` buttons) with a single shared toolbar (`⛵ Live`, `📍 Here`, `🧭 Ahead`, `🚀 Go To`, `↺/↻`, `Save/Files/Import/Export/Default`) and 4 right-pane tabs (**`🏝️ Islands` | `🪨 Obstacles` | `👾 Monsters` | `⛵ Ships`**), each with a visibility checkbox, delegating island editing to `IslandEditorController` |
| `src/monsters.js` | Barrel re-export for `MonsterManager` and all monster classes |
| `src/monsters/monsterManager.js` | `MonsterManager`: ambient/field-coordinated monster lifecycle (`update(dt, time, ctx)`), reusable object pools (`this.pools` / `_releaseToPool` for `smallBombFish`, `largeBombFish`, `octopus`, `electricEel`, `sawShark`, `fishSchool`, `bulletTurtle`), rule-driven tethered prizes (`_maybeAttachMonsterPrize`), splash-shield knockback/stun, death loot & blast chains, 1-draw-call instanced foam trail pool |
| `src/monsters/bombFish.js` | `BombFish`: small & large homing explosive sea mines |
| `src/monsters/fishSchool.js` | `FishSchool`: V-shape & I-shape dashing fish formations |
| `src/monsters/octopus.js` | `Octopus`: articulated 7-segment tentacle Kraken mini-boss with slam telegraph & loot drops |
| `src/monsters/electricEel.js` | `ElectricEel`: predictive jumping eel with launch & landing AoE shock rings, electric spikes, trails, and electric stun (`applyStun(..., { electric: true })`, clearing player invulnerability so enemies can hit while stunned) |
| `src/monsters/sawShark.js` | `SawShark`: armored circular-saw shark rising in clusters with adjustable front vision cone (`50°` default), blind-spot crit bonus, optional pack alert, and straight-line hydro-jet rocket detonation |
| `src/monsters/bulletTurtle.js` | `BulletTurtlePack`: armored carrier turtle pack launching baby bullet turtles toward the player |
| `src/monsters/shared.js` | Shared monster scratch vectors, warning ring/fill geometries, health bar sprites, and stun ring visuals |
| `src/items.js` | `ItemManager`: buoys, weighted loot table, pickup (blocked while player `invulnTimer > 0`), 3D faceted Sea Gems, mode- & monster-rule-driven jewelry (`syncMonsterJewelry`: pair gems for pair-eligible monsters, per-leap launch→landing midpoint gems for Electric Eels via `attachEelLeapGem`), tethered monster-back prizes (`spawnMonsterPrize`), Spike-Wall tip-pair prizes (`syncSpikeWallGems`, `attachSpikeTipPairGem`), `sinkPrizesForOwner`, `countActivePowerUps`, `5s` respawn |
| `src/hud.js` | `HudController`: DOM HUD, Cash & vertical left-side Upgrade Cash-Out Tray, Crazy Delivery camera-space countdown timer (`#crazy-countdown-hud`) & non-blocking receipt banner (`#crazy-payout-toast`), price-badged off-screen directional edge arrows, toasts, Sphere & Board minimap canvas with generic `{ spawnField, obstacles, islands }` radar overlay |
| `src/audio.js` | `sound`: WebAudio one-shots, mute |
| `src/environment.js` | Lights, studio IBL, both seas, separate `baseIslandsGroup` vs `crazyIslandsGroup` (`rebuildCrazyIslands`, `updateIslandPose`, independent `crazyAnimated`), clouds, rain, lighthouse, braziers, cutaway slab |
| `src/islandTown.js` | `IslandTown`, `TOWN_SLOTS`, `TOWN_PALETTES`, `DISTRICT_RULES`: data-driven Townscaper-style growing Harbor Island town synced to Uber Delivery upgrades and deliveries |
| `src/water.js` | `createWaterMaterial`: lit ocean shader (foam web, shores for up to **48** packed `vec4 uIslands[48]` islands, rain, waves, `uSunGlare`, `uFresnel`, `uRoughness` glare/reflection controls) |
| `src/toon.js` | `toonMat` (PBR surface presets), `glowMat`, wet-line band, faint edge lines, `enableRealShadows` |
| `src/post.js` | `createPostPipeline`: MSAA HDR target, bloom, tilt-shift DOF, filmic grade |
| `src/style.css` | HUD, menus, debug panel, multi-file saves drawer, pop-out Spawn Map styles |
| `index.html` | DOM for HUD, menus, and every debug control (`OCEAN`, `SHIP`, etc.) |
| `server.mjs` | Static server with `.webm`/`.mp4` MIME, HTTP `Range` support, and `/api/storage` shared JSON persistence (`saved_settings.json`) |

`toonMat` keeps its old name. It builds a `MeshStandardMaterial` with procedural mottling and bump, not cel shading. Presets: `stone`, `wood`, `cloth`, `metal`, `ice`, `gem`, `skin`.

## Ships and combat

A ship pose is `position`, `up`, and `forward`. Blue is the player side, yellow is the enemy side. `Ship.getMaxSpeed` and `Ship.getBallSpeed` read `shipSpeed` / `ballSpeed` for blue and `enemySpeed` / `enemyBallSpeed` for yellow, then apply upgrade levels.

Upgrades live on `ship.levels` and come from `ITEM_TYPES` in `config.js`: ship speed, reload, ball speed, cannons per side, blast radius, cannon range, plus one-shot repair and wave bomb. Levels cap at 8.

Firing:
- **Broadside Frigate (`broadside`):** hold **Q** (port), **E** (starboard), or **Left Mouse Button** on a side (`Space` activates **boost**). `chargeState` in `main.js` oscillates the power bar; release calls `combat.fireBroadside`.
- **Bow Cannon Vanguard (`bowCannon`):** hold **Q**, **E**, or **Left Mouse Button** to charge the inward energy-sucking vortex at the front muzzle and expand the forward parabolic preview guide (Cyan → Gold → Hot Orange-Gold); release fires a charged front shot (`1.0×→1.85×` blast radius, `1.0×→2.4×` damage).

In Bomber Sea the shot is a wide blast that can hurt the shooter; `CoverManager.computeBlastShadow` casts 72 rays and cuts the blast off behind turtles, icebergs, pillars, and the bastion.

## Cover (Bomber Sea)

`CoverManager.populateBomberArena` fills the board. Turtles swim at `BASE_SHIP_STATS.turtleSpeed` plus a small per-turtle jitter; `setTurtleCount` adds or removes them live. Icebergs shatter in one blast and drop a pickup. Pillars are fixed stone stacks with a brazier.

## Rendering

`createEnvironment(scene, renderer)` builds a PMREM studio environment, a warm shadow-casting key (4096 map, frustum refit per topology), a cool fill, and a rim light. `enableRealShadows` marks every `MeshStandardMaterial` mesh under a newly added scene child as casting and receiving.

Water is one `MeshStandardMaterial` (`src/water.js`) with two defines: sphere (triplanar, island shores, 8 cloud dirs) and board (square, bastion shore, 4 clouds, glassy front lip). Palette is `createWaterPalette()` in `environment.js`.

`post.js` settings (`exposure`, `bloomStrength`, `vignette`, `focusRange`, `focusFalloff`, `maxBlur`) are code constants, not debug sliders. The canvas itself is not tone-mapped; the composite pass does ACES, the grade, and sRGB.

## Debug and saved state

The debug panel is `#debug-panel` in `index.html`, managed by `DebugPanelController` in `src/debugPanel.js`. Slider keys are listed in `DEBUG_SLIDER_KEYS` in `src/debugPanel.js` and must exist on `DEFAULT_SHIP_STATS` with matching `dbg-<key>` / `val-<key>` elements. Checkboxes are wired separately (`rainEnabled`, `godMode`, the `enable*` enemy toggles).

Save writes `BASE_SHIP_STATS` (including per-ship-type `shipTypeProfiles` for all 18 **`SHIP`**-tab keys) to `localStorage` under `broadside_debug_tuning_v2_<mode>` (per game mode) and mirrors it to `saved_settings.json` via `POST /api/storage` so Chrome, Edge, and Antigravity share the same settings. Sliders, toggles, and dropdowns auto-save on `change`. Unknown or wrong-typed keys in old saves are ignored. Reset restores `getModeDefaults(mode)`.

Camera defaults persist separately: `broadside_default_camera_v2` (sphere) and `broadside_board_camera_v1` (board).

## Where to change things

| Want to… | Edit |
| --- | --- |
| Add a new game mode | Add an entry to `MODE_CONFIGS` in `src/modes/modeConfigs.js` (world, gameplay, `enemyBehavior`, `curves`, `spawnMap`), optional default/curve overrides in `src/config.js`, and a mode selector button in `index.html` |
| Tune a default stat | `DEFAULT_SHIP_STATS` (or `MODE_DEFAULT_OVERRIDES`) in `src/config.js`, and the matching slider `min`/`max`/`value` in `index.html` |
| Add a debug slider | Add the key to `DEFAULT_SHIP_STATS`, a row in `index.html`, and the key to `DEBUG_SLIDER_KEYS` in `src/debugPanel.js`. If it must apply mid-game (spawn/despawn), add a branch in `DebugPanelController` |
| Add a pickup | `ITEM_TYPES` in `config.js`, then HUD level row in `index.html` and `hud.js` if it is a leveled stat |
| Change water look | `src/water.js` for pattern and waves, `createWaterPalette()` for colours |
| Change lighting, bloom, or DOF | Lights in `createEnvironment`, grade and lens in `src/post.js` `settings` |
| Change movement or collision | `src/planet.js` for the surface rules, `Ship.update`, `CoverManager.resolveShipCollisions`, and `FieldObstacleManager.resolveShipCollisions` |
| Add a monster | New class in `src/monsters/<name>.js`, wire it into `src/monsters/monsterManager.js` and `src/monsters.js`, add a jewelry rule in `DEFAULT_MONSTER_JEWELRY_RULES` (`src/modes/modeConfigs.js`), and add an `enable*` flag if togglable |
| Change jewelry / Sea Gem rules | `DEFAULT_MONSTER_JEWELRY_RULES` and per-mode `MODE_CONFIGS[mode].monsterLoot` (`pairGems`, `tetheredPrizes`, `spikeWallGems`, `monsters` overrides) in `src/modes/modeConfigs.js`, plus `syncMonsterJewelry` in `src/items.js` |
