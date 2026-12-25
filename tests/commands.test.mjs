// The one command list, the one place for keys, and the older macro names beside them.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {COMMANDS,MODES,UNCLEAR,command,commandOf,commandsFor,findCommand,shortName,wordHelp} from '../js/commands/index.js';
import {commands} from '../js/commands/index.js';
import {inField,onKey,typedKeys} from '../js/commands/keys.js';
import {best,fit} from '../js/ui/find-command.js';
import {COMMON_PALETTE} from '../js/ui/shared-palette-intents.js';
import {listMacroCommands} from '../macro/macro-engine.js';
import {MACRO_COMMAND_ALIASES} from '../macro/macro-utils.js';
const root=new URL('../',import.meta.url),read=f=>readFileSync(new URL(f,root),'utf8');
const files=dir=>readdirSync(new URL(dir+'/',root),{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(dir+'/'+e.name):/\.js$/.test(e.name)?[dir+'/'+e.name]:[]);

test('no id, name or short name is used twice',()=>{
 const words=COMMANDS.flatMap(c=>c.words);
 for(const [what,all] of [['id',COMMANDS.map(c=>c.id)],['word',words],['name',COMMANDS.map(c=>c.name)]])assert.deepEqual(all.filter((w,i)=>all.indexOf(w)!==i),[],what);
 assert.ok(words.every(w=>/^[A-Z][A-Z-]*$/.test(w)),'words are upper case letters');
 for(const w of Object.keys(UNCLEAR)){assert.ok(!words.includes(w),w+' is unclear, so no command owns it');assert.ok(UNCLEAR[w].every(command));}
});
test('the short names of the plan mean what the plan says',()=>{
 const plan={P:'pipe',VA:'valve',VG:'valve-gate',VB:'valve-ball',VC:'valve-check',FL:'flange',TE:'tee',EB:'elbow',RD:'reducer',SU:'support',EQ:'equipment',CT:'tray',BM:'beam',CM:'column',BC:'brace',L:'line',
  M:'move',CO:'copy',RO:'rotate',MI:'mirror',AR:'array',S:'stretch',TR:'trim',EX:'extend',BR:'break',J:'join',E:'delete',CH:'change',SW:'swap',MA:'match',SL:'whole-line',SS:'alike',IS:'isolate',SH:'show-all',ZE:'fit',PR:'details',DI:'distance',MTO:'mto',CK:'check'};
 for(const [w,id] of Object.entries(plan)){const c=command(id);assert.ok(c.words.includes(w),w);const mode=Object.keys(MODES).find(m=>c.runs[m]);assert.equal(findCommand(w.toLowerCase(),mode).command,c);}
});
test('a word that is unclear or belongs to another mode says so',()=>{
 assert.deepEqual(findCommand('t','model').choices.map(c=>c.id),['tee','trim']);assert.equal(wordHelp(findCommand('T','model')),'TE (Tee) or TR (Trim)? Type one of them.');
 assert.equal(wordHelp(findCommand('P','draw')),'Pipe works in Smart 2D Model. Alt+2 goes there.');assert.equal(wordHelp(findCommand('CH','draw')),'Change works in Smart 2D Model and 3D Edit. Alt+2 goes there.');
 assert.equal(findCommand('NOTHING','draw'),null);assert.equal(findCommand('','draw'),null);
});
test('every command starts something that exists',()=>{
 const page=read('index.html'),tools=new Set(COMMON_PALETTE.map(d=>d.id)),views=files('js').filter(f=>/three-edit/.test(f)).map(read).join('\n');
 for(const c of COMMANDS)for(const [mode,run] of Object.entries(c.runs)){
  assert.ok(mode in MODES);const [kind,arg]=[run.slice(0,run.indexOf(':')),run.slice(run.indexOf(':')+1)],at=c.id+' in '+mode;
  if(kind==='tool')assert.ok(tools.has(arg),at);
  else if(kind==='button')assert.ok(page.includes(`id="${arg}"`)||files('js').some(f=>read(f).includes(arg)),at);
  else if(kind==='place')assert.match(arg,/^(VALVE\/(GATE|BALL|SWING_CHECK)|ELBOW|REDUCER)$/,at);
  else if(kind==='steel')assert.match(arg,/^(BEAM|COLUMN|BRACE)$/,at);
  else if(kind==='bar')assert.match(arg,/^(change|match|swap)$/,at);
  else if(kind==='pick')assert.match(arg,/^(line|alike|all)$/,at);
  else if(kind==='word')assert.equal(mode,'draw',at);
  else{assert.equal(kind,'3d',at);assert.ok(arg.startsWith('common.')?tools.has(arg.slice(7)):arg.startsWith('3d.')&&views.length,at);}
 }
 for(const mode of Object.keys(MODES)){const rows=commandsFor(mode);assert.equal(new Set(rows.map(c=>c.runs[mode])).size,rows.length);assert.ok(rows.length>50,mode);}
 assert.equal(shortName(commandOf('tool:line','model')),'P','in the model the line tool draws pipe');assert.equal(shortName(commandOf('tool:line','draw')),'L');
});
test('the tips written in the page name the short names of the list',()=>{
 const page=read('index.html');let n=0;
 for(const d of COMMON_PALETTE){const tag=new RegExp(`<button[^>]*id="${d.elementId}"[^>]*>`).exec(page)?.[0],short=/title="[^"]*\(([A-Z]{1,3})\)"/.exec(tag||'')?.[1];if(!short)continue;n++;assert.ok(commandOf('tool:'+d.id,'draw').words.includes(short),d.id+' '+short);}
 assert.ok(n>10,String(n));
});
test('the list runs a command through what the page handed in',()=>{
 assert.equal(commands.mode(),null);assert.equal(commands.run('pipe'),false);
 const calls=[],off=commands.attach({mode:()=>'model',offered:run=>run!=='tool:trim',cancel:()=>calls.push('cancel'),tool:(a,c,m)=>{calls.push([a,c.id,m]);return true;},place:a=>{calls.push(a);return true;}});
 assert.equal(commands.run('pipe'),true);assert.equal(commands.run(command('valve-gate')),true);assert.equal(commands.run('layers'),false,'not in this mode');assert.equal(commands.offered(command('trim')),false);commands.cancel();
 assert.deepEqual(calls,[['line','pipe','model'],'VALVE/GATE','cancel']);off();assert.equal(commands.mode(),null);
});
test('the lists put the exact short name first',()=>{
 const rows=commandsFor('model').map(c=>({label:c.name,words:c.words,from:c.group,also:c.hint})),first=q=>best(rows,q)[0].label;
 for(const c of commandsFor('model'))assert.equal(first(c.words[1]||c.words[0]),c.name);
 assert.equal(first('valve'),'Valve');assert.deepEqual(best(rows,'valve').slice(0,4).map(r=>r.label),['Valve','Gate valve','Ball valve','Check valve']);assert.equal(fit(rows[0],'zzz'),0);
});

const page=()=>{const on={true:new Set(),false:new Set()};return {on,addEventListener:(t,f,c)=>on[Boolean(c)].add(f),removeEventListener:(t,f,c)=>on[Boolean(c)].delete(f)};};
const press=(win,key,more={})=>{let gone=false;const ev={key,code:'',target:{tagName:'BODY'},defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},stopPropagation(){},stopImmediatePropagation(){gone=true;},...more};for(const c of [true,false])for(const f of win.on[c])if(!gone)f(ev);return ev;};
const inPage=run=>{const old=[globalThis.window,globalThis.document],win=page(),doc={open:null,querySelector(q){return q===this.open?{}:null;}};globalThis.window=win;globalThis.document=doc;try{run(win,doc);}finally{[globalThis.window,globalThis.document]=old;}};
test('keys: first come first served, and who keeps the key ends the round',()=>inPage(win=>{
 const heard=[],late=onKey(()=>heard.push('late'),{late:true}),a=onKey(e=>{heard.push('a');if(e.key==='k')e.stopImmediatePropagation();}),b=onKey(()=>heard.push('b'));
 assert.deepEqual([win.on.true.size,win.on.false.size],[1,1],'one listener each, for any number of owners');
 press(win,'j');assert.deepEqual(heard.splice(0),['a','b','late']);press(win,'k');assert.deepEqual(heard.splice(0),['a']);
 a();press(win,'k');assert.deepEqual(heard.splice(0),['b','late']);b();late();press(win,'k');assert.deepEqual(heard,[]);assert.deepEqual([win.on.true.size,win.on.false.size],[0,0]);
}));
test('keys: an owner that signs off during a round is not asked any more',()=>inPage(win=>{
 const heard=[];let b=null;const a=onKey(()=>{heard.push('a');b();});b=onKey(()=>heard.push('b'));press(win,'j');assert.deepEqual(heard,['a']);a();
}));
test('keys: letters start a command, numbers belong to the running tool',()=>inPage((win,doc)=>{
 let mode='model',running=false;const log=[],off=typedKeys({mode:()=>mode,running:()=>running,type:t=>log.push('type '+t),run:id=>log.push('run '+id),goTo:m=>log.push('go '+m)}),said=(k,more)=>{const e=press(win,k,more);return [log.splice(0).join(),e.defaultPrevented];};
 assert.deepEqual(said('v'),['type v',true]);assert.deepEqual(said('X'),['type X',true]);assert.deepEqual(said('é'),['type é',true]);assert.deepEqual(said('/'),['type ',true]);assert.deepEqual(said('5'),['',false],'no tool waits for a number');
 running=true;assert.deepEqual(said('5'),['type 5',true]);assert.deepEqual(said('@'),['type @',true]);for(const k of ['x','Y','z','+','-'])assert.deepEqual(said(k),['',false],k+' locks a direction or changes the size');assert.deepEqual(said('v'),['type v',true]);
 mode='draw';assert.deepEqual(said('x'),['type x',true]);assert.deepEqual(said('-'),['type -',true]);assert.deepEqual(said('F8'),['',false],'the drawing has its own F keys');
 mode='model';assert.deepEqual(said('F8'),['run ortho',true]);assert.deepEqual(said('3',{altKey:true,code:'Digit3'}),['go edit',true]);assert.deepEqual(said('v',{ctrlKey:true}),['',false]);assert.deepEqual(said('Enter'),['',false]);
 assert.deepEqual(said('v',{target:{tagName:'INPUT',type:'text'}}),['',false]);assert.deepEqual(said('v',{target:{tagName:'SELECT'}}),['',false]);assert.deepEqual(said('v',{target:{tagName:'INPUT',type:'checkbox'}}),['type v',true]);assert.deepEqual(said('v',{isComposing:true}),['',false]);
 doc.open='dialog:modal';assert.deepEqual(said('v'),['',false]);assert.deepEqual(said('3',{altKey:true,code:'Digit3'}),['',false]);doc.open='.hifi-menu:popover-open';assert.deepEqual(said('v'),['',false]);doc.open=null;
 const owner=onKey(e=>{if(e.key==='v')e.preventDefault();});assert.deepEqual(said('v'),['',true],'an owner that used the key comes first');owner();
 mode=null;assert.deepEqual(said('v'),['',false]);off();mode='model';assert.deepEqual(said('v'),['',false]);assert.ok(inField({isContentEditable:true}));
}));

