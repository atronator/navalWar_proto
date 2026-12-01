# Broadside Armada — Game Design Document (v2)

## Locked-In Design Pillars

### 1. Sinking, Power-Up Loss & Shipwreck Recovery
- **Lose All Temporary Power-Ups:** Sinking strips all active weapon/voyage power-ups (fire rate, blast size, extra cannons, range, ball speed, etc.).
- **Recoverable Shipwreck Cargo:** Collected resources (Coins, Wood, Iron, etc.) remain floating at the exact spot where your boat sank for a limited time, letting you sail back from port to recover them before they disappear.

### 2. Permanent Town Shipyard Upgrades (Per Level / Planet)
- Upgrades built/purchased through Town Shipyard buildings are **permanent for the duration of that level/planet**:
  - **Bigger Gas Tank (Fuel Capacity):** Extends how far and how long you can voyage from port.
  - **Larger Trawling Power:** Increases hauling/salvage strength for gathering loot, fish, and heavy resources.
  - **Bigger Ship with Stronger Body:** Upgrades hull size, max HP/armor, cargo capacity, and visual ship tier.

### 3. Townscaper-Style Procedural & Organic City Growth
- **Player-Placed Key Anchors:** The player chooses where to place **City Hall** and **ship-upgrade landmark buildings** (Shipyard, Foundry, Fuel Depot, etc.).
- **Procedural Organic Town:** All surrounding houses, merged rooflines, terraces, stairs, boardwalks, and over-water stilt piers **grow procedurally and organically** around those landmarks as the town progresses and population moves in—prioritizing a cohesive, handcrafted *Townscaper* aesthetic.

### 4. Fixed In-Game World Size, RTS Fog of War & Placeable Sea Portals
- **World Scale:** Fixed planet size during actual gameplay (`World Scale` slider remains available in the Debug UI for tuning).
- **RTS Fog of War:** At the start of a level/planet, only a small area around the base island is exposed; uncharted ocean is revealed progressively as the player travels outward.
- **Placeable Sea Portals:** As the city reaches specific growth levels, the player unlocks **Portals** that can be placed out at sea to link directly back to the **Base Island Port**.

---

## To Decide Later (Brainstorm Backlog)

1. **Implementation Start & Phasing:** Hold off on coding the economy/town loop until the remaining design details below are finalized.
2. **Out-of-Fuel Behavior:** Exact penalty when the gas tank hits `0%` (e.g., slow emergency-sail "limp home" + smaller fog-reveal radius + scavenging emergency fuel drops vs. harsher stall).
3. **Trawling Mechanics:** Passive auto-scooping net + physical stern tow-line with weight drag (*Dredge* + *Dome Keeper* hybrid) vs. active toggled net/winch.
4. **Temporary Weapon Power-Ups When Docking Safely:** Whether sea weapon upgrades stay equipped when you safely dock at port (and are *only* lost when sunk), or reset after each voyage.
5. **Population & Town Growth Triggers:** Automatic *Townscaper* sprouting driven by a **Prosperity meter** (banking Gold/Wood/Iron/Fish) vs. explicit **City Hall requests/milestones**.
6. **Planet Completion & Multi-Planet Carryover:** What completes a planet (e.g., Grand Lighthouse + Far-Side Boss) and what—if anything—carries over to the next planet (Ship Blueprints, Relics, Gold purse, or pure fresh start).
