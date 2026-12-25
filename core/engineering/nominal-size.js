// ASME B36.10M nominal pipe size (inches) to DN (mm). NPS 4 and below use
// the tabulated DN; above 4 the DN is 25 x NPS.
const NPS_TO_DN={0.125:6,0.25:8,0.375:10,0.5:15,0.75:20,1:25,1.25:32,1.5:40,2:50,2.5:65,3:80,3.5:90,4:100};
const DN_TO_NPS=Object.fromEntries(Object.entries(NPS_TO_DN).map(([nps,dn])=>[dn,Number(nps)]));
export function npsToDn(nps){
  const n=Number(nps);if(!Number.isFinite(n)||n<=0)return null;
  if(Object.hasOwn(NPS_TO_DN,n))return NPS_TO_DN[n];
  return n>4?Math.round(n*25):null;
}
export function dnToNps(dn){
  const n=Number(dn);if(!Number.isFinite(n)||n<=0)return null;
  if(Object.hasOwn(DN_TO_NPS,n))return DN_TO_NPS[n];
  return n>100&&n%25===0?n/25:null;
}
// Read "NPS8", "NPS 8", "8\"", "NPS 1-1/2", "1/2\"" or "DN200" as DN in mm.
// Returns null when the text is not an explicit NPS/DN size.
export function nominalSizeToDn(value){
  const s=String(value??'').trim().toUpperCase();if(!s)return null;
  const dn=s.match(/^DN\s*(\d+(?:\.\d+)?)$/);if(dn)return Number(dn[1]);
  const m=s.match(/^(?:NPS\s*)?(\d+(?:\.\d+)?)?(?:[\s-]*(\d+)\/(\d+))?\s*(?:"|IN|INCH)?$/);
  const marked=/^NPS/.test(s)||/("|IN|INCH)$/.test(s);
  if(!m||!marked||(m[1]===undefined&&m[2]===undefined))return null;
  const inches=Number(m[1]??0)+(m[2]!==undefined?Number(m[2])/Number(m[3]):0);
  return npsToDn(inches);
}
const FRACTIONS={0.125:'1/8',0.25:'1/4',0.375:'3/8',0.5:'1/2',0.75:'3/4'};
function npsText(nps){const whole=Math.floor(nps),part=Math.round((nps-whole)*1000)/1000;return part?(whole?whole+'-':'')+FRACTIONS[part]:String(whole);}
// WT-01 E-06/E-07: say how a typed size is read. A bare number is DN (mm);
// returns {label, bare} or null for empty or unrecognised text.
export function nominalSizeReading(value){
  const text=String(value??'').trim();if(!text)return null;
  const bare=/^\d+(?:\.\d+)?$/.test(text),label=nominalSizeLabel(text);
  if(label===text&&!bare)return null;
  return {label,bare,message:bare?`"${text}" read as ${label}; a bare number is DN (mm). Write NPS${text} for inches.`:`read as ${label}`};
}
/** A size as DN, however it is written. A bare number is the editor's DN convention. Null for anything else. */
export function nominalDn(value){
  const text=String(value??'').trim();return nominalSizeToDn(text)??(/^\d+(?:\.\d+)?$/.test(text)?Number(text):null);
}
// E-33: one display format for a nominal size, "NPS 8 (DN 200)". A bare number
// is the editor's DN convention. Unrecognised text is returned unchanged.
export function nominalSizeLabel(value){
  const text=String(value??'').trim();if(!text)return '';
  const dn=nominalDn(text),nps=dn===null?null:dnToNps(dn);
  return nps===null?text:'NPS '+npsText(nps)+' (DN '+dn+')';
}

// ASME B36.10M outside diameter (mm) by NPS. Used only where a fitting gives its nominal
// size but no OD (WT-01 SP-03: a tee branch with no catalogue record).
const NPS_TO_OD_MM={0.125:10.3,0.25:13.7,0.375:17.1,0.5:21.3,0.75:26.7,1:33.4,1.25:42.2,1.5:48.3,2:60.3,2.5:73,3:88.9,3.5:101.6,4:114.3,5:141.3,6:168.3,8:219.1,10:273,12:323.8,14:355.6,16:406.4,18:457,20:508,22:559,24:610,26:660,28:711,30:762,32:813,34:864,36:914,42:1067,48:1219};
export function nominalOutsideDiameterMm(value){
  const dn=nominalSizeToDn(value),nps=dn===null?null:dnToNps(dn);
  return nps!==null&&Object.hasOwn(NPS_TO_OD_MM,nps)?NPS_TO_OD_MM[nps]:null;
}
