# Broadside Armada — Unity Porting Plan

This document is the engineering blueprint for porting **Broadside Armada** (with **Uber Delivery** as the primary ship-ready mode, plus the shared dual-topology naval combat core) from the current Vanilla JS + Three.js prototype into **Unity 6 (URP 3D)**.

Every system, formula, and edge case below is derived directly from the verified prototype codebase ([`CODEBASE_MAP.md`](./CODEBASE_MAP.md)).

---

## 1. Target Engine, Render Pipeline & Packages

Per Unity 6 best practices (read via `using-unity` → `new-unity-project` & `ui`):

| Layer | Choice | Why |
| --- | --- | --- |
| **Unity Version** | **Unity 6 LTS (`latest`)** | Modern URP Render Graph, `ObjectPool<T>`, UI Toolkit `CreateGUI`, Web/Desktop build improvements. (Built-in RP is deprecated from 6.5 and removed in 6.7.) |
| **Template / Pipeline** | **3D (URP)** (`--template 3d`) | Custom ocean/wake shaders via Shader Graph + HLSL, MSAA HDR target, Volume Post-Processing (ACES Tonemapping, Bloom, Bokeh/Tilt-Shift Depth of Field, Vignette). |
| **Input** | **Input System** (`com.unity.inputsystem`) | Clean action maps for `Throttle (W/S)`, `Steer (A/D)`, `Boost (Space)`, `BroadsidePort (Q)`, `BroadsideStarboard (E)`, `PointerAim`, `CameraOrbit (Alt+Drag / MMB)`, `CameraZoom (Scroll)`—plus instant Gamepad/Steam Deck support. |
| **Camera** | **Cinemachine 3** (`com.unity.cinemachine`) | Custom spherical parallel-transport extension + Cinemachine Impulse for cannon recoil & explosion shake. |
| **Runtime Game UI** | **uGUI + TextMeshPro** (`com.unity.ugui`) | Mature, fast Screen-Space HUD (scoreboards, rolling Cash counter, vertical Upgrade Cash-Out Tray, Harbor Shop, `EdgeIndicatorCanvas`) + World-Space TMP badges (`+bonus`, `MAX!`, `14s` rescue timer, `+$25` floats). |
| **Developer / Editor UI** | **UI Toolkit (`ui-uitk`)** | Ideal for porting the floating **Difficulty Curve & Enemy Unlock Timeline Editor** (`curveEditor.js`) as a dockable Unity `EditorWindow` (with native `Undo.RecordObject`), while keeping a lightweight runtime debug drawer for builds. |
| **Tutorial Playback** | **Unity `VideoPlayer` + `RenderTexture`** | Plays the recorded tutorial clip (`uber_tutorial.webm` / transcoded `.mp4` for cross-platform Safari/iOS compatibility) inside `#tutorial-modal` on first Uber Delivery launch. |
| **Live Services (Optional)** | **Unity Gaming Services** (`Authentication` + `Leaderboards`) | Drop-in upgrade from the prototype's `localStorage` per-mode leaderboard when ready to publish. |

---

## 2. File-by-File Module Translation Map (`Three.js` → `Unity C#`)

