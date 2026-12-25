import {modelPoint,sceneXYZ} from '../../core/engineering/scene-axes.js';
import {constructionPlaneForView,intersectConstructionPlane} from '../../geometry/construction-plane.js';
import {canPresentScene} from './scene-presentation-lifecycle.js';
import {publishNativeCadScene,prepareNativeCadScene,nativeCadSceneBounds} from './native-cad-scene-publication.js';
import {buildInsulationExport} from './engineering-insulation-solid.js';
import {EngineeringLabelPublication} from './engineering-label-publication.js';
import {overlapInsets,insetFit,stageOverlayRects} from './fit-insets.js';
import { publishSceneFrame } from './scene-frame-publication.js';
import {pipeBatchOptions,pipeLineOptions} from './engineering-insulation.js';
import {LiveFittingGeometry} from './live-fitting-geometry.js';
import {GlbReferenceScene} from './glb-reference-scene.js';
import {EngineeringCameraRevision} from './engineering-camera-revision.js';
import {DraftPickIndex} from './engineering-draft-pick-index.js';
import {pickSceneComponent} from './engineering-scene-picking.js';
import {EngineeringLineBatches} from './engineering-line-batches.js';
import {EngineeringPipeBatches} from './engineering-pipe-batches.js';
import {releaseFittingMeshGeometry,releaseFittingMeshMaterial} from './fitting-shape-ownership.js';
import {FittingOverview} from './engineering-fitting-overview.js';
import {ComponentRootIndex,attachComponentRoots,attachBatchLabel,detachBatchLabel,followOverlays} from './component-root-index.js';import {ShownCorners,shownParts} from '../../core/engineering/shown-corners.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { exportSceneToGLB } from '../glb/exportSceneToGLB.js';
import { buildCadScene } from './cad-scene-builder.js';
import { SceneSelectionHighlighter } from './scene-selection-highlighter.js';
import { applyHeatmap, applyCadHeatmap, clearHeatmap } from '../ui/heatmap.js';
import { applyCadMouseMapping, installViewDrag, setViewportLocked, triggerSafeBlobDownload, attachWebGLContextRecovery, setOrbitTool } from './cad-viewport-controls.js';
import { CadTextAtlas } from './cad-text-atlas.js';
import { computeSceneBoundsBox, computeSceneBoundsSphere, syncOrthoFrustum, perspectiveFitDistance, fitCameraToBox, fitDepthEnvelope, pickViewPlanePoint, pickNativeCadPlane, projectPreciseCadPoint, drainOrbitMotion, settleOrbitControlsAndResetZoom } from './cad-camera-fit.js';
import { appLogger } from '../debug/logger.js';
import { componentFromUserData } from '../../core/component-model.js';
import { capabilities } from '../capabilities/capability-registry.js';
import { SCALE as SCENE_SCALE } from '../../geometry/pipe-geometry.js';
import { CadGridBuilder } from './cad-grid-builder.js';
import { CadSnapOverlay } from './cad-snap-overlay.js';
import { buildHudPreviewObject } from './hud-preview-builder.js'; import { PresentationActivity } from './presentation-activity.js';

const PRESET_ALIASES = { ne: 'iso-ne', nw: 'iso-nw', se: 'iso-se', sw: 'iso-sw', t: 'plan', top: 'plan', f: 'front', r: 'right', l: 'left', b: 'back' };
const resolvePreset = (p) => PRESET_ALIASES[String(p || '').trim().toLowerCase()] || String(p || '').trim().toLowerCase();

