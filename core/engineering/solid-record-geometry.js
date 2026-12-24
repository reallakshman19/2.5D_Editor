// Walls, slabs, extrusions and placed objects in UXML and PCF: their whole record as one field,
// beside the anchor point that every format has.
const WANTED={WALL:['kind','xAxis','zAxis','lengthMm','heightMm','thicknessMm','openings','ends'],SLAB:['kind','xAxis','zAxis','heightMm','outline','holes'],PLACED:['xAxis','zAxis','fileId','sizeMm','footMm','scale']};
WANTED.EXTRUSION=WANTED.SLAB;
export function solidRecordGeometry(values){
 const v=values?.solidRecord??values,keys=typeof v?.fileId==='string'?WANTED.PLACED:typeof v?.kind==='string'&&Object.hasOwn(WANTED,v.kind)&&v.kind!=='PLACED'?WANTED[v.kind]:null;
 return keys&&Object.fromEntries(keys.filter(k=>v[k]!==undefined).map(k=>[k,structuredClone(v[k])]));
}
