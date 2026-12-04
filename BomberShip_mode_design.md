# Bomber Ship Mode — Variety & Progression Design

The repetition in wave-based combat comes from scaling only the **number** of enemies. Successful games change **what the player has to think about** from one encounter to the next. Below are the current baseline rules, proposed variety pillars, design review notes on what fits vs. doesn't fit, and custom mechanics tailored to **Bomber Sea**.

---

## 0. Current Core Rules (Implemented Baseline)
- **Isometric Cutaway Diorama Board:** Flat `108 × 108` ocean tabletop with two rocky back cliff walls, a corner Harbor Fortress + Lighthouse, four fixed Stone Brazier Pillars, roaming **Colossal Stone-Shelled Sea Turtles** (indestructible moving cover), and **Icebergs** (1-hit soft cover).
- **Radial Shadow-Cast Volcanic Explosions:** Explosions expand radially (`VOLCANIC_FRAG`) with **center-weighted damage falloff** (`1.40×` at center down to `0.25×` at rim), **full self/friendly damage**, and **72-ray cover occlusion** casting safe shadow wedges behind obstacles.
- **1-Shot Active Cap & 1-Unit Starting Blast:** Player starts at **1 Blast Unit** (`7.0` radius) and **1 Active Cannon** (must wait until the active shot finishes exploding before firing again).
- **Shelled Neutral Upgrades (Max 2 on Board):** No free open-water starter items. Up to **2 Armored Stone Shells** appear at neutral positions; blasting a shell cracks it open to reveal a **blast-proof** pickup (respawning 4–6s after one is taken):
  1. **🔥 Blast Unit +1 (`bomberFire`):** Expands explosion radius by `+1 unit` (`+3.5` world units).
  2. **💣 Extra Cannon (`bomberCount`):** Increases simultaneous active shot/bomb cap by `+1`.
  3. **⏱️ Time Bomb (`timeBomb`):** Permanent run unlock — **Right-Click** drops a `2.5s` fuse powder keg behind the ship.

---

## 1. Give Enemies Roles, Not Just Bigger Numbers *(Into the Breach, Enter the Gungeon)*
Mix distinct roles so each wave is a small tactical puzzle:
- **Hunter:** Rushes the player and forces movement.
- **Artillery:** Fires from long range behind cover and forces flanking.
- **Shield Barge:** Blocks blasts for nearby ships, so you break it first.
- **Mine Layer:** Leaves floating kegs that cut off routes.
- **Medic / Tug:** Repairs or tows damaged allies, becoming a priority target.
- **Kamikaze:** A fire ship that explodes on contact.

**Wave Design:** Hand-craft wave compositions (e.g., *"2 Artillery behind turtles + 1 Hunter"*) instead of just adding more of the same ship. Announce what is coming before each wave (*"Incoming: Mine Layers!"*) so players can plan.

---

## 2. Vary the Goal of Each Round *(Bomberman Battle Modes, Mario Party)*
Not every round should be "sink everything":
- **Survive:** Last 60 seconds while the arena shrinks.
- **Escort:** Protect a slow merchant ship crossing the board.
- **Defend:** Guard the lighthouse or harbor from incoming fire ships.
- **Treasure Rush:** Crack more shells than the pirates before a timer runs out.
- **King of the Hill:** Hold a glowing buoy zone.
- **Bounty:** Sink one named pirate captain who flees and fights back.

---

## 3. Let the Arena Change *(Bomberman, Fall Guys, Mario Kart)*
The board should feel different from round to round:
- **Rising Tide / Sudden Death:** The edges flood and the safe area shrinks.
- **Whirlpools:** Pull ships and bombs toward the center.
- **Storm Waves:** Lightning strikes with a warning circle; rain cuts visibility.
- **Fog of War:** You only see near your ship and inside the lighthouse beam.
- **Currents:** Drift bombs, turtles, and icebergs in one direction.
- **Multiple Board Layouts:** Narrow canal, island ring, or open sea instead of one fixed map.

---

## 4. Upgrade Choices That Combine *(Vampire Survivors, Hades, Brotato)*
After each wave, offer **Pick 1 of 3** instead of random pickups only. Upgrades should combine into new tactics:
- **Bomb Kick:** Push your own keg like in classic Bomberman.
- **Pierce Blast:** Explosions pass through one cover object.
- **Chain Fuse:** Blasts set off nearby kegs and bomb fish in a cascade.
- **Turtle Rider:** Ram a turtle to push it as moving cover.
- **Remote Detonate / Line Blast / Napalm:** Cross-shaped blasts, manual detonation, or lingering fire on the water.

Choosing upgrades makes each run feel different and lets players build their own playstyle.

---

## 5. Run Structure: Choose Your Path *(Slay the Spire, FTL)*
Instead of endless waves, put the run on a **sea chart**. Between fights, players choose the next stop:
- ⚔ **Normal Fight**
- ☠ **Elite Fight** (harder, better loot)
- 💰 **Treasure Island**
- 🛠 **Shipyard Shop**
- ❓ **Random Event** (stranded sailors, cursed idol)
- 👑 **Boss**

