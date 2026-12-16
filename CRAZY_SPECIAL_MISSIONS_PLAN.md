# Crazy Delivery — Periodic Special Missions Implementation Plan

This is a self-contained, execution-ready implementation spec for adding **periodic high-reward Special Missions** alongside normal Delivery contracts in **Crazy Delivery** mode (`mode === 'crazy'`).

**Core Pacing Rule:**
- **~75–80% Delivery:** Every dispatch always offers the 3 standard Delivery contracts (**Red Rush**, **Yellow Standard**, **Green Long Haul**).
- **Periodic Special Mission (~2× Cash + Big Master Time):** Every `crazySpecialEvery` completed deliveries (default `2`, tunable `1..5` in Debug), a **4th pulsing purple/gold `⭐ SPECIAL` island** blinks onto the Archipelago Sea Chart alongside the 3 deliveries.
- **Rotation:** Special Missions alternate between:
  1. **`🛡️ ISLAND DEFENSE` (`type: 'defense'`):** Race to a threatened island's harbor, then survive/clear an incoming monster siege before Harbor HP hits `0`.
  2. **`🐙 ALPHA BOUNTY` (`type: 'bounty'`):** Race to a danger zone near a client island and sink an oversized **Alpha Octopus** boss before the timer expires.

---

## 1. Confirmed Codebase Hooks (Verify Before Editing)

| File | Exact Symbols / Hooks |
| --- | --- |
| `src/config.js` | `DEFAULT_SHIP_STATS` (`crazyMasterTime`, `crazyTimeMult`, `crazyFlatBuffer`, `crazyTopology`), `CRAZY_ISLANDS` (12 islands), `MODE_DEFAULT_OVERRIDES.crazy` |
| `src/monsters.js` | `BombFish.update(dt, time, player, ships, onExplode)` (lines ~352–465), `Octopus` constructor & `update`, `MonsterManager.spawnBombFish(posOrDir, isLarge)` (returns `bf`), `MonsterManager.spawnOctopus(posOrDir)` (returns `octo`) |
| `src/crazyDelivery.js` | `CrazyDeliveryManager` (`phase`, `deliveries`, `cash`, `masterTimeLeft`, `missionTimeLeft`, `activeMission`, `missionChoices`, `generateMissionChoices`, `acceptMission`, `update`, `getActiveTargetInfo`, `_completeDelivery`, `getIslandHarborPose`) |
| `src/main.js` | `openCrazyDispatch(choices, originIdx, viewOnly, receipt)`, `drawCrazySeaChart(highlightMission, nowMs)`, `renderCrazyMissionSelection()`, `crazyChartCanvas` click handler, `crazyDelivery.update(dt, elapsed, player)`, `debugSliderKeys`, `syncDebugInputs()` |
| `src/hud.js` | `#scoreboard-crazy` update block (`isCrazy`), `_updateEdgeIndicators(..., crazyDelivery, isCrazy)` |
| `index.html` & `src/style.css` | `#scoreboard-crazy`, `#crazy-dispatch-modal`, `#crazy-chart-canvas`, `#crazy-mission-list`, `#dbg-tab-general` (`data-modes="crazy"`) |

---

## 2. Config & Debug Knobs (`src/config.js`, `index.html`, `src/main.js`)

### 2.1 `src/config.js`
Add to `DEFAULT_SHIP_STATS` right under `crazyTopology`:
```js
crazySpecialEvery: 2,     // Spawn a Special Mission on the Sea Chart every N deliveries (1 = every dispatch)
crazyDefenseDuration: 28, // Island Defense siege duration (seconds)
crazyDefenseHarborHp: 100,// Island Defense harbor HP pool
```

### 2.2 `index.html` (`#dbg-tab-general`, under `CRAZY DELIVERY`)
Add two debug sliders inside `data-modes="crazy"`:
```html
<label class="dbg-row" data-modes="crazy">
  <span>Special Every</span>
  <input type="range" id="dbg-crazySpecialEvery" min="1" max="5" step="1" value="2" />
  <span class="dbg-val" id="val-crazySpecialEvery">2</span>
</label>
<label class="dbg-row" data-modes="crazy">
  <span>Defense Sec</span>
  <input type="range" id="dbg-crazyDefenseDuration" min="15" max="60" step="5" value="28" />
  <span class="dbg-val" id="val-crazyDefenseDuration">28</span>
</label>
```
Wire `'crazySpecialEvery'` and `'crazyDefenseDuration'` into `debugSliderKeys` in `src/main.js` (and format them as integer strings in `formatDebugVal`).

