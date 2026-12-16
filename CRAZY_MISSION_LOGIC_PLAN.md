# Crazy Delivery — Ship-Centered Sea Chart & Mission Selection Logic Plan

This is a self-contained implementation plan for revising **Crazy Delivery**’s Sea Chart projection and contract generation logic in **2 files** (`src/main.js` and `src/crazyDelivery.js`).

**Goals:**
1. **Ship-Centered Sea Chart:** Always draw the Archipelago Sea Chart (`#crazy-chart-canvas`) with the **player’s ship at the exact center `(180, 180)`**, oriented so the ship’s heading (or camera-up north) points straight **UP**.
2. **Near / Mid-Distance Pickup Islands:** Choose each mission’s initial Pickup (client) island from **near** or **mid-distance** islands relative to the player’s current position (never forcing a half-globe slog just to start a pickup).
3. **Meaningful Delivery Distance:** Guarantee every mission’s **Destination island** is **far enough from the Pickup island** (never an immediate neighbor right next door), scaled cleanly by tier (**Rush**, **Standard**, **Long Haul**) and world radius.

---

## 1. Confirmed Codebase Hooks

| File | Exact Symbols / Lines |
| --- | --- |
| `src/main.js` | `projectChartPoint(posOrDir, isDir)` (line ~349), `getCrazyIslandChartPt(idx)` (line ~371), `drawCrazySeaChart(highlightMission, nowMs)` (line ~381), `crazyChartCanvas` click handler (line ~709), `camUp`, `camRefFwd`, `cameraYaw`, `arbitraryTangent` |
| `src/crazyDelivery.js` | `generateMissionChoices(originIdx, playerPos)` (line ~596), `getIslandHarborPose(idx)` (line ~34), `computeMissionBudget(...)` (line ~560) |
| `src/planet.js` | `isBoardMode()`, `getPlanetRadius()`, `getBoardHalfSize()`, `worldSurfaceDistance(a, b)` |

---

## 2. Part 1 — Ship-Centered Sea Chart Projection (`src/main.js`)

Replace the global lon/lat projection in `projectChartPoint` (lines ~349–370) with a **Ship-Centered Azimuthal Equidistant Projection** on the sphere (and ship-centered relative offset on Flat Sea).

### 2.1 Chart Basis Helper (`getCrazyChartFrame()`)
Compute the ship-centered frame once per `drawCrazySeaChart` / `click` call:
- **Center:** `cx = 180`, `cy = 180`, `maxR = 152` (on the `360×360` canvas).
- **On Sphere (`!isBoardMode()`):**
  - `u = (player ? player.up : camUp).clone().normalize()`
  - Choose chart "Up" (`north`):
    - Use camera-up `radarNorth = camRefFwd.clone().applyAxisAngle(camUp, cameraYaw)` projected orthogonal to `u` (so **"up on the Sea Chart" matches "up on your 3D screen"**!), falling back to `player.forward` or `arbitraryTangent(u)` if degenerate.
  - `east = new THREE.Vector3().crossVectors(north, u).normalize()` (right-handed so `east` points right, `north` points up).
- **On Flat Sea (`isBoardMode()`):**
  - `originX = player ? player.position.x : 0`, `originZ = player ? player.position.z : 0`.
  - `scale = 148 / Math.max(10, getBoardHalfSize() * 1.45)`.

### 2.2 Projecting Any World Point (`projectChartPoint(posOrDir, isDir, frame)`)
- **On Sphere:**
  1. `pDir = isDir ? posOrDir : _tmpDir.copy(posOrDir).normalize()`
  2. `dotU = Math.max(-1, Math.min(1, u.dot(pDir)))`
  3. `theta = Math.acos(dotU)` *(exact angular distance from ship in `[0, π]`)*
  4. Tangent projection:
     ```js
     tVec.copy(pDir).addScaledVector(u, -dotU);
     const tLen = tVec.length();
     const r = (theta / Math.PI) * maxR;
     if (tLen < 1e-5) return { x: cx, y: cy, r: 0, theta };
     tVec.divideScalar(tLen);
     return {
       x: cx + tVec.dot(east) * r,
       y: cy - tVec.dot(north) * r,
       r,
       theta,
     };
     ```
