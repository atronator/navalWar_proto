import { DIFFICULTY_CURVE_STEPS } from './config.js';

/**
 * Interactive multi-channel difficulty curve editor for the Debug Panel.
 * Supports:
 * - Zooming in/out across stages (buttons + mouse wheel) and panning
 * - Selecting a stage range (Range mode or Shift+Drag)
 * - Repeating the selected range forward with or without a per-cycle Y offset
 * - Auto-rendering channel pills for every entry in `curveDefs`
 */
export class DifficultyCurveEditor {
  constructor({
    container,
    curveDefs,
    getCurves,
    enemyUnlockDefs = [],
    getEnemyUnlocks = () => ({}),
    getEnemyIntervals = () => ({}),
    getActiveStage = () => 1,
    getStageLabel = () => 'WAVE',
    getEnabled = () => true,
    onToggleEnabled = null,
    onChange = null,
    onEnemySpawn = null,
  }) {
    this.container = container;
    this.curveDefs = curveDefs;
    this.getCurves = getCurves;
    this.enemyUnlockDefs = enemyUnlockDefs;
    this.getEnemyUnlocks = getEnemyUnlocks;
    this.getEnemyIntervals = getEnemyIntervals;
    this.getActiveStage = getActiveStage;
    this.getStageLabel = getStageLabel;
    this.getEnabled = getEnabled;
    this.onToggleEnabled = onToggleEnabled;
    this.onChange = onChange;
    this.onEnemySpawn = onEnemySpawn;

    this.activeId = curveDefs[0]?.id || 'spawnRate';
    this.toolMode = 'edit'; // 'edit' | 'range'
    this.selectedIndex = 0;
    this.dragIndex = -1;
    this.hoverIndex = -1;
    this.dragEnemyId = null;
    this.hoverEnemyId = null;
    this.hoverSpawnIconId = null;
    this.isSelectingRange = false;
    this.dragHandle = null; // null | 'start' | 'end'
    this.hoverHandle = null;
    this.rangeAnchor = 0;
    this.selStart = 0;
    this.selEnd = 3;
    this.yOffsetPct = 0;

    // X-axis viewport window in 0-based stage indices [viewStart, viewEnd]
    this.viewStart = 0;
    this.viewEnd = DIFFICULTY_CURVE_STEPS - 1;
    this.isPanning = false;
    this.panStartX = 0;
    this.panStartView = 0;

    this.cssWidth = 380;
    this.hasEnemyTrack = enemyUnlockDefs.length > 0;
    this.laneHeight = 18;
    const enemyAreaH = this.hasEnemyTrack ? enemyUnlockDefs.length * this.laneHeight + 6 : 0;
    this.cssHeight = 175 + enemyAreaH;
    this.pad = { left: 36, right: 12, top: 14, bottom: 22 + enemyAreaH };
    this.undoStack = [];
    this.redoStack = [];
    this._pendingInputSnapshot = null;
    this.dupMenuEl = null;
    this._onDocPointerDown = (e) => {
      if (this.dupMenuEl && !this.dupMenuEl.contains(e.target)) {
        this._closeDuplicateMenu();
      }
    };

    this._buildDom();
    this._bindEvents();
    this._observeResize();
    this.refresh();
  }