---

## 3. Monster Targeting & Alpha Boss Support (`src/monsters.js`)

Keep edits minimal and opt-in so Skirmish, Solo, Bomber, and Uber Delivery are **100% unchanged**.

### 3.1 `BombFish` Harbor Siege Target (`src/monsters.js`)
In `BombFish.update(dt, time, player, ships, onExplode)`:
1. Allow an optional `this.harborTarget` object: `{ pos: THREE.Vector3, radius: number, onHit: (dmg) => void }`.
2. When `this.harborTarget` is set:
   - Steer toward `this.harborTarget.pos` instead of `player.position` (unless the player sails within `10` units, optional, or keep focused on harbor so it feels like true defense!).
   - **Skip shoreline repulsion** for the island owning the target harbor (`this.harborTarget.islandDir`), otherwise `BombFish` will get pushed away from the island before reaching the pier!
   - Check harbor impact before/alongside ship impact:
     ```js
     if (
       this.harborTarget &&
       worldSurfaceDistance(this.position, this.harborTarget.pos) <=
         this.harborTarget.radius + this.radius
     ) {
       this.harborTarget.onHit?.(this.isLarge ? 22 : 12);
       onExplode(this);
       return;
     }
     ```
3. Keep normal player/cannon/splash-shield interaction intact: if the player shoots or stuns a siege Bomb Fish, it dies/stuns normally without damaging the harbor.

### 3.2 `Octopus` Alpha Boss Options (`src/monsters.js`)
Update `MonsterManager.spawnOctopus(posOrDir, opts = null)`:
- Pass `opts` into `new Octopus(this.scene, posOrDir, opts)`.
- If `opts?.isAlpha`:
  - Scale `this.mesh.scale.setScalar(opts.scale ?? 1.55)` and `this.radius *= (opts.scale ?? 1.55)`.
  - Multiply `this.maxHp = Math.round(this.maxHp * (opts.hpMult ?? 2.2))`; `this.hp = this.maxHp`.
  - Tint body material emissive slightly crimson/gold (`0x6b1d3a`) so the Alpha Boss looks unmistakably distinct from regular octopuses.
  - Refresh health bar (`this._updateHealthBar()`).

---

## 4. Mission Data Schema & State Machine (`src/crazyDelivery.js`)

### 4.1 Unified Mission Object Schema
Extend mission objects returned by `generateMissionChoices(originIdx, playerPos)`:

- **Standard Delivery** (existing 3 cards):
  ```js
  {
    id,
    type: 'delivery',
    isSpecial: false,
    tier: 1,
    requiredGear: null,
    colorTier: 'red' | 'yellow' | 'green',
    label: 'RUSH' | 'STANDARD' | 'LONG HAUL',
    originIdx,
    pickupIdx,
    deliverIdx,
    crateCount,
    baseCash,
    basePts,
    timeLimit,
    masterBonusSec,
    distance,
  }
  ```

- **Special Mission — `🛡️ ISLAND DEFENSE`** (`type: 'defense'`):
  ```js
  {
    id: `sp_def_${this.deliveries}`,
    type: 'defense',
    isSpecial: true,
    tier: 1,
    requiredGear: null,
    colorTier: 'special',
    label: '⭐ SPECIAL · DEFENSE',
    icon: '🛡️',
    originIdx,
    pickupIdx: targetIslandIdx,   // Blinking client island on Sea Chart!
    deliverIdx: targetIslandIdx,  // Same harbor
    crateCount: 0,
    baseCash: 720,                // ~2x standard payout
    basePts: 720,
    arrivalTimeLimit,             // Computed via travel time to harbor + flat buffer
    siegeDuration: BASE_SHIP_STATS.crazyDefenseDuration ?? 28,
    harborMaxHp: BASE_SHIP_STATS.crazyDefenseHarborHp ?? 100,
    masterBonusSec: 26,
    distance,
    desc: 'Race to the threatened harbor and intercept incoming monster waves!',
  }
  ```

