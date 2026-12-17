import {readFile,writeFile,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {DxfDocumentParser} from '../../formats/dxf/parser/dxf-document-parser.js';
import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {bindProjection} from '../../formats/dwg/identity.js';
import {args} from './inventory.mjs';
const o=args(),rows=[];
for(const dir of o.inputs.split(','))for(const file of (await readdir(dir)).filter(x=>x.endsWith('-open.json'))){
 const id=file.replace('-open.json',''),native=JSON.parse(await readFile(resolve(dir,file))),projection=await readFile(resolve(dir,id+'.dxf'));
 try{
  const doc=DxfDocumentParser.parse(projection);
  const row={id,objectCount:native.inventory.objects.length,readOnly:doc.readOnly,rootEntities:doc.entities.length,allEntities:doc.entityIndex.size,diagnosticCount:doc.diagnostics?.length??0,diagnostics:doc.diagnostics?.slice(0,5)};
  if(doc.readOnly){rows.push({...row,status:'FAIL',reason:'Production DXF projection is read-only/invalid'});continue;}
  const session=new CadDocumentSession();session.loadDxf(projection,id+'.dxf');
  const bind=bindProjection(session.document,native.inventory,native.sourceSha256);
  rows.push({...row,status:native.issues.length||bind.issues.length?'PARTIAL':'PASS',mapped:bind.byEditorId.size,mappingIssues:bind.issues.length,primitiveCount:session.renderModel.primitives.length});
  session.authority.close();
 }catch(error){rows.push({id,status:'FAIL',reason:error.message});}
 await writeFile(o.out,JSON.stringify(rows,null,2));
}
