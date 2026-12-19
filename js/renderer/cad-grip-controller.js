import {isSpatialGripEntity} from '../../core/geometry/cad-source-plane.js';
import {captureGripDrag,resolveGripDragTarget,isCurrentGripDrag,groupCoincidentVertexGrips} from './cad-grip-drag.js';
import {cadPointerNdc} from './cad-entity-pick.js';
import {pickEventWorldPoint} from './cad-camera-fit.js';
/**
 * js/renderer/cad-grip-controller.js
 *
 * Interactive CAD Grip editing and entity manipulation controller.
 * Orchestrates GripManager, CadGripOverlay, O-Snap snapping,
 * pointer drag-stretch interaction, command execution, and undo/redo.
 */

import { GripManager } from '../../core/grips/grip-manager.js';
import { GripRole, GripState } from '../../core/grips/grip-point.js';
import { CompositeCadCommand } from '../../core/commands/cad/index.js';

export class CadGripController {
  /**
   * @param {Object} options
   * @param {HTMLElement} [options.container] Canvas DOM container
   * @param {import('./scene-renderer.js').SceneRenderer} [options.renderer]
   * @param {import('./cad-grip-overlay.js').CadGripOverlay} [options.overlay]
   * @param {import('../ui/cad/cad-document-session.js').CadDocumentSession} [options.cadSession]
   * @param {import('./cad-snap-controller.js').CadSnapController} [options.snapController]
   * @param {Function} [options.onDeselect] Callback when entity is deselected via Escape
   * @param {Function} [options.emit] Custom event emitter
   * @param {number} [options.tolerancePx=12] Pick tolerance in screen pixels
   */
  constructor({
    container = null,
    renderer = null,
    overlay = null,
    cadSession = null,
    snapController = null,
    onDeselect = null,
    shouldAllowDeselect = null,
    standaloneKeyEvents = true,
    emit = null,
    tolerancePx = 12,
  } = {}) {
    this.container = container;
    this.renderer = renderer;
    this.overlay = overlay;
    this.cadSession = cadSession;
    this.snapController = snapController;
    this.onDeselect = onDeselect;
    this.shouldAllowDeselect = shouldAllowDeselect || (() => true);
    this._standaloneKeyEvents = standaloneKeyEvents !== false;
    this.emit = emit || ((() => {}));
    this.tolerancePx = tolerancePx;

    this.gripManager = new GripManager({ pickTolerance: 10 });
    this.selectedEntity = null;
    this.selectedEntities = [];
    this.activeGrips = [];
    this.hoveredGrip = null;
    this.hotGrip = null;
    this.hotGrips = [];
    this.sharedGripGroups = new Map();
    this.dragStartPoint = null;
    this.isDragging = false;
    this._suppressClickUntil = 0;
    this._boundHandlers = null;

    if (this.container) {
      this.attachEvents(this.container);
    }
  }

  attachEvents(container) {
    if (!container || typeof window === 'undefined') return;
    this.detachEvents();
    this.container = container;

    const onPointerDown = (ev) => this.handlePointerDown(ev);
    const onPointerMove = (ev) => this.handlePointerMove(ev);
    const onPointerUp = (ev) => this.handlePointerUp(ev);
    const onKeyDown = (ev) => this.handleKeyDown(ev);
    const onCancel=ev=>{if(ev.type==='blur'||ev.pointerId===this._drag?.pointerId)this.cancelDrag();};

    container.addEventListener('pointerdown', onPointerDown);
    container.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel',onCancel);window.addEventListener('blur',onCancel);
    if (this._standaloneKeyEvents) window.addEventListener('keydown', onKeyDown);

    this._boundHandlers = { onPointerDown, onPointerMove, onPointerUp, onKeyDown,onCancel };
  }

  detachEvents() {
    this.cancelDrag();
    if (!this._boundHandlers) return;
    const { onPointerDown, onPointerMove, onPointerUp, onKeyDown,onCancel } = this._boundHandlers;
    if (this.container) {
      this.container.removeEventListener('pointerdown', onPointerDown);
      this.container.removeEventListener('pointermove', onPointerMove);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel',onCancel);window.removeEventListener('blur',onCancel);
      window.removeEventListener('keydown', onKeyDown);
    }
    this._boundHandlers = null;
  }

