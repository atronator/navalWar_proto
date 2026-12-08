# Crazy Taxi Naval Courier — Future Mode Design

A future evolution of **Uber Delivery** (or a standalone 5th mode) inspired by *Crazy Taxi*: sail across a larger spherical ocean with multiple distinct port islands, pick up delivery contracts, locate/tow cargo at sea, fight pirates along the route to stack a live combat multiplier, and beat the countdown clock.

---

## 1. Core Gameplay Loop

1. **Dock & Accept Contract (Island A):**
   - Sail into an active **Pickup Dock** zone beside any port island (marked with a beacon & color-coded ring).
   - Accepting an order reveals:
     - **Cargo Salvage Zone** (somewhere at sea along a route) *or* immediate dock load + target **Destination Island B**.
     - **Base Payout** + **Time Limit / Time Extension** (`+Seconds` on completion).
2. **Navigate with 3D Bow Arrow (*Crazy Taxi* style):**
   - A large floating 3D directional arrow above/ahead of the player's flagship points tangentially along the sphere toward the current objective (Cargo Zone → Destination Island) so you can steer at full boost without staring at the minimap.
3. **Find & Tow Cargo + Fight for Multiplier:**
   - Collect the order's cargo crates at sea (towed behind your ship like trailers).
   - Every enemy ship or monster destroyed during the active contract increases your live **Combat Multiplier** (e.g., `+0.25×` per enemy ship, `+0.10×` per bomb fish) and can drop bonus VIP crates.
4. **Beat the Clock & Deliver (Island B):**
   - Master arcade countdown timer (e.g. starts at `75s`).
   - Delivering at Destination Island B awards **`Base × CombatMultiplier × SpeedBonus`** points, animates each crate into the dock with `+pts` popups, and grants **`+Time`** seconds onto the master clock.
   - Run ends when either the **Timer hits `0`** or your **Flagship sinks**.

---

## 2. Architecture & Codebase Readiness

Most of the engine already supports this with minimal changes:

| Feature | Difficulty | Current Support & Needed Changes |
| --- | --- | --- |
| **Larger Sea** | Very Easy | `BASE_SHIP_STATS.worldScale` in `src/planet.js` / `src/config.js` already scales planet radius, camera framing, shadows, and physics live. Raise slider max to `3.5` and set mode default `worldScale: 2.0–2.5`. |
| **Multiple Islands (4–6 Ports)** | Easy–Medium | `src/ship.js`, `src/ai.js`, `src/monsters.js`, `src/items.js`, `src/delivery.js`, `src/hud.js`, and `src/main.js` already iterate over `ISLANDS`. **Changes needed:** update `uIslandDirs[1]` / `uIslandRadii[1]` in `src/water.js` (and `src/environment.js`) to support `N` islands for shoreline foam, and add distinct island landmarks/colors (e.g. Lighthouse, Fortress, Volcano Brazier, Palm Atoll) in `buildHarborIsland`. |
| **Contract State Machine** | Medium | Extend `src/delivery.js` (or add a dedicated `CourierManager`): `state = 'pick_order' | 'collect_cargo' | 'deliver_to_island'`, per-island dock zones, and a 3D bow-mounted target arrow. |
| **Countdown Timer & Combat Multiplier** | Easy | Add `timeLeft` + `+Xs` bonus on delivery in HUD (`src/hud.js` / `index.html`) and increment `combatMult` in `onEnemySunk` / `onMonsterKilled`. |
| **Route Corridor Spawning** | Easy | On a `2.5×` larger globe, bias enemy/monster spawns into the great-circle corridor between `player`, `cargoZone`, and `destIsland` so action stays dense along your voyage. |