| Prototype File | Unity Equivalent(s) | Key Implementation Notes |
| --- | --- | --- |
| `src/config.js` | `ShipStatsConfigSO.cs`, `DifficultyProfileSO.cs`, `ItemCatalogSO.cs` | Replace mutable `BASE_SHIP_STATS` with `ScriptableObject` assets + a runtime `GameplayTuningState` clone so debug edits don't dirty git assets unless saved. |
| `src/planet.js` | `IWorldTopology.cs`, `SphereTopology.cs`, `BoardTopology.cs` | **Critical:** Keep custom surface manifold math (`up`, `forward`, great-circle distance, tangent vectors). Do **not** rely on default `-Y` PhysX gravity or `NavMesh` on the sphere. |
| `src/ship.js` | `ShipController.cs`, `ShipStats.cs`, `ShipVisuals.cs`, `SplashShieldEmitter.cs` | Prefab variants for `PlayerFlagship`, `PirateShip`, `AllyShip`, and `IroncladGalleon`. Dynamic cannon mount points rebuild from `CannonCount`. |
| `src/wakeVfx.js` | `WakeRibbonMesh.cs`, `ShipFoamParticles` (Prefab), `WaveCrest.shader` | Layer 1: 64-sample Catmull-Rom sphere-snapped ribbon `Mesh`. Layer 2: Unity `ParticleSystem` (world-space tangent billboards, white → ice-blue fade). Layer 3: Dual hull side wave crests + spawned drift shield segments. |
| `src/combat.js` | `CombatManager.cs`, `ProjectilePool.cs`, `IroncladPatternSolver.cs` | Pooled cannonballs, kegs, splash crowns, and blast rings. Supports all 6 Ironclad broadside patterns (`Linear`, `Staggered`, `Wedge`, `Diagonal`, `Ripple`, `Random`). |
| `src/ai.js` | `ShipAIAgent.cs` | Broadside range-keeping (`0.65 * cannonRange`), island/bastion avoidance, lead-angle broadside firing, item opportunism. |
| `src/delivery.js` | `DeliveryManager.cs`, `CargoCrate.cs`, `HarborZone.cs` | Towed trailer chain, `maxCargo - 4` quota, compounded extra/VIP scoring, `MAX!` overflow flash-detach, auto VIP swap, single-crate destruction + trailing scatter/sink timer, sequential harbor upgrade cash-out. |
| `src/monsters.js` | `MonsterManager.cs`, `BombFish.cs`, `FishSchool.cs`, `OctopusBoss.cs` | Pooled monsters + shared world-space `ParticleSystem` emitting 3× wide stylized foam puffs for all active sea creatures. |
| `src/items.js` | `ItemManager.cs`, `PickupBuoy.cs` | Weighted loot table, ambient ocean spawning + `flyToPlayer` eased arc on enemy drops (with lingering spawn pause before magnet pull). |
| `src/cover.js` | `CoverManager.cs`, `BlastShadowCaster.cs` | Bomber Sea turtles, shatterable icebergs, brazier pillars, and 72-ray radial blast shadow polygon clipping. |
| `src/water.js` + `environment.js` | `StylizedOcean.shadergraph` + `OceanVoronoi.hlsl`, `PlanetEnvironment.cs` | Triplanar Voronoi foam web, scalloped island shoreline foam, 8 orbiting clouds with projected shadows + rain rings, lighthouse beam, Bomber Sea turquoise palette for Uber Delivery. |
| `src/toon.js` | `StylizedSurface.shadergraph` | Procedural mottled PBR presets (`Wood`, `Stone`, `Metal`, `Cloth`, `Ice`, `Gem`) + wet waterline band + subtle edge highlights. |
| `src/post.js` | URP `Global Volume` Profile (`NavalPostProfile.asset`) | MSAA 4× HDR, Bloom, Tilt-Shift / Bokeh Depth of Field driven by camera-to-focus distance, Vignette, ACES Filmic grading. |
| `src/hud.js` | `HudPresenter.cs`, `EdgeIndicatorOverlay.cs`, `MinimapRenderer.cs`, `HarborShopUI.cs` | Rolling Cash readout, vertical left-side Upgrade Cash-Out Tray with `+$25` float pops, off-screen directional arrows with `0.48 * maxDist` fade threshold, Harbor Shop modal. |
| `src/curveEditor.js` | `DifficultyCurveEditorWindow.cs` (Editor) + `RuntimeDebugPanel.cs` | Multi-curve graph, range repeat with Y-offset, right-click curve duplication, undo/redo, per-enemy unlock tracks, double-click spawn intervals, left-column click-to-spawn icons. |
| `src/audio.js` | `ProceduralSfxPlayer.cs` / `AudioManager.cs` + `AudioMixer` | Start with procedural `OnAudioFilterRead` or baked WAV clips routed through `SFX` / `UI` / `Ambience` mixer groups. |

---

## 3. Deep-Dive on the 5 Core Systems (Avoid Common Porting Traps)