- **On Flat Sea:**
  ```js
  const dx = posOrDir.x - frame.originX;
  const dz = posOrDir.z - frame.originZ;
  const rawX = cx + dx * frame.scale;
  const rawY = cy + dz * frame.scale;
  // Softly clamp to circle radius maxR so far corners stay clickable inside the chart
  const offX = rawX - cx;
  const offY = rawY - cy;
  const d = Math.hypot(offX, offY);
  if (d > maxR) {
    return { x: cx + (offX / d) * maxR, y: cy + (offY / d) * maxR, r: maxR };
  }
  return { x: rawX, y: rawY, r: d };
  ```

### 2.3 Visual Polish on `#crazy-chart-canvas` (`drawCrazySeaChart`)
1. **Concentric Distance Rings:** Replace (or layer over) the square grid with 3 subtle concentric nautical range rings centered at `(180, 180)` (`r = 50`, `100`, `152` — marking **Near**, **Mid**, and **Far** waters!) plus subtle N/S/E/W compass crosshairs.
2. **Player Ship Always at `(180, 180)`:** The blinking simplified ship icon sits dead-center at `(180, 180)`, rotated along the ship's projected `player.forward` relative to `frame`!
3. **Click Hit-Testing (`crazyChartCanvas` click listener):** Reuse the exact same `getCrazyChartFrame()` + `getCrazyIslandChartPt(idx, frame)` so clicks on blinking islands align pixel-for-pixel with the rendered ship-centered chart!
4. **Curved Leg 2 (`Pickup → Deliver`) Optional Polish:** Because azimuthal equidistant maps radial lines through the center (`You → Pickup`) as straight lines, keep `You → Pickup` straight. For `Pickup → Deliver`, either draw straight or sample `6–8` slerp points along the great circle between `pPickDir` and `pDelDir` so cross-globe routes curve smoothly instead of cutting artificially across the center.

---

## 3. Part 2 — Distance-Banded Pickup & Far-Destination Logic (`src/crazyDelivery.js`)

Replace the pair-sorting block in `generateMissionChoices(originIdx, playerPos)` (lines ~596–740) with a **2-stage selection algorithm**:

### 3.1 Reference Scale
Define the world's maximum navigable span:
```js
const maxSpan = isBoardMode()
  ? getBoardHalfSize() * 1.9
  : Math.PI * getPlanetRadius(); // full pole-to-pole great-circle arc
```
Compute `startPos = playerPos ? playerPos.clone() : getIslandHarborPose(originIdx).pos`.

### 3.2 Stage A — Choose Pickup (Client) Islands Near & Mid-Distance from Ship
1. For every island `i` in `0 .. CRAZY_ISLANDS.length - 1`:
   - Compute `harborPos = getIslandHarborPose(i).pos`.
   - Compute `dFromShip = worldSurfaceDistance(startPos, harborPos)`.
   - Skip `i === originIdx` (or `dFromShip < 22`) so the player isn't given a pickup right under their keel.
2. Sort eligible pickup islands by `dFromShip` ascending.
3. Assign **Pickup Distance Bands** (as fractions of `maxSpan`) for the 3 delivery tiers:

| Tier | Pickup Band (`dFromShip / maxSpan`) | Intent |
| --- | --- | --- |
| **🔴 Rush (`red`)** | `0.08 – 0.34` *(or nearest 3–4 islands)* | Close pickup right nearby |
| **🟡 Standard (`yellow`)** | `0.20 – 0.50` *(near-to-mid ring)* | Short-to-medium approach |
| **🟢 Long Haul (`green`)** | `0.30 – 0.62` *(mid ring — never opposite pole)* | Reasonable pickup before a huge delivery leg |