- **Special Mission — `🐙 ALPHA BOUNTY`** (`type: 'bounty'`):
  ```js
  {
    id: `sp_bty_${this.deliveries}`,
    type: 'bounty',
    isSpecial: true,
    tier: 1,
    requiredGear: null,
    colorTier: 'special',
    label: '⭐ SPECIAL · BOUNTY',
    icon: '🐙',
    originIdx,
    pickupIdx: targetIslandIdx,   // Blinking client island on Sea Chart!
    deliverIdx: targetIslandIdx,
    crateCount: 0,
    baseCash: 680,
    basePts: 680,
    timeLimit: arrivalTimeLimit + 32,
    masterBonusSec: 22,
    distance,
    desc: 'Hunt down the Alpha Octopus terrorizing waters near this harbor!',
  }
  ```

### 4.2 Cadence Rule in `generateMissionChoices`
- Track `this.specialCounter = 0` (reset in `start()`).
- Check `const every = Math.max(1, Math.round(BASE_SHIP_STATS.crazySpecialEvery ?? 2));`
- Spawn a 4th Special Mission whenever:
  - `(this.deliveries > 0 && this.deliveries % every === 0)` **OR** `(every === 1)` (so setting `Special Every = 1` in Debug shows a Special Mission immediately on Dispatch #1 for instant testing!).
- Pick `targetIslandIdx` NOT in `usedPickup` and `!== originIdx` so the 4th blinking island never overlaps the 3 delivery client islands on the Sea Chart!
- Alternate type: `const specialType = this.specialCounter % 2 === 0 ? 'defense' : 'bounty';` (increment `this.specialCounter` when a Special Mission is generated or completed).

### 4.3 Extended State Machine in `CrazyDeliveryManager`
Pass `monsters` (reference to `MonsterManager`) into `CrazyDeliveryManager` constructor (or via `crazyDelivery.setMonsterManager(monsters)` in `src/main.js`).

Add 3 new phases to `this.phase`:
- `'pick_mission'` (existing)
- `'to_pickup'` (existing delivery leg 1)
- `'to_deliver'` (existing delivery leg 2)
- **`'to_defense'`** — Player accepted `🛡️ Island Defense` and is racing to `activeMission.pickupIdx`'s harbor before `missionTimeLeft` hits `0`.
  - Beacon at that harbor flashes **crimson/purple (`0xc084fc` / `0xf43f5e`)** with sign `🛡️ DEFEND!`.
  - When player enters `HARBOR_RADIUS + 10` of that harbor:
    - Transition to **`'defending'`**.
    - Set `this.defenseHarborHp = activeMission.harborMaxHp`, `this.defenseHarborMaxHp = activeMission.harborMaxHp`.
    - Set `this.missionTimeLimit = activeMission.siegeDuration`, `this.missionTimeLeft = activeMission.siegeDuration`.
    - Set `this.defenseSpawnTimer = 0.6`, `this.defenseWaveKills = 0`, `this.defenseAttackers = []`.
    - Toast: `🛡️ MONSTER SIEGE STARTED! PROTECT THE HARBOR FOR ${activeMission.siegeDuration}s!`
- **`'defending'`** — Active siege loop inside `update(dt, time, player)`:
  - Count down `this.missionTimeLeft -= dt`.
  - Every `2.8s` (`this.defenseSpawnTimer`), spawn `2` Bomb Fish (1 small, 1 large every other spawn) at arc distance `36–48` units from the harbor on the open-water side, with `bf.harborTarget = { pos: harborPos, radius: HARBOR_RADIUS, islandDir: CRAZY_ISLANDS[idx].dir, onHit: (dmg) => this._damageDefenseHarbor(dmg) }`. Track them in `this.defenseAttackers`.
  - Once during the siege (at `t = 50%`), spawn `1` `Octopus` near the harbor (`distance ~34`) to ramp up excitement.
  - **Failure condition:** If `this.defenseHarborHp <= 0`:
    - Cleanup remaining `defenseAttackers` (`bf.harborTarget = null`), toast `💥 HARBOR OVERRUN! DEFENSE FAILED`, reset to `'pick_mission'` (does NOT end Master Clock).
  - **Success condition:** When `this.missionTimeLeft <= 0` and `this.defenseHarborHp > 0`:
    - Cleanup `bf.harborTarget = null` on surviving attackers.
    - Calculate **Flawless / Integrity Bonus:** `hpRatio = this.defenseHarborHp / this.defenseHarborMaxHp`, `integrityBonus = hpRatio >= 0.75 ? 200 : hpRatio >= 0.4 ? 100 : 0`.
    - Call `_completeSpecialMission(player, activeMission.pickupIdx, { gradeTag: hpRatio >= 0.75 ? 'HEROIC DEFENSE!' : 'HARBOR SAVED!', bonusCash: integrityBonus, bonusLabel: 'Harbor Integrity' })`!
- **`'bounty_hunt'`** — Player accepted `🐙 Alpha Bounty`:
  - Immediately spawn 1 Alpha Octopus (`monsters.spawnOctopus(spawnPos, { isAlpha: true, scale: 1.55, hpMult: 2.2 })`) at ~`26` units seaward of `activeMission.pickupIdx`'s harbor and store `this.bountyBoss = octo`.
  - `getActiveTargetInfo(playerPos)` returns `{ pos: this.bountyBoss.position, name: 'Alpha Octopus', prefix: '🐙', color: '#f43f5e', dist }` so BOTH the **3D Overhead Bow Arrow** and **HUD Edge Arrow** track the moving boss live!
  - **Success condition:** In `update(dt, time, player)`, when `this.bountyBoss && !this.bountyBoss.alive`:
    - Compute speed bonus from remaining `missionTimeLeft / missionTimeLimit`.
    - Call `_completeSpecialMission(player, activeMission.pickupIdx, { gradeTag: 'MONSTER SLAIN!', bonusCash: speedCashBonus, bonusLabel: 'Speed Bonus' })`!
  - **Failure condition:** If `this.missionTimeLeft <= 0`, clear `this.bountyBoss` reference, toast `⏰ BOUNTY ESCAPED!`, return to `'pick_mission'`.

### 4.4 `_completeSpecialMission(player, islandIdx, extra)`
Mirror `_completeDelivery` so it plugs right into the existing **2-step Reward → Next Mission** modal (`#crazy-payout-banner` + animated Cash count-up + paused timers!):
- `payout = Math.round(m.basePts * this.huntMult) + (extra.bonusCash || 0)`
- `this.cash += payout`, `this.deliveries += 1` (or track `this.specialsCompleted += 1` and don't double-trigger special immediately on next dispatch!).
- `this.masterTimeLeft = Math.min(180, this.masterTimeLeft + m.masterBonusSec)`
- Pass `receipt` with `{ isSpecial: true, specialTitle: m.label, speedTag: extra.gradeTag, baseCash: m.basePts, huntMult: this.huntMult, speedCashBonus: extra.bonusCash, bonusLabel: extra.bonusLabel, payout, timeAdded: m.masterBonusSec, deliveries: this.deliveries }` into `this.onOpenDispatch?.(this.missionChoices, islandIdx, receipt)`.

---

## 5. Sea Chart, HUD & Visual Feedback (`index.html`, `src/style.css`, `src/hud.js`, `src/main.js`)

### 5.1 Sea Chart Blinking Special Island (`src/main.js` — `drawCrazySeaChart`)
- When `c.isSpecial` is true:
  - Draw a **double concentric pulsing purple/gold ring** (`#c084fc` outer + `#fde047` inner) that blinks slightly faster (`Math.sin(nowMs * 0.011)`).
  - Draw the mission icon (`🛡️` or `🐙`) right next to the blinking island dot so the player spots it immediately before clicking!
- In `drawCrazySeaChart`, when a Special Mission is selected (`highlightMission.isSpecial`):
  - Draw a single dashed purple/crimson line from `You → Target Island` (instead of a 2-leg Pickup → Deliver line).
- In `renderCrazyMissionSelection()`:
  - Add CSS class `.tier-special` (`border-left: 4px solid #c084fc; background: linear-gradient(135deg, rgba(192, 132, 252, 0.14), rgba(250, 204, 21, 0.08));`).
  - Show a gold `⭐ 2× CASH SPECIAL` badge, the mission's `desc` (e.g. `"Defend Coral Lagoon Harbor for 28s"` or `"Slay Alpha Octopus near Foundry Atoll"`), Harbor HP / Siege Time or Boss HP, payout `$720 + +26s`, and `🛡️ ACCEPT SPECIAL` / `🐙 ACCEPT BOUNTY` button.
- Update the `"SELECT A CLIENT ISLAND"` prompt legend to also show `<span style="color:#d8b4fe">★ Special (2× Cash)</span>`.

### 5.2 Live Special Objective Bar on HUD (`index.html`, `src/style.css`, `src/hud.js`)
Add a slim floating bar right below `#scoreboard-crazy` (`#crazy-special-bar`, hidden unless `phase === 'defending' || phase === 'bounty_hunt'`):
- During **`'defending'`**:
  - Shows `🛡️ HARBOR HP: 88 / 100` with a green→amber→red progress fill bar + `HOLD OUT: 18s`.
- During **`'bounty_hunt'`**:
  - Shows `🐙 ALPHA OCTOPUS HP` with a crimson boss HP bar + distance.

### 5.3 Harbor Beacon & Arrow Colors (`src/crazyDelivery.js`)
- `'to_defense'` / `'defending'`: Beacon flashes **purple/red (`0xc084fc` / `0xf43f5e`)** with sign `🛡️ DEFEND!` (`42` units tall, 4× harbor height).
- `'bounty_hunt'`: 3D Bow Arrow & HUD Edge Arrow turn **crimson (`0xf43f5e`)** and lock onto `this.bountyBoss.position` (`🐙 Alpha Octopus · <N>m`).

---

## 6. Clean Cleanup & Edge Cases Checklist
1. **`crazyDelivery.clear()`:** Always clear `this.defenseAttackers` (null out `bf.harborTarget`) and `this.bountyBoss = null` so Restart / Mode Switch never leaks targets into another run.
2. **Topology Toggle (`Sphere ↔ Flat Sea`):** In `resyncTopology()`, cancel or reposition any active defense/bounty safely (if in `'defending'` or `'bounty_hunt'`, safely reset `phase = 'pick_mission'` and regenerate choices).
3. **Timer Pause:** While `this.dispatchOpen === true` (including Step 1 Reward Celebration), BOTH `masterTimeLeft` and `missionTimeLeft` stay paused and defense wave spawns do not tick.
4. **Session-Only Cash:** Special Mission cash payouts add strictly to `crazyDelivery.cash` (never touching Uber Delivery's `localStorage` cash).
5. **Update `CODEBASE_MAP.md`:** Mention Special Missions (`Island Defense`, `Alpha Bounty`) in the `Crazy Delivery` row and `src/crazyDelivery.js` description.

---

## 7. Step-by-Step Verification Plan
1. **Syntax check:** `node --check src/config.js src/monsters.js src/crazyDelivery.js src/hud.js src/main.js`.
2. **Debug cadence test:** Start **Crazy Delivery**, open Debug (`⚙`), set `Special Every = 1`, restart (or complete Delivery #1), and confirm a **4th pulsing purple/gold `⭐ SPECIAL` island** appears on `#crazy-chart-canvas` without overlapping the 3 delivery islands.
3. **Island Defense flow:**
   - Click the blinking `⭐` island → confirm `🛡️ SPECIAL · DEFENSE` card shows `$720 · +26s` and single-leg route preview.
   - Click `🛡️ ACCEPT SPECIAL` → confirm 3D bow arrow & HUD edge arrow point to `<Island> Harbor` (`🛡️`) and the tall beacon flashes purple/red.
   - Sail into the harbor → confirm `#crazy-special-bar` appears with `HARBOR HP`, Bomb Fish spawn and steer toward the harbor pier, shooting them stops harbor damage, and surviving until `0s` opens the **2-step Delivery Payout** screen (`HEROIC DEFENSE!`, animated Cash count-up, timers paused) before `🗺️ CHOOSE NEXT MISSION`.
4. **Alpha Bounty flow:**
   - Trigger the next Special Mission → confirm `🐙 SPECIAL · BOUNTY` spawns an oversized crimson-glowing Alpha Octopus, `#crazy-special-bar` shows the Boss HP bar, arrows track the boss live, and sinking it triggers the **2-step Reward Payout** screen with Cash count-up.
5. **Regression check:** Confirm **Uber Delivery** and **Fleet Skirmish** still spawn normal Bomb Fish & Octopuses with zero console errors.
