import assert from 'node:assert/strict';
const counts={Components:20,Anchors:42,Ports:39,Segments:20,Supports:2};
const near=(actual,expected,label,tol=1e-6)=>assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<=tol,`${label}: ${actual} != ${expected}`);
const sort=rows=>[...rows].sort((a,b)=>a.id.localeCompare(b.id));
// Segment lengths are published since WT-01 E-53. The benchmark predates them and holds null, so each
// one is checked against the pinned anchors below instead of against the pinned record.
const withoutLength=({length,...segment})=>segment;
const comparable={Components:c=>withoutDimensions(c),Segments:withoutLength};
const withoutDimensions=c=>{const {dimensions,...derived}=c.derived||{};return {...c,derived};};
// Independent oracle for the immutable R22 benchmark, not a call back to the
// publisher. All source/identity/topology fields remain strictly compared.
export function reconcileCompactPhysical(actual,pinned,receipt){
 const rows=Object.values(receipt.catalogue),byId=new Map(rows.map(r=>[r.id,r])),anchors=new Map(pinned.Anchors.map(a=>[a.id,a])),results=[];
 for(const [k,n] of Object.entries(counts)){
  assert.equal(actual[k].length,n,k);assert.equal(pinned[k].length,n,k);
  assert.equal(new Set(actual[k].map(x=>x.id)).size,n,k+' unique IDs');
  const project=comparable[k]||(x=>x);assert.deepEqual(sort(actual[k]).map(project),sort(pinned[k]).map(project),k+' source and incidence');
 }
 for(const s of actual.Segments){
  assert.equal(pinned.Segments.find(x=>x.id===s.id).length,null,'Historical baseline must not silently change');
  if(s.type==='SUPPORT_ASSOCIATION'){assert.equal(s.length,null,s.id+' has no length');continue;}
  const p=anchors.get(s.startAnchorId).point,q=anchors.get(s.endAnchorId).point;near(s.length,Math.hypot(q.x-p.x,q.y-p.y,q.z-p.z),s.id+' published length',1e-3);
 }
 let pipeMassKg=0,fittingMassKg=0,dimensionChecks=0;
 for(const source of pinned.Components){
  assert.equal(source.derived.dimensions,undefined,'Historical baseline must not silently change');
  const c=actual.Components.find(x=>x.id===source.id),g=source.derived.engineeringGeometry||{},a=source.rawAttributes,row=byId.get(a['CATALOGUE-RECORD-ID']),expected={};
  assert.ok(row,source.id+' pinned catalogue record');
  assert.equal(row.revision,a['CATALOGUE-REVISION']);
  if(g.odMm>0)expected.odMm=g.odMm;
  if(g.wallThicknessMm>0){expected.wallMm=g.wallThicknessMm;expected.wallThicknessMm=g.wallThicknessMm;expected.boreMm=Math.round((g.odMm-2*g.wallThicknessMm)*1000)/1000;}
  if(c.type==='PIPE'){
   near(g.odMm,row.odMm,c.id+' source OD');near(g.wallThicknessMm,row.wallThicknessMm,c.id+' source wall');near(a.catalogueWeightKgPerM,row.weightKgPerM,c.id+' source linear mass');
   expected.weightKgPerM=row.weightKgPerM;
   const span=pinned.Segments.find(s=>s.componentId===c.id),p=anchors.get(span.startAnchorId).point,q=anchors.get(span.endAnchorId).point;
   const length=Math.hypot(q.x-p.x,q.y-p.y,q.z-p.z);if(span.length!==null&&span.length!==undefined)near(span.length,length,c.id+' source length');pipeMassKg+=length/1000*row.weightKgPerM;
  }else{
   if(row.weight>0){near(Number(a['DRY-MASS-KG']??a.WEIGHT),row.weight,c.id+' source dry mass');expected.weightKg=row.weight;fittingMassKg+=row.weight;}
   if(c.type==='GASKET'){
    near(g.gasketOdMm,row.gasketOdMm,c.id+' gasket OD');near(g.gasketBoreMm,row.gasketBoreMm,c.id+' gasket ID');expected.odMm=row.gasketOdMm;expected.boreMm=row.gasketBoreMm;delete expected.wallMm;delete expected.wallThicknessMm;
   }
   if(c.type==='FLANGE'){near(g.flangeBoreMm,row.flangeBoreMm,c.id+' flange bore');expected.boreMm=row.flangeBoreMm;}
   if(c.type==='VALVE'){const overrides=JSON.parse(a['CATALOGUE-OVERRIDES']);near(g.valveBoreMm,overrides.valveBoreMm,c.id+' authored valve bore');expected.boreMm=overrides.valveBoreMm;}
   if(c.type==='ELBOW'){
    const owned=source.anchorIds.map(id=>anchors.get(id)),p=owned.find(x=>x.role==='EP1').point,q=owned.find(x=>x.role==='EP2').point,o=owned.find(x=>x.role==='CP').point;
    near(Math.hypot(p.x-o.x,p.y-o.y,p.z-o.z),row.centerToEnd,c.id+' tangent 1');near(Math.hypot(q.x-o.x,q.y-o.y,q.z-o.z),row.centerToEnd,c.id+' tangent 2');
    assert.equal(row.angle,90);near(Math.hypot(q.x-p.x,q.y-p.y,q.z-p.z),Math.SQRT2*row.centerToEnd,c.id+' elbow chord');
    Object.assign(expected,{centerlineRadiusMm:row.centerToEnd,bendRadiusMm:row.centerToEnd,angleDeg:90,arcLengthMm:Math.PI*row.centerToEnd/2,developedLengthMm:Math.PI*row.centerToEnd/2});
   }
  }
  const d=c.derived.dimensions;assert.deepEqual(Object.keys(d).sort(),Object.keys(expected).sort(),c.id+' dimension inventory');
  for(const [key,value] of Object.entries(expected)){near(d[key],value,c.id+' '+key);dimensionChecks++;}
  results.push({id:c.id,type:c.type,record:row.id,expected,actual:d});
 }
 return {counts,dimensionChecks,pipeMassKg,fittingMassKg,knownDryMassKg:pipeMassKg+fittingMassKg,unknownSupportMass:2,results};
}
