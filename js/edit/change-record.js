// The change record of the project, and what is different from an earlier saved project. Both can go to a spreadsheet.
import {parseProject} from '../../core/engineering/project-format.js';
import {compareProjects,csv} from '../../core/engineering/project-compare.js';
import {ownWorkspaceDialog} from '../ui/workspace-overlay-lifecycle.js';
import {el} from '../ui/steel-fields.js';
import {editStyle} from './edit-style.js';
const when=at=>{const d=new Date(at);return Number.isNaN(d.getTime())?String(at||''):d.toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});};
export function openChangeRecord({model,name='project'}){
 editStyle();const d=el('dialog'),head=el('header'),title=el('h2','Change record'),x=el('button','×'),body=el('div'),foot=el('footer'),note=el('p'),file=el('input'),compare=el('button','Compare with an earlier project'),save=el('button','Save as CSV'),back=el('button','Back to the record');
 d.className='change-record';d.setAttribute('aria-label','Change record');file.type='file';file.accept='.solidplan,.json';file.hidden=true;note.setAttribute('role','status');body.className='change-record-list';for(const b of [x,compare,save,back])b.type='button';x.setAttribute('aria-label','Close');
 head.append(title,x);foot.append(note,back,compare,save,file);d.append(head,body,foot);let sheet=null;
 function table(columns,rows,empty){
  sheet=rows.length?[columns,...rows]:null;save.disabled=!sheet;if(!rows.length){body.replaceChildren(el('p',empty));return;}
  const t=el('table'),h=el('thead'),b=el('tbody'),tr=el('tr');h.append(tr);for(const c of columns){const th=el('th',c);th.scope='col';tr.append(th);}
  for(const r of rows){const row=el('tr');for(const v of r)row.append(el('td',String(v??'')));b.append(row);}t.append(h,b);body.replaceChildren(t);body.scrollTop=0;
 }
 function record(){
  const rows=[...(model.changeRecord||[])].reverse();title.textContent='Change record';back.hidden=true;compare.hidden=false;
  note.textContent=rows.length?rows.length+' change'+(rows.length===1?'':'s')+', the last one first':'';
  table(['When','What','Change','Parts','Notes'],rows.map(r=>[when(r.at),r.what,r.change,r.count,(r.notes||[]).join('; ')]),'No changes yet. Every change made with Change, Match or Swap is written here and saved with the project.');
 }
 function against(other,text){
  const rows=compareProjects(other,model);title.textContent='Compared with '+text;back.hidden=false;compare.hidden=true;note.textContent=rows.length?rows.reduce((n,r)=>n+r.count,0)+' differences in '+rows.length+' rows':'';
  table(['Where','What','Number','Difference','Marks'],rows.map(r=>[r.line,r.what,r.count,r.change,r.names.join(' ')]),'Both projects have the same parts in the same places.');
 }
 compare.onclick=()=>{file.value='';file.click();};
 file.onchange=async()=>{const [f]=file.files;if(!f)return;note.textContent='Reading '+f.name+'…';try{against(parseProject(await f.text()).project.model,f.name);}catch(e){note.textContent=f.name+' could not be read: '+e.message;}};
 back.onclick=record;
 save.onclick=()=>{const a=el('a'),url=URL.createObjectURL(new Blob([csv(sheet)],{type:'text/csv;charset=utf-8'}));a.href=url;a.download=(String(name).replace(/\.[^.]*$/,'')||'project')+(back.hidden?'-change-record':'-differences')+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 const done=()=>{if(d.open)d.close();};x.onclick=done;d.onclose=()=>d.remove();document.body.append(d);ownWorkspaceDialog(d,done);record();d.showModal();
 return d;
}
