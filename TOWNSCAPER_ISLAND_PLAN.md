# Townscaper-Style Procedural Harbor Island — Implementation Guide

This is a self-contained implementation spec for adding a **data-driven, Townscaper-style growing Harbor Island** to **Broadside Armada** (Uber Delivery mode), designed so that:
1. The island starts as a **tiny humble hamlet** (dock + lighthouse + 1–2 cottages) and grows **vertically and densely** into a pastel terraced port town as the player buys upgrades and completes deliveries.
2. The island footprint stays compact (`radius = 17` on `ISLANDS[0]`) so **globe gameplay, travel distances, and timers are never broken**.
3. The entire layout & stacking logic lives in a standalone, Unity-portable module (`src/islandTown.js`) so the exact slot table and growth rules can be ported 1-to-1 to a Unity `ScriptableObject` + `IslandTownBuilder.cs`.

---

## 1. Existing Codebase Integration Points

Before editing, confirm these exact hooks in the current repo:
- **Island config:** `ISLANDS[0]` in `src/config.js` (`radius: 17`, `height: 12`, `hasLighthouse: true`, `dir: norm(0.42, 0.78, -0.46)`).
- **Island mesh construction:** `buildHarborIsland(cfg, idx, animated)` in `src/environment.js` (lines ~380–535).
  - Placed in `sphereGroup` at `islandEntries[0].mesh` (`position = isl.dir * (R - 1.35)`, `quaternion` from `UP_Y` to `isl.dir`).
  - Flat plateau top sits at `deckY = plateauH + 0.32`.
  - Lighthouse sits at `(cfg.radius * 0.32, deckY, cfg.radius * 0.22)` (`≈ (5.44, deckY, 3.74)`).
  - Pier sits at `pierAngle = 0` (`(0, 1.75, cfg.radius * 0.8)`).
  - Currently places 3 static cottages at `(-5.2, -4.2)`, `(0.5, -6.2)`, `(3.4, -2.4)` — **replace those 3 static cottages with the procedural `IslandTown` group** when `cfg.hasLighthouse` is true so the town starts tiny and grows!
- **Uber Delivery progression & upgrades:**
  - `deliveryManager.permLevels` in `src/delivery.js`: `{ shipSpeed, fireRate, ballSpeed, cannonCount, blastRadius, cannonRange, damage, maxHp, splashShield, maxCargo }`.
  - `deliveryManager.turn` (completed deliveries count).
  - `HARBOR_SHOP_ITEMS` purchase handler in `src/main.js` (lines ~350–445).
- **Material & shadow helpers:**
  - `toonMat(hex, { surface: 'wood' | 'stone' | 'metal' | 'cloth' })`, `addInkEdges(mesh, threshold)`, and `enableRealShadows(group)` in `src/toon.js`.

---

## 2. Architecture: `src/islandTown.js` (Portable Data + Builder)

Create a new ES module `src/islandTown.js` that owns **both** the pure data layout (`TOWN_SLOTS`, `DISTRICT_RULES`) and the Three.js visual builder (`IslandTown`).

### 2.1 Data Model (1-to-1 Portable to Unity `ScriptableObject`)

Keep the slot definitions pure JSON-like data (no Three.js objects inside `TOWN_SLOTS`):

