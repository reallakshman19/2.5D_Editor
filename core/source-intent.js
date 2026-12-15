/** Latest source replacement intent; never a second writable model. */
export function createSourceIntent(){
 let epoch=0;
 const invalidate=()=>++epoch;
 return {invalidate,begin(){const ticket=invalidate();return ()=>ticket===epoch;}};
}