### 3.1 Dual-Topology Surface Math (`planet.js` → C#)
- **Why custom math beats PhysX rigidbodies on the globe:** All gameplay happens on a 2D surface manifold (either a sphere of radius `R = 64 * worldScale` or a flat square board `±54 * worldScale`). Keeping `Position`, `Up`, and `Forward` as orthonormal vectors updated via `SphereTopology.AdvancePose(ref up, ref forward, speed * dt, radius)` and `transform.rotation = Quaternion.LookRotation(forward, up)` guarantees zero physics jitter, zero pole gimbal lock, and identical gameplay feel across Sphere and Board modes.
- **Collision checks:** Keep surface-arc distance checks (`SphereTopology.WorldSurfaceDistance(a, b) = acos(clamp(dot(aNorm, bNorm), -1, 1)) * R`), preserving the tuned collision radii (`+10%` enemy hull radius, `+15%` pickup radius).
- **Mouse Broadside Aiming (`getAimForClientPoint`):**
  - Place **one** `SphereCollider` (radius `R`, layer `WaterSurface`) at `(0,0,0)` for `Physics.Raycast(cam.ScreenPointToRay(mousePos), out hit, maxDist, waterMask)`.
  - Because `Physics.Raycast` against a sphere from outside always returns the **nearest (front-hemisphere) intersection**, it naturally prevents selecting the back side of the planet! Keep the screen-space bow-line cross-product (`portCross` vs `mouseCross`) to pick Port vs. Starboard and `rayDist < 4.0f` on the ship to cancel the shot.

### 3.2 Spherical Parallel-Transport Camera (`SphericalOrbitCamera.cs`)
- Do **not** use `Vector3.up` as the camera's world up in Sphere mode—it causes violent camera flips near the North/South poles!
- Port the exact 4-line parallel-transport frame from `src/main.js`:
  ```csharp
  Vector3 prevUp = _camUp;
  _camUp = Vector3.Slerp(_camUp, player.Up, 1f - Mathf.Exp(-4.8f * dt)).normalized;
  Quaternion delta = Quaternion.FromToRotation(prevUp, _camUp);
  _camRefFwd = Vector3.ProjectOnPlane(delta * _camRefFwd, _camUp).normalized;
  ```
- Ignore scroll-wheel zoom whenever `EventSystem.current.IsPointerOverGameObject()` is true over UI panels/modals.

### 3.3 2-Layer Stylized Wake & Drift Wave Splash Shield
- **Under-Wash Ribbon (`WakeRibbonMesh.cs`):** Preallocate a fixed `Vector3[maxVerts]`, `Vector2[maxVerts]`, `Color32[maxVerts]` buffer (zero GC per frame) evaluated along a 64-control-point Catmull-Rom spline (`SUBDIV = 3`), projecting each cross-section `±halfW` onto the sphere surface at `R + 0.16f`. Width and lifetime scale with `cargoLoad` (`1 + cargoLoad * 1.45f`) and `1.35f` on Ironclad Galleons.
- **Stylized Foam Puffs (`ParticleSystem`):**
  - Bake the procedural 5-lobe cel-shaded puff (`#ffffff` core + `#c8e9ff` rim) into a crisp `128×128` PNG sprite (`FoamPuff.png`).
  - Use a World-Space `ParticleSystem` (`Render Alignment = Local` rotated flat to the water tangent normal via `ParticleSystem.Emit(EmitParams)`): `3.9s` lifetime, bright white → soft ice-blue (`#a8d8ff`) over lifetime, quadratic alpha fade `(1 - t)^2.1` so tails never cut off abruptly.
  - Reuse a second lightweight `ParticleSystem` for **Monster Wakes** (`3×` wide puffs for Small/Large Bomb Fish, Fish Schools, and Octopuses = 1 batched draw call).
- **Sailing Side Crests & Drift Wave Splash Shield (`WaveCrest.shader`):**
  - Port `getWaveCrestGeometry()` (16×10 arched/curled grid) as a static procedural `Mesh`.
  - Attach two small continuous visual-only crests (`scale ~0.28–0.50`) to every ship's port & starboard bow flanks while `speed > 0.8`.
  - When `isBoosting` and continuous turn angle exceeds `splashMinAngle` (`35°`), spawn world-space Drift Wave Splash Shield segments (`radius = baseSplashRadius * (1 + (splashShieldLv - 1) * 0.18f)`) that block enemy blasts/flames and push back + stun enemies/monsters for `splashStunDuration` (`2.5s`).

