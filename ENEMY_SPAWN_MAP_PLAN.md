# Probability-Field Enemy Spawn Map — Research & Implementation Plan

Design and execution plan for an **overlapping, radial-falloff, slot-backed probability-field enemy spawning system** with a **live Developer Spawn Map Editor** and **Sea-Chart / Radar heat-zone visualization** for **Crazy Delivery** (supporting both Spherical Globe and Flat Board topologies).

---

## 1. Research & Core Design Principles

| Game / Technique | What They Do Well | How We Adapt It to Crazy Delivery |
|---|---|---|
| **Left 4 Dead** *(AI Director & Active Area Set)* | Never spawns inside the player's immediate blind spot; populates ahead of the forward route and paces tension with breathing room. | **Forward-Cone Off-Screen Spawning + Hysteresis Despawn:** Spawn a slot only when its `homePos` enters the forward route corridor (`24–78m` ahead, outside the no-pop-in bubble), and keep active enemies alive until `> 88m` away or `> 54m` behind so enemies never vanish mid-broadside. |
| **Subnautica** *(Biome Density & Local Caps)* | Ties species to spatial volumes with localized density budgets and streams creatures in/out around the player. | **Exact 2D Disk-Integrated Budgets:** Each cluster defines `radius` (m) and `peakDensity` (enemies / `1,000 m²`), integrated over the 2D disk $2\int_0^1 u\,w(u)\,du$, clamped by `maxActive`. |
| **Sea of Thieves** *(Spatial Regions & Cooldowns)* | Cleared encounters stay calm momentarily instead of instantly respawning behind the player. | **Persistent Slot Respawn Timers + Post-Clear Lull:** Each cluster pre-samples persistent slot `homePos` points. Killed slots get a `respawnAt` cooldown (`~20s`), and clearing the last active enemy in a cluster triggers a short cluster-wide lull (`~7s`). |
| **Dredge** *(Territory Leash & Harbor Safe Zones)* | Threats defend regions, pursue briefly, and disengage cleanly when you escape toward harbor shallows. | **2-State Disengage Leash & Full Obstacle Exclusions:** Enemies transition `engaged -> returning` past `radius * leashMult` and stay returning until back inside `0.65 * radius`. Islands, harbor dock zones, reefs, spike walls, and mortar forts are excluded from slot placement. |
| **Weighted Variable-Radius Poisson / Dart Throwing** | Evaluates a continuous density field $D(P)$ and enforces variable minimum spacing so cluster cores pack tightly while rims thin out naturally. | Sample each cluster's persistent slot homes with radial falloff weighting and variable spacing `lerp(rMax, rMin, w(u))`, blending seamlessly where clusters overlap. |

---

## 2. Core Math: Overlapping Radial Probability Fields

### 2.1 Cluster Node Data Schema
Default presets live in source (`src/spawnField.js`); developer edits override locally in `localStorage` under `broadside_spawn_map_v1_crazy` and can be exported/imported as JSON.

```js
{
  id: 'cluster_1',
  label: 'Bomb Fish Shoal',
  enemyType: 'smallBombFish', // 'pirate' | 'ironclad' | 'smallBombFish' | 'largeBombFish' | 'octopus' | 'fishSchool'
  // Independent dual-topology centers (matching CRAZY_ISLANDS where sphere fibSphereDir and boardFrac are independent)
  dir: [0.42, 0.35, 0.84],    // Unit vector on Sphere
  boardFrac: [0.25, -0.18],   // Normalized [-0.88..0.88] on Flat Board
  radius: 52,                 // World meters at default Crazy scale (editor range 12..110m); Area = π r²
  peakDensity: 2.0,           // Enemies per 1,000 m² at center (0.1 .. 10.0)
  falloff: 'gaussian',        // 'gaussian' | 'smoothstep' | 'linear'
  falloffPower: 2.2,          // Sharpness exponent p (0.6 .. 4.5)
  maxActive: 6,               // Per-cluster safety cap (Ironclad defaults to 1)
  leashMult: 1.75,            // Disengage threshold = radius * leashMult
  respawnSec: 20,             // Per-slot respawn cooldown after kill (seconds)
  stats: {
    hpMult: 1.0,
    speedMult: 1.0,
    damageMult: 1.0,
    aggroRange: 50,
    timeRewardBonus: 0,       // Optional extra seconds on kill for high-risk clusters
  },
}
```

### 2.2 Radial Falloff & Exact 2D Disk Integral
Given surface distance $d_k = \text{worldSurfaceDistance}(P, C_k)$ and normalized radius $u = d_k / R_k$:

