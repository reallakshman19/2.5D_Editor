import {submitWorkspaceCommand,finishWorkspaceAction} from './native-workspace-action.js';
/**
 * js/ui/cad/cad-layer-manager.js
 *
 * Interactive AutoCAD-style Layer Management Panel for DWG 2.5:
 * - Lists all layers from the active native CAD document (DxfDocument.tables.layers)
 * - Toggles layer visibility (on/off), freeze/thaw, and lock/unlock
 * - Instant real-time Three.js mesh visibility synchronization
 * - Color swatches derived from AutoCAD ACI color indices and TrueColor
 * - Live entity counts per layer
 * - Search filter and bulk actions (All On, Isolate, Unlock All)
 * - Lossless synchronization with DxfDocument for standard DXF export
 */

import { aciToRgb, rgbToHex } from '../../../formats/dxf/render/dxf-style-resolver.js';
import { CreateLayerCommand } from '../../../core/commands/cad/index.js';
import { DxfRenderAdapter } from '../../../formats/dxf/render/dxf-render-adapter.js';
import { collectDocumentLayerEntries } from './cad-layer-closure.js';
import { runLayerStateUpdates } from './cad-layer-quick-ops.js';

const ACI_SWATCHES = [
  [1, 'Red'], [2, 'Yellow'], [3, 'Green'], [4, 'Cyan'],
  [5, 'Blue'], [6, 'Magenta'], [7, 'White'], [8, 'Gray'],
];

export class CadLayerManager {
  /**
   * @param {Object} options
   * @param {HTMLElement} [options.container] Parent DOM container for panel injection
   * @param {import('../../renderer/scene-renderer.js').SceneRenderer} [options.renderer]
   * @param {import('./cad-document-session.js').CadDocumentSession} [options.cadSession]
   * @param {Function} [options.onLayerStateChange] Callback when layer visibility/state mutates
   */
  constructor({
    container = null,
    renderer = null,
    cadSession = null,
    onLayerStateChange = null,
  } = {}) {
    this.container = container;
    this.renderer = renderer;
    this.cadSession = cadSession;
    this.onLayerStateChange = onLayerStateChange || (() => {});

    this.panelElement = null;
    this.tableBody = null;
    this.searchQuery = '';
    this._isOpen = false;

    this._buildDom();
  }

