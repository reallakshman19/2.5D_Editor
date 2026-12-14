// Presentation is independent of source ownership and command execution.
// A hidden document retains geometry and drafts, but submits no WebGL frames.
export function canPresentScene({active,contextLost,disposed,visibilityState}){
 return Boolean(active&&!contextLost&&!disposed&&visibilityState!=='hidden');
}
