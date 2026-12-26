import {lineNumber,routeLineNumber} from '../../core/engineering/line-number.js';
import {isSteelRoute} from '../../core/engineering/steel-member-edit.js';
import {isRoomPart} from '../../core/engineering/shape-solid.js';
import {isTrayMember,steelPropertyRows} from '../../core/engineering/steel-member.js';
import {appendSteelEditor} from './designer-steel-editor.js';
import {effectivePipeSpecification} from '../../core/engineering/connected-pipe-specification.js';
import {appendInlineEditor} from './designer-inline-editor.js';
import {nominalSizeLabel} from '../../core/engineering/nominal-size.js';
import {appendNativeCopyPorts} from './designer-native-copy-ports.js';
import {appendElbowEditor} from './designer-elbow-editor.js';
import {appendSceneOverview} from './designer-scene-overview.js';
import {appendEquipmentEditor} from './designer-equipment-editor.js';
import {appendSpanDesigner} from './designer-span-editor.js';
import {appendDesignerTerminalActions} from './designer-terminal-actions.js';
import {pipeEndpointDatums} from '../../core/engineering/pipe-elevation-datum.js';
import {routeDependencies,routeNode,routeSegment} from '../../core/engineering/route-dependencies.js';
import {appendEndpointElevationEditor} from './designer-endpoint-elevation.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {linePropertyFields} from '../../core/engineering/line-property-transaction.js';
import {PRESSURE_BASES} from '../../core/engineering/process-properties.js';
import {appendValveOperatorEditor} from './valve-operator-editor.js';
import {keepOptions} from './last-options.js';
import {asCornerPoint,isVisualRouteCorner} from '../../core/engineering/visual-route-corner.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const localFields=type=>[...(type==='SUPPORT'?[['supportName','Support tag']]:[]),['isonote','Tag / note']];
function targetFor(component,engine){
 const a=component?.attributes||{},routeId=a.ROUTE_ID,segmentId=a.SEGMENT_ID,id=a.ENGINEERING_ATTACHMENT_ID;
 if(!routeId||(!id&&!segmentId))return null;
 const route=engine?.getRoutes()?.find(r=>r.id===routeId),record=route?(id?route.engineering?.[routeDependencies(route).attachments.get(id)]:routeSegment(route,segmentId)):null;
 return record?{routeId,...(id?{id}:{segmentId}),route,record}:null;
}
export function renderDesignerProperties(container,component,engine,{isCurrent,onChange,onCatalogue,prepareCatalogue,resolveComponent,onStatus,onViewPreset,onSelectScene,getSelectionIds,includeEquipmentControls=true}){
 container.replaceChildren();container.classList.remove('empty');
 const a=component.attributes||{},g=component.geometry||{},t=targetFor(component,engine),root=el('section');
 root.className='designer-properties';root.dataset.componentId=component.id;
 const told=asCornerPoint(component);root.append(el('h3',isTrayMember(a)?'CABLE TRAY':told.type||'Component'),el('small',told.label||component.id));
 if(isRoomPart(component)){
  // Walls, slabs and placed objects have their own form; it is loaded on first use.
  const form=el('div');root.firstChild.textContent={WALL:'Wall',SLAB:'Slab',EXTRUSION:'Extrusion'}[g.kind]||'Object';root.children[1].remove();root.append(form);container.append(root);const openTool=includeEquipmentControls?id=>document.getElementById('hifi-tool-'+id)?.click():null;
  void import('../edit/index.js').then(m=>{if(form.isConnected)m.appendShapeEditor(form,component,engine,{isCurrent,onChange,onStatus,getSelectionIds,openTool});}).catch(e=>onStatus?.('The properties could not be loaded: '+e.message,'error'));return;
 }
 const general=el('dl');general.className='designer-property-summary';
 const steel=component.type==='STEEL-MEMBER'?[...steelPropertyRows(a),['Warning',a['ENGINEERING-WARNING']]]:[];
 const summary=[['Line',lineNumber(a)],...steel,...(steel.length?[]:[['Nominal size',(v=>v==null||v===''?v:nominalSizeLabel(v))(a.SIZE??t?.route.spec?.size)],['Schedule',a.SCHEDULE??t?.route.spec?.schedule],['Rating',a.RATING],['Actual OD (mm)',g.odMm??a.odMm??a['OUTSIDE-DIAMETER']]]),['Elevation authority',a['ENGINEERING-ELEVATION-STATUS']==='UNRESOLVED'?'Unresolved datum (provisional XYZ)':null],['Source',a['CATALOGUE-SOURCE']??t?.record.payload?.catalogueSource]];
 if(t?.record.kind==='PIPE'&&t.record.from&&t.record.to){
  const p=routeNode(t.route,t.record.from),q=routeNode(t.route,t.record.to);
  if(p&&q&&[p.x,p.y,p.z,q.x,q.y,q.z].every(Number.isFinite)){
   const known=![p,q].some(n=>n.elevationBasis==='UNRESOLVED');
   const od=effectivePipeSpecification(t.route,t.record).odMm,start=pipeEndpointDatums(p,q,od),end=pipeEndpointDatums(q,p,od);
   for(const [label,v] of [['Start',start],['End',end]])for(const k of ['CL','BOP','TOP'])summary.push([label+' '+k+' (mm)',v[k]===null?'Unresolved':Number(v[k].toFixed(3))]);
   summary.push([known?'3D length (mm)':'Provisional 3D length (mm)',Math.hypot(q.x-p.x,q.y-p.y,q.z-p.z).toFixed(3)]);
  }
 }
 for(const [label,value] of summary)if(value!==null&&value!==undefined&&value!==''){general.append(el('dt',label),el('dd',String(value)));}
 root.append(general);
 appendSteelEditor(root,component,engine,{isCurrent,onChange,onStatus,getSelectionIds});
 appendSceneOverview(root,component,engine,{onSelectScene,onViewPreset,isCurrent,onChange,onStatus});
 if(engine?.executeAsync){if(includeEquipmentControls)appendEquipmentEditor(root,component,engine,{isCurrent,onChange,onStatus});appendElbowEditor(root,component,engine,{isCurrent,onChange,onStatus});appendNativeCopyPorts(root,component,engine,{isCurrent,onChange,onStatus});appendInlineEditor(root,component,engine,{isCurrent,onChange,onStatus});}
 if(t?.record.kind==='PIPE'&&engine?.executeNetwork)appendSpanDesigner(root,t,engine,{isCurrent,onChange,onStatus,onViewPreset});
 if(t?.record.kind==='PIPE'&&engine?.executePrepared){appendEndpointElevationEditor(root,t,engine,{isCurrent,onChange});if(engine.executeNetwork)appendDesignerTerminalActions(root,t,engine,{isCurrent,onChange,prepareCatalogue,resolveComponent,onStatus,onViewPreset});}
 if(t&&engine?.executePrepared){
  // The line number belongs to the whole line: all its pipes and fittings, and the label and the DXF layer they get.
  const picked=new Set((getSelectionIds?.()||[]).map(id=>/^route:(.*?):seg:/.exec(id)?.[1])),many=picked.has(t.routeId)?engine.getRoutes().filter(r=>picked.has(r.id)&&!isSteelRoute(r)):[],named=many.length>1?many:[t.route];
  const form=el('form'),fields=[],local={...t.record.payload,...t.record.properties},spec=t.route.spec||{};
  if(!steel.length){const wrap=el('label'),input=el('input'),was=routeLineNumber(t.route);input.setAttribute('aria-label','Line number');input.value=was;wrap.append(el('span','Line number'),input,el('small',named.length>1?'All '+named.length+' selected lines':'The whole line'));fields.push({key:'pipeline',input,original:was});form.append(wrap);}
  function addField([key,label,kind],scope){
   const wrap=el('label'),input=el(kind==='basis'?'select':'input'),isLine=scope==='line';
   input.setAttribute('aria-label',(isLine?'Line ':'Component ')+label);
   if(kind==='number'){input.type='number';input.step='any';if(key==='insulationThickness')input.min='0';}
   if(kind==='basis')for(const value of ['',...PRESSURE_BASES]){const option=el('option',value||'Unspecified');option.value=value;input.append(option);}
   input.value=String(isLine?spec[key]??'':local[key]??spec[key]??'');
   const original=input.value;
   wrap.append(el('span',label),input,el('small',isLine?named.length>1?'All selected lines':'Line default':Object.hasOwn(local,key)?'Local value':spec[key]!=null?'Inherited':'Unspecified'));
   fields.push({key,input,original,scope,kind});form.append(wrap);
   if(key==='material'){
    const saved=engine.getState().model.materials||[];
    if(saved.length){const choices=el('select');choices.setAttribute('aria-label','Select project material');const empty=el('option','Choose saved material');empty.value='';choices.append(empty);for(const m of saved){const o=el('option',m.id+' · '+(m.densityKgM3??'density unknown'));o.value=m.id;choices.append(o);}choices.onchange=()=>{if(choices.value)input.value=choices.value;};wrap.append(choices);}
   }
  }
  if(!steel.length)for(const field of linePropertyFields)addField(field,'line');
  for(const field of localFields(component.type))addField(field,'component');
  const apply=el('button','Apply selected properties'),status=el('p');status.setAttribute('aria-live','polite');apply.type='submit';
  form.append(apply,status);
  form.onsubmit=async event=>{
   event.preventDefault();if(!isCurrent()||apply.disabled)return;
   const changed=fields.filter(f=>f.input.value!==f.original);if(!changed.length){status.textContent='No changes';return;}
   const line=changed.find(f=>f.key==='pipeline');
   const read=({key,input,kind})=>({key,value:input.value===''?null:kind==='number'?input.valueAsNumber:input.value.trim()||null});
   const values=changed.filter(f=>f.scope==='line').map(read),localValues=changed.filter(f=>f.scope==='component').map(read);
   const target=t.id?{id:t.id}:{segmentId:t.segmentId};
   const base=engine.getState().model,current=()=>isCurrent()&&engine.getState().model===base;
   apply.disabled=true;
   try{
    const result=steel.length?await engine.executePrepared(localValues.map(({key,value})=>
     createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,{routeId:t.routeId,...target,key,value},{source:'designer-properties'})),{isCurrent:current}):
     await engine.executeNetwork({type:'editLineProperties',routeId:t.routeId,routeIds:line||values.length?named.map(r=>r.id):[t.routeId],
      ...(line?{lineNumber:line.input.value}:{}),values,...(localValues.length?{component:{...target,values:localValues}}:{})},{isCurrent:current});
    if(result&&isCurrent()){onStatus?.('Properties saved');onChange();}
   }catch(e){status.textContent=e.message;}finally{apply.disabled=false;}
  };
  if(!steel.length){
   const defaults=el('button','Use line properties for new routes');
   defaults.type='button';
   defaults.onclick=async()=>{
    const model=engine.getState().model,route=model.routes.find(r=>r.id===t.routeId);
    if(!route||!isCurrent()||defaults.disabled)return;
    const next={...model.projectDefaults};
    for(const key of ['size','schedule','odMm','wallThicknessMm','materialDensityKgM3',...linePropertyFields.map(([key])=>key)]){
     if(route.spec?.[key]==null||route.spec[key]==='')delete next[key];else next[key]=route.spec[key];
    }
    defaults.disabled=true;
    try{
     const result=await engine.executeNetwork({type:'setProjectDefaults',values:next},{isCurrent:()=>isCurrent()&&engine.getState().model===model});
     if(result?.applied&&isCurrent()){
      keepOptions('pipe',{size:next.size??'',schedule:next.schedule??'',rating:next.rating??''});
      onStatus?.('Saved line defaults for new routes');
     }
    }catch(e){status.textContent=e.message;}finally{defaults.disabled=false;}
   };
   form.append(defaults);
  }
  root.append(form);
  appendValveOperatorEditor(root,component,engine,{isCurrent,onChange,onStatus});
 }
 if(!steel.length&&!isVisualRouteCorner(component)){const browse=el('button','Find in catalogue');browse.type='button';browse.onclick=()=>onCatalogue?.(component.type);root.append(browse);}if(a.ENGINEERING_ATTACHMENT_ID&&['VALVE','FLANGE','TEE','REDUCER'].includes(component.type)){const replace=el('button','Replace from catalogue');replace.type='button';replace.onclick=()=>onCatalogue?.(component.type,'replace');root.append(replace);}container.append(root);
}
export function propertyDetails(label){const root=el('details');root.className='designer-details';root.dataset.section=label.toLowerCase().replaceAll(' ','-');root.append(el('summary',label));return root;}