  calculateWorldTolerance(camera, viewportHeight = 800) {
    if (!camera) return 20;
    if (camera.isOrthographicCamera) {
      const frustumHeight = (camera.top - camera.bottom) / (camera.zoom || 1);
      return Math.max((this.tolerancePx / Math.max(viewportHeight, 1)) * frustumHeight, 0.1);
    }
    return 30;
  }

  setSelectedEntities(entities, document = null) {
    this.cancelDrag();
    const list = Array.isArray(entities) ? entities.filter(Boolean) : (entities ? [entities] : []);
    this.selectedEntities = list;
    this.selectedEntity = list[0] || null;
    this.hoveredGrip = null;
    this.hotGrip = null;
    this.hotGrips = [];
    this.sharedGripGroups.clear();
    this.isDragging = false;

    if (list.length === 0) {
      this.activeGrips = [];
      this.gripManager.clear();
      this.overlay?.clear();
      return;
    }

    const doc = document || this.cadSession?.document || null;
    this.activeGrips = this.gripManager.updateGripsForEntities(list, doc);

    this.sharedGripGroups=groupCoincidentVertexGrips(this.activeGrips);

    this._syncOverlay();
  }

  setSelectedEntity(entity, document = null) {
    this.setSelectedEntities(entity ? [entity] : [], document);
  }

  clearSelection() {
    this.setSelectedEntities([]);
  }

  findGripAt(rawPt, tolerance = null) {
    if (!this.activeGrips.length || !rawPt) return null;
    const camera = this.renderer?._camera;
    const height = this.container?.clientHeight || 800;
    const tol = tolerance ?? this.calculateWorldTolerance(camera, height);
    return this.gripManager.findGripAt(rawPt, tol);
  }

  getActiveGrips() {
    return this.activeGrips;
  }

  getHotGrip() {
    return this.hotGrip;
  }

  isInteractionActive() {
    return this.isDragging || Boolean(this.hotGrip);
  }

  _syncOverlay() {
    if (!this.overlay) return;
    const camera = this.renderer?._camera || null;
    const height = this.container?.clientHeight || 800;
    const isCadMode = this.renderer?._isCadMode ?? true;
    this.overlay.setGrips(this.activeGrips, camera, height, isCadMode);
  }

