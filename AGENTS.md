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

## 2. UI & Editor Slider Rules
- **Realtime slider updates:** Every slider (`<input type="range">`) in the Debug UI (`src/debugPanel.js`) and Map/Island/Curve Editors (`src/spawnMapEditor.js`, `src/islandEditorPanel.js`, `src/curveEditor.js`) MUST apply its gameplay and visual impact in realtime on the `input` event while the user is dragging the slider — never defer live updates until mouse release (`change`).
- **Keep `change` for persistence & undo only:** Use the `change` event strictly for saving (`localStorage` / `/api/storage`), pushing undo snapshots, or non-realtime cleanup, and never rebuild the active slider's DOM inside `input` (so dragging never loses focus).
