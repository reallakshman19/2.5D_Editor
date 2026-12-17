// A source/receiver projection ledger, not a binary-object audit. Compare all
// represented tags under unique native handles, including opaque object tags.
import {DxfDocumentParser} from '../dxf/parser/dxf-document-parser.js';
import {canonicalHandle} from './identity.js';
const real=n=>(n>=10&&n<=59)||(n>=110&&n<=149)||(n>=210&&n<=239)||(n>=460&&n<=469)||(n>=1010&&n<=1059);
const integer=n=>(n>=60&&n<=79)||(n>=90&&n<=99)||(n>=160&&n<=179)||(n>=270&&n<=299)||(n>=370&&n<=389)||(n>=400&&n<=409)||(n>=420&&n<=429)||(n>=440&&n<=459)||(n===1070||n===1071);
const handle=(n)=>n===5||n===105||(n>=320&&n<=369)||(n>=390&&n<=399)||n===480||n===481||n===1005;
function match(a,b){
 if(!a||!b||a.code!==b.code)return false;
 if(a.value===b.value)return true;
 if(handle(a.code)){const x=canonicalHandle(a.value);return x!==null&&x===canonicalHandle(b.value);}
 if(integer(a.code)){try{return BigInt(a.value.trim())===BigInt(b.value.trim());}catch{return false;}}
 if(real(a.code)){const x=Number(a.value),y=Number(b.value);return Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<=1e-8;}
 return false;
}
function index(doc){
 const map=new Map(),duplicate=new Set();let unkeyed=0;
 for(const r of doc.raw.records){
  const h=canonicalHandle(r.handle);
  if(!h||h==='0'){unkeyed++;continue;}
  if(map.has(h)||duplicate.has(h)){duplicate.add(h);map.delete(h);}else map.set(h,r);
 }
 return {map,duplicate,unkeyed};
}
export function compareProjectedRecords(expected,observed){
 const a=DxfDocumentParser.parse(expected),b=DxfDocumentParser.parse(observed),issues=[],families=new Map();
 const add=(code,handleHex,entityType,message,outcome='unknown')=>issues.push({code,stage:'projection-audit',handleHex,entityType,message,outcome});
 if(a.readOnly||b.readOnly){add('PROJECTION_AUDIT_UNAVAILABLE',null,null,'At least one projected drawing does not parse');return {issues,summary:{status:'UNAVAILABLE'}};}
 const x=index(a),y=index(b);
 const family=type=>{if(!families.has(type))families.set(type,{type,expected:0,matched:0,changed:0,missing:0,added:0});return families.get(type);};
 for(const [h,r] of x.map){
  const f=family(r.type);f.expected++;
  const s=y.map.get(h);
  if(!s){f.missing++;add('PROJECTED_RECORD_MISSING',h,r.type,'Expected handle absent from receiver projection','omitted');continue;}
  const first=r.rawTags.findIndex((t,i)=>!match(t,s.rawTags[i]));
  if(r.type!==s.type||first!==-1||r.rawTags.length!==s.rawTags.length){
    f.changed++;const k=first===-1?Math.min(r.rawTags.length,s.rawTags.length):first;
    add('PROJECTED_RECORD_DRIFT',h,r.type,'Receiver record '+s.type+' differs at tag index '+k+' (expected group '+(r.rawTags[k]?.code??'end')+', observed '+(s.rawTags[k]?.code??'end')+')','changed');
  }else f.matched++;
 }
 for(const [h,r] of y.map)if(!x.map.has(h)){family(r.type).added++;add('PROJECTED_RECORD_ADDED',h,r.type,'Unexpected receiver handle','changed');}
 for(const h of new Set([...x.duplicate,...y.duplicate]))add('PROJECTED_RECORD_AMBIGUOUS',h,null,'Duplicate handle cannot be compared');
 add('UNKEYED_PROJECTED_RECORDS',null,null,'Unkeyed records not compared: '+x.unkeyed+' source / '+y.unkeyed+' receiver');
 return {issues,summary:{status:'PROJECTED_TAGS_ONLY',expectedUnique:x.map.size,observedUnique:y.map.size,unkeyedExpected:x.unkeyed,unkeyedObserved:y.unkeyed,families:[...families.values()]}};
}