- If $u \ge 1$, $w_k(P) = 0$.
- Otherwise ($0 \le u < 1$):
  - **Gaussian:** $w_k(u) = \dfrac{e^{-p u^2} - e^{-p}}{1 - e^{-p}}$
  - **Smoothstep:** $w_k(u) = (1 - (3u^2 - 2u^3))^p$
  - **Linear:** $w_k(u) = (1 - u)^p$

The true **2D disk average weight** accounts for the polar area element $2\pi r\,dr$:

$$\bar{w}_{\text{falloff}}(p) = \frac{1}{\pi R^2}\int_0^R w(r/R)\,2\pi r\,dr = 2\int_0^1 u\,w(u)\,du$$

- **Gaussian:** $\bar{w}(p) = \dfrac{1}{p} - \dfrac{e^{-p}}{1 - e^{-p}}$ *(e.g. `0.330` at $p = 2.2$)*
- **Linear:** $\bar{w}(p) = \dfrac{2}{(p + 1)(p + 2)}$ *(e.g. `0.149` at $p = 2.2$, `0.333` at $p = 1$)*
- **Smoothstep:** numerically integrated via 16-panel Simpson's rule *(e.g. `0.300` at $p = 1$)*

Expected cluster target count:

$$N_{\text{target}}(k) = \min\Big(\text{maxActive}_k,\; \max\big(1,\; \text{round}\big(\text{peakDensity}_k \cdot \frac{\pi R_k^2}{1000} \cdot \bar{w}_{\text{falloff}}(p_k)\big)\big)\Big)$$

*(For `ironclad` clusters, `maxActive` defaults to `1` so each Ironclad zone owns a single marked patrol flagship.)*

### 2.3 Persistent Slot Placement, Cone Activation & Exclusions
1. **Slot Home Generation:** Each cluster generates `N_target` persistent slots with `homePos` sampled using radial acceptance weighting $w_k(u)$ and variable minimum neighbor spacing `lerp(rMax, rMin, w_k(u))`.
2. **Hard Exclusions:** Every slot home must clear:
   - Islands (`dist >= isl.radius + 10`)
   - Harbor dock beacons (`dist >= HARBOR_RADIUS + 8`)
   - Reefs (`dist >= reef.radius + 6`)
   - Spike walls (`dist >= wall.halfLength + 6`)
   - Mortar forts (`dist >= fort.radius + 8`)
3. **Activation (Forward Cone + No-Pop-In):** A dormant slot whose `now >= slot.respawnAt` and `now >= cluster.lullUntil` spawns when:
   - `dist(homePos, player) >= 24m` (no pop-in on top of player) and `<= 82m`
   - `homePos` lies within the blended forward-route cone (`0.45 * player.forward + 0.55 * toTarget`, dot `>= 0.15`, or within `42m` flank horizon so tight turns still meet enemies)
4. **Hysteresis Despawn:** Active enemies are recycled only if `dist > 92m`, or `dist > 56m` behind the player (`dot < -0.35`), keeping fights intact while circling.
5. **Special Archetypes:**
   - **Fish Schools:** Treated as passing ambush spawns triggered on cooldown when the player approaches a `fishSchool` slot (`28–56m`), darting straight without leashing.
   - **Ironclads:** Single marked patrol ship per `ironclad` cluster (`maxActive = 1` default).
   - **Scripted Special Missions:** Island Defense siege attackers and Alpha Kraken bounty boss remain on their own paths and are never recycled by the spawn field.

### 2.4 2-State Disengage Leash & Delivery-Driven Curves
- **2-State Leash (`engaged` ↔ `returning`):**
  - Ships, Bomb Fish, and Octopuses spawned by a cluster store `homePos`, `leashRadius = cluster.radius * cluster.leashMult`, `clusterRadius = cluster.radius`, `aggroRange = cluster.stats.aggroRange`, and `leashState = 'engaged' | 'returning'`.
  - When `dist(entity, homePos) > leashRadius`, it enters `'returning'` (with a minimum `2.5s` disengage timer) and steers back toward `homePos` until `dist(entity, homePos) <= clusterRadius * 0.65`.
  - While idle/out of `aggroRange`, entities patrol calmly around `homePos` instead of crossing the globe.
- **Crazy Delivery Progression:**
  - `spawnWave` and `MonsterManager` random spawn timers are disabled for ambient Crazy Delivery traffic.
  - `getDifficultyStage()` uses `Math.max(1, crazyDelivery.deliveries + 1)` in Crazy Delivery so existing `CURVES` (`enemyHp`, `enemySpeed`, `enemyFireRate`, `spawnRate`) scale with deliveries and multiply cleanly with per-cluster stat overrides.

