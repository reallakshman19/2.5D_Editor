import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {uid} from '../../editor/route-engine-utils.js';
import {prepareNetworkDraft,readNetworkDelta,draftRevisionCurrent} from './three-edit-network-draft.js';
import {segmentFrame} from '../../core/engineering/pipe-attachments.js';
import {findSourceEndpoints} from '../../editor/source-endpoint-search.js';
import {branchPortAt} from '../../core/engineering/route-attachment-ports.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const pointLabel=p=>'X '+Math.round(p.x)+' Y '+Math.round(p.y)+' EL '+Math.round(p.z);
export function appendEngineeringNetworkEditor(container,component,engine,{onChange=()=>{},isCurrent=()=>true,querySpatial,onPreview,onResult=()=>{},initialIntent=null}={}){
 const routeId=component?.attributes?.ROUTE_ID,segmentId=component?.attributes?.SEGMENT_ID;
 if(!routeId||!segmentId||!engine?.executeNetwork)return;
 const route=engine.getRoutes().find(r=>r.id===routeId),f=route&&segmentFrame(route,segmentId);
 if(!f)return;
 const root=el('div');root.className='panel-section';root.append(el('div','Connected network'));const baseModel=engine.getState().model,live=()=>draftRevisionCurrent(baseModel,engine.getState().model,root.isConnected,isCurrent());let committing=false;
 const scopePanel=el('section');scopePanel.hidden=true;scopePanel.setAttribute('aria-label','Prepared edit scope');
 const status=el('div');status.setAttribute('aria-live','polite');const publish=(kind,message)=>{status.textContent=message;onResult({kind,message});};
 const button=(text,fn)=>{const b=el('button',text);b.type='button';b.onclick=fn;return b;};
 const source=el('select'),target=el('select');let hits=[],queried=false;
 const tolerance=el('input');tolerance.type='number';tolerance.min='0';tolerance.max='25';tolerance.step='any';const configuredTolerance=engine.getProjectDefaults?.().connectionToleranceMm;tolerance.value=Number.isFinite(configuredTolerance)?String(configuredTolerance):'1';tolerance.title=Number.isFinite(configuredTolerance)?'Project connection search tolerance':'1 mm search default; set Connection search tolerance in project defaults';
 const toleranceLabel=el('label','Connection tolerance (mm) ');toleranceLabel.append(tolerance);root.append(toleranceLabel);const clearHits=()=>{queried=false;hits=[];target.replaceChildren();};tolerance.oninput=clearHits;tolerance.onchange=clearHits;
 const option=(value,label)=>{const n=el('option',label);n.value=value;return n;};
 source.append(option(f.a.id,'Start · '+pointLabel(f.a)),option(f.b.id,'End · '+pointLabel(f.b)));
 const sourceNode=()=>source.value===f.a.id?f.a:f.b;
 source.setAttribute('aria-label','Source pipe endpoint');target.setAttribute('aria-label','Target pipe endpoint');source.onchange=clearHits;
 function find(){
  if(!live()){publish('warning','Model changed; reopen network editor');return;}
  clearHits();try{
   if(!tolerance.value.trim())throw Error('Enter connection tolerance from 0 to 25 mm');
   hits=findSourceEndpoints(baseModel.routes,routeId,sourceNode(),tolerance.valueAsNumber,{connections:baseModel.connections});queried=true;
   target.replaceChildren(option('','Choose exact target endpoint'),...hits.map(h=>option(h.key,h.label)));
   status.textContent=hits.length?'Choose a pipe end or branch outlet. Existing gaps are retained.':'No nearby endpoint found within '+tolerance.value+' mm';
  }catch(e){publish('error',e.message);}
 }
 const selectedTarget=()=>hits.find(h=>h.key===target.value)||null;
 let prepared=null,pendingPreview=null,previewGeneration=0,teeChoice=null,branchAngle=null;const previewButton=el('button','Apply prepared network change');previewButton.type='button';previewButton.hidden=true;
 const cancelPreview=el('button','Cancel network preview');cancelPreview.type='button';cancelPreview.hidden=true;function clearPrepared(){previewGeneration++;prepared=null;pendingPreview=null;scopePanel.hidden=true;scopePanel.replaceChildren();previewButton.hidden=cancelPreview.hidden=true;onPreview?.(engine.getState().model,{routes:[]},routeId);}cancelPreview.onclick=clearPrepared;root.addEventListener('input',()=>{if(prepared||!previewButton.hidden)clearPrepared();else{previewGeneration++;pendingPreview=null;}});root.addEventListener('change',()=>{if(prepared||!previewButton.hidden)clearPrepared();else{previewGeneration++;pendingPreview=null;}});
 previewButton.onclick=async()=>{const p=prepared;if(!p||!live()||engine.getState().model!==p.model||!matchesTeeFields(p.command)){clearPrepared();publish('warning','Source or visible inputs changed; prepare again');return;}clearPrepared();await commit(p.command,p.model);};
 function matchesTeeFields(command){
  if(command.type!=='rotateTeeBranch')return true;
  const tee=tees.find(t=>t.id===teeChoice?.value);
  return command.routeId===routeId&&!!tee&&tee.id===command.teeId&&tee.ports.branch===command.branchPortId&&branchAngle?.value.trim()!==''&&branchAngle?.valueAsNumber===command.angle;
 }
 function showTeeScope(s){
  const fmt=p=>['x','y','z'].map(k=>Number(p[k].toFixed(4))).join(', ');
  const names=rows=>rows.slice(0,12).map(([r,n])=>r+' / '+n).join(', ')+(rows.length>12?' (+'+(rows.length-12)+' more)':'');
  const row=(k,v)=>el('div',k+': '+v);
  scopePanel.replaceChildren(el('strong','Tee branch rotation · preview only'),row('Tee / branch',s.teeId+' / '+s.branchPortId),
   row('Angle',(s.angle>0?'+':'')+s.angle+'°'),row('Pivot XYZ (mm)',fmt(s.pivot)),row('Run axis (in → out)',fmt(s.axis)),
   row('Fixed header ports',s.runPorts.join(', ')),row('Moving nodes ('+s.movedNodes.length+')',names(s.movedNodes)),
   row('Fixed nodes ('+s.fixedNodes.length+')',names(s.fixedNodes)),row('Affected spans',names(s.changedSpans)||'None'),
   row('Affected fittings and supports',[names(s.changedFittings),s.movedInline.join(', ')].filter(Boolean).join(', ')||'None'));
  scopePanel.hidden=false;
 }
 async function run(command){
  if(!matchesTeeFields(command)){clearPrepared();publish('warning','Preview cleared: tee or angle no longer matches the visible inputs');return;}
  if(!live()){publish('warning','Model changed; reopen network editor');return;}if(committing){publish('notice','Network operation already running');return;}try{command=prepareNetworkDraft(command,()=>uid('copy'));}catch(e){publish('error',e.message);return;}
  if(onPreview&&['translate','rotateNetwork','rotateTeeBranch','copyNetwork','moveBranch','nodeEdit'].includes(command.type)){clearPrepared();const generation=previewGeneration,model=engine.getState().model;try{pendingPreview={model,generation,command:structuredClone(command)};const result=await engine.previewNetwork(command);if(generation!==previewGeneration||!live()||engine.getState().model!==model||!matchesTeeFields(command))return;pendingPreview=null;if(!result.routes.length&&!result.components?.length){publish('warning',result.warnings?.join('; ')||'No network geometry changed');return;}if(command.type==='rotateTeeBranch'&&!result.editScope){publish('warning','Preview has no verified tee scope; no edit can be applied');return;}const previewWarnings=onPreview(model,result,routeId)||[];if(result.editScope)showTeeScope(result.editScope);prepared={model,command};previewButton.hidden=cancelPreview.hidden=false;status.textContent=[result.routes.length+' changed routes — preview',...(result.warnings||[]),...previewWarnings].join('; ');}catch(e){if(pendingPreview?.generation===generation)pendingPreview=null;if(generation===previewGeneration&&live())publish('error',e.message);}return;}
  if(command.type==='rotateTeeBranch'){publish('warning','Rotate tee branch requires a preview in 3D Edit');return;}
  await commit(command);
 }
 async function withCommit(fn){if(committing){publish('notice','Network operation already running');return;}if(!live()){publish('warning','Model changed; reopen network editor');return;}committing=true;try{clearPrepared();await fn();}catch(e){publish('error',e.message);}finally{committing=false;}}
 async function commit(command,expectedModel=baseModel){return withCommit(async()=>{
  try{const before=engine.getState().model,current=()=>live()&&engine.getState().model===expectedModel&&matchesTeeFields(command);const result=await engine.executeNetwork(command,{isCurrent:current});if(result&&engine.getState().model!==before){const warnings=result.warnings||[];publish(warnings.length?'warning':'notice',warnings.join('; ')||'Network edit applied');onChange();}else if(root.isConnected)publish('warning',result?.warnings?.join('; ')||'No network change applied');}
  catch(e){publish('error',e.message);}
 });}
 root.append(source,button('Find nearby pipe ends',find),target,button('Link selected ends',()=>{
  const h=selectedTarget();if(!h){status.textContent='Choose a target first';return;}
  run({type:h.kind==='branch'||branchPortAt(route,sourceNode().id)?'linkBranch':'link',a:{routeId,nodeId:sourceNode().id},b:{routeId:h.routeId,nodeId:h.nodeId},toleranceMm:Number(tolerance.value)});
 }),button('Join selected routes',()=>{
  const h=selectedTarget();if(!h){status.textContent='Choose a target first';return;}
  if(h.kind==='branch'){status.textContent='Use Link selected ends to connect to a branch outlet and keep both line numbers';return;}
  run({type:'joinRoutes',a:{routeId,nodeId:sourceNode().id},b:{routeId:h.routeId,nodeId:h.nodeId},toleranceMm:Number(tolerance.value)});
 }));
 for(const link of engine.getState().model.connections||[]){
  if(link.a.routeId!==routeId&&link.b.routeId!==routeId)continue;
  const a=engine.getRoutes().find(r=>r.id===link.a.routeId)?.nodes.find(n=>n.id===link.a.nodeId),b=engine.getRoutes().find(r=>r.id===link.b.routeId)?.nodes.find(n=>n.id===link.b.nodeId);
  const gap=a&&b?Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z):null;
  root.append(el('div','Connection to '+(link.a.routeId===routeId?link.b.routeId:link.a.routeId)+' · '+(gap===null?'unresolved':gap.toFixed(3)+' mm gap')),button('Unlink',()=>run({type:'unlink',id:link.id})));
 }
 const controls=['X','Y','Z'].map(k=>{const label=el('label',k+' mm '),input=el('input');input.type='number';input.value='0';input.setAttribute('aria-label','Network delta '+k+' mm');input.style.width='100%';label.append(input);root.append(label);return input;});
 const delta=()=>readNetworkDelta(controls.map(c=>c.value));const withDelta=fn=>{try{return fn(delta());}catch(e){publish('error',e.message);}};
 root.append(button('Move both selected endpoints',()=>{
  const h=selectedTarget();if(!h){status.textContent='Choose a target endpoint first';return;}
  return withDelta(d=>run({type:'nodeEdit',routeId,commands:[{type:CommandTypes.ROUTE_NODE_MOVE,payload:{routeId,nodeId:sourceNode().id,...d}},{type:CommandTypes.ROUTE_NODE_MOVE,payload:{routeId:h.routeId,nodeId:h.nodeId,...d}}]}));
 }),button('Extend selected endpoint',()=>withCommit(async()=>{
  try{if(!live())throw Error('Model changed; reopen network editor');const d=delta(),before=engine.getState().model,result=await engine.executeAsync(createCommand(CommandTypes.ROUTE_SEGMENT_ADD,{routeId,fromNodeId:sourceNode().id,...d},{source:'network-endpoint-extension'}),{isCurrent:live});if(result&&engine.getState().model!==before){const warnings=engine.getState().diagnostics.networkWarnings||[];publish(warnings.length?'warning':'notice',warnings.join('; ')||'Pipe extended');onChange();}else if(root.isConnected)publish('warning','No pipe extension applied');}catch(e){publish('error',e.message);}
 })));
 root.append(button('Move selected branch (stretch selected span)',()=>withDelta(d=>run({type:'moveBranch',routeId,segmentId,nodeId:sourceNode().id,...d}))));
 root.append(button('Move connected routes',()=>withDelta(d=>run({type:'translate',routeId,...d}))),button('Copy connected routes',()=>withDelta(d=>run({type:'copyNetwork',routeId,...d}))));
 root.append(button('Split route at selected straight endpoint',()=>run({type:'splitRoute',routeId,nodeId:sourceNode().id,segmentId})));
 const rotationAxis=el('select'),rotationAngle=el('input'),customAxis=el('div');for(const axis of ['X','Y','Z','Custom XYZ'])rotationAxis.append(option(axis,axis));rotationAxis.value='Z';rotationAngle.type='number';rotationAngle.value='90';
 const axisFields=['X','Y','Z'].map(k=>{const label=el('label',k+' direction '),input=el('input');input.type='number';input.step='any';label.append(input);customAxis.append(label);return input;});customAxis.hidden=true;rotationAxis.onchange=()=>{customAxis.hidden=rotationAxis.value!=='Custom XYZ';};
 root.append(el('div','Rotate connected routes about selected endpoint'),rotationAxis,customAxis,rotationAngle,button('Rotate network',()=>{if(!customAxis.hidden&&axisFields.some(i=>i.value.trim()==='')){status.textContent='Enter all three axis direction components';return;}const axis=customAxis.hidden?rotationAxis.value:Object.fromEntries(axisFields.map((v,i)=>[['x','y','z'][i],Number(v.value)]));run({type:'rotateNetwork',routeId,pivot:sourceNode(),axis,angle:Number(rotationAngle.value)});}));
 const tees=(route.engineering??[]).filter(t=>t.type==='TEE'&&t.ports?.runIn&&t.ports?.runOut&&t.ports?.branch);
 if(tees.length&&onPreview){
  const heading=el('div','Rotate tee branch only');
  teeChoice=el('select');teeChoice.setAttribute('aria-label','Tee to rotate');teeChoice.append(option('','Choose tee'),...tees.map(t=>option(t.id,t.id+' (branch '+t.ports.branch+')')));
  const angleLabel=el('label','Branch rotation (degrees) ');branchAngle=el('input');branchAngle.type='number';branchAngle.step='any';branchAngle.setAttribute('aria-label','Tee branch angle degrees');angleLabel.append(branchAngle);
  const description=el('div','Turns the connected branch around the tee run axis (run-in to run-out). The header remains fixed.');
  root.append(heading,teeChoice,angleLabel,description,button('Preview tee branch rotation',()=>{
   const tee=tees.find(t=>t.id===teeChoice.value);
   if(!tee||!branchAngle.value.trim()||!Number.isFinite(branchAngle.valueAsNumber)){publish('warning','Choose a tee and enter a finite angle');return;}
   return run({type:'rotateTeeBranch',routeId,teeId:tee.id,branchPortId:tee.ports.branch,angle:branchAngle.valueAsNumber});
  }));
 }
 const property=el('select'),custom=el('input'),value=el('input'),type=el('select'),overwrite=el('input');custom.placeholder='Custom field name';value.placeholder='Property value';overwrite.type='checkbox';
 for(const [k,l] of [['size','Pipe size'],['schedule','Schedule'],['pipingClass','Piping class'],['rating','Rating'],['material','Material'],['insulation','Insulation'],['insulationThickness','Insulation thickness'],['custom','Custom property']])property.append(option(k,l));
 for(const k of ['text','number','boolean'])type.append(option(k,k));
 custom.hidden=true;property.onchange=()=>{custom.hidden=property.value!=='custom';};
 const label=el('label','Replace component overrides ');label.append(overwrite);
 root.append(el('div','Bulk connected-route property'),property,custom,type,value,label,button('Apply to connected routes',()=>{
  const k=property.value==='custom'?custom.value.trim():property.value;
  let v=value.value;
  if(!k){status.textContent='Enter property name';return;}
  if(type.value==='number'){if(!v.trim()||!Number.isFinite(Number(v))){status.textContent='Enter a finite number';return;}v=Number(v);}
  if(type.value==='boolean'){if(!/^(true|false)$/i.test(v)){status.textContent='Enter true or false';return;}v=v.toLowerCase()==='true';}
  run({type:'bulkProperty',routeId,key:k,value:v,overwriteLocal:overwrite.checked});
 }),scopePanel,previewButton,cancelPreview,status);
 const propagate=el('input');propagate.type='checkbox';const propagationLabel=el('label','Replace conflicting local pipe sizes / dimensions ');propagationLabel.append(propagate);
 root.append(el('div','Propagate selected pipe size and actual dimensions (stops at fittings)'),propagationLabel,button('Propagate pipe specification',()=>run({type:'propagatePipeSpec',routeId,segmentId,overwriteLocal:propagate.checked})));
 const waypoints=el('div'),rows=[];root.append(el('div','Replace selected pipe span (absolute XYZ mm)'),waypoints);
 function addWaypoint(values=[]){const row=el('div'),inputs=['X','Y','Z'].map(k=>{const label=el('label',k+' '),v=el('input');v.type='number';v.step='any';v.value=values[['X','Y','Z'].indexOf(k)]??'';v.style.width='100%';label.append(v);row.append(label);return v;});const record={row,inputs};rows.push(record);row.append(button('Remove waypoint',()=>{rows.splice(rows.indexOf(record),1);row.remove();}));waypoints.append(row);}
 root.append(button('Add waypoint',()=>addWaypoint()),button('Replace pipe span',()=>withCommit(async()=>{
  if(!rows.length||rows.some(r=>r.inputs.some(v=>v.value.trim()===''))){status.textContent='Enter XYZ for at least one waypoint';return;}
  try{if(!live())throw Error('Model changed; reopen network editor');const before=engine.getState().model,points=rows.map(r=>Object.fromEntries(r.inputs.map((v,i)=>[['x','y','z'][i],Number(v.value)])));if(points.some(p=>!Object.values(p).every(Number.isFinite)))throw Error('Enter finite waypoint XYZ');const result=await engine.executePrepared([createCommand(CommandTypes.ROUTE_REPLACE_SPAN,{routeId,segmentId,points})],{isCurrent:live});if(result&&engine.getState().model!==before){const warnings=engine.getState().diagnostics.networkWarnings||[];publish(warnings.length?'warning':'notice',warnings.join('; ')||'Pipe span replaced');onChange();}else if(root.isConnected)publish('warning','No span replacement applied');}catch(e){publish('error',e.message);}
 })));container.append(root);
 const capture=()=>{const h=selectedTarget();return {source:source.value,tolerance:tolerance.value,target:h?{routeId:h.routeId,nodeId:h.nodeId}:null,queried,delta:controls.map(i=>i.value),rotationAxis:rotationAxis.value,rotationAngle:rotationAngle.value,axisFields:axisFields.map(i=>i.value),teeId:teeChoice?.value??'',branchAngle:branchAngle?.value??'',property:property.value,custom:custom.value,value:value.value,valueType:type.value,overwrite:overwrite.checked,propagate:propagate.checked,waypoints:rows.map(r=>r.inputs.map(i=>i.value)),prepared:pendingPreview?.model===baseModel?structuredClone(pendingPreview.command):prepared?structuredClone(prepared.command):null};};
 const dispose=()=>{clearHits();clearPrepared();root.remove();};dispose.captureIntent=()=>!committing&&live()?capture():null;dispose.isCommitting=()=>committing;
 if(initialIntent){const d=initialIntent;source.value=d.source;tolerance.value=d.tolerance;controls.forEach((i,n)=>i.value=d.delta[n]);rotationAxis.value=d.rotationAxis;rotationAngle.value=d.rotationAngle;if(teeChoice)teeChoice.value=d.teeId??'';if(branchAngle)branchAngle.value=d.branchAngle??'';customAxis.hidden=rotationAxis.value!=='Custom XYZ';axisFields.forEach((i,n)=>i.value=d.axisFields[n]);property.value=d.property;custom.hidden=property.value!=='custom';custom.value=d.custom;value.value=d.value;type.value=d.valueType;overwrite.checked=d.overwrite;propagate.checked=d.propagate;d.waypoints.forEach(addWaypoint);queueMicrotask(async()=>{if(!live())return;if(d.queried||d.target){await find();if(!live())return;const h=hits.find(h=>h.routeId===d.target?.routeId&&h.nodeId===d.target?.nodeId);target.value=h?.key||'';}if(d.prepared&&live())await run(d.prepared);});}
 return dispose;
}
