/** A coordinate field owns one acknowledged submission. Enter and the browser
 * change event are two ways of committing the same value, not two commands. */
export function createInspectorFieldCommit(initialValue,apply){
 let acknowledged=String(initialValue),pending=null;
 return {get pending(){return pending!==null;},submit(value){
  value=String(value);if(pending)return pending;
  if(value===acknowledged)return Promise.resolve(false);
  pending=Promise.resolve().then(()=>apply(value)).then(ok=>{
   if(ok===true)acknowledged=value;return ok;
  }).finally(()=>{pending=null;});
  return pending;
 }};
}
export function bindInspectorInputCommit(input,apply,onError){
 const owner=createInspectorFieldCommit(input.value,apply);
 let active=null;
 const submit=()=>{
  if(active)return active;
  if(input.isConnected===false)return Promise.resolve(false);
  const value=input.value;input.readOnly=true;input.setAttribute('aria-busy','true');input.dataset.commitState='pending';
  active=owner.submit(value).then(ok=>{input.dataset.commitState=ok===true?'acknowledged':'unchanged-or-refused';return ok;}).catch(error=>{input.dataset.commitState='error';onError?.(error);return false;}).finally(()=>{
   input.readOnly=false;input.removeAttribute?.('aria-busy');active=null;
  });return active;
 };
 input.onchange=submit;
 input.addEventListener('keydown',ev=>{
  if(ev.key!=='Enter'||ev.isComposing)return;
  ev.preventDefault();ev.stopPropagation();void submit();
 });
 return owner;
}
