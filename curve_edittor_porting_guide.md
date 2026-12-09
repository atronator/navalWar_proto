# Curve Editor Porting Guide

## Overview — What This Editor Does

`DifficultyCurveEditor` ([`src/curveEditor.js`](src/curveEditor.js)) is a lightweight, zero-framework HTML5 `<canvas>` + DOM multi-channel curve editor designed for tuning wave, level, or delivery progression curves in real time.

### Key Features
- **Multi-Channel Curve Switching:** Automatically generates colored channel pills from a `curveDefs` array (`Spawn Rate`, `Enemy HP`, `Enemy Speed`, `Fire Rate`, etc.). Inactive curves render faintly behind the active curve for easy comparison.
- **Visual & Numeric Editing:**
  - Drag any control node vertically (snapped to `def.step` and clamped to `[def.min, def.max]`).
  - Type an exact percentage directly into the selected node's numeric input (`<Label> #X: [ val ] %`) to update the graph immediately.
- **Zoom & Pan:**
  - Zoom in/out across stages using `+`, `−`, `All`, or the **mouse wheel** (zooms toward the hovered stage).
  - Pan across zoomed stages using `◀` / `▶`, **Middle-drag**, or **Alt + drag**.
- **Range Selection & Pattern Repeat:**
  - Select a stage range (`SEL #A–#B`) using the **Range** tool or **Shift + drag** in **Edit** mode.
  - Resize an existing selection directly using the draggable **left/right edge handles** on the selection band.
  - Click **Repeat ↻** to tile the selected pattern across all remaining stages, with an optional **`Y±%`** offset added per repeat cycle.
- **Quick Presets:** One-click `Gentle`, `Linear`, `S-Curve`, and `Flat 100%` curve generators.
- **Right-Click Duplicate Curve:** Right-click inside the graph to open a checkbox popover (`Copy "<Curve>" to:`) and copy the active curve's values into one or more other curves (automatically clamped/snapped to each target curve's bounds).
- **Live Stage Marker:** Displays a vertical green `NOW` marker at the current gameplay stage (`getActiveStage()`).

---

## Current Files in This Project

| File | What It Holds |
| --- | --- |
| `src/curveEditor.js` | `DifficultyCurveEditor` class (canvas rendering, pointer handling, toolbar, repeat, presets, duplicate menu) |
| `src/config.js` | `DIFFICULTY_CURVE_STEPS`, `DIFFICULTY_CURVE_DEFS`, `getDefaultDifficultyCurves()`, `getDifficultyCurveValue()` |
| `src/style.css` | `.curve-*` styles (`.curve-pills`, `.curve-toolbar`, `.curve-canvas`, `.curve-repeat-row`, `.curve-presets`, `.curve-dup-menu`) |
| `src/main.js` | Instantiates `DifficultyCurveEditor` in `#dbg-tab-curves` and wires `onChange` to live gameplay |

---

## How to Make It Portable (Single-File Drop-In)

`src/curveEditor.js` is already pure vanilla JS with no external libraries. To drop it into any other project (Vanilla JS, React, Vue, Electron, Three.js, etc.), decouple the two project-specific ties:

### 1. Remove the `./config.js` Import
Replace `import { DIFFICULTY_CURVE_STEPS } from './config.js';` with a constructor option `steps = 30` stored as `this.steps`:

```js
constructor({
  container,
  curveDefs,
  getCurves,
  steps = 30,
  getActiveStage = () => 1,
  getStageLabel = () => 'WAVE',
  onChange = null,
}) {
  this.steps = steps;
  this.viewEnd = steps - 1;
  // ...
}
```
Update all references from `DIFFICULTY_CURVE_STEPS` inside `curveEditor.js` to `this.steps`.

### 2. Self-Inject Scoped CSS
Instead of copying `.curve-*` classes into every project's stylesheet, inject a `<style id="curve-editor-styles">` tag once when the first `DifficultyCurveEditor` instance mounts:

```js
function injectCurveEditorStyles() {
  if (document.getElementById('curve-editor-styles')) return;
  const style = document.createElement('style');
  style.id = 'curve-editor-styles';
  style.textContent = `/* paste .curve-* rules from src/style.css here */`;
  document.head.appendChild(style);
}
```
*(Alternatively, wrap the component in a `<curve-editor>` Custom Element with Shadow DOM for full CSS isolation.)*

### 3. Add Built-In Evaluation & Serialization Helpers
Add helper methods so the host project doesn't need `config.js` helpers:

```js
evaluate(curveId, stage = 1) {
  const arr = this.getCurves()?.[curveId];
  if (!Array.isArray(arr) || arr.length === 0) return 1.0;
  const idx = Math.max(0, Math.min(arr.length - 1, Math.round(stage) - 1));
  return arr[idx] ?? 1.0;
}

exportJSON() {
  return JSON.stringify(this.getCurves(), null, 2);
}

importJSON(json) {
  const parsed = typeof json === 'string' ? JSON.parse(json) : json;
  const target = this.getCurves();
  for (const def of this.curveDefs) {
    if (Array.isArray(parsed?.[def.id])) {
      target[def.id] = Array.from({ length: this.steps }, (_, i) => {
        const v = parsed[def.id][Math.min(i, parsed[def.id].length - 1)] ?? 1.0;
        return Math.max(def.min, Math.min(def.max, v));
      });
    }
  }
  this.refresh();
}
```

---

## Drop-In Usage Examples

### Vanilla JS
```js
import { DifficultyCurveEditor } from './curveEditor.js';

const curveDefs = [
  { id: 'spawnRate', label: 'Spawn Rate', color: '#38bdf8', min: 0.1, max: 2.5, step: 0.05 },
  { id: 'enemyHp',   label: 'Enemy HP',   color: '#f87171', min: 0.2, max: 3.0, step: 0.05 },
];

const curves = {
  spawnRate: Array(30).fill(1.0),
  enemyHp: Array(30).fill(1.0),
};

const editor = new DifficultyCurveEditor({
  container: document.getElementById('curve-panel'),
  curveDefs,
  steps: 30,
  getCurves: () => curves,
  getActiveStage: () => currentWave,
  getStageLabel: () => 'WAVE',
  onChange: (curveId, stageIdx, value) => {
    // Save to localStorage or update live simulation
  },
});
```

### React Wrapper
```jsx
import { useEffect, useRef } from 'react';
import { DifficultyCurveEditor } from './curveEditor.js';

export function CurvePanel({ curveDefs, curves, currentStage, onChange }) {
  const hostRef = useRef(null);
  const editorRef = useRef(null);

  useEffect(() => {
    if (!hostRef.current) return;
    editorRef.current = new DifficultyCurveEditor({
      container: hostRef.current,
      curveDefs,
      getCurves: () => curves,
      getActiveStage: () => currentStage,
      onChange,
    });
    return () => {
      if (hostRef.current) hostRef.current.innerHTML = '';
    };
  }, [curveDefs]);

  useEffect(() => {
    editorRef.current?.refresh();
  }, [currentStage, curves]);

  return <div ref={hostRef} />;
}
```
