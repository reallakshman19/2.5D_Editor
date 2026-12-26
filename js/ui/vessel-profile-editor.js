import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {uid} from '../../editor/route-engine-utils.js';
import {HEAD_PROFILES,VESSEL_ENDS,vesselFrame} from '../../core/engineering/vessel-profile.js';

const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
const number=input=>input.value.trim()===''?NaN:Number(input.value);
function control(parent,label,node){
 const wrapper=el('label',label+' ');node.setAttribute('aria-label',label);wrapper.append(node);parent.append(wrapper);return node;
}
function field(parent,label,value,type='number'){
 const i=el('input');i.type=type;if(type==='number')i.step='any';i.value=value??'';
 return control(parent,label,i);
}
function options(parent,label,values,value){
 const select=el('select');select.append(...values.map(([key,text])=>new Option(text,key)));select.value=value;
 return control(parent,label,select);
}
const roundedPoint=p=>p?['x','y','z'].map(key=>Number(p[key].toFixed(3))).join(', '):'';
function samePoint(a,b){return (!a&&!b)||a&&b&&['x','y','z'].every(key=>a[key]===b[key]);}
function deltaSummary(before,next){
 const previous=new Map((before.components||[]).map(c=>[c.id,c]));
 const altered=next.model.components.filter(c=>previous.get(c.id)!==c),lines=[];
 for(const c of altered.slice(0,12)){
  const p=previous.get(c.id),point=c.type==='NOZZLE'?c.geometry.ep2:c.geometry.origin,prior=c.type==='NOZZLE'?p?.geometry?.ep2:p?.geometry?.origin;
  lines.push(c.label+(samePoint(point,prior)?' updated':' · '+roundedPoint(point)+' mm'));
 }
 const oldRoutes=new Map(before.routes.map(r=>[r.id,r])),moved=next.model.routes.filter(r=>r!==oldRoutes.get(r.id));
 return [altered.length+' equipment records · '+moved.length+' pipe routes',...lines,...(next.diagnostics?.networkWarnings||[])].join(' · ');
}
function transaction(root,{engine,id,operation,label,current,onChange,onStatus,read}){
 const status=el('p');status.setAttribute('role','status');
 const preview=el('button','Preview '+label),apply=el('button','Apply '+label);
 preview.type=apply.type='button';apply.disabled=true;
 let ready=null,busy=false,ticket=0;
 const invalidate=()=>{ticket++;ready=null;apply.disabled=true;};
 root.addEventListener('input',invalidate);root.addEventListener('change',invalidate);
 preview.onclick=async()=>{
  if(!current()||busy)return;
  invalidate();const now=ticket,source=engine.getState().model;
  busy=true;preview.disabled=true;status.textContent='Checking the mounted geometry and connected pipe ends…';
  try{
   const command=createCommand(CommandTypes.EDIT_AUTHORED_EQUIPMENT,{id,operation,...read()},{source:'vessel-profile-editor'});
   const proposed=await engine.previewAuxiliary(command);
   if(now!==ticket||!current())return;
   ready={command,source};apply.disabled=false;status.textContent=deltaSummary(source,proposed);
  }catch(error){if(now===ticket&&current())status.textContent=error.message;}
  finally{busy=false;preview.disabled=false;}
 };
 apply.onclick=async()=>{
  const prepared=ready;if(!prepared||busy||!current())return;
  busy=true;apply.disabled=preview.disabled=true;
  try{
   const result=await engine.executeAsync(prepared.command,{isCurrent:()=>current()&&ready===prepared&&engine.getState().model===prepared.source});
   if(result&&engine.getState().model!==prepared.source){
    const message=deltaSummary(prepared.source,engine.getState());
    onStatus?.(message);onChange?.();return;
   }
   status.textContent='Refresh the preview before applying.';
  }catch(error){if(current())status.textContent=error.message;}
  finally{ready=null;busy=false;preview.disabled=false;}
 };
 root.append(preview,apply,status);
}