  /**
   * Reconfigure visible curve channels / unlock tracks when switching game modes.
   */
  setModeConfig({ curveDefs = null, enemyUnlockDefs = null, getStageLabel = null } = {}) {
    if (Array.isArray(curveDefs) && curveDefs.length > 0) {
      this.curveDefs = curveDefs;
      if (!this.curveDefs.some((d) => d.id === this.activeId)) {
        this.activeId = this.curveDefs[0].id;
      }
      if (this.pillsWrap) {
        this.pillsWrap.innerHTML = '';
        this.pillEls = new Map();
        for (const def of this.curveDefs) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'curve-pill';
          btn.dataset.curveId = def.id;
          btn.style.setProperty('--curve-color', def.color);
          btn.textContent = def.label;
          btn.addEventListener('click', () => {
            this.activeId = def.id;
            this.refresh();
          });
          this.pillsWrap.appendChild(btn);
          this.pillEls.set(def.id, btn);
        }
      }
    }
    if (Array.isArray(enemyUnlockDefs)) {
      this.enemyUnlockDefs = enemyUnlockDefs;
      this.hasEnemyTrack = enemyUnlockDefs.length > 0;
      const enemyAreaH = this.hasEnemyTrack ? enemyUnlockDefs.length * this.laneHeight + 6 : 0;
      this.pad.bottom = 22 + enemyAreaH;
    }
    if (typeof getStageLabel === 'function') {
      this.getStageLabel = getStageLabel;
    }
    this.refresh();
  }

  _observeResize() {
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.round(entry.contentRect.width);
        const h = Math.round(entry.contentRect.height);
        if (w > 60 && h > 80 && (w !== this.cssWidth || h !== this.cssHeight)) {
          this.cssWidth = w;
          this.cssHeight = h;
          this.canvas.width = w * 2;
          this.canvas.height = h * 2;
          this.refresh();
        }
      }
    });
    ro.observe(this.canvas);
  }

  _buildDom() {
    this.container.innerHTML = '';

    // 1. Auto-generated curve channel pills
    const pillsWrap = document.createElement('div');
    pillsWrap.className = 'curve-pills';
    this.pillsWrap = pillsWrap;
    this.pillEls = new Map();
    for (const def of this.curveDefs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'curve-pill';
      btn.dataset.curveId = def.id;
      btn.style.setProperty('--curve-color', def.color);
      btn.textContent = def.label;
      btn.addEventListener('click', () => {
        this.activeId = def.id;
        this.refresh();
      });
      pillsWrap.appendChild(btn);
      this.pillEls.set(def.id, btn);
    }
    this.container.appendChild(pillsWrap);

    // 2. Readout + numeric node value input + current stage badge
    const headerRow = document.createElement('div');
    headerRow.className = 'curve-readout-row';
    const editNodeWrap = document.createElement('div');
    editNodeWrap.className = 'curve-node-edit';
    this.titleEl = document.createElement('span');
    this.nodeValueInput = document.createElement('input');
    this.nodeValueInput.type = 'number';
    this.nodeValueInput.className = 'curve-node-input';
    this.nodeValueInput.title = 'Edit selected stage value (%)';
    this.nodeValueInput.addEventListener('focus', () => {
      this._pendingInputSnapshot = this._captureSnapshot();
    });
    this.nodeValueInput.addEventListener('input', () => {
      const def = this._getActiveDef();
      const curves = this.getCurves();
      const arr = curves?.[def.id];
      if (!arr) return;
      const pct = parseFloat(this.nodeValueInput.value);
      if (!Number.isFinite(pct)) return;
      if (this._pendingInputSnapshot) {
        this._pushSnapshot(this._pendingInputSnapshot);
        this._pendingInputSnapshot = null;
      }
      const val = Math.max(def.min, Math.min(def.max, Number((pct / 100).toFixed(3))));
      arr[this.selectedIndex] = val;
      this.refresh(true);
      this.onChange?.(def.id, this.selectedIndex, val);
    });
    const pctUnit = document.createElement('span');
    pctUnit.className = 'curve-node-unit';
    pctUnit.textContent = '%';
    editNodeWrap.append(this.titleEl, this.nodeValueInput, pctUnit);

    const enableWrap = document.createElement('label');
    enableWrap.className = 'curve-enable-toggle';
    enableWrap.title = 'Enable or disable Difficulty Curves & unlock gates for this mode (OFF = 1.00x neutral)';
    this.chkEnabled = document.createElement('input');
    this.chkEnabled.type = 'checkbox';
    this.chkEnabled.id = 'dbg-difficultyCurvesEnabled';
    this.chkEnabled.checked = Boolean(this.getEnabled());
    this.chkEnabled.addEventListener('change', () => {
      this.onToggleEnabled?.(this.chkEnabled.checked);
      this.refresh();
    });
    const enableLbl = document.createElement('span');
    enableLbl.textContent = 'Enable';
    enableWrap.append(this.chkEnabled, enableLbl);

    this.stageEl = document.createElement('span');
    this.stageEl.className = 'curve-stage-badge';
    headerRow.append(editNodeWrap, enableWrap, this.stageEl);
    this.container.appendChild(headerRow);

    // 3. Mode & Zoom/Pan toolbar
    const toolbar = document.createElement('div');
    toolbar.className = 'curve-toolbar';

    this.modeEditBtn = document.createElement('button');
    this.modeEditBtn.type = 'button';
    this.modeEditBtn.className = 'curve-tool-btn active';
    this.modeEditBtn.textContent = 'Edit';
    this.modeEditBtn.title = 'Drag nodes vertically to edit values';
    this.modeEditBtn.addEventListener('click', () => {
      this.toolMode = 'edit';
      this.refresh();
    });

    this.modeRangeBtn = document.createElement('button');
    this.modeRangeBtn.type = 'button';
    this.modeRangeBtn.className = 'curve-tool-btn';
    this.modeRangeBtn.textContent = 'Range';
    this.modeRangeBtn.title = 'Drag horizontally to select a stage range (or Shift+Drag)';
    this.modeRangeBtn.addEventListener('click', () => {
      this.toolMode = 'range';
      this.refresh();
    });

    const panLeftBtn = document.createElement('button');
    panLeftBtn.type = 'button';
    panLeftBtn.className = 'curve-tool-btn';
    panLeftBtn.textContent = '◀';
    panLeftBtn.title = 'Pan left';
    panLeftBtn.addEventListener('click', () => this._panBy(-2));

    const panRightBtn = document.createElement('button');
    panRightBtn.type = 'button';
    panRightBtn.className = 'curve-tool-btn';
    panRightBtn.textContent = '▶';
    panRightBtn.title = 'Pan right';
    panRightBtn.addEventListener('click', () => this._panBy(2));

    const zoomOutBtn = document.createElement('button');
    zoomOutBtn.type = 'button';
    zoomOutBtn.className = 'curve-tool-btn';
    zoomOutBtn.textContent = '−';
    zoomOutBtn.title = 'Zoom out';
    zoomOutBtn.addEventListener('click', () => this._zoomBy(1.35));

    const zoomInBtn = document.createElement('button');
    zoomInBtn.type = 'button';
    zoomInBtn.className = 'curve-tool-btn';
    zoomInBtn.textContent = '+';
    zoomInBtn.title = 'Zoom in';
    zoomInBtn.addEventListener('click', () => this._zoomBy(0.72));

    const zoomFitBtn = document.createElement('button');
    zoomFitBtn.type = 'button';
    zoomFitBtn.className = 'curve-tool-btn';
    zoomFitBtn.textContent = 'All';
    zoomFitBtn.title = 'Fit all stages';
    zoomFitBtn.addEventListener('click', () => {
      this.viewStart = 0;
      this.viewEnd = DIFFICULTY_CURVE_STEPS - 1;
      this.refresh();
    });

    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'curve-tool-btn';
    undoBtn.textContent = '↶';
    undoBtn.title = 'Undo (Ctrl+Z)';
    undoBtn.addEventListener('click', () => this.undo());
    this.undoBtn = undoBtn;

    const redoBtn = document.createElement('button');
    redoBtn.type = 'button';
    redoBtn.className = 'curve-tool-btn';
    redoBtn.textContent = '↷';
    redoBtn.title = 'Redo (Ctrl+Y)';
    redoBtn.addEventListener('click', () => this.redo());
    this.redoBtn = redoBtn;

    toolbar.append(
      this.modeEditBtn,
      this.modeRangeBtn,
      panLeftBtn,
      panRightBtn,
      zoomOutBtn,
      zoomInBtn,
      zoomFitBtn,
      undoBtn,
      redoBtn
    );
    this.container.appendChild(toolbar);

    // 4. Interactive Graph Canvas
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'curve-canvas';
    this.canvas.width = this.cssWidth * 2;
    this.canvas.height = this.cssHeight * 2;
    this.ctx = this.canvas.getContext('2d');
    this.container.appendChild(this.canvas);

    // 5. Repeat Selected Range + Y Offset row
    const repeatRow = document.createElement('div');
    repeatRow.className = 'curve-repeat-row';

    this.rangeBadgeEl = document.createElement('span');
    this.rangeBadgeEl.className = 'curve-range-badge';

    const offsetWrap = document.createElement('label');
    offsetWrap.className = 'curve-offset-wrap';
    offsetWrap.title = 'Optional Y offset (%) added per repeat cycle';
    const offsetLbl = document.createElement('span');
    offsetLbl.textContent = 'Y±%';
    this.offsetInput = document.createElement('input');
    this.offsetInput.type = 'number';
    this.offsetInput.className = 'curve-offset-input';
    this.offsetInput.min = '-100';
    this.offsetInput.max = '100';
    this.offsetInput.step = '5';
    this.offsetInput.value = '0';
    this.offsetInput.addEventListener('input', () => {
      const v = parseFloat(this.offsetInput.value);
      this.yOffsetPct = Number.isFinite(v) ? Math.max(-100, Math.min(100, v)) : 0;
    });
    offsetWrap.append(offsetLbl, this.offsetInput);

    const repeatBtn = document.createElement('button');
    repeatBtn.type = 'button';
    repeatBtn.className = 'curve-repeat-btn';
    repeatBtn.textContent = 'Repeat ↻';
    repeatBtn.title = 'Repeat selected range across remaining stages (with optional Y offset)';
    repeatBtn.addEventListener('click', () => this._repeatSelectedRange());

    repeatRow.append(this.rangeBadgeEl, offsetWrap, repeatBtn);
    this.container.appendChild(repeatRow);

    // 6. Quick Presets
    const presetRow = document.createElement('div');
    presetRow.className = 'curve-presets';
    const presets = [
      { id: 'gentle', label: 'Gentle' },
      { id: 'linear', label: 'Linear' },
      { id: 'scurve', label: 'S-Curve' },
      { id: 'flat', label: 'Flat 100%' },
    ];
    for (const p of presets) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'curve-preset-btn';
      btn.textContent = p.label;
      btn.addEventListener('click', () => this._applyPreset(p.id));
      presetRow.appendChild(btn);
    }
    this.container.appendChild(presetRow);
  }

  _bindEvents() {
    const getLocalPos = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * this.cssWidth,
        y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * this.cssHeight,
      };
    };

    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this._openDuplicateMenu(e.clientX, e.clientY);
    });

    this.canvas.addEventListener('dblclick', (e) => {
      const pos = getLocalPos(e);
      const enemyHit = this._hitTestEnemyMarker(pos.x, pos.y);
      if (enemyHit) {
        this._openIntervalMenu(enemyHit, e.clientX, e.clientY);
      }
    });

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const pos = getLocalPos(e);
        const factor = e.deltaY < 0 ? 0.78 : 1.28;
        const anchorIdx = this._nearestIndex(pos.x);
        this._zoomBy(factor, anchorIdx);
      },
      { passive: false }
    );

    this.canvas.addEventListener('pointerdown', (e) => {
      this._closeDuplicateMenu();
      const pos = getLocalPos(e);
      if (e.button === 1 || e.altKey) {
        this.isPanning = true;
        this.panStartX = pos.x;
        this.panStartView = this.viewStart;
        this.canvas.setPointerCapture(e.pointerId);
        return;
      }
      if (e.button === 2) return;

      const spawnIconHit = this._hitTestEnemyIcon(pos.x, pos.y);
      if (spawnIconHit) {
        this.onEnemySpawn?.(spawnIconHit);
        return;
      }

      const enemyHit = this._hitTestEnemyMarker(pos.x, pos.y);
      if (enemyHit) {
        this._pushHistory();
        this.dragEnemyId = enemyHit;
        this.hoverEnemyId = enemyHit;
        this.canvas.setPointerCapture(e.pointerId);
        this.refresh();
        return;
      }

      const handle = this._hitTestRangeHandle(pos.x, pos.y);
      if (handle) {
        this.dragHandle = handle;
        this.hoverHandle = handle;
        this.canvas.setPointerCapture(e.pointerId);
        this.refresh();
        return;
      }

      const idx = this._nearestIndex(pos.x);
      this.selectedIndex = idx;
      this.hoverIndex = idx;
      this.canvas.setPointerCapture(e.pointerId);

      if (this.toolMode === 'range' || e.shiftKey) {
        this.isSelectingRange = true;
        this.rangeAnchor = idx;
        this.selStart = idx;
        this.selEnd = idx;
        this.refresh();
      } else {
        this._pushHistory();
        this.dragIndex = idx;
        this._updatePointFromY(this.dragIndex, pos.y);
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const pos = getLocalPos(e);
      if (this.isPanning) {
        const plotW = Math.max(1, this.cssWidth - this.pad.left - this.pad.right);
        const span = this.viewEnd - this.viewStart;
        const dxStages = Math.round(((this.panStartX - pos.x) / plotW) * span);
        this._setViewWindow(this.panStartView + dxStages, span);
        return;
      }

      const idx = this._nearestIndex(pos.x);
      if (this.dragEnemyId) {
        const unlocks = this.getEnemyUnlocks();
        if (unlocks) {
          unlocks[this.dragEnemyId] = idx + 1;
          this.hoverIndex = idx;
          this.refresh();
          this.onChange?.('enemyUnlock', idx, this.dragEnemyId);
        }
      } else if (this.dragHandle === 'start') {
        this.selStart = Math.max(0, Math.min(this.selEnd, idx));
        this.hoverIndex = this.selStart;
        this.refresh();
      } else if (this.dragHandle === 'end') {
        this.selEnd = Math.min(DIFFICULTY_CURVE_STEPS - 1, Math.max(this.selStart, idx));
        this.hoverIndex = this.selEnd;
        this.refresh();
      } else if (this.isSelectingRange) {
        this.selStart = Math.min(this.rangeAnchor, idx);
        this.selEnd = Math.max(this.rangeAnchor, idx);
        this.hoverIndex = idx;
        this.refresh();
      } else if (this.dragIndex >= 0) {
        this._updatePointFromY(this.dragIndex, pos.y);
      } else {
        const nextSpawnIcon = this._hitTestEnemyIcon(pos.x, pos.y);
        const nextEnemy = nextSpawnIcon ? null : this._hitTestEnemyMarker(pos.x, pos.y);
        const nextHandle = nextSpawnIcon || nextEnemy ? null : this._hitTestRangeHandle(pos.x, pos.y);
        if (
          idx !== this.hoverIndex ||
          nextHandle !== this.hoverHandle ||
          nextEnemy !== this.hoverEnemyId ||
          nextSpawnIcon !== this.hoverSpawnIconId
        ) {
          this.hoverIndex = idx;
          this.hoverHandle = nextHandle;
          this.hoverEnemyId = nextEnemy;
          this.hoverSpawnIconId = nextSpawnIcon;
          this.refresh();
        }
      }
    });

    const endDrag = (e) => {
      if (
        this.isPanning ||
        this.isSelectingRange ||
        this.dragIndex >= 0 ||
        this.dragHandle ||
        this.dragEnemyId
      ) {
        this.isPanning = false;
        this.isSelectingRange = false;
        this.dragHandle = null;
        this.dragEnemyId = null;
        this.dragIndex = -1;
        if (this.canvas.hasPointerCapture?.(e.pointerId)) {
          this.canvas.releasePointerCapture(e.pointerId);
        }
        this.refresh();
      }
    };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
    this.canvas.addEventListener('pointerleave', () => {
      if (
        this.dragIndex < 0 &&
        !this.isSelectingRange &&
        !this.isPanning &&
        !this.dragHandle &&
        !this.dragEnemyId &&
        (this.hoverIndex >= 0 || this.hoverHandle || this.hoverEnemyId)
      ) {
        this.hoverIndex = -1;
        this.hoverHandle = null;
        this.hoverEnemyId = null;
        this.refresh();
      }
    });
  }

  _closeDuplicateMenu() {
    if (this.dupMenuEl) {
      this.dupMenuEl.remove();
      this.dupMenuEl = null;
    }
    document.removeEventListener('pointerdown', this._onDocPointerDown);
  }

  _openDuplicateMenu(clientX, clientY) {
    this._closeDuplicateMenu();
    const srcDef = this._getActiveDef();
    const others = this.curveDefs.filter((d) => d.id !== srcDef.id);
    if (others.length === 0) return;

    const menu = document.createElement('div');
    menu.className = 'curve-dup-menu';

    const title = document.createElement('div');
    title.className = 'curve-dup-title';
    title.textContent = `Copy "${srcDef.label}" to:`;
    title.style.color = srcDef.color;
    menu.appendChild(title);

    const list = document.createElement('div');
    list.className = 'curve-dup-list';
    const checkboxes = [];
    for (const def of others) {
      const row = document.createElement('label');
      row.className = 'curve-dup-item';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = def.id;
      const dot = document.createElement('span');
      dot.className = 'curve-dup-dot';
      dot.style.background = def.color;
      const lbl = document.createElement('span');
      lbl.textContent = def.label;
      row.append(cb, dot, lbl);
      list.appendChild(row);
      checkboxes.push({ cb, def });
    }
    menu.appendChild(list);

    const actions = document.createElement('div');
    actions.className = 'curve-dup-actions';

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'curve-tool-btn';
    allBtn.textContent = 'All';
    allBtn.addEventListener('click', () => {
      const allChecked = checkboxes.every((item) => item.cb.checked);
      for (const item of checkboxes) item.cb.checked = !allChecked;
    });

    const applyBtn = document.createElement('button');
    applyBtn.type = 'button';
    applyBtn.className = 'curve-repeat-btn';
    applyBtn.textContent = 'Copy';
    applyBtn.addEventListener('click', () => {
      const curves = this.getCurves();
      const srcArr = curves?.[srcDef.id];
      if (!srcArr) {
        this._closeDuplicateMenu();
        return;
      }
      this._pushHistory();
      for (const { cb, def } of checkboxes) {
        if (!cb.checked) continue;
        const dstArr = curves[def.id];
        if (!Array.isArray(dstArr)) continue;
        const step = def.step || 0.05;
        for (let i = 0; i < Math.min(srcArr.length, dstArr.length); i++) {
          const snapped = Math.round(srcArr[i] / step) * step;
          dstArr[i] = Math.max(def.min, Math.min(def.max, Number(snapped.toFixed(3))));
        }
        this.onChange?.(def.id, -1, null);
      }
      this.refresh();
      this._closeDuplicateMenu();
    });

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'curve-tool-btn';
    cancelBtn.textContent = '✕';
    cancelBtn.addEventListener('click', () => this._closeDuplicateMenu());

    actions.append(allBtn, applyBtn, cancelBtn);
    menu.appendChild(actions);

    document.body.appendChild(menu);
    const mw = menu.offsetWidth || 185;
    const mh = menu.offsetHeight || 160;
    menu.style.left = `${Math.max(8, Math.min(window.innerWidth - mw - 8, clientX))}px`;
    menu.style.top = `${Math.max(8, Math.min(window.innerHeight - mh - 8, clientY))}px`;

    this.dupMenuEl = menu;
    setTimeout(() => document.addEventListener('pointerdown', this._onDocPointerDown), 0);
  }

  _captureSnapshot() {
    const curves = this.getCurves() || {};
    const unlocks = this.getEnemyUnlocks() || {};
    const intervals = this.getEnemyIntervals() || {};
    const snapCurves = {};
    for (const k of Object.keys(curves)) {
      snapCurves[k] = Array.isArray(curves[k]) ? curves[k].slice() : curves[k];
    }
    return { curves: snapCurves, unlocks: { ...unlocks }, intervals: { ...intervals } };
  }

  _restoreSnapshot(snap) {
    if (!snap) return;
    const curves = this.getCurves();
    if (curves && snap.curves) {
      for (const k of Object.keys(snap.curves)) {
        if (Array.isArray(curves[k]) && Array.isArray(snap.curves[k])) {
          curves[k].splice(0, curves[k].length, ...snap.curves[k]);
        }
      }
    }
    const unlocks = this.getEnemyUnlocks();
    if (unlocks && snap.unlocks) {
      Object.assign(unlocks, snap.unlocks);
    }
    const intervals = this.getEnemyIntervals();
    if (intervals && snap.intervals) {
      Object.assign(intervals, snap.intervals);
    }
    this.refresh();
    this.onChange?.('undo', -1, null);
  }

  _pushSnapshot(snap) {
    if (!snap) return;
    this.undoStack.push(snap);
    if (this.undoStack.length > 40) this.undoStack.shift();
    this.redoStack.length = 0;
    if (this.undoBtn) this.undoBtn.disabled = false;
    if (this.redoBtn) this.redoBtn.disabled = true;
  }

  _pushHistory() {
    this._pushSnapshot(this._captureSnapshot());
  }

  undo() {
    if (this.undoStack.length === 0) return false;
    const current = this._captureSnapshot();
    const prev = this.undoStack.pop();
    this.redoStack.push(current);
    this._restoreSnapshot(prev);
    return true;
  }

  redo() {
    if (this.redoStack.length === 0) return false;
    const current = this._captureSnapshot();
    const next = this.redoStack.pop();
    this.undoStack.push(current);
    this._restoreSnapshot(next);
    return true;
  }

  _openIntervalMenu(enemyId, clientX, clientY) {
    this._closeDuplicateMenu();
    const def = this.enemyUnlockDefs.find((d) => d.id === enemyId);
    if (!def) return;
    const intervals = this.getEnemyIntervals() || {};
    const curVal = intervals[enemyId] ?? -1;

    const menu = document.createElement('div');
    menu.className = 'curve-dup-menu';

    const title = document.createElement('div');
    title.className = 'curve-dup-title';
    title.textContent = `${def.icon} ${def.label} Interval`;
    title.style.color = def.color;
    menu.appendChild(title);

    const hint = document.createElement('div');
    hint.className = 'curve-interval-hint';
    hint.textContent = '-1 = every stage · N = every N stages';
    menu.appendChild(hint);

    const inputRow = document.createElement('div');
    inputRow.className = 'curve-interval-row';
    const numInput = document.createElement('input');
    numInput.type = 'number';
    numInput.className = 'curve-offset-input';
    numInput.min = '-1';
    numInput.max = '20';
    numInput.step = '1';
    numInput.value = String(curVal);
    numInput.style.width = '64px';

    const applyVal = (rawVal) => {
      const n = Math.round(rawVal);
      const finalVal = !Number.isFinite(n) || n <= 0 ? -1 : Math.min(20, n);
      this._pushHistory();
      intervals[enemyId] = finalVal;
      this.refresh();
      this.onChange?.('enemyInterval', finalVal, enemyId);
      this._closeDuplicateMenu();
    };

    const everyBtn = document.createElement('button');
    everyBtn.type = 'button';
    everyBtn.className = 'curve-tool-btn';
    everyBtn.textContent = 'Every (-1)';
    everyBtn.addEventListener('click', () => applyVal(-1));

    inputRow.append(numInput, everyBtn);
    menu.appendChild(inputRow);

    const actions = document.createElement('div');
    actions.className = 'curve-dup-actions';
    actions.style.gridTemplateColumns = '1.5fr 0.9fr';

    const applyBtn = document.createElement('button');
    applyBtn.type = 'button';
    applyBtn.className = 'curve-repeat-btn';
    applyBtn.textContent = 'Apply';
    applyBtn.addEventListener('click', () => applyVal(parseFloat(numInput.value)));

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'curve-tool-btn';
    cancelBtn.textContent = '✕';
    cancelBtn.addEventListener('click', () => this._closeDuplicateMenu());

    actions.append(applyBtn, cancelBtn);
    menu.appendChild(actions);

    document.body.appendChild(menu);
    const mw = menu.offsetWidth || 195;
    const mh = menu.offsetHeight || 135;
    menu.style.left = `${Math.max(8, Math.min(window.innerWidth - mw - 8, clientX))}px`;
    menu.style.top = `${Math.max(8, Math.min(window.innerHeight - mh - 8, clientY - mh * 0.5))}px`;

    this.dupMenuEl = menu;
    numInput.focus();
    numInput.select();
    numInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') applyVal(parseFloat(numInput.value));
      else if (e.key === 'Escape') this._closeDuplicateMenu();
    });
    setTimeout(() => document.addEventListener('pointerdown', this._onDocPointerDown), 0);
  }

  _setViewWindow(start, span) {
    const clampedSpan = Math.max(4, Math.min(DIFFICULTY_CURVE_STEPS - 1, span));
    const maxStart = DIFFICULTY_CURVE_STEPS - 1 - clampedSpan;
    this.viewStart = Math.max(0, Math.min(maxStart, Math.round(start)));
    this.viewEnd = this.viewStart + clampedSpan;
    this.refresh();
  }

  _zoomBy(factor, anchorIdx = null) {
    const oldSpan = Math.max(1, this.viewEnd - this.viewStart);
    const newSpan = Math.max(4, Math.min(DIFFICULTY_CURVE_STEPS - 1, Math.round(oldSpan * factor)));
    if (newSpan === oldSpan) return;
    const anchor = anchorIdx !== null ? anchorIdx : (this.viewStart + this.viewEnd) * 0.5;
    const ratio = (anchor - this.viewStart) / oldSpan;
    const newStart = Math.round(anchor - ratio * newSpan);
    this._setViewWindow(newStart, newSpan);
  }

  _panBy(delta) {
    const span = this.viewEnd - this.viewStart;
    this._setViewWindow(this.viewStart + delta, span);
  }

  _getActiveDef() {
    return this.curveDefs.find((d) => d.id === this.activeId) || this.curveDefs[0];
  }

  _xForIndex(i) {
    const plotW = this.cssWidth - this.pad.left - this.pad.right;
    const span = Math.max(1, this.viewEnd - this.viewStart);
    return this.pad.left + ((i - this.viewStart) / span) * plotW;
  }

  _yForValue(val, def) {
    const plotH = this.cssHeight - this.pad.top - this.pad.bottom;
    const t = (val - def.min) / Math.max(0.01, def.max - def.min);
    return this.pad.top + (1 - Math.max(0, Math.min(1, t))) * plotH;
  }

  _valueForY(y, def) {
    const plotH = this.cssHeight - this.pad.top - this.pad.bottom;
    const t = 1 - Math.max(0, Math.min(1, (y - this.pad.top) / Math.max(1, plotH)));
    const raw = def.min + t * (def.max - def.min);
    const step = def.step || 0.05;
    const snapped = Math.round(raw / step) * step;
    return Math.max(def.min, Math.min(def.max, Number(snapped.toFixed(3))));
  }

  _getEnemyMarkerPositions() {
    if (!this.hasEnemyTrack) return [];
    const unlocks = this.getEnemyUnlocks() || {};
    const intervals = this.getEnemyIntervals() || {};
    const plotB = this.cssHeight - this.pad.bottom;
    const firstLaneY = plotB + 26;
    const list = [];
    this.enemyUnlockDefs.forEach((def, laneIdx) => {
      const stage = Math.max(1, Math.min(DIFFICULTY_CURVE_STEPS, Math.round(unlocks[def.id] ?? 1)));
      const interval = intervals[def.id] ?? -1;
      const idx = stage - 1;
      const y = firstLaneY + laneIdx * this.laneHeight;
      const visible = idx >= this.viewStart && idx <= this.viewEnd;
      const rawX = this._xForIndex(idx);
      const x = Math.max(this.pad.left + 8, Math.min(this.cssWidth - this.pad.right - 8, rawX));

      const repeats = [];
      if (interval > 0) {
        for (let rs = stage + interval; rs <= DIFFICULTY_CURVE_STEPS; rs += interval) {
          const rIdx = rs - 1;
          if (rIdx >= this.viewStart && rIdx <= this.viewEnd) {
            const rx = Math.max(
              this.pad.left + 8,
              Math.min(this.cssWidth - this.pad.right - 8, this._xForIndex(rIdx))
            );
            repeats.push({ stage: rs, idx: rIdx, x: rx });
          }
        }
      }

      list.push({ def, stage, interval, idx, laneIdx, x, y, visible, repeats });
    });
    return list;
  }

  _hitTestEnemyIcon(x, y) {
    if (!this.hasEnemyTrack) return null;
    const plotB = this.cssHeight - this.pad.bottom;
    if (y < plotB + 14 || x > this.pad.left - 2) return null;
    const markers = this._getEnemyMarkerPositions();
    for (const m of markers) {
      if (Math.abs(y - m.y) <= this.laneHeight * 0.52) {
        return m.def.id;
      }
    }
    return null;
  }

  _hitTestEnemyMarker(x, y) {
    if (!this.hasEnemyTrack) return null;
    const plotB = this.cssHeight - this.pad.bottom;
    if (y < plotB + 14 || x <= this.pad.left - 2) return null;
    const markers = this._getEnemyMarkerPositions();
    for (const m of markers) {
      if (Math.abs(y - m.y) <= this.laneHeight * 0.52) {
        return m.def.id;
      }
    }
    return null;
  }

  _getRangeBandBounds() {
    const plotL = this.pad.left;
    const plotR = this.cssWidth - this.pad.right;
    const bx1 = Math.max(plotL, this._xForIndex(this.selStart) - 4);
    const bx2 = Math.min(plotR, this._xForIndex(this.selEnd) + 4);
    return {
      bx1,
      bx2,
      startVisible: this.selStart >= this.viewStart && this.selStart <= this.viewEnd,
      endVisible: this.selEnd >= this.viewStart && this.selEnd <= this.viewEnd,
    };
  }

  _hitTestRangeHandle(x, y) {
    if (y < this.pad.top - 4 || y > this.cssHeight - this.pad.bottom + 4) return null;
    const { bx1, bx2, startVisible, endVisible } = this._getRangeBandBounds();
    const dStart = startVisible ? Math.abs(x - bx1) : Infinity;
    const dEnd = endVisible ? Math.abs(x - bx2) : Infinity;
    const thresh = 7;
    if (dStart <= thresh && dEnd <= thresh) {
      return dStart <= dEnd ? 'start' : 'end';
    }
    if (dStart <= thresh) return 'start';
    if (dEnd <= thresh) return 'end';
    return null;
  }

  _nearestIndex(x) {
    let best = this.viewStart;
    let bestD = Infinity;
    for (let i = this.viewStart; i <= this.viewEnd; i++) {
      const d = Math.abs(x - this._xForIndex(i));
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  _updatePointFromY(idx, y) {
    const def = this._getActiveDef();
    const curves = this.getCurves();
    const arr = curves?.[def.id];
    if (!arr || idx < 0 || idx >= arr.length) return;
    const val = this._valueForY(y, def);
    this.selectedIndex = idx;
    arr[idx] = val;
    this.refresh();
    this.onChange?.(def.id, idx, val);
  }

  _repeatSelectedRange() {
    const def = this._getActiveDef();
    const curves = this.getCurves();
    const arr = curves?.[def.id];
    if (!arr) return;

    const start = Math.max(0, Math.min(arr.length - 1, this.selStart));
    const end = Math.max(start, Math.min(arr.length - 1, this.selEnd));
    this._pushHistory();
    const len = end - start + 1;
    const stepOffset = (this.yOffsetPct || 0) / 100;
    const snapStep = def.step || 0.05;

    for (let i = end + 1; i < arr.length; i++) {
      const offsetIdx = i - (end + 1);
      const cycle = Math.floor(offsetIdx / len) + 1;
      const srcVal = arr[start + (offsetIdx % len)] ?? 1.0;
      const raw = srcVal + stepOffset * cycle;
      const snapped = Math.round(raw / snapStep) * snapStep;
      arr[i] = Math.max(def.min, Math.min(def.max, Number(snapped.toFixed(3))));
    }

    this.refresh();
    this.onChange?.(def.id, -1, null);
  }

  _applyPreset(presetId) {
    const def = this._getActiveDef();
    const curves = this.getCurves();
    const arr = curves?.[def.id];
    if (!arr) return;
    this._pushHistory();
    const step = def.step || 0.05;
    const snap = (v) =>
      Math.max(def.min, Math.min(def.max, Number((Math.round(v / step) * step).toFixed(3))));

    for (let i = 0; i < DIFFICULTY_CURVE_STEPS; i++) {
      const u = i / Math.max(1, DIFFICULTY_CURVE_STEPS - 1);
      let v = 1.0;
      if (presetId === 'gentle') {
        v = 0.4 + 0.9 * Math.pow(u, 0.85);
      } else if (presetId === 'linear') {
        v = 0.6 + 0.9 * u;
      } else if (presetId === 'scurve') {
        const s = u * u * (3 - 2 * u);
        v = 0.45 + 1.05 * s;
      } else if (presetId === 'flat') {
        v = 1.0;
      }
      arr[i] = snap(v);
    }
    this.refresh();
    this.onChange?.(def.id, -1, null);
  }

  refresh(preserveInput = false) {
    const enabled = Boolean(this.getEnabled());
    if (this.chkEnabled) this.chkEnabled.checked = enabled;
    if (this.canvas) this.canvas.classList.toggle('curves-disabled', !enabled);
    const def = this._getActiveDef();
    const curves = this.getCurves() || {};
    const activeArr = curves[def.id] || [];
    const activeStage = Math.max(1, Math.round(this.getActiveStage() || 1));
    const clampedStageIdx = Math.min(DIFFICULTY_CURVE_STEPS - 1, activeStage - 1);

    for (const [id, btn] of this.pillEls.entries()) {
      btn.classList.toggle('active', id === def.id);
    }
    if (this.undoBtn) this.undoBtn.disabled = this.undoStack.length === 0;
    if (this.redoBtn) this.redoBtn.disabled = this.redoStack.length === 0;
    this.modeEditBtn.classList.toggle('active', this.toolMode === 'edit');
    this.modeRangeBtn.classList.toggle('active', this.toolMode === 'range');
    this.canvas.style.cursor =
      this.dragEnemyId || this.hoverEnemyId
        ? 'grabbing'
        : this.dragHandle || this.hoverHandle || this.toolMode === 'range'
          ? 'ew-resize'
          : 'ns-resize';

    const activeEnemyId = this.dragEnemyId || this.hoverEnemyId;
    if (activeEnemyId) {
      const eDef = this.enemyUnlockDefs.find((d) => d.id === activeEnemyId);
      const eStage = this.getEnemyUnlocks()?.[activeEnemyId] ?? 1;
      const eInt = this.getEnemyIntervals()?.[activeEnemyId] ?? -1;
      if (eDef) {
        const intText = eInt > 0 ? ` · every ${eInt}` : ' · every';
        this.titleEl.textContent = `${eDef.icon} ${eDef.label} @ #${eStage}${intText}`;
        this.titleEl.style.color = eDef.color;
      }
    } else {
      const focusIdx =
        this.dragIndex >= 0 ? this.dragIndex : this.hoverIndex >= 0 ? this.hoverIndex : this.selectedIndex;
      const focusVal = activeArr[focusIdx] ?? 1.0;
      this.titleEl.textContent = `${def.label} #${focusIdx + 1}:`;
      this.titleEl.style.color = def.color;
      this.nodeValueInput.min = String(Math.round(def.min * 100));
      this.nodeValueInput.max = String(Math.round(def.max * 100));
      this.nodeValueInput.step = String(Math.round((def.step || 0.05) * 100));
      if (!preserveInput && document.activeElement !== this.nodeValueInput) {
        this.nodeValueInput.value = String(Math.round(focusVal * 100));
      }
    }
    const focusIdx =
      this.dragIndex >= 0 ? this.dragIndex : this.hoverIndex >= 0 ? this.hoverIndex : this.selectedIndex;
    this.stageEl.textContent = `NOW ${this.getStageLabel()} #${activeStage}`;
    this.rangeBadgeEl.textContent = `SEL #${this.selStart + 1}–#${this.selEnd + 1}`;

    const ctx = this.ctx;
    const dpr = 2;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, this.cssWidth, this.cssHeight);

    const plotL = this.pad.left;
    const plotR = this.cssWidth - this.pad.right;
    const plotT = this.pad.top;
    const plotB = this.cssHeight - this.pad.bottom;
    const plotW = plotR - plotL;
    const plotH = plotB - plotT;

    // Background
    ctx.fillStyle = 'rgba(10, 20, 22, 0.72)';
    ctx.fillRect(plotL, plotT, plotW, plotH);

    // Selected range highlight band + draggable left/right edge handles
    const bandStart = Math.max(this.viewStart, this.selStart);
    const bandEnd = Math.min(this.viewEnd, this.selEnd);
    if (bandStart <= this.viewEnd && bandEnd >= this.viewStart && this.selStart <= this.selEnd) {
      const { bx1, bx2, startVisible, endVisible } = this._getRangeBandBounds();
      if (bx2 > bx1) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
        ctx.fillRect(bx1, plotT, bx2 - bx1, plotH);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.48)';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx1 + 0.5, plotT + 0.5, bx2 - bx1 - 1, plotH - 1);
      }

      const drawEdgeHandle = (hx, active) => {
        ctx.strokeStyle = active ? '#ffffff' : '#7dd3fc';
        ctx.lineWidth = active ? 2.2 : 1.5;
        ctx.beginPath();
        ctx.moveTo(hx, plotT);
        ctx.lineTo(hx, plotB);
        ctx.stroke();

        // Top grip tab on the selection edge
        const gw = 6;
        const gh = 10;
        const gy = plotT + 2;
        ctx.fillStyle = active ? '#ffffff' : '#38bdf8';
        ctx.beginPath();
        ctx.roundRect(hx - gw * 0.5, gy, gw, gh, 2);
        ctx.fill();
        ctx.strokeStyle = '#0f1c1e';
        ctx.lineWidth = 1;
        ctx.stroke();
      };

      if (startVisible) {
        drawEdgeHandle(bx1, this.dragHandle === 'start' || this.hoverHandle === 'start');
      }
      if (endVisible) {
        drawEdgeHandle(bx2, this.dragHandle === 'end' || this.hoverHandle === 'end');
      }
    }

    // Y-axis ticks
    ctx.font = '600 9px Consolas, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    const ticks = [def.min, 1.0, def.max];
    for (const tick of ticks) {
      if (tick < def.min - 0.01 || tick > def.max + 0.01) continue;
      const y = this._yForValue(tick, def);
      ctx.strokeStyle = tick === 1.0 ? 'rgba(245, 239, 224, 0.28)' : 'rgba(243, 235, 209, 0.08)';
      ctx.setLineDash(tick === 1.0 ? [4, 3] : []);
      ctx.beginPath();
      ctx.moveTo(plotL, y);
      ctx.lineTo(plotR, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = tick === 1.0 ? '#e2ece9' : '#7b9490';
      ctx.fillText(`${Math.round(tick * 100)}%`, plotL - 4, y);
    }

    // Clip curves inside plot area
    ctx.save();
    ctx.beginPath();
    ctx.rect(plotL, plotT, plotW, plotH);
    ctx.clip();

    // X-axis grid & current live stage vertical marker
    const span = this.viewEnd - this.viewStart;
    const labelStep = span <= 8 ? 1 : span <= 16 ? 2 : 5;
    for (let i = this.viewStart; i <= this.viewEnd; i++) {
      const x = this._xForIndex(i);
      ctx.strokeStyle = 'rgba(243, 235, 209, 0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, plotT);
      ctx.lineTo(x, plotB);
      ctx.stroke();
    }

    if (clampedStageIdx >= this.viewStart && clampedStageIdx <= this.viewEnd) {
      const curX = this._xForIndex(clampedStageIdx);
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(curX, plotT);
      ctx.lineTo(curX, plotB);
      ctx.stroke();
    }

    // Inactive curves faintly for context
    for (const other of this.curveDefs) {
      if (other.id === def.id) continue;
      const arr = curves[other.id];
      if (!arr) continue;
      ctx.strokeStyle = other.color;
      ctx.globalAlpha = 0.2;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      for (let i = this.viewStart; i <= this.viewEnd; i++) {
        const x = this._xForIndex(i);
        const y = this._yForValue(arr[i] ?? 1.0, other);
        if (i === this.viewStart) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.globalAlpha = 1.0;
    }

    // Active curve area fill & stroke
    if (activeArr.length > 0) {
      ctx.fillStyle = def.color;
      ctx.globalAlpha = 0.14;
      ctx.beginPath();
      ctx.moveTo(this._xForIndex(this.viewStart), plotB);
      for (let i = this.viewStart; i <= this.viewEnd; i++) {
        ctx.lineTo(this._xForIndex(i), this._yForValue(activeArr[i] ?? 1.0, def));
      }
      ctx.lineTo(this._xForIndex(this.viewEnd), plotB);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1.0;

      ctx.strokeStyle = def.color;
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      for (let i = this.viewStart; i <= this.viewEnd; i++) {
        const x = this._xForIndex(i);
        const y = this._yForValue(activeArr[i] ?? 1.0, def);
        if (i === this.viewStart) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Control nodes
      for (let i = this.viewStart; i <= this.viewEnd; i++) {
        const x = this._xForIndex(i);
        const y = this._yForValue(activeArr[i] ?? 1.0, def);
        const activeNode = i === this.dragIndex || i === this.hoverIndex || i === this.selectedIndex;
        const inSel = i >= this.selStart && i <= this.selEnd;
        const radius = activeNode ? 4.6 : span <= 12 ? 3.5 : 2.6;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fillStyle = activeNode ? '#ffffff' : inSel ? '#bae6fd' : def.color;
        ctx.fill();
        ctx.lineWidth = 1.25;
        ctx.strokeStyle = '#0f1c1e';
        ctx.stroke();
      }
    }

    ctx.restore(); // unclip

    // X-axis labels outside clip
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let i = this.viewStart; i <= this.viewEnd; i++) {
      const show =
        i === this.viewStart ||
        i === this.viewEnd ||
        i === focusIdx ||
        (i + 1) % labelStep === 0;
      if (!show) continue;
      const x = this._xForIndex(i);
      ctx.fillStyle = i === focusIdx ? def.color : '#7b9490';
      ctx.fillText(i === DIFFICULTY_CURVE_STEPS - 1 ? `${i + 1}+` : String(i + 1), x, plotB + 4);
    }

    // Bottom per-enemy dedicated Spawn Unlock Tracks
    if (this.hasEnemyTrack) {
      const markers = this._getEnemyMarkerPositions();
      for (const m of markers) {
        const isActive = m.def.id === this.dragEnemyId || m.def.id === this.hoverEnemyId;

        // Individual lane background & horizontal rail
        ctx.fillStyle = isActive ? 'rgba(243, 235, 209, 0.08)' : 'rgba(10, 20, 22, 0.45)';
        ctx.fillRect(plotL, m.y - this.laneHeight * 0.44, plotW, this.laneHeight * 0.88);
        ctx.strokeStyle = isActive ? m.def.color : 'rgba(243, 235, 209, 0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(plotL, m.y);
        ctx.lineTo(plotR, m.y);
        ctx.stroke();

        // Clickable enemy spawn icon button on the left margin of its own lane
        const isIconHover = m.def.id === this.hoverSpawnIconId;
        const btnW = Math.min(26, plotL - 8);
        const btnH = this.laneHeight - 3;
        const btnX = (plotL - btnW) * 0.5 - 1;
        const btnY = m.y - btnH * 0.5;
        ctx.fillStyle = isIconHover ? 'rgba(250, 204, 21, 0.25)' : 'rgba(18, 36, 40, 0.85)';
        ctx.beginPath();
        ctx.roundRect(btnX, btnY, btnW, btnH, 4);
        ctx.fill();
        ctx.lineWidth = isIconHover ? 1.5 : 1;
        ctx.strokeStyle = isIconHover ? '#facc15' : 'rgba(243, 235, 209, 0.22)';
        ctx.stroke();

        ctx.font = '11px Segoe UI Emoji, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(m.def.icon, btnX + btnW * 0.5, m.y + 0.5);

        // Repeated interval occurrences (semi-transparent)
        for (const rep of m.repeats) {
          ctx.save();
          ctx.globalAlpha = 0.42;
          const pillW = 22;
          const pillH = 13;
          ctx.fillStyle = 'rgba(14, 26, 29, 0.95)';
          ctx.beginPath();
          ctx.roundRect(rep.x - pillW * 0.5, m.y - pillH * 0.5, pillW, pillH, 5);
          ctx.fill();
          ctx.lineWidth = 1.2;
          ctx.strokeStyle = m.def.color;
          ctx.stroke();

          ctx.font = 'bold 8.5px Consolas, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#f5efe0';
          ctx.fillText(`#${rep.stage}`, rep.x, m.y + 0.5);
          ctx.restore();
        }

        if (!m.visible) continue;

        if (isActive) {
          const lineX = this._xForIndex(m.idx);
          ctx.strokeStyle = m.def.color;
          ctx.globalAlpha = 0.65;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(lineX, plotT);
          ctx.lineTo(lineX, m.y - 7);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.globalAlpha = 1.0;
        }

        // Draggable pill marker on the lane showing stage number
        const pillW = 24;
        const pillH = 14;
        ctx.fillStyle = isActive ? m.def.color : 'rgba(14, 26, 29, 0.95)';
        ctx.beginPath();
        ctx.roundRect(m.x - pillW * 0.5, m.y - pillH * 0.5, pillW, pillH, 5);
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = m.def.color;
        ctx.stroke();

        ctx.font = 'bold 9px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = isActive ? '#0f1c1e' : '#f5efe0';
        ctx.fillText(`#${m.stage}`, m.x, m.y + 0.5);
      }
    }

    ctx.restore();
  }
}
