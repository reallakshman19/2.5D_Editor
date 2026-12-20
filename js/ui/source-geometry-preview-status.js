import {pipeInnerRatio} from '../../core/engineering/physical-dimensions.js';
// Distinction is based on the live source/engineering section, not nominal bore.
export function updateSourceGeometryPreview(components){
 const e=globalThis.document?.getElementById('hifi-geometry-preview-authority');if(!e)return;
 const rows=components.filter(c=>['PIPE','ELBOW','BEND'].includes(c.type)&&pipeInnerRatio(c)===null);
 e.hidden=!rows.length;
 e.textContent=rows.length?rows.length+' pipe/bend previews lack a physical OD/wall: orange schematic envelope, not a physical solid. Other fittings may be schematic; inspect Geometry assembly for native publication.':'';
 e.title=e.textContent;
}