```js
// Pastel Townscaper wall & roof palettes
export const TOWN_PALETTES = [
  { wall: 0xf4e4c1, roof: 0xc45a43, trim: 0xd9c29c }, // Warm cream + terracotta
  { wall: 0xe9b897, roof: 0x4b7683, trim: 0xcfa07e }, // Peach plaster + slate blue
  { wall: 0xd8e2cf, roof: 0xb8523d, trim: 0xbac7b0 }, // Sage plaster + red tile
  { wall: 0xf0d28b, roof: 0x3f6573, trim: 0xd1b36b }, // Ochre + deep teal tile
  { wall: 0xcadbe2, roof: 0xc86b4a, trim: 0xaabec6 }, // Coastal blue + copper tile
];

// Terraced slots in island-local XZ space (origin = island center, y = deckY)
// Avoid lighthouse at (5.44, 3.74) and pier entrance around (0, +12..+17)
export const TOWN_SLOTS = [
  // ---- Starter Hamlet (always visible at Town Lv.0) ----
  { id: 'home_1',    district: 'town',      x: -4.8, z: -3.2, rot: 0.42, w: 2.3, d: 2.0, maxFloors: 3, palette: 0, starter: true },
  { id: 'home_2',    district: 'town',      x: -1.6, z: -5.4, rot: 0.18, w: 2.0, d: 1.9, maxFloors: 3, palette: 1, starter: true },

  // ---- Shipyard District (unlocked/stacked by: cannonCount, maxCargo) ----
  { id: 'shipyard_1', district: 'shipyard', x: -7.2, z:  4.5, rot: -0.55, w: 2.8, d: 2.2, maxFloors: 2, palette: 4, special: 'crane' },
  { id: 'shipyard_2', district: 'shipyard', x: -5.2, z:  7.2, rot: -0.32, w: 2.4, d: 2.0, maxFloors: 3, palette: 0, special: 'drydock' },

  // ---- Foundry District (unlocked/stacked by: damage, blastRadius, ballSpeed) ----
  { id: 'foundry_1',  district: 'foundry',  x:  4.2, z: -4.8, rot:  0.65, w: 2.6, d: 2.3, maxFloors: 2, palette: 2, special: 'chimney' },
  { id: 'foundry_2',  district: 'foundry',  x:  7.4, z: -2.0, rot:  1.05, w: 2.2, d: 2.1, maxFloors: 3, palette: 3, special: 'chimney' },

  // ---- Sailmaker / Boathouse District (unlocked/stacked by: shipSpeed, splashShield, fireRate) ----
  { id: 'sail_1',     district: 'sailmaker',x: -8.0, z:  0.4, rot: -1.15, w: 2.4, d: 2.0, maxFloors: 3, palette: 1, special: 'awning' },
  { id: 'sail_2',     district: 'sailmaker',x: -6.8, z: -6.2, rot:  0.80, w: 2.1, d: 2.0, maxFloors: 3, palette: 4 },

  // ---- Watchtower / Citadel District (unlocked/stacked by: maxHp, cannonRange) ----
  { id: 'tower_1',    district: 'defense',  x:  2.0, z: -8.2, rot:  0.10, w: 2.2, d: 2.2, maxFloors: 4, palette: 3, special: 'spire' },
  { id: 'tower_2',    district: 'defense',  x: -2.4, z: -8.6, rot: -0.22, w: 2.0, d: 2.0, maxFloors: 3, palette: 0 },

  // ---- Townhouses & Terraced Skyline (grows automatically with deliveries + total upgrades) ----
  { id: 'town_3',     district: 'town',     x:  1.4, z: -2.2, rot:  0.35, w: 2.2, d: 1.9, maxFloors: 4, palette: 2 },
  { id: 'town_4',     district: 'town',     x: -2.2, z: -1.4, rot: -0.25, w: 2.1, d: 2.0, maxFloors: 4, palette: 3 },
  { id: 'town_5',     district: 'town',     x:  5.8, z: -6.6, rot:  0.88, w: 2.0, d: 1.8, maxFloors: 3, palette: 1 },
  { id: 'town_6',     district: 'town',     x: -4.2, z:  1.8, rot: -0.60, w: 2.2, d: 1.9, maxFloors: 3, palette: 0 },
  { id: 'town_7',     district: 'town',     x:  8.4, z:  1.8, rot:  1.35, w: 2.1, d: 1.8, maxFloors: 2, palette: 4 },
  { id: 'town_8',     district: 'town',     x: -0.6, z:  2.6, rot:  0.08, w: 2.3, d: 2.0, maxFloors: 4, palette: 1, special: 'clock' },
];
```

### 2.2 Upgrade-to-District Growth Mapping

Compute desired floor count per slot deterministically from `(permLevels, completedDeliveries)`:

