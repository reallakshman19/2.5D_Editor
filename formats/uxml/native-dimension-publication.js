// Publish current physical dimensions for downstream PCD analysis; do not
// conflate the nominal port size with the actual fluid bore or duplicate mass.
const num=v=>{if(v===null||v===undefined||v==='')return null;const n=Number(v);return Number.isFinite(n)?n:null;};
const positive=v=>{const n=num(v);return n!==null&&n>0?n:null;};
export function nativeDimensions(type,geometry={},attrs={},existing={}){
 const out={...existing},od=positive(geometry.odMm),wall=positive(geometry.wallThicknessMm??geometry.wallMm);
 const odChanged=od!==null&&positive(existing.odMm)!==od,wallChanged=wall!==null&&positive(existing.wallMm??existing.wallThicknessMm)!==wall;
 if(odChanged&&wall===null){delete out.wallMm;delete out.wallThicknessMm;}
 if(wallChanged&&od===null)delete out.odMm;
 if(od!==null)out.odMm=od;
 if(wall!==null){out.wallMm=wall;out.wallThicknessMm=wall;}
 if(od!==null&&wall!==null&&od>2*wall)out.boreMm=Math.round((od-2*wall)*1000)/1000;
 else if(odChanged||wallChanged||od!==null&&wall!==null)delete out.boreMm;
 if(odChanged||wallChanged)delete out.weightKgPerM;
 if(type==='PIPE'){
  const rho=positive(attrs['MATERIAL-DENSITY-KG-M3']);
  if(rho!==null)out.materialDensityKgM3=rho;
  // Explicit annulus plus density is the live installed metal basis.
  if(od!==null&&wall!==null&&od>2*wall&&rho!==null){delete out.weightKg;delete out.weightKgPerM;}
 }else{
  const w=positive(attrs['DRY-MASS-KG']??attrs.WEIGHT??attrs.dryMassKg);
  if(w!==null){out.weightKg=w;delete out.materialDensityKgM3;delete out.weightKgPerM;}
 }
 return out;
}
