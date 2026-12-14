// Immutable gesture basis: the pointer can land anywhere inside a grip glyph.
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
export function captureGripDrag(document,event,anchor,initial){
 if(!document||!finite(anchor)||!finite(initial)||![event?.clientX,event?.clientY].every(Number.isFinite))return null;
 return {document,revision:document.revision,pointerId:event.pointerId,anchor:{...anchor},initial:{...initial},screen:{x:event.clientX,y:event.clientY}};
}
export function isCurrentGripDrag(drag,document){return Boolean(drag&&document===drag.document&&document.revision===drag.revision);}
export function resolveGripDragTarget(drag,event,point){
 if(!drag||event?.pointerId!==drag.pointerId||!finite(point))return null;
 if(event.clientX===drag.screen.x&&event.clientY===drag.screen.y)return {...drag.anchor};
 return {x:drag.anchor.x+point.x-drag.initial.x,y:drag.anchor.y+point.y-drag.initial.y,z:drag.anchor.z+point.z-drag.initial.z};
}

// Explicitly selected distinct native source vertices, not rounded neighbours,
// centres, midpoints or self-coincident vertices of one entity.
export function groupCoincidentVertexGrips(grips){
 const groups=new Map(),buckets=new Map();
 for(const g of grips){if(!['START','END','VERTEX'].includes(g.role)||!finite(g.point))continue;const key=JSON.stringify([g.point.x,g.point.y,g.point.z]);const bucket=buckets.get(key)||[];bucket.push(g);buckets.set(key,bucket);}
 for(const bucket of buckets.values()){if(bucket.length<2||new Set(bucket.map(g=>g.entityId)).size!==bucket.length)continue;for(const g of bucket)groups.set(g.id,bucket);}
 return groups;
}