export class SceneRenderer {
  constructor(container,{independent=false,presentationActive=true}={}) {
    this._independentViewport=independent;this._presentationActive=Boolean(presentationActive);this._disposed=false;this._presentationDocument=container.ownerDocument;this._activity=new PresentationActivity(container.ownerDocument?.defaultView);
    this._container = container;
    this._renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this._renderer.setClearColor(0x0f172a);
    Object.assign(this._renderer.domElement.style,{width:'100%',height:'100%'});
    this._container.appendChild(this._renderer.domElement);
    this._css2dRenderer = new CSS2DRenderer();
    this._css2dRenderer.domElement.classList.add('hifi-css2d-layer');
    Object.assign(this._css2dRenderer.domElement.style, { position: 'absolute', top: '0px', pointerEvents: 'none', isolation: 'isolate' });
    this._container.appendChild(this._css2dRenderer.domElement);

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    const aspect = width / height;
    const frustumSize = 1000;
    this._orthoCamera = new THREE.OrthographicCamera((frustumSize * aspect) / -2, (frustumSize * aspect) / 2, frustumSize / 2, frustumSize / -2, -10000, 100000);
    this._orthoCamera.position.set(1, 1, 1);
    this._perspectiveCamera = new THREE.PerspectiveCamera(45, aspect, 0.01, 100000);
    this._perspectiveCamera.position.set(1, 1, 1);
    this._camera = this._orthoCamera;
    this._orthoRadius = frustumSize / 2;

    this._controls = new OrbitControls(this._camera, this._renderer.domElement);
    Object.assign(this._controls, { enablePan: true, enableZoom: true, enableDamping: true, dampingFactor: 0.08, zoomToCursor: true });
    this._scene = new THREE.Scene();
    this._scene.add(new THREE.AmbientLight(0xffffff, 0.8));
    const dirLight = new THREE.DirectionalLight(0xffffff, 0.5);
    dirLight.position.set(1, 1, 1);
    this._scene.add(dirLight);

    this._meshGroup = new THREE.Group();
    this._labelGroup = new THREE.Group();this._labelPublication=new EngineeringLabelPublication(this._labelGroup);
    this._symbolGroup = new THREE.Group();
    this._previewGroup = new THREE.Group();
    this._previewGroup.renderOrder = 999;
    this._grid = new CadGridBuilder(THREE);
    this._snapOverlay = new CadSnapOverlay(THREE);
    this._scene.add(this._meshGroup, this._labelGroup, this._symbolGroup, this._previewGroup, this._grid.group, this._snapOverlay.group);
    this._compIndex = new Map(); this._corners=new ShownCorners(); this._componentRoots=new ComponentRootIndex();this._componentRoots.draftPick=new DraftPickIndex();this._componentRoots.overview=new FittingOverview(this._scene);this._glbReference=new GlbReferenceScene(this); this._pipeBatches=new EngineeringLineBatches(this._meshGroup,'draft2d');
    this._meshIndex = new Map();
    this._highlighter = new SceneSelectionHighlighter();
    this._hoverHighlighter = new SceneSelectionHighlighter(0x38bdf8, 0x164e63);
    this._theme = 'NavisDark';
    this._lineDiagram = false;
    this._visualProfile = 'draft2d';
    this._labelsVisible = true;
    this._spacePanning = false;
    this._viewLocked = false;
    this._lastComponents = null;
    this._lastDomain = null;
    this._animId = null;
    this._isCadMode = false;
    this._lastCadModel = null;
    this._activeHeatmapField = 'none';
    this._selectedEntityIds = [];
    this._previewOwner = 'hud';this._renderDirty=true;this._lastHudPreviewState=null;this._externalOverlays=new Set();this._cadOnlyOverlays=new Set();this._quietOverlays=new WeakSet();this._cadOverlayRoot=new THREE.Group();this._cadOverlayRoot.visible=false;this._scene.add(this._cadOverlayRoot);this._engineeringFrames=0;this._cameraRevision=new EngineeringCameraRevision();
    this._contextLost = false; this._lastViewportW = 0; this._lastViewportH = 0;
    this._cadTextAtlas = new CadTextAtlas(THREE, { maxTextureSize: this._renderer?.capabilities?.maxTextureSize || 4096 });
    this._leaveViewDrag=installViewDrag(this,THREE);this._detachContextRecovery = attachWebGLContextRecovery(this._renderer.domElement, {
      onLost: () => { this._contextLost = true; if (this._animId) { cancelAnimationFrame(this._animId); this._animId = null; } },
      onRestored: () => { this._renderDirty=true;this._contextLost = false; this._cadTextAtlas?.invalidateGpuTextures?.(); if (this._isCadMode && this._lastCadModel) this.renderCadModel(this._lastCadModel, { autoFit: false }); this._animate(); },
    });
    this._visibilityChanged=()=>{this._renderDirty=true;if(!this._canPresent()){this._stopPresentationFrame();return;}this._animate();};
    this._presentationDocument?.addEventListener('visibilitychange',this._visibilityChanged);this._leaveOverlays=followOverlays(this);
    this._applyControlsForProfile('draft2d');
    this.onResize();
    this._animate();
  }

  _disposeMaterial(mat) {
    if (!mat) return;
    if (Array.isArray(mat)) {
      mat.forEach((m) => this._disposeMaterial(m));
      return;
    }
    if (mat.map && !mat.map.userData?.sharedAtlas) mat.map.dispose?.();
    mat.alphaMap?.dispose?.();
    mat.dispose?.();
  }

  _disposeObjectTree(root) {
    root?.userData?._ownedTextAtlas?.dispose?.();
    root?.traverse?.((node) => {
      node.element?.remove?.();
      if(!releaseFittingMeshGeometry(node))node.geometry?.dispose?.();
      if(!releaseFittingMeshMaterial(node))this._disposeMaterial(node.material);
    });
  }

  setEngineeringGeometryClient(client,settings){this._engineeringSettings=settings;this._liveFittings?.dispose();this._liveFittings=client?new LiveFittingGeometry(this,client,settings):null;}

  _addComponentToScene(comp, domain) {
    const shown=this._corners.shown(comp);this._renderDirty=true;if(domain.name==='piping'&&this._pipeBatches.add(comp,shown)){this._compIndex.set(comp.id,comp);attachBatchLabel(this,comp,domain);return;}
    if(this._liveFittings?.accept(comp,domain,shown))return;
    const mesh = domain.buildMesh(shown, this._theme, { lineDiagram: this._lineDiagram, visualProfile: this._visualProfile, presentation: true });
    this._attachComponentRoots(comp,domain,mesh);
  }

  _attachComponentRoots(comp,domain,mesh){attachComponentRoots(this,comp,domain,mesh);}

  addComponent(comp, domain, autoFit = true) {
    if (!comp || !domain) return;
    try {
      this._addComponentToScene(comp, domain);
      if (autoFit) this.fitAll();
    } catch (err) {
      appLogger.error('SCENE_RENDER_FAIL', { compId: comp.id, message: err.message });
    }
  }

  addComponents(components, domain, autoFit = true) {
    for (const comp of components || []) {
      if (!comp) continue;
      try { this._addComponentToScene(comp, domain); }
      catch (err) { appLogger.error('SCENE_RENDER_FAIL', { compId: comp.id, message: err.message }); }
    }
    if (autoFit) this.fitAll();
  }

