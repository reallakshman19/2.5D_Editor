// Pieces of a tool rail that more than one workspace uses. A name is a tool in
// js/ui/tool-rail.js, '-' is a line between tools and a group opens a small menu.
export const group=(name,image,items,more=null)=>({name,image,items,more});
export const guides=['rectangle','circle','arc','polygon','ellipse','spline'];
const GUIDES_ONLY=['mirror','offset','trim','extend','join','fillet','chamfer','scale','array','explode','matchprop'];
/** `also` are tools that work on more than guides in this workspace; `shown` ones have a place of their own on the rail. */
export const modify=({also=[],shown=[]}={})=>group('Modify','move',['move','copy','rotate','stretch',...also,'break','delete'],['Guides only',GUIDES_ONLY.filter(id=>!also.includes(id)&&!shown.includes(id))]);
export const note=()=>group('Note','text',['mtext','leader','dim-linear','dim-aligned','dim-radius','hatch']);
export const measure=()=>group('Measure','measure',['dist','area']);
/** 2D Draw is the same drawing tool in every workspace; only the symbols and conversions differ. */
export const drawing=(insert,convert)=>({names:{},items:['select','-','line','polyline','rectangle','circle','arc',group('Shapes','polygon',['polygon','ellipse','spline']),'-',
 group('Modify','move',['move','copy','rotate','stretch','mirror','offset','trim','extend','break','join','fillet','chamfer','scale','array','explode','matchprop','delete']),'-',
 group('Dimension','dim',['dim-linear','dim-aligned','dim-radius','leader']),'mtext','hatch',insert,measure(),convert]});
