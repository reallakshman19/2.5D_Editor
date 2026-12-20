// Actionable source insufficiency classification. This is not a geometry
// recipe and does not undertake a manufacture-grade inference.
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const complete=(v,k)=>k.endsWith('Mm')||k.endsWith('Count')?positive(v):k.endsWith('Deg')?Number.isFinite(v):v!=null&&v!=='';
const groups={
 PIPE:['odMm','wallThicknessMm'],ELBOW:['odMm','wallThicknessMm','typed tangent ownership/radius'],BEND:['odMm','wallThicknessMm','typed tangent ownership/radius'],
 FLANGE:['flangeOdMm','flangeThicknessMm','flangeBoreMm'],TEE:['odMm','wallThicknessMm','branchOdMm','branchWallThicknessMm','typed branch station'],OLET:['oletOdMm','oletHeightMm','oletHoleMm','host/attachment identity'],
 VALVE:['faceToFaceMm','valveSections or explicit body boundary','valveSectionClockDeg','fittingRadialReference'],SUPPORT:['support plate/section or explicit authored geometry']};
export function sourceRecoveryRecord(c,warning=''){
 const d=c.derived||{},g=d.engineeringGeometry||{},dims=d.dimensions||{},values={...dims,...g},type=String(c.type||'');
 const required=[...(groups[type]||(/REDUCER/.test(type)?['odMm','wallThicknessMm','reducerSmallOdMm','reducerSmallWallThicknessMm','physical end designation/axis']:['explicit physical boundary or supported parametric geometry']))];
 if(type==='FLANGE'&&['flangeBoltCount','flangeBoltCircleMm','flangeBoltHoleMm'].some(k=>values[k]!=null))required.push('flangeBoltCount','flangeBoltCircleMm','flangeBoltHoleMm','flangeBoltClockDeg','fittingRadialReference');
 if(type==='FLANGE'&&['flangeHubBaseOdMm','flangeHubEndOdMm','flangeHubLengthMm'].some(k=>values[k]!=null))required.push('flangeHubBaseOdMm','flangeHubEndOdMm','flangeHubLengthMm','flangeMatingFace');
 const observed=Object.fromEntries(Object.entries(values).filter(([,v])=>typeof v==='number'||typeof v==='string'||(v&&typeof v==='object'&&['x','y','z'].every(k=>Number.isFinite(v[k])))));
 const missing=required.filter(k=>!complete(values[k],k));
 const contradictory=/conflicting small.end designation|contradictory|disagree|inverted/i.test(warning)||(type.includes('REDUCER')&&positive(values.odMm)&&positive(values.reducerSmallOdMm)&&values.reducerSmallOdMm>values.odMm);
 const unknown=!groups[type]&&!/REDUCER/.test(type);
 return {schema:'geometry-recovery/1',classification:contradictory?'contradictory-source-information':unknown?'unsupported-or-unqualified-geometry':missing.length?'missing-source-information':'unresolved-implementation-or-geometry',sourceType:type,observed,required:[...new Set(required)],missing:[...new Set(missing)],reason:warning,authority:'Source evidence only; no physical dimension or catalogue geometry inferred'};
}
