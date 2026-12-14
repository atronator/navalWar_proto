# Crazy Delivery — Mode Design & Implementation Spec

A 5th game mode inspired by *Crazy Taxi*: sail across a large archipelago (default spherical globe `worldScale = 2.3`, toggleable to Flat Sea in Debug) with 7 themed islands, reef obstacles, pirates, and sea monsters.

---

## 1. Core Gameplay Loop

1. **Sea-Chart Mission Dispatch (Uber-style Map Popup):**
   - At match start and whenever docking at any island's Dispatch Ring (`pick_mission` state), a **Sea-Chart Mission Picker** opens (timers pause while choosing).
   - **Left:** Interactive 2D Sea Chart showing all 7 islands, reef obstacles, your ship, and the `You → 📦 Pickup Island → 🏁 Delivery Island` route for the hovered/selected contract.
   - **Right:** 3 color-coded Mission Cards:
     - **🔴 Rush (Short):** Nearby pickup & drop-off, tight contract timer, quick payout + `+8s` Master Time.
     - **🟡 Standard (Medium):** Mid-range relay across hazard waters, balanced payout + `+14s` Master Time.
     - **🟢 Long Haul (Long):** Cross-ocean voyage through monster territory, huge payout + `+22s` Master Time.
2. **3D Overhead Bow Arrow (*Crazy Taxi* style):**
   - A large floating 3D arrow ahead of your bow points straight along the surface toward your current waypoint (Pickup Island → Delivery Island, or nearest Dispatch Island when idle), shifting Green → Yellow → Red as the contract timer gets urgent.
3. **Non-Stop Elastic Pickup (`to_pickup` → `to_deliver`):**
   - Sweeping through Pickup Island's glowing ring automatically hooks the order's cargo crates onto your elastic tow train without stopping your ship.
4. **Monster Hunt Multiplier:**
   - Destroying enemy ships (`+0.35×`) or monsters (`+0.15×`–`+0.50×`) while on an active contract stacks your live **Hunt Multiplier** (up to `3.5×`), multiplying your delivery payout.
5. **Dual Timers & Speed Grades:**
   - **Master Session Clock** (`90s` start; `0s` = Game Over).
   - **Contract Fare Timer** (per order; `0s` cancels the current order and drops cargo for `$0` without ending the run).
   - Delivering fast awards extra Master Time (`SPEEDY! +8s` / `NORMAL +3s` / `SLOW +0s`).

---

## 2. Obstacle-Aware Minimum Delivery Time Formula

$$T_{\min} = \frac{D_{A \to B} + \Delta_{\text{obs}}(A, B)}{v_{\text{ship}}} + \frac{D_{B \to C} + \Delta_{\text{obs}}(B, C)}{v_{\text{ship}} \cdot m_{\text{drag}}(N)} + T_{\text{turn}}$$

$$T_{\text{limit}} = \left\lceil T_{\min} \cdot B_{\text{tier}} \cdot \frac{\text{crazyTimeMult}}{1.28} + B_{\text{flat}} \right\rceil$$

- $\Delta_{\text{obs}}$ adds `0.65 × penetrationDepth` for every island/reef lying along the direct segment.
- $m_{\text{drag}}(N) = \max(0.55, 1 - N \cdot \text{uberCargoDrag})$ accounts for loaded cargo drag on Leg 2.
- $T_{\text{turn}} = 3.0\text{s}$ accounts for turning/maneuvering at Pickup Island B.

---

## 3. Future Mission Tiers & Special Gear Hooks

Every mission card carries `{ tier: 1, requiredGear: null }`. Future updates can unlock **Action Gear** (`🌊 Wave Jump` to vault sandbars, `🪝 Grapple Hook` to capture live sea monsters & moving convoys, `⚡ Storm Ram` to smash blockades) to gate **Tier 2 / Tier 3** contracts on the exact same Dispatch Map.
