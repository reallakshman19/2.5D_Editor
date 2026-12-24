/** Source identity grouping, independent of DOM and Three.js. */
export function branchOf(c){return (c?.type==='SHAPE'||c?.type==='PLACED-OBJECT')&&c.attributes?.GROUP||c?.attributes?.['PIPELINE-REFERENCE']||c?.layer||'Native geometry';}
