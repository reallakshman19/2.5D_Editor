// Publish current physical dimensions for downstream PCD analysis; do not
// conflate the nominal port size with the actual fluid bore or duplicate mass.
const num=v=>{if(v===null||v===undefined||v==='')return null;const n=Number(v);return Number.isFinite(n)?n:null;};
const positive=v=>{const n=num(v);return n!==null&&n>0?n:null;};
// A catalogue rate is usable only with the exact physical section and record
// that supplied it. A later wall/OD edit invalidates the inherited rate.
function catalogueRate(attrs,od,wall){
 try{
  const identity=JSON.parse(attrs['CATALOGUE-IDENTITY']),source=JSON.parse(attrs['CATALOGUE-FIELD-SOURCES'])?.weightKgPerM;
  const rate=positive(attrs.catalogueWeightKgPerM);
  if(!rate||!source||source.unit!=='kg/m'||source.recordId!==attrs['CATALOGUE-RECORD-ID']||!source.recordId||source.revision!==attrs['CATALOGUE-REVISION']||!source.revision||!source.source||!Number.isFinite(source.sourceValue)||!Number.isFinite(source.factor))return null;
  if(positive(identity.odMm)!==od||positive(identity.wallThicknessMm)!==wall||String(identity.size)!==String(attrs.SIZE)||String(identity.schedule)!==String(attrs.SCHEDULE))return null;
  return Math.abs(source.sourceValue*source.factor-rate)<=1e-9?rate:null;
 }catch{return null;}
}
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
  else if(Object.hasOwn(attrs,'MATERIAL-DENSITY-KG-M3'))delete out.materialDensityKgM3;
  // An explicitly invalidated catalogue selection cannot retain its previous
  // rate or absolute mass from an imported Derived envelope.
  const changedCatalogue=Boolean(attrs['ENGINEERING-ORIGINAL-CATALOGUE-ID']&&!attrs['CATALOGUE-RECORD-ID']);
  const ownsCatalogue=Object.hasOwn(attrs,'catalogueWeightKgPerM')||Boolean(attrs['CATALOGUE-IDENTITY']||changedCatalogue);
  if(ownsCatalogue){delete out.weightKgPerM;delete out.weightKg;}
  if(changedCatalogue&&rho===null)delete out.materialDensityKgM3;
  // Explicit annulus plus density is the live installed metal basis.
  if(od!==null&&wall!==null&&od>2*wall){
   if(rho!==null){delete out.weightKg;delete out.weightKgPerM;}
   else {const rate=catalogueRate(attrs,od,wall);if(rate!==null){out.weightKgPerM=rate;delete out.weightKg;delete out.materialDensityKgM3;}}
  }
 }else{
  // Fitting bore belongs to its physical profile, not the host pipe section.
  if(type==='GASKET'&&(Object.hasOwn(geometry,'gasketOdMm')||Object.hasOwn(geometry,'gasketBoreMm'))){
   const outer=positive(geometry.gasketOdMm),inner=positive(geometry.gasketBoreMm);
   delete out.odMm;delete out.wallMm;delete out.wallThicknessMm;delete out.boreMm;
   if(outer!==null)out.odMm=outer;if(inner!==null&&outer!==null&&inner<outer)out.boreMm=inner;
  }
  const profileBore=type==='FLANGE'?'flangeBoreMm':type==='VALVE'?'valveBoreMm':null;
  if(profileBore&&Object.hasOwn(geometry,profileBore)){const bore=positive(geometry[profileBore]);delete out.boreMm;if(bore!==null)out.boreMm=bore;}
  const w=positive(attrs['DRY-MASS-KG']??attrs.WEIGHT??attrs.dryMassKg);
  if(w!==null){out.weightKg=w;delete out.materialDensityKgM3;delete out.weightKgPerM;}
 }
 return out;
}