### 3.4 Uber Delivery Rules & Harbor Economy Checklist
Port every rule below into `DeliveryManager.cs` so gameplay parity is 100%:
1. **Capacity & Quota:** `MaxCargo = uberMaxCargo (7) + (permLevels.maxCargo - 1)`. Mission quota is always `Max(1, MaxCargo - 4)` (`3` at start, leaving room for `4` high-multiplier bonus crates).
2. **Cargo Drag:** `cargoSpeedMult = Mathf.Max(0.52f, 1f - train.Count * uberCargoDrag)`.
3. **Compounded Extra + VIP Scoring:**
   - Base points table (`3→15, 4→26, 5→40, 6→60, 7→85, 8→115, 9→150, >9 → +40/crate`).
   - Extra crates compound sequentially (`+1st: ×1.5`, `+2nd: ×1.75`, `+3rd+: ×2.0` added onto running total), then multiplied by `(1 + vipCount * uberVipBonus)`. Display live `+bonus` world-space badge above each extra/VIP towed crate.
4. **Full-Train Interactions:**
   - **Regular crate when full:** Attaches to tail in `overflowCrates` for `0.9s`, flashes red/white (`MAX!`), flashes tow rope red, then detaches with `2.8s` `rejectCooldown`.
   - **VIP crate when full (floating pickup OR sunk enemy VIP drop):** Automatically releases the last non-VIP crate from `train` back into the sea (`_releaseLastRegularCrate`) and attaches the `★ VIP` crate.
5. **Struck Crate & Scatter/Sink (`_breakTrainAt`):**
   - Enemy blast, Bomb Fish contact (not player-shot detonation!), or enemy ship ram destroys **only** the struck crate `hitIdx`.
   - All crates behind `hitIdx` fan outward (`8–13` units, damped) with a **`14s` rescue countdown** (`14s` → red blink at `≤4s` → tilts & sinks beneath waves).
   - **VIP Soft-Lock Guard:** If total VIPs in play (`towed + free + enemyTows`) ever drops below `requiredVipQuota`, spawn a replacement VIP crate.
6. **Shipment Timer:**
   - Computed from nearest-neighbor greedy route across `requiredQuota` crates + return to Harbor divided by **permanent baseline** ship speed (`permLevels.shipSpeed`), scaled by `uberTimeBufferMult (1.25×) + requiredVipQuota * 10s + 12s`.
   - Enemy/monster kills drop magnetized `+Time` buoys (capped at `orderTimeLimit`).
   - Urgent warning (enlarged pulsing red timer + screen vignette) triggers when `orderTimeLeft <= Max(5s, timeToHarbor * 1.3)`.
7. **Sequential Harbor Cash-Out & On-Demand Shop (`🛒 SHOP`):**
   - Docking does **not** pop up a blocking modal: crates fly into the harbor awarding `Score` + `Cash`, followed one-by-one (`0.24s` step) by temporary sea upgrades ticking down on the left-side vertical **Upgrade Tray** (`×2 → ×1 → ×0`), popping `+$25` while the **CASH** counter rolls up smoothly.
   - Picking up a `Lv.8` maxed stat buoy banks `+$25` Cash & `+25 PTS` immediately.
   - Clicking `🛒 SHOP` pauses simulation (while keeping water & harbor VFX alive) to buy permanent upgrades: `Extra Cannon`, `Cannon Damage`, `Reload Speed`, `Cannon Range`, `Ball Speed`, `Blast Radius`, `Ship Speed`, `Splash Shield`, `Cargo Capacity`, `Max Hull`, plus instant `Repair Hull` and `Refill Boost`.

