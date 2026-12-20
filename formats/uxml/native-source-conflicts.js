// Portable UXML duplicate-field audit, mirrored in the standalone converter.
// Historical geometrySourceRecord is not a second live authority. Compare the
// actual native raw and typed duplicates, preserving both typed values.
const geometryKeys=['odMm','wallThicknessMm','wallMm','branchOdMm','branchWallThicknessMm','reducerSmallOdMm','reducerSmallWallThicknessMm','flangeOdMm','flangeThicknessMm','flangeBoreMm','flangeHubBaseOdMm','flangeHubEndOdMm','flangeHubLengthMm','flangeBoltCircleMm','flangeBoltHoleMm','flangeBoltCount','flangeMatingFace','flangeBoltClockDeg','faceToFaceMm','valveOverallHeightMm','valveHandwheelDiaMm','oletOdMm','oletHoleMm','oletHeightMm','oletBoreMm','oletSocketDepthMm','oletSocketBoreMm','gasketOdMm','gasketBoreMm','gasketThicknessMm','lineBlankOdMm','lineBlankBoreMm','lineBlankThicknessMm','lineBlankCentreMm','lineBlankWebWidthMm','lineBlankWebThicknessMm','lineBlankClockDeg','valveBodyOdMm','valveBoreMm','valveEndOdMm','valveBodyLengthMm','valveEndLengthMm','valveBodyWidthMm','valveSectionClockDeg','supportPlateLengthMm','supportPlateWidthMm','supportPlateThicknessMm','supportPlateOffsetMm','supportPlateAzimuthDeg'];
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
 const raw=c.rawAttributes||{},d=c.derived||{},attrs=d.engineeringAttributes||{},geometry=d.engineeringGeometry||{},dimensions=d.dimensions||{},found=[];
 const kindFor=k=>k.endsWith('Mm')?'mm':k.endsWith('Deg')?'deg':k==='flangeMatingFace'?'id':'number';
 const authored=(field,value,kind)=>Array.isArray(d.geometrySourceAmendments)&&d.geometrySourceAmendments.some(a=>a?.changes?.some(r=>r.field===field&&equivalent(r.entered,value,kind)));
 const compare=(rawRecord,r,t,typed,kind,owner,prefix='')=>{
  if(!Object.hasOwn(rawRecord,r)||!Object.hasOwn(typed,t)||equivalent(rawRecord[r],typed[t],kind))return;
  const field=t,rawField=prefix+r,isAmendment=owner==='engineeringGeometry'&&authored(field,typed[t],kind);
  found.push({schema:'native-geometry-conflict/1',field,rawField,rawValue:rawRecord[r],typedValue:typed[t],authority:owner,authorityStatus:isAmendment?'explicit-amendment-vs-prior-evidence':'contradictory-source-typed-geometry-unverified',disposition:isAmendment?'explicit entered geometry retained; prior value retained as evidence':'typed geometry/attributes retained as usable but not independently source-qualified; conflicting source value retained',message:`Conflicting duplicate source field ${rawField} vs ${owner}.${t}; ${isAmendment?'explicit amendment retained; original source value preserved':'typed value retained with contradictory source authority; review source evidence'}`});
 };
 for(const k of identifierKeys)compare(raw,k,k,attrs,'id','engineeringAttributes');
 for(const [r,t] of [['routeId','ROUTE_ID'],['segmentId','SEGMENT_ID']])compare(raw,r,t,attrs,'id','engineeringAttributes');
 for(const k of numericKeys)compare(raw,k,k,attrs,k==='BEND-RADIUS-MM'?'mm':k==='ANGLE'?'deg':'number','engineeringAttributes');
 for(const k of jsonKeys)compare(raw,k,k,attrs,'json','engineeringAttributes');
 for(const k of geometryKeys){
  compare(raw,k,k,geometry,kindFor(k),'engineeringGeometry');
  compare(dimensions,k,k,geometry,kindFor(k),'engineeringGeometry','derived.dimensions.');
 }
 compare(dimensions,'wallMm','wallThicknessMm',geometry,'mm','engineeringGeometry','derived.dimensions.');
 compare(raw,'wallMm','wallThicknessMm',geometry,'mm','engineeringGeometry');
 const object=v=>{try{const x=typeof v==='string'?(v.trim()?JSON.parse(v):{}):v;return x&&typeof x==='object'&&!Array.isArray(x)?x:{};}catch{return {};}};
 const dict=object(raw.catalogueOverrides),json=object(raw['CATALOGUE-OVERRIDES']),typedOverrides=object(attrs['CATALOGUE-OVERRIDES']);
 // Compare installed overrides, not nominal catalogue field sources (e.g.
 // actual 3.2 mm gasket vs independently documented nominal 3.3 mm).
 for(const k of geometryKeys){
  compare(dict,k,k,json,kindFor(k),'rawAttributes.CATALOGUE-OVERRIDES','rawAttributes.catalogueOverrides.');
  compare(dict,k,k,geometry,kindFor(k),'engineeringGeometry','rawAttributes.catalogueOverrides.');
  compare(json,k,k,geometry,kindFor(k),'engineeringGeometry','rawAttributes.CATALOGUE-OVERRIDES.');
  compare(json,k,k,typedOverrides,kindFor(k),'engineeringAttributes.CATALOGUE-OVERRIDES','rawAttributes.CATALOGUE-OVERRIDES.');
 }
 // Bare legacy OUTSIDE-DIAMETER/WALL-THICKNESS remain document-unit authority,
 // resolved by the native unit audit, not equated here without known units.
 return found;
}
export function retainedGeometryConflicts(c){
 const previous=Array.isArray(c.derived?.geometrySourceConflicts)?c.derived.geometrySourceConflicts.filter(x=>x?.schema==='native-geometry-conflict/1'&&typeof x.message==='string'):[];
 const rows=[...previous,...nativeGeometryConflicts(c)],seen=new Set();
 return rows.filter(r=>{const key=JSON.stringify([r.field,r.rawField,r.rawValue,r.typedValue,r.authority]);if(seen.has(key))return false;seen.add(key);return true;});
}

// Body existence and native numerical readability do not prove source authority.
export function sourceGeometryAuthority(c,conflicts=retainedGeometryConflicts(c)){
 const amendments=c.derived?.geometrySourceAmendments||[],authored=Boolean(c.derived?.geometryAssembly)||amendments.some(a=>a.kind==='authored');
 if(conflicts.some(r=>r.authorityStatus!=='explicit-amendment-vs-prior-evidence'))return 'contradictory-source-typed-geometry-unverified';
 if(authored)return 'explicitly-authored-not-original-source';
 if(amendments.length)return 'entered-documentary-evidence-not-independently-verified';
 return 'source-record-boundary-not-independently-certified';
}
export function stampSourceGeometryAuthority(c){
 const conflicts=retainedGeometryConflicts(c),classification=sourceGeometryAuthority(c,conflicts),d=c.derived||{},exchange=d.geometryExchange;
 return {...c,derived:{...d,...(conflicts.length?{geometrySourceConflicts:conflicts}:{}),geometrySourceAuthority:classification,...(exchange?{geometryExchange:{...exchange,sourceAuthority:classification}}:{})}};
}
