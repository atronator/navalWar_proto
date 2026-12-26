import * as THREE from 'three';
import { BASE_SHIP_STATS, ISLAND_THEMES } from './config.js';
import { getBoardHalfSize, getPlanetRadius, isBoardMode, worldSurfaceDistance } from './planet.js';
import {
  ISLAND_OVERLAP_MARGIN,
  MAX_ISLANDS,
  MIN_ISLANDS,
  boardFracToDir,
  dirToBoardFrac,
} from './islandField.js';

function radToDeg(rad) {
  return Math.round(((rad % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) * (180 / Math.PI));
}

function degToRad(deg) {
  return (Number(deg) || 0) * (Math.PI / 180);
}

function dirToLatLon(dir) {
  const lat = Math.asin(Math.max(-1, Math.min(1, dir.y))) * (180 / Math.PI);
  const lon = Math.atan2(dir.x, dir.z) * (180 / Math.PI);
  return { lat: Math.round(lat), lon: Math.round(lon) };
}

function hexToRgba(hex, alpha) {
  const clean = (hex || '#facc15').replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

const CORAL_BRUSH_COLORS = ['#f45d7b', '#fb843c', '#f5be3d', '#2dd4bf', '#b36ef5', '#e84855'];

export class IslandEditorController {
  constructor({
    islandField,
    getPlayer = () => null,
    onIslandDragMove = null,
    onIslandsChanged = null,
    onMovePlayerToIsland = null,
    onCoralPaintChange = null,
    onRequestDraw = null,
    onToast = null,
  }) {
    this.islandField = islandField;
    this.getPlayer = getPlayer;
    this.onIslandDragMove = onIslandDragMove;
    this.onIslandsChanged = onIslandsChanged;
    this.onMovePlayerToIsland = onMovePlayerToIsland;
    this.onCoralPaintChange = onCoralPaintChange;
    this.onRequestDraw = onRequestDraw;
    this.onToast = onToast;

    this.selectedId = this.islandField?.islands?.[0]?.id || null;
    this.toolMode = 'select'; // 'select' | 'add'
    this.coralPaintActive = false;
    this.coralBrushMode = 'paint'; // 'paint' | 'erase'
    this.coralBrushRadius = 4.0;
    this.coralBrushScale = 1.3;
    this.coralBrushSpikiness = 1.35;
    this.coralBrushColorIdx = -1; // -1 = Mix, 0..5 = specific palette color
    this.showClustersUnderlay = true;
    this._saveDrawerOpen = false;
    this._activeSaveName = '';
    this._dragState = null;

    this.toolbarEl = null;
    this.savesDrawerEl = null;
    this.sidebarEl = null;
    this._buildDom();
  }

  _makeBtn(label, title, extraClass = '') {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `sm-tool-btn${extraClass ? ` ${extraClass}` : ''}`;
    b.textContent = label;
    b.title = title;
    return b;
  }

  _buildDom() {
    this.fileInput = document.createElement('input');
    this.fileInput.type = 'file';
    this.fileInput.accept = '.json,application/json';
    this.fileInput.style.display = 'none';

    // 1. Collapsible Named Save/Load Drawer (shared below unified toolbar)
    const drawer = document.createElement('div');
    drawer.className = 'sm-saves-drawer hidden';
    const saveRow = document.createElement('div');
    saveRow.className = 'sm-save-row';
    this.saveNameInput = document.createElement('input');
    this.saveNameInput.type = 'text';
    this.saveNameInput.className = 'sm-save-input';
    this.saveNameInput.placeholder = 'Island map name (e.g. archipelago-28)';
    const saveConfirmBtn = this._makeBtn('💾 Save As', 'Save current islands under this name (writes to disk)', 'sm-btn-save');
    const doSave = () => {
      const name = this.saveNameInput.value.trim() || `islands-${this.islandField.islands.length}`;
      if (this.islandField.saveNamedSlot(name)) {
        this._activeSaveName = name;
        this.saveNameInput.value = name;
        this._syncSaveButtons();
        this.onToast?.(`💾 SAVED ISLANDS "${name}" (${this.islandField.islands.length})`, '#fde047');
      }
    };
    saveConfirmBtn.addEventListener('click', doSave);
    this.saveNameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        doSave();
      }
    });
    const saveCloseBtn = this._makeBtn('✕', 'Close saved island layouts panel');
    saveCloseBtn.addEventListener('click', () => this.toggleSaveDrawer(false));
    saveRow.append(this.saveNameInput, saveConfirmBtn, saveCloseBtn);
    this.savesListEl = document.createElement('div');
    this.savesListEl.className = 'sm-save-list';
    drawer.append(saveRow, this.savesListEl);
    this.savesDrawerEl = drawer;

    // 2. Right Sidebar Content (shown INSIDE the shared right pane when Islands tab is active!)
    const side = document.createElement('div');
    side.className = 'sm-isl-sidebar hidden';

    const inlineBar = document.createElement('div');
    inlineBar.className = 'sm-isl-inline-actions';
    this.btnSelect = this._makeBtn('✋ Drag', 'Select & drag islands on the map');
    this.btnAddTool = this._makeBtn('＋ Add', 'Click anywhere on the map to place a new island', 'sm-btn-populate');
    this.btnAddBatch = this._makeBtn('🎲 +4', 'Add 4 islands into the largest open ocean gaps', 'sm-btn-populate');
    inlineBar.append(this.btnSelect, this.btnAddTool, this.btnAddBatch, this.fileInput);

    this.listEl = document.createElement('div');
    this.listEl.className = 'sm-isl-list';
    this.inspectorEl = document.createElement('div');
    this.inspectorEl.className = 'sm-inspector sm-isl-inspector';
    side.append(inlineBar, this.listEl, this.inspectorEl);
    this.sidebarEl = side;

    // Wire inline controls
    this.btnSelect.addEventListener('click', () => {
      this.toolMode = 'select';
      this._syncToolBtns();
    });
    this.btnAddTool.addEventListener('click', () => {
      if (this.coralPaintActive) this.setCoralPaintActive(false, { silent: true });
      this.toolMode = this.toolMode === 'add' ? 'select' : 'add';
      this._syncToolBtns();
      if (this.toolMode === 'add') {
        this.onToast?.('🏝️ Click map or 3D globe to place a new island (Shift-click for multiple)', '#4ade80');
      }
    });
    this.btnAddBatch.addEventListener('click', () => this.addBatch(4));
    this.fileInput.addEventListener('change', async () => {
      const f = this.fileInput.files?.[0];
      this.fileInput.value = '';
      if (!f) return;
      const text = await f.text();
      const res = this.islandField.importJSON(text);
      if (!res.ok) {
        this.onToast?.(`❌ ${res.error}`, '#f87171');
        return;
      }
      this._ensureValidSelection();
      this.onIslandsChanged?.('structural');
      this.refresh();
      this.onToast?.(`⬆ IMPORTED ${res.count} ISLANDS`, '#4ade80');
    });

    this.refresh();
  }

  addBatch(count = 4) {
    const added = this.islandField.addDistributedIslands(count);
    if (added.length === 0) {
      this.onToast?.(`Max ${MAX_ISLANDS} islands reached!`, '#f87171');
      return;
    }
    this.selectedId = added[0].id;
    this.onIslandsChanged?.('structural');
    this.refresh();
    this.onToast?.(`🎲 ADDED ${added.length} ISLANDS (TOTAL ${this.islandField.islands.length})`, '#4ade80');
  }

  triggerImport() {
    this.fileInput?.click();
  }

  resetDefaults() {
    this.islandField.resetToDefaults({ syncServer: true });
    this._activeSaveName = '';
    this._ensureValidSelection();
    this.onIslandsChanged?.('structural');
    this.refresh();
    this.onToast?.('⟳ DEFAULT 18 ISLANDS RESTORED', '#fde047');
  }

  getSavedSlotCount() {
    return this.islandField.listSavedSlots().length;
  }

  exportJson() {
    this._exportJson();
  }

  dropNearPlayer(ahead = false) {
    this._dropNearPlayer(ahead);
  }

  setVisible(visible) {
    this.sidebarEl?.classList.toggle('hidden', !visible);
    if (!visible) {
      this.savesDrawerEl?.classList.add('hidden');
      this._saveDrawerOpen = false;
      if (this.coralPaintActive) {
        this.setCoralPaintActive(false, { silent: true });
      }
    } else {
      this.refresh();
    }
  }

  _getIslandSurfacePos(isl) {
    if (!isl) return new THREE.Vector3();
    if (isBoardMode()) {
      const half = getBoardHalfSize();
      return new THREE.Vector3((isl.boardFrac?.[0] || 0) * half, 0, (isl.boardFrac?.[1] || 0) * half);
    }
    return isl.dir.clone().multiplyScalar(getPlanetRadius());
  }

  _moveShipToIslandIfFar(isl) {
    if (!isl) return false;
    const player = this.getPlayer?.();
    if (!player || !player.alive) return false;
    const islPos = this._getIslandSurfacePos(isl);
    const dist = worldSurfaceDistance(player.position, islPos);
    const nearThreshold = (isl.radius || 12) + 42;
    if (dist > nearThreshold) {
      this.goToSelectedIsland();
      return true;
    }
    return false;
  }

  setCoralPaintActive(active, { silent = false } = {}) {
    const next = Boolean(active);
    if (next) {
      const isl = this.islandField.getById(this.selectedId);
      if (!isl) {
        if (!silent) this.onToast?.('Select an island first!', '#94a3b8');
        return;
      }
      this.toolMode = 'select';
      this.coralPaintActive = true;
      const moved = this._moveShipToIslandIfFar(isl);
      this._syncToolBtns();
      this._renderInspector();
      this.onCoralPaintChange?.(true);
      if (!silent) {
        this.onToast?.(
          moved
            ? `🪸 CORAL BRUSH ON · SAILED TO ${isl.name.toUpperCase()} (DRAG TO PAINT)`
            : `🪸 CORAL BRUSH ON · DRAG AROUND ${isl.name.toUpperCase()} TO PAINT`,
          '#f45d7b'
        );
      }
      return;
    }
    if (!this.coralPaintActive) return;
    this.coralPaintActive = false;
    this._renderInspector();
    this.onCoralPaintChange?.(false);
    if (!silent) {
      this.onToast?.('🪸 CORAL BRUSH OFF', '#94a3b8');
    }
  }

  updateCoralCountReadout() {
    const isl = this.islandField.getById(this.selectedId);
    const count = isl?.customCorals?.length || 0;
    const el = this.inspectorEl?.querySelector('[data-coral-count]');
    if (el) el.textContent = `${count} painted`;
    this._renderList();
  }

  toggleSaveDrawer(forceState = null, focusInput = false) {
    this._saveDrawerOpen = forceState !== null ? Boolean(forceState) : !this._saveDrawerOpen;
    this.savesDrawerEl?.classList.toggle('hidden', !this._saveDrawerOpen);
    if (this._saveDrawerOpen) {
      this._syncSaveButtons();
      if (focusInput && this.saveNameInput) {
        if (!this.saveNameInput.value.trim()) {
          this.saveNameInput.value = this._activeSaveName || `islands-${this.islandField.islands.length}`;
        }
        setTimeout(() => {
          this.saveNameInput.focus();
          this.saveNameInput.select();
        }, 20);
      }
    }
  }

  _syncSaveButtons() {
    const slots = this.islandField.listSavedSlots();
    if (!this.savesListEl) return;
    this.savesListEl.innerHTML = '';
    if (slots.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'sm-save-empty';
      empty.textContent = 'No saved island maps yet. Enter a name above and click Save As.';
      this.savesListEl.appendChild(empty);
      return;
    }
    for (const slot of slots) {
      const row = document.createElement('div');
      row.className = `sm-save-item${slot.name === this._activeSaveName ? ' active' : ''}`;
      const info = document.createElement('div');
      info.className = 'sm-save-item-info';
      const title = document.createElement('div');
      title.className = 'sm-save-item-name';
      title.textContent = slot.name;
      const meta = document.createElement('div');
      meta.className = 'sm-save-item-meta';
      const scaleTag = slot.worldScale ? ` · ${Number(slot.worldScale).toFixed(1)}×` : '';
      meta.textContent = `${slot.count} islands${scaleTag}`;
      info.append(title, meta);

      const actions = document.createElement('div');
      actions.className = 'sm-save-item-actions';

      const loadBtn = this._makeBtn('Load', `Load "${slot.name}"`);
      loadBtn.classList.add('sm-btn-load');
      loadBtn.addEventListener('click', () => {
        if (this.islandField.loadNamedSlot(slot.name)) {
          this._activeSaveName = slot.name;
          this._ensureValidSelection();
          this.onIslandsChanged?.('structural');
          this.refresh();
          this.onToast?.(`📂 LOADED "${slot.name}" (${this.islandField.islands.length} ISLANDS)`, '#4ade80');
        }
      });

      const ovBtn = this._makeBtn('💾', `Overwrite "${slot.name}"`, 'sm-btn-save');
      ovBtn.addEventListener('click', () => {
        if (this.islandField.saveNamedSlot(slot.name)) {
          this._activeSaveName = slot.name;
          this._syncSaveButtons();
          this.onToast?.(`💾 UPDATED "${slot.name}"`, '#fde047');
        }
      });

      const delBtn = this._makeBtn('✕', `Delete "${slot.name}"`);
      delBtn.addEventListener('click', () => {
        this.islandField.deleteNamedSlot(slot.name);
        if (this._activeSaveName === slot.name) this._activeSaveName = '';
        this._syncSaveButtons();
      });

      actions.append(loadBtn, ovBtn, delBtn);
      row.append(info, actions);
      this.savesListEl.appendChild(row);
    }
  }

  _exportJson() {
    try {
      const json = this.islandField.exportJSON();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safe = (this._activeSaveName || `islands-${this.islandField.islands.length}`)
        .replace(/[^a-z0-9_-]+/gi, '-')
        .toLowerCase();
      a.download = `${safe}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.onToast?.(`⬇ EXPORTED ${safe}.json`, '#4ade80');
    } catch (err) {
      this.onToast?.(`❌ ${err.message}`, '#f87171');
    }
  }

  _ensureValidSelection() {
    if (!this.islandField.getById(this.selectedId)) {
      this.selectedId = this.islandField.islands[0]?.id || null;
    }
  }

  _syncToolBtns() {
    this.btnSelect?.classList.toggle('active', this.toolMode === 'select');
    this.btnAddTool?.classList.toggle('active', this.toolMode === 'add');
    if (this.btnUndo) this.btnUndo.disabled = !this.islandField.canUndo();
    if (this.btnRedo) this.btnRedo.disabled = !this.islandField.canRedo();
    if (this.btnAddBatch) this.btnAddBatch.disabled = this.islandField.islands.length >= MAX_ISLANDS;
  }

  _dropNearPlayer(ahead = false) {
    const player = this.getPlayer();
    if (!player || !player.alive) {
      const added = this.islandField.addIsland({});
      if (!added) {
        this.onToast?.(`Max ${MAX_ISLANDS} islands reached!`, '#f87171');
        return;
      }
      this.selectedId = added.id;
      this.onIslandsChanged?.('structural');
      this.refresh();
      return;
    }
    const radius = 12;
    const dist = ahead ? 48 : radius + 16;
    const fwd = player.forward ? player.forward.clone().normalize() : new THREE.Vector3(0, 0, 1);
    let dir = null;
    let boardFrac = null;
    if (isBoardMode()) {
      const half = Math.max(10, getBoardHalfSize());
      const px = player.position.x + fwd.x * dist;
      const pz = player.position.z + fwd.z * dist;
      boardFrac = [Math.max(-0.84, Math.min(0.84, px / half)), Math.max(-0.84, Math.min(0.84, pz / half))];
      dir = boardFracToDir(boardFrac[0], boardFrac[1]);
    } else {
      const R = Math.max(20, getPlanetRadius());
      const theta = dist / R;
      dir = player.up
        .clone()
        .multiplyScalar(Math.cos(theta))
        .addScaledVector(fwd, Math.sin(theta))
        .normalize();
      boardFrac = dirToBoardFrac(dir);
    }
    const added = this.islandField.addIsland({ dir, boardFrac, radius });
    if (!added) {
      this.onToast?.(`Max ${MAX_ISLANDS} islands reached!`, '#f87171');
      return;
    }
    this.selectedId = added.id;
    this.onIslandsChanged?.('structural');
    this.refresh();
    this.onToast?.(`🏝️ ADDED "${added.name}"`, added.color);
  }

  goToSelectedIsland() {
    const idx = this.islandField.getIndexById(this.selectedId);
    if (idx < 0) {
      this.onToast?.('Select an island first!', '#94a3b8');
      return;
    }
    const isl = this.islandField.islands[idx];
    this.onMovePlayerToIsland?.(isl, idx);
    this.onToast?.(`⛵ SAILING TO ${isl.name.toUpperCase()}`, isl.color);
  }

  deleteSelected() {
    if (!this.selectedId) return;
    if (this.islandField.islands.length <= MIN_ISLANDS) {
      this.onToast?.(`Need at least ${MIN_ISLANDS} islands!`, '#f87171');
      return;
    }
    const isl = this.islandField.getById(this.selectedId);
    if (this.islandField.deleteIsland(this.selectedId)) {
      this._ensureValidSelection();
      this.onIslandsChanged?.('structural');
      this.refresh();
      if (isl) this.onToast?.(`🗑 DELETED "${isl.name}"`, '#94a3b8');
    }
  }

  refresh() {
    this._ensureValidSelection();
    this._syncToolBtns();
    this._syncSaveButtons();
    this._renderList();
    this._renderInspector();
    this.onRequestDraw?.();
  }

  _renderList() {
    if (!this.listEl) return;
    const report = this.islandField.getPairwiseReport();
    this.listEl.innerHTML = '';

    const head = document.createElement('div');
    head.className = 'sm-isl-list-head';
    head.innerHTML = `<span>ISLANDS (${this.islandField.islands.length}/${MAX_ISLANDS})</span>${
      report.overlaps.length > 0
        ? `<span class="sm-isl-warn-pill">⚠ ${report.overlaps.length} overlap</span>`
        : `<span class="sm-isl-ok-pill">✓ Clear</span>`
    }`;
    this.listEl.appendChild(head);

    for (let i = 0; i < this.islandField.islands.length; i++) {
      const isl = this.islandField.islands[i];
      const isOver = report.overlappingIds.has(isl.id);
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `sm-isl-row${isl.id === this.selectedId ? ' active' : ''}${isOver ? ' overlap' : ''}`;
      const themeDef = ISLAND_THEMES[isl.theme] || ISLAND_THEMES.harbor;
      const coralCnt = isl.customCorals?.length || 0;
      row.innerHTML = `
        <span class="sm-isl-dot" style="background:${isl.color}"></span>
        <span class="sm-isl-row-name">${themeDef.icon} ${isl.name}</span>
        <span class="sm-isl-row-meta">r${Math.round(isl.radius)}${coralCnt > 0 ? ` 🪸${coralCnt}` : ''}${isl.hasLighthouse ? ' 🗼' : ''}${isOver ? ' ⚠' : ''}</span>
      `;
      row.addEventListener('click', () => {
        const changed = this.selectedId !== isl.id;
        this.selectedId = isl.id;
        if (changed && this.coralPaintActive) {
          this._moveShipToIslandIfFar(isl);
        }
        this.refresh();
      });
      row.addEventListener('dblclick', () => {
        this.selectedId = isl.id;
        this.goToSelectedIsland();
      });
      this.listEl.appendChild(row);
    }
  }

  _renderInspector() {
    if (!this.inspectorEl) return;
    const isl = this.islandField.getById(this.selectedId);
    if (!isl) {
      this.inspectorEl.innerHTML = '<div class="sm-empty">Select an island to inspect or click ＋ Add.</div>';
      return;
    }

    const report = this.islandField.getPairwiseReport();
    const nn = report.nearest.get(isl.id);
    const { lat, lon } = dirToLatLon(isl.dir);
    const fx = (isl.boardFrac?.[0] ?? 0).toFixed(2);
    const fz = (isl.boardFrac?.[1] ?? 0).toFixed(2);
    const ws = Number(BASE_SHIP_STATS.worldScale || 1.0).toFixed(2);
    const pierDeg = radToDeg(isl.pierAngle ?? 0);

    const themeOptions = Object.entries(ISLAND_THEMES)
      .map(([k, v]) => `<option value="${k}"${isl.theme === k ? ' selected' : ''}>${v.icon} ${v.label}</option>`)
      .join('');

    const nnHtml = nn
      ? `<div class="sm-isl-readout-row">Nearest: <strong>${nn.other.name}</strong></div>
         <div class="sm-isl-readout-row">Angular: <strong>${nn.angleDeg.toFixed(1)}°</strong> <em>(scale-invariant)</em></div>
         <div class="sm-isl-readout-row">Surface: <strong>${Math.round(nn.distMeters)}m</strong> @ ${ws}× globe</div>
         <div class="sm-isl-readout-row ${nn.overlaps ? 'sm-isl-bad' : 'sm-isl-good'}">
           ${nn.overlaps ? `⚠ Overlaps by ${Math.round(-nn.clearance)}m at ${ws}×` : `✅ ${Math.round(nn.clearance)}m clearance`}
         </div>`
      : '';

    this.inspectorEl.innerHTML = `
      <div class="sm-insp-section">
        <div class="sm-insp-field">
          <label>Name</label>
          <input type="text" data-isl-field="name" maxlength="28" value="${isl.name.replace(/"/g, '&quot;')}" />
        </div>
        <div class="sm-insp-row-2">
          <div class="sm-insp-field">
            <label>Theme</label>
            <select data-isl-field="theme">${themeOptions}</select>
          </div>
          <div class="sm-insp-field">
            <label>Color</label>
            <input type="color" data-isl-field="color" value="${isl.color}" />
          </div>
        </div>
        <div class="sm-insp-slider">
          <div class="sm-insp-shead"><span>Radius</span><strong data-isl-val="radius">${isl.radius.toFixed(1)}m</strong></div>
          <input type="range" data-isl-field="radius" min="6" max="26" step="0.5" value="${isl.radius}" />
        </div>
        <div class="sm-insp-slider">
          <div class="sm-insp-shead"><span>Height</span><strong data-isl-val="height">${isl.height.toFixed(1)}m</strong></div>
          <input type="range" data-isl-field="height" min="6" max="18" step="0.5" value="${isl.height}" />
        </div>
        <div class="sm-insp-slider">
          <div class="sm-insp-shead"><span>Palms</span><strong data-isl-val="palms">${isl.palms}</strong></div>
          <input type="range" data-isl-field="palms" min="0" max="12" step="1" value="${isl.palms}" />
        </div>
        <div class="sm-insp-slider">
          <div class="sm-insp-shead"><span>Pier Angle</span><strong data-isl-val="pierAngle">${pierDeg}°</strong></div>
          <input type="range" data-isl-field="pierAngle" min="0" max="355" step="5" value="${pierDeg}" />
        </div>
        <label class="sm-insp-check">
          <input type="checkbox" data-isl-field="hasLighthouse"${isl.hasLighthouse ? ' checked' : ''} />
          <span>Has Lighthouse</span>
        </label>
      </div>
      <div class="sm-isl-readout">
        <div class="sm-isl-readout-row">Sphere: <strong>${lat}°, ${lon}°</strong> · Board: <strong>(${fx}, ${fz})</strong></div>
        ${nnHtml}
      </div>
      <div class="sm-isl-actions">
        <button type="button" class="sm-tool-btn sm-btn-goto" data-isl-act="goto">⛵ Move Ship Here</button>
        <button type="button" class="sm-tool-btn sm-btn-coral${this.coralPaintActive ? ' active' : ''}" data-isl-act="paint-coral">${this.coralPaintActive ? '✓ Painting Coral' : '🪸 Paint Coral'}</button>
        <button type="button" class="sm-tool-btn" data-isl-act="dup">⧉ Duplicate</button>
        <button type="button" class="sm-tool-btn sm-btn-danger" data-isl-act="del"${this.islandField.islands.length <= MIN_ISLANDS ? ' disabled' : ''}>🗑 Delete</button>
      </div>
      ${
        this.coralPaintActive
          ? `<div class="sm-coral-brush-panel">
              <div class="sm-coral-head">
                <span>🪸 CORAL PAINT BRUSH</span>
                <strong data-coral-count>${isl.customCorals?.length || 0} painted</strong>
              </div>
              <div class="sm-coral-mode-row">
                <button type="button" class="sm-tool-btn${this.coralBrushMode === 'paint' ? ' active' : ''}" data-coral-mode="paint">🖌 Paint</button>
                <button type="button" class="sm-tool-btn${this.coralBrushMode === 'erase' ? ' active' : ''}" data-coral-mode="erase">🧹 Erase</button>
                <button type="button" class="sm-tool-btn sm-btn-danger" data-coral-act="clear">✕ Clear</button>
              </div>
              <div class="sm-insp-slider">
                <div class="sm-insp-shead"><span>Brush Size</span><strong data-coral-val="radius">${this.coralBrushRadius.toFixed(1)}m</strong></div>
                <input type="range" data-coral-slider="radius" min="1.5" max="10" step="0.5" value="${this.coralBrushRadius}" />
              </div>
              <div class="sm-insp-slider">
                <div class="sm-insp-shead"><span>Coral Scale</span><strong data-coral-val="scale">${this.coralBrushScale.toFixed(1)}×</strong></div>
                <input type="range" data-coral-slider="scale" min="0.5" max="2.5" step="0.1" value="${this.coralBrushScale}" />
              </div>
              <div class="sm-insp-slider">
                <div class="sm-insp-shead"><span>Spikiness</span><strong data-coral-val="spikiness">${this.coralBrushSpikiness.toFixed(1)}×</strong></div>
                <input type="range" data-coral-slider="spikiness" min="0.5" max="2.4" step="0.1" value="${this.coralBrushSpikiness}" />
              </div>
              <div class="sm-coral-swatches">
                <button type="button" class="sm-coral-swatch sm-coral-swatch-mix${this.coralBrushColorIdx === -1 ? ' active' : ''}" data-coral-color="-1" title="Random vivid reef colors">Mix</button>
                ${CORAL_BRUSH_COLORS.map(
                  (hex, idx) =>
                    `<button type="button" class="sm-coral-swatch${this.coralBrushColorIdx === idx ? ' active' : ''}" data-coral-color="${idx}" style="background:${hex}" title="Coral color ${idx + 1}"></button>`
                ).join('')}
              </div>
              <div class="sm-coral-hint">Left-drag: ${this.coralBrushMode === 'erase' ? 'erase' : 'paint'} · Right-drag: erase · Alt-drag: orbit · Esc: exit</div>
            </div>`
          : ''
      }
    `;

    // Wire inputs
    this.inspectorEl.querySelector('[data-isl-field="name"]')?.addEventListener('change', (e) => {
      this.islandField.updateIslandProps(isl.id, { name: e.target.value }, { pushUndo: true });
      this.onIslandsChanged?.('meta');
      this.refresh();
    });
    this.inspectorEl.querySelector('[data-isl-field="theme"]')?.addEventListener('change', (e) => {
      const theme = e.target.value;
      const color = ISLAND_THEMES[theme]?.color || isl.color;
      this.islandField.updateIslandProps(isl.id, { theme, color }, { pushUndo: true });
      this.onIslandsChanged?.('structural');
      this.refresh();
    });
    this.inspectorEl.querySelector('[data-isl-field="color"]')?.addEventListener('input', (e) => {
      this.islandField.updateIslandProps(isl.id, { color: e.target.value }, { pushUndo: false });
      this._renderList();
      this.onRequestDraw?.();
    });
    this.inspectorEl.querySelector('[data-isl-field="hasLighthouse"]')?.addEventListener('change', (e) => {
      this.islandField.updateIslandProps(isl.id, { hasLighthouse: e.target.checked }, { pushUndo: true });
      this.onIslandsChanged?.('structural');
      this.refresh();
    });

    for (const field of ['radius', 'height', 'palms', 'pierAngle']) {
      const input = this.inspectorEl.querySelector(`[data-isl-field="${field}"]`);
      const valEl = this.inspectorEl.querySelector(`[data-isl-val="${field}"]`);
      if (!input) continue;
      input.addEventListener('input', () => {
        const v = Number(input.value);
        if (valEl) {
          valEl.textContent = field === 'pierAngle' ? `${Math.round(v)}°` : field === 'palms' ? `${Math.round(v)}` : `${v.toFixed(1)}m`;
        }
        const patch = field === 'pierAngle' ? { pierAngle: degToRad(v) } : { [field]: v };
        this.islandField.updateIslandProps(isl.id, patch, { pushUndo: false });
        if (field === 'pierAngle') {
          this.onIslandDragMove?.(this.islandField.getIndexById(isl.id), isl);
        } else {
          this.onIslandsChanged?.('live');
        }
        this.onRequestDraw?.();
      });
      input.addEventListener('change', () => {
        this.islandField.pushUndoSnapshot();
        this.onIslandsChanged?.('structural');
        this.refresh();
      });
    }

    this.inspectorEl.querySelector('[data-isl-act="goto"]')?.addEventListener('click', () => this.goToSelectedIsland());
    this.inspectorEl.querySelector('[data-isl-act="paint-coral"]')?.addEventListener('click', () => {
      this.setCoralPaintActive(!this.coralPaintActive);
    });
    this.inspectorEl.querySelectorAll('[data-coral-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.coralBrushMode = btn.dataset.coralMode === 'erase' ? 'erase' : 'paint';
        this._renderInspector();
      });
    });
    this.inspectorEl.querySelector('[data-coral-act="clear"]')?.addEventListener('click', () => {
      const removed = this.islandField.clearCustomCorals(isl.id);
      if (removed > 0) {
        this.onIslandsChanged?.('live');
        this.refresh();
        this.onToast?.(`🧹 CLEARED ${removed} PAINTED CORALS ON ${isl.name.toUpperCase()}`, '#94a3b8');
      }
    });
    for (const key of ['radius', 'scale', 'spikiness']) {
      const slider = this.inspectorEl.querySelector(`[data-coral-slider="${key}"]`);
      const valEl = this.inspectorEl.querySelector(`[data-coral-val="${key}"]`);
      if (!slider) continue;
      slider.addEventListener('input', () => {
        const v = Number(slider.value);
        if (key === 'radius') {
          this.coralBrushRadius = v;
          if (valEl) valEl.textContent = `${v.toFixed(1)}m`;
        } else if (key === 'scale') {
          this.coralBrushScale = v;
          if (valEl) valEl.textContent = `${v.toFixed(1)}×`;
        } else if (key === 'spikiness') {
          this.coralBrushSpikiness = v;
          if (valEl) valEl.textContent = `${v.toFixed(1)}×`;
        }
      });
    }
    this.inspectorEl.querySelectorAll('[data-coral-color]').forEach((sw) => {
      sw.addEventListener('click', () => {
        this.coralBrushColorIdx = Number(sw.dataset.coralColor);
        this.inspectorEl.querySelectorAll('[data-coral-color]').forEach((b) => {
          b.classList.toggle('active', b === sw);
        });
      });
    });
    this.inspectorEl.querySelector('[data-isl-act="dup"]')?.addEventListener('click', () => {
      const dup = this.islandField.duplicateIsland(isl.id);
      if (!dup) {
        this.onToast?.(`Max ${MAX_ISLANDS} islands reached!`, '#f87171');
        return;
      }
      this.selectedId = dup.id;
      this.onIslandsChanged?.('structural');
      this.refresh();
      this.onToast?.(`⧉ DUPLICATED "${dup.name}"`, dup.color);
    });
    this.inspectorEl.querySelector('[data-isl-act="del"]')?.addEventListener('click', () => this.deleteSelected());
  }

  // ---- Canvas Integration (reuses SpawnMapEditor's projection frame!) ----

  _projectIsland(isl, frame, projectPosOrDir) {
    const pos = frame.kind === 'board'
      ? new THREE.Vector3((isl.boardFrac?.[0] || 0) * frame.half, 0, (isl.boardFrac?.[1] || 0) * frame.half)
      : isl.dir;
    return projectPosOrDir(pos, frame.kind !== 'board', frame);
  }

  hitTest(mx, my, frame, projectPosOrDir) {
    let best = null;
    let bestD = Infinity;
    for (let i = this.islandField.islands.length - 1; i >= 0; i--) {
      const isl = this.islandField.islands[i];
      const pt = this._projectIsland(isl, frame, projectPosOrDir);
      const r = Math.max(10, isl.radius * frame.pxPerMeter + 3);
      const d = Math.hypot(mx - pt.x, my - pt.y);
      if (d <= r && d < bestD) {
        best = isl;
        bestD = d;
      }
    }
    return best;
  }

  handlePointerDown(e, x, y, frame, projectPosOrDir, unproject, canvas) {
    if (this.toolMode === 'add') {
      const coord = unproject(x, y, frame);
      const dir = coord.dir || (coord.boardFrac ? boardFracToDir(coord.boardFrac[0], coord.boardFrac[1]) : null);
      const boardFrac = coord.boardFrac || (dir ? dirToBoardFrac(dir) : null);
      const added = this.islandField.addIsland({ dir, boardFrac });
      if (!added) {
        this.onToast?.(`Max ${MAX_ISLANDS} islands reached!`, '#f87171');
        return;
      }
      this.selectedId = added.id;
      this.toolMode = 'select';
      this.onIslandsChanged?.('structural');
      this.refresh();
      this.onToast?.(`🏝️ PLACED "${added.name}"`, added.color);
      return;
    }

    const hit = this.hitTest(x, y, frame, projectPosOrDir);
    if (hit) {
      this.selectedId = hit.id;
      this._dragState = {
        id: hit.id,
        moved: false,
        snapshot: this.islandField._snapshot(),
      };
      canvas.setPointerCapture?.(e.pointerId);
      this.refresh();
    } else {
      this.selectedId = null;
      this.refresh();
    }
  }

  handlePointerMove(x, y, frame, projectPosOrDir, unproject, canvas) {
    if (!this._dragState) {
      const hit = this.hitTest(x, y, frame, projectPosOrDir);
      canvas.style.cursor = this.toolMode === 'add' ? 'crosshair' : hit ? 'grab' : 'default';
      return;
    }
    const coord = unproject(x, y, frame);
    const idx = this.islandField.setIslandPose(this._dragState.id, {
      dir: coord.dir || null,
      boardFrac: coord.boardFrac || null,
    });
    if (idx >= 0) {
      this._dragState.moved = true;
      const isl = this.islandField.islands[idx];
      this.onIslandDragMove?.(idx, isl);
      this.onRequestDraw?.();
    }
  }

  handlePointerUp(e, canvas) {
    if (!this._dragState) return;
    const st = this._dragState;
    this._dragState = null;
    if (canvas.hasPointerCapture?.(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
    if (st.moved) {
      this.islandField.undoStack.push(st.snapshot);
      if (this.islandField.undoStack.length > this.islandField.maxUndo) {
        this.islandField.undoStack.shift();
      }
      this.islandField.redoStack.length = 0;
      this.islandField.saveToLocal();
      this.onIslandsChanged?.('move_done');
      this.refresh();
    }
  }

  handleDoubleClick(x, y, frame, projectPosOrDir) {
    const hit = this.hitTest(x, y, frame, projectPosOrDir);
    if (hit) {
      this.selectedId = hit.id;
      this.goToSelectedIsland();
    }
  }

  drawIslands(ctx, frame, projectPosOrDir) {
    const report = this.islandField.getPairwiseReport();
    const islands = this.islandField.islands;

    // 1. Draw red overlap connector lines first
    if (report.overlaps.length > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.85)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      for (const ov of report.overlaps) {
        const pa = this._projectIsland(ov.a, frame, projectPosOrDir);
        const pb = this._projectIsland(ov.b, frame, projectPosOrDir);
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 2. Draw each island with safe-zone halo, pier tick, theme color & selection highlight
    for (const isl of islands) {
      const pt = this._projectIsland(isl, frame, projectPosOrDir);
      const isSel = isl.id === this.selectedId;
      const isOver = report.overlappingIds.has(isl.id);
      const islR = Math.max(6, isl.radius * frame.pxPerMeter);
      const safeR = Math.max(9, (isl.radius + ISLAND_OVERLAP_MARGIN * 0.5) * frame.pxPerMeter);

      ctx.save();
      // Overlap warning ring
      if (isOver) {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, safeR + 4, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(239, 68, 68, 0.18)';
        ctx.fill();
        ctx.strokeStyle = '#f87171';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }

      // Safe zone halo
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, safeR, 0, Math.PI * 2);
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = isSel ? hexToRgba(isl.color, 0.85) : 'rgba(226, 241, 245, 0.25)';
      ctx.lineWidth = isSel ? 1.6 : 1;
      ctx.stroke();
      ctx.setLineDash([]);

      // Island disk
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, islR, 0, Math.PI * 2);
      ctx.fillStyle = isSel ? isl.color : '#e2d3b5';
      ctx.fill();
      ctx.strokeStyle = isSel ? '#ffffff' : isOver ? '#ef4444' : '#071b24';
      ctx.lineWidth = isSel ? 2.5 : 1.5;
      ctx.stroke();

      // Pier orientation tick
      const pa = isl.pierAngle ?? 0;
      const px = pt.x + Math.sin(pa) * (islR + 7);
      const py = pt.y + Math.cos(pa) * (islR + 7);
      ctx.beginPath();
      ctx.moveTo(pt.x + Math.sin(pa) * (islR * 0.65), pt.y + Math.cos(pa) * (islR * 0.65));
      ctx.lineTo(px, py);
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(px, py, 2.6, 0, Math.PI * 2);
      ctx.fillStyle = '#38bdf8';
      ctx.fill();

      // Painted sharp coral dots (in island-local XZ coordinates)
      if (isl.customCorals && isl.customCorals.length > 0) {
        const ppm = frame.pxPerMeter;
        for (let ci = 0; ci < isl.customCorals.length; ci++) {
          const c = isl.customCorals[ci];
          const cx = pt.x + c.x * ppm;
          const cy = pt.y + c.z * ppm;
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(1.8, Math.min(3.5, (c.scale || 1) * 1.6)), 0, Math.PI * 2);
          ctx.fillStyle = CORAL_BRUSH_COLORS[(c.colorIdx ?? 0) % CORAL_BRUSH_COLORS.length] || '#f45d7b';
          ctx.fill();
        }
      }

      // Label
      ctx.font = isSel ? 'bold 10px Consolas, monospace' : '9px Consolas, monospace';
      ctx.fillStyle = isSel ? '#fde047' : 'rgba(248, 250, 252, 0.88)';
      ctx.textAlign = 'center';
      ctx.fillText(isl.name.split(' ')[0], pt.x, pt.y - islR - 5);
      ctx.restore();
    }
  }

  getHudText() {
    const ws = Number(BASE_SHIP_STATS.worldScale || 1.0).toFixed(2);
    const report = this.islandField.getPairwiseReport();
    const topo = isBoardMode()
      ? `BOARD ${Math.round(getBoardHalfSize() * 2)}m`
      : `SPHERE R=${Math.round(getPlanetRadius())}m`;
    const sel = this.islandField.getById(this.selectedId);
    if (!sel) {
      return `ISLANDS · ${topo} (${ws}×) · ${this.islandField.islands.length}/${MAX_ISLANDS} islands · ${report.overlaps.length} overlaps`;
    }
    const nn = report.nearest.get(sel.id);
    const nnStr = nn ? ` · nearest ${nn.other.name} ${nn.angleDeg.toFixed(1)}° (${Math.round(nn.distMeters)}m)` : '';
    return `🏝️ ${sel.name} · r=${sel.radius.toFixed(1)}m · ${ws}×${nnStr}`;
  }
}
