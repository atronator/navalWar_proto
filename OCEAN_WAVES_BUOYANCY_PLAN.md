# Broadside Armada — 3D Ocean Waves, Buoyancy & Island Swash Implementation Plan

> **Inspiration:** [`LeanEntropy/cozywater`](https://github.com/LeanEntropy/cozywater) (stylized rolling swells, CPU+GPU synchronized `Floater` buoyancy, shoaling shore-break waves, beach run-up swash, and wet-sand darkening) — adapted natively for **Broadside Armada's** dual-topology (**Spherical Planet + Flat Board**) vendored Three.js r172 GLSL engine.
>
> **Status:** Design & Feasibility Reference (not yet implemented). Designed to decide whether the visual payoff justifies the engineering and performance cost.

---

## 1. Core Architectural Principle

Do **not** import `cozywater` directly (it targets flat XZ planes and WebGPU/TSL). Instead, build a **single-source analytical wave field** shared identically between the GPU vertex/fragment shader and CPU JavaScript:

```mermaid
flowchart LR
  Params["Debug OCEAN Sliders\n(Wave Height, Length, Speed,\nBuoyancy Tilt, Shore Swash)"] --> Shared["Shared 4-Swell Analytical Wave Math\n(Exact match in JS & GLSL)"]
  Shared --> GPU["GPU Water Mesh\n(Camera-Centered High-Res Curved Patch\n+ Shore Swash & Wet-Sand Beach)"]
  Shared --> CPU["CPU Floater Utility\n(src/oceanWaves.js)"]
  CPU --> Ships["Ships: 4-Point Hull Probe\n(Heave + Pitch + Roll)"]
  CPU --> Props["Crates, Buoys, Gems, Rowboats,\nSurface Monsters (1-3 Point Probe)"]
  CPU --> Decals["Wakes, Harbor Rings & AoE Circles\n(Wave-Conforming Lift)"]
```

**Critical Gameplay Rule:** All physics collisions, island clearance, harbor docking radii, and cannonball trajectories remain on the **smooth base sphere radius `R`** (or flat plane `y = 0`). 3D waves and buoyancy drive **visual height, tilt, and spray** only — keeping combat, aiming, and docking 100% crisp and fair.

---

## 2. Shared Wave Equation (Exact GPU ↔ CPU Parity)

Instead of displacing geometry with noisy 3D value noise (which is slow on CPU and noisy on vertices), use a sum of **4 smooth directional swells** in world-space 3D coordinates (works seamlessly on BOTH the Spherical Planet without polar pinching AND the Flat Board!):

```js
// Conceptual shared formula (identical constants in src/oceanWaves.js and src/water.js)
// q = worldPos / waveLength, t = elapsed * waveSpeed
// 4 non-orthogonal 3D wave vectors k0..k3 with amplitudes a0..a3 (sum = 1.0)
// Each swell uses a gentle sharpened ridge: s = sin(dot(q, k_i) + t * w_i)
// hRaw = sum_i a_i * (s_i + steepness * 0.25 * (s_i * s_i - 0.5))
// h = hRaw * waveHeight * shoreDamp(distToNearestIsland)
```

- **Why 3D directional swells?** On a sphere, evaluating `dot(worldPos, k_i)` produces continuous rolling swells everywhere with **zero UV seams and zero pole artifacts**.
- **Analytical Normals (Bonus Speedup!):** Because the derivative of `sin(dot(q, k_i) + ω_i t)` is simply `cos(...) * k_i`, we get **exact surface normals in closed form** without the current 4-tap finite-difference 3D noise gradient (`wGrad` in [src/water.js](file:///g:/My%20Drive/agent_dev/ship_battle_proto/src/water.js#L247-L254)).
- **Shoreline Damping (`shoreDamp`):** Smoothly tapers deep-ocean swell height down from `100%` at `18m` offshore to `~20%` right at the beach edge (`wShore <= 3m`) so big waves don't clip vertically through piers, cottages, or beach boulders, while handing over to the inward-rolling shore-break swash!

---

## 3. Detailed 4-Phase Implementation Plan

### Phase 1 — Shared Wave Field & High-Res Local Ocean Geometry
**Files:** New `src/oceanWaves.js`, plus edits to [src/water.js](file:///g:/My%20Drive/agent_dev/ship_battle_proto/src/water.js), [src/environment.js](file:///g:/My%20Drive/agent_dev/ship_battle_proto/src/environment.js)

1. **Create `src/oceanWaves.js`:**
   - Export `WAVE_SWELLS` constants, `sampleWaveHeight(pos, time, islands)` (returns scalar lift in meters along surface normal), and `sampleFloaterPose(pos, up, forward, halfLen, halfWidth, time, islands)` (probes 4 points — bow, stern, port, starboard — returning `{ heave, pitch, roll, crestFactor }`).
2. **Solve the Sphere Triangle Density Catch (`worldScale 5.5`):**
   - Current ocean sphere `SphereGeometry(1, 112, 76)` ([src/environment.js](file:///g:/My%20Drive/agent_dev/ship_battle_proto/src/environment.js#L248)) has **`~20m` triangles** at `worldScale = 5.5` (`R = 352m`), which is too coarse for smooth 3D waves.
   - **Solution (Camera-Centered Projected Spherical Water Patch):**
     - Build a reusable `PlaneGeometry(1, 1, 112, 112)` (or quality-scalable `64×64` / `96×96` / `128×128`) centered under the camera/player focus on the sphere and projected onto the sphere surface in the vertex shader (`normalize(focusCenter + localTangent) * (R + waveHeight * edgeFade)`).
     - Within `~110m` of the ship, vertex spacing stays **`~1.8m–2.2m`** regardless of whether `worldScale` is `1.0` or `12.0`!
     - Beyond `110m–160m`, `edgeFade` smoothly feathers displacement to `0`, seamlessly blending into the existing base planet sphere (rendered with slight depth offset only outside the patch radius).
     - For **Flat Board** mode, increase `waterGeo` from `PlaneGeometry(fullW, fullW, 1, 1)` to `PlaneGeometry(fullW, fullW, 96, 96)`.
3. **Update [src/water.js](file:///g:/My%20Drive/agent_dev/ship_battle_proto/src/water.js):**
   - Add uniforms: `uWaveHeight`, `uWaveLength`, `uWaveSpeed`, `uShoreSwash`.
   - Displace vertex `transformed += wN * waveH` in `#include <begin_vertex>` (guarding `if (uWaveHeight > 0.001)` so `Wave Height = 0` stays flat).
   - Blend analytical swell normal into `wNormalObj` and drive whitecap crest foam directly from the true displaced wave height + slope so whitecaps sit on actual 3D wave peaks!

### Phase 2 — Multi-Point Buoyancy (`Floater`) & Surface Conformance
**Files:** [src/ship.js](file:///g:/My%20Drive/agent_dev/ship_battle_proto/src/ship.js), [src/crazyDelivery.js](file:///g:/My%20Drive/agent_dev/ship_battle_proto/src/crazyDelivery.js), [src/delivery.js](file:///g:/My%20Drive/agent_dev/ship_battle_proto/src/delivery.js), [src/items.js](file:///g:/My%20Drive/agent_dev/ship_battle_proto/src/items.js), [src/wakeVfx.js](file:///g:/My%20Drive/agent_dev/ship_battle_proto/src/wakeVfx.js), [src/environment.js](file:///g:/My%20Drive/agent_dev/ship_battle_proto/src/environment.js)

1. **Ships (4-Point Hull Buoyancy):**
   - Replace the hardcoded `Math.sin(time * 2.1) * 0.16` bob & `0.035` pitch in [src/ship.js](file:///g:/My%20Drive/agent_dev/ship_battle_proto/src/ship.js#L837-L848) with `sampleFloaterPose(...)` smoothed by a spring-damper (`dt * 8.0`) so heavy hulls (like Ironclads) feel weighty while nimble flagships ride waves briskly.
   - Multiply pitch/roll by `BASE_SHIP_STATS.waveBuoyancyTilt` (`0.0–2.0×`) and blend roll cleanly with existing turning `heelAngle`.
   - Trigger subtle extra bow-spray bursts when bow vertical velocity drops sharply into a wave trough!
2. **Floating Props (1-Point / 2-Point Floaters):**
   - **Towed Cargo Crates** ([src/crazyDelivery.js](file:///g:/My%20Drive/agent_dev/ship_battle_proto/src/crazyDelivery.js#L1478), [src/delivery.js](file:///g:/My%20Drive/agent_dev/ship_battle_proto/src/delivery.js)): Sample `sampleWaveHeight` + tilt slightly along the local wave slope so the towed crate chain visibly undulates over swells behind your stern!
   - **Item Buoys & Sea Gems** ([src/items.js](file:///g:/My%20Drive/agent_dev/ship_battle_proto/src/items.js#L534-L725)): Replace fixed `Math.sin` bob with `sampleWaveHeight(pos, time) + gentleFloatBob`.
   - **Pier Rowboats** ([src/environment.js](file:///g:/My%20Drive/agent_dev/ship_battle_proto/src/environment.js)): Ride local shore-swash height.
   - **Surface Monsters** (`BombFish`, `SawShark` surfaced): Add `sampleWaveHeight` offset to their visual mesh lift.
3. **Prevent Surface Clipping (Crucial Polish!):**
   - **Wake Puffs & Ribbon** ([src/wakeVfx.js](file:///g:/My%20Drive/agent_dev/ship_battle_proto/src/wakeVfx.js)): Add `sampleWaveHeight(p, time) + 0.16` when updating wake vertex/instance positions so wakes hug wave crests & troughs instead of disappearing underwater.
   - **Harbor Rings, Monster AoE Rings & Spike Wall Rings:** Lift ring meshes slightly by `sampleWaveHeight(center, time) + 0.25` (or render AoE warning rings with `polygonOffset` / slight hover above `waveHeight * 0.65`) so critical combat telegraphs are **never** hidden by a wave!

### Phase 3 — CozyWater Island Shore Swash & Wet-Sand Darkening
**Files:** [src/water.js](file:///g:/My%20Drive/agent_dev/ship_battle_proto/src/water.js), [src/environment.js](file:///g:/My%20Drive/agent_dev/ship_battle_proto/src/environment.js)

1. **Inward-Rolling Shoaling Waves & Run-Up Swash:**
   - Around each island (`wShore` from `14m` down to `-1.5m`), compute a synchronized swash phase `swash = sin(uTime * 1.85 + angleNoise * 1.4)` that pushes a thin frothy water edge **up** the sloping beach apron (`buildIslandShoreApron`) and drains it back down.
2. **Synchronized Dynamic Wet-Sand Darkening on Beach Material:**
   - Upgrade `beachMat` inside `buildIslandShoreApron()` ([src/environment.js](file:///g:/My%20Drive/agent_dev/ship_battle_proto/src/environment.js)) with a lightweight `onBeforeCompile` uniform (`uTime`, `uShoreSwash`):
     - Track the recent high-water mark of the swash cycle (`maxSwashEnvelope` with fast wet rise + slow 3s dry decay).
     - Wherever sand was just washed by a wave, darken albedo by `~28%` and drop roughness from `0.94 → 0.22` so freshly wet beach sand gleams wetly in the sunlight and visibly dries back to matte golden sand!
3. **Dynamic Foam Collars Around Coral & Volcanoes:**
   - Add a lightweight animated foam ring at waterline (`y = 1.36`) around each spiky coral cluster and volcano base that pulses gently with `uTime` and `uShoreFoam`.

### Phase 4 — Realtime Debug UI Sliders (`Debug → OCEAN`)
**Files:** [index.html](file:///g:/My%20Drive/agent_dev/ship_battle_proto/index.html), [src/config.js](file:///g:/My%20Drive/agent_dev/ship_battle_proto/src/config.js), [src/debugPanel.js](file:///g:/My%20Drive/agent_dev/ship_battle_proto/src/debugPanel.js)

Add a **`3D WAVES & BUOYANCY`** section in the **`OCEAN`** tab (all live on `input` per `AGENTS.md`):
- **`Wave Height`** (`oceanWaveHeight`: `0.0 – 2.2m`, default `0.70m`; `0.0` = instant flat ocean toggle!)
- **`Wave Length`** (`oceanWaveLength`: `0.4 – 2.5×`, default `1.0×`)
- **`Wave Speed`** (`oceanWaveSpeed`: `0.0 – 2.5×`, default `1.0×`)
- **`Buoyancy Tilt`** (`oceanBuoyancyTilt`: `0.0 – 2.0×`, default `1.0×`)
- **`Shore Swash`** (`islandShoreSwash`: `0.0 – 2.0`, default `1.0`)

---

## 4. Detailed Performance Impact Analysis (Is It Worth It?)

### Frame-Time Budget Estimate (Target: `16.67 ms` for 60 FPS)

| Subsystem | Work Added Per Frame | Desktop GPU *(RTX 3060 / M2)* | Steam Deck / Laptop iGPU *(1280×800)* | Mobile WebGL *(Mid-Range Phone)* |
| :--- | :--- | :---: | :---: | :---: |
| **1. CPU Buoyancy (`sampleWaveHeight`)** | ~25–45 active floaters × 1–4 probes × 4 `Math.sin` swells (~450 trig ops) | **`+0.04 ms`** | **`+0.08 ms`** | **`+0.15 ms`** |
| **2. GPU Vertex Waves (Local Patch)** | `112×112` grid (`25k` tris) × 4 swells in vertex shader (`64×64` = `8k` tris on Mobile preset) | **`+0.25 ms`** | **`+0.70 ms`** | **`+0.90 ms`** *(at `64×64`)* |
| **3. GPU Water Fragment Shader** | Replacing 4-tap finite-diff 3D noise (`wGrad`) with analytical swell normals actually **saves** ALU! | **`-0.20 ms`** *(slight win)* | **`-0.50 ms`** *(slight win)* | **`-0.90 ms`** *(noticeable win)* |
| **4. Beach Wet-Sand & Swash Shader** | 2 extra trig ops on visible island beach pixels only (`<5%` of screen pixels) | **`+0.05 ms`** | **`+0.12 ms`** | **`+0.20 ms`** |
| **5. Wake & Decal Wave Conformance** | ~80 active wake puff instances sampling `sampleWaveHeight` on spawn/update | **`+0.05 ms`** | **`+0.10 ms`** | **`+0.18 ms`** |
| **TOTAL NET COST** | **Full 3D Waves + Buoyancy + Swash** | **`~+0.2 to +0.5 ms`** | **`~+0.5 to +1.0 ms`** | **`~+0.5 to +1.5 ms`** *(with `64×64` patch)* |

### Memory & Draw Call Impact
- **Draw Calls:** **`+1` draw call** (the local high-res ocean patch; foam collars can be 1 instanced mesh per island or merged into `coralGroup`).
- **VRAM:** `112×112` plane geometry ≈ **`~1.1 MB`** total (negligible).
- **Zero GC Churn:** All CPU buoyancy probes use pre-allocated scratch `THREE.Vector3`s (zero per-frame object allocations).

### Hidden Risk (NOT FPS — Visual & Gameplay Complexity)
The real cost is **NOT frame rate** — on Desktop and Steam Deck, net GPU cost is under `1 ms` (virtually free!). The real trade-off is **visual clipping & tuning discipline**:
1. **Wave Height Ceiling:** Above `~1.2m` wave height, fast chase-camera gameplay (`37.8 kn`) starts experiencing visual clutter where red AoE warning circles, Sea Gems, and spike walls dip behind crests unless lifted/offset carefully. In the **`0.45m – 0.95m`** "cozy diorama swell" sweet spot, it looks *phenomenal* without hurting combat readability!
2. **Sphere Patch Seam:** The camera-centered high-res curved patch needs careful depth-offset + smooth radial fade (`110m → 160m`) so there is zero Z-fighting against the far planet sphere.

---

## 5. "Is It Worth It?" — Two Options to Choose From Later

| Option | Effort | Visual Leap | Clipping Risk | Performance Cost | Verdict |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Option A — "Cozy Lite" (Buoyancy + Wet-Sand Swash, Fragment-Only Waves)** | **Low** *(1 short session)* | **~70% of the magic** *(ships/crates visibly ride swells, beaches wet & dry, zero water mesh changes)* | **Zero** *(water stays at exact sphere `R`; wakes & AoEs never clip)* | **`<0.15 ms`** *(essentially free)* | Best if you want instant tactile ocean feel & wet-sand shores with zero clipping risk. |
| **Option B — "Full CozyWater" (Real 3D Vertex Waves + Local High-Res Patch + Buoyancy + Wet-Sand Swash)** | **Medium** *(2 focused sessions)* | **100% trailer-worthy AAA diorama look** *(real rolling 3D horizon silhouettes, hulls cresting physical waves)* | **Low-Medium** *(requires wake/ring wave conformance + capping default wave height at `~0.7m`)* | **`~0.4–1.0 ms`** *(locked 60 FPS on PC/Deck; `Wave Height = 0` slider disables anytime)* | **Worth it for Steam!** Real rolling 3D swells + pitching ships + wet-sand beach swash is instant Steam-trailer gold — especially with a `Wave Height` slider so you can tune or disable it live. |

---

## 6. Verification Checklist (When Ready to Implement)
- [ ] `node --check` on `src/oceanWaves.js`, `src/water.js`, `src/environment.js`, `src/ship.js`, `src/crazyDelivery.js`, `src/items.js`, `src/wakeVfx.js`, `src/debugPanel.js`.
- [ ] Verify GPU/CPU parity: at `Wave Height = 1.4m`, ships and towed crates sit cleanly *on* crests and troughs without floating above or sinking below the water mesh.
- [ ] Verify zero Z-fighting or seam lines around the local high-res patch on both `worldScale = 1.0` and `worldScale = 5.5` (and on Flat Board mode).
- [ ] Verify red AoE circles, harbor pickup rings, and wake trails remain clearly visible above crests at default `Wave Height = 0.70m`.
- [ ] Verify all 5 new sliders in `Debug → OCEAN` update live on `input` while dragging, and `Wave Height = 0.0` cleanly restores flat ocean.
- [ ] Profile FPS before vs. after in browser DevTools with 10+ active ships/monsters & volcanoes erupting.