export function appendVesselHeadEditor(parent,shell,context){
 const section=el('details');section.append(el('summary','Vessel head profiles'));
 const geometry=shell.geometry;
 let frame;
 try{frame=vesselFrame({...geometry,vesselClock:null});}
 catch(error){section.append(el('p',error.message));parent.append(section);return section;}
 const check=field(section,'Release a moved nozzle pipe end',undefined,'checkbox');
 const choices=HEAD_PROFILES.map(profile=>[profile,({OPEN:'Open',FLAT:'Flat plate',ELLIPSOIDAL:'Ellipsoidal dish'})[profile]]);
 const clock=options(section,'Vessel clocking datum',[['X','Projected +X'],['Y','Projected +Y'],['Z','Projected +Z']],geometry.vesselClock||frame.reference);
 const heads=Object.fromEntries(VESSEL_ENDS.map(side=>{
  const name=side==='START'?'Start':'End',saved=geometry.vesselHeads?.[side],profile=options(section,name+' head profile',choices,saved?.profile||'OPEN');
  const depth=field(section,name+' head depth (mm)',saved?.profile==='ELLIPSOIDAL'?saved.depthMm:'');
  const wall=field(section,name+' head wall (mm)',saved?.wallMm??geometry.wallThicknessMm??'');
  const sync=()=>{depth.parentElement.hidden=profile.value!=='ELLIPSOIDAL';wall.parentElement.hidden=profile.value==='OPEN';};
  profile.addEventListener('change',sync);sync();
  return [side,{profile,depth,wall}];
 }));
 transaction(section,{...context,id:shell.id,operation:'vesselHeads',label:'vessel heads',read:()=>({
  clockRef:clock.value,releasePipe:check.checked,heads:Object.fromEntries(Object.entries(heads).map(([side,f])=>[side,{
   profile:f.profile.value,...(f.profile.value==='OPEN'?{}:{wallMm:number(f.wall)}),
   ...(f.profile.value==='ELLIPSOIDAL'?{depthMm:number(f.depth)}:{})}]))})});
 parent.append(section);return section;
}

export function appendVesselMountEditor(parent,shell,record,kind,context){
 const axial=kind==='HEAD_CROWN',name=axial?'axial nozzle':'vessel saddle',section=el('details');
 section.append(el('summary',(record?'Edit ':'Mount ')+name));
 const prior=record?.metadata?.vesselMount,hardware=record?.metadata?.saddleHardware;
 const tag=field(section,axial?'Mounted nozzle tag':'Saddle tag',record?.label||'','text');
 let read;
 if(axial){
  const heads=Object.keys(shell.geometry.vesselHeads||{}).filter(side=>shell.geometry.vesselHeads[side].profile!=='OPEN');
  if(!heads.length)return;
  const side=options(section,'Nozzle head datum',heads.map(side=>[side,side==='START'?'Start head crown':'End head crown']),prior?.side||heads[0]);
  const projection=field(section,'Axial projection beyond crown (mm)',prior?.projectionMm),od=field(section,'Axial nozzle outside diameter (mm)',record?.geometry.odMm),
   wall=field(section,'Axial nozzle wall (mm)',record?.geometry.wallThicknessMm);
  const release=record?field(section,'Release axial nozzle pipe end',undefined,'checkbox'):null;
  read=()=>({tag:tag.value,odMm:number(od),wallThicknessMm:number(wall),releasePipe:Boolean(release?.checked),mount:{side:side.value,projectionMm:number(projection)}});
 }else{
  const station=field(section,'Saddle station from start tangent (mm)',prior?.stationMm),azimuth=field(section,'Saddle azimuth (deg)',prior?.azimuthDeg),
   width=field(section,'Saddle hardware width (mm)',hardware?.widthMm),thickness=field(section,'Saddle plate thickness (mm)',hardware?.thicknessMm),
   wrap=field(section,'Saddle wrap (deg)',hardware?.wrapDeg),density=field(section,'Saddle material density (kg/m³, optional)',hardware?.densityKgM3),
   source=field(section,'Saddle hardware source',hardware?.sourceRef||'','text');
  section.append(el('p','Clocking starts at the vessel datum axis and increases about the start-to-end axis.'));
  read=()=>({tag:tag.value,mount:{stationMm:number(station),azimuthDeg:number(azimuth)},hardware:{
   widthMm:number(width),thicknessMm:number(thickness),wrapDeg:number(wrap),densityKgM3:density.value.trim()?number(density):null,sourceRef:source.value}});
 }
 transaction(section,{...context,id:record?.id||shell.id,operation:axial?'vesselAxialNozzle':'vesselSaddle',label:name,
  read:()=>({...read(),...(!record?{childId:uid(axial?'nozzle':'saddle')}:{})})});
 parent.append(section);return section;
}
