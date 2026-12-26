// Every command once: the command line, Find, the names on the buttons and the list of 3D Edit all read this file.
// One row: id, words (the full name first, then the short ones), name, what it does, and what runs it in 2D Draw (draw),
// in Smart 2D Model (model) and in 3D Edit (edit). A mode that is left out doesn't have the command.
//   tool:x    a tool of the left rail        place:X/TYPE  a fitting on the pipe      steel:X   a steel member
//   button:x  the button with that id        pick:x        change what is picked      bar:x     Change, Match or Swap
//   word:X    a word of the drawing's own command line     3d:x    a command of 3D Edit
// A short name has one meaning everywhere. Macros keep their own older names, see macro/macro-utils.js.
const all=x=>({draw:'tool:'+x,model:'tool:'+x,edit:'3d:common.'+x}),rail=x=>({draw:'tool:'+x,model:'tool:'+x}),button=(id,...modes)=>Object.fromEntries((modes.length?modes:['draw','model','edit']).map(m=>[m,'button:'+id])),model=x=>({model:x}),pair=x=>({model:x,edit:x});
const GROUPS=[
 ['Piping',[
  ['pipe','PIPE P','Pipe','From point to point, with its size and class',model('tool:line')],
  ['valve','VALVE VA V','Valve','On a pipe, with its flanges and gaskets',all('valve')],
  ['valve-gate','VALVE-GATE VG','Gate valve','On a pipe, with its flanges and gaskets',model('place:VALVE/GATE')],
  ['valve-ball','VALVE-BALL VB','Ball valve','On a pipe, with its flanges and gaskets',model('place:VALVE/BALL')],
  ['valve-check','VALVE-CHECK VC','Check valve','On a pipe, with its flanges and gaskets',model('place:VALVE/SWING_CHECK')],
  ['flange','FLANGE FL','Flange','A pair with its gasket, or one at an open end',all('flange')],
  ['tee','TEE TE','Tee','Breaks the pipe and gives it a branch',all('tee')],
  ['elbow','ELBOW EB','Elbow','At a corner that has none',model('place:ELBOW')],
  ['reducer','REDUCER RD','Reducer','To a smaller size',model('tool:reducer')],
  ['olet','OLET','OLET','Choose a catalogue outlet and author its radial position',model('tool:olet')],
  ['connect-branch','CONNECTBRANCH','Connect branch','Snap to an authored outlet and review the proposed pipe connection',model('tool:connect-branch')],
  ['support','SUPPORT SU','Support','On a pipe',all('support')],
  ['equipment','EQUIPMENT EQ','Equipment','Vessels and nozzles',model('button:hifi-btn-equipment-3d')],
  ['tray','TRAY CT','Cable tray','From point to point, in a generic size',model('button:hifi-tool-tray')],
  ['auto-bend','AUTOBEND AB','Auto bend','Makes corners into bends',all('auto-bend')],
  ['auto-tee','AUTOTEE AT','Auto tee','Makes crossings into tees',all('auto-tee')]]],
 ['Steel',[
  ['beam','BEAM BM','Beam','From point to point, with a section of the catalogue',model('steel:BEAM')],
  ['column','COLUMN CM','Column','Upright, from one point',model('steel:COLUMN')],
  ['brace','BRACE BC','Brace','From point to point, across a bay',model('steel:BRACE')],
  ['steel','STEEL PROFILE','Steel','Any member with a section of the catalogue',model('button:hifi-tool-profile')]]],
 ['Rooms and objects',[
  ['wall','WALL WA','Wall','From point to point',model('button:hifi-tool-wall')],
  ['slab','SLAB','Slab','A floor or another flat plate',model('button:hifi-tool-slab')],
  ['opening','OPENING OP','Opening','A door, window or hole in a wall',model('button:hifi-tool-opening')],
  ['extrude','EXTRUDE','Extrude','An outline with a height',model('button:hifi-tool-extrude')],
  ['object','OBJECT OB','Object','Places a GLB file',model('button:hifi-tool-object')],
  ['material','MATERIAL','Material','For the picked parts',model('button:hifi-tool-material')]]],
 ['Lines and shapes',[
  ['line','LINE L','Line','From point to point',all('line')],
  ['polyline','POLYLINE PL PLINE','Polyline','One line through many points',all('polyline')],
  ['rectangle','RECTANGLE REC RECT RECTANG','Rectangle','From corner to corner',all('rectangle')],
  ['circle','CIRCLE C CI','Circle','Centre and radius',all('circle')],
  ['arc','ARC A','Arc','Centre, start and end',all('arc')],
  ['polygon','POLYGON PG POL','Polygon','With equal sides',all('polygon')],
  ['ellipse','ELLIPSE EL','Ellipse','Centre and two axes',all('ellipse')],
  ['spline','SPLINE SP SPL','Spline','A smooth line through points',all('spline')],
  ['block','BLOCK BL','Block','Places a symbol of the drawing',{draw:'tool:block',edit:'3d:common.block'}]]],
 ['Change',[
  ['change','CHANGE CH','Change','Size, class, schedule or section, with a list of before and after',pair('bar:change')],
  ['match','MATCH MA MATCHPROP','Match','Copies the values of another part',{draw:'tool:matchprop',...pair('bar:match')}],
  ['swap','SWAP SW','Swap','Another type at the same place, gate to ball',pair('bar:swap')],
  ['move','MOVE M','Move','By a distance or from point to point',{...rail('move'),edit:'3d:3d.move'}],
  ['copy','COPY CO CP','Copy','By a distance or from point to point',{...rail('copy'),edit:'3d:3d.copy'}],
  ['rotate','ROTATE RO ROT R','Rotate','About a point',{...rail('rotate'),edit:'3d:3d.rotate'}],
  ['stretch','STRETCH S ST','Stretch','Moves one end',all('stretch')],
  ['mirror','MIRROR MI','Mirror','About a line',all('mirror')],
  ['array','ARRAY AR','Array','In rows or around a point',all('array')],
  ['trim','TRIM TR','Trim','Cuts at another line',all('trim')],
  ['extend','EXTEND EX','Extend','Up to another line',all('extend')],
  ['offset','OFFSET O OF','Offset','A copy at a distance',all('offset')],
  ['break','BREAK BR B','Break','Into two parts',all('break')],
  ['join','JOIN J','Join','Two parts into one',all('join')],
  ['fillet','FILLET F','Fillet','Rounds a corner',all('fillet')],
  ['chamfer','CHAMFER CHA','Chamfer','Cuts a corner',all('chamfer')],
  ['scale','SCALE SC','Scale','By a factor',all('scale')],
  ['explode','EXPLODE X','Explode','A block or polyline into its parts',all('explode')],
  ['delete','DELETE E D DEL ERASE','Delete','What is picked',{...rail('delete'),edit:'3d:3d.delete'}]]],
 ['Notes and sizes',[
  ['mtext','TEXT MT MTEXT','Text','A note in the drawing',all('mtext')],
  ['leader','LEADER LE QL','Leader','A note with an arrow',all('leader')],
  ['dim-linear','DIMLINEAR DL DIMLIN','Linear dimension','Along X or Y',all('dim-linear')],
  ['dim-aligned','DIMALIGNED DA','Aligned dimension','Along the line',all('dim-aligned')],
  ['dim-radius','DIMRADIUS DR DIMRAD','Radius dimension','Of a circle or arc',all('dim-radius')],
  ['hatch','HATCH H BH','Hatch','Fills a closed outline',all('hatch')],
  ['ocr','OCR OCRNATIVE OCRCONVERT','Read text from lines','Makes drawn letters into real text',{draw:'tool:ocr',edit:'3d:common.ocr'}]]],
 ['Pick and see',[
  ['whole-line','SELECTLINE SL','Select the whole line','Everything of the line that is picked',pair('pick:line')],
  ['alike','SELECTSIMILAR SS','Select all alike','The same type and size as the picked part',{draw:'word:SELECTSIMILAR',...pair('pick:alike')}],
  ['select-all','SELECTALL SELALL','Select everything','',{draw:'word:SELALL',...pair('pick:all')}],
  ['fit','FIT ZE','Fit','Shows everything',{draw:'word:FIT',model:'button:hifi-btn-fit-main',edit:'3d:3d.fit'}],
  ['details','DETAILS PR PROPERTIES','Details','The values of the picked part',{...button('hifi-inspector-toggle','draw','model'),edit:'3d:3d.inspector'}],
  ['isolate','ISOLATE IS','Isolate','Shows only the picked line',{draw:'word:LAYISO',edit:'3d:3d.isolate-branch'}],
  ['show-all','SHOWALL SH','Show all','Ends Isolate',{draw:'word:LAYON',edit:'3d:3d.show-all'}],
  ['layers','LAYERS LA','Layers','Shown, locked and current',{draw:'word:LAYERS'}],
  ['distance','DISTANCE DI DIST MEASURE','Distance','Between two points',all('dist')],
  ['area','AREA AA','Area','Of an outline',all('area')]]],
 ['Drawing aids',[
  ['snap','OSNAP','Object snap','On or off (F3)',{draw:'word:OSNAP',model:'button:hifi-snap-mode'}],
  ['ortho','ORTHO','Ortho','Right angles only (F8)',{draw:'word:ORTHO',model:'button:hifi-ortho-mode'}],
  ['grid','GRID SNAP','Grid','In steps (F9)',{draw:'word:GRID',model:'button:hifi-grid-mode'}],
  ['polar','POLAR','Angle guide','Every 45° (F10)',{draw:'word:POLAR',model:'button:hifi-polar-mode'}]]],
 ['Check and lists',[
  ['check','CHECK CK','Check','Warnings, contacts and analysis',button('hifi-menu-check-button')],
  ['mto','MTO','Material take-off','Counts, lengths and weights',button('hifi-btn-engineering-inventory','model','edit')],
  ['changes','CHANGES','Change record','Every change with its date',button('hifi-btn-change-record','model','edit')],
  ['catalogue','CATALOGUE CAT','Catalogue','Parts by type, size and class',{...button('hifi-btn-masterdb','draw','model'),edit:'3d:3d.catalogue'}]]],
 ['File and history',[
  ['undo','UNDO U','Undo','One step back',{...button('hifi-btn-undo'),edit:'3d:3d.undo'}],
  ['redo','REDO','Redo','One step forward again',{...button('hifi-btn-redo'),edit:'3d:3d.redo'}],
  ['save','SAVE','Save','The open drawing or project',button('hifi-btn-save')]]],
];
export const MODES=Object.freeze({draw:'2D Draw',model:'Smart 2D Model',edit:'3D Edit'});
export const COMMANDS=Object.freeze(GROUPS.flatMap(([group,rows])=>rows.map(([id,words,name,hint,runs])=>Object.freeze({id,group,name,hint,words:Object.freeze(words.split(' ')),runs:Object.freeze(runs)}))));
/** Letters that people use for more than one thing. They name the choices instead of guessing. */
export const UNCLEAR=Object.freeze({T:['tee','trim']});
const byId=new Map(COMMANDS.map(c=>[c.id,c])),byWord=new Map(COMMANDS.flatMap(c=>c.words.map(w=>[w,c])));
export const command=id=>byId.get(id)||null;
/** The short name that is shown: the first one after the full name. */
export const shortName=c=>c?.words[1]&&c.words[1].length<c.words[0].length?c.words[1]:'';
/** What a word means in a mode: {command}, {choices} when it is unclear, {elsewhere} when another mode has it, or null. */
export function findCommand(word,mode){
 const w=String(word||'').trim().toUpperCase(),unclear=UNCLEAR[w]?.map(command).filter(c=>c.runs[mode]);
 if(unclear)return unclear.length>1?{choices:unclear}:unclear.length?{command:unclear[0]}:null;
 const c=byWord.get(w);return !c?null:c.runs[mode]?{command:c}:{elsewhere:c};
}
/** The commands of a mode, for the lists. In Smart 2D Model the line tool draws pipe, so it is shown once. */
export function commandsFor(mode){const seen=new Set();return COMMANDS.filter(c=>{const run=c.runs[mode];return run&&!seen.has(run)&&seen.add(run);});}
/** The command that a rail tool or a button belongs to. */
export const commandOf=(run,mode)=>COMMANDS.find(c=>c.runs[mode]===run)||null;
/** What to tell someone about a word that can't run as it is. */
export function wordHelp(found){
 if(found.choices)return found.choices.map(c=>shortName(c)+' ('+c.name+')').join(' or ')+'? Type one of them.';
 const at=Object.keys(MODES).filter(m=>found.elsewhere.runs[m]);
 return found.elsewhere.name+' works in '+at.map(m=>MODES[m]).join(' and ')+'. Alt+'+(Object.keys(MODES).indexOf(at[0])+1)+' goes there.';
}
