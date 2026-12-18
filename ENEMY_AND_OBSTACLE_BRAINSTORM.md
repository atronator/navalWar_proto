# Enemy & Obstacle Brainstorm — Crazy Delivery Mode

Design brainstorm for distinct **enemy behaviors** and **platformer-style obstacles** tailored to **Crazy Delivery**, where timing is tight, kills return time/multiplier, and navigation happens across both Sphere and Flat Board topologies.

---

## Core Design Principles (Tight-Timer Rules)

Because the clock is the main threat in Crazy Delivery rather than HP attrition:
1. **Cost time, not just HP:** Enemies and hazards should primarily threaten **speed, course, or cargo** (slows, knockback, pull, stolen crates, blocked lines) rather than instant death.
2. **Telegraph before acting (0.5–1.0s):** Give skilled players a clear visual/audio cue to dodge or counter without coming to a dead stop.
3. **Risk/Reward counterplay:** Engaging or taking risky lines should pay back **bonus time, boost gauge, multiplier, or shortcuts**, while skipping hazards safely costs nothing.
4. **High-speed readability:** Distinct silhouettes, colors, surface telegraphs, and radar indicators.

---

## 1. Low-Hanging Fruits (Highest Impact / Lowest Code Effort)

These reuse existing systems in the codebase (`Ship`, `IcebergObstacle` in `src/cover.js`, `BombFish` in `src/monsters.js`, `cargoSpeedMult` / Boost / Drift Splash in `src/ship.js`, `buildReefMesh` in `src/crazyDelivery.js`, and `src/ai.js`):

| Feature | Type | Why It's Low-Hanging in This Codebase | Gameplay Payoff |
|---|---|---|---|
| **Breakable Iceberg Shortcuts** | Obstacle | `IcebergObstacle` already exists in `src/cover.js` (1-hit shatter + pickup drop), currently only used in Bomber Sea. | Blocks narrow gaps between islands: go around (safe/slow) or blast through with a drive-by broadside to cut corners and grab boost. |
| **Current Lanes & Kelp Beds** | Obstacle | `src/ship.js` already scales speed via `cargoSpeedMult`. Adding an `envSpeedMult` + surface ribbon meshes works on both Sphere & Flat Board. | Gives skilled players "speedrun lines" (currents) and time-tax hazards (kelp) where spending Boost matters. |
| **Pirate Cutter (Interceptor)** | Enemy | Reuses `Ship` (smaller, faster, low HP) + ~25 lines in `src/ai.js` steering *ahead* of the player's bow instead of circling. | Cuts across your path to force swerves or quick broadsides instead of boring tail-chasing. Great target for **Boost Drift Splash** stuns. |
| **Fire-Ship Rammer** | Enemy | Reuses `Ship` + `BombFish` detonation in `src/monsters.js`. Charges straight at your hull or cargo train instead of firing cannons. | One broadside pops it for quick bonus time, or whip a **Drift Splash** to stun it before impact. |
| **Chain-Reaction Drift Mines** | Obstacle / Enemy | Reuses `BombFish` detonation/telegraph logic in `src/monsters.js` — slow-drifting mines in `Bomb Reef` that chain-explode when shot. | Shoot one mine ahead to clear a whole corridor and detonate nearby enemies for bonus time. |
| **Whirlpool Vortex** | Obstacle | Spinning surface ring (`RING_GEO` style in `src/crazyDelivery.js`) applying tangential + inward pull in `Kraken Trench`. | Risk/reward: graze the outer edge *with* the spin for a **slingshot speed boost**, or get pulled inward and lose seconds. |
| **Tidal Spike Reefs** | Obstacle | Reuses `buildReefMesh` in `src/crazyDelivery.js`, cycling **submerged ↔ erupted** on a ~3s rhythm with a 1s bubble warning. | Instant platformer timing hazard with minimal new geometry. |
| **Drive-By Broadside Switches** | Obstacle | Place a bright **Powder Keg / Bell Buoy** beside a sea barricade or reef choke point. | Built specifically for **Q / E sideways broadsides**: time a drive-by shot at full speed to blow open a shortcut without slowing down. |
| **Slalom Boost Gates** | Obstacle | Pairs of glowing buoys along risky lines (near reefs or habitats). | Threading a gate awards **+1.5s time + instant +25% Boost**, with escalating chimes for chaining 2–3 in a row. |
| **Anchored Mortar Fort** | Mini-Boss Obstacle | Stationary stone turret on reefs near high-tier harbors (no movement AI). Lobbed shots paint red landing circles ahead using `src/combat.js` splash logic. | Never forces you to stop — rewards weaving, or pays big cash + time if destroyed. |
| **Bumper Reefs / Giant Puffer Buoys** | Obstacle | Placed at tight island corners; bounces the ship back into the lane instead of grinding velocity to zero. | Pinball-style cornering that keeps flow and speed alive. |

---

## 2. Full Enemy Roster Ideas

