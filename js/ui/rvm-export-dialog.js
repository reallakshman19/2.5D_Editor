// The model as RVM with its ATT file, for Navisworks and other review programs: finished solids with
// readable names, one top group or one file for each discipline, and the marks of the overlays in a group
// of their own. The heavy part runs in a worker.
import {DISCIPLINES,reviewInsulation,reviewParts,roundSource} from '../../core/engineering/review-parts.js';
import {zipFiles} from '../../formats/zip-store.js';
const plural=(n,word)=>n+' '+word+(n===1?'':'s'),some=list=>list.slice(0,3).join(', ')+(list.length>3?' and '+(list.length-3)+' more':'');
const fileName=name=>String(name||'model').replace(/\.[a-z0-9]{2,6}$/i,'').replace(/[\\/:*?"<>|\u0000-\u001f]+/g,' ').trim()||'model';
/**
 * `start` holds what the start of the page has loaded already: {el,select,ownWorkspaceDialog,namedMaterial,OVERLAYS,shownParts}.
 * Importing it here would cut the start into more files.
 * @returns {Function} closes the dialog and stops the work
 */
export function openRvmExport({getComponents,getSolidSnapshot,projectName,download,status,start:{el,select,ownWorkspaceDialog,namedMaterial,OVERLAYS,shownParts}}){
 const parts=reviewParts(shownParts(getComponents()),{namedMaterial});
 if(!parts.length){status('There is nothing in the model to export as RVM','active');return ()=>{};}
 const name=fileName(projectName()),count=d=>parts.filter(p=>p.review.discipline===d).length,overlays=OVERLAYS.map(o=>({...o,parts:parts.filter(p=>o.appliesTo(p.c))})).filter(o=>o.parts.length);let worker=null,closed=false;
 const d=el('dialog'),form=el('form'),summary=el('p'),notes=el('ul'),actions=el('footer'),go=el('button','Export'),cancel=el('button','Cancel'),boxes=[],layers=[];
 const close=()=>{closed=true;worker?.terminate();worker=null;if(d.open)d.close();d.remove();};
 d.className='engineering-dialog engineering-dialog--compact rvm-export-dialog';d.setAttribute('aria-label','Export RVM');summary.setAttribute('role','status');actions.className='engineering-dialog-actions';go.type='submit';cancel.type='button';cancel.onclick=close;
 const choices=(title,rows,list)=>{const set=el('fieldset');set.append(el('legend',title));for(const [value,label] of rows){const l=el('label'),i=el('input');i.type='checkbox';i.checked=true;i.value=value;l.append(i,el('span',label));set.append(l);list.push(i);}return set;};
 form.append(el('h3','Export RVM'),choices('Disciplines',DISCIPLINES.filter(count).map(x=>[x,x+' ('+count(x)+')']),boxes));if(overlays.length)form.append(choices('Overlays',overlays.map(o=>[o.id,o.title+' ('+o.parts.length+')']),layers));
 const all=[...boxes,...layers],files=select(form,'Files',[['ONE','One file, a group for each discipline'],['EACH','A file for each discipline (ZIP)']],'ONE');files.parentNode.hidden=all.length<2;
 for(const text of ['Pipes, bends and reducers are solid to the outside diameter; everything else has its true shape.',...(overlays.length?['Overlays explain the model. They have their own group, so that one click hides them. A part without a body of its own, such as a plain rest, shows only there.']:[]),'The ATT file holds the properties. Keep it beside the RVM file, under the same name.'])notes.append(Object.assign(el('li',text),{className:'note'}));
 const chosen=()=>new Set(boxes.filter(b=>b.checked).map(b=>b.value)),marked=()=>overlays.filter(o=>layers.some(b=>b.checked&&b.value===o.id));
 const refresh=()=>{
  const wanted=chosen(),drawn=marked(),n=parts.filter(p=>wanted.has(p.review.discipline)).length,total=wanted.size+drawn.length;go.disabled=!total;
  summary.textContent=total?[...(n?[plural(n,'part')]:[]),...drawn.map(o=>o.title.toLowerCase())].join(' and ')+(files.value==='EACH'&&total>1?' in '+total+' files':' in one file'):'Choose at least one discipline or overlay.';
 };
 for(const c of [files,...all])c.onchange=refresh;
 const compute=message=>new Promise((resolve,reject)=>{
  worker=new Worker(new URL('../../runtime/engineering/rvm-worker.js',import.meta.url),{type:'module'});
  worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.result);worker.onerror=e=>reject(Error(e.message||'the background worker did not start'));
  worker.postMessage(message,[...new Set(message.geometries.flatMap(g=>[g.positions.buffer,...(g.indices?[g.indices.buffer]:[])]))]);
 });
 async function run(){
  const wanted=chosen(),drawn=marked().map(o=>({id:o.id,title:o.title,parts:o.parts.map(({c,review})=>({c:{id:c.id,type:c.type,geometry:c.geometry,attributes:c.attributes,metadata:c.metadata},review}))})),each=files.value==='EACH'&&wanted.size+drawn.length>1;
  for(const c of [files,...all,go])c.disabled=true;summary.textContent='Collecting the finished solids…';
  const byId=new Map(parts.map(p=>[p.c.id,p])),snapshot=await getSolidSnapshot(()=>!closed,null,null,false,true);if(closed)return;
  const rows=[],without=[],solid=new Set(snapshot.entities.map(e=>e.id));let covers=0;
  for(const entity of snapshot.entities){
   const own=byId.get(entity.id),owner=byId.get(entity.ownerId),review=own?own.review:owner?reviewInsulation(owner):null;
   if(review&&wanted.has(review.discipline))rows.push({entity:{id:entity.id,type:entity.type,parts:entity.parts,primitives:entity.primitives},review,source:own?roundSource(own.c):null});
  }
  // A part with a solid can still miss its insulation, when the shape of that is not known.
  for(const x of snapshot.excluded){const p=byId.get(x.id);if(!p||!wanted.has(p.review.discipline))continue;if(solid.has(x.id))covers++;else without.push([x.id,p.review.name+(x.reason==='No solid builder'?'':' ('+x.reason+')')]);}
  if(!rows.length&&!drawn.length)throw Error('none of these parts has a solid shape');
  summary.textContent='Writing '+plural(rows.length,'part')+'…';
  const list=each?[...DISCIPLINES.filter(x=>rows.some(r=>r.review.discipline===x)).map(x=>({name:name+' '+x,parts:rows.filter(r=>r.review.discipline===x)})),...drawn.map(o=>({name:name+' '+o.title,parts:[],overlays:[o]}))]:[{name,parts:rows,overlays:drawn}];
  const result=await compute({name,geometries:snapshot.geometries,files:list});if(closed)return;
  const explained=new Set(result.marked),left=[...without.filter(([id])=>!explained.has(id)).map(([,text])=>text),...result.left];
  if(!result.files.length)throw Error('no part could be written: '+some(left));
  if(each)download(zipFiles(result.files.flatMap(f=>[{name:f.name+'.rvm',data:f.rvm},{name:f.name+'.att',data:f.att}])),name+' RVM.zip','application/zip');
  else{const f=result.files[0];download(new Blob([f.rvm],{type:'application/octet-stream'}),f.name+'.rvm');download(f.att,f.name+'.att','text/plain;charset=utf-8');}
  const written=result.files.reduce((n,f)=>n+f.parts,0),marks=result.files.reduce((n,f)=>n+f.marks,0);
  const warnings=[...(left.length?[plural(left.length,'part')+' without a solid shape left out: '+some(left)]:[]),...(covers?['insulation without a known shape left out on '+plural(covers,'part')]:[]),...(result.open?[plural(result.open,'part')+' written as a surface that is not closed']:[]),...(result.coarseMm?['far from the origin, so positions are rounded by up to '+result.coarseMm.toFixed(1)+' mm']:[])];
  close();status('RVM download requested: '+[...(written?[plural(written,'part')]:[]),...(marks?[plural(marks,'mark')]:[])].join(' and ')+(warnings.length?' — '+warnings.join('; '):''),warnings.length?'active':'ok');
 }
 form.onsubmit=e=>{e.preventDefault();run().catch(error=>{if(closed)return;worker?.terminate();worker=null;for(const c of [files,...all])c.disabled=false;refresh();summary.textContent='RVM export failed: '+error.message;status('RVM export failed: '+error.message,'error');});};
 actions.append(go,cancel);form.append(summary,notes,actions);d.append(form);document.body.append(d);d.addEventListener('close',close,{once:true});refresh();ownWorkspaceDialog(d,close);d.showModal();return close;
}