  removeComponentById(compId) { this._renderDirty=true;if(this._liveFittings?.cancel(compId)){this._compIndex.delete(compId);return 1;}if(this._pipeBatches.remove(compId)){this._compIndex.delete(compId);detachBatchLabel(this,compId);return 1;}return compId?this._componentRoots.remove(compId,this):0; }

  replaceComponent(comp, domain, autoFit = false) {
    if (!comp?.id || !domain) return false;
    if(this._pipeBatches.update(comp,this._corners.shown(comp))){this._renderDirty=true;this._compIndex.set(comp.id,comp);detachBatchLabel(this,comp.id);if(this._lastDomain)attachBatchLabel(this,comp,this._lastDomain);if(autoFit)this.fitAll();return true;}
    this.removeComponentById(comp.id);
    this.addComponent(comp, domain, false);
    if (autoFit) this.fitAll();
    return true;
  }

  get _lastComponents(){const snapshot=this._componentSnapshot;return typeof snapshot==='function'?snapshot():snapshot;}
  set _lastComponents(snapshot){this._componentSnapshot=snapshot;}
  reconcileComponents(diff = {}, domain, options = {}) {
    if (!domain) return { added: 0, updated: 0, removed: 0, changed: false };
    const removedIds = diff.removedIds || [];
    const updated = diff.updated || [];
    const added = diff.added || [], bent = this._corners.change(diff); // a corner changes how its pipes look
    let removed = 0, updatedCount = 0, addedCount = 0;
    for (const compId of removedIds) removed += this.removeComponentById(compId);
    for (const comp of updated) if (this.replaceComponent(comp, domain, false)) updatedCount += 1;
    for (const comp of added) if (comp) { this.addComponent(comp, domain, false); addedCount += 1; }for (const id of bent.gone) this.removeComponentById(id); for (const comp of bent.redraw) this.replaceComponent(comp, domain, false);
    if (typeof options.componentSnapshot==='function'||Array.isArray(options.allComponents)) {
      this._lastComponents = options.componentSnapshot||options.allComponents;
      this._lastDomain = domain;
    }
    const changed = removed > 0 || updatedCount > 0 || addedCount > 0;
    if(changed&&this._activeHeatmapField!=='none'&&this._pipeBatches.size)this._pipeBatches.setHeatmap(this._activeHeatmapField,this._lastComponents);
    if(changed&&this._selectedEntityIds?.length){const ids=new Set(this._selectedEntityIds);if([...updated,...added,...bent.redraw].some(c=>ids.has(c?.id))||removedIds.some(id=>ids.has(id))){const removedSet=new Set(removedIds);this.highlightEntityIds(this._selectedEntityIds.filter(id=>!removedSet.has(id)));}}
    if (changed && options.autoFit) this.fitAll();
    return { added: addedCount, updated: updatedCount, removed, changed };
  }

  loadComponents(components, domain, autoFit = true) {
    this._isCadMode = false;this._syncCadOverlays();
    this._lastCadModel = null;
    this._lastComponents = components;
    this._lastDomain = domain;
    this.clear({keepReference:true});this._pipeBatches=this._visualProfile==='3d'?new EngineeringPipeBatches(this._meshGroup,pipeBatchOptions(this._theme,this._engineeringSettings)):new EngineeringLineBatches(this._meshGroup,this._visualProfile,pipeLineOptions(this._theme,this._engineeringSettings));
    this._applyControlsForProfile(this._visualProfile);
    this._corners.load(components);this._glbReference.attach();this.addComponents([...components||[],...this._corners.extra()], domain, autoFit);if(this._activeHeatmapField!=='none')this._pipeBatches.setHeatmap(this._activeHeatmapField,components);
  }

  _setActiveCamera(camera) {
    if (!camera || camera === this._camera) return;
    const prev = this._camera;
    const prevPos = prev.position.clone();
    const prevQuat = prev.quaternion.clone();
    const prevTarget = this._controls.target.clone();
    this._camera = camera;
    this._camera.position.copy(prevPos);
    this._camera.quaternion.copy(prevQuat);
    this._controls.object = this._camera;
    this._controls.target.copy(prevTarget);
    this._controls.update();
  }

  _applyControlsForProfile(profileName) {
    applyCadMouseMapping(this._controls, THREE, {
      profileName,
      spacePanning: this._spacePanning,
      viewLocked: this._viewLocked, orbit: this._orbitTool,
    });
  }

  setOrbitTool(on) { setOrbitTool(this, on); }
  setSpacePanning(flag) {
    this._spacePanning = Boolean(flag);
    this._applyControlsForProfile(this._visualProfile);
  }

  setLocked(locked, setViewerStatus = null) {
    this._viewLocked = setViewportLocked(this._controls, locked, setViewerStatus);
    this._applyControlsForProfile(this._visualProfile);
    return this._viewLocked;
  }

  renderNow() {
    if (!this._canPresent()) {this._renderDirty=true;return;}
    const activation=this._activationFrame,first=activation&&activation.firstFrameMs===null,started=first?performance.now():0;publishSceneFrame(this);if(first){activation.submissionMs=performance.now()-started;activation.firstFrameMs=performance.now()-activation.started;}
  }

  _applyCameraForProfile(profileName) {
    this._setActiveCamera(profileName === '3d' ? this._perspectiveCamera : this._orthoCamera);
    this.onResize();
  }

  setLineDiagramMode(flag) {
    this.applyVisualProfile(Boolean(flag) ? 'stick' : (this._visualProfile === '3d' ? '3d' : 'draft2d'));
  }