### 3.5 Ironclad Galleon & Difficulty Curve Tooling
- **Ironclad Config (`IroncladStatsSO` + Debug Tab):** Dedicated tuning for `Speed (3.8)`, `ReloadTime (2.6s)`, `Energy/HP (165)`, `BallSpeed (21)`, random `[CannonMin (4), CannonMax (6)]` on spawn (not overridden by wave cannon upgrades), `ShotPattern` (`Linear`, `Staggered`, `Wedge`, `Diagonal`, `Ripple`, `Random`), `PatternDepthSpread (0.26)`, and `FanSpread (0.16 rad)`.
- **Curve & Wave Unlock Editor:** Port `DifficultyCurveEditor` using the architecture in [`curve_edittor_porting_guide.md`](./curve_edittor_porting_guide.md):
  - 5 curves (`Spawn Rate`, `Enemy HP`, `Enemy Speed`, `Fire Rate`, `Spawn Timing`) over 30 deliveries/waves.
  - 6 dedicated enemy tracks (`Pirate Ship`, `Small Bomb`, `Large Bomb`, `Fish School`, `Octopus`, `Ironclad`) with drag-to-unlock wave, double-click repeat interval (`-1` = every wave, `N` = solid first badge + translucent repeat badges every `N` waves), and clickable left-column icons to spawn any enemy immediately during Play Mode.

---

## 4. Recommended Unity Folder Structure

```text
Assets/
└── _Project/
    ├── Art/
    │   ├── Materials/          # Stylized wood/metal/stone/cloth + Ocean material
    │   ├── Meshes/             # Procedural or low-poly FBX hulls, crates, harbor, lighthouse
    │   ├── Shaders/            # StylizedOcean.shadergraph, WaveCrest.shader, WakeWash.shader
    │   ├── Textures/           # FoamPuff.png, Spray.png, Bubble.png
    │   └── Video/              # uber_tutorial.mp4 (or .webm)
    ├── Audio/
    │   ├── Clips/              # Cannon, splash, pickup, cash-out chime, alarm
    │   └── NavalAudioMixer.mixer
    ├── Data/                   # ScriptableObjects
    │   ├── Tuning/             # UberModeDefaults.asset, BomberModeDefaults.asset, IroncladConfig.asset
    │   ├── Curves/             # UberDifficultyProfile.asset
    │   └── Items/              # ItemDefinitions/ & HarborShopCatalog.asset
    ├── Prefabs/
    │   ├── Ships/              # Flagship.prefab, PirateShip.prefab, IroncladGalleon.prefab
    │   ├── Delivery/           # CargoCrate.prefab, VipCargoCrate.prefab, HarborZone.prefab
    │   ├── Monsters/           # SmallBombFish.prefab, LargeBombFish.prefab, FishSchool.prefab, Octopus.prefab
    │   ├── Combat/             # Cannonball.prefab, SplashCrown.prefab, DriftShieldSegment.prefab
    │   └── VFX/                # ShipFoamParticles.prefab, MonsterFoamParticles.prefab
    ├── Scenes/
    │   ├── Boot.unity
    │   └── NavalArena.unity
    ├── Scripts/
    │   ├── Core/               # GameManager, GamePhase, ModeConfig
    │   ├── Topology/           # IWorldTopology, SphereTopology, BoardTopology
    │   ├── Camera/             # SphericalOrbitCamera
    │   ├── Ships/              # ShipController, ShipStats, WakeRibbonMesh, SplashShieldEmitter
    │   ├── Combat/             # CombatManager, ProjectilePool, IroncladPatternSolver
    │   ├── AI/                 # ShipAIAgent
    │   ├── Delivery/           # DeliveryManager, CargoTrailerChain
    │   ├── Monsters/           # MonsterManager, BombFish, FishSchool, OctopusBoss
    │   ├── Items/              # ItemManager, PickupBuoy
    │   ├── UI/                 # HudPresenter, EdgeIndicatorOverlay, MinimapUI, HarborShopUI, TutorialModalUI
    │   └── Debug/              # RuntimeDebugPanel
    └── Editor/
        └── DifficultyCurveEditorWindow.cs   # UI Toolkit EditorWindow
```

---

## 5. Phased Execution Roadmap & Verification Gates

### Phase 1 — Project Bootstrap, Topology & Ocean Visual Baseline
- Create Unity 6 URP 3D project (`NavalArmada`), set up Git + Unity `.gitignore`, install Input System & Cinemachine.
- Port `SphereTopology` / `BoardTopology` C# math + unit tests verifying great-circle distance, tangent movement, and pole crossing.
- Build the sphere ocean mesh, lighthouse island, URP ocean shader (Voronoi foam web + Bomber Sea turquoise palette), lighting, and Volume post-processing (ACES + Bloom + Tilt-Shift DoF).
- **Gate:** Planet renders at 60+ FPS with matching turquoise water look and shoreline foam.