---

## 3. Architecture & Module Map

| File | Responsibility |
|---|---|
| `src/spawnField.js` *(new)* | Pure data, exact 2D disk integral, persistent slot home generator (with island/harbor/reef/wall/fort exclusions), per-slot respawn timers + post-clear lull, forward-cone activation, hysteresis recycling, default Crazy Delivery preset in source, `localStorage` override (`broadside_spawn_map_v1_crazy`), and JSON import/export. |
| `src/spawnMapEditor.js` *(new)* | Floating, draggable, resizable **Developer Spawn Map Editor** (matching `src/curveEditor.js` UX): 2D archipelago canvas with live additive color-coded probability heatmap, click/double-click to add, drag center to move (topology-independent `dir` vs `boardFrac`), drag ring to resize with live `m²` & exact expected-count readout, full Cluster Inspector (`Radius`, `Density`, `Falloff`, `Sharpness`, `Max`, `Leash`, `Respawn`, `HP/Speed/Damage/Aggro/TimeBonus`), layer filters, undo/redo, Respawn Now, JSON import/export, Reset Preset. |
| `src/crazyDelivery.js` | Hosts `SpawnFieldManager` reference, exposes obstacle/harbor exclusion list, wires `getRouteThreatSummary` (sampling live field along pickup & delivery legs), passes `timeRewardBonus` in `registerKill`. |
| `src/ai.js`, `src/monsters.js`, `src/ship.js` | Honor 2-state disengage leash (`homePos`, `leashRadius`, `aggroRange`, `leashState`) and per-cluster stat overrides (`hpMult`, `speedMult`, `damageMult`, `timeRewardBonus`) on `Ship`, `BombFish`, `Octopus`, and `FishSchool`. |
| `src/main.js` | Disables `spawnWave` / ambient monster timers in Crazy Delivery, drives `getDifficultyStage()` from `crazyDelivery.deliveries + 1`, ticks `spawnField`, wires `#spawn-map-float-panel` & `SPAWN MAP` button, draws radial probability clouds on `drawCrazySeaChart`, and routes kills to slot respawn timers. |
| `src/hud.js` | Renders subtle low-opacity radial probability/danger blobs on both `_drawSphereMinimap` and `_drawBoardMinimap`. |
| `index.html`, `src/style.css` | Adds `SPAWN MAP` button in Debug panel (next to `CURVES`) and `#spawn-map-float-panel` markup/styles. |

---

## 4. Phased Implementation Checklist

### Milestone 1 — Core Probability Field, Slot Spawning, Leash & Interactive Map
- [x] **Phase 1 (`src/spawnField.js`):** Implement exact 2D disk integral, source default preset (~12 overlapping Crazy Delivery clusters with independent Sphere & Board centers), persistent slot home sampling with full obstacle/harbor exclusions, per-slot respawn timers + post-clear lull, and `localStorage` / JSON persistence.
- [x] **Phase 2 (`src/crazyDelivery.js`, `src/main.js`, `src/ai.js`, `src/monsters.js`, `src/ship.js`):** Turn off `spawnWave` & ambient monster timers in Crazy Delivery, drive `CURVES` from deliveries, tick slot-based forward-cone spawning + hysteresis recycling, implement 2-state disengage leash, passing `FishSchool` ambushes, single-ship `Ironclad` patrol, and per-cluster stat overrides (`hpMult`, `speedMult`, `damageMult`, `aggroRange`, `timeRewardBonus`).
- [x] **Phase 3 (`src/spawnMapEditor.js`, `index.html`, `src/style.css`, `src/main.js`):** Build `#spawn-map-float-panel` with interactive heatmap canvas (Sphere Equirectangular / Ship-Centered & Flat Board views), drag center, drag outer ring, add/delete, full Cluster Inspector, layer filters, undo/redo, Respawn Now, JSON import/export, and Reset Preset.

### Milestone 2 — Sea-Chart, Radar, Docs & Browser Verification
- [x] **Phase 4 (`src/main.js`, `src/hud.js`, `CODEBASE_MAP.md`):**
  - Replace hardcoded `CRAZY_HABITAT_ZONES` rings on `drawCrazySeaChart` with live radial probability clouds + route-threat summary on contract cards.
  - Render subtle radial probability clouds on `_drawSphereMinimap` and `_drawBoardMinimap`.
  - Update `CODEBASE_MAP.md` (add `src/spawnField.js` & `src/spawnMapEditor.js` and refresh stale Crazy Delivery metadata).
  - Verify end-to-end in the browser on both Sphere and Flat Board topologies with zero console/WebGL errors.
