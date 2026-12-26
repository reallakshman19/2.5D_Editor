import {teePipeBasis} from '../../core/engineering/production-tee.js';
import {createRecordFinder, dnText} from '../../core/engineering/part-change-records.js';
import {sceneXYZ} from '../../core/engineering/scene-axes.js';
import {routeLineNumber} from '../../core/engineering/line-number.js';
import {branchPointerRegion, isBranchPlanView, portSnapPixels} from '../renderer/engineering-port-pick.js';
import {openStrip} from './strip.js';

const ends = ['Run 1 and tee owner','Opposed run 2','Perpendicular branch'];
const mm = n => Number(n.toFixed(2)) + ' mm';
const vectors = axis => {
  const trial = Math.abs(axis.z) < 0.99 ? {x:0,y:0,z:1} : {x:1,y:0,z:0};
  const cross = (a,b) => ({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
  const normal = cross(axis,trial), norm = Math.hypot(normal.x,normal.y,normal.z);
  const first = {x:normal.x/norm,y:normal.y/norm,z:normal.z/norm};
  const second = cross(first,axis);
  const reverse = v => ({x:-v.x,y:-v.y,z:-v.z});
  return [first,reverse(first),second,reverse(second)];
};

export function resolveTeeRunPick(model, hit) {
  const pipe = teePipeBasis(model, hit);
  const {a,b,axis,length} = pipe, {station} = hit;
  if (!Number.isFinite(station) || station < -1e-6 || station > length+1e-6) throw Error('Pick a station on the current pipe span.');
  const point = {x:a.x+axis.x*station, y:a.y+axis.y*station, z:a.z+axis.z*station};
  const vertical = Math.hypot(axis.x,axis.y) < 1e-6;
  const elevation = vertical ? mm(Math.min(a.z,b.z))+' to '+mm(Math.max(a.z,b.z)) : mm(point.z);
  const line = (routeLineNumber(pipe.route)||hit.routeId)+' / '+hit.segmentId;
  return {...hit,pipe,point,length,vertical,line,end:station<=length/2?'from':'to',directions:vectors(axis),label:line+' · EL '+elevation};
}

export function openProductionTeeTool({host,hud,renderer,getEngine,query,resolver,status,initialRun=null}) {
  const engine = getEngine(), model = () => engine.getState().model;
  if (!isBranchPlanView(renderer)) renderer.setView('plan');
  const T = renderer.getThree(), overlay = new T.Group();
  renderer.addOverlayGroup(overlay);
  const strip = openStrip({host,name:'Insert automatic tee',image:'tee',close:() => hud().cancel(),changed});
  strip.root.dataset.tool = 'production-tee';
  let rev = engine.getModelRevision(), closed = false, busy = false, applying = false, ticket = 0;
  let mode = 'INTERIOR', choices = [], choice = '', picked = [], plan = null, alternative = [];
  const input = {station:'',length:'',size:'',schedule:'',line:'',direction:'0',record:''};
  const finder = createRecordFinder(resolver());
  const ready = finder.prepare(['TEE']).then(() => null,error => error);

  function clearOverlay() {
    while (overlay.children.length) {
      const line = overlay.children[0];
      overlay.remove(line);
      line.geometry.dispose();
      line.material.dispose();
    }
    renderer.invalidatePresentation();
  }
  function draw(c) {
    clearOverlay();
    const paths = [[c.faces[0],c.faces[1]],[c.center,c.faces[2]]];
    if (c.branchEnd) paths.push([c.faces[2],c.branchEnd]);
    for (const path of paths) {
      const line = new T.Line(new T.BufferGeometry().setFromPoints(path.map(p => new T.Vector3(...sceneXYZ(p.x,p.y,p.z)))),
        new T.LineBasicMaterial({color:0x24cdda,depthTest:false}));
      line.renderOrder = 999;
      overlay.add(line);
    }
    renderer.invalidatePresentation();
  }
  const mark = p => p ? renderer.setSnapGlyph({mode:'END',point:p}) : renderer.clearSnapGlyph();
  function reset(message) {
    ticket++;
    choices = []; choice = ''; picked = []; plan = null; alternative = []; input.record = '';
    busy = false;
    mark(null);
    clearOverlay();
    show(message);
  }
  function changed(key,value) {
    if (key === 'mode') {mode = value;reset();return;}
    if (key === 'candidate') {
      choice = value;
      mark(choices.find((_,i) => String(i)===choice)?.point);
      return;
    }
    if (key !== 'record') {alternative=[];input.record='';}
    input[key] = String(value);
  }
  const field = (key,label,number=false) => ({key,label,number,keep:true,value:input[key],
    input:value => {input[key]=value;if(alternative.length){alternative=[];input.record='';show();}}});
  const heading = {key:'mode',name:'Tee placement',value:mode,options:[['INTERIOR','Split a span and draw a branch'],['CORNER','Trim three picked pipe ends']]};
  function show(message,tone='') {
    if (closed) return;
    const fields = [{...heading,value:mode}], buttons = [];
    if (choices.length) {
      fields.push({key:'candidate',name:'Pipe and elevation',value:choice,options:[['','Choose a pipe'],...choices.map((item,i) => [String(i),item.label])]});
      buttons.push({label:'Use this pipe',run:() => {if (choice!=='') choose(choices[Number(choice)]);}});
    }
    if (mode==='INTERIOR' && picked.length) {
      fields.push(field('station','Station from pipe start (mm)',true),field('length','New pipe length from weld face (mm)',true),
        field('size','Branch DN',true),field('schedule','Branch schedule'),field('line','New line number'),
        {key:'direction',name:'Branch direction',value:input.direction,
          options:picked[0].directions.map((v,i) => [String(i),['X','Y','Z'].map((axis,j) => axis+' '+Number(Object.values(v)[j].toFixed(3))).join(' / ')])});
    }
    if (alternative.length) fields.push({key:'record',name:'Exact tee record',value:input.record,
      options:[['','Choose an exact catalogue row'],...alternative.map(row => [row.id,row.id+' · '+row.standard+' · '+row.length+' mm'])]});
    const selected = picked.length === (mode==='INTERIOR'?1:3);
    if (selected) buttons.push({label:'Preview tee and branch',run:() => void preview()});
    if (picked.length||choices.length) buttons.push({label:'Pick again',run:() => reset()});
    strip.fields(fields);
    strip.ways(buttons);
    const next = mode==='INTERIOR' ? 'Pick a straight pipe span in plan.' : 'Pick the end for '+ends[picked.length]+'.';
    const names = picked.map(p => p.label).join(' · ');
    strip.say(message || (choices.length?'Choose the intended line and elevation.':selected?names:names?names+'. '+next:next),tone);
  }
  function choose(item) {
    if (!item) return;
    if (picked.some(p => p.routeId===item.routeId && p.segmentId===item.segmentId)) {
      show('This span has already been selected. Pick a different leg.','problem');return;
    }
    choices=[];choice='';picked.push(item);
    if (mode==='INTERIOR') {
      if (!input.length) input.length='1000';
      Object.assign(input,{station:item.vertical?'':String(item.station),size:dnText(item.pipe.values.size),
        schedule:String(item.pipe.values.schedule),direction:'0'});
    }
    mark(item.point);
    show(mode==='INTERIOR'&&item.vertical?'Enter an exact station from the start of the vertical pipe.':'');
  }
  async function pick(event,phase) {
    if (phase!=='click' || closed || busy || plan || choices.length || picked.length===(mode==='INTERIOR'?1:3)) return;
    const region=branchPointerRegion(event,renderer,host), snapshot=model(), current=++ticket;
    if (!region) return;
    busy=true;
    try {
      const result=await query(region.point,{mode:'plan',tolerance:region.tolerance,limit:20});
      if (closed || current!==ticket || model()!==snapshot) return;
      if (!result) return show('Pipe index is unavailable. Try the pick again.','problem');
      if (result.total>result.hits.length) return show('Zoom in to identify the intended pipe.','ask');
      const items=[], failures=new Set();
      for (const hit of result.hits) {
        if (region.distance(hit.point)>portSnapPixels) continue;
        try {
          const item=resolveTeeRunPick(snapshot,hit);
          if (mode==='INTERIOR') items.push(item);
          else for (const end of item.vertical ? ['from','to'] : [item.end]) {
            const point=end==='from'?item.pipe.a:item.pipe.b;
            items.push({...item,point,end,label:item.line+' · EL '+mm(point.z)+' · '+end});
          }
        } catch (error) {failures.add(error.message);}
      }
      if (items.length===1) choose(items[0]);
      else if (items.length) {choices=items;choice='';show();}
      else show([...failures].join('. ')||'No straight pipe at this point.','problem');
    } finally {if (current===ticket) busy=false;}
  }
  async function preview() {
    if (closed||busy) return;
    const current=++ticket, snapshot=model();
    busy=true;strip.say('Checking takeout, weld fit and nearby pipe envelopes…');
    try {
      const failure=await ready;if (failure) throw failure;
      if (closed||current!==ticket||snapshot!==model()) return;
      const [run,,end]=picked, size=dnText(run.pipe.values.size), schedule=run.pipe.values.schedule;
      const branchSize=mode==='INTERIOR'?dnText(input.size):dnText(end.pipe.values.size);
      const branchSchedule=mode==='INTERIOR'?input.schedule.trim():end.pipe.values.schedule;
      const want={size,branchSize,schedule,branchSchedule,endType:'BW',subtype:size===branchSize?'EQUAL':'REDUCING'};
      const found=finder.find('TEE',want);
      const raw=finder.byId('TEE',input.record)||found.row;
      if (!raw) {
        if (/^\d+ records in/.test(found.reason)) alternative=found.near;
        throw Error('DN '+size+' × '+branchSize+' tee: '+found.reason);
      }
      const teeRow=finder.mate(raw,want);
      const refs=picked.map(({routeId,segmentId,end}) => ({routeId,segmentId,end}));
      const branchRows=mode==='INTERIOR'?finder.exactPipeRows(branchSize,branchSchedule):[];
      if (mode==='INTERIOR'&&branchRows.length!==1) throw Error('The new branch needs one exact DN '+branchSize+' schedule '+branchSchedule+' source pipe');
      const command=mode==='CORNER'?{teeRow,corner:refs}:{teeRow,host:{...refs[0],stationMm:Number(input.station.replace(',','.'))},
        branchRow:branchRows[0],newPipe:{lengthMm:Number(input.length.replace(',','.')),
          direction:run.directions[Number(input.direction)],lineNumber:input.line.trim()}};
      plan=await engine.previewProductionTee(command);
      if (closed||current!==ticket||snapshot!==model()) return;
      const c=plan.change;
      draw(c);mark(c.center);strip.fields([]);
      strip.say([c.catalogue.id+' · Takeout '+c.trims.map(mm).join(' / ')+
        ' · '+c.anchors.length+' hosted attachments retained · '+c.lines.map(item=>item.line).join(', ')+
        ' · '+c.fit.length+' matching weld ends.',...plan.warnings].join(' '));
      strip.ways([{label:'Apply tee and branch',run:() => void apply()},{label:'Cancel preview',run:() => {plan=null;clearOverlay();show();}}]);
    } catch (error) {if (!closed&&current===ticket) show(error.message,'problem');}
    finally {if (current===ticket) busy=false;}
  }
  async function apply() {
    if (!plan||busy) return;
    const prepared=plan;
    busy=applying=true;
    try {
      const receipt=await engine.applyBranchConnection(prepared,{isCurrent:() => !closed&&prepared===plan});
      if (!closed&&receipt) {
        status('Tee and branch applied · revision '+receipt.revision,'ok');
        reset('Tee and branch applied. Pick the next run.');
      }
    } catch (error) {if (!closed) reset(error.message);}
    finally {applying=busy=false;}
  }
  const unsubscribe=engine.subscribe(() => {
    const current=engine.getModelRevision();
    if (rev===current) return;
    rev=current;
    if (!applying) reset('Model changed. Pick the pipe again.');
  });
  if (initialRun) choose(initialRun);
  else show();
  hud().showPathMode({tool:'production-tee',pointer:(event,phase) => void pick(event,phase),closed() {
    closed=true;ticket++;unsubscribe();mark(null);clearOverlay();renderer.removeOverlayGroup(overlay);strip.destroy();
  }});
}
