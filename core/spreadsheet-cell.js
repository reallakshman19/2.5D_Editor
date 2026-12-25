// Text for a spreadsheet cell or a CSV field. Finite decimal numbers stay as they are; text that a spreadsheet
// would run as a formula is marked as text.
export function sanitizeSpreadsheetCell(val) {
  if(val==null)return '';
  const str=String(val),trimmed=str.trimStart();
  if(/^[\t\r\n]/.test(str)||/^[=＠@＋－]/u.test(trimmed))return "'"+str;
  if(/^[+-]/.test(trimmed)&&(!/^[+-](?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)||!Number.isFinite(Number(trimmed))))return "'"+str;
  return str;
}
export function escCsv(val) {
  const str=sanitizeSpreadsheetCell(val);
  return /[,"\r\n]/.test(str)?'"'+str.replaceAll('"','""')+'"':str;
}