  _getNdc(ev) { return cadPointerNdc(ev,this.renderer,this.container); }
  _isSpatialGrip(grip) {
    return isSpatialGripEntity(this.cadSession?.getEntity(grip?.entityId));
  }
  _pickWorldPoint(ev, planeZ=0) {
    const anchor=this.dragStartPoint||this.hotGrip?.point||this.activeGrips[0]?.point||{x:0,y:0,z:planeZ};
    const spatial=this.hotGrips.length>0&&this.hotGrips.every(g=>this._isSpatialGrip(g));
    return pickEventWorldPoint(this.renderer,this.container,ev,anchor,spatial?'view':'plane');
  }
  _pickScreenGrip(ev) {
    const ndc=this._getNdc(ev);if(!ndc)return null;
    let best=null,distance=Infinity,depth=Infinity;
    for(const g of this.activeGrips){const p=this.renderer?.projectWorldToNdc?.(g.point.x,g.point.y,g.point.z,true);if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)||Number.isFinite(p.z)&&(p.z< -1||p.z>1))continue;const d=Math.hypot((p.x-ndc.x)*ndc.rect.width/2,(p.y-ndc.y)*ndc.rect.height/2);const z=Number.isFinite(p.z)?p.z:0;if(d<=this.tolerancePx&&(d<distance||(d===distance&&z<depth))){best=g;distance=d;depth=z;}}
    return best;
  }

  pickScreenGrip(ev){return this._pickScreenGrip(ev);}

  handlePointerDown(ev) {
    if (this.isDragging||ev.button !== 0 || ev.shiftKey || ev.altKey || !this.selectedEntities.length || this.activeGrips.length === 0) return;
    if (ev.target?.closest?.('.hud-overlay, .masterdb-popup-portal, .hifi-layer-panel, .cad-layer-panel, #hifi-cad-cmdbar, .cad-context-menu, .cad-inline-text-prompt, .cad-view-cube, [data-geometry-controls]')) return;

    if (this.shouldAllowDeselect && !this.shouldAllowDeselect()) return;
    const hitGrip = this._pickScreenGrip(ev);
    if (!hitGrip) return;

    // Activate hot grip and any co-located shared grips
    this.hotGrip = this.gripManager.activateGrip(hitGrip.id);
    const coLocated = this.sharedGripGroups.get(hitGrip.id) || [hitGrip];
    this.hotGrips = coLocated;
    for (const g of this.hotGrips) g.state = GripState.HOT;
    this.dragStartPoint = { ...hitGrip.point };
    const initial=this._pickWorldPoint(ev,this.dragStartPoint.z);
    this._drag=captureGripDrag(this.cadSession?.document,ev,this.dragStartPoint,initial);
    if(!this._drag){this.hotGrips.forEach(g=>g.state=GripState.COLD);this.gripManager.clearHotGrip();this.hotGrip=null;this.hotGrips=[];this.dragStartPoint=null;this._syncOverlay();return;}
    this._drag.controlsEnabled=this.renderer?._controls?.enabled;
    this.isDragging = true;

    // Lock camera controls during grip stretch
    if (this.renderer?._controls) {
      this.renderer._controls.enabled = false;
    }

    try {
      this.container?.setPointerCapture?.(ev.pointerId);
    } catch (_) {}

    this._syncOverlay();
    ev.preventDefault();
    ev.stopPropagation();

    this.emit('debug:trace', {
      scope: 'cad-grip',
      event: 'GRIP_HOT_ACTIVATE',
      ok: true,
      timestamp: Date.now(),
      details: { gripId: hitGrip.id, role: hitGrip.role, sharedCount: this.hotGrips.length, point: this.dragStartPoint },
    });
  }

  handlePointerMove(ev) {
    if (!this.selectedEntities.length || this.activeGrips.length === 0) return;

    const zPlane = this.hotGrip?.point?.z || this.activeGrips[0]?.point?.z || 0;
    if (!this.isDragging && this.shouldAllowDeselect && !this.shouldAllowDeselect()) return;
    if (this.isDragging && this.hotGrip) {
      if(ev.pointerId!==this._drag?.pointerId)return;
      if(!isCurrentGripDrag(this._drag,this.cadSession?.document)){this.cancelDrag();return;}
      const rawPt=resolveGripDragTarget(this._drag,ev,this._pickWorldPoint(ev,zPlane));
      if(!rawPt)return;
      // 1. Resolve O-Snap candidate if snapping enabled
      let targetPt = rawPt;
      let snapCandidate = null;

      const shiftKey = Boolean(ev?.shiftKey);
      const shouldResolve = this.snapController?.shouldResolvePoint?.(shiftKey) ?? this.snapController?.isSnapEnabled?.();
      if (shouldResolve) {
        snapCandidate = this.snapController.resolveSnap(rawPt, this.dragStartPoint, { shiftKey });
        if (snapCandidate?.point) {
          targetPt = {
            x: snapCandidate.point.x,
            y: snapCandidate.point.y,
            z: this.hotGrips.every(g=>this._isSpatialGrip(g))&&Number.isFinite(snapCandidate.point.z)?snapCandidate.point.z:this.dragStartPoint.z,
          };
          if (snapCandidate.isObjectSnap || snapCandidate.isConstrained) {
            this.renderer?.setSnapGlyph?.(snapCandidate);
          } else {
            this.renderer?.clearSnapGlyph?.();
          }
        } else {
          this.renderer?.clearSnapGlyph?.();
        }
      } else {
        this.renderer?.clearSnapGlyph?.();
      }

      this.snapController?.updateSnapbarUI?.(snapCandidate ? { ...snapCandidate, point: targetPt } : { point: targetPt });
      // 2. Update dynamic rubber-band stretch guide
      this.overlay?.setPreviewStretch(this.dragStartPoint, targetPt);

      // 3. Move all co-located hot grip points visually
      for (const g of this.hotGrips) {
        g.point = { ...targetPt };
      }
      this._syncOverlay();
      return;
    }

    // Hover hit-testing when not dragging
    const hitGrip = this._pickScreenGrip(ev);
    if (hitGrip !== this.hoveredGrip) {
      if (this.hoveredGrip && this.hoveredGrip.state === GripState.WARM) {
        this.hoveredGrip.state = GripState.COLD;
      }
      this.hoveredGrip = hitGrip;
      if (this.hoveredGrip && this.hoveredGrip.state === GripState.COLD) {
        this.hoveredGrip.state = GripState.WARM;
      }
      if (this.container) {
        this.container.style.cursor = this.hoveredGrip ? 'pointer' : '';
      }
      this._syncOverlay();
    }
  }

  consumePostDragClick() {
    if (Date.now() <= this._suppressClickUntil) {
      this._suppressClickUntil = 0;
      return true;
    }
    this._suppressClickUntil = 0;
    return false;
  }

  async handlePointerUp(ev) {
    if (!this.isDragging || !this.hotGrip || ev.pointerId!==this._drag?.pointerId) return;
    const zPlane=this.dragStartPoint?.z||0;
    const rawPt=resolveGripDragTarget(this._drag,ev,this._pickWorldPoint(ev,zPlane));
    if(!isCurrentGripDrag(this._drag,this.cadSession?.document)||!rawPt||(ev.clientX===this._drag.screen.x&&ev.clientY===this._drag.screen.y)){this.cancelDrag();this._suppressClickUntil=Date.now()+300;return;}
    let targetPt = rawPt;

    const shiftKey = Boolean(ev?.shiftKey);
    const shouldResolve = this.snapController?.shouldResolvePoint?.(shiftKey) ?? this.snapController?.isSnapEnabled?.();
    if (shouldResolve) {
      const snapCandidate = this.snapController.resolveSnap(rawPt, this.dragStartPoint, { shiftKey });
      if (snapCandidate?.point) {
        targetPt = { x: snapCandidate.point.x, y: snapCandidate.point.y, z: this.hotGrips.every(g=>this._isSpatialGrip(g))&&Number.isFinite(snapCandidate.point.z)?snapCandidate.point.z:this.dragStartPoint.z };
      }
    }

    const dx = Math.abs(targetPt.x - this.dragStartPoint.x);
    const dy = Math.abs(targetPt.y - this.dragStartPoint.y);
    const dz = Math.abs((targetPt.z || 0) - (this.dragStartPoint.z || 0));
    const moved = (dx + dy + dz) > 1e-3;
    this._suppressClickUntil = Date.now() + 300;

    if (moved && this.cadSession?.hasDocument?.()) {
      try {
        const commands = this.hotGrips.map((g) =>
          this.gripManager.createGripEditCommand(g, targetPt, this.dragStartPoint)
        );
        const cmd = commands.length === 1
          ? commands[0]
          : new CompositeCadCommand(commands, 'SHARED_VERTEX_STRETCH', `Stretch ${commands.length} connected entities`);

        const session=this.cadSession,doc=session.document,selection=session.selectionManager.getIds().slice(),renderer=this.renderer;
        const baseRevision = doc.revision;
        this.cancelDrag();
        const { renderModel, document: cadDoc, publication, changeSet, checkpointPublication } = await session.submitCommand(cmd,{documentId:doc.id,baseRevision});
        const acknowledged = renderModel?.sourceDocument;
        if (this.cadSession !== session || session.document !== cadDoc || this.renderer !== renderer
          || acknowledged?.documentId !== cadDoc?.id || acknowledged?.revision !== cadDoc?.revision) return;
        const displayed = renderer?._lastCadModel?.sourceDocument;
        // Affected IDs describe the change from this drag's base revision only.
        const affectedDimensionId = checkpointPublication === 'dimension-grip' ? changeSet?.affectedIds?.[0] : null;
        const incremental = publication === 'patch' && changeSet?.affectedIds?.length > 0
          && (affectedDimensionId || !changeSet.resources?.length) && displayed?.documentId === doc.id && displayed?.revision === baseRevision;
        renderer?.renderCadModel?.(renderModel, {
          autoFit: false,
          incremental,
          affectedSourceIds: incremental ? changeSet.affectedIds : null,
          affectedDimensionId: incremental ? affectedDimensionId : null,
          deferFrame: incremental,
        });
        if(JSON.stringify(session.selectionManager.getIds())!==JSON.stringify(selection))return;

        const updated = this.selectedEntities
          .map((e) => this.cadSession.getEntity(e.id))
          .filter(Boolean);
        const nextList = updated;
        this.setSelectedEntities(nextList, cadDoc);
        this.renderer?.highlightEntityIds?.(nextList.map((e) => e.id));
        if(incremental&&affectedDimensionId)renderer?.renderNow?.();

        this.emit('debug:trace', {
          scope: 'cad-grip',
          event: 'GRIP_EDIT_COMMIT',
          ok: true,
          timestamp: Date.now(),
          details: { entityCount: commands.length, targetPt, dx, dy },
        });
        return;
      } catch (err) {
        if (this.isDragging)return;
        if (this.dragStartPoint) {
          for (const g of this.hotGrips) g.point = { ...this.dragStartPoint };
        }
        this.gripManager.clearHotGrip();
        this._syncOverlay();
        this.emit('debug:trace', {
          scope: 'cad-grip',
          event: 'GRIP_EDIT_FAIL',
          ok: false,
          timestamp: Date.now(),
          details: { message: err?.message || String(err) },
        });
      }
    } else {
      if (this.dragStartPoint) {
        for (const g of this.hotGrips) g.point = { ...this.dragStartPoint };
      }
      this.gripManager.clearHotGrip();
      this._syncOverlay();
    }

    this._finishDrag();
  }

  _finishDrag(){
    const drag=this._drag;this._drag=null;this.isDragging=false;this.hotGrip=null;this.hotGrips=[];this.dragStartPoint=null;
    this.overlay?.clearPreviewStretch();this.renderer?.clearSnapGlyph?.();
    if(drag&&this.renderer?._controls&&!this.renderer._viewLocked&&typeof drag.controlsEnabled==='boolean')this.renderer._controls.enabled=drag.controlsEnabled;
    if(this.container){this.container.style.cursor='';try{if(drag)this.container.releasePointerCapture?.(drag.pointerId);}catch(_){}}
  }

  cancelDrag(){
    if(!this.isDragging)return false;
    for(const g of this.hotGrips){g.point={...this.dragStartPoint};g.state=GripState.COLD;}
    this.gripManager.clearHotGrip();this._finishDrag();this._syncOverlay();return true;
  }

  handleKeyDown(ev) {
    if (ev.defaultPrevented) return;

    const target = ev.target;
    const isTyping = target && /input|textarea|select/i.test(target.tagName || '');

    // 1. ESCAPE: abort drag or deselect
    if (ev.key === 'Escape') {
      if(this.cancelDrag()){ev.preventDefault();ev.stopPropagation();return;}

      if (this.activeGrips.length > 0 && this.shouldAllowDeselect()) {
        this.clearSelection();
        this.onDeselect?.();
        ev.preventDefault();
        ev.stopPropagation();
        return;
      }
    }

    if (isTyping) return;

    // 2. Ctrl+Z / Ctrl+Y Undo/Redo
    const isCtrl = ev.ctrlKey || ev.metaKey;
    if (isCtrl && !ev.altKey) {
      const key = String(ev.key || '').toLowerCase();
      if (key === 'z') {
        ev.preventDefault();
        ev.stopPropagation();
        const action = ev.shiftKey ? this.cadSession?.redo?.() : this.cadSession?.undo?.();
        if (action?.renderModel) {
          this.renderer?.renderCadModel?.(action.renderModel, { autoFit: false });
          if (this.selectedEntity) {
            const updated = this.cadSession.getEntity(this.selectedEntity.id);
            this.setSelectedEntity(updated, action.document);
          }
        }
        return;
      }
      if (key === 'y') {
        ev.preventDefault();
        ev.stopPropagation();
        const action = this.cadSession?.redo?.();
        if (action?.renderModel) {
          this.renderer?.renderCadModel?.(action.renderModel, { autoFit: false });
          if (this.selectedEntity) {
            const updated = this.cadSession.getEntity(this.selectedEntity.id);
            this.setSelectedEntity(updated, action.document);
          }
        }
      }
    }
  }

  destroy() {
    this.detachEvents();
    this.clearSelection();
    this.overlay?.destroy();
    this.gripManager.clear();
  }
}