| Harbor Shop Stat(s) | Target District | Formula (`levelsBought = sum(permLv - baseLv)`) |
| --- | --- | --- |
| `cannonCount`, `maxCargo` | `shipyard` | Distributed across `shipyard_1`, `shipyard_2` (1 floor per upgrade bought) |
| `damage`, `blastRadius`, `ballSpeed` | `foundry` | Distributed across `foundry_1`, `foundry_2` |
| `shipSpeed`, `splashShield`, `fireRate` | `sailmaker` | Distributed across `sail_1`, `sail_2` |
| `maxHp`, `cannonRange` | `defense` | Distributed across `tower_1`, `tower_2` |
| `completedDeliveries` + `floor(totalUpgrades / 2)` | `town` | `home_1` & `home_2` start at 1 floor; each delivery or pair of upgrades unlocks a new townhouse or stacks another floor (`up to maxFloors`) |

> **Why deterministic state?** Calling `islandTown.syncFromProgress(permLevels, completedDeliveries)` works identically on game start (resets cleanly to 2-cottage hamlet), after each Harbor Shop purchase (pops up only the newly added floor/building!), and when loading saved progress in Unity.

---

## 3. Townscaper Contextual Visual Rules

Each slot's visual stack is rebuilt only when its `currentFloors` changes from `prevFloors` to `nextFloors`:

1. **Stone Foundation Plinth (Floor 0 base):**
   - `BoxGeometry(w * 1.08, 0.55, d * 1.08)` with `toonMat(0x9a9488, { surface: 'stone' })` + `addInkEdges`. Gives every building that grounded Townscaper stone seawall/terrace footing.
2. **Stacked Plaster Stories (`floorIdx = 0 .. floors - 1`):**
   - `storyH = 1.35` (slight taper `1.0 - floorIdx * 0.04` on upper floors for storybook silhouette).
   - Wall box using `palette.wall` (`surface: 'stone'`).
   - Subtle horizontal wooden/stone cornice trim band between stories (`palette.trim`).
   - **Glowing warm windows** (`MeshBasicMaterial({ color: 0xffdf8e })`, 2 windows on front/back faces per story) so the town glows warmly as it grows!
3. **Contextual Rooftop (always sits on top of `floors`):**
   - **Normal house (`floors <= 2`):** Pitched gable/hip roof (`ConeGeometry` with 4 sides rotated `π/4`, scaled to `(w * 0.85, 1.15, d * 0.85)`, `palette.roof`) + tiny brick chimney.
   - **Tall tower (`floors >= 3` or `special === 'spire'`):** Steep spire roof (`height 2.1`) + golden weathervane finial.
   - **District Specials (attached when `floors >= 1`):**
     - `special: 'crane'` (Shipyard): Angled timber harbor crane boom + hanging rope/hook box.
     - `special: 'chimney'` (Foundry): Tall dark brick smokestack emitting gentle rising grey/white smoke puffs in `islandTown.update(dt, elapsed)`!
     - `special: 'awning'` (Sailmaker): Striped blue-white cloth awning overhanging the front door.
     - `special: 'clock'` (Town Hall): Golden circular clock face on the top story.
4. **Bouncy Townscaper Pop-In Animation:**
   - Whenever a slot increases from `prevFloors` to `nextFloors` (after initial build), attach a spring animation `{ group, age: 0, duration: 0.45 }` that scales Y with an elastic overshoot (`1 + Math.sin(t * Math.PI) * 0.28 * (1 - t)`), and optionally emit a small burst of dust/sparkle puffs!
   - Also play `sound.playPickup()` when a new building pops up on shop purchase!

---

## 4. Exact Wiring Steps (4 Files to Touch)

