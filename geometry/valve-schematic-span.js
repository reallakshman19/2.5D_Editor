// A schematic representation follows existing physical ports; catalogue data
// remains independent. No port relocation or manufactured body inference.
export function schematicValveSpan(g){
 const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
 const hasPorts=finite(g.ep1)&&finite(g.ep2),catalogue=Number(g.faceToFaceMm);
 const validCatalogue=Number.isFinite(catalogue)&&catalogue>0;
 const portSpan=hasPorts?Math.hypot(g.ep2.x-g.ep1.x,g.ep2.y-g.ep1.y,g.ep2.z-g.ep1.z):null;
 if(hasPorts){
  if(portSpan<=1e-6)return {lengthMm:null,warning:'VALVE coincident ports — schematic extent unavailable'};
  return {lengthMm:portSpan,warning:validCatalogue&&Math.abs(portSpan-catalogue)>1e-6?'VALVE catalogue face-to-face '+catalogue+' mm differs from port span '+portSpan+' mm; source ports retained':null};
 }
 return {lengthMm:validCatalogue?catalogue:null,warning:'VALVE source port pair unavailable — schematic extent only'};
}
