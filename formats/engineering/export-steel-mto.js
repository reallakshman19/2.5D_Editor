// Steel take-off tables, shared by the MTO panel, the CSV files and the Excel workbook.
// Six decimals remove floating-point noise without losing anything measurable.
const tidy=v=>typeof v==='number'?Number(v.toFixed(6)):v,metres=k=>r=>r[k]===null?null:r[k]/1000;
export const STEEL_COLUMNS=[['Section',r=>r.section],['Family',r=>r.family],['Grade',r=>r.grade],['Members',r=>r.count],['Length between ends (m)',metres('lengthMm')],['Cut length (m)',metres('cutLengthMm')],['Members with length',r=>r.cutLengthKnown],['Catalogue weight (kg/m)',r=>r.kgPerM],['Weight (kg)',r=>r.massKg],['Members with weight',r=>r.massKnown],['Warnings',r=>r.warnings]];
export const STEEL_MEMBER_COLUMNS=[['Mark',r=>r.mark],['Section',r=>r.section],['Grade',r=>r.grade],['Length between ends (m)',metres('lengthMm')],['Cut-back at start (mm)',r=>r.cutStartMm],['Cut-back at end (mm)',r=>r.cutEndMm],['Cut length (m)',metres('cutLengthMm')],['Catalogue weight (kg/m)',r=>r.kgPerM],['Weight (kg)',r=>r.massKg],['Roll (degrees)',r=>r.rollDeg],['Insertion point',r=>r.insertionPoint],
 ...['start','end'].flatMap(k=>['x','y','z'].map(axis=>[(k==='start'?'Start ':'End ')+axis.toUpperCase()+' (mm)',r=>r[k]?.[axis]??null])),['Line',r=>r.pipeline],['Catalogue',r=>r.catalogue],['Warning detail',r=>r.warningText],['Member ID',r=>r.id]];
export const STEEL_BASIS='Weight is the catalogue kg/m times the cut length: the length between the member ends, less the end cut-backs. Plates, bolts, welds, holes, notches and wastage are not included.';
export const TRAY_BASIS='Weight is worked out from a plain base and two sides at 7850 kg/m³ times the cut length. Perforation, lids, bends, couplers and brackets are not included.';
export const steelTotalRow=steel=>({section:'Total',family:'',grade:'',kgPerM:null,...steel.totals});
export const steelCells=(columns,row)=>columns.map(([,read])=>tidy(read(row)));
const quote=v=>'"'+String(v??'').replaceAll('"','""')+'"';
export const steelCsv=(columns,rows)=>[columns.map(([label])=>label),...rows.map(r=>steelCells(columns,r))].map(cells=>cells.map(quote).join(',')+'\n').join('');
export function steelSheets(steel,[total,each]=['Steel','Steel members']){
 const sheet=(name,columns,rows)=>({name,columns:columns.map(([label])=>label),rows:rows.map(r=>steelCells(columns,r))});
 return [sheet(total,STEEL_COLUMNS,[...steel.rows,steelTotalRow(steel)]),sheet(each,STEEL_MEMBER_COLUMNS,steel.members)];
}
