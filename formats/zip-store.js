// A ZIP archive without compression, for a download of several files at once.
const TABLE=Uint32Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
export function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=TABLE[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
/** @param {{name:string,data:string|ArrayBuffer|Uint8Array}[]} files @returns {Blob} */
export function zipFiles(files,date=new Date()){
 const time=date.getHours()<<11|date.getMinutes()<<5|date.getSeconds()>>1,day=Math.max(0,date.getFullYear()-1980)<<9|date.getMonth()+1<<5|date.getDate(),out=[],index=[];let at=0;
 for(const {name,data} of files){
  const label=new TextEncoder().encode(name),bytes=typeof data==='string'?new TextEncoder().encode(data):new Uint8Array(data),crc=crc32(bytes);
  // Names are UTF-8 (bit 11); method 0 is stored.
  const head=(size,signature,write)=>{const v=new DataView(new ArrayBuffer(size));v.setUint32(0,signature,true);write(v);return new Uint8Array(v.buffer);};
  const common=(v,p)=>{v.setUint16(p,20,true);v.setUint16(p+2,0x800,true);v.setUint16(p+6,time,true);v.setUint16(p+8,day,true);v.setUint32(p+10,crc,true);v.setUint32(p+14,bytes.length,true);v.setUint32(p+18,bytes.length,true);v.setUint16(p+22,label.length,true);};
  const local=head(30,0x04034b50,v=>common(v,4));out.push(local,label,bytes);
  index.push(head(46,0x02014b50,v=>{v.setUint16(4,20,true);common(v,6);v.setUint32(42,at,true);}),label);at+=30+label.length+bytes.length;
 }
 const size=index.reduce((n,b)=>n+b.length,0);if(at+size>0xfffffffe||files.length>0xffff)throw Error('Too large for one ZIP file');
 const end=new DataView(new ArrayBuffer(22));end.setUint32(0,0x06054b50,true);end.setUint16(8,files.length,true);end.setUint16(10,files.length,true);end.setUint32(12,size,true);end.setUint32(16,at,true);
 return new Blob([...out,...index,end.buffer],{type:'application/zip'});
}
