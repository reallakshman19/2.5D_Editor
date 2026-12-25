// The last options of every tool, so that its next use starts from them. They stay on this computer, also after a restart.
const KEY='editor.last-options',plain=v=>v&&typeof v==='object'&&!Array.isArray(v);
const store=()=>{try{return globalThis.localStorage??null;}catch{return null;}};
const read=()=>{try{const v=JSON.parse(store()?.getItem(KEY)||'{}');return plain(v)?v:{};}catch{return {};}};
const live=new Map();
/** What was kept, over the first values. A kept value of another kind than the first one is left out. */
function over(first,kept){
 const out={...first};if(!plain(kept))return out;
 for(const [k,v] of Object.entries(kept)){
  if(v===null||['__proto__','constructor'].includes(k))continue;const f=first[k];
  if(plain(f))out[k]=over(f,v);else if(f===undefined||f===null||typeof f===typeof v)out[k]=v;
 }
 return out;
}
/** The options of one tool. Everybody who asks for them gets the same object: change it, then call keepOptions. */
export function lastOptions(tool,first={}){
 if(!live.has(tool))live.set(tool,over(first,read()[tool]));
 const now=live.get(tool);for(const [k,v] of Object.entries(first))if(!(k in now))now[k]=v;return now;
}
/** Keeps the options of a tool. Another window may have kept those of its own tools meanwhile. */
export function keepOptions(tool,values=null){
 const now=lastOptions(tool);if(values)Object.assign(now,values);
 try{store()?.setItem(KEY,JSON.stringify({...read(),[tool]:now}));}catch{/* a private window: they last until it is closed */}
 return now;
}
/** For tests: forget what this page holds, as a restart does. */
export const forgetPage=()=>live.clear();