### Step 1: Create `src/islandTown.js`
- Export `TOWN_SLOTS`, `TOWN_PALETTES`, and `class IslandTown`:
  - `constructor(parentGroup, deckY)` — creates `this.root = new THREE.Group()` positioned at `y = deckY`, adds to `parentGroup`.
  - `syncFromProgress(permLevels, completedDeliveries, animate = true)` — computes target floors per slot, builds/rebuilds only changed slots, triggers bouncy pop-in animation if `animate` is true.
  - `reset()` — resets back to the 2-cottage starter hamlet (`syncFromProgress({}, 0, false)`).
  - `update(dt, time)` — steps active pop-in bounce animations and gentle rising chimney smoke puffs from active `foundry` slots.
  - `getTownTier()` — returns `{ tier: 1..4, totalFloors, label: 'Hamlet' | 'Port Town' | 'Industrial Port' | 'Grand Citadel' }` for optional HUD/Shop display.

### Step 2: Wire into `src/environment.js`
- Import `{ IslandTown } from './islandTown.js'`.
- In `buildHarborIsland(cfg, idx, animated)`:
  - When `cfg.hasLighthouse` is true, **remove** the 3 hardcoded `cottages` (`lines 491–501`) and instead instantiate `const islandTown = new IslandTown(group, deckY);` and return/store it on `environment` (only for `ISLANDS[0]`).
- In `createEnvironment(scene, renderer)`:
  - Call `islandTown?.update(dt, elapsed)` inside `update(elapsed, dt, ...)`.
  - Expose `syncHarborTown(permLevels, completedDeliveries, animate = true)` and `resetHarborTown()` on the returned `environment` object.
  - Call `enableRealShadows(islandTown.root)` whenever new buildings pop in so they cast crisp real shadows onto the island!

### Step 3: Wire into `src/main.js`
- On `startNewGame()`: call `environment.resetHarborTown()`.
- In `renderHarborShop()` buy-button click handler (right after `deliveryManager.permLevels[item.key] = curLv + 1`):
  - Call `environment.syncHarborTown(deliveryManager.permLevels, Math.max(0, deliveryManager.turn - 1), true)`.
  - Optionally show the current town tier in `#shop-badge` (e.g., `⚓ PORT TOWN · TIER 2`).
- On delivery completion in `src/delivery.js` (or via a lightweight callback `onOrderComplete` passed to `DeliveryManager`):
  - Call `environment.syncHarborTown(deliveryManager.permLevels, Math.max(0, deliveryManager.turn - 1), true)` so completing a delivery also pops up a new townhouse/floor on the island right as you dock!

### Step 4: Update `CODEBASE_MAP.md` & Verify
- Add `src/islandTown.js` to the Modules table in `CODEBASE_MAP.md`.
- Run `node --check src/islandTown.js src/environment.js src/delivery.js src/main.js`.
- Playtest in browser:
  1. Start **Uber Delivery** → confirm Harbor Island starts as a tiny 2-cottage hamlet + lighthouse + pier.
  2. Complete Delivery #1 → confirm a new pastel townhouse pops up with bounce animation.
  3. Open `🛒 SHOP` and buy `Extra Cannon` (Shipyard crane pops up!), `Cannon Damage` (Foundry chimney + rising smoke pops up!), `Ship Speed` (Sailmaker awning pops up!), and `Max Hull` (Watchtower spire stacks up!).
  4. Verify `Restart` resets the island cleanly back to the 2-cottage hamlet.

---

## 5. Future Extension: Moving Your Island to the Next Biome Globe

Once `IslandTown` is working, advancing to **Level 2 (Glacier Sea)** or **Level 3 (Volcanic Atoll)** is trivial because the island state is **pure data (`permLevels` + `completedDeliveries`)**:
1. Reaching a **Town Tier Milestone** (e.g., Tier 2 = `10` total floors, Tier 3 = `20` total floors) unlocks a **"⛵ SAIL TO NEXT GLOBE"** button in the Harbor Shop.
2. Switching globes simply:
   - Swaps the ocean shader palette (`environment.setWaterPalette('glacier' | 'volcanic')`),
   - Gently steps `worldScale` (`1.0 → 1.15 → 1.30` max) while matching ship speed,
   - Spawns biome-specific obstacles (drifting icebergs / volcanic sea stacks / speed currents) & monster sets,
   - Keeps `islandTown` intact on `ISLANDS[0]`—your exact growing Townscaper city travels with you!
