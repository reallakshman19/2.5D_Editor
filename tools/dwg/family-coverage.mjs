import {readFile,readdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {DxfDocumentParser} from '../../formats/dxf/parser/dxf-document-parser.js';
import {bindProjection} from '../../formats/dwg/identity.js';
import {args} from './inventory.mjs';
const o=args(),families=new Map();
const obtain=type=>{if(!families.has(type))families.set(type,{type,sourceObjects:0,sourceEntities:0,projectedEntities:0,mappedEntities:0,rewriteObservations:{},drawings:new Set()});return families.get(type);};
for(const f of (await readdir(o.input)).filter(x=>x.endsWith('-open.json'))){
 const id=f.replace('-open.json',''),s=JSON.parse(await readFile(resolve(o.input,f)));
 const doc=DxfDocumentParser.parse(await readFile(resolve(o.input,id+'.dxf')));
 const mapping=bindProjection(doc,s.inventory,s.sourceSha256);
 for(const obj of s.inventory.objects){const r=obtain(obj.type);r.sourceObjects++;r.sourceEntities+=Number(obj.entity);r.drawings.add(id);}
 for(const e of doc.entityIndex.values()){const r=obtain(e.type);r.projectedEntities++;if(mapping.byEditorId.has(e.id))r.mappedEntities++;}
 try{const rw=JSON.parse(await readFile(resolve(o.input,id+'-rewrite.json')));
  for(const issue of rw.issues){const r=obtain(issue.entityType||'UNSCOPED');r.rewriteObservations[issue.code]=(r.rewriteObservations[issue.code]||0)+1;}
 }catch(e){if(e.code!=='ENOENT')throw e;}
}
const rows=[...families.values()].map(x=>({...x,drawings:[...x.drawings],retention:'NOT independently verified at family level'})).sort((a,b)=>b.sourceObjects-a.sourceObjects);
await writeFile(o.out,JSON.stringify(rows,null,2));
