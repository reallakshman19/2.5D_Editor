// The source stream owns immutable tokens in ascending byte order. Keep a
// compact directory of source ranges rather than a second per-token hash map.
// Source identity and exact offset are checked; no nearest-token recovery.
const cache=new WeakMap();
export function* nativeTokenIndexSteps(stream){
 const tokens=stream.tokens,n=tokens.length,prior=cache.get(stream);
 if(prior?.tokens===tokens&&prior.count===n)return prior;
 const buckets=Math.max(1,Math.ceil(n/32)),width=Math.max(1,Math.ceil((stream.byteLength+1)/buckets)),starts=new Uint32Array(buckets+1);
 let cursor=0,last=-1;
 for(let i=0;i<n;i++){
  if((i&1023)===0)yield {phase:'Indexing checkpoint tokens',completed:i,total:n};
  const t=tokens[i],offset=t.start;
  if(!Number.isSafeInteger(offset)||offset<=last||offset<0||offset>=stream.byteLength)throw Error('Invalid native token custody order');
  const bucket=Math.min(buckets-1,Math.floor(offset/width));
  while(cursor<=bucket)starts[cursor++]=i;
  last=offset;
 }
 while(cursor<=buckets)starts[cursor++]=n;
 // Adjacent/repeated source references dominate raw record restoration.
 // The hint is request-local lookup state, never a substitute for exact offset.
 let hint=-1;
 const index={tokens,count:n,byteLength:starts.byteLength,get(offset){
  if(!Number.isSafeInteger(offset)||offset<0||offset>=stream.byteLength)return undefined;
  if(hint>=0&&tokens[hint].start===offset)return tokens[hint];
  if(hint+1<n&&tokens[hint+1].start===offset)return tokens[++hint];
  const bucket=Math.min(buckets-1,Math.floor(offset/width));let lo=starts[bucket],hi=starts[bucket+1]-1;
  while(lo<=hi){const mid=lo+Math.floor((hi-lo)/2),t=tokens[mid];if(t.start===offset){hint=mid;return t;}if(t.start<offset)lo=mid+1;else hi=mid-1;}return undefined;
 }};
 cache.set(stream,index);return index;
}
