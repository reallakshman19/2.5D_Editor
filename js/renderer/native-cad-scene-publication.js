import * as THREE from 'three';
import {captureCadRenderPublication,canPublishAffectedCad} from './cad-render-publication.js';
import {drainCadSteps,runCadSteps} from '../../core/cad-work-slices.js';
import {CadTextAtlas} from './cad-text-atlas.js';
import {CadPlanarMeshPages} from './cad-planar-mesh-pages.js';
import {partitionCadWithHatches} from './cad-hatch-publication.js';
import {CadNativeLinePages,partitionCadLines} from './cad-native-line-pages.js';
import {buildCadScene,buildCadSceneSteps} from './cad-scene-builder.js';
import {reconcileCadScene} from './cad-scene-reconcile.js';
import {applyCadHeatmap} from '../ui/heatmap.js';
// Both canvases can reuse classification for the identical authoritative revision.
// GPU buffers and mutable selection remain independently owned. Never cache
// construction lines, whose clipped points can mutate with drawing extents.
const partitions=new WeakMap();
export function partitionNativePublication(model){return drainCadSteps(partitionNativePublicationSteps(model));}
function* partitionNativePublicationSteps(model){
 const rows=model?.primitives,source=model?.sourceDocument,revision=source?.revision,documentId=source?.documentId;
 if(!Array.isArray(rows)||!documentId||!Number.isFinite(revision))return yield* partitionCadWithHatches(rows);
 const previous=partitions.get(rows);
 if(previous?.documentId===documentId&&previous.revision===revision)return previous.value;
 const value=yield* partitionCadWithHatches(rows);if(!rows.some(p=>p.unbounded))partitions.set(rows,{documentId,revision,value});return value;
}
// The staged scene has its own atlas and GPU objects. The current drawing stays
// authoritative and visible until the entire candidate is ready to commit.
export async function prepareNativeCadScene(renderer,model,{isCurrent,onProgress,yieldControl,clock}={}){
 const theme=renderer._theme,labelsVisible=renderer._labelsVisible,heatmap=renderer._activeHeatmapField;
 const capacity=renderer._engineeringSettings?.get().nativeCadPageCapacity??256;
 const atlas=new CadTextAtlas(THREE,{maxTextureSize:renderer._renderer?.capabilities?.maxTextureSize||4096}),root=new THREE.Group(),planar=new CadPlanarMeshPages();
 let pages=null,other=[],adopted=false,disposed=false;
 const dispose=()=>{if(adopted||disposed)return;disposed=true;pages?.clear();planar.clear(r=>renderer._disposeObjectTree(r));renderer._disposeObjectTree(root);atlas.dispose();};
 const current=()=>!renderer._disposed&&(!isCurrent||isCurrent());
 function* steps(){
  const parts=(!heatmap||heatmap==='none')?yield* partitionNativePublicationSteps(model):{lines:[],other:model.primitives||[]};other=parts.other;
  if(parts.lines.length){pages=new CadNativeLinePages(parts.lines,theme,capacity,{defer:true});yield* pages.initializeSteps(parts.lines);}
  yield* buildCadSceneSteps({...model,primitives:other},THREE,{root,theme,labelsVisible,textAtlas:atlas});
  if(!heatmap||heatmap==='none')yield* planar.packSteps(root,capacity,r=>renderer._disposeObjectTree(r));
 }
 try{await runCadSteps(steps(),{isCurrent:current,onProgress,yieldControl,clock});return {model,theme,labelsVisible,heatmap,capacity,atlas,root,planar,pages,other,dispose,adopt(){adopted=true;},matches(){return !disposed&&!renderer._disposed&&renderer._theme===theme&&renderer._labelsVisible===labelsVisible&&renderer._activeHeatmapField===heatmap&&(renderer._engineeringSettings?.get().nativeCadPageCapacity??256)===capacity;}};}catch(error){dispose();throw error;}
}
export function publishNativeCadScene(renderModel, options = {}) {
    const capacity=this._engineeringSettings?.get().nativeCadPageCapacity??256;
    const pagePolicyChanged=!!this._cadLinePages&&this._cadLinePages.capacity!==capacity;
    if(pagePolicyChanged)options={...options,incremental:false};
    const hasGlobalDependency=Boolean(this._lastCadModel?.hasUnboundedProjection);
    if(options.incremental&&canPublishAffectedCad(this._lastCadModel,renderModel,options.affectedSourceIds)&&this._isCadMode&&this._cadLinePages&&(!this._activeHeatmapField||this._activeHeatmapField==='none')&&this._cadLinePages.reconcileAffected(renderModel,options.affectedSourceIds)){this._lastCadModel=captureCadRenderPublication(renderModel,{knownBounded:true});this.updateGrid();if(options.deferFrame)this.invalidatePresentation();else this.renderNow();return this._cadLinePages.root;}
    let prepared=options.prepared;if(prepared&&(prepared.model!==renderModel||!prepared.matches())){prepared.dispose();prepared=null;}
    const {lines,other}=prepared?{lines:prepared.pages?[...prepared.pages.entries.values()].map(e=>e.prim):[],other:prepared.other}:(!this._activeHeatmapField||this._activeHeatmapField==='none')?partitionNativePublication(renderModel):{lines:[],other:renderModel?.primitives||[]};
    const batchable=lines.length>0,prior=this._cadUnbatchedPrimitives;
    if(options.incremental&&!hasGlobalDependency&&this._isCadMode&&this._cadLinePages&&batchable&&prior?.length===other.length&&prior.every((p,i)=>p===other[i])){this._cadLinePages.reconcile(lines);this._lastCadModel=captureCadRenderPublication(renderModel);this.updateGrid();this._cadLinePages.select(this._selectedEntityIds||[]);if(options.deferFrame)this.invalidatePresentation();else this.renderNow();return this._cadLinePages.root;}
    if(options.incremental&&!hasGlobalDependency&&!batchable&&this._isCadMode&&!this._cadLinePages&&!this._cadPlanarPages&&(!this._activeHeatmapField||this._activeHeatmapField==='none')){const root=reconcileCadScene(this,renderModel,THREE,buildCadScene);if(root)return root;}
    this.clear({keepReference:true});
    this._isCadMode = true;this._syncCadOverlays();
    this._lastCadModel = captureCadRenderPublication(renderModel);
    this._lastComponents = null;
    this._lastDomain = null;
    this._applyControlsForProfile(this._visualProfile);
    if(prepared){this._cadTextAtlas?.dispose();this._cadTextAtlas=prepared.atlas;prepared.adopt();}else this._cadTextAtlas?.beginPass({ theme: this._theme, reset: options.resetTextAtlas === true || (options.autoFit !== false && (this._cadTextAtlas?.pageCount || 0) >= 2) });
    if(batchable){this._cadLinePages=prepared?.pages||new CadNativeLinePages(lines,this._theme,capacity);this._cadUnbatchedPrimitives=other;this._meshGroup.add(this._cadLinePages.root);}
    const cadGroup = prepared?.root||buildCadScene({...renderModel,primitives:other}, THREE, { ...options, theme: this._theme, labelsVisible: this._labelsVisible, textAtlas: this._cadTextAtlas });
    const planar=prepared?.planar||new CadPlanarMeshPages();
    if(!prepared&&(!this._activeHeatmapField||this._activeHeatmapField==='none'))drainCadSteps(planar.packSteps(cadGroup,capacity,r=>this._disposeObjectTree(r)));
    if(planar.stats.pages){this._cadPlanarPages=planar;this._meshGroup.add(planar.root);}
    if(batchable||this._cadPlanarPages)cadGroup.name='cad-unbatched-root';this._meshGroup.add(cadGroup);
    cadGroup.traverse((node) => {
      if (node.userData && (node.userData.compId || node.userData.sourceEntityId)) {
        const id = node.userData.sourceEntityId || node.userData.compId;
        this._meshIndex.set(node.uuid, node.userData);
        this._compIndex.set(id, node.userData);
      }
    });
    if (options.autoFit !== false) {
      const box = this._sceneBoundsBox();
      if (box) this.fitBox(box, 0.04);
      else this.fitAll();
    }
    this.updateGrid();
    this._labelGroup.visible = this._labelsVisible;
    if (this._activeHeatmapField && this._activeHeatmapField !== 'none') {
      applyCadHeatmap(this._meshGroup, this._activeHeatmapField);
    }
    if (this._selectedEntityIds?.length) {
      this._highlightEngineeringIds(this._highlighter,this._selectedEntityIds);
    }
    if(options.deferFrame)this.invalidatePresentation();else this.renderNow();
    return this._cadLinePages?.root||cadGroup;
  }

// Exact page bounds are already maintained for picking; do not traverse every
// batched mesh on each grid update or fit. Other source objects and symbols
// retain the normal Three world-transform bounds calculation.
export function nativeCadSceneBounds(renderer){
 const pages=renderer._cadLinePages,box=pages?.bounds();if(!box)return null;
 for(const root of renderer._meshGroup.children)if(root!==pages.root)box.expandByObject(root);
 if(renderer._symbolGroup.children.length)box.expandByObject(renderer._symbolGroup);
 return box.isEmpty()?null:box;
}
