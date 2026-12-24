// The attribute file that belongs to an RVM file: the same tree by name, with the properties of every
// node. Laid out as AVEVA's own programs write it, so that review programs find it beside the RVM file.
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
// A value ends with a quote or a line, and &end& starts the next one.
const value=v=>typeof v==='number'?String(v):`'${String(v).replace(/[\r\n]+/g,' ').replace(/'/g,'\u2019').replace(/&end&/g,'& end &')}'`;

/**
 * @param {{program:string, project:string, name:string, root:Object, date?:Date}} file as for writeRvm; nodes also have `attributes`
 * @returns {string}
 */
export function writeAtt({program,project,name,root,date=new Date()}){
 const hour=date.getHours(),clock=`${hour%12||12}:${String(date.getMinutes()).padStart(2,'0')} ${hour<12?'AM':'PM'}`;
 const lines=['CADC_Attributes_File v1.0 , start: NEW , end: END , name_end: := , sep: &end&','NEW Header Information',
  `  Source:= ${program} &end& Date:= ${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}  &end& Time:= ${clock}`,`  Project:= ${project} &end& MDB:= /${project} &end& Element:= /${name}`,'END'];
 (function node({name,attributes={},children=[]},pad){
  lines.push(`${pad}NEW ${name}`,`${pad}  Name:= ${value(name)}`);
  for(const [key,v] of Object.entries(attributes))if(typeof v!=='number'||Number.isFinite(v))lines.push(`${pad}  ${key}:= ${value(v)}`);
  for(const child of children)node(child,pad+'  ');
  lines.push(`${pad}END`);
 })(root,'');
 return '\uFEFF'+lines.join('\n')+'\n';
}
