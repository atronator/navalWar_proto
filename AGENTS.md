# Agent instructions

Before editing this game, check for `CODEBASE_MAP.md` at the repo root.
- If something is not sure, check with user first.
- If it exists, read it first and use it as the lookup for where systems live and which file to change.
- Confirm the relevant part against the code before editing. The map can be stale.
- If a change adds, removes, or moves a module, or changes how a system is wired, update `CODEBASE_MAP.md` in the same change.
- If `CODEBASE_MAP.md` is missing, explore the code as usual. Do not recreate the map unless asked.


## 1. Behavioral Rules (Karpathy Principles)
- **Think before coding:** State assumptions explicitly before writing code. If requirements or mechanics are ambiguous, ask instead of guessing.
- **Simplicity first:** Write the minimum code that solves the problem. No speculative abstractions, over-engineered managers, or unrequested "flexibility."
- **Surgical changes:** Touch only what the task requires. Never refactor adjacent scripts, rename existing fields, or touch scene/prefab files unless explicitly asked.
- **Goal-driven execution:** Define clear verification steps (compile check, unit test, or play-mode behavior) before editing, and loop until verified.
