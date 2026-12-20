// Human-actionable missing-authority ledger. This classifies missing source
// evidence, never chooses a geometry recipe or fills missing dimensions.
export function missingGeometryAuthority(c,routeIssue){
 const g=c.derived?.engineeringGeometry||{},a=c.attributes||{};
 const has=k=>Number.isFinite(g[k])&&g[k]>0;
 const missing=keys=>keys.filter(k=>!has(k));
 const reason=[];
 if(c.type==='SUPPORT')reason.push('Explicit support plate/section or authored solid assembly/profile unavailable');
 else if(c.type==='FLANGE'){
  const fields=missing(['flangeOdMm','flangeThicknessMm','flangeBoreMm']);
  if(fields.length)reason.push('Missing '+fields.join(', '));
  else reason.push('Physical flange radial orientation and bolt clock or complete authored boundary unavailable');
 }else if(c.type==='VALVE')reason.push('Explicit body cross-sections, bore, end geometry and trim orientation unavailable');
 else if(c.type==='PIPE')reason.push(g.equipmentJoint||g.equipmentJoints?'Authored penetration peer identity, station or endpoint agreement unresolved':'Missing explicit pipe outside diameter and/or wall thickness');
 else if(c.type==='OLET')reason.push('Explicit outlet profile and consistent host/attachment identity or native penetration geometry unavailable');
 else if(String(c.type).includes('REDUCER')){
  if(has('odMm')&&has('reducerSmallOdMm')&&g.reducerSmallOdMm>g.odMm)reason.push('Conflicting small-end designation: '+g.reducerSmallOdMm+' > '+g.odMm+' mm; resolve physical end ownership and axis');
  else reason.push('Missing physical end diameters, walls or reducing axis ownership');
 }else if(c.type==='TEE')reason.push('Explicit run/branch cross-sections, wall dimensions and junction geometry unavailable');
 else if(c.type==='ELBOW')reason.push('Physical radius, end walls or tangent ownership unresolved');
 if(routeIssue)reason.push(routeIssue);
 return reason.join('; ')||'No resolved physical mesh for this occurrence; provide explicit body geometry';
}