  _buildDom() {
    if (typeof document === 'undefined') return;
    const parent = this.container || document.getElementById('hifi-viewer-stage') || document.getElementById('hifi-panel-viewer') || document.body;

    const panel = document.createElement('div');
    panel.id = 'hifi-layer-manager-panel';
    panel.className = 'hifi-layer-panel';
    panel.style.display = 'none';
    for (const evName of ['pointerdown', 'mousedown', 'pointerup', 'click', 'wheel']) {
      panel.addEventListener(evName, (e) => e.stopPropagation());
    }

    panel.innerHTML = `
      <div class="hifi-layer-header">
        <div class="hifi-layer-title">
          <span>▤</span>
          <span>Layer Manager</span>
          <span class="hifi-layer-badge" id="hifi-layer-doc-badge">No document</span>
        </div>
        <button class="hifi-layer-close-btn" id="hifi-layer-close" title="Close Layer Manager">&times;</button>
      </div>
      <div class="hifi-layer-toolbar">
        <input type="text" class="hifi-layer-search" id="hifi-layer-search" placeholder="Search layers..." />
        <div style="display:flex;gap:6px;align-items:center;">
          <input type="text" class="hifi-layer-search" id="hifi-layer-new-name" placeholder="New layer name..." style="flex:1;" />
          <select id="hifi-layer-new-color" class="hifi-layer-btn" title="Layer ACI Color" style="padding:3px 4px;">
            ${ACI_SWATCHES.map(([idx, label]) => `<option value="${idx}">${idx}: ${label}</option>`).join('')}
          </select>
          <button class="hifi-layer-btn" id="hifi-layer-btn-add" title="Create layer & set active" style="background:#0e7490;color:#fff;border-color:#0891b2;">+ Add</button>
        </div>
        <div class="hifi-layer-actions">
          <button class="hifi-layer-btn" id="hifi-layer-btn-all-on" title="Turn all layers visible">All On</button>
          <button class="hifi-layer-btn" id="hifi-layer-btn-isolate" title="Isolate active drafting layer">Isolate Active</button>
          <button class="hifi-layer-btn" id="hifi-layer-btn-unlock-all" title="Unlock all layers">Unlock All</button>
        </div>
      </div>
      <div class="hifi-layer-table-wrap">
        <table class="hifi-layer-table">
          <thead>
            <tr>
              <th title="Active Drafting Layer" style="width:24px;">Cur</th>
              <th title="Visibility (On/Off)" style="width:28px;">Vis</th>
              <th title="Freeze/Thaw" style="width:28px;">Frz</th>
              <th title="Lock/Unlock" style="width:28px;">Lck</th>
              <th title="Layer Color" style="width:28px;">Clr</th>
              <th>Name</th>
              <th title="Entities on this layer" style="text-align:right;width:40px;">Count</th>
            </tr>
          </thead>
          <tbody id="hifi-layer-tbody"></tbody>
        </table>
      </div>
      <div class="hifi-layer-footer">
        <span id="hifi-layer-count-summary">0 layers</span>
        <span id="hifi-layer-visible-summary">0 visible</span>
      </div>
    `;

    parent.appendChild(panel);
    this.panelElement = panel;
    this.tableBody = panel.querySelector('#hifi-layer-tbody');

    // Attach DOM event listeners
    panel.querySelector('#hifi-layer-close')?.addEventListener('click', () => {
      this.close();
      this.onLayerStateChange({ type: 'panel-close' });
    });
    panel.querySelector('#hifi-layer-search')?.addEventListener('input', (e) => {
      this.searchQuery = e.target.value.trim().toLowerCase();
      this.refresh();
    });
    panel.querySelector('#hifi-layer-btn-all-on')?.addEventListener('click', () => this.turnAllOn());
    panel.querySelector('#hifi-layer-btn-isolate')?.addEventListener('click', () => this.isolateActiveLayer());
    panel.querySelector('#hifi-layer-btn-unlock-all')?.addEventListener('click', () => this.unlockAll());
    const nameInput = panel.querySelector('#hifi-layer-new-name');
    const colorSel = panel.querySelector('#hifi-layer-new-color');
    const submitAdd = () => {
      const name = String(nameInput?.value || '').trim();
      if (!name) return;
      const created=this.createLayer(name,Number(colorSel?.value||7));
      return finishWorkspaceAction(created,layer=>{if(layer&&nameInput&&nameInput.value.trim()===name)nameInput.value='';});
    };
    panel.querySelector('#hifi-layer-btn-add')?.addEventListener('click', submitAdd);
    nameInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submitAdd(); } });
    panel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this._isOpen) {
        e.preventDefault();
        e.stopPropagation();
        this.close();
        this.onLayerStateChange({ type: 'panel-close' });
      }
    });
  }

  setSession(cadSession) {
    this.cadSession = cadSession;
    this.refresh();
  }

  setRenderer(renderer) {
    this.renderer = renderer;
  }

  isOpen() {
    return this._isOpen;
  }

  open() {
    this._isOpen = true;
    if (this.panelElement) {
      this.panelElement.style.display = 'flex';
    }
    this.refresh();
  }

  close() {
    this._isOpen = false;
    if (this.panelElement) {
      this.panelElement.style.display = 'none';
    }
  }

  toggle(forceOpen = null) {
    const next = forceOpen == null ? !this._isOpen : Boolean(forceOpen);
    if (next) this.open();
    else this.close();
    return this._isOpen;
  }

  getLayers() {
    const doc = this.cadSession?.document;
    return collectDocumentLayerEntries(doc);
  }

  getActiveLayerName() {
    return this.cadSession?.activeLayer || '0';
  }

  setActiveLayer(layerName) {
    if (!this.cadSession) return;
    const clean = String(layerName || '0');
    if (typeof this.cadSession.setActiveLayer === 'function') this.cadSession.setActiveLayer(clean);
    else this.cadSession.activeLayer = clean;
    this.refresh();
    this.onLayerStateChange({ type: 'active', layer: clean });
  }

  createLayer(name, colorIndex = 7) {
    if (!this.cadSession?.hasDocument?.()) return null;
    const cleanName = String(name || '').trim();
    if (!cleanName) return null;
    const cmd = new CreateLayerCommand({ name: cleanName, colorIndex: Number(colorIndex) || 7 });
    const session=this.cadSession,doc=session.document;
    return this._afterLayerMutation(doc,submitWorkspaceCommand(session,cmd),()=>{const layer=session.document.getLayer(cleanName);if(layer){this.setActiveLayer(layer.name);this.onLayerStateChange({type:'create',layer:layer.name});}return layer;});
  }

  _syncLayerRenderer(updates = [], syncAll = false) {
    if (syncAll) {
      for (const layer of this.getLayers()) this._syncMeshVisibility(layer.name, true);
    } else {
      for (const u of updates) {
        if (u?.visible !== undefined) this._syncMeshVisibility(u.layerName, u.visible);
        else if (u?.frozen !== undefined) this._syncMeshVisibility(u.layerName, !u.frozen);
      }
    }
    const doc = this.cadSession?.document;
    if (doc && !this.cadSession.renderModel) this.cadSession.renderModel = DxfRenderAdapter.buildRenderModel(doc);
    if (this.cadSession?.renderModel) this.renderer?.renderCadModel?.(this.cadSession.renderModel, { autoFit: false });
  }

  _afterLayerMutation(doc,result,finish){
    const session=this.cadSession;
    return finishWorkspaceAction(result,()=>{if(this.cadSession!==session||session.document?.id!==doc.id)return null;return finish();},error=>{this.onLayerStateChange({type:'error',message:error.message});return null;});
  }
  _applyLayerUpdates(updates,description,event){
    const session=this.cadSession,doc=session?.document;if(!doc)return null;
    return this._afterLayerMutation(doc,runLayerStateUpdates(doc,session,updates,description),()=>{
      // Use committed state for visibility, including combined frozen/off flags.
      this._syncLayerRenderer(updates.map(u=>({layerName:u.layerName,visible:session.document.getLayer(u.layerName)?.isVisible()??true})));
      this.refresh();session._notify?.('layer-state');this.onLayerStateChange(event);return true;
    });
  }
  cycleLayerColor(layerName){
    const doc=this.cadSession?.document;if(!doc)return;
    const existing=doc.getLayer(layerName),curIdx=existing?.colorIndex||7,idx=ACI_SWATCHES.findIndex(([c])=>c===Math.abs(curIdx)),nextColor=ACI_SWATCHES[(idx+1)%ACI_SWATCHES.length][0],name=existing?.name||layerName;
    return this._applyLayerUpdates([{layerName:name,colorIndex:nextColor,trueColor:null}],`Set layer ${name} color`,{type:'color',layer:name,colorIndex:nextColor});
  }
  setLayerVisibility(layerName,visible){
    const doc=this.cadSession?.document;if(!doc)return;
    const name=String(layerName),next=Boolean(visible),before=doc.getLayer(name),updates=(!before?.off)!==next?[{layerName:name,visible:next}]:[];
    return this._applyLayerUpdates(updates,`${next?'Show':'Hide'} layer ${name}`,{type:'visibility',layer:name,visible:next&&!before?.frozen});
  }
  setLayerFrozen(layerName,frozen){
    const doc=this.cadSession?.document;if(!doc)return;
    const name=String(layerName),next=Boolean(frozen),updates=Boolean(doc.getLayer(name)?.frozen)!==next?[{layerName:name,frozen:next}]:[];
    return this._applyLayerUpdates(updates,`${next?'Freeze':'Thaw'} layer ${name}`,{type:'frozen',layer:name,frozen:next});
  }
  setLayerLocked(layerName,locked){
    const doc=this.cadSession?.document;if(!doc)return;
    const name=String(layerName),next=Boolean(locked),updates=Boolean(doc.getLayer(name)?.locked)!==next?[{layerName:name,locked:next}]:[];
    return this._applyLayerUpdates(updates,`${next?'Lock':'Unlock'} layer ${name}`,{type:'locked',layer:name,locked:next});
  }
  turnAllOn(){return this._applyLayerUpdates(this.getLayers().filter(l=>l.off||l.frozen).map(l=>({layerName:l.name,visible:true,frozen:false})),'Turn all layers on',{type:'all-on'});}
  isolateActiveLayer(){return this.isolateLayer(this.getActiveLayerName());}
  isolateLayer(targetLayerName){
    const target=String(targetLayerName||'0').trim().toUpperCase(),updates=[];
    for(const layer of this.getLayers()){
      const visible=String(layer.name).trim().toUpperCase()===target;
      if((!layer.off)!==visible||(visible&&layer.frozen))updates.push({layerName:layer.name,visible,...(visible&&layer.frozen?{frozen:false}:{})});
    }
    return this._applyLayerUpdates(updates,`Isolate layer ${targetLayerName}`,{type:'isolate',layer:targetLayerName});
  }
  unlockAll(){return this._applyLayerUpdates(this.getLayers().filter(l=>l.locked).map(l=>({layerName:l.name,locked:false})),'Unlock all layers',{type:'unlock-all'});}

  _syncMeshVisibility(layerName, isVisible) {
    if (!this.renderer) return;
    const targetKey = String(layerName || '').trim().toUpperCase();
    const group = this.renderer._meshGroup || this.renderer.scene;
    if (!group || typeof group.traverse !== 'function') return;

    group.traverse((node) => {
      if (node.userData?.layer) {
        const meshLayer = String(node.userData.layer).trim().toUpperCase();
        if (meshLayer === targetKey) {
          node.visible = Boolean(isVisible);
        }
      }
    });
  }

  // Hidden tables need not enumerate the drawing on each command. open()
  // always reads the current authoritative document and refreshes counts.
  refreshIfOpen() { if (this._isOpen) this.refresh(); }

  refresh() {
    if (!this.panelElement || !this.tableBody) return;

    const doc = this.cadSession?.document;
    const badge = this.panelElement.querySelector('#hifi-layer-doc-badge');
    if (badge) {
      badge.textContent = doc ? (this.cadSession.sourceName || 'Active DXF') : 'No document';
    }

    if (!doc) {
      this.tableBody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:#64748b;padding:24px 0;">No active CAD document</td></tr>`;
      this._updateFooter(0, 0);
      return;
    }

    const layers = this.getLayers();
    const activeLayer = this.getActiveLayerName();
    let visibleCount = 0;

    const filtered = layers.filter((l) => {
      if (!this.searchQuery) return true;
      return String(l.name || '').toLowerCase().includes(this.searchQuery);
    });

    const rowsHtml = filtered.map((layer) => {
      const isOff = Boolean(layer.off);
      const isFrozen = Boolean(layer.frozen);
      const isLocked = Boolean(layer.locked);
      const isVisible = !isOff && !isFrozen;
      if (isVisible) visibleCount++;

      const isCurrent = String(layer.name).toUpperCase() === activeLayer.toUpperCase();
      const entityCount = doc.getEntityIdsOnLayer ? doc.getEntityIdsOnLayer(layer.name).size : 0;

      // Color representation
      const rgb = layer.trueColor != null ? Number(layer.trueColor) & 0xffffff : aciToRgb(layer.colorIndex ?? 7);
      const hexColor = rgbToHex(rgb);

      const visIcon = isOff ? '⚪' : '👁';
      const frzIcon = isFrozen ? '❄' : '☼';
      const lckIcon = isLocked ? '🔒' : '🔓';

      return `
        <tr class="hifi-layer-row ${isCurrent ? 'is-active-draft' : ''}" data-layer="${escapeHtml(layer.name)}">
          <td style="text-align:center;">
            <input type="radio" name="active-layer-radio" value="${escapeHtml(layer.name)}" ${isCurrent ? 'checked' : ''} title="Set as active drafting layer" />
          </td>
          <td style="text-align:center;">
            <button class="hifi-layer-btn-icon ${isOff ? 'off' : 'active'}" data-action="toggle-vis" title="${isOff ? 'Turn layer ON' : 'Turn layer OFF'}">${visIcon}</button>
          </td>
          <td style="text-align:center;">
            <button class="hifi-layer-btn-icon ${isFrozen ? 'frozen' : 'thawed'}" data-action="toggle-frz" title="${isFrozen ? 'Thaw layer' : 'Freeze layer'}">${frzIcon}</button>
          </td>
          <td style="text-align:center;">
            <button class="hifi-layer-btn-icon ${isLocked ? 'locked' : ''}" data-action="toggle-lck" title="${isLocked ? 'Unlock layer' : 'Lock layer'}">${lckIcon}</button>
          </td>
          <td style="text-align:center;">
            <span class="hifi-layer-swatch" data-action="cycle-color" style="background-color: ${hexColor}; cursor: pointer;" title="ACI: ${layer.colorIndex} (${hexColor}) — click to cycle color"></span>
          </td>
          <td class="hifi-layer-name-cell" title="${escapeHtml(layer.name)}">${escapeHtml(layer.name)}</td>
          <td class="hifi-layer-count-cell">${entityCount}</td>
        </tr>
      `;
    }).join('');

    this.tableBody.innerHTML = rowsHtml || `<tr><td colspan="7" style="text-align:center;color:#64748b;padding:16px 0;">No matching layers</td></tr>`;

    // Bind row clicks
    this.tableBody.querySelectorAll('tr[data-layer]').forEach((row) => {
      const layerName = row.getAttribute('data-layer');

      row.querySelector('input[type="radio"]')?.addEventListener('change', () => {
        this.setActiveLayer(layerName);
      });

      row.querySelector('button[data-action="toggle-vis"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const l = doc.getLayer(layerName);
        this.setLayerVisibility(layerName, l?.off);
      });

      row.querySelector('button[data-action="toggle-frz"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const l = doc.getLayer(layerName);
        this.setLayerFrozen(layerName, !l?.frozen);
      });

      row.querySelector('button[data-action="toggle-lck"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const l = doc.getLayer(layerName);
        this.setLayerLocked(layerName, !l?.locked);
      });

      row.querySelector('[data-action="cycle-color"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cycleLayerColor(layerName);
      });
    });

    this._updateFooter(layers.length, visibleCount);
  }

  _updateFooter(totalCount, visibleCount) {
    const totalEl = this.panelElement?.querySelector('#hifi-layer-count-summary');
    const visEl = this.panelElement?.querySelector('#hifi-layer-visible-summary');
    if (totalEl) totalEl.textContent = `${totalCount} layer${totalCount === 1 ? '' : 's'}`;
    if (visEl) visEl.textContent = `${visibleCount} visible`;
  }

  destroy() {
    this.close();
    this.panelElement?.remove?.();
    this.panelElement = null;
    this.tableBody = null;
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
