export const APP_NAME='3D Solid Plan';
export const APP_STORAGE_KEYS=Object.freeze({theme:'solid-plan-theme',masterdb:'solid-plan-masterdb-v1',macros:'solid-plan:macro-script-library:v1'});
// Compatibility-only storage keys for existing user data. Never displayed.
const LEGACY_KEYS=Object.freeze({[APP_STORAGE_KEYS.theme]:'glb-pcf-editor-theme',[APP_STORAGE_KEYS.masterdb]:'glb-pcf-editor-masterdb-v1',[APP_STORAGE_KEYS.macros]:'glb-pcf-editor:macro-script-library:v1'});
// The same setting under the name used before the product was renamed: only the prefix differs.
const EARLIER_PREFIX=/^editor-\d+d(?=[-:])/;
function earlierKey(storage,key){
 for(let i=0;i<(storage.length||0);i++){const k=storage.key(i);if(EARLIER_PREFIX.test(k)&&k.replace(EARLIER_PREFIX,'solid-plan')===key)return k;}
 return null;
}
export function readBrandStorage(storage,key){
 const current=storage.getItem(key);if(current!==null&&current!==undefined)return current;
 const oldKey=earlierKey(storage,key)||LEGACY_KEYS[key];if(!oldKey)return current;
 const old=storage.getItem(oldKey);if(old!==null&&old!==undefined)try{storage.setItem(key,old);}catch{}return old;
}

export const APP_THEME_LINK_KEY='solid-plan-theme-link';
