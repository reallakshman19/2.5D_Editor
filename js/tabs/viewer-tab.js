import {pickCursorModelPoint} from '../renderer/cad-camera-fit.js'; import {historyShortcut} from '../ui/history-shortcuts.js';
import {createViewerSourceOpen,chooseDwgSave} from './viewer-cad-source.js'; import {parkDrawing,drawingDirty} from './drawing-park.js'; import {createWorkModes} from './work-modes.js';
import {engineeringDraftRevision} from '../../editor/catalogue-source-custody.js';
import {chooseNativeDxfVersion} from '../ui/cad/native-dxf-version-editor.js';
import {activatePaletteCommand} from '../ui/palette-activation.js';
import {createViewerModifyAdapter} from './viewer-palette-adapter.js';
import {createViewerSelectionBar} from '../ui/selection-bar-host.js';import {createMasterDbPopup} from '../../data/masterdb-popup.js';import {addOverlaySwitches} from '../ui/overlay-switches.js';import {attachObjectLibrary} from '../glb/object-library-host.js';import {pickInsideOutline,pickUpright} from '../renderer/engineering-outline-pick.js'; import {createSharedEngineeringEditController,appendSharedGeometryActions} from '../ui/shared-engineering-edit-controller.js';
import {createSharedGeometrySelection} from '../../core/selection/shared-geometry-selection.js';
import {EngineeringGeometryClient} from '../../runtime/engineering/geometry-client.js';
import {configureFittingResolution} from '../vendor/buildDraftingScene.js';
import {createRuntimeSettings} from '../../core/engineering/runtime-settings.js';
import {createViewerEngineeringCommands} from './viewer-engineering-commands.js';
import {captureSolidContactSnapshot,captureSolidPairCandidates} from '../renderer/engineering-solid-snapshot.js';
import {createViewerGlbImport} from '../glb/viewer-glb-import.js';
import { SceneRenderer } from '../renderer/scene-renderer.js';
import {reconcileEngineeringSelection} from '../renderer/engineering-selection-reconcile.js';
import { attachEngineeringWorkspace } from '../ui/engineering-workspace.js';
import { focusClearancePair } from '../ui/three-edit-view-tools.js';
import { renderPanel, clearPanel } from '../ui/component-panel.js';
import { appendEngineeringPropertyEditor } from '../ui/engineering-property-editor.js';
import {catalogueModelActions} from './catalogue-model-actions.js';
import { appendEngineeringAttachmentEditor } from '../ui/engineering-attachment-editor.js';
import { uxmlToCegWithCatalogue, looksLikeUxml, exportModelToUXML, prepareModelUXML, cegToUxmlXml, pcfToUxmlCeg } from '../../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../../formats/uxml/editable-uxml-import.js'; import {readEditablePcfProject} from '../../formats/pcf/editable-pcf-project.js';
import { getActiveDomain } from '../../core/domain-registry.js';
import { emit } from '../../core/event-bus.js';
import { appLogger } from '../debug/logger.js';
import { createRouteEngine } from '../../editor/route-engine.js';
import { RouteSpatialClient } from '../../runtime/engineering/spatial-client.js';
import { createCommand,CommandTypes } from '../../editor/command-types.js';
import { createHudOrchestrator } from '../../hud/hud-orchestrator.js';
import { createHudCadBridge } from '../../hud/hud-cad-bridge.js';
import { createMasterDbStore } from '../../data/masterdb-store.js';
import {createDesignerCatalogue} from '../ui/designer-catalogue.js'; import {canStageCatalogueInsertion} from '../ui/three-edit-catalogue-insert.js';
import {renderDesignerProperties,propertyDetails} from '../ui/designer-properties.js';import {steelConversionHost} from '../ui/cad/steel-conversion-panel.js';import {belongsElsewhere} from '../../core/workspaces/index.js';import {asCornerPoint} from '../../core/engineering/visual-route-corner.js';
import {installDesignerInteractions} from '../ui/designer-interaction.js';
import { createCatalogueLibrary, createDesignerCatalogueResolver, preloadPipeSections } from '../../data/catalogue/library.js';
import { initMacroTerminal } from '../../macro/macro-terminal.js';
import { initViewerUiBindings } from '../ui/viewer-ui-bindings.js';
import { createViewerUiStore, VIEWER_UI_ACTIONS, VIEWER_UI_MODES } from '../ui/viewer-ui-state.js';
import { VIEWER_UI_IDS, byId } from '../ui/viewer-ui-contract.js';
import { summarizeRouteRenderDiff } from '../renderer/route-render-reconciler.js';
import { RouteGroupReconciler } from '../renderer/route-group-reconciler.js';
import { createSceneSnapshotCache, createSceneLoadMetadata } from '../renderer/scene-component-snapshot.js';
import { EngineeringWorkScheduler } from '../../runtime/engineering/work-scheduler.js';
import { createViewerCadCoordinator } from './viewer-cad-coordinator.js';
import {updateHeatmapLegend,changeViewerHeatmap} from '../ui/heatmap.js';
import { autoBendRouteOp, autoTeeRouteOp, deleteSelectedRouteComponentOp, openSjsonModelOp, handleNonCadDeleteKey } from './viewer-route-ops.js';
import {onKey} from '../commands/keys.js';
let _sceneRenderer = null;
let _cad = createViewerCadCoordinator(),_sharedEdit=null,_selectionBar=null,_viewerActive=true,_offKeys=null;const sharedSelection=createSharedGeometrySelection(()=>_cad.session);
let _components = [];
let _selectedComponentId = null, _selectedComponent = null;
let _lastLoadMeta = null;
let _resizeObserver = null;
let _routeSpatial = null, _engineeringScheduler = null, _engineeringWorkspace = null;
let _disposeFittingPolicy=null,_engineeringGeometry=null;
let _viewerUiStore = null, _viewerUiBindings = null, _routeEngine = null, _hudApi = null, _cadHudBridge = null;
let _designerCatalogue=null,_disposeDesignerInteractions=null,_masterDbStore = null, _masterDbResolver = null, _masterDbPopup = null, _macroTerminalApi = null;
let _workModes=null,_cegGraph = null, _routeRenderSnapshot = new RouteGroupReconciler(), _autoFitEnabled = false;
function _exposeSceneRenderer(renderer) { if (typeof window !== 'undefined') window._sceneRenderer = renderer; }
function getDomain() { return getActiveDomain(); }
function getComponents() { return _components; }
function getSelectedComponent() { return _selectedComponent; }
function getLastLoadMeta() { return _lastLoadMeta; }
function getRouteEngine() { return _routeEngine; }
const sceneSnapshots=createSceneSnapshotCache();
function captureSceneComponents(){return sceneSnapshots.capture(_components,_routeEngine?.getState().model,_routeEngine?.getDerivedComponents);}
function getSceneComponents(){return captureSceneComponents().read();}
function getEditorState() { return _routeEngine?.getState?.() || null; }
function setViewerStatus(text, tone = 'idle') {
  const viewerStatus = byId(VIEWER_UI_IDS.statusInline);
  const statusDot = byId(VIEWER_UI_IDS.statusDot);
  const statusText = byId(VIEWER_UI_IDS.statusText);
  const msg = text || 'Ready';
  if (viewerStatus) { viewerStatus.textContent = msg; viewerStatus.title = msg; }
  if (statusText) { statusText.textContent = msg; statusText.title = msg; }
  if (statusDot) {
    statusDot.classList.remove('idle', 'active', 'ok', 'error');
    statusDot.classList.add('hifi-status-dot', tone || 'idle');
  }
}
function setComponents(next) { _components = Array.isArray(next) ? next : []; return _components; }
function appendComponent(comp) { if (comp) _components = [..._components, comp]; return _components; }
function appendComponents(comps) { const add = Array.isArray(comps) ? comps.filter(Boolean) : []; if (add.length) _components = [..._components, ...add]; return _components; }
function getMasterDbSummary() {
  const state = _masterDbStore?.getState?.() || null;
  return state ? { rowCount: (state.rows || []).length, open: Boolean(state.open), dirty: Boolean(state.dirty), lastResolution: state.lastResolution || null } : null;
}
function buildLoadMeta(reason='refresh-scene',meta={}){
  return createSceneLoadMetadata(reason,meta,meta.snapshot||captureSceneComponents(),{domain:getDomain(),selectedId:_selectedComponentId,routeMetrics:_routeEngine?.getMetrics?.(),editorState:_routeEngine?.getState?.()||null,hudState:_hudApi?.getState?.()||null,masterDb:getMasterDbSummary()});
}
function refreshScene(reason = 'refresh-scene', meta = {}) {
  const domain = getDomain();
  if (!_sceneRenderer || !domain) return;
  const components=getSceneComponents();
  _sceneRenderer.loadComponents(components, domain, _autoFitEnabled);
  updateHeatmapLegend(_sceneRenderer._isCadMode?'none':_sceneRenderer._activeHeatmapField,components);
  _routeRenderSnapshot.reset(_routeEngine?.getState().model);
  _lastLoadMeta = buildLoadMeta(reason, meta);
  emit('model-loaded', _lastLoadMeta);
}
function setViewerMode(mode) {
  if (!_viewerUiStore) return;
  if (mode !== VIEWER_UI_MODES.draft2d && mode !== VIEWER_UI_MODES.stick && mode !== VIEWER_UI_MODES.mode3d) throw new Error(`Unsupported viewer mode: ${mode}`);
  _viewerUiStore.dispatch({ type: VIEWER_UI_ACTIONS.setActiveMode, mode });
  _sceneRenderer?.applyVisualProfile?.(mode);_sharedEdit?.refresh();_selectionBar?.refresh();
  if (_sceneRenderer?._activeViewPreset) {
    _viewerUiBindings?.setActiveViewPreset?.(_sceneRenderer._activeViewPreset);
    _cad.viewCube?.setActivePreset?.(_sceneRenderer._activeViewPreset);
  }
}
function openComponentPanel(component, mesh = null) {
  const sidePanel = byId(VIEWER_UI_IDS.inspector);
  if (!sidePanel) return;
  if (_cad.syncPanel(component, mesh, sidePanel)) return;
  if (!component) { clearPanel(sidePanel); return; }
  const domain = getDomain();
  const opened=new Set([...sidePanel.querySelectorAll('details[open]>summary')].map(n=>n.textContent));
  const engine=_routeEngine,id=component.id;
  const editOptions={querySpatial:(point,opts)=>_routeSpatial?.query(point,opts),
    onStatus:s=>setViewerStatus(s,'active'),
    isCurrent:()=>_viewerActive&&_routeEngine===engine&&_selectedComponent?.id===id&&!_cad.hasDocument(),
    onChange:()=>{if(_selectedComponent?.id===id)openComponentPanel(_selectedComponent);}
  };
  renderDesignerProperties(sidePanel,component,engine,{...editOptions,getSelectionIds:()=>sharedSelection.read(),includeEquipmentControls:!_sharedEdit?.isAttachmentOpen(),onCatalogue:(type,mode)=>_designerCatalogue?.open(type,mode),prepareCatalogue:c=>_masterDbResolver?.prepare(c),resolveComponent:q=>_masterDbResolver?.resolveComponent(q),onStatus:s=>setViewerStatus(s,'active'),onSelectScene:row=>{const c=getSceneComponents().find(c=>row.routeId?c.attributes?.ROUTE_ID===row.routeId&&(c.attributes?.SEGMENT_ID===row.componentId||c.attributes?.ENGINEERING_ATTACHMENT_ID===row.componentId):c.id===row.componentId);if(!c)return false;selectComponent(c,null,'linked-model-view');return true;},onViewPreset:p=>{_sceneRenderer?.setView?.(p);_viewerUiBindings?.setActiveViewPreset?.(p);_cad.viewCube?.setActivePreset?.(p);}});
  const geometry=propertyDetails('Geometry and source data'),advanced=propertyDetails('Advanced engineering properties'),network=propertyDetails('Connections and component operations');
  const info=document.createElement('div');renderPanel(domain?.getInfoPanelSections?.(asCornerPoint(component))||[],info);geometry.append(info);appendEngineeringPropertyEditor(advanced,component,engine,{...editOptions,catalogueResolver:_masterDbResolver});if(!_sharedEdit?.isAttachmentOpen())appendEngineeringAttachmentEditor(network,component,engine,{...editOptions,includeEquipmentControls:false});
  for(const d of [geometry,advanced,network])if(d.children.length>1){d.open=opened.has(d.querySelector('summary').textContent);sidePanel.append(d);}
  for(const d of sidePanel.querySelectorAll('details'))if(opened.has(d.querySelector('summary')?.textContent))d.open=true;appendSharedGeometryActions(sidePanel,component,openCommonGeometryEdit);
}
function selectComponent(component, mesh = null, reason = 'select-component', ids = null) {
  const priorIds=sharedSelection.read();if(_selectedComponent?.id!==component?.id)_sharedEdit?.close();_selectedComponent = component || null;
  _selectedComponentId = (_cad.hasDocument()?component?.sourceEntityId||component?.compId||component?.id:component?.id||component?.sourceEntityId||component?.compId)||null;const selectedIds=ids||(_selectedComponentId?[_selectedComponentId]:[]);if(!_cad.hasDocument()){const next=sharedSelection.set(selectedIds,_selectedComponentId);if(priorIds.length!==next.length||priorIds.some((id,i)=>id!==next[i]))_sharedEdit?.close();}
  _viewerUiStore?.dispatch({ type: VIEWER_UI_ACTIONS.setSelectedComponentId, componentId: _selectedComponentId });
  if(_cad.hasDocument()){_cad.syncSelectionIds(selectedIds);}else{if(getDomain()?.name==='piping')_sceneRenderer?.highlightEntityIds(selectedIds);else _sceneRenderer?.highlight(mesh || null);openComponentPanel(component || null, mesh || null);}_selectionBar?.refresh();
  emit('component-selected', { id: _selectedComponentId, comp: _selectedComponent, component: _selectedComponent, mesh: mesh || null, reason, at: Date.now() });
}
function openCommonGeometryEdit(component,operation){try{if(!_viewerActive||_cad.hasDocument())throw Error('Select engineering geometry in the active view');if(operation==='elbow')return Boolean(autoBendRoute({source:'corner'}));_sharedEdit?.open(component,operation);return true;}catch(e){setViewerStatus(e.message,'error');return false;}}
function applySharedSelection(ids,primary){if(_cad.hasDocument()){const next=sharedSelection.set(ids,primary,id=>Boolean(_cad.getEntity(id)));if(_viewerActive){_cad.syncSelectionIds(next);_selectionBar?.refresh();}return next;}if(!_viewerActive)return sharedSelection.set(ids,primary);const prior=sharedSelection.read(),byId=new Map(getSceneComponents().map(c=>[c.id,c])),next=sharedSelection.set(ids,primary,id=>byId.has(id));if(prior.length!==next.length||prior.some((id,i)=>id!==next[i]))_sharedEdit?.close();selectComponent(byId.get(next.at(-1))||null,null,'cross-view-selection',next);return next;}
function showInspector(){_viewerUiStore?.dispatch({type:VIEWER_UI_ACTIONS.setPanelVisibility,panelKey:'inspector',open:true});}
function canDesignerPick(){if(!_viewerActive||_sharedEdit?.isAcquiring())return false;const mode=_hudApi?.getState?.()?.mode;return Boolean(_sceneRenderer&&!_cad.hasDocument()&&!_cad.isAnyToolActive()&&!_cad.shouldSuppressCanvasClick?.()&&(!mode||mode==='idle'));}
function pickDesigner(ev){const rect=_sceneRenderer?._renderer?.domElement?.getBoundingClientRect();if(!rect?.width||!rect.height)return null;const x=((ev.clientX-rect.left)/rect.width)*2-1,y=1-((ev.clientY-rect.top)/rect.height)*2;return pickUpright(_sceneRenderer,x,y,_sceneRenderer.pick(x,y))||pickInsideOutline(_sceneRenderer,x,y);}
const sourceOpen = createViewerSourceOpen(() => {
  _cad.session?.cancelPendingLoad?.();
  glbImport.invalidate();
}, setViewerStatus);
const beginSourceIntent = sourceOpen.begin;
async function openTextModel(textOrBytes, sourceName = 'text-model') {
  const current=beginSourceIntent(),engine=_routeEngine,model=engine?.getState().model,modelRevision=engine?.getModelRevision?.();
  const domain = getDomain();
  if (!domain) throw new Error('No active domain registered');
  setViewerStatus(`Loading ${sourceName}...`, 'active');
  appLogger.info('VIEWER_TAB_OPEN_TEXT_START', { sourceName });
  try {
    const lowerName = String(sourceName || '').toLowerCase();
    if (lowerName.endsWith('.json') || lowerName.endsWith('.sjson')) return openSjsonModelOp(textOrBytes, sourceName, getViewerShellApi(), getSceneComponents, setViewerStatus, appLogger,current);
    if(await sourceOpen.openCadSource({input:textOrBytes,sourceName,cad:_cad,current,
      active:()=>current()&&engine===_routeEngine&&engine?.getState().model===model&&engine?.getModelRevision?.()===modelRevision,status:setViewerStatus}))return [];
    const isContainer=/\.(uxmlgz|uxml\.gz|uxmlz|gz)$/i.test(lowerName),rawContainer=isContainer?await (await import('../popups/index.js')).readUxmlContainer(textOrBytes):null;
    if(isContainer&&!looksLikeUxml(rawContainer?.text))throw new Error('Container archive did not contain valid UXML');
    const file=!isContainer&&textOrBytes instanceof Blob?textOrBytes:null;
    let text=isContainer?rawContainer.text:file?(lowerName.endsWith('.uxml')?file:await file.slice(0,65536).text()):typeof textOrBytes==='string'?textOrBytes:new TextDecoder('utf-8').decode(textOrBytes);
    let isUxml=isContainer||lowerName.endsWith('.uxml')||(lowerName.endsWith('.xml')&&looksLikeUxml(text));
    if(file&&!isUxml){text=await file.text();isUxml=lowerName.endsWith('.xml')&&looksLikeUxml(text);}
    if(file&&isUxml)text=file;
    if(!current())return [];
    if(isUxml){
      const result=await uxmlToCegWithCatalogue(text,{name:sourceName},_masterDbResolver),hydrated=hydrateEditableUxml(result,sourceName,{takeOwnership:true});
      if(!current()||!await _engineeringWorkspace.restoreProject({...hydrated,takeFreshUxmlModelOwnership:true,restoreMeta:{sourceName,sourceType:'uxml'},sourceCurrent:current})||!current())return [];
      const tag=rawContainer&&rawContainer.format!=='PLAIN'?` [${rawContainer.format}]`:'';
      setViewerStatus((hydrated.warnings.length?hydrated.warnings.join('; '):result.components.length+' UXML components loaded into editable model')+tag,hydrated.warnings.length?'active':'ok');
      appLogger.info('VIEWER_TAB_UXML_IMPORT',{sourceName,...result.enrichment,routes:hydrated.project.model.routes.length});return getSceneComponents();
    }
    const components=domain.parse(text,sourceName,appLogger),graph=pcfToUxmlCeg(components,sourceName);
    if(!current())return [];
    const editable=readEditablePcfProject(text,graph,sourceName);if(editable.project){if(!await _engineeringWorkspace.restoreProject({...editable,restoreMeta:{sourceName,sourceType:'pcf'},sourceCurrent:current})||!current())return [];return getSceneComponents();}
    await engine?.setReferenceAsync({kind:'pcf',name:sourceName,components,graph},{isCurrent:current});
    if(!current())return [];
    parkDrawing(_cad);_sceneRenderer?.clearReferenceGLB();setReference({components,graph});
    setViewerMode(VIEWER_UI_MODES.draft2d);
    refreshScene('file-import', { sourceName, sourceType: isUxml ? 'uxml' : 'text' });
    selectComponent(null, null, 'file-import');
    setViewerStatus(editable.warnings.length?editable.warnings.join('; '):`${components.length} components loaded`, editable.warnings.length?'active':'ok');
    appLogger.info('VIEWER_TAB_OPEN_TEXT_DONE', { sourceName, componentCount: components.length });
    return components;
  } catch (err) {
    if(!current()||err?.code==='CAD_LOAD_SUPERSEDED')return [];
    const message=String(err?.message||err);
    setViewerStatus(`Load failed: ${sourceName} · ${message}`, 'error');
    appLogger.error('VIEWER_TAB_OPEN_TEXT_FAIL', { sourceName, message });
    throw err;
  }
}
const glbImport=createViewerGlbImport();
function openGLBFile(file,metresPerUnit,relinkName=null){
 const current=beginSourceIntent();
 const renderer=_sceneRenderer,engine=_routeEngine;if(!renderer)return Promise.reject(Error('SceneRenderer not initialized'));
 return glbImport.open(file,{renderer,workspace:_engineeringWorkspace,relinkName,isCurrent:()=>current()&&renderer===_sceneRenderer&&engine===_routeEngine,status:setViewerStatus,
  commitReference:async(reference,name)=>{await engine?.setReferenceAsync(reference,{isCurrent:current});if(!current())return;parkDrawing(_cad);setViewerMode(VIEWER_UI_MODES.mode3d);refreshScene('glb-reference',{sourceName:name,sourceType:'glb'});selectComponent(null,null,'glb-import');},
  complete:receipt=>{_lastLoadMeta=buildLoadMeta('glb-import',receipt);emit('model-loaded',_lastLoadMeta);const prior=byId(VIEWER_UI_IDS.statusInline)?.textContent;setViewerStatus('GLB loaded: '+receipt.sourceName+(receipt.editable?' — editable project restored'+(prior&&prior!=='Engineering project restored'?' · '+prior:''):''),receipt.editable&&prior!=='Engineering project restored'?'active':'ok');appLogger.info('VIEWER_TAB_OPEN_GLB_DONE',receipt);}
 },metresPerUnit);
}
function setReference(ref){_components=ref?.components||[];_cegGraph=ref?.graph||null;if(typeof window!=='undefined')window.__cegGraph=_cegGraph;}
function ensureCadWorkspace() {
  if (_cad.hasDocument()) return true;
  if (_engineeringWorkspace?.isPiping()) return false;
  const mode = _viewerUiStore?.getState?.()?.activeMode;
  // A visual profile must not silently replace authored guides or standalone equipment with a new DXF.
  const model=_routeEngine?.getState?.()?.model;
  const hasEngineeringSource=Boolean(model?.routes?.length||model?.components?.length||model?.guides?.length||model?.reference||model?.uxmlSource);
  if ([VIEWER_UI_MODES.draft2d,VIEWER_UI_MODES.mode3d].includes(mode)&&!_components.length&&!hasEngineeringSource&&!_sceneRenderer?._glbReference?.root) {
    if (typeof window !== 'undefined' && window.__cegGraph) return false;
    beginSourceIntent();return Boolean(_cad.newBlankDocument('drawing-2d.dxf',{preserveMode:mode===VIEWER_UI_MODES.mode3d}));
  }
  return false;
}
const runUxmlExport = async (format) => (await import('../popups/index.js')).exportEditorUxml(format, { cad: _cad, routeEngine: _routeEngine, engineeringWorkspace: _engineeringWorkspace, cegGraph: _cegGraph, components: _components, sceneComponents: getSceneComponents(), bridge: { exportModelToUXML, prepareModelUXML, cegToUxmlXml }, status: setViewerStatus });
function buildViewerUiBindingsConfig() {
  return {
    store: _viewerUiStore,
    onNewDxf: () => _workModes.newDrawing(), onOpenFile: (file,handle) => _workModes.openFile(file,handle), onOpen: () => _workModes.open(),
    onUndo: () => _cad.hasDocument()?_cad.undo():_routeEngine?.undoAsync().catch(e=>setViewerStatus(e.message,'error')),
    onRedo: () => _cad.hasDocument()?_cad.redo():_routeEngine?.redoAsync().catch(e=>setViewerStatus(e.message,'error')),
    isDirty: () => Boolean(drawingDirty(_cad) || _engineeringWorkspace?.hasUnsavedRecovery?.()),
    onPointerMoveCanvas: (ndcX, ndcY) => {
      const snapPt = _cad.isAnyToolActive()?_cad.getSnapController?.()?.lastCandidate?.point:null;
      const pt = snapPt || pickCursorModelPoint(_sceneRenderer,ndcX,ndcY,_viewerUiStore?.getState()?.activeMode===VIEWER_UI_MODES.mode3d);
      if (pt) _viewerUiBindings?.setCursorPoint?.(pt);
    },
    onOpenGlbFile: openGLBFile,
    onModeChange: (mode) => setViewerMode(mode),
    onCameraAction: (action, payload) => {
      if (action === 'fit-all') {
        _sceneRenderer?.fitAll?.({ preserveOrientation: true });
        if (_sceneRenderer?._activeViewPreset) {
          _viewerUiBindings?.setActiveViewPreset?.(_sceneRenderer._activeViewPreset);
          _cad.viewCube?.setActivePreset?.(_sceneRenderer._activeViewPreset);
        }
      }
      if (action === 'set-view') {
        _sceneRenderer?.setView?.(payload);
        _viewerUiBindings?.setActiveViewPreset?.(payload);
        _cad.viewCube?.setActivePreset?.(payload);
      }
      if (action === 'toggle-view-cube') _cad.viewCube?.toggle?.();
    },
    onHeatmapChange:field=>changeViewerHeatmap(_sceneRenderer,getSceneComponents(),field,setViewerStatus),
    onLabelsVisibleChange: (visible) => _sceneRenderer?.setLabelsVisible?.(Boolean(visible)),
    onThemeChange: (theme) => _sceneRenderer?.setTheme?.(theme || 'NavisDark'),
    onExportGlb: async () => {
      setViewerStatus('Preparing GLB export...', 'active');
      const name=(_cad.hasDocument()?_cad.session.sourceName:_engineeringWorkspace?.projectName())||'model',res = await _sceneRenderer?.exportGLB?.(!_cad.hasDocument()&&(_routeEngine?.getRoutes().length||_routeEngine?.getInlineComponents().length||_routeEngine?.getState().model.guides?.length||_routeEngine?.getState().model.reference)?_routeEngine.getState():null,_engineeringWorkspace?.encodeGlbProject,{name:name.replace(/\.[a-z0-9]{2,6}$/i,''),components:_cad.hasDocument()?null:getSceneComponents(),buildMesh:getDomain()?.buildMesh});
      if (res?.ok) setViewerStatus(`GLB download requested (${res.fileName})`+(res.warnings?.length?' — '+res.warnings.slice(0,3).join('; '):''),res.warnings?.length?'active':'ok');
      else setViewerStatus(`GLB export failed: ${res?.error || 'no 3D geometry'}`, 'error');
    },
    onDxfVersion:()=>{if(!_cad.hasDocument()){setViewerStatus('Open native DXF to choose a source-compatible version','active');return;}chooseNativeDxfVersion({session:_cad.session,save:(name,options)=>_cad.saveDxf(name,options),status:m=>setViewerStatus(m,'active')});},
    onSaveDwg:()=>{if(!_cad.hasDocument()){setViewerStatus('Open or create a native 2D drawing first','active');return;}chooseDwgSave(_cad.session,setViewerStatus,{exportDxf:()=>_cad.submitSaveDxf()});},
    onExportDxf: async () => {
      if (_cad.hasDocument()) {
        await _cad.submitSaveDxf();
      } else {
        const snapshot={asShown:true,sourceGraph:_cegGraph,sourceComponents:_components,model:_routeEngine?.getState().model||{}};
        try{
          if(_engineeringWorkspace?.export)await _engineeringWorkspace.export('dxf',snapshot);
          else {const {exportCegToDXF,exportToDXF}=await import('../popups/index.js'),result=_cegGraph?exportCegToDXF(_cegGraph):exportToDXF(getSceneComponents());setViewerStatus(result.warning,'active');}
        }catch(e){setViewerStatus(e.message,'error');}
      }
    },
    onExportUxml: () => runUxmlExport('uxml'),
    onExportUxmlGz: () => runUxmlExport('uxmlgz'),
    onExportUxmlZ: () => runUxmlExport('uxmlz'),
    onOpenMasterDb: () => _designerCatalogue?.open(),
    onBeforePaletteIntent:()=>{_sharedEdit?.close();_selectionBar?.close();if(_cad.hasDocument())_cad.retireCommand();else _hudApi?.cancel?.();setViewerStatus('Ready for new command','idle');},
    onPaletteActivation:(tool,run)=>activatePaletteCommand(tool,run,{isNative:()=>_cad.hasDocument(),hudState:()=>_hudApi?.getState?.(),sharedOpen:()=>_sharedEdit?.isOpen?.(),showExternal:t=>_hudApi?.showExternalEdit?.(t),clear:()=>_viewerUiStore?.dispatch({type:VIEWER_UI_ACTIONS.setActiveTool,tool:null}),set:t=>_viewerUiStore?.dispatch({type:VIEWER_UI_ACTIONS.setActiveTool,tool:t})}),
    onShowHudLineMode: () => (ensureCadWorkspace() ? _cad.activateDraftTool('line') : _hudApi?.showLineMode?.()),
    onShowHudPolylineMode: () => (ensureCadWorkspace() ? _cad.activateDraftTool('polyline') : _hudApi?.showPolylineMode?.()),
    onConnectBranch: () => !_cad.hasDocument() && _hudApi?.showBranchMode?.(),
    onShowHudRectangleMode: () => (ensureCadWorkspace() ? _cad.activateDraftTool('rectangle') : _hudApi?.showRectangleMode?.()),
    onShowHudPolygonMode: () => (ensureCadWorkspace() ? _cad.activateDraftTool('polygon') : _hudApi?.showPolygonMode?.()),
    onShowHudSplineMode: () => (ensureCadWorkspace() ? _cad.activateDraftTool('spline') : _hudApi?.showSplineMode?.()),
    onShowHudCircleMode: () => (ensureCadWorkspace() ? _cad.activateDraftTool('circle') : _hudApi?.showCircleMode?.()),
    onShowHudArcMode: () => (ensureCadWorkspace() ? _cad.activateDraftTool('arc') : _hudApi?.showArcMode?.()),
    onShowHudEllipseMode: () => (ensureCadWorkspace() ? _cad.activateDraftTool('ellipse') : _hudApi?.showEllipseMode?.()),
    onShowHudInsertMode: (component) => {
      if(component==='OLET'){if(!_cad.hasDocument())return _designerCatalogue?.open('OLET');return false;}
      if(component==='REDUCER'&&_cad.hasDocument())return false;
      return ensureCadWorkspace()?_cad.activateInsertTool(component):_hudApi?.showInsertMode?.(component);
    },
    onShowHudBlockMode: () => {if(ensureCadWorkspace())return _cad.activateBlockInsertTool();setViewerStatus('Open or create a native DXF drawing first','idle');return false;},
    onActivateModifyTool:createViewerModifyAdapter({cad:_cad,hud:()=>_hudApi,model:()=>_routeEngine?.getState().model,selected:getSelectedComponent,open:openCommonGeometryEdit,deleteSelected:deleteSelectedRouteComponent,status:setViewerStatus}),
    onActivateAnnotateTool: (tool) => ensureCadWorkspace()?_cad.activateAnnotateTool(tool):_sharedEdit?.open(getSelectedComponent(),'annotation-create',{kind:String(tool).toUpperCase()}),
    onToggleSnap: (enabled) => _cad.setSnapEnabled(enabled),
    onToggleGridSnap: () => _cad.toggleGridSnap(),
    onCancelCadOpen: sourceOpen.cancelCadOpen,
    onObjectSnapModeChange: (mode, enabled) => _cad.getSnapController()?.setObjectSnapMode(mode, enabled),
    onToggleOrtho: (enabled) => _cad.setOrthoEnabled(enabled),
    onTogglePolar: (enabled) => _cad.setPolarEnabled(enabled),
    onToggleEscMode: (mode) => _cad.setEscMode?.(mode),
    onAutoBend: () => autoBendRoute({ source: 'toolbar-auto-bend' }),
    onAutoTee: () => autoTeeRoute({ source: 'toolbar-auto-tee' }),
    onOcrConvert: () => {if(ensureCadWorkspace())return _cad.activateOcrConvertTool?.();setViewerStatus('Open or create a native DXF drawing first','idle');return false;},
    onPanelChange: (panelKey, open) => {
      const tone = open ? 'active' : 'idle';
      if (panelKey === 'layers') { _cad.layerManager?.toggle(open); setViewerStatus(open ? 'Layer manager open' : 'Layer manager closed', tone); return; }
      if (panelKey === 'macro') { if (open) _macroTerminalApi?.updateBadges?.(); setViewerStatus(open ? 'Macro tray open' : 'Macro tray closed', tone); return; }
      if (panelKey === 'inspector') { setViewerStatus(open ? 'Inspector open' : 'Inspector collapsed', tone); return; }
      if (panelKey === 'leftPalette') { setViewerStatus(open ? 'Left tools expanded' : 'Left tools collapsed', tone); return; }
      if (panelKey === 'rightViewbar') { setViewerStatus(open ? 'View bar expanded' : 'View bar collapsed', tone); return; }
      if (panelKey === 'viewLock') _sceneRenderer?.setLocked?.(open, setViewerStatus);
    },
    onSelect: (componentId) => {
      if (_selectedComponentId === componentId) return;
      _viewerUiStore?.dispatch({ type: VIEWER_UI_ACTIONS.setSelectedComponentId, componentId: componentId || null });
    },
  };
}
function routeOpCtx() {
  return {
    cad: _cad, routeEngine: _routeEngine, selectedComponent: _selectedComponent, selectedComponentId: _selectedComponentId,
    components: _components, setComponents, masterDbResolver: _masterDbResolver, refreshScene, selectComponent, emit, setViewerStatus,
  };
}
// `meta.view` is what 3D Edit brings along: its own selected part and status line.
function convertRoute(op,meta){const ctx={...routeOpCtx(),...meta.view};return op(ctx,meta).catch(e=>{ctx.setViewerStatus(e.message,'error');return null;});}
function autoBendRoute(meta={}){return convertRoute(autoBendRouteOp,meta);}
function autoTeeRoute(meta={}){return convertRoute(autoTeeRouteOp,meta);}
function deleteSelectedRouteComponent() {
  if(!_cad.hasDocument()&&sharedSelection.read().length>1){_selectionBar?.open('delete');return true;}
  return deleteSelectedRouteComponentOp(routeOpCtx(),{getSelection:sharedSelection.read,openScope:openCommonGeometryEdit,isCurrent:engine=>_routeEngine===engine&&_viewerActive});
}
function onNonCadKeyDown(ev) {
 if(!_viewerActive||ev.defaultPrevented)return;
 const step=!_cad.hasDocument()&&historyShortcut(ev);if(step){ev.preventDefault();byId(VIEWER_UI_IDS[step])?.click();return;}
 if(ev.key==='Escape'&&(_sharedEdit?.isOpen?.()||_selectionBar?.isOpen?.())){ev.preventDefault();_sharedEdit?.close();_selectionBar?.close();if(_cad.hasDocument())_cad.retireCommand();else _hudApi?.cancel?.();_viewerUiStore?.dispatch({type:VIEWER_UI_ACTIONS.setActiveTool,tool:null});setViewerStatus('Geometry edit cancelled; source retained','idle');return;}
 handleNonCadDeleteKey(ev, _cad.hasDocument(), deleteSelectedRouteComponent);
}
function destroyViewerTab() {
  beginSourceIntent();glbImport.invalidate();
  _offKeys?.();_offKeys=null;
  const container = byId(VIEWER_UI_IDS.canvas);const topo=container?.parentElement?.querySelector('[aria-label="Open shared TopoFix"]');topo?.dispatchEvent(new Event('geometry-dispose'));topo?.remove();
  _sharedEdit?.destroy();_sharedEdit=null;_selectionBar?.destroy();_selectionBar=null;sharedSelection.clearEngineering();_disposeDesignerInteractions?.();_disposeDesignerInteractions=null;_designerCatalogue?.destroy();_designerCatalogue=null;
  if (_resizeObserver && container) _resizeObserver.unobserve(container);
  if (_resizeObserver) _resizeObserver.disconnect();
  _resizeObserver = null;  _viewerUiBindings?.destroy?.();
  _viewerUiBindings = null;
  _viewerUiStore = null; _cadHudBridge?.destroy?.(); _cadHudBridge = null;
  _hudApi?.destroy?.(); _hudApi = null;
  _masterDbPopup?.destroy?.();
  _masterDbPopup = null;
  _macroTerminalApi?.dispose?.();
  _macroTerminalApi = null;
  _masterDbResolver = null;
  _masterDbStore = null;
  _routeSpatial?.dispose(); _routeSpatial = null;
  _disposeFittingPolicy?.();_disposeFittingPolicy=null;_engineeringWorkspace?.dispose(); _engineeringWorkspace=null; _routeEngine?.dispose?.(); _routeEngine = null; _engineeringGeometry?.dispose();_engineeringGeometry=null;_engineeringScheduler?.dispose(); _engineeringScheduler=null;
  _sceneRenderer?.dispose?.(); _sceneRenderer = null; _cad.destroy();
  _cegGraph = null;sceneSnapshots.clear();_lastLoadMeta=null;
  _autoFitEnabled = false;
  _routeRenderSnapshot = new RouteGroupReconciler();
  if (typeof window !== 'undefined') {
    window._sceneRenderer = null; window.__viewerShell = null; window.__viewerTab = null; window.__routeEngine = null;
    window.__hudApi = null; window.__cegGraph = null;
  }
}
export function getViewerShellApi() {
  return {
    get renderer() { return _sceneRenderer; },
    closeExternalEdit:()=>_sharedEdit?.close(),
    setActiveToolUi:tool=>{if(_viewerUiStore?.getState()?.activeTool!==(tool||null))_viewerUiStore?.dispatch({type:VIEWER_UI_ACTIONS.setActiveTool,tool:tool||null});},
    clearActiveToolUi: () => _viewerUiStore?.dispatch({ type: VIEWER_UI_ACTIONS.setActiveTool, tool: null }),
    getGeometryDraftContext:()=>{const ids=sharedSelection.read(),s=_cad.session;if(s.hasDocument())return {engine:s,model:s.document,revision:s.document.revision,componentId:ids.at(-1),selectionIds:ids};return {engine:_routeEngine,model:_routeEngine?.getState().model,revision:engineeringDraftRevision(_routeEngine,sharedSelection.revision()),componentId:ids.at(-1),selectionIds:ids};},captureGeometryDraft:()=>_cad.hasDocument()?_selectionBar?.captureDraft():_sharedEdit?.captureDraft(),resumeGeometryDraft:d=>{try{if(d.intent.operation==='native-transform'){_selectionBar.open(d.intent.kind,d.intent);return;}const c=getSelectedComponent();if(_cad.hasDocument()||c?.id!==d.componentId||(!c&&!['topofix','guide-create','annotation-create'].includes(d.intent.operation)))throw Error('Source selection changed');_sharedEdit.open(c,d.intent.operation,d.intent);}catch(e){setViewerStatus(e.message,'error');}},reportGeometryDraft:m=>setViewerStatus(m,'active'),
    get workModes(){return _workModes;},cancelTool:()=>{_sharedEdit?.close();_selectionBar?.close();if(_cad.hasDocument())_cad.retireCommand();else _hudApi?.cancel?.();_viewerUiStore?.dispatch({type:VIEWER_UI_ACTIONS.setActiveTool,tool:null});},onToolChange:fn=>_viewerUiStore?.subscribe(fn),getCadSession: () => _cad.session,getSharedSelection:()=>sharedSelection.read(),getSharedSelectionRevision:()=>sharedSelection.revision(),setSharedSelection:applySharedSelection,setViewerActive:active=>{if(_viewerActive===Boolean(active))return;_viewerActive=Boolean(active);if(!active){if(_cad.hasDocument())_cad.retireCommand();else _hudApi?.cancel?.();_sharedEdit?.close();_selectionBar?.close();_designerCatalogue?.close();_masterDbPopup?.close?.();_cad.layerManager?.close?.();_cad.viewCube?.setVisible?.(false);window.__bm1Dashboard?.hide?.();_viewerUiStore?.dispatch({type:VIEWER_UI_ACTIONS.setPanelVisibility,panelKey:'macro',open:false});}else{const ids=sharedSelection.read();applySharedSelection(ids,ids.at(-1));}_selectionBar?.refresh();},
    commitThreeEditNative: async(command,context={})=>{const s=_cad.session,doc=s.document,renderer=_sceneRenderer;const r=await s.submitCommand(command,{documentId:doc.id,baseRevision:doc.revision,...context});if(s!==_cad.session||r.document!==s.document||renderer!==_sceneRenderer)throw Error('Native publication superseded');renderer.renderCadModel(r.renderModel,{autoFit:false,incremental:true,affectedSourceIds:r.changeSet?.resources?.length?null:r.changeSet?.affectedIds,deferFrame:true});renderer.highlightEntityIds(s.selectionManager?.getIds()||[]);return r;},
    chooseNativeDxfVersion:()=>chooseNativeDxfVersion({session:_cad.session,save:(name,options)=>_cad.saveDxf(name,options),status:m=>setViewerStatus(m,'active')}),
    saveThreeEdit:(format='dxf')=>_cad.hasDocument()?_cad.submitSaveDxf():_engineeringWorkspace.export(format,{asShown:format==='dxf',sourceGraph:_cegGraph,sourceComponents:_components,model:_routeEngine.getState().model}),
    restoreThreeEditProject: async (hydrated,name,sourceCurrent=beginSourceIntent())=>{if(!sourceCurrent())return false;const ok=await _engineeringWorkspace.restoreProject({...hydrated,takeFreshUxmlModelOwnership:true,restoreMeta:{sourceName:name,sourceType:'sjson'},sourceCurrent});if(ok&&sourceCurrent()){_cegGraph=hydrated.project.model.uxmlSource?.graph||null;if(typeof window!=='undefined')window.__cegGraph=_cegGraph;_sceneRenderer.fitAll();}return ok&&sourceCurrent();},
    getCadGripController: () => _cad.gripController,
    getCadGripOverlay: () => _cad.gripOverlay,
    getCadInsertController: () => _cad.insertController,
    getCadAnnotateController: () => _cad.annotateController,
    getCadModifyController: () => _cad.modifyController,
    getCadDraftController: () => _cad.draftController,
    getCadMarqueeController: () => _cad.marqueeController,
    getCadInspectorController: () => _cad.inspectorController,
    newBlankCadDocument: (name) => {beginSourceIntent();return _cad.newBlankDocument(name);},
    undoCad: () => _cad.undo(),
    redoCad: () => _cad.redo(),
    activateCadModifyTool: (t, o) => _cad.activateModifyTool(t, o),
    activateCadDraftTool: (t, o) => _cad.activateDraftTool(t, o),
    activateCadAnnotateTool: (t, o) => _cad.activateAnnotateTool(t, o),
    getCegGraph: () => _cegGraph,
    getComponents,
    getSceneComponents,
    getScenePublicationStats:sceneSnapshots.stats,
    getDomain,
    getSelectedComponent,
    getLastLoadMeta,
    getRouteEngine,
    queryRouteSpatial: (point, options) => _routeSpatial?.query(point, options) || Promise.resolve(null),
    queryRoutePorts: (point, options) => _routeSpatial?.settings?.get().branchSnapping ? _routeSpatial.queryPorts(point, options) : Promise.resolve(null),
    getEditorState,
    setComponents,
    appendComponent,
    appendComponents,
    refreshScene,
    selectComponent,
    openTextModel,
    openGLBFile,
    setViewerStatus,
    ...createViewerEngineeringCommands(getRouteEngine),
    autoBendRoute,
    autoTeeRoute,
    deleteSelectedRouteComponent,openEngineeringGeometryEdit:openCommonGeometryEdit,
    createEditorCommand: (type, payload = {}, meta = {}) => createCommand(type, payload, meta),
    fitAll: () => _sceneRenderer?.fitAll?.(),
    setView: (preset) => _sceneRenderer?.setView?.(preset),
    drawing:()=>_cad,selectionBar:()=>_selectionBar,launchTool:id=>_viewerUiBindings?.activatePalette(id)??false,
    getHudApi:()=>_hudApi,getHudState: () => _hudApi?.getState?.() || null,
    showHudLineMode: () => _hudApi?.showLineMode?.(),
    showHudPolylineMode: () => _hudApi?.showPolylineMode?.(),
    showHudSplineMode: () => _hudApi?.showSplineMode?.(),
    showHudInsertMode: (component,record=null) => _hudApi?.showInsertMode?.(component,record),
    activateModifyTool: (tool) => _hudApi?.activateModifyTool?.(tool),
    getMasterDbState: () => _masterDbStore?.getState?.() || null,
    openMasterDb: () => _designerCatalogue?.open(),
    closeMasterDb: () => {_designerCatalogue?.close();_masterDbPopup?.close?.();},
    prepareCatalogue: (component) => _masterDbResolver?.prepare(component),getCatalogueResolver:()=>_masterDbResolver,
    resolveComponent: (query) => {
      const result = _masterDbResolver?.resolveComponent?.(query) || null;
      emit('debug:trace', { scope: 'masterdb', event: 'RESOLVE_COMPONENT', ok: Boolean(result?.ok), timestamp: Date.now(), details: { query, result } });
      return result;
    },
    getLastResolverResult: () => _masterDbStore?.getState?.()?.lastResolution || null,
    destroy: destroyViewerTab,
  };
}
export function initViewerTab() {
  const container = byId(VIEWER_UI_IDS.canvas);
  const sidePanel = byId(VIEWER_UI_IDS.inspector);
  if (!container) { console.warn('[viewer-tab] Missing viewer canvas container'); return; }
  _sceneRenderer = new SceneRenderer(container);
  _cad.init({
    isViewerActive:()=>_viewerActive,isSharedNativeEditActive:()=>Boolean(_selectionBar?.isOpen()),closeSharedNativeEdit:()=>_selectionBar?.close(),container,
    sidePanel,
    renderer: _sceneRenderer,
    selectComponent,
    setViewerStatus,
    emit,
    setViewerMode,getViewerMode:()=>_viewerUiStore?.getState().activeMode,
    launchPaletteTool: id=>{const other=belongsElsewhere(id,_cad.hasDocument()?'draw':'model');if(other){setViewerStatus(id+' is a tool of the '+other.label+' workspace','error');return false;}return _viewerUiBindings?.activatePalette(id)??false;},
    steelHost:steelConversionHost(()=>_routeEngine),onConvertNative:async(record,isCurrent)=>{const engine=_routeEngine;if(!engine)throw Error('Piping workspace unavailable');const result=await engine.executeAsync(createCommand(CommandTypes.ADD_NATIVE_PIPING,record,{source:'native-cad-conversion'}),{isCurrent:()=>_routeEngine===engine&&isCurrent()});if(!result)throw Error('Source changed before conversion');return result;},
    resetNonCadModel: () => setReference(null),
    emitModelLoaded: (reason, meta) => {
      _lastLoadMeta = buildLoadMeta(reason, meta);
      emit('model-loaded', _lastLoadMeta);
    },
    setActiveViewPresetUi: (preset) => {
      _viewerUiBindings?.setActiveViewPreset?.(preset);
      _cad.viewCube?.setActivePreset?.(preset);
    },
    setActiveToolUi: (tool) => {if(_viewerUiStore?.getState()?.activeTool!==(tool||null))_viewerUiStore?.dispatch({type:VIEWER_UI_ACTIONS.setActiveTool,tool:tool||null});},
    clearActiveToolUi: () => _viewerUiStore?.dispatch({ type: VIEWER_UI_ACTIONS.setActiveTool, tool: null }),
    syncEscModeUi: (mode) => _viewerUiStore?.dispatch({ type: VIEWER_UI_ACTIONS.toggleEscMode, mode }),
    showInspector,isMasterDbOpen: () => Boolean(_designerCatalogue?.isOpen()||_masterDbPopup?.isOpen?.()),
    closeMasterDb: () => {_designerCatalogue?.close();_masterDbPopup?.close?.();},
    syncCadHud: (prompt, tool = null, options = {}) => { _hudApi?.setCadStatus?.(prompt, tool); _cadHudBridge?.sync?.(options); },
    syncDraftAidUi: (kind, enabled, extra = {}) => {
      if (!_viewerUiStore) return;
      if (kind === 'snap') {
        _viewerUiStore.dispatch({ type: VIEWER_UI_ACTIONS.toggleSnap, enabled: Boolean(enabled) });
      } else if (kind === 'ortho') {
        _viewerUiStore.dispatch({ type: VIEWER_UI_ACTIONS.toggleOrtho, enabled: Boolean(enabled) });
      } else if (kind === 'polar') {
        _viewerUiStore.dispatch({
          type: VIEWER_UI_ACTIONS.togglePolar,
          enabled: Boolean(enabled),
          polarIncrementDeg: extra.polarIncrementDeg,
        });
      }
    },
    getMacroTerminal: () => _macroTerminalApi,
  });
  let storage;try{storage=globalThis.localStorage;}catch{}
  const runtimeSettings=createRuntimeSettings({storage,onWarning:message=>appLogger.warn('ENGINEERING_SETTINGS',{message})});
  _cad.session.setRuntimeSettings(runtimeSettings);configureFittingResolution(runtimeSettings.get());
  let previousFittingPolicy=runtimeSettings.get(),fittingEpoch=0,closedFittingPolicy=false;
  const unsubscribeFittings=runtimeSettings.subscribe(next=>{
    const viewChanged=['showPipeInsulation','insulationOpacityPercent','pipeInstanceCapacity','pipeLineCapacity','pipeSpatialCellMm','pipeOverviewThresholdPx','pipeFarThresholdPx','pipeOverviewRadialSegments','pipeOverviewMode','pipeOverviewCapacity','pipeOverviewCellMm'].some(k=>next[k]!==previousFittingPolicy[k]);
    const changed=['bendRadialSegments','bendLongitudinalSegments','reducerRadialSegments','teeRadialSegments','flangeRadialSegments','valveRadialSegments'].some(k=>next[k]!==previousFittingPolicy[k]);
    previousFittingPolicy=next;_sceneRenderer?.invalidatePresentation();if(viewChanged&&_sceneRenderer&&!_cad.hasDocument()){_sceneRenderer.loadComponents(getSceneComponents(),getDomain(),false);}
    if(!changed)return;configureFittingResolution(next);
    const epoch=++fittingEpoch,ids=getSceneComponents().filter(c=>['ELBOW','BEND','REDUCER','CONCENTRIC-REDUCER','ECCENTRIC-REDUCER','TEE','EQUAL-TEE','REDUCING-TEE','FLANGE','BLIND-FLANGE','VALVE','CHECK-VALVE','CONTROL-VALVE','SAFETY-VALVE'].includes(c.type)).map(c=>c.id),domain=getDomain();
    // Only affected fitting meshes are regenerated; yield between bounded units.
    // A current component is looked up at execution, never overwrite newer edits.
    const rebuild=async()=>{for(const id of ids){if(closedFittingPolicy||epoch!==fittingEpoch||_cad.hasDocument()||!_sceneRenderer||!domain)return;
      const component=_sceneRenderer._compIndex.get(id);if(component&&component.id===id)_sceneRenderer.reconcileComponents({updated:[component]},domain);
      await new Promise(resolve=>setTimeout(resolve,0));
    }};
    rebuild().catch(e=>appLogger.warn('FITTING_RESOLUTION',{message:e.message}));
  });
  _disposeFittingPolicy=()=>{closedFittingPolicy=true;fittingEpoch++;unsubscribeFittings();};
  _engineeringScheduler=new EngineeringWorkScheduler({settings:runtimeSettings});
  _engineeringGeometry=new EngineeringGeometryClient({scheduler:_engineeringScheduler,settings:runtimeSettings});
  _sceneRenderer.setEngineeringGeometryClient(_engineeringGeometry,runtimeSettings);
  _routeEngine = createRouteEngine({preparation:{scheduler:_engineeringScheduler,settings:runtimeSettings},liveAuthority:{scheduler:_engineeringScheduler,settings:runtimeSettings}});
  _workModes=createWorkModes({cad:_cad,engine:()=>_routeEngine,workspace:()=>_engineeringWorkspace,beginSourceIntent,hasShownModel:()=>_components.length>0,showReference:setReference,cancelHud:()=>_hudApi?.cancel?.(),select:selectComponent,refresh:refreshScene,openText:openTextModel,openGlb:file=>_viewerUiBindings?.importGlb(file),showOpen:()=>byId(VIEWER_UI_IDS.pcfInput)?.click(),status:setViewerStatus});
  _engineeringWorkspace=attachEngineeringWorkspace({engine:_routeEngine,catalogueResolver:()=>_masterDbResolver,relinkReference:openGLBFile,onPipingPlanView:()=>{if(_workModes.restoreModelView())return;_sceneRenderer?.setView?.('plan');_viewerUiBindings?.setActiveViewPreset?.('plan');_cad.viewCube?.setActivePreset?.('plan');},onRecoverNative:(current=()=>true)=>current()&&_cad.showNativeRecovery(beginSourceIntent),subscribeCad:listener=>_cad.session.subscribe(listener),onSourceIntent:beginSourceIntent,getSelectedId:()=>_selectedComponentId,getComponents:getSceneComponents,onEquipmentView:()=>setViewerMode(VIEWER_UI_MODES.mode3d),onEquipmentSelect:id=>{const c=getSceneComponents().find(row=>row.id===id);if(!c||_cad.hasDocument())return false;selectComponent(c,null,'equipment-3d');showInspector();return true;},onEquipmentFit:()=>_sceneRenderer?.fitAll?.(),onFocusClearance:ids=>!_cad.hasDocument()&&focusClearancePair(_sceneRenderer,ids,(part,pair)=>selectComponent(part,null,'clearance-finding',pair)),onSelectContactSource:id=>{const matches=getSceneComponents().filter(c=>c.id===id);if(matches.length!==1)return false;selectComponent(matches[0],null,'engineering-contact-finding');return true;},runtimeSettings,getSolidSnapshot:(isCurrent,session,pairIds,includeReference,asShown=false)=>{const model=_routeEngine.getState().model,domain=getDomain(),root=includeReference?_sceneRenderer._glbReference.root:null,options={isCurrent,geometryClient:_engineeringGeometry,policy:runtimeSettings.get(),engineeringModel:model,asShown};return pairIds?captureSolidPairCandidates(getSceneComponents(),domain,root,pairIds,options):session?session.captureModel(_components,model,getSceneComponents,domain,root,options):captureSolidContactSnapshot(getSceneComponents(),domain,root,options);},restoreReference:async(ref,current=()=>true)=>{if(!current())return;_sceneRenderer.clearReferenceGLB();setReference(ref);if(ref?.kind==='glb')await _sceneRenderer.loadReferenceGLB(ref,{isCurrent:current});},getExportSnapshot:()=>({sourceGraph:_cegGraph,sourceComponents:_components,model:_routeEngine.getState().model}),scheduler:_engineeringScheduler,getDrawing:()=>_cad.hasDocument()?{document:_cad.getDocument(),primitives:_cad.session.renderModel?.primitives||[],name:_cad.session.sourceName}:null,isCadActive:()=>_cad.hasDocument(),status:setViewerStatus,activate:()=>_workModes.showModel(),onChange:()=>_workModes?.changed(),onRestore:(warnings,meta)=>{_workModes.forgetModelView();selectComponent(null);if(['uxml','pcf'].includes(meta?.sourceType)){setViewerMode(VIEWER_UI_MODES.draft2d);refreshScene('file-import',meta);}else refreshScene('engineering-project');setViewerStatus(warnings.length?(meta?.sourceType==='sjson'?warnings.length+' source warnings — open 3D Edit warnings':warnings.join('; ')):'Engineering project restored',warnings.length?'active':'ok');}});
  _routeSpatial = new RouteSpatialClient({deferUpdates:true,trackPhysicalPorts:true,scheduler:_engineeringScheduler,settings:runtimeSettings,onWarning: message => appLogger.warn('ROUTE_SPATIAL_WORKER', {message})});
  _masterDbStore = createMasterDbStore();
  _masterDbResolver = createDesignerCatalogueResolver(_masterDbStore,preloadPipeSections(createCatalogueLibrary()));
  _designerCatalogue=createDesignerCatalogue({library:_masterDbResolver.library,getSelected:getSelectedComponent,getSourceContext:()=>({active:_viewerActive&&!_cad.hasDocument(),engine:_routeEngine,model:_routeEngine?.getState().model,revision:engineeringDraftRevision(_routeEngine,sharedSelection.revision()),selectionIds:sharedSelection.read()}),...catalogueModelActions({getEngine:()=>_routeEngine,getResolver:()=>_masterDbResolver,getSelected:getSelectedComponent,getSelectionIds:()=>sharedSelection.read(),isCadActive:()=>!_viewerActive||_cad.hasDocument(),status:setViewerStatus}),openOverrides:()=>{if(!_masterDbPopup&&_masterDbStore)_masterDbPopup=createMasterDbPopup({store:_masterDbStore,container:document.body});_masterDbPopup?.open?.();},onStageReplacement:(payload,target)=>{if(_viewerActive&&!_cad.hasDocument()&&getSelectedComponent()?.id===target.id)_sharedEdit.open(target,'catalogue-replace',{payload});},onPreviewReplacement:(payload,target)=>_routeEngine.previewFitting(createCommand(CommandTypes.REPLACE_PIPE_FITTING,payload,{source:'catalogue-replacement-preview'})),onReplace:async(payload,target)=>{const engine=_routeEngine,model=engine.getState().model,ids=JSON.stringify(sharedSelection.read()),current=()=>_viewerActive&&_routeEngine===engine&&engine.getState().model===model&&getSelectedComponent()?.id===target.id&&JSON.stringify(sharedSelection.read())===ids&&!_cad.hasDocument();if(!current())return false;const result=await engine.executePrepared([createCommand(CommandTypes.REPLACE_PIPE_FITTING,payload,{source:'catalogue-replacement'})],{isCurrent:current});if(result)setViewerStatus('Catalogue replacement applied; review physical placement and warnings','active');return Boolean(result);},onInsert:record=>{if(_cad.hasDocument())setViewerStatus('Native CAD drawing retained; use Piping Smart 2D to insert a piping component','active');else if(canStageCatalogueInsertion(_routeEngine?.getState().model,record,getSelectedComponent()))_sharedEdit.open(getSelectedComponent(),'catalogue-insert',{row:record,station:'',direction:''});else _hudApi?.showInsertMode?.(record.component,record);}});
  _masterDbStore.subscribe((state) => {
    emit('debug:trace', { scope: 'masterdb', event: 'STATE_CHANGE', ok: true, timestamp: Date.now(), details: { rowCount: (state.rows || []).length, open: Boolean(state.open), dirty: Boolean(state.dirty), lastResolution: state.lastResolution || null } });
  });
  _routeEngine.subscribe(state => {
    const domain = getDomain();
    if (!_sceneRenderer || !domain) {_routeSpatial?.sync(state.model.routes||[]);return;}
    const diff = _routeRenderSnapshot.diff(state.model),snapshot=captureSceneComponents();
    if (diff.changed) {_sharedEdit?.refresh();
      const result = _cad.hasDocument()?{sourceDrawingShown:true}:_sceneRenderer.reconcileComponents?.(diff, domain, { componentSnapshot:snapshot.read, autoFit: _autoFitEnabled });
      if(_viewerActive&&!_cad.hasDocument())reconcileEngineeringSelection(diff,_selectedComponent,{update:next=>{_selectedComponent=next;openComponentPanel(next);},remove:()=>selectComponent(null,null,'engineering-record-removed')});
      if(!_cad.hasDocument()&&_sceneRenderer._activeHeatmapField!=='none')updateHeatmapLegend(_sceneRenderer._activeHeatmapField,snapshot.read());
      if (!result) { _routeSpatial?.sync(state.model.routes||[]);refreshScene('route-engine-reconcile-fallback', { sourceName: 'route-engine', sourceType: 'route' }); return; }
      emit('debug:trace', { scope: 'viewer', event: 'ROUTE_RENDER_RECONCILE', ok: true, timestamp: Date.now(), details: { diff: summarizeRouteRenderDiff(diff), result } });
    }
    _routeSpatial?.sync(state.model.routes||[]);_routeEngine.scheduleWarmActiveRoute();
    _lastLoadMeta = buildLoadMeta('route-engine-reconcile', { sourceName: 'route-engine', sourceType: 'route', snapshot,reconcile: summarizeRouteRenderDiff(diff) });
    emit('model-loaded', _lastLoadMeta);
  });
  _exposeSceneRenderer(_sceneRenderer);addOverlaySwitches(byId('hifi-menu-display'),{after:byId('hifi-toggle-labels')?.closest('label'),status:setViewerStatus});
  if (sidePanel) clearPanel(sidePanel);
  setViewerStatus('Viewer ready', 'idle');
  _selectionBar=createViewerSelectionBar({container,renderer:_sceneRenderer,cad:()=>_cad,engine:getRouteEngine,selection:()=>sharedSelection.read(),isActive:()=>_viewerActive,components:getSceneComponents,pick:pickDesigner,hud:()=>_hudApi,sharedEdit:()=>_sharedEdit,edit:openCommonGeometryEdit,
    commitDrawing:command=>window.__viewerShell.commitThreeEditNative(command),selectDrawing:id=>applySharedSelection([id],id),selectNone:()=>applySharedSelection([],null),status:setViewerStatus,showModel:()=>byId('hifi-btn-piping')?.click(),openTool:id=>byId('hifi-tool-'+id)?.click(),canPick:canDesignerPick,selectMany:applySharedSelection,resolver:()=>_masterDbResolver});attachObjectLibrary({getEngine:getRouteEngine,status:setViewerStatus,changed:()=>{_sceneRenderer?.invalidatePresentation();document.dispatchEvent(new Event('placed-files-ready'));}});
  _sharedEdit=createSharedEngineeringEditController({onSolid:op=>_selectionBar?.solid(op),stage:container,renderer:_sceneRenderer,getEngine:getRouteEngine,getSelected:getSelectedComponent,getSourceContext:()=>({active:_viewerActive&&!_cad.hasDocument(),engine:_routeEngine,model:_routeEngine?.getState().model,revision:engineeringDraftRevision(_routeEngine,sharedSelection.revision()),selectionIds:sharedSelection.read()}),active:()=>_viewerActive&&!_cad.hasDocument(),status:(message,kind)=>setViewerStatus(message,kind==='error'?'error':'active'),onChange:showInspector,onClose:()=>{if(_hudApi?.getState?.()?.mode==='external-edit')_hudApi?.cancel?.();},onAttachmentChange:()=>{if(_viewerActive&&_selectedComponent&&!_cad.hasDocument())openComponentPanel(_selectedComponent);},querySpatial:(p,o)=>_routeSpatial?.query(p,o),getReferenceRoot:()=>_sceneRenderer?._glbReference?.root,getVisibleComponents:getSceneComponents,onCatalogue:c=>{_sharedEdit?.close();_designerCatalogue?.open(c.type,c.attributes?.ENGINEERING_ATTACHMENT_ID?'replace':'browse');}});
  const topoButton=document.createElement('button');topoButton.type='button';topoButton.className='hifi-btn designer-context-menu';topoButton.dataset.geometryControls='true';topoButton.textContent='TopoFix';topoButton.setAttribute('aria-label','Open shared TopoFix');topoButton.classList.add('workspace-docked-action');(container.parentElement?.querySelector('#hifi-stage-top-left')||container).append(topoButton);const syncTopoButton=()=>{topoButton.hidden=_cad.hasDocument();topoButton.style.display=topoButton.hidden?'none':'';};const unsubscribeTopo=_cad.session.subscribe(syncTopoButton);topoButton.addEventListener('geometry-dispose',unsubscribeTopo,{once:true});syncTopoButton();topoButton.onclick=()=>openCommonGeometryEdit(getSelectedComponent(),'topofix');_disposeDesignerInteractions=installDesignerInteractions(container,{getCanvas:()=>_sceneRenderer?._renderer?.domElement,canPick:canDesignerPick,pick:pickDesigner,select:selectComponent,showInspector,getSelected:getSelectedComponent,onCatalogue:(type,mode)=>_designerCatalogue?.open(type,mode),onInsert:type=>_hudApi?.showInsertMode?.(type),onDelete:deleteSelectedRouteComponent,onFit:()=>_sceneRenderer?.fitAll?.(),onEditEndpoint:comp=>openCommonGeometryEdit(comp,'endpoint'),onEditGeometry:openCommonGeometryEdit,toggle:c=>{const ids=sharedSelection.read(),next=ids.includes(c.id)?ids.filter(id=>id!==c.id):[...ids,c.id];applySharedSelection(next,next.at(-1)||null);},whole:(c,alone)=>_selectionBar.whole(c,alone)});
  _offKeys?.();_offKeys=onKey(onNonCadKeyDown,{late:true});
  _viewerUiStore = createViewerUiStore({
    activeMode: VIEWER_UI_MODES.draft2d, lineDiagramEnabled: false,
    panelVisibility: { leftPalette: true, rightViewbar: true, inspector: true, macro: false, hud: true },
    inspectorSection: 'component', selectedComponentId: null,
  });
  _resizeObserver = new ResizeObserver(() => _sceneRenderer?.onResize());
  _resizeObserver.observe(container);
  _lastLoadMeta = buildLoadMeta('viewer-init', { sourceName: 'viewer-init', sourceType: 'shell' });
  emit('model-loaded', _lastLoadMeta);
  if (typeof window !== 'undefined') {
    window.__viewerShell = getViewerShellApi(); window.__viewerTab = getViewerShellApi(); window.__routeEngine = _routeEngine;
    window.__masterDbStore = _masterDbStore;
  }
  try {
    _hudApi = createHudOrchestrator({ container, shellApi: getViewerShellApi(), isCadActive: () => _cad.hasDocument() });
    if (_hudApi?.getSnapController) _cad.setSnapController(_hudApi.getSnapController());
    _cadHudBridge = createHudCadBridge({ coordinator: _cad, hudApi: _hudApi, getMacroTerminal: () => _macroTerminalApi, setViewerStatus });
    _hudApi.setCadBridge(_cadHudBridge, () => _cad.hasDocument());
    _cadHudBridge.init();
    if (typeof window !== 'undefined') window.__hudApi = _hudApi;
  } catch (err) {
    appLogger.warn('VIEWER_TAB_HUD_INIT_WARN', { message: String(err?.message || err) });
  }
  try {
    _macroTerminalApi = initMacroTerminal({
      container: byId(VIEWER_UI_IDS.macroTray) || container,
      renderer: _sceneRenderer,
      getComponents,
      setComponents,
      getDomain,
      getRouteEngine,
      getCadCoordinator: () => _cad,
      setStatus: (tone, text) => setViewerStatus(text, tone),
      refreshModel: () => refreshScene('macro-terminal', { sourceName: 'macro-terminal', sourceType: 'macro' }),
    });
    if (typeof window !== 'undefined') window.__macroTerminal = _macroTerminalApi;
  } catch (err) {
    appLogger.warn('VIEWER_TAB_MACRO_INIT_WARN', { message: String(err?.message || err) });
  }
  try {
    _viewerUiBindings = initViewerUiBindings(buildViewerUiBindingsConfig());
  } catch (err) {
    appLogger.warn('VIEWER_TAB_UI_BINDINGS_INIT_WARN', { message: String(err?.message || err) });
  }
  const themeSelect = byId(VIEWER_UI_IDS.theme);
  if (themeSelect?.value) {
    _sceneRenderer?.setTheme?.(themeSelect.value);
    _viewerUiStore?.dispatch({ type: VIEWER_UI_ACTIONS.setTheme, theme: themeSelect.value });
  }
  setViewerMode(VIEWER_UI_MODES.draft2d);_routeEngine.warmActiveRoute().catch(()=>{});
  const syncBtn = byId(VIEWER_UI_IDS.incrementalSync);
  if (syncBtn) {
    const syncTitle = () => (_autoFitEnabled ? 'Auto-Fit ON: View will automatically zoom to fit when geometry updates' : 'Auto-Fit OFF: View will not zoom when geometry updates');
    syncBtn.title = syncTitle();
    syncBtn.addEventListener('click', () => {
      _autoFitEnabled = !_autoFitEnabled;
      syncBtn.classList.toggle('active', _autoFitEnabled);
      syncBtn.title = syncTitle();
      setViewerStatus(_autoFitEnabled ? 'Auto-Fit enabled' : 'Auto-Fit disabled', _autoFitEnabled ? 'ok' : 'idle');
    });
  }
}
