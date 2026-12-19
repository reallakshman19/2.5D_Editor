// Admit the source-qualified NPS8 BW gate rows as layout references, not production authority.
import {createHash} from 'node:crypto';
const base='docs/Pipedata/Database';
const indexPath=base+'/Gensets/SearchFile.csv';
const hash=s=>createHash('sha256').update(s).digest('hex');
const cells=s=>s.replace(/^\uFEFF/,'').split(',').map(c=>c.trim().replace(/^"|"$/g,''));
const positive=s=>/^\d+(\.\d+)?$/.test(s??'')&&Number(s)>0;
function sourceRow(source,text){
 const f=text.split(/\r?\n/).map(cells),header=f[1]||[];
 const hits=f.flatMap((row,i)=>i>=2&&row[0]==='8'&&row[1]==='200'?[{row,line:i+1}]:[]);
 const col=label=>{const a=header.flatMap((v,i)=>v===label?[i]:[]);if(a.length!==1)throw Error(source+' must contain exactly one '+label);return a[0];};
 if(header[0]!=='NPS'||header[1]!=='DN'||hits.length!==1)throw Error('Ambiguous gate source row: '+source);
 const [{row,line}]=hits;
 const value=(label,unit)=>{const n=col(label),sourceCell=row[n];if(!positive(sourceCell))throw Error('Missing positive '+label+' in '+source+' at '+line);
  return {value:Number(sourceCell),unit,basis:'SOURCE_VALUE',sourceColumn:label,sourceColumnNumber:n+1,sourceCell};};
 return {source,line,sha256:hash(text),length:value('BW-F/F',source.includes('_Imperial_')?'in':'mm'),mass:value('BW KG','kg')};
}
export async function gateLayoutRows(readSource){
 const index=await readSource(indexPath),hits=index.split(/\r?\n/).flatMap((s,i)=>{const r=cells(s);return r[0]==='Vlbw1'?[{r,line:i+1}]:[];});
 if(hits.length!==1||hits[0].r[1]!=='ButtWelded Gate Valve')throw Error('Original BW gate family identity not verified');
 return Promise.all(['150','300','600','900','1500','2500'].map(async rating=>{
  const metric=base+'/Vlfl/VLV1'+rating+'.csv',imperial=base+'/Vlfl/VLV1_Imperial_'+rating+'.csv';
  const [a,b]=await Promise.all([metric,imperial].map(async p=>sourceRow(p,await readSource(p))));
  if(Math.abs(a.length.value-b.length.value*25.4)>.5||a.mass.value!==b.mass.value)throw Error('BW gate unit-source disagreement at class '+rating);
  return {id:'VALVE|GATE|BUTTWELD|NPS8|CL'+rating+'|NA',componentType:'VALVE',valveType:'GATE',
   endType:'BUTTWELD',nps:'8',dn:200,classRating:rating,facing:'NA',dataStatus:'PARTIAL',
   usage:'LAYOUT_ONLY',source:a.source,sourceRowNumber:a.line,datasetVersion:'editor-pcd-gate-bw-layout/v1',
   dimensions:{buttWeldLengthMm:a.length},weights:{},
   referenceOnly:{buttWeldKg:a.mass,alternateSource:b,sourceSha256:a.sha256,familyIdentity:{source:indexPath,line:hits[0].line,code:'Vlbw1'}}};
 }));
}
