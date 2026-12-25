// The tool whose code is still being loaded. What is typed meanwhile belongs to that tool, not to
// the one before it, so the command line waits for it.
let opening=null;
export const openingTool=()=>opening;
export function whileOpening(work){const mine=work.finally(()=>{if(opening===mine)opening=null;});return opening=mine;}