This gives clear goals (*"reach the Kraken"*), real decisions, and natural breaks in pacing.

---

## 6. Bosses With Phases *(Cuphead, Hades)*
Bosses become the milestones of a run:
- **Kraken:** First tentacle slams, then ink clouds that hide the board, then pulls turtles underwater.
- **Ghost Galleon:** Turns intangible and is only hittable right after it fires.
- **Pirate Admiral:** A mirror match who uses Bomberman tricks against you (kicks your bombs back).

---

## 7. Reward Skill and Risk *(Peggle, Tetris Effect, Bomberman)*
- **Combo Multiplier:** Chain reactions (one bomb sets off three kegs and sinks two ships) award a huge score and toast.
- **Close-Call Bonus:** Reward dodging a blast right at the edge.
- **Greed Loot:** Gold from sunk ships sinks after a few seconds, forcing you to risk sailing in to collect it.
- **Hit-Stop & Slow Motion:** Brief slow-mo on the final kill of a wave for satisfying feedback.

---

## 8. Pacing Control *(Left 4 Dead "AI Director")*
Alternate pressure and calm instead of a flat difficulty ramp. After an intense fight, give a quiet stretch with treasure shells. If the player is low on health, spawn a repair. If they are dominating, send an elite.

---

## 9. Connect to the Townscaper Plan *(Dave the Diver, Dredge)*
`GAME_DESIGN.md` already describes a harbor town. Bomber Sea runs can become **expeditions**: gold and resources you bring home permanently grow the town and shipyard, unlocking new ships, starting perks, and new sea regions. That gives every run a purpose even when you lose.

---

