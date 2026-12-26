// Fittings that are put onto a pipe: what the catalogue has for that pipe, how long it is, and the commands for it.
// Nothing is invented. Without one exact record there is no fitting, only the reason.
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {routeAttachmentToComponent} from '../../editor/route-engine-utils.js';
import {familyForComponent} from '../../data/catalogue/source-pin.js';
import {catalogueOccurrencePayload} from './catalogue-authoring.js';
import {matingCatalogueRows} from './catalogue-assembly-plan.js';
import {insertFlangedAssembly} from './catalogue-assembly-insertion.js';
import {endFittingLength,endFittingPayload} from './end-fitting-catalogue.js';
import {insertEndFitting} from './end-fitting.js';
import {insertPipeAttachment} from './pipe-attachments.js';
import {dnText} from './part-change-records.js';
import {isSteelRoute} from './steel-member-edit.js';
import {kindName} from './part-names.js';
const clean=v=>String(v??'').trim().toUpperCase(),present=v=>v!==null&&v!==undefined&&v!=='',by=(a,b)=>Number(a)-Number(b);
const rate=v=>clean(v).replace(/^CL(ASS)?\s*/,'').replace(/#$/,''),sch=v=>clean(v).replace(/^SCH(EDULE)?[\s.]*/,''),positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
export const PLACE_KINDS={VALVE:'Valve',FLANGE:'Flange',TEE:'Tee',REDUCER:'Reducer',SUPPORT:'Support',ELBOW:'Elbow'};
export const FIRST_OPTIONS={how:'BREAK',size:'',schedule:'',rating:'',type:'',ends:'',joint:'',gasketMm:null,branch:'',side:'MOUSE',flat:'BOTTOM',shoe:'SHOE',along:'X',level:0};
const VALVE_ORDER=['GATE','BALL','GLOBE','SWING_CHECK','WAFER_CHECK','BUTTERFLY_WAFER','BUTTERFLY_LUG','CONTROL'];
const ENDS={'FLANGED|RF':'Flanged RF','FLANGED|RTJ':'Flanged RTJ','BW|NA':'Butt weld','WAFER|NA':'Wafer','LUG|RF':'Lug RF'};
const GASKETS={SPIRAL_WOUND:'spiral wound gasket',FLAT_RING:'flat gasket',RTJ:'ring joint gasket'};
const SUPPORTS=[['REST','Rest'],['REST+GUIDE','Rest and guide'],['REST+LINESTOP','Rest and line stop'],['GUIDE','Guide'],['LINESTOP','Line stop'],['ANCHOR','Anchor'],['SPRING','Spring']];
const FAMILIES={VALVE:['VALVE','FLANGE','GASKET'],FLANGE:['FLANGE','GASKET','FITTING'],TEE:['FITTING'],REDUCER:['REDUCER'],SUPPORT:[],ELBOW:['FITTING']};
export const placeFamilies=kind=>['PIPE',...(FAMILIES[kind]||[])];
const isPipe=s=>!s.kind||s.kind==='PIPE';

/** Every pipe a fitting can be put on, with its two ends. */
export function pipeFrames(model){
 const out=[];
 for(const route of model.routes||[]){if(isSteelRoute(route))continue;const nodes=new Map(route.nodes.map(n=>[n.id,n]));
  for(const segment of route.segments){const a=nodes.get(segment.from),b=nodes.get(segment.to);if(!isPipe(segment)||!a||!b)continue;const d={x:b.x-a.x,y:b.y-a.y,z:b.z-a.z},length=Math.hypot(d.x,d.y,d.z);
   if(length>1)out.push({route,segment,a,b,length,axis:{x:d.x/length,y:d.y/length,z:d.z/length}});}}
 return out;
}
/** Size, schedule and pressure class as the pipe has them; '' where it has none. */
export function pipeValues(route,segment){const s={...route?.spec,...Object.fromEntries(Object.entries(segment?.properties||{}).filter(([,v])=>present(v)))};return {size:dnText(s.size),schedule:sch(s.schedule),rating:rate(s.rating)};}

/**
 * The choices for one kind on one pipe, and the fitting that follows from them.
 * `host` is what the pipe has, or null for a fitting without a pipe. `options` are the last ones that were used.
 * {fields:[{key,options,value,fixed}], fitting:{payload,lengthMm,name,parts}, problem, ways}
 */
export function placeChoices(kind,options,host,{resolver,finder}){
 const fields=[],rows=c=>resolver.library.rows(familyForComponent(c))||[],own=host||{size:'',schedule:'',rating:''},on=Boolean(host);
 const choose=(key,list,wanted=options[key],{fixed=false,label}={})=>{const all=list.map(o=>Array.isArray(o)?o:[o,o]),value=all.some(([v])=>v===wanted)?wanted:all[0]?.[0]??'';fields.push({key,options:all,value,fixed,label});return value;};
 const stop=(problem,ways=[])=>({fields,problem,ways});
 // The pipe has the last word on what it is. Only what it doesn't have is asked, and then the pipe gets it as well.
 const sizes=()=>{const all=[...new Set(rows('PIPE').map(r=>dnText(r.size)))].sort(by),size=own.size?choose('size',[[own.size,'DN '+own.size]],own.size,{fixed:true}):choose('size',[['','DN ?'],...all.map(v=>[v,'DN '+v])]);return size;};
 const schedules=size=>{if(own.schedule)return choose('schedule',[[own.schedule,'Sch '+own.schedule]],own.schedule,{fixed:true});const all=[...new Set(rows('PIPE').filter(r=>dnText(r.size)===size&&positive(r.wallThicknessMm)).map(r=>r.schedule))];return choose('schedule',[['','Sch ?'],...all.map(v=>[v,'Sch '+v])]);};
 const needs=what=>stop(on?'This pipe has no '+what+' yet. Choose it here; the pipe gets it too.':'Choose the '+what+'.');
 const ratings=list=>{const all=[...new Set(list.map(r=>rate(r.rating)))].filter(Boolean).sort(by);return own.rating?choose('rating',[[own.rating,'CL'+own.rating]],own.rating,{fixed:true}):choose('rating',all.map(v=>[v,'CL'+v]),options.rating||'150');};
 const done=(payload,lengthMm,name,extra={})=>({fields,fitting:{payload,lengthMm,name,...extra}}),what=(row,size)=>kindName(row.component,row)+' DN '+size;
 if(kind==='SUPPORT'){const type=choose('type',SUPPORTS),shoe=choose('shoe',[['SHOE','With shoe'],['','No shoe']]);return done({component:'SUPPORT',supportType:type,subtype:shoe||type},0,SUPPORTS.find(([v])=>v===type)[1]+' support');}
 if(kind==='ELBOW')return {fields,fitting:{payload:null,lengthMm:0,name:'Elbow'}};
 if(kind==='VALVE'){
  const size=sizes(),here=rows('VALVE').filter(r=>r.component==='VALVE'&&positive(r.faceToFaceMm??r.length)&&!r.placementHold&&r.usage!=='LAYOUT_ONLY'&&(!size||dnText(r.size)===size));
  const types=[...new Set(here.map(r=>r.subtype))].sort((a,b)=>(VALVE_ORDER.indexOf(a)+99)%99-(VALVE_ORDER.indexOf(b)+99)%99),type=choose('type',types.map(t=>[t,kindName('VALVE',{subtype:t}).replace(/ valve$/,'')]));
  const typed=here.filter(r=>r.subtype===type),rating=ratings(typed),rated=typed.filter(r=>rate(r.rating)===rating);if(!size)return needs('size');
  if(!rated.length)return stop('The catalogue has no '+kindName('VALVE',{subtype:type}).toLowerCase()+' DN '+size+' CL'+rating+'.');
  const ends=choose('ends',[...new Set(rated.map(r=>(r.endType||'')+'|'+(r.facing||'')))].map(k=>[k,ENDS[k]||k.replace('|',' ')])),valve=rated.find(r=>(r.endType||'')+'|'+(r.facing||'')===ends),length=valve.faceToFaceMm??valve.length;
  const alone=()=>done({...catalogueOccurrencePayload(valve),component:'VALVE',length},length,what(valve,size));
  if(!on||!['FLANGED','WAFER'].includes(clean(valve.endType)))return alone();
  const facing=clean(valve.endType)==='WAFER'?'RF':valve.facing,set=joints({size:valve.size,rating:valve.rating,facing});if(set.problem)return stop(set.problem,[['joint','ALONE','Valve only']]);if(set.alone)return alone();
  const wafer=clean(valve.endType)==='WAFER';
  return done({component:'VALVE',assembly:{kind:wafer?'WAFER_VALVE':'FLANGED_VALVE',valve,flange:set.flange,gasket:set.gasket,installedGasketMm:set.gasketMm}},length+2*(set.gasketMm+set.flange.length),what(valve,size),{parts:'2 flanges and 2 gaskets'});
 }
 /** Weld neck flanges and one kind of gasket that fit each other. */
 function joints(want,{alone=true}={}){
  const flange=matingCatalogueRows(want,rows('FLANGE'),'FLANGE').filter(r=>clean(r.subtype)==='WN'&&!r.placementHold&&positive(r.length)),gaskets=matingCatalogueRows(want,rows('GASKET'),'GASKET');
  const joint=choose('joint',[...Object.keys(GASKETS).filter(g=>gaskets.some(r=>r.subtype===g)).map(g=>[g,alone?'Flanges, '+GASKETS[g].replace(/ gasket$/,''):'With '+GASKETS[g]]),...(alone?[['ALONE','Valve only']]:[])]);
  if(joint==='ALONE')return {alone:true};const gasket=gaskets.filter(r=>r.subtype===joint);
  if(flange.length!==1)return {problem:'The catalogue has no single weld neck flange DN '+dnText(want.size)+' CL'+rate(want.rating)+' '+want.facing+' with a length.'};
  if(gasket.length!==1)return {problem:'The catalogue has no single gasket for this flange.'};
  const known=[gasket[0].gasketThicknessMm,gasket[0].gasketStandoffMm].find(positive);
  // The table gives the thickness of most gaskets. Where it doesn't, it is asked.
  const gasketMm=known??(positive(options.gasketMm)?options.gasketMm:null);if(known===undefined)fields.push({key:'gasketMm',number:true,value:options.gasketMm,label:'Gasket mm'});
  return gasketMm?{flange:flange[0],gasket:gasket[0],gasketMm}:{problem:'The catalogue has no thickness for this gasket. Enter the installed thickness.'};
 }
 if(kind==='FLANGE'){
  const type=choose('type',[['PAIR','Pair with gasket'],...(on?[['END','One, at the open end'],['BLIND','Blind, at the open end']]:[])]),size=sizes(),wn=rows('FLANGE').filter(r=>r.component==='FLANGE'&&clean(r.subtype)===(type==='BLIND'?'BLIND':'WN')&&!r.placementHold&&(!size||dnText(r.size)===size)),rating=ratings(wn);if(!size)return needs('size');
  const rated=wn.filter(r=>rate(r.rating)===rating);if(!rated.length)return stop('The catalogue has no such flange DN '+size+' CL'+rating+'.');
  const FACES=['RF','RTJ','FF'],faces=[...new Set(rated.map(r=>r.facing))].filter(f=>type!=='PAIR'||!on||matingCatalogueRows(rated.find(r=>r.facing===f),rows('GASKET'),'GASKET').length).sort((a,b)=>FACES.indexOf(a)-FACES.indexOf(b));
  if(!faces.length)return stop('The catalogue has no gasket for this flange.');const facing=choose('ends',faces.map(f=>['FLANGE|'+f,f])).split('|')[1],row=rated.find(r=>r.facing===facing);
  if(type!=='PAIR'){const length=endFittingLength(row);return length?done({...endFittingPayload(type==='BLIND'?'BLIND':'FLANGE',row.subtype,row,length),component:'FLANGE'},length,what(row,size),{atEnd:true}):stop('The catalogue has no length for this flange.');}
  if(!on)return done({...catalogueOccurrencePayload(row),component:'FLANGE',length:row.length},row.length,what(row,size));
  const set=joints({size:row.size,rating:row.rating,facing},{alone:false});if(set.problem)return stop(set.problem);
  return done({component:'VALVE',assembly:{kind:'FLANGE_PAIR',flange:set.flange,gasket:set.gasket,installedGasketMm:set.gasketMm}},2*set.flange.length+set.gasketMm,'Flange pair DN '+size,{parts:'2 flanges and a gasket'});
 }
 if(kind==='TEE'){
  const size=sizes(),schedule=schedules(size);if(!size)return needs('size');if(!schedule)return needs('schedule');
  const names=new Set([schedule,...finder.twins(size,schedule)]),here=rows('TEE').filter(r=>r.component==='TEE'&&clean(r.endType)==='BW'&&dnText(r.size)===size&&names.has(sch(r.schedule))&&positive(r.length)&&positive(r.branchCenterToEnd));
  const branches=[...new Set(here.map(r=>dnText(r.branchSize)||size))].sort((a,b)=>b-a);if(!branches.length)return stop('The catalogue has no tee DN '+size+' Sch '+schedule+'.');
  const branch=choose('branch',branches.map(b=>[b,'Branch DN '+b]),options.branch),side=choose('side',[['MOUSE','Towards the mouse'],['UP','Up'],['DOWN','Down']]);
  const found=finder.find('TEE',{subtype:branch===size?'EQUAL':'REDUCING',size,branchSize:branch,schedule,endType:'BW'});if(!found.row)return stop('No tee DN '+size+' x '+branch+' Sch '+schedule+': '+found.reason+'.');
  const row=finder.mate(found.row,{schedule}),run=finder.pipe(size,schedule),out=finder.pipe(branch,schedule);
  // Its branch is still open, so it is not yet the catalogue item itself, only a tee with these sizes.
  return done({component:'TEE',subtype:row.subtype,size,branchSize:branch,schedule,endType:'BW',length:row.length,branchLength:row.branchCenterToEnd,branchCenterToEnd:row.branchCenterToEnd,odMm:run?.odMm??row.odMm,wallThicknessMm:run?.wallThicknessMm,branchOdMm:out?.odMm??row.branchOdMm,branchWallThicknessMm:out?.wallThicknessMm},row.length,'Tee DN '+size+' x '+branch,{side});
 }
 if(kind==='REDUCER'){
  const type=choose('type',[['CONCENTRIC','Concentric'],['ECCENTRIC','Eccentric']]),size=sizes(),schedule=schedules(size);if(!size)return needs('size');if(!schedule)return needs('schedule');
  const names=new Set([schedule,...finder.twins(size,schedule)]),to=[...new Set(rows('REDUCER').filter(r=>r.subtype===type&&dnText(r.size)===size&&names.has(sch(r.schedule))&&positive(r.length)).map(r=>dnText(r.branchSize)))].sort((a,b)=>b-a);if(!to.length)return stop('The catalogue has no reducer from DN '+size+' Sch '+schedule+'.');
  const branch=choose('branch',to.map(b=>[b,'to DN '+b])),flat=type==='ECCENTRIC'?choose('flat',[['BOTTOM','Flat at the bottom'],['TOP','Flat at the top']]):'';
  const found=finder.find('REDUCER',{subtype:type,size,branchSize:branch,schedule,smallSchedule:schedule});if(!found.row)return stop('No reducer DN '+size+' to '+branch+' Sch '+schedule+': '+found.reason+'.');
  const row=finder.mate(found.row,{schedule});
  return done({...catalogueOccurrencePayload(row),component:'REDUCER',length:row.length,...(flat?{eccentricDirection:flat==='BOTTOM'?'Z-':'Z+'}:{})},row.length,(flat?'Eccentric reducer':'Reducer')+' DN '+size+' to '+branch);
 }
 throw Error('Unknown kind '+kind);
}
/** Supports are named PS-1, PS-2 and so on. A number that is in use, or was higher, is not given again. */
export function nextSupportName(model){
 let last=0;
 const count=tag=>{const match=/^PS-(\d+)$/.exec(String(tag??''));if(match)last=Math.max(last,Number(match[1]));};
 for(const route of model.routes||[])for(const record of route.engineering||[]){
  count(record.properties?.supportName??record.payload?.supportName);count(record.payload?.name);
 }
 for(const component of model.components||[]){count(component.attributes?.['SUPPORT-NAME']);count(component.attributes?.NAME);}
 return 'PS-'+(last+1);
}
const MARGIN=1;
/** Where the middle of the fitting can be on this pipe, or null when the pipe is too short. */
export function freeRange(length,fitting){if(!fitting.lengthMm)return {min:0,max:length};const half=fitting.lengthMm/2+MARGIN;return length>=2*half?{min:half,max:length-half}:null;}
/** The command that breaks the pipe and puts the fitting in, with what the pipe did not have yet. */
export function placeCommands({frame,stationMm,fitting,host,values={},id,direction=null,nodeId=null}){
 const routeId=frame.route.id,set=['size','schedule','rating'].filter(k=>!host[k]&&present(values[k])).map(key=>createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,{routeId,key,value:values[key]},{source:'place-on-pipe'}));
 const payload={...fitting.payload,id,routeId,segmentId:frame.segment.id,...(nodeId?{nodeId}:{stationMm}),...(direction?{branchDirection:direction}:{})};
 return [...set,createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,payload,{source:'place-on-pipe'})];
}
/** What would be made, tried on a copy of the line. {components, problem} */
export function tryOnPipe(frame,commands){
 const route=structuredClone(frame.route),p={...commands.at(-1).payload};for(const c of commands.slice(0,-1))route.spec={...route.spec,[c.payload.key]:c.payload.value};
 try{
  const set=p.assembly||p.endFitting,r=p.assembly?insertFlangedAssembly(route,p):p.endFitting?insertEndFitting(route,p):insertPipeAttachment(route,p),records=set?r.records||[]:[r],bad=set&&!records.length?r.warnings?.[0]||'It does not fit here.':records.find(x=>x.warning&&/pipe not cut|unresolved/i.test(x.warning))?.warning;
  return bad?{components:[],problem:bad}:{components:records.map(x=>routeAttachmentToComponent(route,x)),problem:''};
 }catch(e){return {components:[],problem:e.message};}
}
/** A fitting that belongs to no pipe, with its ends along one direction. */
export function freeFitting(fitting,point,along,id){
 const d={X:{x:1,y:0,z:0},Y:{x:0,y:1,z:0},Z:{x:0,y:0,z:1}}[along]||{x:1,y:0,z:0},h=fitting.lengthMm/2,at=k=>({x:point.x+d.x*k,y:point.y+d.y*k,z:point.z+d.z*k}),p=fitting.payload,up=along==='Z'?{x:1,y:0,z:0}:{x:0,y:0,z:1},l=p.branchLength;
 return createCommand(CommandTypes.INSERT_COMPONENT,{...p,id,type:p.component,point,...(h?{ep1:at(-h),ep2:at(h)}:{}),...(p.component==='TEE'&&l?{bp:{x:point.x+up.x*l,y:point.y+up.y*l,z:point.z+up.z*l}}:{})},{source:'place-free'});
}
