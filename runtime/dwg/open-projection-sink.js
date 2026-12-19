const path='/projection-stream.dxf';
const growth=8*1024*1024;
const maxBytes=0x7fffffff;

// MEMFS grows the file by allocating a new backing store and copying the old
// contents. Write open-time projections into an expandable buffer instead.
export function createOpenProjectionSink(fs){
 if(typeof ArrayBuffer.prototype.resize!=='function'||typeof fs.registerDevice!=='function')return null;
 const buffer=new ArrayBuffer(0,{maxByteLength:maxBytes});
 const view=new Uint8Array(buffer);
 const device=fs.makedev(64,0);
 let size=0;
 fs.registerDevice(device,{write(_stream,source,offset,length){
  const end=size+length;
  if(end>maxBytes)throw RangeError('DXF projection buffer capacity exceeded');
  if(end>buffer.byteLength)buffer.resize(Math.min(maxBytes,Math.ceil(end/growth)*growth));
  view.set(source.subarray(offset,offset+length),size);
  size=end;
  return length;
 }});
 fs.mkdev(path,0o666,device);
 return {path,get size(){return size;},bytes(){buffer.resize(size);return view;},dispose(){fs.unlink(path);}};
}
