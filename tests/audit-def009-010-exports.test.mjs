import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRouteEngine} from '../editor/route-engine.js';
import {EngineeringInventory} from '../core/engineering/inventory.js';
import {MTO_COLUMNS} from '../formats/engineering/export-mto-csv.js';
import {inventorySheets} from '../formats/engineering/export-mto-xlsx.js';
import {columnName,writeXlsx} from '../formats/engineering/xlsx-writer.js';
import {serializeEngineeringPcf} from '../formats/engineering/export-pcf.js';
// Independent reader: walks the central directory, so offsets, sizes and names are all checked.
function unzip(bytes){
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),end=bytes.length-22,out={};assert.equal(v.getUint32(end,true),0x06054B50);
 let at=v.getUint32(end+16,true);assert.equal(at+v.getUint32(end+12,true),end);
 for(let i=0;i<v.getUint16(end+10,true);i++){
  assert.equal(v.getUint32(at,true),0x02014B50);const size=v.getUint32(at+24,true),n=v.getUint16(at+28,true),local=v.getUint32(at+42,true),name=new TextDecoder().decode(bytes.subarray(at+46,at+46+n));
  assert.equal(v.getUint32(local,true),0x04034B50);const start=local+30+v.getUint16(local+26,true)+v.getUint16(local+28,true);
  out[name]=new TextDecoder().decode(bytes.subarray(start,start+size));at+=46+n;
 }
 return out;
}
test('DEF-010 workbook keeps numbers numeric, text literal and XML valid',()=>{
 assert.deepEqual([0,25,26,701,702].map(columnName),['A','Z','AA','ZZ','AAA']);
 const bytes=writeXlsx([{name:'A',columns:['Text','Number','Blank'],rows:[['=1+1 <&"\u0001',12.5,null],['Ø 4"',0,'']]}]),x=unzip(bytes)['xl/worksheets/sheet1.xml'];
 assert.match(x,/<c r="A2" t="inlineStr"><is><t xml:space="preserve">=1\+1 &lt;&amp;&quot;<\/t>/);assert.match(x,/<c r="B2"><v>12\.5<\/v>/);assert.match(x,/<c r="B3"><v>0<\/v>/);assert.doesNotMatch(x,/r="C2"|<f>/);
 assert.deepEqual(writeXlsx([{name:'A',columns:['a'],rows:[]}]),writeXlsx([{name:'A',columns:['a'],rows:[]}]));
 for(const name of ['','a/b','x'.repeat(32)])assert.throws(()=>writeXlsx([{name,columns:['a'],rows:[]}]),/sheet name/);
});
test('DEF-010 MTO workbook carries the same rows and totals as the inventory',t=>{
 const e=createRouteEngine();
 try{
  e.createPolyline([{x:0,y:0,z:0},{x:3000,y:0,z:0},{x:3000,y:2000,z:0}],{size:'100',odMm:114.3,wallThicknessMm:6.02,materialGrade:'A106-B'});
  const inv=new EngineeringInventory();for(const r of e.getRoutes())inv.updateRoute(r);const result=inv.result({includeOccurrences:true}),bytes=writeXlsx(inventorySheets(result)),files=unzip(bytes);
  assert.match(files['xl/workbook.xml'],/name="MTO".*name="Occurrences".*name="Basis"/);
  const rows=files['xl/worksheets/sheet1.xml'].match(/<row /g).length;assert.equal(rows,result.physicalRows.length+1);
  // openpyxl, when present, is a second opinion from a real spreadsheet reader.
  const dir=mkdtempSync(join(tmpdir(),'mto-'));
  try{
   const file=join(dir,'mto.xlsx');writeFileSync(file,bytes);
   const py=spawnSync('python3',['-I','-c',"import sys,json,openpyxl\nwb=openpyxl.load_workbook(sys.argv[1])\nws=wb['MTO']\nr=[[c.value for c in row] for row in ws.iter_rows()]\nprint(json.dumps([wb.sheetnames,r[0],r[1:],ws.freeze_panes]))",file],{encoding:'utf8'});
   if(py.status!==0){t.diagnostic('openpyxl not available; checked with the built-in reader only');return;}
   const [names,head,body,frozen]=JSON.parse(py.stdout);assert.deepEqual(names,['MTO','Occurrences','Basis']);assert.equal(frozen,'A2');assert.equal(head[0],MTO_COLUMNS[0][1]);
   const length=head.indexOf(MTO_COLUMNS.find(([k])=>k==='lengthMm')[1]),total=body.reduce((s,r)=>s+(r[length]||0),0);
   assert.ok(Math.abs(total-result.pipeLengthMm/1000)<1e-9);
  }finally{rmSync(dir,{recursive:true});}
 }finally{e.dispose();}
});
test('DEF-009 authored fittings get a symbol key and item code only where type and ends are known',()=>{
 const p=(x,y=0,z=0)=>({x,y,z}),c=(id,type,geometry,attributes)=>({id,type,geometry:{bore:100,...geometry},attributes}),run={ep1:p(0),ep2:p(200)};
 const text=serializeEngineeringPcf({model:{routes:[],components:[
  c('elbow','ELBOW',{ep1:p(0),cp:p(150),ep2:p(150,150)},{ENDTYPE:'BW','CATALOGUE-RECORD-ID':'FITTING|ELBOW 90'}),c('gate','VALVE',run,{SUBTYPE:'GATE',ENDTYPE:'FLANGED'}),
  c('flange','FLANGE',run,{SUBTYPE:'SO'}),c('unknown','VALVE',run,{SUBTYPE:'GATE'}),c('own','VALVE',run,{SUBTYPE:'GATE',ENDTYPE:'FLANGED',SKEY:'VVFL'}),
 ]}});
 const block=id=>text.text.split(/\n(?=\S)/).find(b=>b.includes('ENGINEERING-ID '+id+'\n'))||'';
 const skey=id=>block(id).match(/^\s+SKEY (.*)$/m)?.[1];
 assert.deepEqual(['elbow','gate','flange','unknown','own'].map(skey),['ELBW','VTFL','FLSO',undefined,'VVFL']);
 assert.match(block('elbow'),/ITEM-CODE FITTING\|ELBOW_90/);assert.match(text.warnings.join('\n'),/unknown: SKEY not assigned/);
});
