import * as THREE from 'three';
import { BASE_SHIP_STATS, ISLANDS } from './config.js';
import { getBoardHalfSize, getPlanetRadius, isBoardMode } from './planet.js';
import {
  OCTOPUS_BASE_DIAMETER,
  SPAWN_CATEGORIES,
  SPAWN_ENEMY_TYPES,
  SPAWN_ENEMY_TYPE_LIST,
  cloneCluster,
  evalFalloffWeight,
  getClusterMetrics,
  getEffectiveClusterRadius,
} from './spawnField.js';
import { IslandEditorController } from './islandEditorPanel.js';

function hexToRgba(hex, alpha) {
  const clean = (hex || '#38bdf8').replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

export class SpawnMapEditor {
  constructor({
    container,
    spawnField,
    islandField = null,
    getPlayer = () => null,
    getIslands = () => ISLANDS,
    getObstacles = null,
    getModeLabel = () => 'CRAZY DELIVERY',
    getCrazyDelivery = () => null,
    getShips = () => [],
    getMonsters = () => null,
    getDifficultyInfo = () => ({ enabled: false, mult: 1.0, stage: 1 }),
    onToggleDifficultyCurve = null,
    onApplyLoadedSettings = null,
    onOpenCurves = null,
    onMutate = null,
    onSpikeClusterLive = null,
    onMovePlayerToCluster = null,
    onIslandDragMove = null,
    onIslandsChanged = null,
    onMovePlayerToIsland = null,
    onCoralPaintChange = null,
    onRespawnNow = null,
    onRespawnCluster = null,
    onToggleLivePause = null,
    onLiveModeChange = null,
    onToast = null,
  }) {
    this.container = container;
    this.spawnField = spawnField;
    this.islandField = islandField;
    this.getPlayer = getPlayer;
    this.getIslands = getIslands;
    this.getObstacles = getObstacles;
    this.getModeLabel = getModeLabel;
    this.getCrazyDelivery = getCrazyDelivery;
    this.getShips = getShips;
    this.getMonsters = getMonsters;
    this.getDifficultyInfo = getDifficultyInfo;
    this.onToggleDifficultyCurve = onToggleDifficultyCurve;
    this.onApplyLoadedSettings = onApplyLoadedSettings;
    this.onOpenCurves = onOpenCurves;
    this.onMutate = onMutate;
    this.onSpikeClusterLive = onSpikeClusterLive;
    this.onMovePlayerToCluster = onMovePlayerToCluster;
    this.onIslandDragMove = onIslandDragMove;
    this.onIslandsChanged = onIslandsChanged;
    this.onMovePlayerToIsland = onMovePlayerToIsland;
    this.onCoralPaintChange = onCoralPaintChange;
    this.onRespawnNow = onRespawnNow;
    this.onRespawnCluster = onRespawnCluster;
    this.onToggleLivePause = onToggleLivePause;
    this.onLiveModeChange = onLiveModeChange;
    this.onToast = onToast;

    this.editorMode = 'clusters'; // 'clusters' | 'islands'
    this.islandEditor = this.islandField
      ? new IslandEditorController({
          islandField: this.islandField,
          getPlayer: this.getPlayer,
          onIslandDragMove: this.onIslandDragMove,
          onIslandsChanged: this.onIslandsChanged,
          onMovePlayerToIsland: this.onMovePlayerToIsland,
          onCoralPaintChange: this.onCoralPaintChange,
          onRequestDraw: () => this.draw(),
          onToast: this.onToast,
        })
      : null;

    this.liveMode = false;
    this.lockSelection = false;
    this.pauseWhileLive = false;
    this._lastOverlapKey = '';
    this._saveDrawerOpen = false;
    this._activeSaveName = '';
    this._lastSpikeConfig = {
      rotateMode: 'switch',
      spikeScale: 1.0,
      minDistMult: 1.15,
      rotateSpeed: 1.0,
      intervalSec: 3.5,
      intervalAngleDeg: 90,
    };
    this._lastOctopusConfig = {
      minDistMult: 2.0,
    };
    this._lastEelConfig = {
      minDist: 22,
    };

    this.selectedId = spawnField.clusters[0]?.id || null;
    this.selectedIds = new Set(this.selectedId ? [this.selectedId] : []);
    this.activeCategory = 'obstacles'; // 'islands' | 'obstacles' | 'monsters' | 'ships'
    this.showIslands = true;
    this.brushType = 'pirate';
    this.toolMode = 'select'; // 'select' | 'add'
    this.sphereView = 'globe'; // 'globe' (equirectangular) | 'ship' (ship-centered azimuthal)
    this.visibleTypes = new Set(SPAWN_ENEMY_TYPE_LIST.map((t) => t.id));

    this.undoStack = [];
    this.redoStack = [];
    this._dragState = null; // { mode: 'move' | 'resize', clusterId, startSnapshot }
    this._sliderSnapshot = null;
    this._paletteDragType = null;
    this._dropPreview = null; // { typeId, x, y }

    this.cssWidth = 420;
    this.cssHeight = 320;
    this._raf = 0;

    this._buildDom();
    this._bindEvents();
    this._observeResize();
    this.refresh();
  }

  _getObstacleExclusions() {
    if (this.getObstacles) return this.getObstacles() || null;
    return this.getCrazyDelivery()?.getSpawnObstacles?.() || null;
  }

  _getLiveObstacleVisuals() {
    const obs = this._getObstacleExclusions();
    if (obs) return obs;
    const crazy = this.getCrazyDelivery();
    if (crazy?.active) {
      return { reefs: crazy.reefs, spikeWalls: crazy.spikeWalls, mortarForts: crazy.mortarForts, volcanoes: crazy.volcanoes };
    }
    return null;
  }

  _captureSnapshot() {
    return this.spawnField.clusters.map(cloneCluster);
  }

  _pushUndo(snapshot) {
    if (!snapshot) return;
    this.undoStack.push(snapshot);
    if (this.undoStack.length > 40) this.undoStack.shift();
    this.redoStack = [];
    if (this.chkDiffCurve) {
      const info = this.getDifficultyInfo();
      this.chkDiffCurve.checked = Boolean(info.enabled);
      if (this.diffLabelSpan) {
        this.diffLabelSpan.textContent = info.enabled
          ? `Diff Curve (${info.mult.toFixed(2)}×)`
          : 'Diff Curve';
      }
    }
    this._syncUndoButtons();
  }

  undo() {
    if (this.editorMode === 'islands' && this.islandEditor) {
      if (this.islandField.undo()) {
        this.islandEditor._ensureValidSelection();
        this.onIslandsChanged?.('structural');
        this.refresh();
      }
      return;
    }
    if (this.undoStack.length === 0) return;
    const prev = this.undoStack.pop();
    this.redoStack.push(this._captureSnapshot());
    const obs = this._getObstacleExclusions();
    this.spawnField.replaceClustersSnapshot(prev, obs);
    if (!this.spawnField.getClusterById(this.selectedId)) {
      this.selectedId = this.spawnField.clusters[0]?.id || null;
    }
    this.onMutate?.();
    this.refresh();
  }

  redo() {
    if (this.editorMode === 'islands' && this.islandEditor) {
      if (this.islandField.redo()) {
        this.islandEditor._ensureValidSelection();
        this.onIslandsChanged?.('structural');
        this.refresh();
      }
      return;
    }
    if (this.redoStack.length === 0) return;
    const next = this.redoStack.pop();
    this.undoStack.push(this._captureSnapshot());
    const obs = this._getObstacleExclusions();
    this.spawnField.replaceClustersSnapshot(next, obs);
    if (!this.spawnField.getClusterById(this.selectedId)) {
      this.selectedId = this.spawnField.clusters[0]?.id || null;
    }
    this.onMutate?.();
    this.refresh();
  }

  _setSingleSelection(id) {
    this.selectedId = id || null;
    this.selectedIds = new Set(id ? [id] : []);
  }

  _getSelectedClusters() {
    const list = [];
    for (const c of this.spawnField.clusters) {
      if (this.selectedIds.has(c.id)) list.push(c);
    }
    if (list.length === 0 && this.selectedId) {
      const single = this.spawnField.getClusterById(this.selectedId);
      if (single) list.push(single);
    }
    return list;
  }

  _selectAllOfType(typeId) {
    const def = SPAWN_ENEMY_TYPES[typeId];
    if (!def) return;
    const matches = this.spawnField.clusters.filter((c) => c.enemyType === typeId);
    if (matches.length === 0) {
      this.onToast?.(`No ${def.icon} ${def.label} clusters on map`, '#94a3b8');
      return;
    }
    this.visibleTypes.add(typeId);
    this.selectedIds = new Set(matches.map((c) => c.id));
    this.selectedId = matches[0].id;
    this.brushType = typeId;
    this.onToast?.(
      `✓ SELECTED ALL ${matches.length} ${def.icon} ${def.label.toUpperCase()}`,
      def.color
    );
    this.refresh();
  }

  deleteSelected() {
    if (this.editorMode === 'islands' && this.islandEditor) {
      this.islandEditor.deleteSelected();
      return;
    }
    const selected = this._getSelectedClusters();
    if (selected.length === 0) return;
    const snap = this._captureSnapshot();
    let removed = 0;
    for (const c of selected) {
      if (this.spawnField.removeCluster(c.id)) removed += 1;
    }
    if (removed > 0) {
      this._pushUndo(snap);
      this._setSingleSelection(this.spawnField.clusters[0]?.id || null);
      this.onMutate?.();
      this.refresh();
    }
  }

  _syncUndoButtons() {
    if (this.editorMode === 'islands' && this.islandField) {
      if (this.btnUndo) this.btnUndo.disabled = !this.islandField.canUndo();
      if (this.btnRedo) this.btnRedo.disabled = !this.islandField.canRedo();
      return;
    }
    if (this.btnUndo) this.btnUndo.disabled = this.undoStack.length === 0;
    if (this.btnRedo) this.btnRedo.disabled = this.redoStack.length === 0;
  }

  _syncSaveLoadButtons() {
    const isIsl = this.editorMode === 'islands' && this.islandEditor;
    const count = isIsl
      ? this.islandEditor.getSavedSlotCount()
      : this.spawnField.listSavedSlots().length;
    if (this.btnLoadSetting) {
      this.btnLoadSetting.textContent = count > 0 ? `📂 Files (${count})` : '📂 Files';
      this.btnLoadSetting.disabled = false;
      this.btnLoadSetting.title =
        count > 0
          ? `Open Saved ${isIsl ? 'Island' : 'Map'} manager (${count} saved file${count === 1 ? '' : 's'})`
          : `Open Saved ${isIsl ? 'Island' : 'Map'} manager to save multiple named files`;
    }
    if (this.btnGoTo) {
      const hasSel = isIsl
        ? Boolean(this.islandField?.getById(this.islandEditor.selectedId))
        : Boolean(this.spawnField.getClusterById(this.selectedId));
      const player = this.getPlayer();
      this.btnGoTo.disabled = !hasSel || !player || !player.alive;
    }
    this._renderSavesList();
  }

  _toggleSaveDrawer(forceOpen = null, focusInput = false) {
    this._saveDrawerOpen = forceOpen === null ? !this._saveDrawerOpen : Boolean(forceOpen);
    this.savesDrawer?.classList.toggle('hidden', !this._saveDrawerOpen);
    if (this._saveDrawerOpen) {
      this._renderSavesList();
      if (focusInput && this.saveNameInput) {
        if (!this.saveNameInput.value.trim()) {
          const topo = isBoardMode() ? 'board' : 'sphere';
          const n = this.spawnField.listSavedSlots().length + 1;
          this.saveNameInput.value = this._activeSaveName || `${topo}-map-${n}`;
        }
        setTimeout(() => {
          this.saveNameInput?.focus();
          this.saveNameInput?.select();
        }, 0);
      }
    }
  }

  _renderSavesList() {
    if (!this.savesListEl) return;
    const slots = this.spawnField.listSavedSlots();
    this.savesListEl.innerHTML = '';
    if (slots.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'sm-save-empty';
      empty.textContent = 'No saved map files yet — enter a name above and click Save As.';
      this.savesListEl.appendChild(empty);
      return;
    }

    for (const slot of slots) {
      const row = document.createElement('div');
      row.className = `sm-save-item${slot.name === this._activeSaveName ? ' active' : ''}`;

      const info = document.createElement('div');
      info.className = 'sm-save-item-info';
      const nameEl = document.createElement('span');
      nameEl.className = 'sm-save-item-name';
      nameEl.textContent = slot.name;
      const metaEl = document.createElement('span');
      metaEl.className = 'sm-save-item-meta';
      const when = slot.savedAt ? new Date(slot.savedAt).toLocaleString() : '';
      const topo = slot.meta?.topology ? ` · ${slot.meta.topology}` : '';
      const spd = slot.meta?.shipSpeed ? ` · v=${Number(slot.meta.shipSpeed).toFixed(1)}` : '';
      metaEl.textContent = `${slot.count} zones${topo}${spd}${when ? ` · ${when}` : ''}`;
      info.append(nameEl, metaEl);

      const actions = document.createElement('div');
      actions.className = 'sm-save-item-actions';

      const loadBtn = this._makeToolBtn('Load', `Load "${slot.name}"`);
      loadBtn.classList.add('sm-btn-load');
      loadBtn.addEventListener('click', () => {
        try {
          const snap = this._captureSnapshot();
          const obs = this._getObstacleExclusions();
          const res = this.spawnField.loadNamedSlot(slot.name, obs);
          this._pushUndo(snap);
          this._activeSaveName = slot.name;
          if (this.saveNameInput) this.saveNameInput.value = slot.name;
          this._setSingleSelection(this.spawnField.clusters[0]?.id || null);
          if (res.settings) this.onApplyLoadedSettings?.(res.settings);
          this.onMutate?.();
          this.onRespawnNow?.();
          this.onToast?.(`📂 LOADED "${slot.name}" (${res.count} CLUSTERS)`, '#38bdf8');
          this.refresh();
        } catch (err) {
          this.onToast?.(`❌ ${err.message}`, '#f87171');
        }
      });

      const overwriteBtn = this._makeToolBtn('💾', `Overwrite "${slot.name}" with current map`);
      overwriteBtn.classList.add('sm-btn-save');
      overwriteBtn.addEventListener('click', () => {
        const res = this.spawnField.saveNamedSlot(slot.name);
        this._activeSaveName = res.name;
        this._syncSaveLoadButtons();
        this.onToast?.(`💾 UPDATED "${res.name}" (${res.count} CLUSTERS)`, '#fde047');
      });

      const dlBtn = this._makeToolBtn('⬇', `Download "${slot.name}" as .json file`);
      dlBtn.addEventListener('click', () => {
        try {
          const json = this.spawnField.exportNamedSlotJSON(slot.name);
          const safeFile = slot.name.replace(/[^a-z0-9_-]+/gi, '-').toLowerCase() || 'spawn-map';
          const blob = new Blob([json], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `${safeFile}.json`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          this.onToast?.(`⬇ EXPORTED ${safeFile}.json`, '#4ade80');
        } catch (err) {
          this.onToast?.(`❌ ${err.message}`, '#f87171');
        }
      });

      const delBtn = this._makeToolBtn('✕', `Delete saved map "${slot.name}"`);
      delBtn.addEventListener('click', () => {
        this.spawnField.deleteNamedSlot(slot.name);
        if (this._activeSaveName === slot.name) this._activeSaveName = '';
        this._syncSaveLoadButtons();
        this.onToast?.(`🗑 DELETED "${slot.name}"`, '#94a3b8');
      });

      actions.append(loadBtn, overwriteBtn, dlBtn, delBtn);
      row.append(info, actions);
      this.savesListEl.appendChild(row);
    }
  }

  goToSelectedCluster() {
    const sel = this.spawnField.getClusterById(this.selectedId);
    if (!sel) {
      this.onToast?.('Select a cluster first!', '#94a3b8');
      return;
    }
    const player = this.getPlayer();
    if (!player || !player.alive) {
      this.onToast?.('Start playing to move your ship!', '#94a3b8');
      return;
    }
    this.onMovePlayerToCluster?.(sel);
    this._lastOverlapKey = '';
    this.draw();
  }

  _buildDom() {
    this.container.innerHTML = '';

    // 1. Single Unified Toolbar (common across Islands, Obstacles, Monsters & Enemy Ships!)
    const toolbar = document.createElement('div');
    toolbar.className = 'sm-toolbar';
    this.clusterToolbarEl = toolbar;

    this.btnLive = this._makeToolBtn('⛵ Live', 'Toggle compact Live Playtest dock so you can sail while editing clusters');
    this.btnLive.classList.add('sm-btn-live');
    this.btnDropHere = this._makeToolBtn('📍 Here', 'Drop a new cluster of the selected item right at your ship');
    this.btnDropHere.classList.add('sm-btn-drop');
    this.btnDropAhead = this._makeToolBtn('🧭 Ahead', 'Drop & spawn a cluster ahead of your bow for instant testing');
    this.btnDropAhead.classList.add('sm-btn-drop');
    this.btnGoTo = this._makeToolBtn('🚀 Go To', 'Move your ship to the selected cluster area');
    this.btnGoTo.classList.add('sm-btn-goto');
    this.btnView = this._makeToolBtn('🌐 Globe', 'Toggle Sphere view: Full Globe vs Ship-Centered');
    this.btnView.classList.add('sm-btn-globe-only');
    this.btnUndo = this._makeToolBtn('↺', 'Undo (Ctrl+Z)');
    this.btnRedo = this._makeToolBtn('↻', 'Redo (Ctrl+Y)');
    this.btnRespawn = this._makeToolBtn('⚡ Respawn', 'Rebuild slots & respawn nearby clusters');
    this.btnPopulate = this._makeToolBtn(
      '🎲 Populate',
      'Procedurally populate a challenging ocean scaled to current Ship Speed and Map Size'
    );
    this.btnPopulate.classList.add('sm-btn-populate');
    this.btnSaveSetting = this._makeToolBtn('💾 Save', 'Save current Spawn Map as a named file');
    this.btnSaveSetting.classList.add('sm-btn-save');
    this.btnLoadSetting = this._makeToolBtn('📂 Files', 'Open Saved Maps manager to load/manage multiple saved files');
    this.btnLoadSetting.classList.add('sm-btn-load');
    this.btnExport = this._makeToolBtn('⬇ File', 'Download current Spawn Map setting as a .json file');
    this.btnImport = this._makeToolBtn('⬆ File', 'Load a saved Spawn Map .json file from disk');
    this.btnReset = this._makeToolBtn('⟳ Default', 'Restore default procedural challenging preset');

    this.fileInput = document.createElement('input');
    this.fileInput.type = 'file';
    this.fileInput.accept = '.json,application/json';
    this.fileInput.style.display = 'none';

    // Difficulty Curve Override checkbox + quick link to CURVES editor
    const diffWrap = document.createElement('label');
    diffWrap.className = 'sm-diff-toggle';
    diffWrap.title = 'When checked, the master Difficulty curve in CURVES scales all clusters and overrides individual curves';
    this.chkDiffCurve = document.createElement('input');
    this.chkDiffCurve.type = 'checkbox';
    this.chkDiffCurve.id = 'sm-use-diff-curve';
    this.diffLabelSpan = document.createElement('span');
    this.diffLabelSpan.textContent = 'Diff Curve';
    this.chkDiffCurve.addEventListener('change', () => {
      this.onToggleDifficultyCurve?.(this.chkDiffCurve.checked);
      this.refresh();
    });
    diffWrap.append(this.chkDiffCurve, this.diffLabelSpan);

    this.btnOpenCurves = this._makeToolBtn('📈 Edit Curve', 'Open CURVES window to edit the Difficulty curve');
    this.btnOpenCurves.addEventListener('click', () => {
      this.onOpenCurves?.();
    });

    toolbar.append(
      this.btnLive,
      this.btnDropHere,
      this.btnDropAhead,
      this.btnGoTo,
      this.btnView,
      this.btnUndo,
      this.btnRedo,
      this.btnRespawn,
      this.btnPopulate,
      this.btnSaveSetting,
      this.btnLoadSetting,
      this.btnExport,
      this.btnImport,
      this.btnReset,
      diffWrap,
      this.btnOpenCurves,
      this.fileInput
    );
    this.container.appendChild(toolbar);

    // 1.25 Collapsible Multi-File Saves Manager
    this.savesDrawer = document.createElement('div');
    this.savesDrawer.className = 'sm-saves-drawer hidden';
    const saveRow = document.createElement('div');
    saveRow.className = 'sm-save-row';
    this.saveNameInput = document.createElement('input');
    this.saveNameInput.type = 'text';
    this.saveNameInput.className = 'sm-save-input';
    this.saveNameInput.placeholder = 'Map file name (e.g. spike-maze)';
    const saveConfirmBtn = this._makeToolBtn('💾 Save As', 'Save current map under this name');
    saveConfirmBtn.classList.add('sm-btn-save');
    const doSaveNamed = () => {
      const name = this.saveNameInput.value.trim();
      const res = this.spawnField.saveNamedSlot(name);
      this._activeSaveName = res.name;
      this.saveNameInput.value = res.name;
      this._syncSaveLoadButtons();
      this.onToast?.(`💾 SAVED "${res.name}" (${res.count} CLUSTERS)`, '#fde047');
    };
    saveConfirmBtn.addEventListener('click', doSaveNamed);
    this.saveNameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        doSaveNamed();
      }
    });
    const saveCloseBtn = this._makeToolBtn('✕', 'Close saved maps panel');
    saveCloseBtn.addEventListener('click', () => this._toggleSaveDrawer(false));
    saveRow.append(this.saveNameInput, saveConfirmBtn, saveCloseBtn);
    this.savesListEl = document.createElement('div');
    this.savesListEl.className = 'sm-save-list';
    this.savesDrawer.append(saveRow, this.savesListEl);
    this.container.appendChild(this.savesDrawer);
    if (this.islandEditor) {
      this.container.appendChild(this.islandEditor.savesDrawerEl);
    }

    // 1.5 Compact Live Playtest Strip (auto-select under ship, lock, pause, respawn cluster)
    this.liveBar = document.createElement('div');
    this.liveBar.className = 'sm-live-bar hidden';
    const liveCtrls = document.createElement('div');
    liveCtrls.className = 'sm-live-controls';

    const lockWrap = document.createElement('label');
    lockWrap.className = 'sm-live-chk';
    this.chkLiveLock = document.createElement('input');
    this.chkLiveLock.type = 'checkbox';
    this.chkLiveLock.addEventListener('change', () => {
      this.lockSelection = this.chkLiveLock.checked;
    });
    lockWrap.append(this.chkLiveLock, document.createTextNode('🔒 Lock'));

    const pauseWrap = document.createElement('label');
    pauseWrap.className = 'sm-live-chk';
    this.chkLivePause = document.createElement('input');
    this.chkLivePause.type = 'checkbox';
    this.chkLivePause.addEventListener('change', () => {
      this.pauseWhileLive = this.chkLivePause.checked;
      this.onToggleLivePause?.(this.pauseWhileLive);
    });
    pauseWrap.append(this.chkLivePause, document.createTextNode('⏸ Pause'));

    this.btnRespawnCluster = this._makeToolBtn('🔄 Respawn Cluster', 'Immediately refresh & spawn enemies for the selected cluster');
    this.btnRespawnCluster.addEventListener('click', () => {
      const sel = this.spawnField.getClusterById(this.selectedId);
      if (sel) this.onRespawnCluster?.(sel);
    });

    liveCtrls.append(lockWrap, pauseWrap, this.btnRespawnCluster);
    this.liveOverlapsEl = document.createElement('div');
    this.liveOverlapsEl.className = 'sm-live-overlaps';
    const live3dHint = document.createElement('span');
    live3dHint.className = 'sm-live-hint';
    live3dHint.textContent = '3D: Drag item · Right/Empty Orbit · Mid/Shift Pan · Scroll Zoom';
    this.liveBar.append(liveCtrls, this.liveOverlapsEl, live3dHint);
    this.container.appendChild(this.liveBar);

    // 2. Layer Filter Pills
    const layers = document.createElement('div');
    layers.className = 'sm-layers';
    this.layersEl = layers;
    this.layerPills = new Map();
    for (const def of SPAWN_ENEMY_TYPE_LIST) {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'sm-layer-pill active';
      pill.style.setProperty('--sm-color', def.color);
      pill.textContent = `${def.icon} ${def.short}`;
      pill.title = `Toggle ${def.label} layer visibility`;
      pill.addEventListener('click', () => {
        if (this.visibleTypes.has(def.id)) {
          this.visibleTypes.delete(def.id);
        } else {
          this.visibleTypes.add(def.id);
        }
        this.refresh();
      });
      layers.appendChild(pill);
      this.layerPills.set(def.id, pill);
    }
    this.container.appendChild(layers);

    // 3. Split Main Area: Left Canvas + Right Inspector
    const split = document.createElement('div');
    split.className = 'sm-split';

    const canvasWrap = document.createElement('div');
    canvasWrap.className = 'sm-canvas-wrap';
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'sm-canvas';
    this.canvas.width = this.cssWidth * 2;
    this.canvas.height = this.cssHeight * 2;
    this.ctx = this.canvas.getContext('2d');

    this.hudOverlay = document.createElement('div');
    this.hudOverlay.className = 'sm-canvas-hud';
    canvasWrap.append(this.canvas, this.hudOverlay);

    this.rightPane = document.createElement('div');
    this.rightPane.className = 'sm-right-pane';

    // 4 Category Tabs: Islands | Obstacles | Monsters | Enemy Ships (each with visibility checkbox!)
    this.catTabsEl = document.createElement('div');
    this.catTabsEl.className = 'sm-cat-tabs';
    this.catTabBtns = new Map();
    this.catTabChecks = new Map();
    const allTabs = this.islandEditor
      ? [{ id: 'islands', icon: '🏝️', label: 'Islands' }, ...SPAWN_CATEGORIES]
      : SPAWN_CATEGORIES;
    for (const cat of allTabs) {
      const btn = document.createElement('div');
      btn.className = 'sm-cat-tab';
      btn.dataset.smCat = cat.id;

      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = true;
      chk.className = 'sm-cat-chk';
      chk.title = `Show / Hide ${cat.label} on map`;
      chk.addEventListener('click', (e) => e.stopPropagation());
      chk.addEventListener('change', (e) => {
        e.stopPropagation();
        const show = chk.checked;
        if (cat.id === 'islands') {
          this.showIslands = show;
        } else {
          for (const t of SPAWN_ENEMY_TYPE_LIST) {
            if (t.category === cat.id) {
              if (show) this.visibleTypes.add(t.id);
              else this.visibleTypes.delete(t.id);
            }
          }
        }
        this.refresh();
      });

      const lbl = document.createElement('span');
      lbl.className = 'sm-cat-lbl';
      lbl.textContent = `${cat.icon} ${cat.label}`;

      btn.addEventListener('click', () => {
        this.setActiveTab(cat.id);
      });

      btn.append(chk, lbl);
      this.catTabsEl.appendChild(btn);
      this.catTabBtns.set(cat.id, btn);
      this.catTabChecks.set(cat.id, chk);
    }

    this.paletteEl = document.createElement('div');
    this.paletteEl.className = 'sm-palette';

    this.inspector = document.createElement('div');
    this.inspector.className = 'sm-inspector';

    this.rightPane.append(this.catTabsEl);
    if (this.islandEditor) {
      this.rightPane.appendChild(this.islandEditor.sidebarEl);
    }
    this.rightPane.append(this.paletteEl, this.inspector);
    split.append(canvasWrap, this.rightPane);
    this.container.appendChild(split);

    // Wire unified toolbar clicks (dispatch to Islands OR Clusters depending on active tab!)
    this.btnLive.addEventListener('click', () => {
      this.setLiveMode(!this.liveMode);
    });
    this.btnDropHere.addEventListener('click', () => {
      if (this.editorMode === 'islands' && this.islandEditor) {
        this.islandEditor.dropNearPlayer(false);
        return;
      }
      this.dropClusterAtShip(false);
    });
    this.btnDropAhead.addEventListener('click', () => {
      if (this.editorMode === 'islands' && this.islandEditor) {
        this.islandEditor.dropNearPlayer(true);
        return;
      }
      this.dropClusterAtShip(true);
    });
    this.btnGoTo.addEventListener('click', () => {
      if (this.editorMode === 'islands' && this.islandEditor) {
        this.islandEditor.goToSelectedIsland();
        return;
      }
      this.goToSelectedCluster();
    });
    this.btnView.addEventListener('click', () => {
      this.sphereView = this.sphereView === 'globe' ? 'ship' : 'globe';
      this.refresh();
    });
    this.btnUndo.addEventListener('click', () => this.undo());
    this.btnRedo.addEventListener('click', () => this.redo());
    this.btnRespawn.addEventListener('click', () => {
      if (this.editorMode === 'islands') {
        this.onIslandsChanged?.('structural');
        this.refresh();
        return;
      }
      this.onRespawnNow?.();
      this.refresh();
    });
    this.btnPopulate.addEventListener('click', () => {
      if (this.editorMode === 'islands' && this.islandEditor) {
        this.islandEditor.addBatch(4);
        return;
      }
      const snap = this._captureSnapshot();
      const obs = this._getObstacleExclusions();
      const res = this.spawnField.proceduralPopulate(
        {
          shipSpeed: BASE_SHIP_STATS.shipSpeed || 9.6,
          worldScale: BASE_SHIP_STATS.worldScale || this.spawnField.defaultWorldScale,
          boardMode: isBoardMode(),
        },
        obs
      );
      this._pushUndo(snap);
      this._setSingleSelection(this.spawnField.clusters[0]?.id || null);
      this.onMutate?.();
      this.onRespawnNow?.();
      const m = res.metrics;
      const sizeTxt = m.boardMode
        ? `${Math.round(m.boardHalf * 2)}m²`
        : `R=${Math.round(m.planetR)}m`;
      this.onToast?.(
        `🎲 POPULATED ${res.count} ZONES (v=${m.shipSpeed.toFixed(1)} · ${sizeTxt} · r≈${Math.round(m.baseWorldRadius)}m)`,
        '#4ade80'
      );
      this.refresh();
    });
    this.btnSaveSetting.addEventListener('click', () => {
      if (this.editorMode === 'islands' && this.islandEditor) {
        this.savesDrawer?.classList.add('hidden');
        this._saveDrawerOpen = false;
        this.islandEditor.toggleSaveDrawer(true, true);
        return;
      }
      this.islandEditor?.toggleSaveDrawer(false);
      this._toggleSaveDrawer(true, true);
    });
    this.btnLoadSetting.addEventListener('click', () => {
      if (this.editorMode === 'islands' && this.islandEditor) {
        this.savesDrawer?.classList.add('hidden');
        this._saveDrawerOpen = false;
        this.islandEditor.toggleSaveDrawer();
        return;
      }
      this.islandEditor?.toggleSaveDrawer(false);
      this._toggleSaveDrawer(null, false);
    });
    this.btnExport.addEventListener('click', () => {
      if (this.editorMode === 'islands' && this.islandEditor) {
        this.islandEditor.exportJson();
        return;
      }
      const json = this.spawnField.exportJSON();
      const topo = isBoardMode() ? 'board' : 'sphere';
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `broadside-spawn-map-${topo}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.onToast?.(`⬇ SAVED broadside-spawn-map-${topo}.json`, '#4ade80');
    });
    this.btnImport.addEventListener('click', () => {
      if (this.editorMode === 'islands' && this.islandEditor) {
        this.islandEditor.triggerImport();
        return;
      }
      this.fileInput.value = '';
      this.fileInput.click();
    });
    this.fileInput.addEventListener('change', async () => {
      const file = this.fileInput.files?.[0];
      if (!file) return;
      try {
        const raw = await file.text();
        const snap = this._captureSnapshot();
        const obs = this._getObstacleExclusions();
        const res = this.spawnField.importJSON(raw, obs);
        this._pushUndo(snap);
        this._setSingleSelection(this.spawnField.clusters[0]?.id || null);
        const importedName = file.name.replace(/\.json$/i, '').trim();
        if (importedName) {
          this._activeSaveName = importedName;
          if (this.saveNameInput) this.saveNameInput.value = importedName;
        }
        if (res.settings) this.onApplyLoadedSettings?.(res.settings);
        this.onMutate?.();
        this.onRespawnNow?.();
        this.onToast?.(`⬆ LOADED ${file.name} (${res.count} CLUSTERS)`, '#4ade80');
        this.refresh();
      } catch (err) {
        this.onToast?.(`❌ INVALID JSON: ${err.message}`, '#f87171');
      }
    });
    this.btnReset.addEventListener('click', () => {
      if (this.editorMode === 'islands' && this.islandEditor) {
        this.islandEditor.resetDefaults();
        return;
      }
      const snap = this._captureSnapshot();
      const obs = this._getObstacleExclusions();
      this.spawnField.resetToDefault(obs);
      this._pushUndo(snap);
      this._setSingleSelection(this.spawnField.clusters[0]?.id || null);
      this.onMutate?.();
      this.onRespawnNow?.();
      this.onToast?.('⟳ RESTORED DEFAULT PROCEDURAL OCEAN', '#38bdf8');
      this.refresh();
    });
  }

  _makeToolBtn(label, title) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sm-tool-btn';
    b.textContent = label;
    b.title = title;
    return b;
  }

  _observeResize() {
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.round(entry.contentRect.width);
        const h = Math.round(entry.contentRect.height);
        if (w > 120 && h > 100 && (w !== this.cssWidth || h !== this.cssHeight)) {
          this.cssWidth = w;
          this.cssHeight = h;
          this.canvas.width = w * 2;
          this.canvas.height = h * 2;
          this.draw();
        }
      }
    });
    ro.observe(this.canvas);
  }

  // ---- Coordinate Projection (Board, Sphere Full Globe Equirectangular, Sphere Ship-Centered) ----

  _getFrame() {
    const w = this.cssWidth;
    const h = this.cssHeight;
    const board = isBoardMode();
    const pad = 16;
    if (board) {
      const side = Math.min(w, h) - pad * 2;
      const ox = (w - side) * 0.5;
      const oy = (h - side) * 0.5;
      const half = getBoardHalfSize();
      return { kind: 'board', w, h, ox, oy, side, half, pxPerMeter: side / Math.max(1, half * 2) };
    }
    if (this.sphereView === 'ship') {
      const player = this.getPlayer();
      const u = player ? player.up.clone().normalize() : new THREE.Vector3(0, 1, 0);
      const north = player ? player.forward.clone() : new THREE.Vector3(0, 0, -1);
      north.addScaledVector(u, -north.dot(u));
      if (north.lengthSq() < 1e-4) north.set(0, 0, -1);
      else north.normalize();
      const east = new THREE.Vector3().crossVectors(north, u).normalize();
      const cx = w * 0.5;
      const cy = h * 0.5;
      const maxR = Math.min(w, h) * 0.5 - pad;
      const R = getPlanetRadius();
      return { kind: 'ship', w, h, cx, cy, maxR, u, north, east, R, pxPerMeter: maxR / Math.max(1, R * Math.PI) };
    }
    // Full Globe Equirectangular: lon [-PI, PI] -> [pad, w - pad], lat [PI/2, -PI/2] -> [pad, h - pad]
    const plotW = w - pad * 2;
    const plotH = h - pad * 2;
    const R = getPlanetRadius();
    return {
      kind: 'globe',
      w,
      h,
      pad,
      plotW,
      plotH,
      R,
      pxPerMeter: plotH / Math.max(1, R * Math.PI),
    };
  }

  _projectPosOrDir(posOrDir, isDir, frame) {
    if (frame.kind === 'board') {
      const nx = posOrDir.x / Math.max(1, frame.half);
      const nz = posOrDir.z / Math.max(1, frame.half);
      return {
        x: frame.ox + (nx * 0.5 + 0.5) * frame.side,
        y: frame.oy + (nz * 0.5 + 0.5) * frame.side,
      };
    }
    const dir = isDir ? posOrDir : posOrDir.clone().normalize();
    if (frame.kind === 'ship') {
      const dotU = Math.max(-1, Math.min(1, frame.u.dot(dir)));
      const theta = Math.acos(dotU);
      const r = (theta / Math.PI) * frame.maxR;
      const tan = dir.clone().addScaledVector(frame.u, -dotU);
      const tLen = tan.length();
      if (tLen < 1e-5) return { x: frame.cx, y: frame.cy };
      tan.divideScalar(tLen);
      return {
        x: frame.cx + tan.dot(frame.east) * r,
        y: frame.cy - tan.dot(frame.north) * r,
      };
    }
    // Full Globe Equirectangular
    const lon = Math.atan2(dir.x, dir.z); // [-PI, PI]
    const lat = Math.asin(Math.max(-1, Math.min(1, dir.y))); // [-PI/2, PI/2]
    return {
      x: frame.pad + ((lon + Math.PI) / (Math.PI * 2)) * frame.plotW,
      y: frame.pad + ((Math.PI * 0.5 - lat) / Math.PI) * frame.plotH,
    };
  }

  _unprojectToClusterCoord(cx, cy, frame) {
    if (frame.kind === 'board') {
      const nx = ((cx - frame.ox) / frame.side) * 2 - 1;
      const nz = ((cy - frame.oy) / frame.side) * 2 - 1;
      return {
        boardFrac: [
          Math.max(-0.88, Math.min(0.88, Number(nx.toFixed(3)))),
          Math.max(-0.88, Math.min(0.88, Number(nz.toFixed(3)))),
        ],
      };
    }
    if (frame.kind === 'ship') {
      const dx = cx - frame.cx;
      const dy = -(cy - frame.cy);
      const r = Math.hypot(dx, dy);
      const theta = Math.min(Math.PI * 0.96, (r / Math.max(1, frame.maxR)) * Math.PI);
      if (r < 1e-3) {
        return { dir: [frame.u.x, frame.u.y, frame.u.z] };
      }
      const dir = frame.u
        .clone()
        .multiplyScalar(Math.cos(theta))
        .addScaledVector(frame.east, (dx / r) * Math.sin(theta))
        .addScaledVector(frame.north, (dy / r) * Math.sin(theta))
        .normalize();
      return { dir: [Number(dir.x.toFixed(4)), Number(dir.y.toFixed(4)), Number(dir.z.toFixed(4))] };
    }
    // Full Globe Equirectangular
    const u = Math.max(0, Math.min(1, (cx - frame.pad) / frame.plotW));
    const v = Math.max(0.02, Math.min(0.98, (cy - frame.pad) / frame.plotH));
    const lon = u * Math.PI * 2 - Math.PI;
    const lat = Math.PI * 0.5 - v * Math.PI;
    const cosLat = Math.cos(lat);
    const x = Math.sin(lon) * cosLat;
    const y = Math.sin(lat);
    const z = Math.cos(lon) * cosLat;
    return { dir: [Number(x.toFixed(4)), Number(y.toFixed(4)), Number(z.toFixed(4))] };
  }

  _getClusterCanvasPos(cluster, frame) {
    if (frame.kind === 'board') {
      const p = new THREE.Vector3(
        (cluster.boardFrac?.[0] || 0) * frame.half,
        0,
        (cluster.boardFrac?.[1] || 0) * frame.half
      );
      return this._projectPosOrDir(p, false, frame);
    }
    const d = cluster.dir || [0, 1, 0];
    return this._projectPosOrDir(new THREE.Vector3(d[0], d[1], d[2]).normalize(), true, frame);
  }

  _getClusterCanvasRadius(cluster, frame) {
    const effR = getEffectiveClusterRadius(cluster, this.spawnField.defaultWorldScale);
    return Math.max(10, effR * frame.pxPerMeter);
  }

  // ---- Pointer Events ----

  _getCanvasCoords(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * this.cssWidth,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * this.cssHeight,
    };
  }

  _hitTestCluster(mx, my, frame) {
    // 1. Prioritize selected cluster's perimeter ring (resize) or center (move)
    const sel = this.spawnField.getClusterById(this.selectedId);
    if (sel && this.visibleTypes.has(sel.enemyType)) {
      const p = this._getClusterCanvasPos(sel, frame);
      const r = this._getClusterCanvasRadius(sel, frame);
      const d = Math.hypot(mx - p.x, my - p.y);
      if (d <= 11) return { cluster: sel, part: 'center' };
      if (Math.abs(d - r) <= 8) return { cluster: sel, part: 'rim' };
    }

    // 2. Check centers of all visible clusters
    let bestCenter = null;
    let bestCenterD = 14;
    for (const c of this.spawnField.clusters) {
      if (!this.visibleTypes.has(c.enemyType)) continue;
      const p = this._getClusterCanvasPos(c, frame);
      const d = Math.hypot(mx - p.x, my - p.y);
      if (d < bestCenterD) {
        bestCenterD = d;
        bestCenter = c;
      }
    }
    if (bestCenter) return { cluster: bestCenter, part: 'center' };

    // 3. Check inside any visible cluster disk (smallest radius wins)
    let bestInside = null;
    let bestInsideR = Infinity;
    for (const c of this.spawnField.clusters) {
      if (!this.visibleTypes.has(c.enemyType)) continue;
      const p = this._getClusterCanvasPos(c, frame);
      const r = this._getClusterCanvasRadius(c, frame);
      const d = Math.hypot(mx - p.x, my - p.y);
      if (d <= r && r < bestInsideR) {
        bestInsideR = r;
        bestInside = c;
      }
    }
    if (bestInside) return { cluster: bestInside, part: 'center' };
    return null;
  }

  _bindEvents() {
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button === 2) return;
      const { x, y } = this._getCanvasCoords(e);
      const frame = this._getFrame();
      if (this.editorMode === 'islands' && this.islandEditor) {
        this.islandEditor.handlePointerDown(
          e,
          x,
          y,
          frame,
          (pos, isDir, f) => this._projectPosOrDir(pos, isDir, f),
          (px, py, f) => this._unprojectToClusterCoord(px, py, f),
          this.canvas
        );
        return;
      }
      const hit = this._hitTestCluster(x, y, frame);

      if (hit) {
        this._setSingleSelection(hit.cluster.id);
        this.brushType = hit.cluster.enemyType;
        this._dragState = {
          mode: hit.part === 'rim' ? 'resize' : 'move',
          clusterId: hit.cluster.id,
          startSnapshot: this._captureSnapshot(),
          moved: false,
        };
        this.canvas.setPointerCapture(e.pointerId);
        this.refresh();
      } else {
        this._setSingleSelection(null);
        this.refresh();
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const { x, y } = this._getCanvasCoords(e);
      const frame = this._getFrame();

      if (this.editorMode === 'islands' && this.islandEditor) {
        this.islandEditor.handlePointerMove(
          x,
          y,
          frame,
          (pos, isDir, f) => this._projectPosOrDir(pos, isDir, f),
          (px, py, f) => this._unprojectToClusterCoord(px, py, f),
          this.canvas
        );
        return;
      }

      if (!this._dragState) {
        const hit = this._hitTestCluster(x, y, frame);
        if (hit?.part === 'rim') {
          this.canvas.style.cursor = 'ew-resize';
        } else if (hit) {
          this.canvas.style.cursor = 'grab';
        } else {
          this.canvas.style.cursor = 'default';
        }
        return;
      }

      const c = this.spawnField.getClusterById(this._dragState.clusterId);
      if (!c) return;
      this._dragState.moved = true;

      if (this._dragState.mode === 'move') {
        const coord = this._unprojectToClusterCoord(x, y, frame);
        if (coord.dir) c.dir = coord.dir;
        if (coord.boardFrac) c.boardFrac = coord.boardFrac;
      } else if (this._dragState.mode === 'resize') {
        const p = this._getClusterCanvasPos(c, frame);
        const pxDist = Math.hypot(x - p.x, y - p.y);
        const meters = pxDist / Math.max(0.01, frame.pxPerMeter);
        c.radius = Math.max(12, Math.min(130, Math.round(meters)));
      }

      const obs = this._getObstacleExclusions();
      this.spawnField.rebuildClusterSlots(c, obs);
      this.draw();
      this._updateInspectorReadoutsOnly(c);
    });

    const endDrag = (e) => {
      if (this.editorMode === 'islands' && this.islandEditor) {
        this.islandEditor.handlePointerUp(e, this.canvas);
        return;
      }
      if (!this._dragState) return;
      const st = this._dragState;
      this._dragState = null;
      if (this.canvas.hasPointerCapture?.(e.pointerId)) {
        this.canvas.releasePointerCapture(e.pointerId);
      }
      if (st.moved) {
        this._pushUndo(st.startSnapshot);
        this.spawnField.saveToStorage();
        this.onMutate?.();
      }
      this.refresh();
    };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);

    this.canvas.addEventListener('dblclick', (e) => {
      const { x, y } = this._getCanvasCoords(e);
      const frame = this._getFrame();
      if (this.editorMode === 'islands' && this.islandEditor) {
        this.islandEditor.handleDoubleClick(
          x,
          y,
          frame,
          (pos, isDir, f) => this._projectPosOrDir(pos, isDir, f)
        );
        return;
      }
      const hit = this._hitTestCluster(x, y, frame);
      if (!hit) return;

      const snap = this._captureSnapshot();
      const obs = this._getObstacleExclusions();
      const src = hit.cluster;
      const p = this._getClusterCanvasPos(src, frame);
      const offX = p.x + 22 > this.cssWidth - 18 ? p.x - 22 : p.x + 22;
      const offY = p.y + 14 > this.cssHeight - 18 ? p.y - 14 : p.y + 14;
      const coord = this._unprojectToClusterCoord(offX, offY, frame);
      const baseLabel = src.label.replace(/\s+Copy(\s+\d+)?$/i, '').trim();
      const added = this.spawnField.addCluster(
        {
          label: `${baseLabel} Copy`,
          enemyType: src.enemyType,
          dir: coord.dir || [...src.dir],
          boardFrac: coord.boardFrac || [...src.boardFrac],
          radius: src.radius,
          peakDensity: src.peakDensity,
          falloff: src.falloff,
          falloffPower: src.falloffPower,
          maxActive: src.maxActive,
          spawnBatchMin: src.spawnBatchMin,
          spawnBatchMax: src.spawnBatchMax,
          burstDelaySec: src.burstDelaySec,
          leashMult: src.leashMult,
          respawnSec: src.respawnSec,
          stats: { ...(src.stats || {}) },
          spikeConfig: { ...(src.spikeConfig || {}) },
          octopusConfig: { ...(src.octopusConfig || {}) },
          eelConfig: { ...(src.eelConfig || {}) },
        },
        obs
      );
      this._pushUndo(snap);
      this._setSingleSelection(added.id);
      this.brushType = added.enemyType;
      const def = SPAWN_ENEMY_TYPES[added.enemyType];
      this.onMutate?.();
      this.onToast?.(`📋 DUPLICATED ${def?.icon || ''} ${src.label.toUpperCase()}`, def?.color || '#38bdf8');
      this.refresh();
    });

    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const { x, y } = this._getCanvasCoords(e);
      const frame = this._getFrame();
      const hit = this._hitTestCluster(x, y, frame);
      if (hit) {
        this._setSingleSelection(hit.cluster.id);
        this.deleteSelected();
      }
    });

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        const sel = this.spawnField.getClusterById(this.selectedId);
        if (!sel) return;
        e.preventDefault();
        const snap = this._captureSnapshot();
        const step = e.deltaY < 0 ? 2 : -2;
        sel.radius = Math.max(12, Math.min(130, Math.round(sel.radius + step)));
        const obs = this._getObstacleExclusions();
        this.spawnField.rebuildClusterSlots(sel, obs);
        this.spawnField.saveToStorage();
        this._pushUndo(snap);
        this.onMutate?.();
        this.refresh();
      },
      { passive: false }
    );

    // Drag-and-Drop from Right Palette onto Map Canvas
    this.canvas.addEventListener('dragover', (e) => {
      const typeId = this._paletteDragType || e.dataTransfer?.getData('text/plain');
      if (!typeId || !SPAWN_ENEMY_TYPES[typeId]) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      const { x, y } = this._getCanvasCoords(e);
      this._dropPreview = { typeId, x, y };
      this.canvas.classList.add('sm-drop-active');
      this.draw();
    });

    this.canvas.addEventListener('dragleave', () => {
      this._dropPreview = null;
      this.canvas.classList.remove('sm-drop-active');
      this.draw();
    });

    this.canvas.addEventListener('drop', (e) => {
      e.preventDefault();
      const typeId = this._paletteDragType || e.dataTransfer?.getData('text/plain');
      this._paletteDragType = null;
      this._dropPreview = null;
      this.canvas.classList.remove('sm-drop-active');
      if (!typeId || !SPAWN_ENEMY_TYPES[typeId]) {
        this.draw();
        return;
      }
      const { x, y } = this._getCanvasCoords(e);
      const frame = this._getFrame();
      const snap = this._captureSnapshot();
      const coord = this._unprojectToClusterCoord(x, y, frame);
      const obs = this._getObstacleExclusions();
      const extra =
        typeId === 'spikeWall' && this._lastSpikeConfig
          ? { spikeConfig: { ...this._lastSpikeConfig } }
          : typeId === 'octopus' && this._lastOctopusConfig
            ? { octopusConfig: { ...this._lastOctopusConfig } }
            : typeId === 'electricEel' && this._lastEelConfig
              ? { eelConfig: { ...this._lastEelConfig } }
              : {};
      const added = this.spawnField.addCluster({ enemyType: typeId, ...coord, ...extra }, obs);
      this._pushUndo(snap);
      this.visibleTypes.add(typeId);
      this.brushType = typeId;
      this._setSingleSelection(added.id);
      const def = SPAWN_ENEMY_TYPES[typeId];
      if (def?.category) this.activeCategory = def.category;
      this.onMutate?.();
      this.onToast?.(`➕ PLACED ${def.icon} ${def.label.toUpperCase()}`, def.color);
      this.refresh();
    });
  }

  // ---- Drawing ----

  draw() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const dpr = 2;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const w = this.cssWidth;
    const h = this.cssHeight;
    const frame = this._getFrame();

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#071b24';
    ctx.fillRect(0, 0, w, h);

    // 1. Background grid / topology boundary
    ctx.save();
    ctx.strokeStyle = 'rgba(110, 210, 212, 0.14)';
    ctx.lineWidth = 1;
    if (frame.kind === 'board') {
      ctx.strokeRect(frame.ox, frame.oy, frame.side, frame.side);
      ctx.beginPath();
      ctx.moveTo(frame.ox + frame.side * 0.5, frame.oy);
      ctx.lineTo(frame.ox + frame.side * 0.5, frame.oy + frame.side);
      ctx.moveTo(frame.ox, frame.oy + frame.side * 0.5);
      ctx.lineTo(frame.ox + frame.side, frame.oy + frame.side * 0.5);
      ctx.stroke();
    } else if (frame.kind === 'ship') {
      for (const f of [0.33, 0.66, 1.0]) {
        ctx.beginPath();
        ctx.arc(frame.cx, frame.cy, frame.maxR * f, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(frame.cx, frame.cy - frame.maxR);
      ctx.lineTo(frame.cx, frame.cy + frame.maxR);
      ctx.moveTo(frame.cx - frame.maxR, frame.cy);
      ctx.lineTo(frame.cx + frame.maxR, frame.cy);
      ctx.stroke();
    } else {
      ctx.strokeRect(frame.pad, frame.pad, frame.plotW, frame.plotH);
      for (let i = 1; i < 6; i++) {
        const gx = frame.pad + (frame.plotW * i) / 6;
        ctx.beginPath();
        ctx.moveTo(gx, frame.pad);
        ctx.lineTo(gx, frame.pad + frame.plotH);
        ctx.stroke();
      }
      for (let j = 1; j < 4; j++) {
        const gy = frame.pad + (frame.plotH * j) / 4;
        ctx.beginPath();
        ctx.moveTo(frame.pad, gy);
        ctx.lineTo(frame.pad + frame.plotW, gy);
        ctx.stroke();
      }
    }
    ctx.restore();

    // 2. Additive radial probability heatmap for all visible clusters
    const isIslandMode = this.editorMode === 'islands' && this.islandEditor;
    if (!isIslandMode || this.islandEditor.showClustersUnderlay) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      if (isIslandMode) ctx.globalAlpha = 0.28;
      for (const c of this.spawnField.clusters) {
        if (!c.enabled || !this.visibleTypes.has(c.enemyType)) continue;
        const typeDef = SPAWN_ENEMY_TYPES[c.enemyType] || SPAWN_ENEMY_TYPES.pirate;
        const p = this._getClusterCanvasPos(c, frame);
        const r = this._getClusterCanvasRadius(c, frame);
        const densityAlpha = Math.max(0.14, Math.min(0.62, 0.14 + (c.peakDensity / 6.0) * 0.45));

        const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
        for (const stop of [0, 0.25, 0.5, 0.75, 1.0]) {
          const wt = evalFalloffWeight(stop, c.falloff, c.falloffPower);
          grad.addColorStop(stop, hexToRgba(typeDef.color, densityAlpha * wt));
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 3. Islands + safe-zone halos (uses active mode's island provider!)
    if (isIslandMode) {
      if (this.showIslands) {
        this.islandEditor.drawIslands(ctx, frame, (pos, isDir, f) => this._projectPosOrDir(pos, isDir, f));
      }
      this._updateCanvasHud();
      return;
    }
    const islands = this.showIslands ? (this.getIslands?.() || ISLANDS) : [];
    for (const isl of islands) {
      const pos = frame.kind === 'board'
        ? new THREE.Vector3((isl.boardFrac?.[0] || 0) * frame.half, 0, (isl.boardFrac?.[1] || 0) * frame.half)
        : isl.dir;
      const pt = this._projectPosOrDir(pos, frame.kind !== 'board', frame);
      const islR = Math.max(3.5, isl.radius * frame.pxPerMeter);
      const safeR = Math.max(6, (isl.radius + 10) * frame.pxPerMeter);

      ctx.save();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, safeR, 0, Math.PI * 2);
      ctx.setLineDash([2, 3]);
      ctx.strokeStyle = 'rgba(226, 241, 245, 0.22)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.arc(pt.x, pt.y, islR, 0, Math.PI * 2);
      ctx.fillStyle = '#d9cbb0';
      ctx.fill();
      ctx.strokeStyle = '#071b24';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.font = '9px Consolas, monospace';
      ctx.fillStyle = 'rgba(226, 241, 245, 0.72)';
      ctx.textAlign = 'center';
      ctx.fillText(isl.name.split(' ')[0], pt.x, pt.y - islR - 3);
      ctx.restore();
    }

    // 4. Live active enemies & placed obstacles (filtered by category/type visibility)
    const liveObs = this._getLiveObstacleVisuals();
    if (liveObs) {
      if (this.visibleTypes.has('reef')) {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
        for (const r of liveObs.reefs || []) {
          const pt = this._projectPosOrDir(frame.kind === 'board' ? r.position : r.up, frame.kind !== 'board', frame);
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 2.0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (this.visibleTypes.has('spikeWall')) {
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
        ctx.lineWidth = 1.6;
        for (const sw of liveObs.spikeWalls || []) {
          const pt = this._projectPosOrDir(frame.kind === 'board' ? sw.position : sw.up, frame.kind !== 'board', frame);
          ctx.beginPath();
          ctx.moveTo(pt.x - 3.5, pt.y);
          ctx.lineTo(pt.x + 3.5, pt.y);
          ctx.stroke();
        }
      }
      if (this.visibleTypes.has('mortarFort')) {
        ctx.fillStyle = '#f97316';
        for (const f of liveObs.mortarForts || []) {
          if (!f.alive) continue;
          const pt = this._projectPosOrDir(frame.kind === 'board' ? f.position : f.up, frame.kind !== 'board', frame);
          ctx.fillRect(pt.x - 2.5, pt.y - 2.5, 5, 5);
        }
      }
      if (this.visibleTypes.has('volcano')) {
        ctx.fillStyle = '#ef4444';
        for (const v of liveObs.volcanoes || []) {
          const pt = this._projectPosOrDir(frame.kind === 'board' ? v.position : v.up, frame.kind !== 'board', frame);
          ctx.beginPath();
          ctx.moveTo(pt.x, pt.y - 4);
          ctx.lineTo(pt.x - 3.5, pt.y + 3);
          ctx.lineTo(pt.x + 3.5, pt.y + 3);
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    const ships = this.getShips() || [];
    for (const s of ships) {
      if (!s.alive || s.team !== 'yellow') continue;
      const shipType = s.isIronclad ? 'ironclad' : 'pirate';
      if (!this.visibleTypes.has(shipType)) continue;
      const pt = this._projectPosOrDir(frame.kind === 'board' ? s.position : s.up, frame.kind !== 'board', frame);
      ctx.fillStyle = s.isIronclad ? '#f59e0b' : '#fb923c';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, s.isIronclad ? 3.2 : 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
    const monsters = this.getMonsters();
    if (monsters) {
      for (const bf of monsters.bombFish) {
        if (!bf.alive) continue;
        const bfType = bf.isLarge ? 'largeBombFish' : 'smallBombFish';
        if (!this.visibleTypes.has(bfType)) continue;
        const pt = this._projectPosOrDir(frame.kind === 'board' ? bf.position : bf.up, frame.kind !== 'board', frame);
        ctx.fillStyle = bf.isLarge ? '#e11d48' : '#f87171';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, bf.isLarge ? 2.6 : 1.9, 0, Math.PI * 2);
        ctx.fill();
      }
      if (this.visibleTypes.has('octopus')) {
        for (const o of monsters.octopuses) {
          if (!o.alive) continue;
          const pt = this._projectPosOrDir(frame.kind === 'board' ? o.position : o.up, frame.kind !== 'board', frame);
          ctx.fillStyle = '#c084fc';
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 3.0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (this.visibleTypes.has('electricEel')) {
        for (const e of monsters.electricEels || []) {
          if (!e.alive) continue;
          const pt = this._projectPosOrDir(frame.kind === 'board' ? e.position : e.up, frame.kind !== 'board', frame);
          ctx.fillStyle = '#22d3ee';
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (this.visibleTypes.has('sawShark')) {
        for (const ss of monsters.sawSharks || []) {
          if (!ss.alive) continue;
          const pt = this._projectPosOrDir(frame.kind === 'board' ? ss.position : ss.up, frame.kind !== 'board', frame);
          ctx.fillStyle = '#f97316';
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 2.9, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 5. Cluster outlines, center handles, and selected cluster slot homes
    for (const c of this.spawnField.clusters) {
      if (!this.visibleTypes.has(c.enemyType)) continue;
      const typeDef = SPAWN_ENEMY_TYPES[c.enemyType] || SPAWN_ENEMY_TYPES.pirate;
      const p = this._getClusterCanvasPos(c, frame);
      const r = this._getClusterCanvasRadius(c, frame);
      const isSel = this.selectedIds.has(c.id);

      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.strokeStyle = isSel ? '#ffffff' : hexToRgba(typeDef.color, c.enabled ? 0.55 : 0.22);
      ctx.lineWidth = isSel ? 2.0 : 1.1;
      if (!isSel) ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Slot home dots for selected cluster
      if (isSel) {
        const rt = this.spawnField.runtime.get(c.id);
        if (rt && rt.slots) {
          for (const sl of rt.slots) {
            const sp = this._projectPosOrDir(
              frame.kind === 'board' ? sl.homePos : sl.homeUp,
              frame.kind !== 'board',
              frame
            );
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, 3.2, 0, Math.PI * 2);
            ctx.fillStyle = sl.entity && sl.entity.alive ? '#4ade80' : 'rgba(255,255,255,0.45)';
            ctx.fill();
            ctx.strokeStyle = '#071b24';
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }
        // Resize handle on east rim
        ctx.beginPath();
        ctx.arc(p.x + r, p.y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = typeDef.color;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      // Center handle
      ctx.beginPath();
      ctx.arc(p.x, p.y, isSel ? 5.5 : 4.0, 0, Math.PI * 2);
      ctx.fillStyle = c.enabled ? typeDef.color : '#64748b';
      ctx.fill();
      ctx.strokeStyle = isSel ? '#ffffff' : '#071b24';
      ctx.lineWidth = isSel ? 1.8 : 1.2;
      ctx.stroke();

      ctx.font = isSel ? 'bold 10px Consolas, monospace' : '9px Consolas, monospace';
      ctx.fillStyle = isSel ? '#ffffff' : hexToRgba(typeDef.color, 0.9);
      ctx.textAlign = 'center';
      ctx.fillText(`${typeDef.icon} ${c.label}`, p.x, p.y - 8);
      ctx.restore();
    }

    // 6. Player marker
    const player = this.getPlayer();
    if (player && player.alive) {
      const pp = this._projectPosOrDir(
        frame.kind === 'board' ? player.position : player.up,
        frame.kind !== 'board',
        frame
      );
      ctx.save();
      ctx.beginPath();
      ctx.arc(pp.x, pp.y, 5.2, 0, Math.PI * 2);
      ctx.fillStyle = '#38bdf8';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.restore();
    }

    // 7. Drag-and-drop ghost preview ring
    if (this._dropPreview) {
      const def = SPAWN_ENEMY_TYPES[this._dropPreview.typeId];
      if (def) {
        const ghostR = Math.max(12, def.defaultRadius * frame.pxPerMeter);
        ctx.save();
        ctx.beginPath();
        ctx.arc(this._dropPreview.x, this._dropPreview.y, ghostR, 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(def.color, 0.24);
        ctx.fill();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = 'bold 11px Consolas, monospace';
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.fillText(`Drop ${def.icon} ${def.short}`, this._dropPreview.x, this._dropPreview.y + 4);
        ctx.restore();
      }
    }

    this._updateCanvasHud();
  }

  _updateCanvasHud() {
    if (!this.hudOverlay) return;
    if (this.editorMode === 'islands' && this.islandEditor) {
      this.hudOverlay.textContent = this.islandEditor.getHudText();
      return;
    }
    const sel = this.spawnField.getClusterById(this.selectedId);
    const diffInfo = this.getDifficultyInfo();
    const diffMult = diffInfo.enabled ? diffInfo.mult : 1.0;
    const diffTag = diffInfo.enabled ? `D${diffInfo.stage} · ${diffMult.toFixed(2)}×` : 'Manual';
    const topoTag = isBoardMode()
      ? `BOARD ${Math.round(getBoardHalfSize() * 2)}m`
      : `${this.sphereView === 'globe' ? 'SPHERE' : 'SHIP'} R=${Math.round(getPlanetRadius())}m`;
    const spdTag = `v=${Number(BASE_SHIP_STATS.shipSpeed || 9.6).toFixed(1)}`;
    if (!sel) {
      const totalExp = this.spawnField.clusters.reduce(
        (acc, c) =>
          acc +
          (c.enabled
            ? getClusterMetrics(c, true, diffMult, this.spawnField.defaultWorldScale).target
            : 0),
        0
      );
      this.hudOverlay.textContent = `${topoTag} · ${spdTag} · ${diffTag} · ${this.spawnField.clusters.length} clusters · ~${totalExp} slots`;
      return;
    }
    const m = getClusterMetrics(sel, true, diffMult, this.spawnField.defaultWorldScale);
    const active = this.spawnField.getActiveCountForCluster(sel.id);
    this.hudOverlay.textContent =
      `${sel.label} · ${diffTag} · r=${Math.round(m.radius)}m · ${Math.round(m.area).toLocaleString()} m² · ~${m.target} slots (${active} live)`;
  }

  _getLiveCountForCluster(cluster) {
    if (!cluster) return 0;
    const typeDef = SPAWN_ENEMY_TYPES[cluster.enemyType];
    if (typeDef?.isObstacle) {
      const liveObs = this._getLiveObstacleVisuals();
      if (!liveObs) return 0;
      if (cluster.enemyType === 'reef') return (liveObs.reefs || []).filter((x) => x.clusterId === cluster.id).length;
      if (cluster.enemyType === 'spikeWall') return (liveObs.spikeWalls || []).filter((x) => x.clusterId === cluster.id).length;
      if (cluster.enemyType === 'mortarFort') return (liveObs.mortarForts || []).filter((x) => x.alive && x.clusterId === cluster.id).length;
      if (cluster.enemyType === 'volcano') return (liveObs.volcanoes || []).filter((x) => x.clusterId === cluster.id).length;
      return 0;
    }
    return this.spawnField.getActiveCountForCluster(cluster.id);
  }

  _updateInspectorReadoutsOnly(c) {
    if (!c) return;
    const diffInfo = this.getDifficultyInfo();
    const diffMult = diffInfo.enabled ? diffInfo.mult : 1.0;
    const m = getClusterMetrics(c, true, diffMult, this.spawnField.defaultWorldScale);
    const radEl = this.inspector.querySelector('[data-sm-field="radius"]');
    const radVal = this.inspector.querySelector('[data-sm-val="radius"]');
    if (radEl) radEl.value = String(c.radius);
    if (radVal) radVal.textContent = `${c.radius}m`;
    const summaryEl = this.inspector.querySelector('.sm-metrics-box');
    if (summaryEl) {
      const active = this._getLiveCountForCluster(c);
      summaryEl.innerHTML = `
        <span>Area: <strong>${Math.round(m.area).toLocaleString()} m²</strong></span>
        <span>2D avgW: <strong>${m.avgWeight.toFixed(2)}</strong></span>
        <span>Target: <strong>${m.target}</strong> (${active} live)</span>
      `;
    }
  }

  // ---- 3-Tab Draggable Palette & Inspector UI ----

  _renderPalette() {
    for (const [catId, btn] of this.catTabBtns.entries()) {
      btn.classList.toggle('active', catId === this.activeCategory);
    }
    this.paletteEl.innerHTML = '';

    const hint = document.createElement('div');
    hint.className = 'sm-palette-hint';
    hint.textContent = 'Drag onto map · Double-click to select all';
    this.paletteEl.appendChild(hint);

    const grid = document.createElement('div');
    grid.className = 'sm-palette-grid';
    const items = SPAWN_ENEMY_TYPE_LIST.filter((t) => t.category === this.activeCategory);
    for (const def of items) {
      const card = document.createElement('div');
      card.className = `sm-palette-item${this.brushType === def.id ? ' active' : ''}`;
      card.draggable = true;
      card.dataset.spawnType = def.id;
      card.style.setProperty('--sm-color', def.color);
      card.title = `Click to select for 📍 Here / 🧭 Ahead · Drag onto map · Double-click to select all`;
      card.innerHTML = `
        <span class="sm-drag-grip">⠿</span>
        <span class="sm-item-icon">${def.icon}</span>
        <span class="sm-item-name">${def.label}</span>
      `;

      card.addEventListener('click', () => {
        this.brushType = def.id;
        grid.querySelectorAll('.sm-palette-item').forEach((el) => {
          el.classList.toggle('active', el.dataset.spawnType === def.id);
        });
      });

      card.addEventListener('dragstart', (e) => {
        this._paletteDragType = def.id;
        card.classList.add('dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'copy';
          e.dataTransfer.setData('text/plain', def.id);
        }
      });
      card.addEventListener('dragend', () => {
        this._paletteDragType = null;
        this._dropPreview = null;
        card.classList.remove('dragging');
        this.canvas.classList.remove('sm-drop-active');
        this.draw();
      });
      card.addEventListener('dblclick', (e) => {
        e.preventDefault();
        this._selectAllOfType(def.id);
      });

      grid.appendChild(card);
    }
    this.paletteEl.appendChild(grid);
  }

  _renderInspector() {
    const c = this.spawnField.getClusterById(this.selectedId);
    this.inspector.innerHTML = '';

    if (!c) {
      this.inspector.innerHTML = `
        <div class="sm-empty">
          <div style="font-size:10.5px;font-weight:700;color:#8edbd6;margin-bottom:5px;">CLUSTER INSPECTOR</div>
          <p style="font-size:10px;color:#9ab2ae;line-height:1.45;margin:0;">
            • <strong>Drag</strong> any item above onto the map<br/>
            • <strong>Click</strong> a cluster to edit · <strong>Double-click</strong> to duplicate<br/>
            • <strong>Drag center</strong> to move · <strong>Drag rim / Wheel</strong> to resize<br/>
            • <strong>Right-click / Del</strong> to remove
          </p>
        </div>
      `;
      return;
    }

    const selectedList = this._getSelectedClusters();
    const isMulti = selectedList.length > 1;
    const typeDef = SPAWN_ENEMY_TYPES[c.enemyType] || SPAWN_ENEMY_TYPES.pirate;
    const isObs = Boolean(typeDef.isObstacle);

    const diffInfo = this.getDifficultyInfo();
    const diffMult = diffInfo.enabled ? diffInfo.mult : 1.0;
    const m = getClusterMetrics(c, true, diffMult, this.spawnField.defaultWorldScale);
    const active = selectedList.reduce(
      (sum, item) => sum + this._getLiveCountForCluster(item),
      0
    );

    // Header: label + enabled + delete
    const head = document.createElement('div');
    head.className = 'sm-insp-head';
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'sm-name-input';
    nameInput.value = isMulti ? `${selectedList.length} × ${typeDef.icon} ${typeDef.label}` : c.label;
    nameInput.disabled = isMulti;
    nameInput.addEventListener('change', () => {
      const snap = this._captureSnapshot();
      c.label = nameInput.value.trim() || 'Cluster';
      this._pushUndo(snap);
      this.spawnField.saveToStorage();
      this.draw();
    });

    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.checked = selectedList.every((item) => item.enabled);
    chk.title = isMulti ? 'Enable / Disable all selected clusters' : 'Enable / Disable Cluster';
    chk.addEventListener('change', () => {
      const snap = this._captureSnapshot();
      for (const item of selectedList) item.enabled = chk.checked;
      this._pushUndo(snap);
      this.spawnField.saveToStorage();
      this.onMutate?.();
      this.refresh();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'sm-del-btn';
    delBtn.textContent = '🗑';
    delBtn.title = isMulti ? `Delete all ${selectedList.length} selected clusters` : 'Delete cluster';
    delBtn.addEventListener('click', () => this.deleteSelected());

    head.append(chk, nameInput, delBtn);
    this.inspector.appendChild(head);

    // Metrics summary box
    const metricsBox = document.createElement('div');
    metricsBox.className = 'sm-metrics-box';
    metricsBox.innerHTML = `
      <span>Area: <strong>${Math.round(m.area).toLocaleString()} m²</strong></span>
      <span>2D avgW: <strong>${m.avgWeight.toFixed(2)}</strong></span>
      <span>Target: <strong>${m.target}</strong> (${active} live)</span>
    `;
    this.inspector.appendChild(metricsBox);

    const goToInspBtn = document.createElement('button');
    goToInspBtn.type = 'button';
    goToInspBtn.className = 'sm-goto-insp-btn';
    goToInspBtn.textContent = '⛵ Move Ship to Cluster';
    const player = this.getPlayer();
    goToInspBtn.disabled = !player || !player.alive;
    goToInspBtn.title = 'Teleport your ship directly to this cluster area';
    goToInspBtn.addEventListener('click', () => this.goToSelectedCluster());
    this.inspector.appendChild(goToInspBtn);

    const addSection = (title) => {
      const s = document.createElement('div');
      s.className = 'sm-sec-title';
      s.textContent = title;
      this.inspector.appendChild(s);
    };

    const addSlider = ({ label, field, min, max, step, value, format, isStat = false, rebuildSlots = false }) => {
      const row = document.createElement('label');
      row.className = 'sm-row';
      const span = document.createElement('span');
      span.textContent = label;
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(value);
      input.dataset.smField = field;
      const valEl = document.createElement('span');
      valEl.className = 'sm-val';
      valEl.dataset.smVal = field;
      valEl.textContent = format(value);

      input.addEventListener('pointerdown', () => {
        this._sliderSnapshot = this._captureSnapshot();
      });
      input.addEventListener('input', () => {
        const v = parseFloat(input.value);
        const obs = rebuildSlots ? this._getObstacleExclusions() : null;
        for (const item of selectedList) {
          if (isStat) item.stats[field] = v;
          else item[field] = v;
          if (rebuildSlots) this.spawnField.rebuildClusterSlots(item, obs);
        }
        valEl.textContent = format(v);
        this.draw();
        this._updateInspectorReadoutsOnly(c);
        this.onMutate?.();
      });
      input.addEventListener('change', () => {
        if (this._sliderSnapshot) {
          this._pushUndo(this._sliderSnapshot);
          this._sliderSnapshot = null;
        }
        this.spawnField.saveToStorage();
        this.onMutate?.();
      });

      row.append(span, input, valEl);
      this.inspector.appendChild(row);
    };

    addSection('SPATIAL & PROBABILITY');
    addSlider({ label: 'Radius', field: 'radius', min: 12, max: 130, step: 2, value: c.radius, format: (v) => `${Math.round(v)}m`, rebuildSlots: true });
    addSlider({ label: 'Density', field: 'peakDensity', min: 0.1, max: 10.0, step: 0.1, value: c.peakDensity, format: (v) => `${v.toFixed(1)}`, rebuildSlots: true });

    // Falloff dropdown
    const fallRow = document.createElement('label');
    fallRow.className = 'sm-row';
    const fallLbl = document.createElement('span');
    fallLbl.textContent = 'Falloff';
    const fallSel = document.createElement('select');
    fallSel.className = 'sm-select';
    for (const opt of [
      ['gaussian', 'Gaussian'],
      ['smoothstep', 'Smoothstep'],
      ['linear', 'Linear'],
    ]) {
      const o = document.createElement('option');
      o.value = opt[0];
      o.textContent = opt[1];
      if (c.falloff === opt[0]) o.selected = true;
      fallSel.appendChild(o);
    }
    fallSel.addEventListener('change', () => {
      const snap = this._captureSnapshot();
      const obs = this._getObstacleExclusions();
      for (const item of selectedList) {
        item.falloff = fallSel.value;
        this.spawnField.rebuildClusterSlots(item, obs);
      }
      this.spawnField.saveToStorage();
      this._pushUndo(snap);
      this.onMutate?.();
      this.refresh();
    });
    fallRow.append(fallLbl, fallSel);
    this.inspector.appendChild(fallRow);

    addSlider({ label: 'Sharpness', field: 'falloffPower', min: 0.6, max: 4.5, step: 0.1, value: c.falloffPower, format: (v) => v.toFixed(1), rebuildSlots: true });
    addSlider({ label: isObs ? 'Max Count' : 'Max Active', field: 'maxActive', min: 1, max: 16, step: 1, value: c.maxActive, format: (v) => `${Math.round(v)}`, rebuildSlots: true });

    if (!isObs) {
      addSlider({ label: 'Min / Spawn', field: 'spawnBatchMin', min: 1, max: 12, step: 1, value: c.spawnBatchMin ?? 1, format: (v) => `${Math.round(v)}` });
      addSlider({ label: 'Max / Spawn', field: 'spawnBatchMax', min: 1, max: 12, step: 1, value: c.spawnBatchMax ?? 2, format: (v) => `${Math.round(v)}` });
      addSlider({ label: 'Spawn Gap', field: 'burstDelaySec', min: 0.0, max: 15.0, step: 0.1, value: c.burstDelaySec ?? 3.5, format: (v) => `${v.toFixed(1)}s` });
      addSlider({ label: 'Leash', field: 'leashMult', min: 1.0, max: 3.0, step: 0.05, value: c.leashMult, format: (v) => `${v.toFixed(2)}×` });
      addSlider({ label: 'Respawn', field: 'respawnSec', min: 0.0, max: 5.0, step: 0.1, value: c.respawnSec ?? 2.5, format: (v) => `${v.toFixed(1)}s` });

      addSection('ENEMY ATTRIBUTES');
      addSlider({ label: 'HP Mult', field: 'hpMult', min: 0.3, max: 3.0, step: 0.05, value: c.stats.hpMult, format: (v) => `${v.toFixed(2)}×`, isStat: true });
      addSlider({ label: 'Speed Mult', field: 'speedMult', min: 0.4, max: 2.2, step: 0.05, value: c.stats.speedMult, format: (v) => `${v.toFixed(2)}×`, isStat: true });
      addSlider({ label: 'Dmg Mult', field: 'damageMult', min: 0.3, max: 3.0, step: 0.05, value: c.stats.damageMult, format: (v) => `${v.toFixed(2)}×`, isStat: true });
      addSlider({ label: 'Aggro', field: 'aggroRange', min: 18, max: 95, step: 2, value: c.stats.aggroRange, format: (v) => `${Math.round(v)}m`, isStat: true });
      addSlider({ label: 'Time Bonus', field: 'timeRewardBonus', min: 0, max: 20, step: 1, value: c.stats.timeRewardBonus, format: (v) => `+${Math.round(v)}s`, isStat: true });
      addSlider({ label: 'Gem Mult', field: 'gemMult', min: 0, max: 2.5, step: 0.1, value: c.stats.gemMult ?? 1.0, format: (v) => `${v.toFixed(1)}×`, isStat: true });
    } else if (c.enemyType === 'mortarFort') {
      addSection('FORT ATTRIBUTES');
      addSlider({ label: 'HP Mult', field: 'hpMult', min: 0.3, max: 3.0, step: 0.05, value: c.stats.hpMult, format: (v) => `${v.toFixed(2)}×`, isStat: true });
      addSlider({ label: 'Fire Range', field: 'aggroRange', min: 24, max: 95, step: 2, value: c.stats.aggroRange, format: (v) => `${Math.round(v)}m`, isStat: true });
    } else if (c.enemyType === 'spikeWall') {
      if (!c.spikeConfig) {
        c.spikeConfig = { rotateMode: 'switch', spikeScale: 1.0, minDistMult: 1.15, rotateSpeed: 1.0, intervalSec: 3.5, intervalAngleDeg: 90 };
      }
      const sc = c.spikeConfig;
      addSection('SPIKE WALL SETTINGS');

      const modeRow = document.createElement('label');
      modeRow.className = 'sm-row';
      const modeLbl = document.createElement('span');
      modeLbl.textContent = 'Type';
      const modeSel = document.createElement('select');
      modeSel.className = 'sm-select';
      for (const [val, text] of [
        ['switch', 'Switch (Broadside)'],
        ['interval', 'Interval Rotate'],
        ['constant', 'Constant Rotate'],
      ]) {
        const o = document.createElement('option');
        o.value = val;
        o.textContent = text;
        if (sc.rotateMode === val) o.selected = true;
        modeSel.appendChild(o);
      }
      modeSel.addEventListener('change', () => {
        const snap = this._captureSnapshot();
        for (const item of selectedList) {
          if (!item.spikeConfig) {
            item.spikeConfig = { rotateMode: 'switch', spikeScale: 1.0, minDistMult: 1.15, rotateSpeed: 1.0, intervalSec: 3.5, intervalAngleDeg: 90 };
          }
          item.spikeConfig.rotateMode = modeSel.value;
        }
        if (selectedList[0]?.spikeConfig) {
          this._lastSpikeConfig = { ...selectedList[0].spikeConfig };
        }
        this.spawnField.saveToStorage();
        this._pushUndo(snap);
        this.onMutate?.();
        this.refresh();
      });
      modeRow.append(modeLbl, modeSel);
      this.inspector.appendChild(modeRow);

      const addSpikeSlider = ({ label, field, min, max, step, value, format }) => {
        const row = document.createElement('label');
        row.className = 'sm-row';
        const span = document.createElement('span');
        span.textContent = label;
        const input = document.createElement('input');
        input.type = 'range';
        input.min = String(min);
        input.max = String(max);
        input.step = String(step);
        input.value = String(value);
        const valEl = document.createElement('span');
        valEl.className = 'sm-val';
        valEl.dataset.spikeVal = field;
        valEl.textContent = format(value);
        input.addEventListener('pointerdown', () => {
          this._sliderSnapshot = this._captureSnapshot();
        });
        input.addEventListener('input', () => {
          const v = parseFloat(input.value);
          for (const item of selectedList) {
            if (!item.spikeConfig) {
              item.spikeConfig = { rotateMode: 'switch', spikeScale: 1.0, minDistMult: 1.15, rotateSpeed: 1.0, intervalSec: 3.5, intervalAngleDeg: 90 };
            }
            item.spikeConfig[field] = v;
            this.onSpikeClusterLive?.(item);
          }
          if (selectedList[0]?.spikeConfig) {
            this._lastSpikeConfig = { ...selectedList[0].spikeConfig };
          }
          valEl.textContent = format(v);
          if (field === 'spikeScale') {
            const minDistValEl = this.inspector.querySelector('[data-spike-val="minDistMult"]');
            if (minDistValEl) {
              const md = Number(sc.minDistMult ?? 1.15);
              minDistValEl.textContent = `${md.toFixed(2)}× (${Math.round(18.5 * v * md)}m)`;
            }
          }
        });
        input.addEventListener('change', () => {
          if (this._sliderSnapshot) {
            this._pushUndo(this._sliderSnapshot);
            this._sliderSnapshot = null;
          }
          this.spawnField.saveToStorage();
        });
        row.append(span, input, valEl);
        this.inspector.appendChild(row);
      };

      addSpikeSlider({ label: 'Spike Scale', field: 'spikeScale', min: 0.4, max: 2.2, step: 0.1, value: sc.spikeScale, format: (v) => `${v.toFixed(1)}×` });
      addSpikeSlider({ label: 'Min Distance', field: 'minDistMult', min: 0.8, max: 2.5, step: 0.05, value: sc.minDistMult ?? 1.15, format: (v) => `${v.toFixed(2)}× (${Math.round(18.5 * (sc.spikeScale ?? 1.0) * v)}m)` });
      addSpikeSlider({ label: 'Rot Speed', field: 'rotateSpeed', min: 0.2, max: 4.0, step: 0.1, value: sc.rotateSpeed, format: (v) => `${v.toFixed(1)}` });
      if (sc.rotateMode === 'interval') {
        addSpikeSlider({ label: 'Interval', field: 'intervalSec', min: 0.5, max: 15.0, step: 0.5, value: sc.intervalSec, format: (v) => `${v.toFixed(1)}s` });
      }
      if (sc.rotateMode === 'interval' || sc.rotateMode === 'switch') {
        addSpikeSlider({ label: 'Rot Angle', field: 'intervalAngleDeg', min: 15, max: 180, step: 15, value: sc.intervalAngleDeg, format: (v) => `${Math.round(v)}°` });
      }
      addSlider({ label: 'Gem Mult', field: 'gemMult', min: 0, max: 2.5, step: 0.1, value: c.stats?.gemMult ?? 1.0, format: (v) => `${v.toFixed(1)}×`, isStat: true });
    }

    if (c.enemyType === 'volcano') {
      if (!c.volcanoConfig) {
        c.volcanoConfig = { scale: 1.0, minDistMult: 1.5, stoneCountMin: 3, stoneCountMax: 7, eruptInterval: 6.5, maxRange: 46 };
      }
      const vc = c.volcanoConfig;
      if (vc.stoneCountMin == null) vc.stoneCountMin = Math.max(2, (vc.stoneCount ?? 5) - 1);
      if (vc.stoneCountMax == null) vc.stoneCountMax = Math.min(12, (vc.stoneCount ?? 5) + 2);
      addSection('VOLCANO SETTINGS');
      const addVolcSlider = ({ label, field, min, max, step, value, format }) => {
        const row = document.createElement('label');
        row.className = 'sm-row';
        const lbl = document.createElement('span');
        lbl.textContent = label;
        const input = document.createElement('input');
        input.type = 'range';
        input.min = String(min);
        input.max = String(max);
        input.step = String(step);
        input.value = String(value);
        const valEl = document.createElement('span');
        valEl.className = 'sm-val';
        valEl.dataset.volcVal = field;
        valEl.textContent = format(Number(value));
        input.addEventListener('pointerdown', () => {
          this._sliderSnapshot = this._captureSnapshot();
        });
        input.addEventListener('input', () => {
          const v = Number(input.value);
          for (const item of selectedList) {
            if (!item.volcanoConfig) item.volcanoConfig = { scale: 1.0, minDistMult: 1.5, stoneCountMin: 3, stoneCountMax: 7, eruptInterval: 6.5, maxRange: 46 };
            item.volcanoConfig[field] = v;
            this.getCrazyDelivery?.()?.obstacles?.updateVolcanoClusterLive?.(item);
          }
          valEl.textContent = format(v);
          if (field === 'scale') {
            const mdEl = this.inspector.querySelector('[data-volc-val="minDistMult"]');
            if (mdEl) {
              const md = Number(vc.minDistMult ?? 1.5);
              mdEl.textContent = `${md.toFixed(2)}× (${Math.round(14.4 * v * md)}m)`;
            }
          }
          this._updateInspectorReadoutsOnly(c);
          this.draw();
        });
        input.addEventListener('change', () => {
          this.spawnField.saveToStorage();
          if (this._sliderSnapshot) {
            this._pushUndo(this._sliderSnapshot);
            this._sliderSnapshot = null;
          }
          this.onMutate?.();
        });
        row.append(lbl, input, valEl);
        this.inspector.appendChild(row);
      };
      addVolcSlider({ label: 'Scale', field: 'scale', min: 0.6, max: 2.4, step: 0.1, value: vc.scale ?? 1.0, format: (v) => `${v.toFixed(1)}×` });
      addVolcSlider({ label: 'Min Distance', field: 'minDistMult', min: 0.8, max: 12.0, step: 0.1, value: vc.minDistMult ?? 1.5, format: (v) => `${v.toFixed(2)}× (${Math.round(14.4 * (vc.scale ?? 1.0) * v)}m)` });
      addVolcSlider({ label: 'Min Stones', field: 'stoneCountMin', min: 1, max: 12, step: 1, value: vc.stoneCountMin ?? 3, format: (v) => `${Math.round(v)}` });
      addVolcSlider({ label: 'Max Stones', field: 'stoneCountMax', min: 1, max: 12, step: 1, value: vc.stoneCountMax ?? 7, format: (v) => `${Math.round(v)}` });
      addVolcSlider({ label: 'Interval', field: 'eruptInterval', min: 2.5, max: 16.0, step: 0.5, value: vc.eruptInterval ?? 6.5, format: (v) => `${v.toFixed(1)}s` });
      addVolcSlider({ label: 'Max Range', field: 'maxRange', min: 20, max: 90, step: 2, value: vc.maxRange ?? 46, format: (v) => `${Math.round(v)}m` });
    }

    if (c.enemyType === 'octopus') {
      if (!c.octopusConfig) {
        c.octopusConfig = { minDistMult: 2.0 };
      }
      const oc = c.octopusConfig;
      addSection('OCTOPUS SETTINGS');
      const octoDiam = OCTOPUS_BASE_DIAMETER * Math.max(0.4, Math.min(4.0, Number(BASE_SHIP_STATS.octopusScale) || 1.0));
      const row = document.createElement('label');
      row.className = 'sm-row';
      row.title = 'Minimum spacing between Octopuses in this cluster (in multiples of Octopus body diameter)';
      const lbl = document.createElement('span');
      lbl.textContent = 'Min Distance';
      const input = document.createElement('input');
      input.type = 'range';
      input.min = '0.5';
      input.max = '8.0';
      input.step = '0.25';
      input.value = String(oc.minDistMult ?? 2.0);
      const valEl = document.createElement('span');
      valEl.className = 'sm-val';
      const fmtOcto = (v) => {
        const curDiam = OCTOPUS_BASE_DIAMETER * Math.max(0.4, Math.min(4.0, Number(BASE_SHIP_STATS.octopusScale) || 1.0));
        return `${v.toFixed(2)}× (${Math.round(v * curDiam)}m)`;
      };
      valEl.textContent = fmtOcto(Number(oc.minDistMult ?? 2.0));
      input.addEventListener('pointerdown', () => {
        this._sliderSnapshot = this._captureSnapshot();
      });
      input.addEventListener('input', () => {
        const v = Number(input.value);
        const obs = this._getObstacleExclusions();
        for (const item of selectedList) {
          if (!item.octopusConfig) item.octopusConfig = { minDistMult: 2.0 };
          item.octopusConfig.minDistMult = v;
          this.spawnField.rebuildClusterSlots(item, obs);
        }
        this._lastOctopusConfig = { minDistMult: v };
        valEl.textContent = fmtOcto(v);
        this.draw();
        this.onMutate?.();
      });
      input.addEventListener('change', () => {
        this.spawnField.saveToStorage();
        if (this._sliderSnapshot) {
          this._pushUndo(this._sliderSnapshot);
          this._sliderSnapshot = null;
        }
        this.onMutate?.();
        this.refresh();
      });
      row.append(lbl, input, valEl);
      this.inspector.appendChild(row);
      const unitNote = document.createElement('div');
      unitNote.className = 'sm-hint';
      unitNote.textContent = `1.0× = 1 Octopus size (${octoDiam.toFixed(1)}m at current Scale)`;
      this.inspector.appendChild(unitNote);
    }

    if (c.enemyType === 'electricEel') {
      if (!c.eelConfig) {
        c.eelConfig = { minDist: 22 };
      }
      const ec = c.eelConfig;
      addSection('ELECTRIC EEL SETTINGS');
      const row = document.createElement('label');
      row.className = 'sm-row';
      row.title = 'Minimum spacing between Electric Eels in this cluster & their crossing jump arches (meters)';
      const lbl = document.createElement('span');
      lbl.textContent = 'Min Distance';
      const input = document.createElement('input');
      input.type = 'range';
      input.min = '10';
      input.max = '55';
      input.step = '1';
      input.value = String(ec.minDist ?? 22);
      const valEl = document.createElement('span');
      valEl.className = 'sm-val';
      const fmtEel = (v) => `${Math.round(v)}m`;
      valEl.textContent = fmtEel(Number(ec.minDist ?? 22));
      input.addEventListener('pointerdown', () => {
        this._sliderSnapshot = this._captureSnapshot();
      });
      input.addEventListener('input', () => {
        const v = Math.round(Number(input.value));
        const obs = this._getObstacleExclusions();
        for (const item of selectedList) {
          if (!item.eelConfig) item.eelConfig = { minDist: 22 };
          item.eelConfig.minDist = v;
          this.spawnField.rebuildClusterSlots(item, obs);
        }
        this._lastEelConfig = { minDist: v };
        valEl.textContent = fmtEel(v);
        this.draw();
        this.onMutate?.();
      });
      input.addEventListener('change', () => {
        this.spawnField.saveToStorage();
        if (this._sliderSnapshot) {
          this._pushUndo(this._sliderSnapshot);
          this._sliderSnapshot = null;
        }
        this.onMutate?.();
        this.refresh();
      });
      row.append(lbl, input, valEl);
      this.inspector.appendChild(row);
    }
  }

  setLiveMode(enabled) {
    this.liveMode = Boolean(enabled);
    this.btnLive?.classList.toggle('active', this.liveMode);
    this.liveBar?.classList.toggle('hidden', !this.liveMode);
    if (!this.liveMode && this.pauseWhileLive) {
      this.pauseWhileLive = false;
      if (this.chkLivePause) this.chkLivePause.checked = false;
      this.onToggleLivePause?.(false);
    }
    this.onLiveModeChange?.(this.liveMode);
    if (this.liveMode) {
      this._lastOverlapKey = '';
      this.syncWithPlayerLocation();
    }
    this.refresh();
  }

  dropClusterAtShip(ahead = false) {
    const player = this.getPlayer();
    if (!player) {
      this.onToast?.('Start playing to drop clusters at your ship!', '#94a3b8');
      return null;
    }
    const board = isBoardMode();
    const R = getPlanetRadius();
    const target = player.position.clone();
    if (ahead && player.forward) {
      const spd = Math.max(8, Number(BASE_SHIP_STATS.shipSpeed || 9.6));
      const leadDist = Math.max(22, Math.min(68, spd * 2.5));
      if (board) {
        const half = getBoardHalfSize() - 10;
        target.x = Math.max(-half, Math.min(half, target.x + player.forward.x * leadDist));
        target.z = Math.max(-half, Math.min(half, target.z + player.forward.z * leadDist));
        target.y = 0;
      } else {
        target.addScaledVector(player.forward, leadDist).normalize().multiplyScalar(R);
      }
    }
    const coords = this.spawnField.worldPointToCoords(target);
    const snap = this._captureSnapshot();
    const obs = this._getObstacleExclusions();
    const def = SPAWN_ENEMY_TYPES[this.brushType] || SPAWN_ENEMY_TYPES.pirate;
    const extra =
      def.id === 'spikeWall' && this._lastSpikeConfig
        ? { spikeConfig: { ...this._lastSpikeConfig } }
        : def.id === 'octopus' && this._lastOctopusConfig
          ? { octopusConfig: { ...this._lastOctopusConfig } }
          : def.id === 'electricEel' && this._lastEelConfig
            ? { eelConfig: { ...this._lastEelConfig } }
            : {};
    const created = this.spawnField.addCluster(
      {
        enemyType: def.id,
        dir: coords.dir,
        boardFrac: coords.boardFrac,
        ...extra,
      },
      obs
    );
    this._pushUndo(snap);
    this._setSingleSelection(created.id);
    this.visibleTypes.add(def.id);
    this.onMutate?.();
    if (!def.isObstacle) {
      this.onRespawnCluster?.(created);
    }
    this.onToast?.(
      `${ahead ? '🧭 DROPPED AHEAD' : '📍 DROPPED HERE'}: ${def.icon} ${created.label}`,
      def.color
    );
    this.refresh();
    return created;
  }

  syncWithPlayerLocation() {
    if (!this.liveMode) return;
    const player = this.getPlayer();
    if (!player || !player.alive) return;
    if (this.editorMode === 'islands' && this.islandEditor && this.islandField) {
      let best = null;
      let bestD = Infinity;
      const board = isBoardMode();
      const half = getBoardHalfSize();
      for (const isl of this.islandField.islands) {
        const d = board
          ? Math.hypot((isl.boardFrac?.[0] || 0) * half - player.position.x, (isl.boardFrac?.[1] || 0) * half - player.position.z)
          : Math.acos(Math.max(-1, Math.min(1, isl.dir.dot(player.up)))) * getPlanetRadius();
        if (d < bestD) {
          bestD = d;
          best = isl;
        }
      }
      if (!this.lockSelection && best && best.id !== this.islandEditor.selectedId) {
        this.islandEditor.selectedId = best.id;
        this.islandEditor._renderList();
        this.islandEditor._renderInspector();
      }
      const key = `isl|${best?.id || ''}|${Math.round(bestD / 5)}`;
      if (key === this._lastOverlapKey || !this.liveOverlapsEl) return;
      this._lastOverlapKey = key;
      this.liveOverlapsEl.innerHTML = '';
      if (best) {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'sm-live-pill active';
        pill.style.setProperty('--sm-color', best.color || '#facc15');
        pill.textContent = `🏝️ ${best.name} (${Math.round(bestD)}m)`;
        pill.addEventListener('click', () => {
          this.islandEditor.selectedId = best.id;
          this.refresh();
        });
        this.liveOverlapsEl.appendChild(pill);
      }
      return;
    }
    const hits = this.spawnField.getClustersAtPoint(player.position);
    if (!this.lockSelection && hits.length > 0 && !hits.some((h) => h.id === this.selectedId)) {
      this._setSingleSelection(hits[0].id);
      this._renderInspector();
    }
    const key = `${this.selectedId}|${hits.map((h) => h.id).join(',')}`;
    if (key === this._lastOverlapKey || !this.liveOverlapsEl) return;
    this._lastOverlapKey = key;
    this.liveOverlapsEl.innerHTML = '';
    if (hits.length === 0) {
      const hint = document.createElement('span');
      hint.className = 'sm-live-hint';
      hint.textContent = 'Open water — sail into a zone or click 📍 Here / 🧭 Ahead';
      this.liveOverlapsEl.appendChild(hint);
      return;
    }
    for (const c of hits) {
      const def = SPAWN_ENEMY_TYPES[c.enemyType] || SPAWN_ENEMY_TYPES.pirate;
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = `sm-live-pill${c.id === this.selectedId ? ' active' : ''}`;
      pill.style.setProperty('--sm-color', def.color);
      pill.textContent = `${def.icon} ${c.label}`;
      pill.addEventListener('click', () => {
        this._setSingleSelection(c.id);
        this._lastOverlapKey = '';
        this.refresh();
      });
      this.liveOverlapsEl.appendChild(pill);
    }
  }

  setActiveTab(tabId = 'obstacles') {
    const isIsl = tabId === 'islands' && Boolean(this.islandEditor);
    this.activeCategory = isIsl ? 'islands' : tabId;
    this.editorMode = isIsl ? 'islands' : 'clusters';
    this.paletteEl?.classList.toggle('hidden', isIsl);
    this.inspector?.classList.toggle('hidden', isIsl);
    if (isIsl) {
      this.savesDrawer?.classList.add('hidden');
      this._saveDrawerOpen = false;
    } else {
      this.islandEditor?.toggleSaveDrawer(false);
    }
    this.islandEditor?.setVisible(isIsl);
    for (const [id, btn] of this.catTabBtns.entries()) {
      btn.classList.toggle('active', id === this.activeCategory);
    }
    if (this.btnPopulate) {
      this.btnPopulate.textContent = isIsl ? '🎲 +4' : '🎲 Populate';
      this.btnPopulate.title = isIsl
        ? 'Add 4 islands into the largest open ocean gaps'
        : 'Procedurally populate a challenging ocean scaled to current Ship Speed and Map Size';
    }
    if (this.btnRespawn) {
      this.btnRespawn.textContent = isIsl ? '↻ Rebuild' : '⚡ Respawn';
      this.btnRespawn.title = isIsl
        ? 'Rebuild 3D island meshes & water shore foam'
        : 'Rebuild slots & respawn nearby clusters';
    }
    if (this.btnSaveSetting) {
      this.btnSaveSetting.title = isIsl
        ? 'Save Island layout as a named file'
        : 'Save current Spawn Map as a named file';
    }
    if (this.btnLoadSetting) {
      this.btnLoadSetting.title = isIsl
        ? 'Open saved Island layouts'
        : 'Open Saved Maps manager to load/manage multiple saved files';
    }
    this._lastOverlapKey = '';
    this.refresh();
  }

  setEditorMode(mode = 'clusters') {
    if (mode === 'islands') {
      this.setActiveTab('islands');
    } else {
      this.setActiveTab(this.activeCategory === 'islands' ? 'obstacles' : this.activeCategory);
    }
  }

  getSelectedRingInfo() {
    if (this.editorMode === 'islands' && this.islandEditor) {
      const isl = this.islandField?.getById(this.islandEditor.selectedId);
      if (!isl) return null;
      const pos = isBoardMode()
        ? new THREE.Vector3((isl.boardFrac?.[0] || 0) * getBoardHalfSize(), 0, (isl.boardFrac?.[1] || 0) * getBoardHalfSize())
        : isl.dir.clone().multiplyScalar(getPlanetRadius());
      const up = isBoardMode() ? new THREE.Vector3(0, 1, 0) : isl.dir.clone();
      return { pos, up, radius: isl.radius + 4, color: isl.color || '#facc15', enabled: true };
    }
    const c = this.spawnField.getClusterById(this.selectedId);
    if (!c) return null;
    const def = SPAWN_ENEMY_TYPES[c.enemyType] || SPAWN_ENEMY_TYPES.pirate;
    const pos = this.spawnField.getClusterWorldCenter(c, new THREE.Vector3());
    const up = isBoardMode() ? new THREE.Vector3(0, 1, 0) : pos.clone().normalize();
    const radius = getEffectiveClusterRadius(c, this.spawnField.defaultWorldScale);
    return { pos, up, radius, color: def.color || '#38bdf8', enabled: c.enabled !== false };
  }

  refresh() {
    this.btnSelect?.classList.toggle('active', this.toolMode === 'select');
    this.btnAdd?.classList.toggle('active', this.toolMode === 'add');
    if (this.btnView) {
      const board = isBoardMode();
      this.btnView.classList.toggle('hidden', board);
      this.btnView.textContent = this.sphereView === 'globe' ? '🌐 Globe' : '🧭 Ship';
    }
    for (const [id, pill] of this.layerPills.entries()) {
      pill.classList.toggle('active', this.visibleTypes.has(id));
    }
    const islChk = this.catTabChecks?.get('islands');
    if (islChk) islChk.checked = Boolean(this.showIslands);
    for (const [id, btn] of this.catTabBtns.entries()) {
      btn.classList.toggle('active', id === this.activeCategory);
    }
    for (const cat of SPAWN_CATEGORIES) {
      const chk = this.catTabChecks?.get(cat.id);
      if (!chk) continue;
      const catTypes = SPAWN_ENEMY_TYPE_LIST.filter((t) => t.category === cat.id);
      const visibleCount = catTypes.filter((t) => this.visibleTypes.has(t.id)).length;
      chk.checked = visibleCount > 0;
      chk.indeterminate = visibleCount > 0 && visibleCount < catTypes.length;
    }
    if (this.chkDiffCurve) {
      const info = this.getDifficultyInfo();
      this.chkDiffCurve.checked = Boolean(info.enabled);
      if (this.diffLabelSpan) {
        this.diffLabelSpan.textContent = info.enabled
          ? `Diff Curve (${info.mult.toFixed(2)}×)`
          : 'Diff Curve';
      }
    }
    this._syncUndoButtons();
    this._syncSaveLoadButtons();
    const titleEl = this.container.ownerDocument.getElementById('spawn-map-float-title');
    if (titleEl) {
      titleEl.textContent = `🗺️ MAP EDITOR (${this.getModeLabel()})`;
    }
    if (this.editorMode === 'islands' && this.islandEditor) {
      this.islandEditor._renderList();
      this.islandEditor._renderInspector();
      this.islandEditor._syncToolBtns();
      this.draw();
      return;
    }
    this._renderPalette();
    this._renderInspector();
    this.draw();
  }
}
