// LibreDWG 0.13.3 legacy projection sometimes omits the group code before
// the final MTEXT chunk after a full 255-byte group 1/3 value. Preserve every
// original byte; insert only an explicit group 3 code at that proven boundary.
// Not a general DXF repair; unknown malformed records are left to the parser.
export function repairLegacyMtextProjection(input){
 const bytes=new Uint8Array(input),insertions=[];
 let p=0,kind='',lastCode=-1,lastLength=0;
 const line=start=>{let end=start;while(end<bytes.length&&bytes[end]!==10)end++;
   return {start,end:bytes[end-1]===13?end-1:end,next:Math.min(bytes.length,end+1)};};
 const ascii=l=>String.fromCharCode(...bytes.subarray(l.start,Math.min(l.end,l.start+32))).trim();
 const code=l=>{if(l.end-l.start>8)return null;const s=ascii(l);return /^\d{1,4}$/.test(s)?Number(s):null;};
 while(p<bytes.length){
   const a=line(p),c=code(a);
   if(c===null){
     const next=line(a.next),nextCode=code(next);
     if(kind==='MTEXT'&&(lastCode===1||lastCode===3)&&lastLength===255&&a.end>a.start&&a.end-a.start<=255&&nextCode!==null){
       insertions.push(a.start);lastLength=a.end-a.start;lastCode=3;p=a.next;continue;
     }
     // Stop; never guess where group alignment resumes.
     break;
   }
   if(a.next>=bytes.length)break;
   const v=line(a.next);if(c===0)kind=ascii(v);lastCode=c;lastLength=v.end-v.start;p=v.next;
 }
 if(!insertions.length)return {bytes,repairs:0};
 const tag=new TextEncoder().encode(bytes.includes(13)?'  3\r\n':'  3\n');
 const out=new Uint8Array(bytes.length+insertions.length*tag.length);
 let from=0,to=0;
 for(const at of insertions){out.set(bytes.subarray(from,at),to);to+=at-from;out.set(tag,to);to+=tag.length;from=at;}
 out.set(bytes.subarray(from),to);
 return {bytes:out,repairs:insertions.length};
}
