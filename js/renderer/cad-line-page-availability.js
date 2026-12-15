// Locality index for open GPU pages. Spatial keys are allocation hints only;
// every admitted vertex still passes the existing Float32 precision proof.
// A bounded recency list preserves useful exact distant/integer-grid packing.
const scaleFor=tolerance=>2**Math.floor(Math.log2(tolerance*2**23));
const coords=(p,scale)=>[Math.floor(p.x/scale),Math.floor(p.y/scale),Math.floor((p.z??0)/scale)];
const key=(vertices,scale,x,y,z)=>`${vertices}:${scale}:${x}:${y}:${z}`;
const RECENT_PAGE_HINTS=16; // allocation-work bound, not geometry or admission tolerance
export class CadLinePageAvailability {
 constructor(){this.cells=new Map();this.recent=new Map();}
 locate(origin,vertices,tolerance){const scale=scaleFor(tolerance),[x,y,z]=coords(origin,scale);return {scale,x,y,z,vertices,key:key(vertices,scale,x,y,z)};}
 touch(page){let rows=this.recent.get(page.vertices);if(!rows)this.recent.set(page.vertices,rows=new Set());rows.delete(page);rows.add(page);if(rows.size>RECENT_PAGE_HINTS)rows.delete(rows.values().next().value);}
 set(page,available){const k=page.availability.key;let cell=this.cells.get(k);if(available){if(!cell)this.cells.set(k,cell=new Set());cell.add(page);this.touch(page);}else{cell?.delete(page);if(!cell?.size)this.cells.delete(k);const rows=this.recent.get(page.vertices);rows?.delete(page);if(!rows?.size)this.recent.delete(page.vertices);}}
 *candidates(origin,vertices,tolerance){const recent=[...this.recent.get(vertices)||[]].reverse(),seen=new Set(recent);yield* recent;const a=this.locate(origin,vertices,tolerance);for(const page of this.cells.get(a.key)||[])if(!seen.has(page)){seen.add(page);yield page;}for(let dz=-1;dz<=1;dz++)for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){if(!dx&&!dy&&!dz)continue;for(const page of this.cells.get(key(vertices,a.scale,a.x+dx,a.y+dy,a.z+dz))||[])if(!seen.has(page)){seen.add(page);yield page;}}}
 clear(){this.cells.clear();this.recent.clear();}
}
