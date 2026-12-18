import {RenderModel} from '../../formats/dxf/render/dxf-geometry-sampler.js';
import {DxfRenderAdapter} from '../../formats/dxf/render/dxf-render-adapter.js';
import {forkStableLineProjection,tryStableLineProjection} from '../../core/commands/cad/stable-line-projection.js';
const lineChanges=new Set(['MOVE','UNDO_MOVE','GRIP_EDIT_START','GRIP_EDIT_END','GRIP_EDIT_MID']);
/** The acknowledged checkpoint, not the UI command, is the source of truth.
 * Reuse the existing canonical projection only for stable root LINE edits.
 * Every structural/resource/visibility/ambiguous change uses normal worker pages. */
export function projectAcknowledgedLines(authority,document,change){
 const prior=authority.document,cache=authority._renderCache,old=cache?.model,ids=new Set(change?.affectedIds||[]);
 if(!old||cache.canonical!==true||cache.revision!==prior.revision||document.id!==prior.id||document.revision!==prior.revision+1||document.entities.length!==prior.entities.length||!ids.size||!lineChanges.has(change.commandName)||change.resources?.length||change.added?.length||change.deleted?.length||change.modified?.length!==ids.size)return null;
 const roots=[];
 for(const id of ids){const a=prior.entityIndex.get(id),b=document.entityIndex.get(id);if(a?.type!=='LINE'||b?.type!=='LINE'||a.definitionId||b.definitionId||b.state?.deleted||a.space!==b.space||a.layerId!==b.layerId)return null;roots.push(b);}
 const partial=Object.create(document);partial.entities=roots;
 const next=new RenderModel({sourceDocument:{...old.sourceDocument,revision:document.revision},bounds:old.bounds,stats:structuredClone(old.stats),layers:structuredClone(old.layers),diagnostics:structuredClone(old.diagnostics),primitives:old.primitives,primitivesByEntityId:new Map(old.primitivesByEntityId),primitivesByLayer:new Map(old.primitivesByLayer)});
 if(!forkStableLineProjection(old,next)||!tryStableLineProjection(next,DxfRenderAdapter.buildRenderModel(partial),ids))return null;
 return {model:next,changedCount:ids.size};
}
