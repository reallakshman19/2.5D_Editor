// IFC GlobalId from a text key: the same key always gives the same ID. MurmurHash3 (x64, 128 bit), then the
// 22-character base 64 form of IFC. It identifies, it does not protect.
const M=(1n<<64n)-1n,mul=(a,b)=>a*b&M,rot=(x,r)=>(x<<r|x>>64n-r)&M,C1=0x87c37b91114253d5n,C2=0x4cf5ad432745937fn;
const mix=k=>{k=mul(k^k>>33n,0xff51afd7ed558ccdn);k=mul(k^k>>33n,0xc4ceb9fe1a85ec53n);return k^k>>33n;};
const DIGITS='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$',encoder=new TextEncoder();
export function murmur128(key){
 const b=encoder.encode(key),n=b.length,padded=new Uint8Array(Math.ceil(n/16)*16);padded.set(b);const view=new DataView(padded.buffer);let h1=0n,h2=0n;
 for(let i=0;i<padded.length;i+=16){
  const k1=view.getBigUint64(i,true),k2=view.getBigUint64(i+8,true),tail=i+16>n;
  h1^=mul(rot(mul(k1,C1),31n),C2);if(!tail)h1=mul(rot(h1,27n)+h2&M,5n)+0x52dce729n&M;
  h2^=mul(rot(mul(k2,C2),33n),C1);if(!tail)h2=mul(rot(h2,31n)+h1&M,5n)+0x38495ab5n&M;
 }
 h1^=BigInt(n);h2^=BigInt(n);h1=h1+h2&M;h2=h2+h1&M;h1=mix(h1);h2=mix(h2);h1=h1+h2&M;h2=h2+h1&M;return h1<<64n|h2;
}
export function ifcGuid(key){let v=murmur128(key),out='';for(let i=0;i<22;i++){out=DIGITS[Number(v&63n)]+out;v>>=6n;}return out;}
