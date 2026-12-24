import plant from './plant.js';
// A workspace is a set of tools over one model: it picks the tools, the catalogue, the properties,
// the checks and the exports. It never changes, converts or hides what is in the model.
// To add one: a settings file like general-3d.js and one line here. It is loaded when first chosen.
export const DEFAULT_WORKSPACE='plant';
export const WORKSPACES=Object.freeze([
 {id:'plant',label:'Plant',about:'Piping, steel, equipment and supports',load:async()=>plant},
 {id:'general-3d',label:'General 3D',about:'Frames, furniture and rooms for GLB',load:()=>import('./general-3d.js').then(m=>m.default)},
].map(Object.freeze));
const loaded=new Map([[plant.id,plant]]);let active=plant;
/** The name a project carries, or null for Plant, which older projects have too. */
export const workspaceName=value=>typeof value==='string'&&/^[a-z0-9][a-z0-9-]{0,39}$/.test(value)&&value!==DEFAULT_WORKSPACE?value:null;
/** A workspace this version doesn't know opens as Plant; the project keeps its name. */
export const workspaceEntry=id=>WORKSPACES.find(w=>w.id===id)||WORKSPACES[0];
export const activeSettings=()=>active;
const offered=(settings,mode)=>new Set(settings.tools[mode].items.flatMap(i=>typeof i==='string'?i:[...i.items,...(i.more?.[1]||[])]));
/** The workspace a typed command belongs to, when the active one doesn't offer that tool; otherwise null. */
export function belongsElsewhere(tool,mode){return active!==plant&&offered(plant,mode).has(tool)&&!offered(active,mode).has(tool)?WORKSPACES[0]:null;}
/** Makes a workspace active, at once when its settings are here; otherwise returns a promise. */
export function useWorkspace(id){
 const entry=workspaceEntry(id),ready=loaded.get(entry.id);if(ready){active=ready;return ready;}
 return entry.load().then(settings=>{loaded.set(entry.id,settings);return settings;});
}
/** One style rule per workspace: what it doesn't offer is not shown, wherever it is created. */
export function hidingRules({only={},hide=[]}){
 const rows=[...Object.entries(only).map(([menu,keep])=>`${menu}>:is(.hifi-btn,hr):not(${keep.join(',')})`),...hide];
 return rows.length?rows.map(r=>'#hifi-shell '+r).join(',\n')+'{display:none!important}':'';
}