  applyVisualProfile(profileName) {
    const next = profileName === '3d' ? '3d' : (profileName === 'stick' ? 'stick' : 'draft2d');
    const preset=this._isCadMode?null:this._activeViewPreset; if(!preset&&next==='3d'&&this._visualProfile!=='3d')this._activeViewPreset=null;
    this._visualProfile = next;
    this._lineDiagram = next === 'stick';
    this._applyCameraForProfile(next);
    this._applyControlsForProfile(next);
    if (this._lastComponents && this._lastDomain) {
      this.loadComponents(this._lastComponents, this._lastDomain,!preset);
      if(preset||next!=='3d')this.setView(preset||(this._isCadMode||!this._sceneBoundsSphere()?'plan':'front'));
      return;
    }
    if(!this._pipeBatches.size){this._pipeBatches.clear();this._pipeBatches=next==='3d'?new EngineeringPipeBatches(this._meshGroup,pipeBatchOptions(this._theme,this._engineeringSettings)):new EngineeringLineBatches(this._meshGroup,next,pipeLineOptions(this._theme,this._engineeringSettings));}
    if(preset)this.setView(preset);else this.fitAll();
    if(!preset&&next!=='3d')this.setView(this._isCadMode||!this._sceneBoundsSphere()?'plan':'front');
  }

  async loadGLB(url) {
    this._isCadMode = false;this._syncCadOverlays();
    this._applyControlsForProfile(this._visualProfile);
    return new Promise((resolve, reject) => {
      new GLTFLoader().load(url, (gltf) => {
        this.clear();
        this._lastCadModel = null;
        this._lastComponents = null;
        this._lastDomain = null;
        gltf.scene.traverse((node) => {
          if (node.isMesh && node.userData && node.userData.compId) {
            const comp = componentFromUserData(node.userData);
            this._meshIndex.set(node.uuid, comp);
            this._compIndex.set(comp.id, comp);
          }
        });
        this._meshGroup.add(gltf.scene);
        this.fitAll();
        resolve();
      }, undefined, (error) => {
        appLogger.error('GLB_LOAD_FAIL', { message: error.message });
        reject(error);
      });
    });
  }

  renderCadModel(renderModel, options = {}) {return publishNativeCadScene.call(this,renderModel,options);}
  prepareCadModel(model,options){return prepareNativeCadScene(this,model,options);}

  async loadReferenceGLB(reference,options={}){const ok=await this._glbReference.load(reference,options);if(ok){this._isCadMode=false;this._syncCadOverlays();this.fitAll();}return ok;}
  clearReferenceGLB(){this._glbReference.clear();}
  clear({keepReference=false}={}) {
    this._cadLinePages?.clear();this._cadLinePages=null;this._cadUnbatchedPrimitives=null;this._cadPlanarPages?.clear(r=>this._disposeObjectTree(r));this._cadPlanarPages=null;
    this._liveFittings?.clear();
    if(keepReference)this._glbReference.detach();else{this._glbReference.clear();this._lastComponents=null;this._lastDomain=null;this._lastCadModel=null;}
    this._renderDirty=true;this._lastHudPreviewState=null;this._pipeBatches.clear();this._hoverHighlighter?.clear();
    this._highlighter?.clear();this._labelPublication.clear(root=>this._disposeObjectTree(root));
    [this._meshGroup, this._labelGroup, this._symbolGroup, this._previewGroup].forEach((group) => {
      while (group.children.length > 0) {
        const child = group.children[0];
        group.remove(child);
        this._disposeObjectTree(child);
      }
    });
    this._compIndex.clear();this._corners.clear();
    this._meshIndex.clear();this._componentRoots.clear();
  }

  setHeatmap(field, components) {
    this._renderDirty=true;this._activeHeatmapField = field || 'none';this._pipeBatches.setHeatmap(this._activeHeatmapField,components||this._lastComponents||[]);
    if (this._activeHeatmapField === 'none') {
      clearHeatmap(this._scene);this._componentRoots.overview?.refreshColors();
      this.renderNow();
      return { mode: 'none' };
    }
    if (this._isCadMode && (!components || !components.length)) {
      if(this._cadLinePages||this._cadPlanarPages)this.renderCadModel(this._lastCadModel,{autoFit:false});
      clearHeatmap(this._meshGroup);
      const count = applyCadHeatmap(this._meshGroup, this._activeHeatmapField);
      this.renderNow();
      return { mode: 'cad', field: this._activeHeatmapField, count };
    }
    applyHeatmap(this._scene, this._activeHeatmapField, components);this._componentRoots.overview?.refreshColors();
    return { mode: 'pcf', field: this._activeHeatmapField };
  }

  setTheme(theme) {
    this._renderDirty=true;const normalizedTheme = theme === 'DrawLight' ? 'DraftLight' : (theme === 'DrawDark' ? 'DraftDark' : theme);
    this._theme = normalizedTheme;
    (this._container?.closest?.('#hifi-viewer-stage')||this._container)?.setAttribute?.('data-canvas-theme',normalizedTheme);
    const clearColors = { DraftLight: 0xe2e8f0, Blueprint: 0x1e3a8a, MonochromeTechnical: 0x171717, HighContrastReview: 0x000000 };
    this._renderer.setClearColor(clearColors[normalizedTheme] || 0x0f172a);
    if (this._isCadMode && this._lastCadModel) {
      this.renderCadModel(this._lastCadModel, { autoFit: false });
    } else if (this._lastComponents && this._lastDomain) {
      this.loadComponents(this._lastComponents, this._lastDomain, false);
    }
  }

