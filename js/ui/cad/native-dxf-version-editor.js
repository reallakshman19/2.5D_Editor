import {ownWorkspaceDialog} from '../workspace-overlay-lifecycle.js';

// Explicit conversion selection, never silently changes the live document version.
const versions=[['AC1015','R2000'],['AC1018','R2004'],['AC1021','R2007'],['AC1024','R2010'],['AC1027','R2013'],['AC1032','R2018']];
export function forwardDxfOptions(source){const i=versions.findIndex(([v])=>v===source);return i<0?[]:versions.filter((_,j)=>j>=Math.max(2,i));}
export function chooseNativeDxfVersion({session,save,status}){
 const doc=session.document;if(!doc)throw Error('Open native DXF first');
 const root=document.createElement('dialog'),title=document.createElement('h3');title.textContent='Export DXF copy';root.append(title);
 root.className='engineering-dialog engineering-dialog--compact';
 root.setAttribute('aria-label',title.textContent);
 ownWorkspaceDialog(root);
 const note=document.createElement('p');note.textContent='Original '+doc.source.acadVersion+' stays unchanged. Choose a compatible forward version.';root.append(note);
 const select=document.createElement('select');select.setAttribute('aria-label','DXF export version');const empty=document.createElement('option');empty.value='';empty.textContent='Choose version';select.append(empty);for(const [v,t] of forwardDxfOptions(doc.source.acadVersion)){const o=document.createElement('option');o.value=v;o.textContent=t+' ('+v+')';select.append(o);}root.append(select);
 const action=document.createElement('button'),cancel=document.createElement('button');action.textContent='Export copy';cancel.textContent='Cancel';action.type=cancel.type='button';root.append(action,cancel);document.body.append(root);root.addEventListener('close',()=>root.remove(),{once:true});cancel.onclick=()=>root.close();
 const revision=doc.revision;action.onclick=()=>{try{if(!select.value)throw Error('Choose a DXF version');if(session.document!==doc||doc.revision!==revision)throw Error('Drawing changed; reopen export options');const name=(session.sourceName||'drawing.dxf').replace(/\.dxf$/i,'')+'-'+select.value+'.dxf';save(name,{version:select.value});root.close();}catch(e){status(e.message);note.textContent=e.message;}};root.showModal();return root;
}
