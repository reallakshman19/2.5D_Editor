// Reject authored input that can only produce degenerate geometry. A missing dimension stays
// "unknown" as before; a dimension that is typed but not a positive number is an error.
export const MIN_SPAN_MM=.5;
const DIAMETERS=new Set(['OD','OD_MM','OD1','OD2','BORE','DN','BRANCH-OD','BRANCH_OD','BRANCH-BORE','WALL','WALL2','WT','WALL_THICKNESS_MM','BRANCH-WALL','BRANCH_WALL']);
const COMMANDS=new Set(['PIPE','ELBOW','TEE','FLANGE','VALVE','REDUCER','ROUTE','RUN','LINE','POLYLINE','PLINE','PIPE_ATTACHMENT']);
export function requirePositiveDimensions(name,args){
 if(!COMMANDS.has(name))return;
 for(const token of args||[]){
  const at=String(token).indexOf('=');if(at<1)continue;
  const key=String(token).slice(0,at).trim().toUpperCase(),value=String(token).slice(at+1).trim();
  if(DIAMETERS.has(key)&&!(value!==''&&Number.isFinite(Number(value))&&Number(value)>0))throw Error(`${name}: ${key} must be a positive number in mm (got "${value}")`);
 }
}
export function requireSpan(name,a,b,what='length'){
 const span=Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z);
 if(!(span>MIN_SPAN_MM))throw Error(`${name}: ${what} must be greater than ${MIN_SPAN_MM} mm (got ${Number(span.toFixed(3))} mm)`);
}
export function requirePolylineSpans(name,points){for(let i=1;i<points.length;i++)requireSpan(name,points[i-1],points[i],`span ${i}`);}
