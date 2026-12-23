import {dnToNps,npsToDn} from '../../core/engineering/nominal-size.js';
// The model is always millimetres. A PCF declares its own units in the header, so values are
// converted once on import and once on export; the declared units are never changed.
const COORDS={MM:1,INCH:25.4,'MM-HUNDREDTH':.01};
const LENGTH={MM:1,INCH:25.4};
const unit=(attrs,key)=>String(attrs?.[key]??'').trim().toUpperCase();
export function pcfUnits(headerAttrs={},warnings=[]){
 const known=(key,allowed)=>{const v=unit(headerAttrs,key);if(!v)return 'MM';if(allowed.includes(v))return v;warnings.push(key+' '+v+' is not supported; values are read as MM');return 'MM';};
 return {
  bore:known('UNITS-BORE',['MM','INCH','INCH-SIXTEENTH']),
  coords:known('UNITS-CO-ORDS',Object.keys(COORDS)),
  boltDia:unit(headerAttrs,'UNITS-BOLT-DIA')||null,
  boltLength:unit(headerAttrs,'UNITS-BOLT-LENGTH')||null,
 };
}
// Twelve significant digits keep far below 0.01 mm at plant coordinates and drop float noise.
const tidy=v=>Number(v.toPrecision(12));
export const coordToMm=(v,units)=>units?.coords&&units.coords!=='MM'?tidy(v*COORDS[units.coords]):v;
export const coordFromMm=(v,units)=>units?.coords&&units.coords!=='MM'?tidy(v/COORDS[units.coords]):v;
export function boreToMm(v,units){
 if(!units||units.bore==='MM'||!(v>0))return v;
 const inches=units.bore==='INCH-SIXTEENTH'?v/16:v,dn=npsToDn(inches);
 // A nominal size is only used when it converts back to exactly the same bore.
 return dn!==null&&dnToNps(dn)===inches?dn:tidy(inches*25.4);
}
export function boreFromMm(v,units){
 if(!units||units.bore==='MM'||!(v>0))return v;
 const inches=dnToNps(v)??tidy(v/25.4);
 return units.bore==='INCH-SIXTEENTH'?tidy(inches*16):inches;
}
export const lengthFromMm=(v,name)=>LENGTH[name]&&name!=='MM'?tidy(v/LENGTH[name]):v;
