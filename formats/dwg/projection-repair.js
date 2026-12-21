// The legacy LibreDWG DXF writer splits long group 1 strings at 255 bytes
// and can omit the last continuation code. TEXT takes one group 1 value;
// MTEXT takes multiple group 1/3 values. Only repair those codec boundaries.
const textTailCodes=new Set([0,7,11,21,31,41,50,51,71,72,73,100,210,220,230]);
export function repairLegacyTextProjection(input){
 const bytes=input instanceof Uint8Array?input:new Uint8Array(input),edits=[];
 let p=0,kind='',lastCode=-1,lastValue=null,textSplits=[];
 let textContinuations=0,mtextContinuations=0;
 const line=start=>{let end=start;while(end<bytes.length&&bytes[end]!==10)end++;
   return {start,end:bytes[end-1]===13?end-1:end,next:Math.min(bytes.length,end+1)};};
 const ascii=l=>String.fromCharCode(...bytes.subarray(l.start,Math.min(l.end,l.start+32))).trim();
 const code=l=>{if(l.end-l.start>8)return null;const s=ascii(l);return /^-?\d{1,4}$/.test(s)&&Number(s)>=-5&&Number(s)<=1071?Number(s):null;};
 const size=l=>l.end-l.start;
 while(p<bytes.length){
   const a=line(p),c=code(a);
   if(c===null){
     const nextCode=code(line(a.next));
     if(!lastValue||size(lastValue)!==255||size(a)<1||size(a)>255||nextCode===null)break;
     if(kind==='TEXT'&&lastCode===1&&textTailCodes.has(nextCode)){
       edits.push(...textSplits,{start:lastValue.end,end:a.start});
       textSplits=[];textContinuations++;
     }else if(kind==='MTEXT'&&(lastCode===1||lastCode===3)){
       const tag=new TextEncoder().encode(bytes[lastValue.end]===13?'  3\r\n':'  3\n');
       edits.push({start:a.start,end:a.start,tag});mtextContinuations++;
     }else{
       break;
     }
     lastValue=a;lastCode=-1;p=a.next;continue;
   }
   if(a.next>=bytes.length)break;
   const v=line(a.next);
   if(c===0)kind=ascii(v);
   // Earlier TEXT fragments carry group 3. Keep their boundaries pending
   // until the codec's final untagged fragment confirms the split.
   if(kind==='TEXT'&&c===3&&lastCode===1&&size(lastValue)===255&&size(v)===255){
     textSplits.push({start:lastValue.end,end:v.start});
   }else{
     textSplits=[];lastCode=c;
   }
   lastValue=v;p=v.next;
 }
 if(!edits.length)return {bytes,textContinuations,mtextContinuations};
 const out=new Uint8Array(bytes.length+edits.reduce((delta,e)=>delta+(e.tag?.length??0)-(e.end-e.start),0));
 let from=0,to=0;
 for(const {start,end,tag} of edits){
   out.set(bytes.subarray(from,start),to);to+=start-from;
   if(tag){out.set(tag,to);to+=tag.length;}
   from=end;
 }
 out.set(bytes.subarray(from),to);
 return {bytes:out,textContinuations,mtextContinuations};
}
