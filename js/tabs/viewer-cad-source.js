import {createDwgClient} from '../../runtime/dwg/client.js';
import {bindProjection} from '../../formats/dwg/identity.js';
import {requireDwg,signature,DWG_VERSIONS} from '../../formats/dwg/probe.js';
import {appLogger} from '../debug/logger.js';
import {createSourceIntent} from '../../core/source-intent.js';
export {chooseDwgSave} from '../ui/cad/dwg-save.js';
const dwgClient=createDwgClient();

export function createViewerSourceOpen(retireOtherSources, status) {
  const intent = createSourceIntent();
  let pendingCadOpen = null;
  const setPending = current => {
    pendingCadOpen = current;
    const button = globalThis.document?.getElementById('hifi-btn-cancel-cad-open');
    if (button) button.hidden = !current;
  };
  const begin = () => {
    const current = intent.begin();
    setPending(null);
    dwgClient.cancel();
    retireOtherSources();
    return current;
  };
  return {
    begin,
    trackOpen: setPending,
    async restoreCurrentProject(current,restore){
      if(!current())return false;
      const restored=await restore();
      if(!current())return false;
      if(!restored)status('Open cancelled — previous model retained','idle');
      return Boolean(restored);
    },
    finishOpen(current){if(pendingCadOpen===current)setPending(null);},
    async openCadSource(options) {
      const { current, sourceName } = options;
      const nativeCad=/\.(dwg|dxf)$/i.test(sourceName);
      if(nativeCad)setPending(current);
      try {
        return await openViewerCadSource(options);
      } finally {
        if (nativeCad&&pendingCadOpen === current) setPending(null);
      }
    },
    cancelCadOpen() {
      if (!pendingCadOpen?.()) return;
      begin();
      status('Open cancelled', 'idle');
    },
  };
}

export async function openPreparedViewerDxf(cad, input, sourceName, {
  isCurrent = () => true, bindSource = null, sourceType = 'dxf', stableSource = false,
} = {}) {
  const ctx = cad._ctx;
  if (!ctx || !isCurrent()) return null;
  cad.retireCommand();
  const showStage = (stage, { phase, completed, total } = {}) => {
    if (cad._ctx !== ctx || !isCurrent()) return;
    const progress = Number.isFinite(completed) && total > 0
      ? ' ' + Math.min(100, Math.floor(completed * 100 / total)) + '%' : '';
    ctx.setViewerStatus(stage + (phase ? ' · ' + phase + progress : '') + ' — ' + sourceName, 'active');
  };
  showStage('DXF parsing');
  const prepareView = ctx.renderer?.prepareCadModel ? (model, options) => {
    showStage('First render');
    return ctx.renderer.prepareCadModel(model, { ...options, onProgress: step => showStage('First render', step) });
  } : null;
  const result = await cad.session.loadDxfAsync(input, sourceName, {
    isCurrent, bindSource, stableSource, prepareView, onProgress: step => showStage('DXF parsing', step),
  });
  try {
    if (cad._ctx !== ctx || cad.session.document !== result.document) return null;
    return cad._publishOpenedDxf(result, sourceName, sourceType);
  } finally {
    result.prepared?.dispose?.();
  }
}

async function prefixOf(input){
  if(input instanceof Blob)return new Uint8Array(await input.slice(0,6).arrayBuffer());
  if(input instanceof ArrayBuffer||ArrayBuffer.isView(input))return new Uint8Array(input.buffer||input,input.byteOffset||0,Math.min(6,input.byteLength));
  return new TextEncoder().encode(String(input).slice(0,6));
}
// Return true for a recognized native CAD input even if superseded. The caller
// must not fall through to unrelated PCF/UXML parsing for cancelled CAD input.
export async function openViewerCadSource({input,sourceName,cad,current,active,status}){
  const lower=String(sourceName||'').toLowerCase(),isDxf=lower.endsWith('.dxf'),isDwg=lower.endsWith('.dwg');
  if(!isDxf&&!isDwg)return false;
  const mislabeled=isDxf&&DWG_VERSIONS.includes(signature(await prefixOf(input)));
  if(isDwg||mislabeled){
    if(!active())return true;
    status('DWG read — '+sourceName,'active');
    const file=input instanceof Blob?input:new File([input],sourceName);
    const bytes=await file.arrayBuffer();requireDwg(bytes);
    if(!current())return true;
    const result=await dwgClient.run('open',{bytes},{transfer:[bytes]});
    if(mislabeled)result.issues.push({code:'EXTENSION_MISMATCH',stage:'probe',outcome:'unknown',message:'Binary DWG signature found in file named .dxf'});
    if(!active())return true;
    const opened=await cad.openDxfAsync(result.projection,mislabeled?sourceName.replace(/\.dxf$/i,'.dwg'):sourceName,{isCurrent:active,sourceType:'dwg',stableSource:true,bindSource:doc=>{
      const mapping=bindProjection(doc,result.inventory,result.sourceSha256);
      return {file,sourceSha256:result.sourceSha256,version:result.version,projection:result.projection,readerOnly:result.readerOnly===true,
        inventory:result.inventory,issues:[...result.issues,...mapping.issues],byEditorId:mapping.byEditorId,originalContentStateId:doc.contentStateId};
    }});
    if(opened&&current()){
      const readOnly=opened.document.readOnly;
      status(readOnly?'DWG '+result.version+' — invalid/read-only projection; original retained, do not treat as editable':
        'DWG '+result.version+' — '+opened.document.entities.length+' editable projection entities; native retention unverified'+(mislabeled?' — .dxf extension corrected from binary signature':''),readOnly?'error':'active');
    }
    return true;
  }
  const source=input instanceof Blob?new Uint8Array(await input.arrayBuffer()):input;
  if(!current())return true;
  const opened=await cad.openDxfAsync(source,sourceName,{isCurrent:active});
  if(opened&&current())appLogger.info('VIEWER_TAB_OPEN_DXF_NATIVE_DONE',{sourceName,entityCount:opened.document.entities.length,primitiveCount:opened.renderModel.primitives.length});
  return true;
}