  setLabelsVisible(visible) {
    const v = Boolean(visible);
    this._labelsVisible = v;
    this._labelGroup.visible = v;
    this._meshGroup.traverse((node) => {
      if (node.userData?.isCadLabel) node.visible = v;
    });
    this.renderNow();
  }

  _syncOrthoFrustum(radius) { syncOrthoFrustum(this, radius); }
  _perspectiveFitDistance(radius) { return perspectiveFitDistance(THREE, this, radius); }
  _sceneBoundsSphere() { this._pipeBatches.flushBounds();if(this._isCadMode&&this._cadLinePages){const box=this._sceneBoundsBox();return box?.getBoundingSphere(new THREE.Sphere())??null;}return computeSceneBoundsSphere(THREE, this._meshGroup, this._symbolGroup); }
  _fitCameraToSphere(sphere, preset = null, {empty=false} = {}) {
    const r = Math.max(sphere.radius || 1, 0.001);
    let insetShift=0;
    if (this._camera === this._orthoCamera) {const H=Math.max(this._container.clientHeight,1),aspect=Math.max(this._container.clientWidth,1)/H;
      // WT-01 E-19: fit into the band the bottom dock leaves visible.
      const fit=empty?{scale:1,shiftPx:0}:insetFit(H,overlapInsets(this._container.getBoundingClientRect(),stageOverlayRects(this._container)));
      const half=r * (preset ? 1.05 : 1.1)/Math.min(1,aspect)*fit.scale;this._syncOrthoFrustum(half);insetShift=fit.shiftPx*2*half/H;}
    const dist = this._camera === this._perspectiveCamera ? this._perspectiveFitDistance(r) : (r * 2.2);
    const dir = new THREE.Vector3(0, 0, 1);
    const pKey = preset ? resolvePreset(preset) : null;
    if (pKey) {
      this._activeViewPreset = pKey;
      const dirs = this._isCadMode
        ? { 'iso-ne': [1, 1, 1], 'iso-nw': [-1, 1, 1], 'iso-se': [1, -1, 1], 'iso-sw': [-1, -1, 1], plan: [0, 0, 1], bottom: [0, 0, -1], front: [0, -1, 0], right: [1, 0, 0], left: [-1, 0, 0], back: [0, 1, 0] }
        : { 'iso-ne': [1, 1, -1], 'iso-nw': [-1, 1, -1], 'iso-se': [1, 1, 1], 'iso-sw': [-1, 1, 1], plan: [0, 1, 0], bottom: [0, -1, 0], front: [0, 0, 1], right: [1, 0, 0], left: [-1, 0, 0], back: [0, 0, -1] }; // scene X=E, Z=S (E-05)
      dir.set(...(dirs[pKey] || (this._isCadMode ? dirs.plan : dirs.front)));
    } else {
      if (this._visualProfile === '3d') dir.set(1, 1, this._isCadMode ? 1 : -1);
      this._activeViewPreset = this._visualProfile === '3d' ? 'iso-ne' : (this._isCadMode ? 'plan' : 'front');
    }
    const activeKey=pKey||this._activeViewPreset;
    const baseUp = (!this._isCadMode && ['plan','bottom'].includes(activeKey)) ? [0, 0, -1] : [0, 1, 0];
    const upVector = (this._isCadMode && activeKey && !['plan','bottom'].includes(activeKey)) ? [0, 0, 1] : baseUp;
    drainOrbitMotion(this);
    this._camera.up.set(...upVector);
    this._controls.object.up.set(...upVector);
    // The view centre moves down by the dock's share so the model sits in the visible band.
    const viewCenter=sphere.center.clone();
    if(insetShift){const d=dir.clone().normalize(),up=new THREE.Vector3(...upVector),right=new THREE.Vector3().crossVectors(up,d).normalize(),camUp=new THREE.Vector3().crossVectors(d,right).normalize();viewCenter.addScaledVector(camUp,-insetShift);}
    this._camera.position.copy(viewCenter).add(dir.normalize().multiplyScalar(dist));
    this._camera.lookAt(viewCenter);
    Object.assign(this._camera,fitDepthEnvelope(dist,-r,r,r,this._camera===this._perspectiveCamera));
    this._camera.updateProjectionMatrix();
    this._controls.target.copy(viewCenter);
    settleOrbitControlsAndResetZoom(this);
    this.updateGrid();
    this.renderNow();
  }
  _fitSceneSphere(preset) {
    const bounds=this._sceneBoundsSphere();
    if(bounds){this._fitCameraToSphere(bounds,preset);return;}
    const radius=this._isCadMode?500:5000*SCENE_SCALE;
    this._fitCameraToSphere(new THREE.Sphere(new THREE.Vector3(),radius),preset||(this._visualProfile==='3d'?null:'plan'),{empty:true});
  }
  setView(preset) { this._fitSceneSphere(preset); }
  _sceneBoundsBox() { return (this._isCadMode&&this._cadLinePages?nativeCadSceneBounds(this):null)??computeSceneBoundsBox(THREE, this._meshGroup, this._symbolGroup); }
  fitBox(box, marginRatio = 0.04, options = {}) { fitCameraToBox(THREE, this, box, marginRatio, options); }
  pickViewPlane(ndcX, ndcY, anchor = null, options={}) { return pickViewPlanePoint(THREE, this, ndcX, ndcY, anchor,options); }
  fitAll({ preserveOrientation = false } = {}) {
    preserveOrientation ||= this._camera===this._perspectiveCamera&&Boolean(this._activeViewPreset);
    this._pipeBatches.flushBounds();
    if (preserveOrientation && this._camera && this._controls?.target) {
      const box = this._sceneBoundsBox();
      if (box) { this.fitBox(box, 0.04, { preserveOrientation: true }); this._liveFittings?.markFit(); return; }
      this._fitSceneSphere(this._activeViewPreset);
      this.updateGrid(); this._liveFittings?.markFit();
      return;
    }
    if (this._camera === this._orthoCamera) {
      const box = this._sceneBoundsBox();
      // Engineering Fit must retain the user's current plan/elevation/ISO,
      // rather than resetting to an end-on front view of the piping model.
      const preserveOrientation = !this._isCadMode && (!this._lastDomain || this._lastDomain.name === 'piping') && Boolean(this._activeViewPreset);
      if (box) { this.fitBox(box, 0.04, {preserveOrientation}); this._liveFittings?.markFit(); return; }
    }
    this._fitSceneSphere(!this._isCadMode && !this._sceneBoundsSphere() ? this._activeViewPreset : undefined); // nothing drawn yet: keep the view
    this.updateGrid();this._liveFittings?.markFit();
  }

