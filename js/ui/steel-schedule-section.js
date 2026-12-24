// Steel part of the MTO window: weight by section, then every member. Reads the report only.
import {STEEL_COLUMNS,STEEL_MEMBER_COLUMNS,STEEL_BASIS,TRAY_BASIS,steelTotalRow,steelCells,steelCsv} from '../../formats/engineering/export-steel-mto.js';
import {engineeringTableViewport,engineeringDisclosure} from './engineering-ui-layout.js';
import {engineeringTablePages} from './engineering-table-pages.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const decimals=label=>/\(m\)/.test(label)?3:/\((kg|mm)\)/.test(label)?1:null;
// One rounding for the summary and the tables. A sum such as 887.0499999999998 is 887.05, so it shows as 887.1.
const fixed=(v,n)=>(v+1e-7).toFixed(n);
const show=(label,v)=>v===null?'Unknown':typeof v==='number'&&decimals(label)!==null?fixed(v,decimals(label)):String(v);
const WORDS={steel:{one:'steel member',short:'steel',by:'Steel by section',each:'Steel members',piece:'members',basis:STEEL_BASIS,files:['steel-by-section.csv','steel-members.csv']},tray:{one:'cable tray',short:'tray',by:'Cable tray by size',each:'Cable trays',piece:'trays',basis:TRAY_BASIS,files:['cable-tray-by-size.csv','cable-trays.csv']}};
export function steelSummaryText({totals:t},kind='steel'){
 const w=WORDS[kind];
 const part=(v,known,unit)=>v===null?'':' · '+fixed(v,1)+' '+unit+(known<t.count?' ('+known+' of '+t.count+' '+w.piece+')':'');
 return t.count+' '+w.one+(t.count===1?'':'s')+part(t.cutLengthMm===null?null:t.cutLengthMm/1000,t.cutLengthKnown,'m '+w.short)+part(t.massKg,t.massKnown,'kg '+w.short)+(t.warnings?' · '+t.warnings+' '+w.short+' warning'+(t.warnings===1?'':'s'):'');
}
function pagedTable(columns,rows,{label,title,pageSize,last}){
 const table=el('table'),thead=el('thead'),head=el('tr'),line=r=>{const tr=el('tr');steelCells(columns,r).forEach((v,i)=>tr.append(el('td',r===last&&v===null?'':show(columns[i][0],v))));return tr;};
 for(const [text] of columns){const th=el('th',text);th.scope='col';head.append(th);}thead.append(head);table.append(thead);
 const pages=engineeringTablePages({table,count:()=>rows.length,pageSize,label,renderRow:i=>line(rows[i])});
 if(last){const foot=el('tfoot');foot.append(line(last));table.append(foot);}
 return [engineeringTableViewport(table,title),pages.nav];
}
function download(label,filename,text){
 const button=el('button',label);button.type='button';
 button.onclick=()=>{const url=URL.createObjectURL(new Blob([text()],{type:'text/csv'})),a=el('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 return button;
}
export function steelScheduleSection(steel,{pageSize,kind='steel'}){
 const w=WORDS[kind];
 const section=el('section'),actions=el('div'),last=steelTotalRow(steel);section.className='engineering-steel-schedule';
 actions.className='engineering-steel-actions';
 actions.append(download('Download '+w.by[0].toLowerCase()+w.by.slice(1)+' CSV',w.files[0],()=>steelCsv(STEEL_COLUMNS,[...steel.rows,last])),download('Download '+w.each.toLowerCase()+' CSV',w.files[1],()=>steelCsv(STEEL_MEMBER_COLUMNS,steel.members)));
 const list=el('div');list.append(...pagedTable(STEEL_MEMBER_COLUMNS,steel.members,{label:w.each,title:'Individual '+w.each.toLowerCase(),pageSize}));
 section.append(el('h4',w.by),el('p',w.basis),...pagedTable(STEEL_COLUMNS,steel.rows,{label:kind==='steel'?'Steel sections':'Cable tray sizes',title:w.by+' table',pageSize,last}),actions,engineeringDisclosure(w.each+' · '+steel.members.length+' individual '+w.piece,list));
 return section;
}
