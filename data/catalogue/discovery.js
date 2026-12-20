import {isButtWeld,buttWeldFacing} from '../../core/engineering/valve-end.js';
import {canonicalNps} from './nominal.js';
// Discovery only: no score or alias is ever dimensional authority.
const clean=v=>String(v??'').trim().toUpperCase();
const aliases=[[/\bWELD[ -]?NECK\b/g,'WN'],[/\bSLIP[ -]?ON\b/g,'SO'],[/\bLONG[ -]?RADIUS\b/g,'LR'],[/\bSHORT[ -]?RADIUS\b/g,'SR'],[/\bBUTT[ -]?WELD(?:ED)?\b/g,'BW'],[/\bSCHEDULE\s*/g,'SCH '],[/\bCLASS\s*/g,'CL '],[/\bRAISED[ -]?FACE\b/g,'RF'],[/\bRING[ -]?TYPE[ -]?JOINT\b/g,'RTJ'],[/\bCONC\b/g,'CONCENTRIC'],[/\bECC\b/g,'ECCENTRIC']];
export function discoveryText(v){let s=clean(v);for(const [pattern,replacement] of aliases)s=s.replace(pattern,replacement);return s.replace(/\b(DN|NPS|CL|SCH)\s*(?=\d)/g,'$1 ').replace(/[^A-Z0-9./+ -]/g,' ').replace(/\s+/g,' ').trim();}
const key=(value)=>clean(value).replace(/^(CL|SCH)\s*/,'').replace(/#$/,'');
export function nominalMatches(value,row){const input=clean(value);if(!input)return true;const nps=/^NPS\s*/.test(input)||/"$/.test(input),expected=input.replace(/^(DN|NPS)\s*/,'').replace(/"$/,'').trim();return nps?Boolean(canonicalNps(expected)&&canonicalNps(expected)===canonicalNps(row.nominalNps)):expected===clean(row.size);}
export function contextCompatibility(row,attrs={}){
 const conflicts=[],unknown=[],matches=[];
 const size=attrs.SIZE??attrs.size;
 // WT-01 E-20: an olet record gives its outlet size, not the header it fits, so the
 // selected pipe's size cannot confirm it.
 if(size&&row.component==='OLET')unknown.push('Header size (olet record gives the outlet size)');
 else if(size){if(!row.size&&!row.nominalNps)unknown.push('Nominal size');else (nominalMatches(size,row)?matches:conflicts).push('Nominal size');}
 for(const [field,attr,label] of [['rating','RATING','Pressure class'],['schedule','SCHEDULE','Schedule'],['smallSchedule','SMALL-SCHEDULE','Small-end schedule'],['facing','FACING','Facing'],['endType','END-TYPE','End type'],['branchSize','BRANCH-SIZE','Branch nominal size'],['materialGrade','MATERIAL-GRADE','Material grade']]){
  const value=attrs[attr]??(field==='endType'?attrs.ENDTYPE:undefined)??attrs[field];if(!value)continue;
  const actual=field==='materialGrade'?(row.materialGrade??row.grade):row[field];
  if(row.component==='VALVE'&&isButtWeld(row.endType)&&field==='facing'&&buttWeldFacing(value)==='NA')continue;
  if(!actual){unknown.push(label);continue;}
  const normalized=v=>field==='branchSize'?clean(v).replace(/^DN\s*/,''):key(v);
  (normalized(value)===normalized(actual)?matches:conflicts).push(label);
 }
 return {conflicts,unknown,matches};
}
// WT-01 E-44: the FITTING family mixes elbows, tees and other fittings. Name the record
// component to preselect for a selected component; '' when the family holds one kind only.
export function preferredRecordComponent(type,rows){
 const kinds=new Set(rows.map(r=>r.component)),t=clean(type);
 if(kinds.size<2)return '';
 const wanted=t==='BEND'?'ELBOW':['CAP','COUPLING','CROSS'].includes(t)?'FITTING':t;
 return kinds.has(wanted)?wanted:'';
}
export function createDiscoveryIndex(rows){
 const entries=rows.map(row=>({row,text:discoveryText([row.component,row.subtype,row.id,row.standard,row.nominalNps?'NPS '+row.nominalNps:'',row.size?'DN '+row.size:'',row.rating?'CL '+row.rating:'',row.schedule?'SCH '+row.schedule:'',row.endType,row.facing,row.branchSize,row.angle,row.materialGrade].filter(Boolean).join(' '))}));
 return ({text='',size='',subtype='',context={},compatibleOnly=false,facets={}}={})=>{
  const exactId=entries.some(e=>clean(e.row.id)===clean(text)),tokens=discoveryText(text).split(' ').filter(Boolean),exactTokens=new Set(['WN','SO','LR','SR','BW','RF','RTJ','DN','NPS','CL','SCH','CONCENTRIC','ECCENTRIC']);
  return entries.filter(e=>nominalMatches(size,e.row)&&(!subtype||e.row.subtype===subtype)&&Object.entries(facets).every(([k,v])=>!v||key(e.row[k])===key(v))&&(exactId?clean(e.row.id)===clean(text):tokens.every(t=>/^\d/.test(t)||exactTokens.has(t)?e.text.split(' ').includes(t):e.text.includes(t))))
   .map(({row})=>({row,compatibility:contextCompatibility(row,context)}))
   .filter(x=>!compatibleOnly||!x.compatibility.conflicts.length)
   .sort((a,b)=>a.compatibility.conflicts.length-b.compatibility.conflicts.length||b.compatibility.matches.length-a.compatibility.matches.length||a.compatibility.unknown.length-b.compatibility.unknown.length||a.row.id.localeCompare(b.row.id));
 };
}
