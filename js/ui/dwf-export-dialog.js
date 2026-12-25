// The model or the drawing as DWF, for Navisworks and Design Review. The shapes are the finished solids of the
// 3D view, with the names, groups and colours of the RVM file. The other way makes the shapes again from UXML
// by the rules of a schema, which can be replaced. The heavy part runs in a worker.
import {isoPartMeta} from '../popups/iso/iso-scene-ingest.js';
import {DISCIPLINES,reviewInsulation,reviewParts} from '../../core/engineering/review-parts.js';
import {nativeMeasurementUnits} from '../../formats/dxf/native-units.js';
import {nativePipeOccurrenceId} from '../../formats/uxml/source-occurrence-id.js';
import {drawingRows} from '../../formats/dwf/drawing-rows.js';
import {keepOptions,lastOptions} from './last-options.js';
const plural=(n,word)=>n+' '+(n===1?word:word.endsWith('y')?word.slice(0,-1)+'ies':word+'s'),some=list=>list.slice(0,3).join(', ')+(list.length>3?' and '+(list.length-3)+' more':'');
const fileName=name=>String(name||'model').replace(/\.[a-z0-9]{2,9}$/i,'').replace(/[\\/:*?"<>|\u0000-\u001f]+/g,' ').trim()||'model';
const SIZE_AND_LINE='{NominalBore}-{Pipeline}';

/** A pattern such as '{NominalBore}-{Pipeline}' with the values of a part. A part that lacks one keeps its name. */
export function nameBy(pattern,name,part){
 let whole=true;const text=String(pattern||'').replace(/\{([^{}]+)\}/g,(_,key)=>{const v=key==='Name'?name:part[key];if(v===''||v===undefined||v===null)whole=false;return v??'';}).trim();return whole&&text?text:name;
}
/**
 * The parts with a solid as rows for formats/dwf/solid-scene.js.
 * @param {{parts:Object[], snapshot:Object, wanted:Function, pattern?:string}} input `parts` as from reviewParts,
 *  `wanted` tells which of them go into the file
 * @returns {{rows:Object[], without:string[][], covers:number}} `without`: [id, name and reason] of parts without a solid
 */
export function solidRows({parts,snapshot,wanted,pattern=''}){
 const byId=new Map(parts.map(p=>[p.c.id,p])),solid=new Set(snapshot.entities.map(e=>e.id)),rows=[],without=[];let covers=0;
 for(const entity of snapshot.entities){
  const own=byId.get(entity.id),part=own||byId.get(entity.ownerId);if(!part||!wanted(part))continue;
  const review=own?own.review:reviewInsulation(part),meta=isoPartMeta(part.c,entity).meta,{TYPE,...properties}=review.attributes;
  rows.push({id:entity.id,groups:review.groups,name:own?nameBy(pattern,review.name,meta):review.name,color:review.color,part:{...meta,Name:review.name,...(own?{}:{Type:'INSULATION'})},properties:{...properties,SOURCE_UID:entity.id},bodies:entity.parts});
 }
 // A part with a solid can still miss its insulation, when the shape of that is not known.
 for(const x of snapshot.excluded){const p=byId.get(x.id);if(!p||!wanted(p))continue;if(solid.has(x.id))covers++;else without.push([x.id,p.review.name+(x.reason==='No solid builder'?'':' ('+x.reason+')')]);}
 return {rows,without,covers};
}
/** The marks of an overlay as rows; their bodies are added to `geometries`. */
export async function markRows({overlay,parts,geometries,buildMarks,solid=new Set()}){
 const marksOf=await overlay.load(),rows=[];
 for(const {c,review} of parts){
  const marks=marksOf(c);if(!marks.length)continue;const root=buildMarks(c,marks);root.updateMatrixWorld(true);
  root.children.forEach((group,i)=>{
   const bodies=[],mark=marks[i];group.traverse(node=>{
    const g=node.isMesh&&node.geometry,at=g&&g.getAttribute('position');if(!at)return;const positions=new Float64Array(at.count*3);for(let k=0;k<at.count;k++){positions[3*k]=at.getX(k);positions[3*k+1]=at.getY(k);positions[3*k+2]=at.getZ(k);}
    bodies.push({geometry:geometries.push({positions,indices:g.getIndex()?Uint32Array.from(g.getIndex().array):null})-1,matrix:node.matrixWorld.elements.slice()});
   });
   // A support without a body of its own is there only through its mark.
   const alone=!solid.has(c.id)&&i===0,{TYPE,...properties}=review.attributes,meta=isoPartMeta(c).meta;
   if(bodies.length)rows.push({id:c.id,groups:['Overlays',overlay.title],name:review.name+' '+mark.kind.toLowerCase(),color:mark.color,part:{...meta,Name:review.name,...(alone?{}:{Type:'MARK'})},properties:{...properties,...mark.attributes,SOURCE_UID:c.id},bodies});
  });
  root.traverse(node=>{node.geometry?.dispose?.();node.material?.dispose?.();});
 }
 return rows;
}

/** Part numbers as the UXML file has them: parts that came from UXML get back the number of their source. */
export function uxmlIds(model){
 if(!model?.uxmlSource)return id=>id;
 const ids=new Map(model.uxmlSource.projectionIds||[]),pipes=new Map((model.routes||[]).flatMap(r=>(r.segments||[]).map(s=>['route:'+r.id+':seg:'+s.id,[r,s]])));
 return id=>ids.get(id)??(pipes.has(id)?nativePipeOccurrenceId(model,...pipes.get(id)):id);
}

/**
 * `start` holds what the start of the page has loaded already: {el,select,ownWorkspaceDialog,namedMaterial,OVERLAYS,shownParts,buildMarks}.
 * `getDrawing` gives {document, primitives, name} while a drawing is on the screen, else null; `getUxml` gives
 * {text, model, warnings} as the UXML export writes them.
 * @returns {Function} closes the dialog and stops the work
 */
export function openDwfExport({getComponents,getSolidSnapshot,getSelectionIds,getDrawing,getUxml,projectName,download,status,start:{el,select,ownWorkspaceDialog,namedMaterial,OVERLAYS,shownParts,buildMarks}}){
 const drawing=getDrawing?.()||null,parts=drawing?[]:reviewParts(shownParts(getComponents()),{namedMaterial}),lines=new Set(drawing?.primitives.map(p=>p.sourceEntityId));
 if(!parts.length&&!lines.size){status('There is nothing to export as DWF','active');return ()=>{};}
 const name=fileName(drawing?.name||projectName()),what=drawing?'entity':'part',many=n=>plural(n,what),unit=drawing?nativeMeasurementUnits(drawing.document).mmPerUnit:1;
 const known=drawing?lines:new Set(parts.map(p=>p.c.id)),picked=new Set((getSelectionIds?.()||[]).filter(id=>known.has(id)));
 const overlays=OVERLAYS.map(o=>({...o,parts:parts.filter(p=>o.appliesTo(p.c))})).filter(o=>o.parts.length),kept=lastOptions('dwf',{names:'',own:'{Name}',up:'Z',picture:true,sheet:false,supports:'symbolic',detail:'engineering_3d'});
 let worker=null,closed=false,schema=null,report=null;
 const d=el('dialog'),form=el('form'),summary=el('p'),notes=el('ul'),actions=el('footer'),go=el('button','Export'),save=el('button','Save list'),cancel=el('button','Cancel'),boxes=[],layers=[];
 const close=()=>{closed=true;worker?.terminate();worker=null;if(d.open)d.close();d.remove();};
 d.className='engineering-dialog engineering-dialog--compact dwf-export-dialog';d.setAttribute('aria-label','Export DWF');summary.setAttribute('role','status');actions.className='engineering-dialog-actions';go.type='submit';cancel.type=save.type='button';save.hidden=true;cancel.onclick=close;
 const box=(label,value,on)=>{const l=el('label'),i=el('input');i.type='checkbox';i.checked=on;i.value=value;l.append(i,el('span',label));return [l,i];};
 const choices=(parent,title,rows,list)=>{const set=el('fieldset');set.append(el('legend',title));for(const [value,label,on=true] of rows){const [l,i]=box(label,value,on);set.append(l);list.push(i);}parent.append(set);return set;};
 const field=(parent,label,control)=>{const l=el('label');l.className='engineering-inspector-field';control.setAttribute('aria-label',label);l.append(el('span',label),control);parent.append(l);return control;},input=(type,value)=>Object.assign(el('input'),{type,value});

 form.append(el('h3','Export DWF'));
 const scope=select(form,'What',[['ALL',drawing?'The whole drawing ('+many(lines.size)+')':'The whole model ('+many(parts.length)+')'],...(picked.size?[['PICKED','Only what is picked ('+many(picked.size)+')']]:[])],'ALL');scope.parentNode.hidden=!picked.size;
 const inScope=p=>scope.value==='ALL'||picked.has(p.c.id),count=x=>parts.filter(p=>inScope(p)&&p.review.discipline===x).length;
 const groups=parts.length?choices(form,'Disciplines',DISCIPLINES.filter(x=>parts.some(p=>p.review.discipline===x)).map(x=>[x,x]),boxes):null,marks=overlays.length?choices(form,'Overlays',overlays.map(o=>[o.id,o.title]),layers):null;
 const way=select(form,'Shapes',[['SOLID','As in the 3D view'],['SCHEMA','Made from UXML by a schema']],'SOLID');way.parentNode.hidden=Boolean(drawing);
 const more=el('details'),extra=[];more.className='engineering-disclosure';more.append(el('summary','More'));form.append(more);
 const names=select(more,'Names in the tree',[['','As in the editor'],[SIZE_AND_LINE,'Size and line, such as 150-L-101'],['OWN','By a pattern…']],kept.names),own=field(more,'Pattern',input('text',kept.own));if(drawing)names.parentNode.hidden=true;own.title='Words in braces are filled in: {Name} {Pipeline} {NominalBore} {Type} {SCHEDULE} {PIPING-CLASS} {STEEL-SECTION}';
 const up=select(more,'Up is',[['Z','Z, as in the model'],['Y','Y'],['TURN','Turned by angles…']],kept.up),angles=field(more,'Turn about X, Y, Z in degrees',input('text','0, 0, 0'));
 const supports=select(more,'Supports',[['symbolic','As symbols'],['physical','As blocks'],['hybrid','Both']],kept.supports),detail=select(more,'Fittings',[['engineering_3d','In detail'],['compact_5p','Simple shapes'],['schematic_2d','Flat symbols']],kept.detail),file=field(more,'Own schema (JSON)',input('file',''));file.accept='.json,application/json';
 choices(more,'Also in the file',[['picture','A preview picture',kept.picture],['sheet','A 2D sheet with four views',kept.sheet]],extra);const [picture,sheet]=extra;
 file.onchange=async()=>{schema=null;const f=file.files?.[0];if(f)try{const text=await f.text();JSON.parse(text);schema=text;}catch(e){file.value='';summary.textContent='That schema cannot be read: '+e.message;return;}refresh();};

 const chosen=()=>new Set(boxes.filter(b=>b.checked).map(b=>b.value)),wanted=set=>p=>inScope(p)&&set.has(p.review.discipline),marked=()=>way.value==='SCHEMA'?[]:overlays.filter(o=>layers.some(b=>b.checked&&b.value===o.id)).map(o=>({...o,parts:o.parts.filter(inScope)})).filter(o=>o.parts.length);
 const controls=()=>[...form.querySelectorAll('input,select')];
 const lead=text=>notes.replaceChildren(...text.map(t=>el('li',t)));
 function refresh(){
  const bySchema=way.value==='SCHEMA',set=chosen(),n=drawing?(scope.value==='ALL'?lines:picked).size:parts.filter(wanted(set)).length,drawn=marked();
  for(const [i,b] of boxes.entries())b.nextSibling.textContent=DISCIPLINES.filter(x=>parts.some(p=>p.review.discipline===x))[i]+' ('+count(b.value)+')';
  if(marks)marks.hidden=bySchema;for(const c of [supports,detail,file])c.parentNode.hidden=!bySchema;own.parentNode.hidden=names.value!=='OWN';angles.parentNode.hidden=up.value!=='TURN';
  go.disabled=!n&&!drawn.length;save.hidden=true;report=null;go.textContent='Export';cancel.textContent='Cancel';
  summary.textContent=go.disabled?'Choose at least one discipline or overlay.':[...(n?[many(n)]:[]),...drawn.map(o=>o.title.toLowerCase())].join(' and ')+' in '+name+'.dwf';
  lead(drawing?['Each line becomes a thin bar, sorted by layer. Text and dimensions stay in the DXF export.',...(unit?[]:['The drawing does not name its unit. One unit is taken as 1 mm.'])]
   :bySchema?['The shapes are made again from the UXML data. A section that the schema does not know is left out, and beams keep their full length between the joints. The list names what is missing.']
   :[...(overlays.length?['Overlays explain the model. A part without a body of its own, such as a plain rest, shows only there.']:[]),'Names, groups and colours are those of the RVM export. The properties are in the same file.']);
 }
 for(const c of [scope,way,names,up,...boxes,...layers])c.onchange=refresh;
 const turn=()=>{if(up.value!=='TURN')return null;const list=angles.value.split(/[\s,;]+/).filter(Boolean).map(Number);if(list.length!==3||!list.every(Number.isFinite))throw Error('type three angles, such as 0, 0, 90');return list;};
 const compute=(message,buffers=[])=>new Promise((resolve,reject)=>{
  worker=new Worker(new URL('../../runtime/engineering/dwf-worker.js',import.meta.url),{type:'module'});
  worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.result);worker.onerror=e=>reject(Error(e.message||'the background worker did not start'));
  worker.postMessage(message,[...new Set(buffers)]);
 }).finally(()=>{worker?.terminate();worker=null;});
 async function bySchema(set,angle){
  const {text,model,warnings=[]}=await getUxml();if(closed)return null;const subset=parts.filter(wanted(set)),idOf=uxmlIds(model),label=names.value==='OWN'?'custom':names.value?'bore_and_pipeline':'mark_or_name',pattern=own.value;
  const r=await compute({uxml:text,title:name,only:subset.length<parts.length?subset.map(p=>idOf(p.c.id)):undefined,customSchema:schema||undefined,supportRenderMode:supports.value,detailTier:detail.value,include2dSheet:sheet.checked,includeThumbnail:picture.checked,deterministicTimestampUtc:new Date().toISOString(),
   orientation:{preset:angle?'custom':up.value==='Y'?'zUpToYUp':'identity',rotationDeg:angle||[0,0,0],pivot:'origin'},
   treeHoverLabels:{piping:label,steel:label==='custom'?label:'mark_or_name',cableTray:label==='custom'?label:'mark_or_name',support:label==='custom'?label:'name_and_type',...(label==='custom'?{pipingTemplate:pattern,steelTemplate:pattern,cableTrayTemplate:pattern,supportTemplate:pattern}:{})}});
  if(!r)return null;const s=r.reconciliation.summary,named=new Map(parts.map(p=>[idOf(p.c.id),p.review.name])),reason={UNKNOWN_SECTION:'the schema does not know its section'};
  return {bytes:r.bytes,parts:s.exportedSourceCount,left:r.reconciliation.unexportedItems.map(u=>(named.get(u.sourceId)||u.sourceName||u.sourceId)+' ('+(reason[u.reasonCode]||u.detail||u.reasonCode)+')'),warnings:[...r.warnings,...warnings,...(s.totalFallbackCount?[plural(s.totalFallbackCount,'value')+' filled in by the schema']:[])],details:r.reconciliation};
 }
 async function bySolids(set,angle){
  const snapshot=await getSolidSnapshot(()=>!closed,null,null,false,true);if(closed)return null;
  const {rows,without,covers}=solidRows({parts,snapshot,wanted:wanted(set),pattern:names.value==='OWN'?own.value:names.value}),geometries=[...snapshot.geometries],solid=new Set(rows.map(r=>r.id)),shown=new Set();
  for(const overlay of marked())for(const row of await markRows({overlay,parts:overlay.parts,geometries,buildMarks,solid})){rows.push(row);shown.add(row.id);}if(closed)return null;
  if(!rows.length)throw Error('none of these parts has a solid shape');summary.textContent='Writing '+many(rows.length)+'…';
  // Only the shapes that are used travel to the worker.
  const used=new Map(),list=[];for(const row of rows)row.bodies=row.bodies.map(b=>{if(!used.has(b.geometry)){used.set(b.geometry,list.length);list.push({positions:geometries[b.geometry].positions,indices:geometries[b.geometry].indices});}return {geometry:used.get(b.geometry),matrix:b.matrix};});
  const r=await compute({title:name,rows,geometries:list,up:up.value,angles:angle,sheet:sheet.checked,picture:picture.checked},list.flatMap(g=>[g.positions.buffer,...(g.indices?[g.indices.buffer]:[])]));
  return {...r,left:[...without.filter(([id])=>!shown.has(id)).map(([,text])=>text),...r.left],warnings:[...(covers?['insulation without a known shape left out on '+plural(covers,'part')]:[]),...(r.open?[plural(r.open,'part')+' written as a surface that is not closed']:[])]};
 }
 async function byLines(angle){
  const {rows,left}=drawingRows(drawing.primitives,{mmPerUnit:unit||1,selection:scope.value==='ALL'?null:picked});if(!rows.length)throw Error('there are no lines to write; text and dimensions need the DXF export');
  const r=await compute({title:name,rows,up:up.value,angles:angle,sheet:sheet.checked,picture:picture.checked},rows.flatMap(x=>[x.mesh.positions.buffer,x.mesh.indices.buffer]));
  return {...r,left:[...r.left,...[...left].map(([kind,n])=>plural(n,kind))],warnings:[]};
 }
 async function run(){
  const angle=turn(),set=chosen();keepOptions('dwf',{names:names.value,own:own.value,up:up.value==='TURN'?'Z':up.value,picture:picture.checked,sheet:sheet.checked,supports:supports.value,detail:detail.value});
  for(const c of [...controls(),go])c.disabled=true;summary.textContent=drawing?'Collecting the lines…':'Collecting the parts…';
  const r=drawing?await byLines(angle):way.value==='SCHEMA'?await bySchema(set,angle):await bySolids(set,angle);if(closed||!r)return;
  download(new Blob([r.bytes],{type:'model/vnd.dwf'}),name+'.dwf');
  const wrote='DWF download requested: '+many(r.parts),warnings=[...(r.left.length?[(drawing?'':plural(r.left.length,what)+' ')+'left out: '+some(r.left)]:[]),...(sheet.checked&&r.sheet===false?['the 2D sheet is left out, the model is too large for it']:[]),...r.warnings];
  status(wrote+(warnings.length?' — '+warnings.join('; '):''),warnings.length?'active':'ok');
  if(!warnings.length){close();return;}
  // Something is missing or simplified: say what, before the window goes.
  for(const c of controls())c.disabled=false;refresh();summary.textContent=wrote+'.';lead([...r.warnings.map(w=>w[0].toUpperCase()+w.slice(1)+'.'),...(sheet.checked&&r.sheet===false?['The 2D sheet is left out: the model is too large for it.']:[]),...(r.left.length?['Left out: '+some(r.left)+'.']:[])]);
  report={file:name+'.dwf',parts:r.parts,leftOut:r.left,notes:r.warnings,...(r.details?{details:r.details}:{})};save.hidden=false;go.textContent='Export again';cancel.textContent='Close';
 }
 save.onclick=()=>report&&download(new Blob([JSON.stringify(report,null,1)],{type:'application/json'}),name+' DWF report.json');
 form.onsubmit=e=>{e.preventDefault();run().catch(error=>{if(closed)return;for(const c of controls())c.disabled=false;refresh();summary.textContent='DWF export failed: '+error.message;status('DWF export failed: '+error.message,'error');});};
 actions.append(go,save,cancel);form.append(summary,notes,actions);d.append(form);document.body.append(d);d.addEventListener('close',close,{once:true});refresh();ownWorkspaceDialog(d,close);d.showModal();return close;
}