| Enemy | Behavior | Time / Cargo Cost | Counterplay & Reward |
|---|---|---|---|
| **Snapjaw Eel** *(Ambusher)* | Hides underwater along the route, ripples for 0.8s, then lunges in a straight line. | Knockback + 1s stall. | Steer sideways during the ripple; killing it mid-lunge gives a big time bonus. |
| **Barnacle Leech** *(Clinger)* | Small swarm that latches onto your hull on contact. | −10% speed per leech (stacks). | Boost or graze a rock/drift splash to shake them off, or broadside them. |
| **Pirate Cutter** *(Interceptor)* | Fast, fragile; intercepts ahead of your bow rather than chasing from behind. | Forces a swerve or blocks tight straits. | 1-hit kill; high speed/time bonus for drive-by kills. |
| **Fire-Ship Rammer** *(Rusher)* | Flaming small vessel that charges straight at your ship or tow train. | Heavy knockback + crate scatter. | Pop from range or stun with Boost Drift Splash. |
| **Cargo Gull Flock** *(Thief)* | Dives at your tow train, steals the last crate, and flies toward its nest. | Lost crate = lower payout. | Shoot the flock to make it drop the crate, or accept the loss and keep pace. |
| **Ink Octopus** *(Blocker)* | Sits in narrow straits and sprays an ink cloud that temporarily hides the bow arrow and radar. | Navigation blackout. | Plow straight through or kill it to clear the ink immediately. |
| **Whirlpool Turtle** *(Area Denial)* | Slow armored turtle that leaves a temporary whirlpool trail behind it. | Pulls ship off-line. | Ride the outer edge for a slingshot boost. |
| **Toll Fort Galleon / Mortar Fort** *(Mini-Boss)* | Guarding high-tier harbor approaches; fires telegraphed mortar volleys with water landing rings. | Damage + knockback if you sit still. | Keep moving/weaving; destroying it yields a large cash + time bonus. |

---

## 3. Full Platformer-Style Obstacle Ideas

| Obstacle | Behavior | Platformer Equivalent |
|---|---|---|
| **Tidal Spike Reefs / Drawbridge Gates** | Cycle open/closed or submerged/erupted on a predictable rhythm with a 1s warning. | Timed doors / spike traps |
| **Current Lanes** | Glowing water streams: ~×1.5 speed going with them, slow crawl going against them. | Conveyor belts |
| **Slalom Boost Gates** | Paired buoy gates on risky lines that grant time + Boost when threaded. | Speed rings / coin lines |
| **Breakable Icebergs & Powder Keg Switches** | Block shortcuts; shatter on 1 broadside hit (drive-by Q/E). | Breakable walls / hit switches |
| **Geyser Vents / Wave Boost Ramps** | Erupt on a rhythm or launch the ship into a brief airborne hop over reefs. | Spring pads / shortcut ramps |
| **Drift Mines** | Slow patrol paths in `Bomb Reef`; chain-explode when triggered or shot. | Moving hazards / bomb chains |
| **Collapsing Ice / Kelp Beds** | Kelp slows you down; thin ice cracks and sinks ~1s after you cross it. | Crumbling platforms / mud |
| **Rotating Lighthouse Beams** | Sweeping light cones near harbors; getting caught alerts nearby Pirate Cutters. | Stealth detection cones |
| **Bumper Reefs** | Elastic buoys at tight corners that ricochet your ship cleanly back into the channel. | Pinball bumpers |
| **Fog Banks** | Hides radar/minimap inside, but offers a shorter straight-line path. | Risky shortcut |

---

## 4. Integration with Habitats, Route Spawning & Timer

- **Habitat Identity (`CRAZY_HABITAT_ZONES` in `src/crazyDelivery.js`):**
  - `Pirate Waters` (`pirate`): **Pirate Cutters + Fire-Ship Rammers + Drawbridge / Tidal Reefs**
  - `Kraken Trench` (`kraken`): **Ink Octopus + Whirlpool Vortexes + Current Lanes**
  - `Bomb Reef` (`minefield`): **Chain-Reaction Drift Mines + Breakable Icebergs / Powder Keg Shortcuts**
  - `Calm Shoals`: **Slalom Boost Gates + Current Lanes** (teaches speed lines)
- **Route Corridor Spawning:**
  - Spawn **ambushers and blockers** (Eels, Cutters, Rammers, Mines) along the active delivery corridor ahead of the ship, while keeping persistent **chasers** inside their habitat zones so enemies never pile up endlessly behind the player.
- **Timer Budget Balancing:**
  - Factor route hazards into the minimum delivery time budget (e.g., `+2s` per gate/fort, `-1.5s` for favorable Current Lanes) so tight clocks remain fair and skill-rewarding.
- **Contract Tiers & Future Upgrades:**
  - Higher-tier contracts route through denser hazard habitats for higher payouts, naturally setting up future upgrade-gated routes (e.g., Jump/Geyser shortcuts, Icebreaker prow).

---

## 5. Recommended Starter Pack (Phase 1)

Highest gameplay jump for minimal code churn and risk:
1. **Current Lanes + Slalom Boost Gates** — turns open-water sailing into an active racing line with skill-based time recovery.
2. **Tidal Spike Reefs + Breakable Iceberg Shortcuts** — adds platformer rhythm and rewards drive-by Q/E broadsides.
3. **Pirate Cutter + Fire-Ship Rammer** — two distinct enemy behaviors in `Pirate Waters` & the forward corridor, reusing `Ship`.
4. **Whirlpool Vortex** (`Kraken Trench`) + **Chain-Reaction Drift Mines** (`Bomb Reef`) — gives each existing habitat a signature interactive obstacle.
