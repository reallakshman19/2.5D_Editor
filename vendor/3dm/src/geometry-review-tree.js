// Optional presentation of a component in the review tree. The source may carry
//   review: {name, groups: ['Piping', 'P-101'], color: '#rrggbb', bodyColors: {bodyId: '#rrggbb'}}
// It changes names, grouping and colours only, never the geometry. Components without it keep
// their hashed name directly below the root, byte for byte as before.
export const reviewText=v=>String(v??'').replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim();
const HEX=/^#[0-9a-f]{6}$/i;
export function createReviewTree(doc,bodies,opts){
 const reviews=new Map(),counts=new Map(),names=new Map(),byPath=new Map(),parts=new Map(),materials=new Map(),groups=[];
 for(const c of doc.components||[])if(c?.review&&reviewText(c.review.name))reviews.set(String(c.id??''),c.review);
 for(const {uid,body} of bodies)if(opts.roles.includes(body.role))counts.set(uid,(counts.get(uid)||0)+1);
 names.set(reviewText(opts.file?.name)||'GEOMETRY',1);
 // Attributes are matched to geometry by name, so a name is used once in the whole file.
 const unique=label=>{let n=(names.get(label)||0)+1,name=n===1?label:label+' ('+n+')';while(n>1&&names.has(name))name=label+' ('+(++n)+')';names.set(label,n);if(name!==label)names.set(name,1);return name;};
 const branch=(name,attributes={})=>({name,reviewName:name,material:opts.materialId,layer:'GEOMETRY',primitives:[],children:[],attributes});
 function groupFor(path){
  let key='',list=groups;
  for(const label of path.map(reviewText).filter(Boolean)){key+='\u0000'+label;let g=byPath.get(key);if(!g){g=branch(unique(label));byPath.set(key,g);list.push(g);}list=g.children;}
  return list;
 }
 function materialFor(color){
  if(!color)return null;if(!HEX.test(color))throw Error('Review colour must be #rrggbb: '+color);
  const key=color.toLowerCase();if(!materials.has(key)){let id=materials.size+1;if(opts.materialId&&id>=opts.materialId)id++;materials.set(key,id);}
  return {id:materials.get(key),color:key};
 }
 return {groups,
  placeOf(uid,body){
   const review=reviews.get(uid);if(!review||!opts.roles.includes(body.role))return null;
   const several=counts.get(uid)>1;let part=parts.get(uid);if(!part)parts.set(uid,part={name:unique(reviewText(review.name)),node:null});
   const name=several?unique(part.name+' \u00b7 '+reviewText(body.id)):part.name,material=materialFor(review.bodyColors?.[body.id]||review.color);
   return {name,add(node,primitive){
    node.rvmCntbPosition=primitive.center;if(material){node.material=primitive.material=material.id;node.rvmPackedColor=material.color;}
    const list=groupFor(Array.isArray(review.groups)?review.groups:[]);if(!several){list.push(node);return;}
    // One node for the part, with its attributes; its bodies below it.
    if(!part.node){part.node=branch(part.name,node.attributes);list.push(part.node);}
    node.attributes=Object.fromEntries(['SOURCE_UID','BODY_ID','CLASSIFICATION','BODY_ROLE','GEOMETRY_REF'].map(k=>[k,node.attributes[k]]));part.node.children.push(node);
   }};
  }};
}
