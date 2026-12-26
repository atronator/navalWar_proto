# Broadside Armada — Ocean Life & World Dressing Creative Direction

> **Problem:** Especially at larger `worldScale` (e.g., `5.5×`) and high ship speeds, open stretches between islands feel empty because every square meter is uniform turquoise water containing only enemies or obstacles. There is little ambient life, few mid-scale speed/horizon landmarks, and few interactive "sea toys" to steer toward between contracts.
>
> **Art Direction Principle:** Preserve the miniature storybook-diorama / *Wind Waker* aesthetic (`toonMat` + crisp ink edges, tilt-shift depth of field) and keep combat readability razor-sharp — never add noisy surface clutter that hides red AoE rings, spike walls, or incoming projectiles. Favor chunky, stylized, instanced-mesh props with clear silhouettes.

---

## 1. Interactive "Sea Toys" *(Fun micro-decisions every 3–5 seconds between islands)*

- **Slipstream Wind Currents:** Curved ribbons of crisp white foam and animated wind lines flowing between islands. Riding inside a stream grants a speed surge and passive Boost trickle — turning open-ocean travel into a kinetic routing game.
- **Sail-Under Stone Sea Arches:** Dramatic low-poly rock arches rising from the water that the player can thread their ship underneath for a snappy stunt callout and `+15% Boost` pop.
- **Slingshot Whirlpools:** Swirling white-water spirals. Skimming the outer rim whips your ship around a tight turn with bonus exit speed; getting pulled into the dark center spins you out and slows you down.
- **Smashable Flotsam & Floating Barrels:** Bobbing clusters of driftwood, supply crates, and barrels along trade routes. Plowing straight through bursts crunchy wood splinters and awards small `+$15` Cash or Boost sparks.
- **Nautical Channel Buoys:** Bobbing red/green bell buoys with warm blinking lanterns spaced along shipping lanes — provides an immediate sense of speed and scale as they zip past your hull.

---

## 2. Living Ocean Wildlife *(Pure diorama charm, zero threat clutter)*

- **Breaching Whales:** Occasional stylized whales surfacing in the distance with a tall white blow-spout visible over the horizon, then arcing their tail fluke cleanly back beneath the waves.
- **Bow-Riding Dolphin Pods:** Friendly dolphins that briefly spawn alongside your ship during **Boost** and leap playfully across your foam wake.
- **Circling Seagulls:** Small crisp white V-wing flocks wheeling high above islands, half-sunk shipwrecks, and Sea Gem pockets (doubles as a natural diegetic landmark indicator).
- **Sub-Surface Silhouettes:** Soft dark-teal shapes of gliding **manta rays** or **giant sea turtles** swimming *underneath* the translucent caustic water — adds visual depth without competing with surface hazards.

---

## 3. Mid-Scale Landmarks *(Environmental storytelling on the horizon)*

- **Half-Sunk Pirate Galleons:** Tilted masts, tattered sails, and hull ribs jutting out of shallow sandbars — strong horizon anchors for circling gulls or tucked-away gems.
- **Stilt Fishing Shacks & Ancient Sea Pillars:** Tiny wooden lantern shacks on stilts or mossy stone ruins standing out in shallow water with fluttering cloth pennants.
- **Peaceful Neutral Traffic:** Tiny bobbing fishing boats near islands that puff smoke and veer out of your wake, making the archipelago feel like a living miniature world.

---

## 4. Breaking Up the Uniform Blue *(Water & Weather Variety)*

- **Shallow Turquoise Sandbars & Emerald Kelp Beds:** Submerged coral rings, sandbars, and swaying kelp patches that give the ocean natural visual texture (kelp can apply gentle drag unless boost-sliced through).
- **Localized Mist Banks & Drifting Rain Squalls:** Passing dark cloud columns dropping localized rain curtains over one patch of ocean that you can visibly sail into and out of.

---

## Recommended "Top 5 Starter Pack" *(Highest Visual + Gameplay Payoff at 60 FPS)*

1. **Slipstream Wind Currents** — instant sense of speed + fun between-island routing.
2. **Sail-Under Stone Sea Arches & Half-Sunk Shipwrecks** — memorable horizon silhouettes + stunt boosts.
3. **Channel Buoys & Smashable Flotsam Barrels** — crisp speed/scale cues + crunchy smash-through micro-rewards.
4. **Breaching Whales, Boost Dolphins & Circling Seagulls** — instant *Wind Waker* diorama charm (with gulls serving as natural landmarks).
5. **Sub-Surface Manta / Coral / Kelp Patches** — breaks up the uniform turquoise sea without cluttering surface hazard readability.

*Implementation note:* Expose density/toggle sliders in the Debug UI / Map Editor (with realtime `input` updates per `AGENTS.md`) and use instanced meshes / pooled groups so performance stays locked at 60 FPS.