### Phase 2 — Flagship Controls, Spherical Camera, Wake & Wave Splash Shield
- Port `ShipController`, WASD throttle/rudder, `SPACE` boost, and `SphericalOrbitCamera` parallel transport.
- Port the 2-layer wake (`WakeRibbonMesh` + `ShipFoamParticles`), continuous flank wave crests, and Drift Wave Splash Shield (`35°` boost-turn trigger).
- Port mouse raycast broadside aiming (`SphereCollider` front-hemisphere hit, Port/Starboard cross-product, cancel zone, aiming arc + distance label) and Q/E charge firing.
- **Gate:** Sailing around the entire globe (including poles), drifting to spawn wave shields, and aiming/firing broadsides feels identical to the web prototype with zero camera flips or back-sphere aim bugs.

### Phase 3 — Combat, AI, Ironclad Patterns & Sea Monsters
- Port `CombatManager` arcing cannonball trajectories, splash AoE, `ShipAIAgent`, and **Ironclad Galleon** (`[CannonMin, CannonMax]` + all 6 firing patterns).
- Port `BombFish` (small/large), `FishSchool`, `OctopusBoss`, shared `MonsterFoamParticles` (3× width), and splash-shield stun/pushback interactions.
- Port `ItemManager` ocean buoys and magnetized enemy drops.
- **Gate:** Full naval combat loop runs cleanly with pooled projectiles/VFX and zero GC spikes in Unity Profiler.

### Phase 4 — Uber Delivery Core, Trailer Chain & Harbor Cash-Out Economy
- Port `DeliveryManager`: Harbor zone, `maxCargo - 4` orders, trailer chain physics & cargo drag, extra/VIP compounded scoring + crate badges.
- Port full-train behaviors (`MAX!` flash-detach, automatic `★ VIP` swap), `_breakTrainAt` single-crate destruction + `8–13m` scatter + `14s` sinking countdown, VIP replacement guard, and route-based shipment timer + urgent red vignette.
- Port sequential harbor upgrade cash-out, rolling Cash counter, vertical left-side Upgrade Tray, and on-demand `🛒 SHOP` (`Extra Cannon`, `Damage`, `Reload`, `Range`, `Ball Speed`, `Blast`, `Speed`, `Splash Shield`, `Cargo Capacity`, `Max Hull`, `Repair`, `Boost`).
- **Gate:** Complete 5+ consecutive deliveries covering VIP swaps, bomb-hit cargo rescues, upgrade cash-outs, and Harbor Shop purchases.

### Phase 5 — HUD, Directional Edge Arrows, Tutorial Video & Leaderboards
- Build uGUI HUD, spherical/board minimap, and off-screen directional edge arrows (proportional sizing + `0.48 * maxDist` cargo fade threshold, full-opacity Harbor arrow, enemy VIP tow arrows).
- Integrate `VideoPlayer` tutorial modal (`uber_tutorial.mp4` / `.webm`) on first Uber Delivery start + replay buttons on Menu & HUD.
- Port per-mode leaderboards (`PlayerPrefs` / JSON file, ready for Unity Gaming Services Leaderboards).
- **Gate:** First-time player flow (Menu → Tutorial clip → Uber Delivery → Game Over → Leaderboard) works end-to-end.

### Phase 6 — Difficulty Curve Tooling, Tuning Parity & Standalone Build
- Build `DifficultyCurveEditorWindow` (UI Toolkit) + runtime debug tuning tabs (`WORLD`, `SHIP`, `ENEMIES`, `ITEMS`, `IRONCLAD`, `CURVES` with click-to-spawn enemy icons).
- Import saved JSON tuning curves from the web prototype (`broadside_debug_tuning_v2_uber`) into `UberDifficultyProfile.asset` so existing balance carries over 1:1.
- Build and smoke-test Windows `.exe` (and optional WebGL/Steam builds).
- **Gate:** Standalone Windows executable builds cleanly and runs at locked frame rate with all debug/curve presets intact.