  pick(ndcX, ndcY,options) {return pickSceneComponent(this,ndcX,ndcY,options);}

  constructionPlaneForView(){return constructionPlaneForView(this._activeViewPreset);}
  pickConstructionPlane(ndcX,ndcY,plane,offset){
    const raycaster=new THREE.Raycaster();raycaster.setFromCamera({x:ndcX,y:ndcY},this._camera);
    const w=p=>modelPoint(p,SCENE_SCALE);
    return intersectConstructionPlane(w(raycaster.ray.origin),w(raycaster.ray.direction),plane,offset);
  }
  // planeRef: elevation (mm) or model point. Side views need the point's North/East; an elevation alone gives depth 0 (WT-01).
  pickPlane(ndcX, ndcY, planeRef = 0) {
    const ref=planeRef&&typeof planeRef==='object'?planeRef:{x:0,y:0,z:planeRef};
    if(this._isCadMode)return pickNativeCadPlane(THREE,this._camera,ndcX,ndcY,Number(ref.z));
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera({ x: ndcX, y: ndcY }, this._camera);
    const hit = new THREE.Vector3();
    const camDir = new THREE.Vector3();
    this._camera.getWorldDirection(camDir);

    let planeNormal = new THREE.Vector3(0, 1, 0);

    if (Math.abs(camDir.z) > 0.7) {
      planeNormal.set(0, 0, 1);
    } else if (Math.abs(camDir.y) > 0.7) {
      planeNormal.set(0, 1, 0);
    } else if (Math.abs(camDir.x) > 0.7) {
      planeNormal.set(1, 0, 0);
    }

    const denom = raycaster.ray.direction.dot(planeNormal);
    if (Math.abs(denom) < 1e-4) {
      planeNormal.copy(camDir).negate();
    }

    const through = new THREE.Vector3(...sceneXYZ(Number(ref.x)||0,Number(ref.y)||0,Number(ref.z)||0,SCENE_SCALE));
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(planeNormal, through);
    if (!raycaster.ray.intersectPlane(plane, hit)) return null;
    if (!Number.isFinite(hit.x) || !Number.isFinite(hit.y) || !Number.isFinite(hit.z)) return null;
    if (Math.abs(hit.x) > 1e8 || Math.abs(hit.y) > 1e8 || Math.abs(hit.z) > 1e8) return null;

    return modelPoint(hit, SCENE_SCALE);
  }

  highlight(mesh) {
    if(this._cadLinePages||this._cadPlanarPages){this._renderDirty=true;this._hoverHighlighter?.clear();const id=mesh?.cadBatchEntityId||mesh?.cadPlanarEntityId;this._cadLinePages?.setHover(null);this._cadPlanarPages?.setHover(null);this._cadLinePages?.select(id?[id]:[]);this._cadPlanarPages?.select(id?[id]:[]);if(id)this._highlighter?.highlightEntityIds(this._meshGroup.getObjectByName('cad-unbatched-root'),[id]);else this._highlighter?.highlight(mesh);return;}
    this._renderDirty=true;this._hoverHighlighter?.clear();this._pipeBatches.setHover(null);this._pipeBatches.select(mesh?.engineeringInstanceId?[mesh.engineeringInstanceId]:[]);
    this._highlighter?.highlight(mesh?.engineeringInstanceId?null:mesh);
  }

  highlightEntityIds(entityIds = []) {
    this._renderDirty=true;this._hoverHighlighter?.clear();
    this._selectedEntityIds = Array.isArray(entityIds) ? [...entityIds] : [];this._cadLinePages?.setHover(null);this._cadPlanarPages?.setHover(null);
    const ids=[...this._selectedEntityIds,...this._corners.along(this._selectedEntityIds)];return this._highlightEngineeringIds(this._highlighter,ids)+this._pipeBatches.select(ids);
  }

