const ATT_HEADER = 'CADC_Attributes_File v1.0 , start: NEW , end: END , name_end: := , sep: &end&';
const hex=value=>Array.from(new TextEncoder().encode(String(value)),b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();
const keyToken=key=>String(key||'UNNAMED').replace(/[^A-Za-z0-9_]+/g,'_').toUpperCase();
// cdyk/rvmparser treats ANY line beginning with END as a block close.
// Keep familiar unambiguous keys and use a reversible disjoint namespace for
// reserved grammar tokens and normalized collisions. ATTKEY_ retains original
// spelling; ATTVAL_ retains values that would otherwise be lossy in ATT.
const reserved=k=>/^(END|NEW|ATTR_X_|ATTKEY_|ATTVAL_)/.test(k);
export function attAttributes(attributes){
 const rows=Object.entries(attributes||{}),counts=new Map(),entries=[];
 for(const [k] of rows){const n=keyToken(k);counts.set(n,(counts.get(n)||0)+1);}
 for(const [key,value] of rows){
  const normal=keyToken(key),encoded=hex(key),alias=reserved(normal)||counts.get(normal)>1?'ATTR_X_'+encoded:normal;
  let display=value==null||value===''?'N/A':String(value);
  const lossy=value==null||value===''||/[\r\n']|&end&/.test(display);
  display=display.replace(/[\r\n]+/g,' ').replace(/&end&/g,'& end &').replace(/'/g,"''");
  entries.push([alias,display]);
  if(alias===normal&&normal!==key)entries.push(['ATTKEY_'+alias,encoded]);
  if(lossy)entries.push(['ATTVAL_'+alias,hex(JSON.stringify(value??null))]);
 }
 return entries;
}
/** Writes Navisworks-style ATT metadata matching the RVM hierarchy. */
export function writeAtt(exportModel) {
 const lines=[ATT_HEADER];writeNode(lines,exportModel.root,0);
 return lines.join('\r\n')+'\r\n';
}
function writeNode(lines,node,depth){
 const indent='  '.repeat(depth);
 lines.push(indent+'NEW '+(node?.reviewName||node?.name||'UNNAMED'));
 for(const [key,value] of attAttributes(node.attributes))lines.push(indent+"  "+key+" := '"+value+"'");
 for(const child of node.children||[])writeNode(lines,child,depth+1);
 lines.push(indent+'END');
}
