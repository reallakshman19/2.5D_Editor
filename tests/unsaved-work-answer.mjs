/**
 * Journeys that replace a changed drawing or model give one answer to the app's own
 * "Save changes?" question, as they did to the browser prompt before it.
 * Call it before the first page.goto.
 */
export const discardUnsavedWork=page=>page.addInitScript(()=>{
 new MutationObserver(records=>{for(const r of records)for(const n of r.addedNodes)if(n.classList?.contains('unsaved-work-dialog'))setTimeout(()=>n.querySelector('[data-answer="discard"]')?.click(),0);}).observe(document,{childList:true,subtree:true});
});