// Lower a number when a listener moves to onKey. Never raise one and never add a file.
const LISTENERS={'js/commands/keys.js':1,'js/tabs/design-canvas.js':2,'js/ui/cad/cad-context-menu.js':1,'js/ui/cad/three-edit-workspace.js':1,'js/renderer/cad-viewport-controls.js':1,
 ...Object.fromEntries(['annotate','break-join','draft','grip','hover','insert','marquee','modify','routing-modify','transform'].map(n=>[`js/renderer/cad-${n}-controller.js`,1]))};
test('no new place listens for the keys of the whole page',()=>{
 const now={};for(const f of ['js','hud','core','macro','editor'].flatMap(files)){const n=[...read(f).matchAll(/\b(?:window|document|globalThis|doc|win|ownerDocument|body)\??\.(?:addEventListener\??\.?\(\s*['"]key(?:down|press|up)['"]|onkey(?:down|press|up)\s*=)/g)].length;if(n)now[f]=n;}
 for(const [f,n] of Object.entries(now))assert.ok(n<=(LISTENERS[f]||0),`${f} listens ${n} times; sign in with onKey() of js/commands/keys.js instead`);
});

const MACROS=`? A AA AB ALIGN AR ARC AREA ARRAY AT ATTACH_SUPPORT AUTO_BEND AUTO_TEE AUTOBEND AUTOTEE BH BLOCK BOM BR BREAK BREAK_PIPE C CAD_NEW CH CHA CHAMFER CI CIRCLE CLEAR CLEAR_ROUTE CLS CO COPY
 COPY_ENT CP CSV CURRENT_ROUTE CUT D DA DEL DELETE DI DIM_ALIGNED DIM_LINEAR DIM_RADIUS DIMALIGNED DIMLIN DIMLINEAR DIMRAD DIMRADIUS DIST DL DR EL ELBOW ELLIPSE END ENGINEERING_DIM_ALIGNED
 ENGINEERING_DIM_LINEAR ERASE EX EXPLODE EXPORT_DXF EXPORTCSV EXPORTJSON EXTEND F FILLET FIT FL FLANGE FLANGE_PAIR FLANGEPAIR H HATCH HELP INSERT INSPECT J JOIN L LA LABEL LAYCUR LAYER_NEW
 LAYER_SET LAYER_USE LAYERS LAYISO LAYOFF LAYON LE LEADER LINE LIST M MA MATCHPROP MEASURE MI MIRROR MOVE MOVE_BRANCH MOVEBRANCH MT MTEXT O OCR OCR_CONVERT OCRCONVERT OCRNATIVE OF OFFSET
 ORIGIN PG PIPE PIPE_ATTACHMENT PIPE_BREAK PIPE_SUPPORT PIPEATTACHMENT PIPESUPPORT PL PLINE POL POLYGON POLYLINE PROPAGATE_PIPE_SPEC PROPAGATEPIPESPEC QL RAY REC RECT RECTANG RECTANGLE REDO
 REDUCER REPLACE_FITTING REPLACEFITTING RO ROTATE ROUTE ROUTE_DERIVED ROUTE_INFO ROUTES RUN SC SCALE SCALE_ENT SCHEDULE SECTIONCSV SECTIONJSON SECTIONPROPS SELALL SELECTALL SET_DRY_MASS SPL
 SPLINE SPLINE_GUIDE ST START STRETCH SUPPORT SUPPORT_ATTACH SUPPORT_RESTRAINT SUPPORTRESTRAINT TEE TEE_BRANCH TEEBRANCH TR TRIM UNDO USE_ROUTE VALIDATE VALVE X XLINE ZE`.split(/\s+/);
const SHORT={L:'LINE',PL:'POLYLINE',SPL:'SPLINE',REC:'RECTANGLE',RECTANG:'RECTANGLE',PG:'POLYGON',POL:'POLYGON',C:'CIRCLE',CI:'CIRCLE',A:'ARC',EL:'ELLIPSE',M:'MOVE',CO:'COPY',CP:'COPY',AR:'ARRAY',ST:'STRETCH',RO:'ROTATE',SC:'SCALE',MI:'MIRROR',BR:'BREAK',J:'JOIN',X:'EXPLODE',MA:'MATCHPROP',DI:'DIST',MEASURE:'DIST',AA:'AREA',TR:'TRIM',EX:'EXTEND',O:'OFFSET',OF:'OFFSET',F:'FILLET',FL:'FILLET',CH:'CHAMFER',CHA:'CHAMFER',D:'DELETE',ERASE:'DELETE',DEL:'DELETE',AB:'AUTO_BEND',AT:'AUTO_TEE',OCR:'OCR_CONVERT',OCRNATIVE:'OCR_CONVERT',OCRCONVERT:'OCR_CONVERT',DL:'DIM_LINEAR',DIMLIN:'DIM_LINEAR',DIMLINEAR:'DIM_LINEAR',DA:'DIM_ALIGNED',DIMALIGNED:'DIM_ALIGNED',DR:'DIM_RADIUS',DIMRAD:'DIM_RADIUS',DIMRADIUS:'DIM_RADIUS',MT:'MTEXT',LE:'LEADER',QL:'LEADER',H:'HATCH',BH:'HATCH',ZE:'FIT',CLS:'CLEAR','?':'HELP',SELECTALL:'SELALL',LAYERS:'LA',PIPEATTACHMENT:'PIPE_ATTACHMENT',PIPESUPPORT:'PIPE_SUPPORT',TEEBRANCH:'TEE_BRANCH',MOVEBRANCH:'MOVE_BRANCH',SUPPORTRESTRAINT:'SUPPORT_RESTRAINT',REPLACEFITTING:'REPLACE_FITTING',PROPAGATEPIPESPEC:'PROPAGATE_PIPE_SPEC'};
test('saved macros keep every name and short name they were written with',()=>{
 const now=new Set(listMacroCommands());assert.deepEqual(MACROS.filter(n=>!now.has(n)),[]);
 for(const [short,full] of Object.entries(SHORT)){assert.equal(MACRO_COMMAND_ALIASES[short],full,short);assert.ok(now.has(full)&&now.has(short),short);}
});