4. Pick 1 **distinct** `pickupIdx` per tier (`!usedPickup.has(i)`):
   - Filter candidates inside `[pickMin * maxSpan, pickMax * maxSpan]` and pick randomly from that pool.
   - **Fallback:** If the strict band has no unused islands, pick the unused island whose `dFromShip` is closest to the band midpoint `(pickMin + pickMax) * 0.5 * maxSpan`.

### 3.3 Stage B — Choose Destination Islands Far Enough from Pickup
For each chosen `pickupIdx` (with harbor at `pickPos = getIslandHarborPose(pickupIdx).pos`):
1. For every other island `d !== pickupIdx`:
   - Compute `dLeg2 = worldSurfaceDistance(pickPos, getIslandHarborPose(d).pos)`.
2. Enforce **Minimum & Target Delivery Leg Distance** (`dLeg2 / maxSpan`) so the destination is **never right next to the pickup island**:

| Tier | Min Delivery Leg (`dLeg2 / maxSpan`) | Ideal Band (`dLeg2 / maxSpan`) | Intent |
| --- | --- | --- | --- |
| **🔴 Rush (`red`)** | `>= 0.32` | `0.32 – 0.52` | Never adjacent; crisp medium sprint |
| **🟡 Standard (`yellow`)** | `>= 0.46` | `0.46 – 0.72` | Solid cross-sector voyage |
| **🟢 Long Haul (`green`)** | `>= 0.65` | `0.65 – 0.96` | Epic cross-ocean haul |

3. Selection rule:
   - First try candidates with `!usedDeliver.has(d)` inside `[delMin * maxSpan, delMax * maxSpan]`.
   - Next try any `d !== pickupIdx` with `dLeg2 >= delMin * maxSpan` (preferring `!usedDeliver.has(d)`).
   - **Fallback:** Pick the island `d !== pickupIdx` with the **maximum `dLeg2`** so it is guaranteed never to be the nearest neighbor!
4. Pass `(startPos, originIdx, pickupIdx, deliverIdx, sp.crateCount, sp.colorTier)` into `this.computeMissionBudget(...)` so the timer automatically scales to the exact obstacle-aware distance!

### 3.4 Special / Boss Stage Island Selection (`shouldSpawnSpecial`)
When a **Boss Stage** (`defense` or `bounty`) spawns:
- For **Alpha Kraken Bounty** (where the player sails to the boss), prefer an island in the **near-to-mid band** (`0.20 – 0.55 * maxSpan`) from `startPos` so the hunt starts briskly.
- For **Island Defense** (which teleports the player directly to that island's harbor), any island `!== originIdx` works great.

---

## 4. Verification Checklist (For Executing Model)
1. **Syntax check:** `node --check src/crazyDelivery.js src/main.js`.
2. **Ship-Centered Chart Check:**
   - Start **Crazy Delivery** → confirm the blinking white/cyan ship icon is at the **exact center `(180, 180)`** of `#crazy-chart-canvas` with concentric range rings around it.
   - Sail to a different hemisphere of the globe, open `🗺️ MAP` → confirm the ship is **still at `(180, 180)`** and all 18 islands re-centered around it.
3. **Near/Mid Pickup & Far Destination Check:**
   - Click each of the 3 blinking client islands on `#crazy-chart-canvas`:
     - Confirm all 3 blinking Pickup islands sit in the **inner / middle rings** near the ship (none tucked at the outer rim).
     - Confirm every mission's **green Deliver leg (`Pickup → Deliver`)** spans a meaningful distance across the chart (never jumping to an immediately adjacent island).
4. **Click Accuracy & Zero Errors:**
   - Verify clicking each blinking island selects the exact island under the cursor on both **Spherical Globe** and **Flat Sea** topologies, with `0` JS console errors.
