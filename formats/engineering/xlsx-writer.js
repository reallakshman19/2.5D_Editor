// Minimal Office Open XML workbook: typed cells, bold frozen header, filter. Entries are stored
// without compression, so no library is needed and the same input always gives the same bytes.
const encoder=new TextEncoder();
let table=null;
function crc32(bytes){
 table??=Uint32Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?0xEDB88320^(n>>>1):n>>>1;return n>>>0;});
 let c=0xFFFFFFFF;for(let i=0;i<bytes.length;i++)c=table[(c^bytes[i])&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0;
}
const DOS_DATE=0x21; // 1980-01-01: no clock value in the file
export function zipStored(files){
 const locals=[],central=[];let offset=0,centralSize=0;
 for(const [name,text] of files){
  const path=encoder.encode(name),data=typeof text==='string'?encoder.encode(text):text,crc=crc32(data);
  const head=(signature,size,write)=>{const b=new Uint8Array(size+path.length),v=new DataView(b.buffer);v.setUint32(0,signature,true);write(v);b.set(path,size);return b;};
  // Bit 11: file names are UTF-8. Method 0: stored.
  const fields=(v,at)=>{v.setUint16(at,20,true);v.setUint16(at+2,0x800,true);v.setUint16(at+8,DOS_DATE,true);v.setUint32(at+10,crc,true);v.setUint32(at+14,data.length,true);v.setUint32(at+18,data.length,true);v.setUint16(at+22,path.length,true);};
  const local=head(0x04034B50,30,v=>fields(v,4)),entry=head(0x02014B50,46,v=>{v.setUint16(4,20,true);fields(v,6);v.setUint32(42,offset,true);});
  locals.push(local,data);central.push(entry);offset+=local.length+data.length;centralSize+=entry.length;
 }
 const end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054B50,true);v.setUint16(8,files.length,true);v.setUint16(10,files.length,true);v.setUint32(12,centralSize,true);v.setUint32(16,offset,true);
 const out=new Uint8Array(offset+centralSize+22);let at=0;for(const part of [...locals,...central,end]){out.set(part,at);at+=part.length;}return out;
}
// XML 1.0 cannot hold most control characters or lone surrogates.
const xml=v=>String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export function columnName(i){let s='';for(i++;i>0;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;}
const MAX_ROWS=1048576,MAX_TEXT=32767;
function cell(value,ref,style){
 if(value===null||value===undefined||value==='')return '';
 const s=style?` s="${style}"`:'';
 if(typeof value==='number'&&Number.isFinite(value))return `<c r="${ref}"${s}><v>${value}</v></c>`;
 // Text is always an inline string, so a value that starts with "=" is never a formula.
 return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xml(String(value).slice(0,MAX_TEXT))}</t></is></c>`;
}
function worksheet({columns,rows}){
 if(rows.length+1>MAX_ROWS)throw Error('Too many rows for an Excel sheet; use the CSV export');
 const last=columnName(columns.length-1),line=(values,r,style)=>`<row r="${r}">${values.map((v,i)=>cell(v,columnName(i)+r,style)).join('')}</row>`;
 const widths=columns.map((label,i)=>`<col min="${i+1}" max="${i+1}" width="${Math.min(40,Math.max(10,label.length+3))}" customWidth="1"/>`).join('');
 return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'+
  `<cols>${widths}</cols><sheetData>${line(columns,1,1)}${rows.map((r,i)=>line(r,i+2,0)).join('')}</sheetData><autoFilter ref="A1:${last}${rows.length+1}"/></worksheet>`;
}
/** @param sheets [{name,columns:[label],rows:[[value]]}] with numbers kept as numbers. */
export function writeXlsx(sheets){
 const names=new Set();
 for(const s of sheets){const key=s.name.toLowerCase();if(!s.name||s.name.length>31||/[\\/?*[\]:]/.test(s.name)||names.has(key))throw Error('Invalid sheet name '+s.name);names.add(key);if(!s.columns.length)throw Error('Sheet has no columns');}
 const head='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n',ct='application/vnd.openxmlformats-officedocument.spreadsheetml.',rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 return zipStored([
  ['[Content_Types].xml',head+`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${ct}sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${ct}styles+xml"/>${sheets.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="${ct}worksheet+xml"/>`).join('')}</Types>`],
  ['_rels/.rels',head+`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
  ['xl/workbook.xml',head+`<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${rel}"><sheets>${sheets.map((s,i)=>`<sheet name="${xml(s.name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`],
  ['xl/_rels/workbook.xml.rels',head+`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_,i)=>`<Relationship Id="rId${i+1}" Type="${rel}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length+1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
  ['xl/styles.xml',head+'<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>'],
  ...sheets.map((s,i)=>['xl/worksheets/sheet'+(i+1)+'.xml',worksheet(s)]),
 ]);
}
