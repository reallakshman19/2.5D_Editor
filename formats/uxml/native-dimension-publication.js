// Publish the PipeComponentData dimension contract (Derived.dimensions) from
// the editor's authored engineering geometry. PCD analysis readers
// (toCanonicalGeometry, segmentMass) read odMm, wallMm, boreMm,
// materialDensityKgM3 and weightKg from Derived.dimensions; they never read
// Derived.engineeringGeometry. Unknown values stay absent, never guessed.
const num=v=>{if(v===null||v===undefined||v==='')return null;const n=Number(v);return Number.isFinite(n)?n:null;};
export function nativeDimensions(type,geometry={},attrs={},existing={}){
 const out={...existing},od=num(geometry?.odMm),wall=num(geometry?.wallThicknessMm??geometry?.wallMm);
 if(od!==null&&od>0)out.odMm=od;
 if(wall!==null&&wall>0){out.wallMm=wall;out.wallThicknessMm=wall;}
 if(od!==null&&wall!==null&&od>2*wall&&wall>0)out.boreMm=Math.round((od-2*wall)*1000)/1000;
 // WT-01 SP-01: a bend publishes its radius and angle when the editor knows them.
 const radius=num(geometry?.bendRadiusMm??attrs?.['BEND-RADIUS-MM']),angle=num(attrs?.ANGLE);
 if(/ELBOW|BEND/.test(String(type))){
  if(radius!==null&&radius>0)out.bendRadiusMm=radius;if(angle!==null&&angle>0)out.angleDeg=angle;
  // A derived elbow has no catalogue mass: estimate its steel along the bend arc (R x angle).
  const rho=num(attrs?.['MATERIAL-DENSITY-KG-M3']),w=num(attrs?.WEIGHT??attrs?.dryMassKg);
  if(!(w>0)&&rho>0&&out.odMm>0&&out.wallMm>0&&out.odMm>2*out.wallMm&&radius>0&&angle>0){
   const area=Math.PI/4*(out.odMm**2-(out.odMm-2*out.wallMm)**2)*1e-6,arc=radius*angle*Math.PI/180*1e-3;
   out.weightKg=Math.round(rho*area*arc*1000)/1000;out.weightBasis='ARC_ESTIMATE';
  }
 }
 if(type==='PIPE'){
  // Pipe metal mass comes from the annulus; it needs the steel density.
  const rho=num(attrs?.['MATERIAL-DENSITY-KG-M3']);if(rho!==null&&rho>0)out.materialDensityKgM3=rho;
 }else{
  // Fittings carry a catalogue dry mass; adding a density as well would count
  // the metal twice (annulus + weightKg).
  const w=num(attrs?.WEIGHT??attrs?.dryMassKg);if(w!==null&&w>0)out.weightKg=w;
 }
 return out;
}
