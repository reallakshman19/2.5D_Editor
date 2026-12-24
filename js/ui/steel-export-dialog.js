// Steel to other programs: an IFC4 file, or a model for SteelSections analysis. What is written, what is
// assumed and what is left out is listed before the download, from the same data as the file.
import {ownWorkspaceDialog} from './workspace-overlay-lifecycle.js';
import {STEEL_MEMBER} from '../../core/engineering/steel-member.js';
import {isTrayRoute} from '../../core/engineering/steel-member-edit.js';
import {steelJoints,steelScopes} from '../../core/engineering/steel-joints.js';
import {steelExportMembers} from '../../core/engineering/steel-export-members.js';
import {exportSteelIfc,IFC_MIME} from '../../formats/ifc/export-steel-ifc.js';
import {ANALYSIS_BASES,ANALYSIS_GRADES,analysisGrade,buildSteelAnalysisModel} from '../../formats/engineering/export-steel-analysis.js';
import {el,select} from './steel-fields.js';
const plural=(n,word)=>n+' '+word+(n===1?'':'s');
export function addSteelExport(after,{getModel,getSelectedId,download,status}){
 const button=el('button','Export steel');button.type='button';button.className='hifi-btn';button.id='hifi-btn-export-steel';button.title='Steel members as IFC, or as a SteelSections analysis model';after.insertAdjacentElement('afterend',button);
 let dialog=null;const close=()=>{const d=dialog;dialog=null;if(d?.open)d.close();d?.remove();};
 button.onclick=()=>{
  close();const model=getModel(),steel=(model.routes||[]).filter(r=>r.segments?.some(s=>s.kind===STEEL_MEMBER)&&!isTrayRoute(r));
  if(!steel.length){status('There are no steel members in this model','active');return;}
  const picked=/^route:(.*):seg:[^:]*$/.exec(getSelectedId?.()||'')?.[1],frame=picked&&steel.some(r=>r.id===picked)?steelScopes(steelJoints(steel),picked).FRAME:[];
  const d=dialog=el('dialog'),form=el('form'),summary=el('p'),list=el('ul'),actions=el('footer'),go=el('button','Download'),cancel=el('button','Cancel');
  d.className='engineering-dialog engineering-dialog--compact steel-export-dialog';d.setAttribute('aria-label','Export steel');summary.setAttribute('aria-live','polite');actions.className='engineering-dialog-actions';go.type='submit';cancel.type='button';cancel.onclick=close;
  form.append(el('h3','Export steel'));
  const format=select(form,'Format',[['IFC','IFC4 model (.ifc)'],['ANALYSIS','SteelSections analysis (.json)']],'IFC'),scope=select(form,'Members',[['ALL','All '+plural(steel.length,'steel member')],...(frame.length>1&&frame.length<steel.length?[['FRAME','Frame joined to the selected member ('+frame.length+')']]:[])],'ALL');
  // No default for the bases: how they are held changes every result.
  const bases=select(form,'Column bases',[['','Choose'],['FIXED','Fixed'],['PINNED','Pinned'],['NONE','No supports, I will add them']],''),basis=select(form,'Design basis',ANALYSIS_BASES,ANALYSIS_BASES[0][0]),grade=select(form,'Grade for the checks',[['','Choose'],...ANALYSIS_GRADES.map(g=>[g,g])],'');
  const ids=()=>scope.value==='FRAME'?frame:null,row=(text,kind)=>{const li=el('li',text);li.dataset.kind=kind;return li;};
  const suggest=()=>{const wanted=ids()&&new Set(ids());grade.value=analysisGrade(wanted?steel.filter(r=>wanted.has(r.id)):steel)?.grade??'';};
  function build(){
   if(format.value==='IFC'){
    const {members,projectId,loose}=steelExportMembers(model,ids()),{text,count,warnings}=exportSteelIfc(members,{projectId});
    return {summary:plural(count,'steel member')+' as columns, beams and members with catalogue profiles',notes:['Solids stop at the end cut-backs; each member keeps its line between the joints.','Pipes, cable trays, plates, bolts and welds are not included.'],warnings:[...warnings,...(loose?[plural(loose,'steel item')+' without two ends left out']:[])],save:()=>download(text,'steel-model.ifc',IFC_MIME)};
   }
   if(!bases.value)throw Error('Choose how the column bases are held.');if(!grade.value)throw Error('Choose the steel grade for the checks.');
   const r=buildSteelAnalysisModel(model,{routeIds:ids(),bases:bases.value,codeBasis:basis.value,grade:grade.value}),s=r.summary;
   return {summary:plural(s.members,'member')+', '+plural(s.joints,'joint')+', '+plural(s.supports,'support')+(s.parts>1?', '+s.parts+' separate parts':''),notes:['In SteelSections open 3D Workbench, then Open model.',...r.notes],warnings:r.warnings,save:()=>download(JSON.stringify(r.model,null,1),'steel-analysis.json')};
  }
  const refresh=()=>{
   for(const c of [bases,basis,grade])c.parentNode.hidden=format.value==='IFC';go.disabled=false;
   try{const r=build();summary.textContent=r.summary;list.replaceChildren(...r.warnings.map(w=>row(w,'warning')),...r.notes.map(n=>row(n,'note')));}catch(e){summary.textContent=e.message;list.replaceChildren();go.disabled=true;}
  };
  for(const c of [format,bases,basis,grade])c.onchange=refresh;scope.onchange=()=>{suggest();refresh();};
  form.onsubmit=event=>{event.preventDefault();try{const r=build();r.save();status('Steel export requested: '+r.summary+(r.warnings.length?' — '+r.warnings.join(' '):''),r.warnings.length?'active':'ok');close();}catch(e){summary.textContent=e.message;status(e.message,'error');}};
  actions.append(go,cancel);form.append(summary,list,actions);d.append(form);document.body.append(d);d.addEventListener('close',()=>{d.remove();if(dialog===d)dialog=null;},{once:true});suggest();refresh();ownWorkspaceDialog(d,close);d.showModal();
 };
 return ()=>{close();button.remove();};
}
