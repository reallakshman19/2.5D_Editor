import {lastOptions,keepOptions} from './last-options.js';
import {isButtWeld} from '../../core/engineering/valve-end.js';
import {REDUCER_LOCAL_CENTRE} from '../../core/engineering/reducer-fit-mode.js';
import {ownWorkspaceDialog} from './workspace-overlay-lifecycle.js';
import {nominalSizeReading,nominalSizeLabel} from '../../core/engineering/nominal-size.js';
import {captureCatalogueSource} from '../../editor/catalogue-source-custody.js';
import {renderTerminalPreview,physicalTerminalPreview} from './designer-terminal-preview.js';
import {appendCataloguePipeAuthoring} from './catalogue-pipe-authoring.js';
import {appendCatalogueJoint} from './catalogue-joint-authoring.js';
import {appendCatalogueOutlet} from './catalogue-outlet-authoring.js';
import {appendFlangedAssemblyPlanner} from './catalogue-assembly-planner.js';
import {createLatestPreviewQueue} from './latest-preview-queue.js';
import {appendCatalogueBodyAuthoring} from './catalogue-body-authoring.js';
import {appendFlangeSourcePlacement} from './flange-source-placement.js';
import {appendReducerEndSourceControls} from './reducer-end-source-controls.js';
import {useMatchingPipeEndWalls,useMatchingPipeEndOds} from '../../data/catalogue/pipe-end-authority.js';
import {createDiscoveryIndex,contextCompatibility,preferredRecordComponent} from '../../data/catalogue/discovery.js';
import {catalogueReplacement,gateLayoutComparison} from '../../data/catalogue/replacement.js';
import {PCD_FAMILIES,familyForComponent} from '../../data/catalogue/source-pin.js';
import {catalogueSourceUrl} from '../../core/engineering/catalogue-source-link.js';
const node=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
function addSourceLink(host,label,revision,row){
 const href=catalogueSourceUrl(revision,row.source,row.sourceRow);if(!href)return;
 const link=node('a',label);link.href=href;link.target='_blank';link.rel='noopener';host.append(link);
}
const option=(value,label=value)=>{const e=node('option',label);e.value=value;return e;};
const insertable=new Set(['ELBOW','TEE','VALVE','FLANGE','REDUCER','SUPPORT']);
// WT-01 E-20: olet rows name the outlet size and its schedule or class.
// The pinned rows write fractions as 0+1/2 or 1+1/2.
const npsText=v=>String(v).replace(/^0\s*\+\s*/,'').replace(/\s*\+\s*/,'-');
const label=r=>r.component==='OLET'?[r.component,r.subtype,'outlet '+[r.nominalNps?'NPS '+npsText(r.nominalNps):'',r.size?'(DN '+r.size+')':''].filter(Boolean).join(' '),(r.schedule||r.scheduleOrRating||r.rating)?'SCH/class '+(r.schedule||r.scheduleOrRating||r.rating):'',r.materialGrade].filter(Boolean).join(' · '):[r.component,r.subtype,r.size?'DN '+r.size:'',r.nominalNps?'NPS '+npsText(r.nominalNps):'',r.branchSize?'× DN '+r.branchSize:'',r.angle!=null?r.angle+'°':'',r.rating?'CL '+r.rating:'',r.schedule?'SCH '+r.schedule:'',r.smallSchedule?'Small-end SCH '+r.smallSchedule:'',(r.component==='VALVE'&&isButtWeld(r.endType)?'Facing: N/A':r.facing),r.endType,r.materialGrade].filter(Boolean).join(' · ');
export function createDesignerCatalogue({library,getSelected,getSourceContext,onInsert,onApplyPipe,onCreatePipe,getCatalogueClasses,onAssembly,onBranchOutlet,onPreviewBranchPipe,openOverrides,onPreviewReplacement,onReplace,onStageReplacement}){
 let dialog=null,epoch=0;
 const previewQueue=createLatestPreviewQueue();
 function close(){epoch++;previewQueue.clear();const d=dialog;dialog=null;if(d?.open)d.close();d?.remove();}
 function open(component=null,mode='browse'){
  close();const d=dialog=node('dialog');d.className='designer-catalogue';d.setAttribute('aria-label','Component catalogue');
  const title=node('h2','Component catalogue'),note=node('p','PipeComponentData · source-backed records. Select a record to inspect its real dimensions.');
  const family=node('select'),search=node('input'),size=node('input'),subtype=node('select'),results=node('div'),source=node('div'),pager=node('div'),status=node('p');
  const selection=getSelected?.(),contextSize=selection?.attributes?.SIZE,sourceCurrent=captureCatalogueSource(getSourceContext);
  const savedTeeReference=selection?.metadata?.teeCatalogueReference;if(savedTeeReference?.status==='REFERENCE_ONLY')note.textContent+=' Saved reference: '+savedTeeReference.recordId+'. Reference only; weld fit not verified.';
  const staleMessage='Source model or selection changed — reopen catalogue to apply to the current geometry. Browsing remains available.';
  // WT-01 E-17: show the stale message beside the pressed button and disable the apply actions.
  const requireSource=()=>{if(dialog===d&&sourceCurrent())return true;const pressed=document.activeElement;const existing=source.querySelector('.designer-catalogue-stale');
   if(pressed&&source.contains(pressed)){const m=existing||node('p');m.className='designer-catalogue-stale';m.setAttribute('role','alert');pressed.after(m);m.textContent=staleMessage;status.textContent='Catalogue browsing remains available.';}else if(!existing)status.textContent=staleMessage;
   for(const b of source.querySelectorAll('button'))b.disabled=true;return false;};
  family.setAttribute('aria-label','Catalogue family');family.append(...PCD_FAMILIES.map(x=>option(x)));
  let initialType=component||selection?.type;
  // A selected part decides what is shown. Without one, the catalogue opens as it was left.
  let kept=initialType?null:lastOptions('catalogue',{family:'PIPE',size:'',subtype:'',facets:{}});
  family.value=familyForComponent(initialType)||kept?.family||'PIPE';if(!family.value)family.value='PIPE';
  search.type='search';search.placeholder='Search type, alias, schedule, class';search.setAttribute('aria-label','Catalogue search');
  size.placeholder='DN200 or NPS8';size.setAttribute('aria-label','Catalogue nominal size');size.value=contextSize??kept?.size??'';
  subtype.setAttribute('aria-label','Catalogue type');status.setAttribute('aria-live','polite');
  const controls=node('div');controls.className='designer-catalogue-controls';const compatToggle=node('input');compatToggle.type='checkbox';compatToggle.setAttribute('aria-label','Hide conflicting catalogue records');const compatLabel=node('label','Hide conflicting records ');compatLabel.append(compatToggle);const sizeHint=node('span');sizeHint.setAttribute('data-testid','catalogue-size-reading');sizeHint.className='designer-catalogue-size-reading';controls.append(family,size,sizeHint,subtype,search,compatLabel);
  const facets=node('div');facets.className='designer-catalogue-controls';
  const facetInputs=new Map();for(const [key,label] of [['component','Component'],['rating','Class'],['schedule','Schedule'],['smallSchedule','Small-end schedule'],['endType','End type'],['facing','Facing'],['branchSize','Branch size'],['angle','Angle'],['materialGrade','Material grade']]){const sel=node('select');sel.setAttribute('aria-label','Catalogue '+label);sel.append(option('','All '+label));facetInputs.set(key,{sel,label});facets.append(sel);}
  const facingInput=facetInputs.get('facing').sel;
  const notApplicable=node('span','Facing: N/A for butt-weld valves');notApplicable.hidden=true;notApplicable.setAttribute('role','status');facets.append(notApplicable);
  function updateFacingFacet(){
   const bw=family.value==='VALVE'&&isButtWeld(facetInputs.get('endType').sel.value);
   if(bw)facingInput.value='';
   facingInput.disabled=bw;
   facingInput.hidden=bw||facingInput.options.length<=1;
   notApplicable.hidden=!bw;
  }
  const useContext=node('button','Use selected pipe context'),clearFacets=node('button','Clear filters');useContext.type=clearFacets.type='button';facets.append(useContext,clearFacets);
  const cols=node('div');cols.className='designer-catalogue-columns';cols.append(results,source);results.className='designer-catalogue-results';
  const closeButton=node('button','Close'),overrides=node('button','Project overrides');closeButton.onclick=close;overrides.onclick=()=>{close();openOverrides?.();};
  let rows=[],page=0,selected=null,index=createDiscoveryIndex([]),inspectEpoch=0,loadState='loading',layoutNotice='';
  const setLoadState=state=>{loadState=state;d.dataset.catalogueState=state;};
  const limit=node('select');limit.setAttribute('aria-label','Catalogue results per page');limit.append(...[20,50,100].map(x=>option(String(x))));pager.append(limit);
  const prev=node('button','Previous'),next=node('button','Next'),pageLabel=node('span');pager.className='designer-catalogue-pager';pager.append(prev,pageLabel,next);
  function inspect(r){
   previewQueue.clear();const ticket=++inspectEpoch;selected=r;source.replaceChildren(node('h3',r.component+' '+r.subtype),node('p',label(r)),node('p',r.dataStatus||'Source status unspecified'));
   if(r.usage==='LAYOUT_ONLY'){
    const spec=r.referenceOnly,refMass=spec?.buttWeldKg?.value,alternative=spec?.alternateSource;
    source.append(node('p','Layout only. No approved bore, weld-end detail or installed dry mass.'),
     node('p','Weld-end to weld-end: '+r.length+' mm · Class '+r.rating),
     node('p','Catalogue mass: '+refMass+' kg (reference only; not assigned to MTO)'),
     node('p',r.source+' · row '+r.sourceRow+' · BW-F/F'),
     node('p','Alternate source: '+alternative?.length?.value+' in · '+alternative?.source+' · row '+alternative?.line));
    addSourceLink(source,'Open pinned BW source row',r.revision,r);
    if(!onPreviewReplacement||!gateLayoutComparison(r,selection,'keep')){
     source.append(node('p','Select an existing NPS 8 butt-weld gate of the same class, or with no class assigned, to preview the fit.'));return;
    }
    const modeField=node('select'),button=node('button','Preview layout fit'),result=node('p'),diagram=node('div');
    modeField.setAttribute('aria-label','Layout reference placement');modeField.append(option('keep','Keep current weld ends'),option('centre','Keep valve centre'));
    button.type='button';result.setAttribute('aria-live','polite');
    source.append(modeField,button,result,diagram);
    const current=()=>dialog===d&&inspectEpoch===ticket&&r===selected&&sourceCurrent();
    modeField.onchange=()=>{previewQueue.clear();result.textContent='';diagram.replaceChildren();};
    button.onclick=()=>{
     if(!requireSource())return;
     result.textContent='Preparing read-only comparison…';diagram.replaceChildren();
     const payload=gateLayoutComparison(r,selection,modeField.value);
     previewQueue.submit(()=>onPreviewReplacement(payload,selection),p=>{
      if(!current())return;
      if(!p||!p.placement){result.textContent='Comparison unavailable; model unchanged.';return;}
      result.textContent='Preview span '+p.placement.installedLengthMm.toFixed(1)+' mm · catalogue '+r.length+' mm. Model unchanged. '+p.warnings.join('; ');
      if(p.preparedRoutes)renderTerminalPreview(diagram,physicalTerminalPreview({routes:p.beforeRoutes||[]},{routes:p.preparedRoutes},payload.routeId),{includeIso:true});
     },err=>{if(current())result.textContent=err.message;});
    };
    return;
   }
   const raw=library.raw(r.id),items=node('dl');items.className='designer-catalogue-fields';
   for(const [k,v] of Object.entries(r))if(typeof v==='number'&&k!=='angle'){items.append(node('dt',k),node('dd',String(v)));}
   const rawFields=node('details');rawFields.append(node('summary','Original source dimensions'),node('pre',JSON.stringify({dimensions:raw?.dimensions,weights:raw?.weights,valueBasis:raw?.valueBasis},null,2)));
   source.append(items,node('p',r.source||'Source unspecified'),node('small',[r.id,r.datasetVersion||'Version unspecified'].join(' · ')),node('p','Material grade: '+(r.materialGrade||'Not specified by source')),rawFields);
   if(r.placementHold){
    const h=r.placementHold;
    const warning=node('p','Placement unavailable: the catalogue weld-neck length ('+h.suppliedMm+' mm) matches the stud-bolt column ('+h.matchingStudColumns.join(', ')+'). The weld-neck column reads '+h.weldNeckColumnMm+' mm. Neither value is assigned to the model.');
    warning.setAttribute('role','status');source.append(warning);
    addSourceLink(source,'Inspect the pinned source row',r.revision,h);
    return;
   }
   if(library.hasConflict(r.id))source.append(node('p','Upstream source conflict: selected canonical record must be reviewed.'));
   const compat=contextCompatibility(r,selection?.attributes);if(compat.conflicts.length)source.append(node('p','Context differs: '+compat.conflicts.join(', ')));if(compat.unknown.length)source.append(node('p','Not specified in source: '+compat.unknown.join(', ')));
   const wallChoice=node('input'),odChoice=node('input');wallChoice.type=odChoice.type='checkbox';const side=node('select');side.setAttribute('aria-label','Eccentric flat side');side.append(option('','Choose flat side'),...['X+','X-','Y+','Y-','Z+','Z-'].map(x=>option(x)));if(r.component==='REDUCER'){const label=node('label','Explicitly adopt matching pipe-end wall dimensions (not certified fitting wall) ');label.append(wallChoice);const detail=node('details');detail.append(node('summary','Matching pipe-end provenance'),node('pre',JSON.stringify({ends:r.matingPipeEnds,warnings:r.matingPipeWarnings},null,2)));const odLabel=node('label','Explicitly adopt matching pipe-end OD (preserve original fitting source) ');odLabel.append(odChoice);source.append(detail,label,odLabel);if(/ECC/i.test(r.subtype))source.append(side);}const current=()=>dialog===d&&ticket===inspectEpoch&&selected===r;let refreshEndPreview=()=>{};const chooseEnds=r.component==='REDUCER'?appendReducerEndSourceControls(source,r,library,current,()=>refreshEndPreview()):x=>x;const authorBody=appendCatalogueBodyAuthoring(source,r,()=>refreshEndPreview());const placeFlange=appendFlangeSourcePlacement(source,r,()=>refreshEndPreview());const chosenRow=()=>{const selected=odChoice.checked?useMatchingPipeEndOds(r):r;const explicit=chooseEnds(selected);return placeFlange(authorBody(wallChoice.checked?useMatchingPipeEndWalls(explicit):explicit));};const replacement=catalogueReplacement(r,selection);
   const jointApply=async(...args)=>{if(!requireSource())return false;const ok=await onAssembly?.(...args);if(ok&&dialog===d)close();return ok;};
   if(mode!=='replace'&&r.component==='PIPE'&&onCreatePipe)appendCataloguePipeAuthoring(source,r,async(...args)=>{if(!requireSource())return false;const ok=await onCreatePipe(...args);if(ok&&dialog===d)close();return ok;},current,library,getCatalogueClasses?.()||[]);
   if(mode!=='replace')appendCatalogueJoint(source,r,library,selection,onAssembly?jointApply:null,current);
   if(mode!=='replace'&&onBranchOutlet)appendCatalogueOutlet(source,r,library,selection,async(...args)=>{if(!requireSource())return false;const ok=await onBranchOutlet(...args);if(ok&&dialog===d)close();return ok;},current,(...args)=>requireSource()?onPreviewBranchPipe?.(...args):Promise.resolve({row:null,warnings:['Source changed; reopen catalogue']}));
   if(mode==='replace'&&replacement&&onReplace){
    const status=node('p','Preparing existing-port comparison…'),button=node('button','Replace at existing ports'),modeSelect=node('select'),networkView=node('div');
    modeSelect.setAttribute('aria-label','Replacement placement');
    for(const [value,label] of [['keep','Keep ports / unresolved if different'],['auto','Automatic feasible fit'],['inlet','Fix inlet, adjust outlet pipe'],['centre','Fix centre, adjust both pipes'],['outlet','Fix outlet, adjust inlet pipe']])modeSelect.append(option(value,label));
    if(r.component==='REDUCER'&&selection?.type==='REDUCER'&&/^CONC/i.test(r.subtype)){
     modeSelect.append(option(REDUCER_LOCAL_CENTRE,'Fix centre locally; keep support and olet stations'));
    }
    if(r.component==='FLANGE'&&r.subtype==='BLIND')modeSelect.append(option('close-inlet','Close inlet; retain separate outlet pipe'));
    const controlledTee=r.component==='TEE',reference=controlledTee&&selection?.type==='TEE'?node('button','Keep existing geometry and save reference'):null;
    button.type='button';source.append(modeSelect,status,networkView,button);
    if(reference){reference.type='button';source.append(node('p','A saved reference does not verify weld fit or change geometry, catalogue assignment, or material quantities.'),reference);}
    let stage=null;
    let previewEpoch=0;
    const request=()=>{const p=catalogueReplacement(chosenRow(),selection).payload;return {...p,fields:{...p.fields,...(side.value?{eccentricFacing:side.value}:{})},placementMode:modeSelect.value};};
    function preview(){
     const generation=++previewEpoch,mode=modeSelect.value;button.textContent=mode==='keep'?'Replace at existing ports':'Replace using selected placement';
     button.disabled=controlledTee||mode===REDUCER_LOCAL_CENTRE;if(controlledTee&&stage)stage.disabled=true;if(!sourceCurrent()){status.textContent='Source changed - reopen catalogue';return;}status.textContent='Preparing physical fit.';
     let payload;try{payload=request();}catch(e){status.textContent=e.message;return;}previewQueue.submit(()=>onPreviewReplacement?.(payload,selection),p=>{if(dialog!==d||ticket!==inspectEpoch||selected!==r||generation!==previewEpoch||!sourceCurrent())return;const span=p?.placement;if(controlledTee){button.disabled=!(p?.teeFit?.ok&&p?.geometryStatus==='SPAN_MATCHED');if(stage)stage.disabled=button.disabled;}else if(mode===REDUCER_LOCAL_CENTRE)button.disabled=p?.geometryStatus!=='SPAN_MATCHED';if(p?.preparedRoutes?.length)renderTerminalPreview(networkView,physicalTerminalPreview({routes:p.beforeRoutes||[]},{routes:p.preparedRoutes},payload.routeId),{includeIso:true});else networkView.replaceChildren();status.textContent=p?`${p.portCount} physical ports. ${span?`Installed ${span.installedLengthMm.toFixed(3)} mm; nominal ${span.nominalLengthMm??'unknown'} mm. `:''}${span?.mode?'Placement: '+span.mode+'. ':''}${p.geometryStatus||''} ${p.teeFaceSummary||''} ${p.warnings.join('; ')}`:'Preview unavailable; review physical placement.';},e=>{if(dialog===d&&ticket===inspectEpoch&&generation===previewEpoch)status.textContent=e.message;});
    }
    if(onStageReplacement){stage=node('button','Preview replacement in 3D');stage.type='button';stage.onclick=()=>{try{if(stage.disabled||!current()||!requireSource())return;const payload=request();close();onStageReplacement(payload,selection);}catch(e){status.textContent=e.message;}};source.append(stage);}
    modeSelect.onchange=preview;side.onchange=preview;wallChoice.onchange=preview;odChoice.onchange=preview;refreshEndPreview=preview;preview();
    if(reference)reference.onclick=async()=>{try{if(!current()||!requireSource())return;reference.disabled=true;const applied=await onReplace({...request(),placementMode:'keep',catalogueTeeAction:'reference-only'},selection);if(applied&&dialog===d)close();else status.textContent='Selection or model changed; reopen catalogue for current target.';}catch(e){status.textContent=e.message;}finally{reference.disabled=false;}};
    button.onclick=async()=>{try{if(button.disabled||!current()||!requireSource())return;const applied=await onReplace(request(),selection);if(applied&&dialog===d)close();else status.textContent='Selection or model changed; reopen catalogue for current target.';}catch(e){status.textContent=e.message;}};
   }else if(insertable.has(r.component)){
    if(r.component==='VALVE')appendFlangedAssemblyPlanner(source,r,library,()=>dialog===d&&ticket===inspectEpoch&&selected===r,{selection,onApply:async(assembly,station,host)=>{if(!requireSource())return false;const applied=await onAssembly?.({...assembly,valve:chosenRow()},station,host);if(applied&&dialog===d)close();return applied;}});
    const button=node('button','Use in insertion');button.type='button';button.onclick=()=>{if(!requireSource())return;const chosen=chosenRow();close();onInsert(chosen);};source.append(button);
   }else if(r.component==='PIPE'&&selection?.type==='PIPE'&&selection.attributes?.SEGMENT_ID&&onApplyPipe){
    const apply=node('button','Apply exact pipe record to selected span'),line=node('button','Apply to every '+(nominalSizeLabel(r.size)||r.size)+' span on this line'),message=node('p');apply.type='button';line.type='button';line.dataset.testid='catalogue-apply-pipe-line';source.append(apply,line,message);line.onclick=async()=>{try{if(!requireSource())return;const ok=await onApplyPipe(r,selection,{scope:'LINE'});if(ok&&dialog===d)close();else message.textContent='Selection changed; reopen catalogue';}catch(e){message.textContent=e.message;}};apply.onclick=async()=>{try{if(!requireSource())return;const ok=await onApplyPipe(r,selection);if(ok&&dialog===d)close();else message.textContent='Selection changed; reopen catalogue';}catch(e){message.textContent=e.message;}};
   }else source.append(node('p',r.component==='GASKET'?'Use this source family in a flanged valve assembly; select the valve and mating gasket.':'Reference catalogue only for this component family; existing modelling tools remain available.'));
  }
  function render(){
   const reading=nominalSizeReading(size.value);sizeHint.textContent=reading?reading.message:'';
   // Search, pagination and context changes must not replace a genuine source failure with an empty-result claim.
   if(loadState!=='ready')return;
   updateFacingFacet();
   const filtered=index({text:search.value,size:size.value,subtype:subtype.value,context:selection?.attributes,compatibleOnly:compatToggle.checked,facets:Object.fromEntries([...facetInputs].map(([k,{sel}])=>[k,sel.value]))}),n=Number(limit.value),pages=Math.max(1,Math.ceil(filtered.length/n));page=Math.min(page,pages-1);results.replaceChildren();
   for(const {row,compatibility:c} of filtered.slice(page*n,(page+1)*n)){const suffix=c.conflicts.length?' · Context differs':c.unknown.length?' · Source incomplete':c.matches.length?' · Context matches':'';const b=node('button',label(row)+(row.usage==='LAYOUT_ONLY'?' · Layout only':'')+suffix);b.type='button';b.className='designer-catalogue-row';b.dataset.recordId=row.id;b.onclick=()=>inspect(row);results.append(b);}
   if(!filtered.length)results.append(node('p','No matching records. Clear filters or use manual modelling.'));
   pageLabel.textContent=(page+1)+' / '+pages+' · '+filtered.length+' records';prev.disabled=page===0;next.disabled=page+1>=pages;status.textContent=rows.length+' source rows loaded'+layoutNotice;
  }
  async function load(){
   previewQueue.clear();const ticket=++epoch;setLoadState('loading');status.textContent='Loading source catalogue…';rows=[];layoutNotice='';index=createDiscoveryIndex([]);notApplicable.hidden=true;facingInput.disabled=false;page=0;selected=null;results.replaceChildren();source.replaceChildren();pageLabel.textContent='';prev.disabled=next.disabled=true;
   try{
    const key=family.value,[found,layout]=await Promise.all([library.loadFamily(key),(library.loadLayoutReferences?.(key)||Promise.resolve([])).catch(()=>{if(dialog===d&&ticket===epoch)layoutNotice=' · Layout references unavailable';return [];} )]);
    if(dialog!==d||ticket!==epoch)return;rows=[...found,...layout];index=createDiscoveryIndex(rows);setLoadState('ready');for(const [k,{sel,label}] of facetInputs){const values=[...new Set(rows.map(r=>r[k]).filter(v=>v!==null&&v!==undefined&&v!=='').map(String))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));sel.replaceChildren(option('',k==='component'?'All components':'All '+label),...values.map(v=>option(v,k==='component'&&v==='FITTING'?'OTHER FITTINGS':v)));sel.hidden=k==='component'?values.length<2:!values.length;}
    facetInputs.get('component').sel.value=preferredRecordComponent(initialType,rows);initialType=null;subtype.replaceChildren(option('','All types'),...[...new Set(rows.map(x=>x.subtype).filter(Boolean))].sort().map(x=>option(x)));
    if(kept){const put=(sel,v)=>{if(v&&[...sel.options].some(o=>o.value===v))sel.value=v;};put(subtype,kept.subtype);for(const [k,{sel}] of facetInputs)put(sel,kept.facets[k]);kept=null;}render();}
   catch(e){if(dialog===d&&ticket===epoch){setLoadState('unavailable');status.textContent=e.message+' — manual modelling remains available.';const retry=node('button','Retry catalogue');retry.type='button';retry.onclick=()=>load();status.append(' ',retry);}}
  }
  // Until the rows are there, the filters of last time still wait to be put back.
  const keep=()=>keepOptions('catalogue',{family:family.value,size:size.value,...(kept?{}:{subtype:subtype.value,facets:Object.fromEntries([...facetInputs].map(([k,{sel}])=>[k,sel.value]))})});
  family.onchange=()=>{kept=null;subtype.value='';for(const {sel} of facetInputs.values())sel.value='';keep();load();};for(const c of [search,size,subtype,limit,compatToggle,...[...facetInputs.values()].map(x=>x.sel)]){c.oninput=()=>{keep();previewQueue.clear();page=0;source.replaceChildren();selected=null;render();};}
  useContext.onclick=()=>{const a=selection?.attributes||{};size.value=a.SIZE??'';for(const [k,attr] of [['rating','RATING'],['schedule','SCHEDULE'],['smallSchedule','SMALL-SCHEDULE'],['endType','END-TYPE'],['facing','FACING'],['branchSize','BRANCH-SIZE'],['materialGrade','MATERIAL-GRADE']]){const sel=facetInputs.get(k).sel,v=String(a[attr]??(k==='endType'?a.ENDTYPE:undefined)??'');sel.value=[...sel.options].some(o=>o.value===v)?v:'';}compatToggle.checked=true;page=0;source.replaceChildren();selected=null;previewQueue.clear();render();};
  clearFacets.onclick=()=>{kept=null;size.value=search.value=subtype.value='';for(const {sel} of facetInputs.values())sel.value='';keep();compatToggle.checked=false;page=0;source.replaceChildren();selected=null;previewQueue.clear();render();};
  prev.onclick=()=>{page--;render();};next.onclick=()=>{page++;render();};
  const footer=node('div');footer.className='designer-catalogue-footer';footer.append(overrides,closeButton,node('span','Esc closes'));
  const corner=node('button','×');corner.type='button';corner.className='designer-catalogue-corner';corner.setAttribute('aria-label','Close catalogue');corner.onclick=close;
  d.append(title,corner,note,controls,facets,status,cols,pager,footer);document.body.append(d);d.addEventListener('close',()=>{if(dialog===d)close();});ownWorkspaceDialog(d,close);d.showModal();load();
 }
 return {open,close,isOpen:()=>Boolean(dialog?.open),destroy:close};
}
