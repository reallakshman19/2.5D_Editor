// The two small panels of the selection bar and where they sit. No geometry here.
import {icon} from '../ui/icons.js';
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
const TOOLS=[['move','move','Move'],['rotate','rotate','Rotate'],['copy','copy','Copy'],['stretch','stretch','Stretch']],GAP=14,EDGE=8;
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(v,Math.max(lo,hi)));
const quiet=node=>{node.dataset.geometryControls='true';for(const e of ['pointerdown','pointerup','click','dblclick','contextmenu','wheel'])node.addEventListener(e,ev=>ev.stopPropagation());};

export function buildBar(host,{open,remove,run}){
 const bar=el('div','edit-bar'),mark=el('div','edit-snap'),dots=[el('div','edit-end'),el('div','edit-end')],buttons=new Map();
 bar.setAttribute('role','toolbar');bar.hidden=mark.hidden=true;for(const d of dots)d.hidden=true;quiet(bar);host.append(bar,mark,...dots);
 const button=(image,label,onclick,{text=true,cls=''}={})=>{const b=el('button',cls);b.type='button';b.innerHTML=icon(image,17);if(text)b.append(el('span','',label));else b.title=label;b.setAttribute('aria-label',label==='More'||cls?label:label+' selection');b.onclick=onclick;bar.append(b);return b;};
 let menu=null;
 function more(actions){
  const b=button('more','More',()=>{},{text:false});menu=el('div','hifi-menu edit-more');menu.id='edit-more-'+(host.id||'bar');menu.popover='auto';b.setAttribute('popovertarget',menu.id);b.setAttribute('aria-haspopup','menu');
  for(const a of actions){const i=el('button','hifi-btn',a.label);i.type='button';i.onclick=()=>{menu.hidePopover();run(a);};menu.append(i);}
  menu.addEventListener('toggle',e=>{if(e.newState!=='open')return;const r=b.getBoundingClientRect(),m=menu.getBoundingClientRect(),below=r.bottom+6;menu.style.left=clamp(r.left,EDGE,innerWidth-m.width-EDGE)+'px';menu.style.top=(below+m.height>innerHeight-EDGE?Math.max(EDGE,r.top-m.height-6):below)+'px';});bar.append(menu);
 }
 /** The view cube and the options of a tool sit in the top corners, forms on the right; the bar moves beside or below them. */
 function free(p,w,t,c){
  const panels=[...host.querySelectorAll('#hifi-stage-top-left>*,#hifi-stage-top-right>*,.edit-to-model')].map(n=>n.getBoundingClientRect()).filter(r=>r.width&&r.height),hits=q=>panels.find(r=>q.x<r.right+EDGE&&q.x+w>r.left-EDGE&&q.y<r.bottom+EDGE&&q.y+t>r.top-EDGE);
  const r=hits(p);if(!r)return p;return [{x:r.left-w-EDGE*2,y:p.y},{x:p.x,y:r.bottom+EDGE*2},{x:r.right+EDGE*2,y:p.y}].find(q=>q.x>=c.left+EDGE&&q.x+w<=c.right-EDGE&&q.y+t<=c.bottom-EDGE&&!hits(q))||p;
 }
 return {
  fill(subject,actions){
   bar.replaceChildren();buttons.clear();bar.setAttribute('aria-label',subject.name+' selected');
   for(const [kind,image,label] of TOOLS)if(subject.can[kind])buttons.set(kind,button(image,label,()=>open(kind)));
   // Why a part can't be moved stands before the buttons. A count of parts is long and already in the status row:
   // beside buttons it would only cover the model.
   if(!buttons.size&&subject.why&&subject.kind!=='mixed')bar.append(el('span','edit-why',subject.why));
   for(const a of actions.filter(a=>a.icon&&!a.primary))button(a.icon,a.label,()=>run(a));
   if(!bar.children.length&&subject.why)bar.append(el('span','edit-why',subject.why));
   if(bar.children.length)bar.append(el('hr'));
   if(subject.can.delete)button('trash','Delete',remove,{text:false});
   const rest=actions.filter(a=>!a.icon&&!a.primary);if(rest.length)more(rest);
   const main=actions.find(a=>a.primary);if(main)button(main.icon,main.label,()=>run(main),{cls:'edit-primary'});
  },
  press(kind){for(const [k,b] of buttons)b.setAttribute('aria-pressed',String(k===kind));},
  show(on){bar.hidden=!on;if(!on){for(const d of dots)d.hidden=true;if(menu?.matches(':popover-open'))menu.hidePopover();}},
  hidden:()=>bar.hidden,
  /** Above the selection, below it when there is no room, always inside the canvas, and never on the
   *  spot that was just clicked: the next click there is meant for the model. */
  place(area,ends,clicked){
   if(!area||bar.hidden)return;const h=host.getBoundingClientRect(),c=area.canvas;bar.classList.toggle('is-compact',c.width<620);
   const w=bar.offsetWidth,t=bar.offsetHeight,off=area.right<c.left||area.left>c.right||area.bottom<c.top||area.top>c.bottom;bar.style.visibility=off?'hidden':'';
   const mid=(Math.max(area.left,c.left)+Math.min(area.right,c.right))/2,up=Math.min(area.top,(area.anchor?.y??area.top)-84)-GAP-t,down=Math.max(area.bottom,(area.anchor?.y??area.bottom)+20)+GAP;
   let y=up>=c.top+44?up:down+t<=c.bottom-EDGE?down:c.top+44;const x=clamp(mid-w/2,c.left+EDGE,c.right-w-EDGE);
   if(clicked&&clicked.x>x-GAP&&clicked.x<x+w+GAP&&clicked.y>y-GAP&&clicked.y<y+t+GAP){const over=clicked.y-GAP*2-t;y=over>=c.top+44?over:clicked.y+GAP*2;}
   const spot=free({x,y},w,t,c);bar.style.left=spot.x-h.left+'px';bar.style.top=spot.y-h.top+'px';
   dots.forEach((d,i)=>{const p=ends[i];d.hidden=!p;if(p){d.style.left=p.x-h.left+'px';d.style.top=p.y-h.top+'px';}});
  },
  mark(p,kind){mark.hidden=!p;if(p){const h=host.getBoundingClientRect();mark.style.left=p.x-h.left+'px';mark.style.top=p.y-h.top+'px';mark.dataset.kind=kind||'';}},
  destroy(){bar.remove();mark.remove();for(const d of dots)d.remove();},
 };
}

