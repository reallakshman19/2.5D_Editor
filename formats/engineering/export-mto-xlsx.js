import {QUANTITY_FIELDS} from '../../core/engineering/engineering-quantities.js';
import {SUPPORT_COLUMNS,supportCell} from '../../core/engineering/support-schedule.js';
import {MTO_COLUMNS,OCCURRENCE_COLUMNS} from './export-mto-csv.js';
import {STEEL_BASIS,TRAY_BASIS,steelSheets} from './export-steel-mto.js';
export const XLSX_MIME='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const BASIS=[
 ['Quantities','Known-item subtotals. A total is complete only when its known-items count equals the item count. Blank means unknown, not zero.'],
 ['Purchasing','No cutting, wastage or purchase allowance is included.'],
 ['Bolts','One BOLT row counts bolt sets. Total bolts = Count x Bolts per set. A blank bolt length is not in the catalogue source and must be specified.'],
 ['Pipe length','Centre-line length in metres.'],
];
// The same columns and values as the CSV; numbers stay numbers.
function sheet(name,columns,rows){
 const fields=columns.map(([k,l])=>({k,l,quantity:QUANTITY_FIELDS.includes(k)}));
 return {name,columns:fields.flatMap(({l,quantity})=>quantity?[l,l+' known items']:[l]),
  rows:rows.map(r=>fields.flatMap(({k,quantity})=>quantity?[r[k],r.known[k]??0]:[k==='lengthMm'?r[k]/1000:r[k]]))};
}
/** The sheets of the workbook. `writeXlsx` of xlsx-writer.js makes the file; the page loads that when it is asked for one. */
export function inventorySheets(result){
 const sheets=[sheet('MTO',MTO_COLUMNS,result.physicalRows||result.rows||[])];
 if(result.supports?.length)sheets.push({name:'Supports',columns:SUPPORT_COLUMNS.map(([,l])=>l),rows:result.supports.map(r=>SUPPORT_COLUMNS.map(([k])=>supportCell(r,k)))});
 if(result.steel)sheets.push(...steelSheets(result.steel));
 if(result.trays)sheets.push(...steelSheets(result.trays,['Cable tray','Cable tray pieces']));
 if(result.occurrenceRows)sheets.push(sheet('Occurrences',OCCURRENCE_COLUMNS,result.occurrenceRows));
 sheets.push({name:'Basis',columns:['Topic','Note'],rows:[...BASIS,...(result.steel?[['Steel',STEEL_BASIS]]:[]),...(result.trays?[['Cable tray',TRAY_BASIS]]:[])]});
 return sheets;
}
