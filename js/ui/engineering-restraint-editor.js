import {CommandTypes} from '../../editor/command-types.js';
import {resolveRestraint,restraintSchemaProblem,RESTRAINT_DIRECTIONS,RESTRAINT_NUMERIC_FIELDS} from '../../core/engineering/support-restraints.js';
import {parseFittingDirection} from '../../core/engineering/fitting-direction.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const textVector=v=>v?[v.x,v.y,v.z].join(','):'';
export function appendRestraintEditor(root,rows,pipeAxis,run,{type=CommandTypes.SET_SUPPORT_RESTRAINT,initialIntent=null}={}){
 root.append(el('div','Support restraints · model XYZ'));const captures=[];
 const button=(text,fn)=>{const b=el('button',text);b.type='button';b.onclick=fn;return b;};
 function editor(record,index){
  const details=el('details'),summary=el('summary',record?record.kind+' · '+record.frame+' · '+(record.direction||'Unspecified'):'Add restraint');details.append(summary);
  const fields={};
  function control(k,label,options){
   const wrap=el('label',label+' '),c=el(options?'select':'input');if(options)for(const v of options){const o=el('option',v||'Not specified');o.value=v;c.append(o);}
   c.setAttribute('aria-label',label);c.style.width='100%';wrap.append(c);details.append(wrap);fields[k]={wrap,c};return c;
  }
  // WT-01 E-41: suggest the standard kinds; free text stays allowed for source kinds.
  const kind=control('kind','Kind');kind.value=record?.kind||'';kind.setAttribute('list','engineering-restraint-kinds');
  if(!document.getElementById('engineering-restraint-kinds')){const list=el('datalist');list.id='engineering-restraint-kinds';for(const v of ['REST','GUIDE','LINESTOP','LIMITSTOP','ANCHOR','SPRING','HANGER','RESTRAINT'])list.append(Object.assign(el('option'),{value:v}));document.body.append(list);}
  control('frame','Frame',['','GLOBAL','PIPE']).value=record?.frame||'';
  control('direction','Direction',['',...RESTRAINT_DIRECTIONS]).value=record?.direction||'';
  control('vector','Global custom XYZ').value=textVector(record?.vector);
  control('reference','Pipe lateral reference XYZ').value=textVector(record?.reference);
  for(const [k,label] of RESTRAINT_NUMERIC_FIELDS){
   const c=control(k,label);c.type='number';c.step='any';c.value=record?.[k]??'';
  }
  control('connectionTargetId','Connection target ID (optional; source identity)').value=record?.connectionTargetId??'';
  const side=control('unilateral','Action',['','Bilateral','Unilateral']);side.value=typeof record?.unilateral==='boolean'?(record.unilateral?'Unilateral':'Bilateral'):'';
  function refresh(){const frame=fields.frame.c.value,direction=fields.direction.c.value.replace(/[+-]$/,'');fields.vector.wrap.hidden=frame!=='GLOBAL'||direction!=='CUSTOM';fields.reference.wrap.hidden=frame!=='PIPE'||!['LATERAL','LATERAL_2'].includes(direction);}
  const draft=initialIntent?.find(d=>d.index===index);if(draft){for(const [k,f] of Object.entries(fields))if(Object.hasOwn(draft.fields,k))f.c.value=draft.fields[k];details.open=Boolean(draft.open);}fields.frame.c.onchange=refresh;fields.direction.c.onchange=refresh;refresh();captures.push(()=>({index,open:details.open,fields:Object.fromEntries(Object.entries(fields).map(([k,f])=>[k,f.c.value]))}));
  const status=el('div');status.setAttribute('aria-live','polite');
  if(record){
   const d=resolveRestraint(record,pipeAxis),axes=d.resolvedAxes??(d.resolvedAxis?[d.resolvedAxis]:[]),problem=restraintSchemaProblem(record);
   status.textContent=[axes.length?'Resolved XYZ '+axes.map(textVector).join(' / '):d.directionWarning,problem?'Outside UXML restraint schema · '+problem:null].filter(Boolean).join(' · ');
  }
  details.addEventListener('input',()=>{
   const kind=fields.kind.c.value.trim().toUpperCase(),frame=fields.frame.c.value;
   const problem=kind&&frame&&restraintSchemaProblem({kind,frame,direction:fields.direction.c.value,
    unilateral:side.value?side.value==='Unilateral':undefined,
    vector:parseFittingDirection(fields.vector.c.value),reference:fields.reference.c.value.trim()||null});
   status.textContent=problem?'Outside UXML restraint schema · '+problem:'';
  });
  details.append(button(record?'Apply restraint':'Add restraint',()=>{
   const payload={kind:fields.kind.c.value.trim().toUpperCase(),frame:fields.frame.c.value,direction:fields.direction.c.value||null};
   if(!payload.kind||!payload.frame){status.textContent='Enter kind and frame';return;}
   if(!record&&!side.value){status.textContent='Choose a one-way or two-way restraint';return;}
   for(const k of ['vector','reference'])if(!fields[k].wrap.hidden)payload[k]=fields[k].c.value.trim()||null;
   for(const [k] of RESTRAINT_NUMERIC_FIELDS){const c=fields[k].c;payload[k]=c.value.trim()===''?null:c.valueAsNumber;}
   payload.connectionTargetId=fields.connectionTargetId.c.value.trim()||null;
   if(side.value)payload.unilateral=side.value==='Unilateral';
   run(type,{action:record?'update':'add',index,fields:payload});
  }));
  if(record)details.append(button('Remove restraint',()=>run(type,{action:'remove',index})));
  details.append(status);root.append(details);
 }
 rows.forEach(editor);editor(null,rows.length);return ()=>captures.map(c=>c());
}