const tidy=v=>String(Math.round(v*1000)/1000+0);
const parse=t=>{const s=t.trim().replace(',','.');return s===''||s==='-'||s==='+'?0:Number(s);};
export function buildBox(host,{changed,apply,cancel}){
 const root=el('form','edit-box'),row=el('div','edit-box-row'),hint=el('p','edit-box-hint'),extra=el('p','edit-box-note');root.hidden=true;root.setAttribute('aria-label','Exact values');quiet(root);root.append(row,hint,extra);host.append(root);
 let fields={},choice=null,kind=null,free=false;
 root.onsubmit=e=>{e.preventDefault();apply();};
 function read(){
  if(kind==='rotate')return {angle:parse(fields.angle.value),axis:choice.value};if(kind==='scale')return {factor:parse(fields.factor.value)};
  if(fields.along)return {along:parse(fields.along.value)};
  return {delta:{x:parse(fields.x.value),y:parse(fields.y.value),z:parse(fields.z.value)},...(choice?{end:Number(choice.value)}:{})};
 }
 const edited=()=>{for(const f of Object.values(fields))f.parentElement.classList.toggle('is-wrong',!Number.isFinite(parse(f.value)));if(!problem())changed(read());};
 const problem=()=>root.hidden||Object.values(fields).every(f=>Number.isFinite(parse(f.value)))?'':'Enter a number';
 function field(key,label,unit){const w=el('label'),i=el('input');i.type='text';i.inputMode='decimal';i.autocomplete='off';i.spellcheck=false;i.setAttribute('aria-label',label);i.title=label+' in '+unit;i.value='0';i.oninput=edited;i.onfocus=()=>{if(!free)i.select();};w.append(el('span','',label),i);row.append(w);fields[key]=i;}
 function pick(label,choices,value){choice=el('select');choice.setAttribute('aria-label',label);for(const [v,t] of choices){const o=el('option','',t);o.value=v;choice.append(o);}choice.value=String(value);choice.onchange=edited;row.append(choice);}
 function open(mode,{ends,note,axes,along=false,following=false}){
  kind=mode.kind;fields={};choice=null;row.replaceChildren();root.dataset.kind=kind;root.classList.toggle('is-following',following);
  if(kind==='scale')field('factor','Scale','times the size now');
  else if(kind==='rotate'){field('angle','Angle','degrees');pick('Turn about',axes.map(a=>[a,'about '+a]),mode.axis);}
  else if(along)field('along','Along pipe','mm');
  else{if(kind==='stretch'&&ends)pick('End to move',[['0','Start'],['1','End']],mode.end);for(const k of ['x','y','z'])field(k,'Δ'+k.toUpperCase(),'mm');}
  const keys=following?[['Shift','one axis'],['Ctrl','free'],['Esc','cancel']]:[['Tab','next'],['Enter',kind==='copy'?'copy':'apply'],['Esc','cancel']];hint.replaceChildren(...keys.flatMap(([k,t])=>[el('b','',k),' '+t+'  ']));
  if(!following){const ok=el('button','edit-apply',kind==='copy'?'Copy':'Apply');ok.type='submit';row.append(ok);}
  root.hidden=false;show(mode,note);
 }
 function show(mode,note){if(root.hidden)return;if(mode.kind==='scale')fields.factor.value=tidy(mode.factor);else if(mode.kind==='rotate'){fields.angle.value=tidy(mode.angle);choice.value=mode.axis;}else if(fields.along)fields.along.value=tidy(mode.along);else for(const k of ['x','y','z'])fields[k].value=tidy(mode.delta[k]);extra.textContent=note||'';extra.hidden=!note;}
 function at(x,y,c){const h=host.getBoundingClientRect(),w=root.offsetWidth,t=root.offsetHeight;root.style.left=clamp(x,c.left+EDGE,c.right-w-EDGE)-h.left+'px';root.style.top=clamp(y,c.top+EDGE,c.bottom-t-EDGE)-h.top+'px';}
 return {open,show,problem,contains:n=>root.contains(n),close(){if(root.hidden)return;const had=root.contains(document.activeElement);root.hidden=true;if(had)document.activeElement.blur();row.replaceChildren();},
  place(p,c){if(!root.hidden&&p&&c)at(p.x+26,p.y+30,c);},follow(p,c){at(p.x+22,p.y+24,c);},
  focus(){(fields.angle||fields.factor||fields.along||fields.x)?.focus();},
  type(key,text){const f=fields[key];if(!f)return;free=true;f.focus();free=false;f.value=text;f.setSelectionRange(text.length,text.length);edited();},
  destroy(){root.remove();}};
}