  highlightHoverEntityId(entityId = null) {
    this._renderDirty=true;if(this._cadLinePages||this._cadPlanarPages){const id=this._cadLinePages?.selected.has(entityId)||this._cadPlanarPages?.selected.has(entityId)||this._highlighter?.hasEntityId?.(entityId)?null:entityId;return (this._cadLinePages?.setHover(id)||0)+(this._cadPlanarPages?.setHover(id)||0)+this._hoverHighlighter.highlightEntityIds(this._meshGroup.getObjectByName('cad-unbatched-root'),id?[id]:[]);}
    if (!entityId || this._highlighter?.hasEntityId?.(entityId)) {
      this._hoverHighlighter?.clear();this._pipeBatches.setHover(null);
      return 0;
    }
    return this._highlightEngineeringIds(this._hoverHighlighter,[entityId])+this._pipeBatches.setHover(entityId);
  }

  _highlightEngineeringIds(highlighter,ids){
    if(!highlighter)return 0;
    if(this._cadLinePages||this._cadPlanarPages)return (this._cadLinePages?.select(ids)||0)+(this._cadPlanarPages?.select(ids)||0)+highlighter.highlightEntityIds(this._meshGroup.getObjectByName('cad-unbatched-root'),ids);
    if(this._isCadMode||this._lastDomain?.name!=='piping')return highlighter.highlightEntityIds(this._meshGroup,ids);
    const roots=[];for(const id of ids){if(this._pipeBatches.entries.has(id))continue;const owned=this._componentRoots.roots.get(id);if(!owned)return highlighter.highlightEntityIds(this._meshGroup,ids);for(const root of owned)if(root.parent===this._meshGroup)roots.push(root);}
    return highlighter.highlightEntityIds({children:roots},ids);
  }

  projectWorldToNdc(x, y, z = 0,includeDepth=false) {
    if (!this._camera) return null;
    const point=new THREE.Vector3(x,y,z||0),v=this._isCadMode?projectPreciseCadPoint(THREE,this._camera,point):point.project(this._camera);
    return Number.isFinite(v.x)&&Number.isFinite(v.y)&&(!includeDepth||Number.isFinite(v.z))?{x:v.x,y:v.y,...(includeDepth?{z:v.z}:{})}:null;
  }

  // With components: finished solids, whatever the canvas shows. Otherwise the drawing on screen.
  async exportGLB(engineeringState=null,encode=null,{name='scene',components=null,buildMesh=null}={}) {
    let solids=null;try {components=components&&shownParts(components);
      this._liveFittings?.flushLocal();const fileName=name+'.glb',policy=this._engineeringSettings?.get(),reference=this._glbReference?.visible?this._glbReference.root:null;
      if(components?.length&&buildMesh){const {buildExportScene}=await import('../glb/engineering-export-scene.js');solids=await buildExportScene(components,buildMesh,{name});if(!solids.parts){solids.dispose();solids=null;}}
      const cadExport=(this._cadLinePages||this._cadPlanarPages)?buildCadScene(this._lastCadModel,THREE,{theme:this._theme,labelsVisible:this._labelsVisible}):null;
      const detached=cadExport?{group:cadExport,dispose:()=>this._disposeObjectTree(cadExport)}:!solids&&this._pipeBatches.size?this._pipeBatches.exportGroup():null;
      const insulation=!this._isCadMode&&policy?.exportPhysicalInsulation!==0?buildInsulationExport(components||this._lastComponents||[],policy):null;if(insulation)insulation.group.name='Insulation';
      const targets=[...(solids?[solids.root,reference]:[detached?.group||this._meshGroup,this._symbolGroup]),insulation?.group].filter(g=>g?.children?.length>0);
      const ioWarnings=solids?.boxes?.length?[solids.boxes.length+' placed object'+(solids.boxes.length===1?'':'s')+' written as a box: the GLB file is missing']:[];if(solids?.missing.length)ioWarnings.push(...[solids.missing.length+' part'+(solids.missing.length===1?'':'s')+' without a solid shape left out: '+solids.missing.slice(0,3).join(', ')]);const blob=await exportSceneToGLB(targets.length?targets:this._scene,engineeringState,{encode,compact:policy?.compactPortableProjects===1,onWarning:w=>ioWarnings.push(w)}).finally(()=>{detached?.dispose();insulation?.dispose();});
      triggerSafeBlobDownload(blob, fileName);return { ok: true, fileName, size: blob?.size || 0, parts: solids?.parts, warnings:[...(insulation?.warnings||[]),...ioWarnings] };
    } catch (err) {
      appLogger.error('GLB_EXPORT_FAIL', { message: err.message });return { ok: false, error: err?.message || String(err) };
    } finally { solids?.dispose(); }
  }

  onResize() {
    const cw = this._container.clientWidth, ch = this._container.clientHeight;
    if (cw <= 0 || ch <= 0) return;
    const w = Math.min(cw, 4096), h = Math.min(ch, 4096);
    if (w === this._lastViewportW && h === this._lastViewportH) return;
    this._lastViewportW = w; this._lastViewportH = h;this._renderDirty=true;
    this._renderer.setSize(w, h, false); this._css2dRenderer.setSize(w, h);
    const aspect = w / h;
    this._perspectiveCamera.aspect = aspect; this._perspectiveCamera.updateProjectionMatrix();
    const radius = Math.max(this._orthoRadius || ((this._orthoCamera.top - this._orthoCamera.bottom) / 2 || 1), 0.001);
    this._orthoCamera.left = -radius * aspect; this._orthoCamera.right = radius * aspect;
    this._orthoCamera.top = radius; this._orthoCamera.bottom = -radius;
    this._orthoCamera.updateProjectionMatrix();
  }

