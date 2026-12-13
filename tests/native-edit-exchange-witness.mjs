import assert from 'node:assert/strict';
const axes=['x','y','z'],a={handle:'A',start:{x:100,y:200,z:300},end:{x:400,y:500,z:700}},b={handle:'B',start:{x:-50,y:-70,z:11},end:{x:-120,y:80,z:42}};
export const sourceLines=[a,b];
const sentinel={handle:'D',start:{x:800,y:-120,z:65},end:{x:950,y:230,z:180}};
export const sourceForCase=c=>c?.op==='delete'?[a,b,sentinel]:sourceLines;
export const targetIndices=c=>c.op!=='delete'||c.axis==='x'?[0]:c.axis==='y'?[1]:[0,1];
export function nativeEditCases(){
 return ['move','rotate','copy','delete'].flatMap((op,i)=>axes.map((axis,j)=>({op,axis,angle:j===1?-90:90,delta:j===1?-25:25,from:(i+j)%2?'3D':'Viewer',label:op+'-'+axis})));
}
export function makeNativeLineFixture(c){
 const rows=['0','SECTION','2','HEADER','9','$ACADVER','1','AC1015','9','$INSUNITS','70','4','0','ENDSEC','0','SECTION','2','ENTITIES'];
 for(const line of sourceForCase(c))rows.push('0','LINE','5',line.handle,'8','0','10',line.start.x,'20',line.start.y,'30',line.start.z,'11',line.end.x,'21',line.end.y,'31',line.end.z);
 return rows.concat('0','ENDSEC','0','EOF','').join('\n');
}
export function expectedNativeLines(c){
 const transform=p=>{
  if(c.op==='rotate'){const {x,y,z}=p,s=c.angle/90;return c.axis==='x'?{x,y:-s*z,z:s*y}:c.axis==='y'?{x:s*z,y,z:-s*x}:{x:-s*y,y:s*x,z};}
  return {...p,[c.axis]:p[c.axis]+c.delta};
 };
 const edited={handle:c.op==='copy'?null:a.handle,start:transform(a.start),end:transform(a.end)};
 return c.op==='delete'?sourceForCase(c).filter((_,i)=>!targetIndices(c).includes(i)):c.op==='copy'?[a,b,edited]:[edited,b];
}
// Independent DXF group-code reader for these LINE-only fixtures; the application
// parser/writer is not used to derive expected coordinates or source handles.
export function readNativeLines(text){
 const tokens=String(text).replace(/^\uFEFF/,'').split(/\r?\n/),rows=[];let section='',record=null,awaitSection=false,insunits=null,awaitUnits=false,eof=false,entitiesSeen=false;
 const close=()=>{if(record){const point=base=>({x:Number(record[base]),y:Number(record[base+10]),z:Number(record[base+20])});const row={handle:String(record[5]||'').toUpperCase(),layer:record[8]??'0',start:point(10),end:point(11)};assert.ok(/^[0-9A-F]+$/.test(row.handle)&&axes.every(k=>Number.isFinite(row.start[k])&&Number.isFinite(row.end[k])),'Invalid native LINE');rows.push(row);record=null;}};
 for(let i=0;i+1<tokens.length;i+=2){const code=Number(tokens[i].trim()),value=tokens[i+1].trim();assert.ok(!eof,'Data after EOF');if(code===0){close();if(value==='SECTION'){assert.ok(!section&&!awaitSection,'Nested section');awaitSection=true;section='';}else if(value==='ENDSEC'){assert.ok(section&&!awaitSection,'Unmatched ENDSEC');section='';}else if(value==='EOF'){assert.ok(!section&&!awaitSection,'Unclosed section');eof=true;}else if(section==='ENTITIES'){assert.equal(value,'LINE','Unexpected non-LINE entity in LINE fixture');record={};}continue;}
  if(awaitSection&&code===2){section=value;if(section==='ENTITIES')entitiesSeen=true;awaitSection=false;continue;}
  if(section==='HEADER'&&code===9)awaitUnits=value==='$INSUNITS';else if(awaitUnits&&code===70){insunits=Number(value);awaitUnits=false;}
  if(record)record[code]=value;
 }close();assert.ok(eof&&entitiesSeen&&!section&&!awaitSection,'Incomplete DXF structure');return {rows,insunits};
}
const closePoint=(p,q)=>p&&q&&axes.every(k=>Number.isFinite(p[k])&&Math.abs(p[k]-q[k])<=1e-6);
export function verifyNativeLines(actual,expected,{handles=false}={}){
 assert.equal(actual.length,expected.length,'LINE count');
 const remaining=[...actual];if(handles)assert.equal(new Set(actual.map(r=>r.handle)).size,actual.length,'Duplicate native handles');
 for(const e of expected){const i=remaining.findIndex(r=>(!handles||!e.handle||r.handle===e.handle)&&(!handles||(r.layer??'0')===(e.layer??'0'))&&closePoint(r.start,e.start)&&closePoint(r.end,e.end));assert.ok(i>=0,'Missing expected LINE '+JSON.stringify(e));remaining.splice(i,1);}
}
