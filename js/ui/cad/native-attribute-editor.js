import {CreateAttributeDefinitionCommand,EditInsertAttributesCommand} from '../../../core/commands/cad/index.js';
const el=(t,v)=>{const n=document.createElement(t);if(v!==undefined)n.textContent=v;return n;};
export function appendNativeAttributeEditor(host,root,session,commit){
 const doc=session?.document,b=root?.type==='INSERT'&&doc?.getBlock(root.attributes.blockName);if(!b)return;
 const revision=doc.revision;
 const area=el('details');area.setAttribute('aria-label','Native block attributes');area.append(el('summary','Native block attributes'),el('p','Block '+b.name+' · instance values belong only to this INSERT. New definitions belong to the shared block; other existing instance values are not rewritten.'));
 const status=el('p');status.setAttribute('aria-live','polite');let busy=false;
 const live=()=>area.isConnected&&session.document===doc&&doc.revision===revision&&doc.getEntity(root.id)===root;
 const run=async command=>{if(busy)return;if(!live()){status.textContent='Source changed; reopen attribute editor.';return;}busy=true;try{if(!await commit(command)&&area.isConnected)status.textContent='No change applied; review the command message.';}catch(e){status.textContent=e.message;}finally{busy=false;}};
 const defs=b.entities.filter(e=>e.type==='ATTDEF'&&!e.state.deleted),owned=root.attributes.attribs||[],tags=[...new Set([...defs.filter(e=>!(e.attributes.flags&2)).map(e=>e.attributes.tag),...owned.map(e=>e.attributes.tag)])].filter(Boolean);
 const field=(target,label,type='text')=>{const l=el('label',label+' '),n=el('input');n.type=type;if(type==='number')n.step='any';n.setAttribute('aria-label',label);l.append(n);target.append(l);return n;};
 const choose=(target,label,values)=>{const l=el('label',label+' '),n=el('select'),empty=el('option','Choose '+label);empty.value='';n.setAttribute('aria-label',label);n.append(empty);for(const value of values){const o=el('option',value);o.value=value;n.append(o);}l.append(n);target.append(l);return n;};
 const selected=choose(area,'Instance attribute tag',tags),value=field(area,'Instance value');
 selected.onchange=()=>{const key=selected.value.toUpperCase(),a=owned.find(e=>String(e.attributes.tag).toUpperCase()===key);value.value=a?.attributes.text??'';};
 const apply=el('button','Apply instance attribute');apply.type='button';apply.onclick=()=>{if(!selected.value){status.textContent='Choose an existing definition or owned attribute.';return;}void run(new EditInsertAttributesCommand(root.id,{[selected.value]:value.value}));};area.append(apply);
 const form=el('details');form.append(el('summary','Author new shared attribute definition'),el('p','Enter coordinates in the block definition, not the selected INSERT world coordinates. The shared definition affects all references; apply an instance value separately.'));
 const tag=field(form,'New definition tag'),xyz=['X','Y','Z'].map(a=>field(form,'Block-local '+a+' (drawing units)','number')),height=field(form,'Definition text height (drawing units)','number'),rotation=field(form,'Definition rotation (degrees)','number'),text=field(form,'Definition default value'),prompt=field(form,'Definition prompt');
 const styles=[...new Set(['STANDARD',...(doc.tables.textStyles.orderedRecords||[]).map(r=>r.name).filter(Boolean)])],layers=[...new Set(['0',...(doc.layerRecords||[]).map(r=>r.name).filter(Boolean)])];
 const style=choose(form,'Definition text style',styles),layer=choose(form,'Definition layer',layers),author=el('button','Create shared definition');author.type='button';author.onclick=()=>{const n=i=>i.value.trim()===''?NaN:Number(i.value);void run(new CreateAttributeDefinitionCommand(root.id,{blockName:b.name,tag:tag.value.trim(),position:{x:n(xyz[0]),y:n(xyz[1]),z:n(xyz[2])},height:n(height),rotation:n(rotation),text:text.value,prompt:prompt.value,styleName:style.value,layerId:layer.value}));};form.append(author);area.append(form,status);host.append(area);
}
