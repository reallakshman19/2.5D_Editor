// Encode a homogeneous source-token array without allocating one graph tuple per
// reference. Native source offsets are not entity IDs. Mixed arrays, sparse
// arrays and sources beyond Uint32 offset range retain the lossless prior path.
function offsetOf(value,stream){return value&&value.stream===stream&&Object.isFrozen(value)&&Number.isSafeInteger(value.start)&&value.start>=0&&value.start<=0xffffffff?value.start:null;}
export function nativeTokenOffsets(values,stream){
 if(!values.length||offsetOf(values[0],stream)===null)return null;
 const offsets=new Uint32Array(values.length);
 for(let i=0;i<values.length;i++){if(!Object.hasOwn(values,i))return null;const offset=offsetOf(values[i],stream);if(offset===null)return null;offsets[i]=offset;}
 return offsets;
}
