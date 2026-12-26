import {authoredPipeSpecificationValues} from './connected-pipe-specification.js';
import {explicitOutsideDiameter,physicalGeometryFields} from './physical-dimensions.js';
import {dnText} from './part-change-records.js';
import {isPinnedCatalogueRow} from './catalogue-authoring.js';

const clean=value=>String(value??'').trim().toUpperCase();
const schedule=value=>clean(value).replace(/^SCH(?:EDULE)?[\s.]*/, '').replace(/^S(?=\d)/,'');
const pipe=s=>s&&(!s.kind||s.kind==='PIPE');
const held=s=>s.fixed||s.locked||s.properties?.fixed||s.properties?.locked;
const matches=(a,b)=>Math.abs(a-b)<=1e-6;
const eligible=(p,row)=>isPinnedCatalogueRow(row,'PIPE')&&row.fieldSources?.odMm&&row.fieldSources?.wallThicknessMm&&
 row.odMm>0&&row.wallThicknessMm>0&&row.wallThicknessMm<row.odMm/2&&dnText(p.size)===dnText(row.size)&&
 schedule(p.schedule)===schedule(row.schedule)&&(!p.wallThicknessMm||matches(p.wallThicknessMm,row.wallThicknessMm))&&
 (!p.materialGrade||!row.materialGrade||clean(p.materialGrade)===clean(row.materialGrade));

function authored(route,span){
 const values=authoredPipeSpecificationValues(route.spec,span.properties);
 return {...values,odMm:explicitOutsideDiameter(values),wallThicknessMm:physicalGeometryFields(values).wallThicknessMm};
}
export function exactOdAssignmentStillValid(route,span,row){
 if(!pipe(span)||held(span))return false;
 const p=authored(route,span);
 return !(p.odMm>0)&&eligible(p,row);
}

export async function previewMissingPipeOds(model,records,{yieldControl=async()=>{}}={}){
 const groups=new Map();let seen=0;
 for(const route of model.routes)for(const span of route.segments){
  if(!pipe(span))continue;
  if(++seen%2048===0)await yieldControl();
  if(explicitOutsideDiameter(authoredPipeSpecificationValues(route.spec,span.properties))>0)continue;
  const p=authored(route,span),size=dnText(p.size),sch=schedule(p.schedule),fixed=Boolean(held(span));
  const key=JSON.stringify([size,sch,p.wallThicknessMm??null,clean(p.materialGrade),fixed]);
  let group=groups.get(key);
  if(!group){
   const candidates=fixed?[]:records.exactPipeRows(size,sch).filter(row=>eligible(p,row));
   group={key,size,schedule:sch,wallThicknessMm:p.wallThicknessMm??null,materialGrade:p.materialGrade||null,
    candidates,parts:[],reason:fixed?'Locked span':!size||!sch?'Nominal size or schedule is unspecified':
     !candidates.length?'No exact source section':candidates.length>1?'Choose a source row':'One exact source section'};
   groups.set(key,group);
  }
  group.parts.push({routeId:route.id,id:span.id});
 }
 return {visited:seen,groups:[...groups.values()],missing:[...groups.values()].reduce((n,g)=>n+g.parts.length,0)};
}

export function missingPipeOdCommand(review,selections){
 const edits=review.groups.flatMap(group=>{
  const row=group.candidates.find(candidate=>candidate.id===selections.get(group.key));
  return row?group.parts.map(part=>({...part,component:'PIPE',row})):[];
 });
 if(!edits.length)throw Error('Choose an exact source row to apply');
 const routeIds=[...new Set(edits.map(e=>e.routeId))];
 return {type:'changeParts',routeId:routeIds[0],routeIds,edits,reconcileOutsideDiameters:true};
}