## Implementation Priority (Original Proposal)
| Priority | Idea | Why |
|---|---|---|
| 1 | **Enemy roles + hand-designed waves** (#1) | Biggest fix for "just more ships"; uses existing systems |
| 2 | **Pick 1 of 3 upgrades** (#4) | Makes each run different and gives players choices |
| 3 | **Round goals + arena hazards** (#2, #3) | Breaks repetition between waves at low cost |
| 4 | **Sea chart + boss** (#5, #6) | Turns the prototype into a full game loop |

---

## 10. Design Review: What Doesn't Fit *This* Mode (and How to Adapt It)

Classic *Bomberman* assumes **instant grid movement, bombs dropped at your feet, and `+`-shaped corridor blasts**. Our **Bomber Sea** is built on **continuous sailing momentum, chargeable Port/Starboard arcing broadsides, self-damage, and 360° radial explosions with 72-ray dynamic cover shadows**. Because of that, several generic suggestions above clash with our core mechanics:

1. **❌ Cross-Shaped "Line Blasts" (#4) — Clashes With Radial Shadow Cover**
   - **Why it doesn't fit:** There are no orthogonal grid corridors on our 45° open sea, and ships turn along curves. A rigid `+` blast is awkward to aim from a turning hull and **throws away our signature mechanic**: hiding inside the radial shadow wedge cast by Sea Turtles, Icebergs, and Pillars.
   - **Better fit:** Keep explosions **radial**, and vary them via **shockwave knockback**, **skipping shots**, or **lingering oil fires** that still respect shadow occlusion.

2. **❌ Fog of War on the Isometric Board (#3) — Unfair With Wide Self-Damage Blasts**
   - **Why it doesn't fit:** Fog of War belongs on the **spherical exploration planet** (`GAME_DESIGN.md` Pillar #4), not on a compact `108 × 108` tabletop arena. In Bomber Sea, reading turtle paths, incoming arcs, and cover shadows across the whole diorama is essential; hiding the board turns tactical positioning into blind hits.

3. **❌ "Escort a Slow Merchant Ship" (#2) — High Frustration With Friendly/Self AoE**
   - **Why it doesn't fit:** Every explosion in Bomber Sea damages *anything* not in cover. Escorting a slow AI boat when your upgraded volcanic blasts cover huge circles means players will constantly blow up their own escort target by accident.
   - **Better fit:** **Harbor / Lighthouse Defense** (the lighthouse sits safely up on the corner cliff bastion while fire-ships try to reach the pier) or **Shell Rush** (crack & loot more shells than rival raiders).

4. **⚠️ Classic "Bomb Kick" & "Turtle Rider" (#4) — Fight Sailing Physics**
   - **Why they clash:** Primary shots explode on water impact (only Right-Click Time Bombs float as kegs), and steering a turning boat *into* a `2.5s` self-damaging keg is suicidal. Likewise, Sea Turtles work because they are **predictable, immovable cover** that smoothly deflects your heading—letting rams shove turtles around would ruin your own cover angles.
   - **Naval adaptation ("Wave Push"):** Instead of ramming kegs with your hull, let **cannon shockwaves or stern wakes push floating kegs and Bomb Fish** sliding across the water around corners!

5. **⚠️ Stacking Three Meta-Loops (#4 Pick-1-of-3 + #5 Slay-the-Spire Map + #9 Townscaper)**
   - **Why it's too heavy:** Bomber Sea now has a clean, physical, on-board upgrade contest (**max 2 neutral Armored Shells** on screen that require spending shots to crack). Adding *Vampire Survivors* wave menus **and** a *Slay the Spire* node map/shop on top of `GAME_DESIGN.md`'s *Townscaper* city builder dilutes the physical board play.
   - **Better fit:** Keep normal upgrades **physical on the board** (cracking shells), and reserve a **Pick 1 of 2/3 Relic Chest** strictly for **Boss / Milestone waves** (e.g., after Wave 3 & Wave 6).

6. **ℹ️ Already Implemented (#1 Kamikaze & #4 Chain Fuse)**
   - **Small & Large Bomb Fish** already serve as kamikaze chain-reaction hazards, and `CombatSystem` **already chain-detonates** exposed kegs and Bomb Fish—so new ship roles should focus on **cover & shell interactions** rather than duplicating Bomb Fish.

---

## 11. What Was Missing: Mechanics Unique to *Broadside Bomber Sea*

These ideas lean directly into what *only* our game has—**shadow-casting moving turtles, chargeable broadsides, 2-max neutral item shells, and the cutaway tabletop ocean**:

### A. Cover-Aware & Loot-Contesting Enemy AI (Highest Impact!)
Instead of enemies that only orbit and shoot at you, give them behaviors that interact with **cover shadows** and **Armored Shells**:
- **🏴‍☠️ Raider Sloop (Shell Thief):** Fast, light pirate boat that **races to crack and steal neutral Armored Shells**! If it loots `+1 Blast Unit`, *its* bombs get bigger—and if you sink it, **it drops every upgrade it stole**! Suddenly every shell spawn is a mini tug-of-war.
- **🐢 Shadow Mortar Brig (Cover Camper):** Deliberately sails inside the **safe shadow side** of a Colossal Sea Turtle or Pillar while lobbing high-arcing shots over it—forcing you to flank, drop a **Time Bomb** ahead of the turtle's path, or pincer it with 2 active shots.
- **🧊 Cover Breaker:** Targets Icebergs near *your* ship first to strip away your 1-hit soft cover right before an Artillery ship's blast lands.

### B. "Checkmate" Crossfire Pincers (Rewarding Multi-Cannon & Time Bomb Play)
Because cover casts a **directional shadow wedge** *away* from a single blast:
- Once the player unlocks **`+1 Active Cannon`** or **`Time Bomb`**, they can plant a **Time Bomb on the left** of a Pillar/Turtle and fire a **Cannonball on the right** so the two explosions **overlap and eliminate the safe shadow wedge**!
- Reward kills scored against enemies hiding behind cover from a second angle with a **"🔥 CROSSFIRE CHECKMATE!"** bonus & extra loot drop.

### C. Tabletop Cutaway Edge & Waterfall Physics
Our isometric board has **two rocky back cliffs** (`-X, -Z`) and **two open cutaway water edges with a front-left Waterfall** (`+X, +Z`)—yet right now all 4 sides act like invisible walls:
- **Blast Knockback Surge:** Explosions push nearby ships, floating kegs, and Bomb Fish radially outward on a wave surge (stronger near the center, zero inside cover shadows).
- **Waterfall / Cutaway Ring-Outs:** Knocking an enemy ship (or launching a Bomb Fish) **off the open cutaway waterfall edge** triggers an instant **"🌊 WASHED OVER THE EDGE!"** kill! Meanwhile, the player also has to respect the open front edges when firing close-range self-blasts.

### D. Dynamic Sea Turtle & Obstacle Behaviors Across Waves
Keep the moving cover fresh from wave to wave:
- **Bubbling / Diving Turtles (Wave 3+):** Periodically a turtle's shell bubbles for `3s` before it **dives underwater for `4s`** and resurfaces elsewhere—preventing infinite camping behind one turtle.
- **Brazier / Magma Turtle:** A rare turtle carrying a **lit Fire Brazier** on its shell; landing a cannonball directly on its brazier **supercharges** the volcanic blast by `+2 units` in every unblocked direction!
- **Floating Oil Slicks:** Sinking an enemy ship or Kraken leaves a dark **oil slick** on the water for `10s`. Any bomb touching the oil ignites the whole slick into a **curved fire barrier** that wraps around obstacles.

---

## Revised Recommended Roadmap for Bomber Sea
| Step | Feature | Why Start Here |
|---|---|---|
| **1** | **Blast Knockback Surge + Keg/Bomb-Fish Wave Push** | Makes explosions feel physical on water and gives a natural naval "Bomb Kick" |
| **2** | **3 Distinct Enemy Archetypes** (*Shell Thief*, *Shadow Mortar*, *Mine Layer*) | Turns every wave and every 2-item shell spawn into a tactical puzzle |
| **3** | **Diving Turtles + Oil Slick Chain Fires** (Wave 3+ modifiers) | Evolves the cover puzzle mid-run without cluttering the clean board |
| **4** | **Milestone Relic Chest (Wave 3 / 6) + Multi-Phase Kraken Boss** | Gives a clear 6–8 wave arc with build variety while keeping normal loot physical |

