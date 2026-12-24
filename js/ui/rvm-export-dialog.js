// The model as RVM with its ATT file, for Navisworks and other review programs: finished solids with
// readable names, one top group or one file for each discipline. The heavy part runs in a worker.
import {DISCIPLINES,reviewInsulation,reviewParts} from '../../core/engineering/review-parts.js';
import {zipFiles} from '../../formats/zip-store.js';
const plural=(n,word)=>n+' '+word+(n===1?'':'s'),some=list=>list.slice(0,3).join(', ')+(list.length>3?' and '+(list.length-3)+' more':'');
const fileName=name=>String(name||'model').replace(/\.[a-z0-9]{2,6}$/i,'').replace(/[\\/:*?"<>|\u0000-\u001f]+/g,' ').trim()||'model';
/**
 * `start` holds what the start of the page has loaded already: {el,select,ownWorkspaceDialog,canBatchPipe,namedMaterial}.
 * Importing it here would cut the start into more files.
 * @returns {Function} closes the dialog and stops the work
 */
export function openRvmExport({getComponents,getSolidSnapshot,projectName,download,status,start:{el,select,ownWorkspaceDialog,canBatchPipe,namedMaterial}}){
 const parts=reviewParts(getComponents(),{namedMaterial});
 if(!parts.length){status('There is nothing in the model to export as RVM','active');return ()=>{};}
 const name=fileName(projectName()),count=d=>parts.filter(p=>p.review.discipline===d).length;let worker=null,closed=false;
 const d=el('dialog'),form=el('form'),summary=el('p'),notes=el('ul'),actions=el('footer'),go=el('button','Export'),cancel=el('button','Cancel'),set=el('fieldset'),boxes=[];
 const close=()=>{closed=true;worker?.terminate();worker=null;if(d.open)d.close();d.remove();};
 d.className='engineering-dialog engineering-dialog--compact rvm-export-dialog';d.setAttribute('aria-label','Export RVM');summary.setAttribute('role','status');actions.className='engineering-dialog-actions';go.type='submit';cancel.type='button';cancel.onclick=close;
 set.append(el('legend','Disciplines'));
 for(const discipline of DISCIPLINES.filter(count)){const l=el('label'),i=el('input');i.type='checkbox';i.checked=true;i.value=discipline;l.append(i,el('span',discipline+' ('+count(discipline)+')'));set.append(l);boxes.push(i);}
 form.append(el('h3','Export RVM'),set);const files=select(form,'Files',[['ONE','One file, a group for each discipline'],['EACH','A file for each discipline (ZIP)']],'ONE');files.parentNode.hidden=boxes.length<2;
 for(const text of ['Pipes are solid cylinders of the outside diameter; everything else has its true shape.','The ATT file holds the properties. Keep it beside the RVM file, under the same name.'])notes.append(Object.assign(el('li',text),{className:'note'}));
 const chosen=()=>new Set(boxes.filter(b=>b.checked).map(b=>b.value));
 const refresh=()=>{const wanted=chosen(),n=parts.filter(p=>wanted.has(p.review.discipline)).length;go.disabled=!n;summary.textContent=n?plural(n,'part')+(files.value==='EACH'&&wanted.size>1?' in '+wanted.size+' files':' in one file'):'Choose at least one discipline.';};
 for(const c of [files,...boxes])c.onchange=refresh;
 const compute=message=>new Promise((resolve,reject)=>{
  worker=new Worker(new URL('../../runtime/engineering/rvm-worker.js',import.meta.url),{type:'module'});
  worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.result);worker.onerror=e=>reject(Error(e.message||'the background worker did not start'));
  worker.postMessage(message,[...new Set(message.geometries.flatMap(g=>[g.positions.buffer,...(g.indices?[g.indices.buffer]:[])]))]);
 });
 async function run(){
  const wanted=chosen(),each=files.value==='EACH'&&wanted.size>1;for(const c of [files,...boxes,go])c.disabled=true;summary.textContent='Collecting the finished solids…';
  const byId=new Map(parts.map(p=>[p.c.id,p])),snapshot=await getSolidSnapshot(()=>!closed,null,null,false);if(closed)return;
  const rows=[],left=[];
  for(const entity of snapshot.entities){
   const own=byId.get(entity.id),owner=byId.get(entity.ownerId),review=own?own.review:owner?reviewInsulation(owner):null;
   if(review&&wanted.has(review.discipline))rows.push({entity:{id:entity.id,type:entity.type,parts:entity.parts},review,cylinder:Boolean(own&&canBatchPipe(own.c))});
  }
  for(const x of snapshot.excluded){const p=byId.get(x.id);if(p&&wanted.has(p.review.discipline))left.push(p.review.name+' ('+x.reason+')');}
  if(!rows.length)throw Error('none of these parts has a solid shape');
  summary.textContent='Writing '+plural(rows.length,'part')+'…';
  const list=each?DISCIPLINES.filter(x=>rows.some(r=>r.review.discipline===x)).map(x=>({name:name+' '+x,parts:rows.filter(r=>r.review.discipline===x)})):[{name,parts:rows}];
  const result=await compute({name,geometries:snapshot.geometries,files:list});if(closed)return;left.push(...result.left);
  if(!result.files.length)throw Error('no part could be written: '+some(left));
  if(each)download(zipFiles(result.files.flatMap(f=>[{name:f.name+'.rvm',data:f.rvm},{name:f.name+'.att',data:f.att}])),name+' RVM.zip','application/zip');
  else{const f=result.files[0];download(new Blob([f.rvm],{type:'application/octet-stream'}),f.name+'.rvm');download(f.att,f.name+'.att','text/plain;charset=utf-8');}
  const written=result.files.reduce((n,f)=>n+f.parts,0),warnings=[...(left.length?[plural(left.length,'part')+' left out: '+some(left)]:[]),...(result.open?[plural(result.open,'part')+' written as a surface that is not closed']:[]),...(result.coarseMm?['far from the origin, so positions are rounded by up to '+result.coarseMm.toFixed(1)+' mm']:[])];
  close();status('RVM download requested: '+plural(written,'part')+(warnings.length?' — '+warnings.join('; '):''),warnings.length?'active':'ok');
 }
 form.onsubmit=e=>{e.preventDefault();run().catch(error=>{if(closed)return;worker?.terminate();worker=null;for(const c of [files,...boxes])c.disabled=false;refresh();summary.textContent='RVM export failed: '+error.message;status('RVM export failed: '+error.message,'error');});};
 actions.append(go,cancel);form.append(summary,notes,actions);d.append(form);document.body.append(d);d.addEventListener('close',close,{once:true});refresh();ownWorkspaceDialog(d,close);d.showModal();return close;
}
