// Small GLB files for the room journey, made of boxes: [x,y,z, width,depth,height, material] in
// millimetres, Z up, written the way GLB wants it (metres, Y up).
const FACES=[[[1,0,0],[[1,0,0],[1,1,0],[1,1,1],[1,0,1]]],[[-1,0,0],[[0,1,0],[0,0,0],[0,0,1],[0,1,1]]],[[0,1,0],[[1,1,0],[0,1,0],[0,1,1],[1,1,1]]],[[0,-1,0],[[0,0,0],[1,0,0],[1,0,1],[0,0,1]]],[[0,0,1],[[0,0,1],[1,0,1],[1,1,1],[0,1,1]]],[[0,0,-1],[[0,1,0],[1,1,0],[1,0,0],[0,0,0]]]];
export function boxesGlb(name,boxes,colours){
 const names=[...new Set(boxes.map(b=>b[6]))],chunks=[],views=[],accessors=[],primitives=[];let length=0;
 const put=(data,target,more)=>{const bytes=Buffer.from(data.buffer);views.push({buffer:0,byteOffset:length,byteLength:bytes.length,target});accessors.push({bufferView:views.length-1,...more});const pad=Buffer.alloc((4-bytes.length%4)%4);chunks.push(bytes,pad);length+=bytes.length+pad.length;return accessors.length-1;};
 names.forEach((material,m)=>{
  const p=[],n=[],index=[];for(const [x,y,z,w,d,h] of boxes.filter(b=>b[6]===material))for(const [normal,corners] of FACES){const at=p.length/3;for(const [i,j,k] of corners){p.push((x+i*w)/1000,(z+k*h)/1000,-(y+j*d)/1000);n.push(normal[0],normal[2],-normal[1]+0);}index.push(at,at+1,at+2,at,at+2,at+3);}
  const lo=[0,1,2].map(k=>Math.min(...p.filter((_,i)=>i%3===k))),hi=[0,1,2].map(k=>Math.max(...p.filter((_,i)=>i%3===k))),P=new Float32Array(p);
  primitives.push({attributes:{POSITION:put(P,34962,{componentType:5126,count:P.length/3,type:'VEC3',min:lo.map(Math.fround),max:hi.map(Math.fround)}),NORMAL:put(new Float32Array(n),34962,{componentType:5126,count:P.length/3,type:'VEC3'})},indices:put(new Uint16Array(index),34963,{componentType:5123,count:index.length,type:'SCALAR'}),material:m});
 });
 const json={asset:{version:'2.0',generator:'room journey'},scene:0,scenes:[{nodes:[0]}],nodes:[{name,mesh:0}],meshes:[{name,primitives}],materials:names.map(n=>({name:n,pbrMetallicRoughness:{baseColorFactor:[...colours[n],1],metallicFactor:0,roughnessFactor:.8}})),buffers:[{byteLength:length}],bufferViews:views,accessors};
 let text=Buffer.from(JSON.stringify(json));text=Buffer.concat([text,Buffer.alloc((4-text.length%4)%4,32)]);const bin=Buffer.concat(chunks),head=Buffer.alloc(20),mid=Buffer.alloc(8);
 head.write('glTF',0);head.writeUInt32LE(2,4);head.writeUInt32LE(28+text.length+bin.length,8);head.writeUInt32LE(text.length,12);head.write('JSON',16);mid.writeUInt32LE(bin.length,0);mid.write('BIN\0',4,'latin1');return Buffer.concat([head,text,mid,bin]);
}
const C={Wood:[.55,.34,.17],Cloth:[.22,.33,.48],Leaf:[.16,.4,.15],Clay:[.65,.3,.18]},legs=(w,d,h,t,m)=>[[0,0],[w-t,0],[0,d-t],[w-t,d-t]].map(([x,y])=>[x-w/2,y-d/2,0,t,t,h,m]);
export const FURNITURE={
 chair:{size:[450,500,850],bytes:boxesGlb('Chair',[...legs(450,500,430,40,'Wood'),[-225,-250,430,450,500,50,'Cloth'],[-225,210,480,450,40,370,'Wood']],C)},
 sofa:{size:[2100,900,800],bytes:boxesGlb('Sofa',[[-1050,-450,100,2100,900,320,'Cloth'],[-1050,250,420,2100,200,380,'Cloth'],[-1050,-450,420,180,700,180,'Cloth'],[870,-450,420,180,700,180,'Cloth'],...legs(2000,800,100,60,'Wood')],C)},
 plant:{size:[500,500,1200],bytes:boxesGlb('Plant',[[-150,-150,0,300,300,350,'Clay'],[-20,-20,350,40,40,400,'Wood'],[-250,-250,700,500,500,500,'Leaf']],C)},
};
