// Portable UXML duplicate-field audit, mirrored in the standalone converter.
// Historical geometrySourceRecord is not a second live authority. Compare the
// actual native raw and typed duplicates, preserving both typed values.
const geometryKeys=['odMm','wallThicknessMm','wallMm','branchOdMm','branchWallThicknessMm','reducerSmallOdMm','reducerSmallWallThicknessMm','flangeOdMm','flangeThicknessMm','flangeBoreMm','flangeHubBaseOdMm','flangeHubEndOdMm','flangeHubLengthMm','flangeBoltCircleMm','flangeBoltHoleMm','flangeBoltCount','flangeMatingFace','flangeBoltClockDeg','faceToFaceMm','valveOverallHeightMm','valveHandwheelDiaMm','oletOdMm','oletHoleMm','oletHeightMm'];
const identifierKeys=['SOURCE','ROUTE_ID','SEGMENT_ID','PREV_SEGMENT_ID','NEXT_SEGMENT_ID','BRANCH_ROUTE_ID','ENGINEERING-HOST-SEGMENT','ENGINEERING_ATTACHMENT_ID','ROUTE','SEGMENT'];
const numericKeys=['BEND-RADIUS-MM','ANGLE','ENGINEERING-HOST-STATION-FRACTION','LENGTH','BRANCH_LENGTH'];
const jsonKeys=['ENGINEERING-ATTACHMENT','ENGINEERING-PORTS'];
const absent=v=>v===null||v===undefined||v==='';
const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
const parse=(v,kind)=>{
 if(absent(v))return {empty:true};
 if(kind==='number'||kind==='mm'||kind==='deg'){
  if(typeof v==='number')return Number.isFinite(v)?{n:v}:{invalid:true};
  if(typeof v!=='string')return {invalid:true};
  const m=v.trim().match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*([a-z]+|°)?$/i);if(!m)return {invalid:true};
  const u=m[2]?.toLowerCase(),factor=u==null?1:kind==='mm'?{mm:1,cm:10,m:1000,in:25.4,ft:304.8}[u]:kind==='deg'&&['deg','°'].includes(u)?1:null;
  return Number.isFinite(factor)&&Number.isFinite(Number(m[1])*factor)?{n:Number(m[1])*factor}:{invalid:true};
 }
 if(kind==='json'){try{return {value:stable(typeof v==='string'?JSON.parse(v):v)};}catch{return {invalid:true};}}
 return typeof v==='string'||typeof v==='number'?{value:String(v).trim()}:{invalid:true};
};
function equivalent(a,b,kind){
 const x=parse(a,kind),y=parse(b,kind);if(x.invalid||y.invalid)return false;
 if(x.empty||y.empty)return !!x.empty&&!!y.empty;
 if('n'in x&&'n'in y)return Math.abs(x.n-y.n)<=1e-10*Math.max(1,Math.abs(x.n),Math.abs(y.n));
 return JSON.stringify(x)===JSON.stringify(y);
}
export function nativeGeometryConflicts(c){
 const raw=c.rawAttributes||{},d=c.derived||{},attrs=d.engineeringAttributes||{},geometry=d.engineeringGeometry||{},found=[];
 const compare=(r,t,typed,kind,owner)=>{
  if(!Object.hasOwn(raw,r)||!Object.hasOwn(typed,t)||equivalent(raw[r],typed[t],kind))return;
  found.push({schema:'native-geometry-conflict/1',field:t,rawField:r,rawValue:raw[r],typedValue:typed[t],authority:owner,disposition:'typed geometry/attributes retained; conflicting raw value is source evidence, not inferred geometry',message:`Conflicting duplicate source field ${r} vs ${owner}.${t}; typed value retained; review source evidence`});
 };
 for(const k of identifierKeys)compare(k,k,attrs,'id','engineeringAttributes');
 for(const [r,t] of [['routeId','ROUTE_ID'],['segmentId','SEGMENT_ID']])compare(r,t,attrs,'id','engineeringAttributes');
 for(const k of numericKeys)compare(k,k,attrs,k==='BEND-RADIUS-MM'?'mm':k==='ANGLE'?'deg':'number','engineeringAttributes');
 for(const k of jsonKeys)compare(k,k,attrs,'json','engineeringAttributes');
 for(const k of geometryKeys)compare(k,k,geometry,k.endsWith('Mm')?'mm':k.endsWith('Deg')?'deg':k==='flangeMatingFace'?'id':'number','engineeringGeometry');
 // Only explicit mm-key aliases are compared with raw physical dimensions.
 // Bare legacy OUTSIDE-DIAMETER/WALL-THICKNESS use the document unit and are
 // handled by the native unit authority, not silently equated here.
 return found;
}
export function retainedGeometryConflicts(c){
 const previous=Array.isArray(c.derived?.geometrySourceConflicts)?c.derived.geometrySourceConflicts.filter(x=>x?.schema==='native-geometry-conflict/1'&&typeof x.message==='string'):[];
 const rows=[...previous,...nativeGeometryConflicts(c)],seen=new Set();
 return rows.filter(r=>{const key=JSON.stringify([r.field,r.rawField,r.rawValue,r.typedValue,r.authority]);if(seen.has(key))return false;seen.add(key);return true;});
}