  dispose() {
    this._disposed=true;this._activity.dispose();this._presentationDocument?.removeEventListener('visibilitychange',this._visibilityChanged);this._stopPresentationFrame();
    this._liveFittings?.dispose();
    this._leaveViewDrag?.();this._detachContextRecovery?.(); this._leaveOverlays?.(); this._cadTextAtlas?.dispose?.();
    this._controls.dispose(); this._renderer.dispose();
    this._renderer.domElement.parentNode?.removeChild(this._renderer.domElement);
    this._css2dRenderer.domElement.parentNode?.removeChild(this._css2dRenderer.domElement);
    this._grid?.destroy?.(); this._snapOverlay?.destroy?.(); this.clear();
  }

  setSnapGlyph(candidate) { this._renderDirty=true;this._snapOverlay.setSnapGlyph(candidate, this._camera, this._renderer.domElement.getBoundingClientRect().height||this._container.clientHeight, this._isCadMode); }
  clearSnapGlyph() { this._renderDirty=true;this._snapOverlay.clear(); }
  updateGrid() { this._renderDirty=true;this._pipeBatches.flushBounds();const box = this._sceneBoundsBox(); if (box) this._grid.update(box, this._theme, this._isCadMode); }
  setGridVisible(visible) { this._renderDirty=true;this._grid.setVisible(visible); }
  getLastCadModel() { return this._lastCadModel; }
  getThree() { return THREE; }
  // CAD-owned WebGL overlays do not require continuous piping frames or CSS label traversal; nor do quiet ones, which hold no labels and ask for each redraw.
  addOverlayGroup(group,{cadOnly=false,quiet=false}={}) {if(group?.isObject3D){this._externalOverlays.add(group);this._quietOverlays[quiet?'add':'delete'](group);if(cadOnly){this._cadOnlyOverlays.add(group);this._cadOverlayRoot.add(group);}else{this._cadOnlyOverlays.delete(group);this._scene.add(group);}this.invalidatePresentation();}}
  removeOverlayGroup(group) {if(group?.isObject3D){this._externalOverlays.delete(group);this._cadOnlyOverlays.delete(group);group.parent?.remove(group);this.invalidatePresentation();}}
  _syncCadOverlays(){this._cadOverlayRoot.visible=this._isCadMode;}
  hasPipingOverlays(){for(const g of this._externalOverlays)if(!this._cadOnlyOverlays.has(g)&&!this._quietOverlays.has(g))return true;return false;}
  invalidatePresentation(){this._renderDirty=true;this._labelPublication.invalidate();}

  updateHudPreview(hudState) {
    if(this._lastHudPreviewState===hudState&&this._previewOwner!=='cad-draft')return;
    this._lastHudPreviewState=hudState;this._renderDirty=true;const active = Boolean(hudState?.visible && hudState?.mode && hudState.mode !== 'idle');
    this._previewOwner = active ? (hudState?.owner || 'hud') : 'hud';
    while (this._previewGroup.children.length > 0) {
      const child = this._previewGroup.children[0];
      this._previewGroup.remove(child);
      child.geometry?.dispose?.();
      this._disposeMaterial(child.material);
    }
    const preview = buildHudPreviewObject(hudState, THREE, this._isCadMode,this._theme);
    if (preview) this._previewGroup.add(preview);
  }

  _canPresent(){return canPresentScene({active:this._presentationActive,contextLost:this._contextLost,disposed:this._disposed,visibilityState:this._presentationDocument?.visibilityState});}
  _stopPresentationFrame(){if(this._animId!==null)cancelAnimationFrame(this._animId);this._animId=null;}
  _queuePresentationFrame(){if(this._canPresent()&&this._animId===null)this._animId=requestAnimationFrame(()=>{this._animId=null;this._animate();});}
  setPresentationActive(active,{resize=true}={}){const next=Boolean(active);if(this._disposed||next===this._presentationActive)return;this._presentationActive=next;this._renderDirty=true;if(!next){this._stopPresentationFrame();this._activationFrame=null;return;}this._activationFrame={started:performance.now(),firstFrameMs:null,submissionMs:null};if(resize)this.onResize();if(this._independentViewport&&this._isCadMode)this._queuePresentationFrame();else this._animate();}
  getActivationFrameStats(){const a=this._activationFrame;return a?{firstFrameMs:a.firstFrameMs,submissionMs:a.submissionMs}:null;}
  _animate() {
    if (!this._canPresent()||this._animId!==null) return;
    this._queuePresentationFrame();
    this._controls.update();const cameraChanged=this._cameraRevision.changed(this._camera);
    const hudState = !this._independentViewport&&typeof window !== 'undefined' ? window.__hudApi?.getState?.() : null;
    if (this._previewOwner !== 'cad-draft' && !(this._isCadMode && hudState?.mode === 'cad-tool') && hudState && ((hudState.visible && hudState.mode && hudState.mode !== 'idle') || this._previewGroup.children.length > 0)) {
      this.updateHudPreview(hudState);
    }
    // Independent and pipe views draw only when marked changed. The rest also follow recent input, then rest.
    const demandDriven=(this._independentViewport&&this._previewOwner!=='cad-draft')||(!this._isCadMode&&this._pipeBatches.size>0&&!this.hasPipingOverlays()&&this._previewOwner!=='cad-draft');
    if((!demandDriven&&this._activity.awake(this))||this._renderDirty||cameraChanged)this.renderNow();
  }
}

if (typeof window !== 'undefined' && window.__GLB_PCF_DEV__) {
  import('./scene-self-check.js').then(({ runSceneRendererSelfCheck }) => {
    runSceneRendererSelfCheck(SceneRenderer, capabilities);
  });
}
