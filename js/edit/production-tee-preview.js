import {createRecordFinder,dnText} from '../../core/engineering/part-change-records.js';
import {openStrip} from './strip.js';

const ends=['Run 1 and tee owner','Opposed run 2','Perpendicular branch'];
const mm=n=>Number(n.toFixed(2))+' mm';
const parse=value=>Number(value.replace(',','.'));

export function mountProductionTeePreview({host,resolver,close,preview:prepare,apply:commit,draw,clear,mark,
 confirmOwner=false,inFlow=false,onApplied=()=>{}}){
  const strip=openStrip({host,name:'Insert automatic tee',image:'tee',close,changed,inFlow});
  strip.root.dataset.tool='production-tee';
  let closed=false,busy=false,ticket=0;
  let mode='INTERIOR',choices=[],choice='',picked=[],plan=null,alternative=[];
  const input={station:'',length:'',size:'',schedule:'',line:'',direction:'0',record:''};
  const finder=createRecordFinder(resolver());
  const ready=finder.prepare(['TEE']).then(()=>null,error=>error);
  const required=()=>mode==='INTERIOR'?1:3;

  function reset(message){
    ticket++;choices=[];choice='';picked=[];plan=null;alternative=[];input.record='';
    busy=false;mark(null);clear();show(message);
  }
  function changed(key,value){
    if(key==='mode'){mode=value;reset();return;}
    if(key==='candidate'){choice=value;mark(choice===''?null:choices[Number(choice)]?.point);return;}
    if(key!=='record'){alternative=[];input.record='';}
    input[key]=String(value);
  }
  const field=(key,label,number=false)=>({key,label,number,keep:true,value:input[key],
    input:value=>{input[key]=value;if(alternative.length){alternative=[];input.record='';show();}}});
  function show(message,tone=''){
    if(closed)return;
    const fields=[{key:'mode',name:'Tee placement',value:mode,options:[
      ['INTERIOR','Split a span and draw a branch'],['CORNER','Trim three picked pipe ends']]}],buttons=[];
    if(choices.length){
      fields.push({key:'candidate',name:confirmOwner?'Run owner and elevation':'Pipe and elevation',value:choice,
        options:[['',confirmOwner?'Choose the intended pipe':'Choose a pipe'],...choices.map((item,i)=>[String(i),item.label])]});
      buttons.push({label:'Use this pipe',run:()=>{if(choice!=='')choose(choices[Number(choice)]);}});
    }
    if(mode==='INTERIOR'&&picked.length){
      fields.push(field('station','Station from pipe start (mm)',true),field('length','New pipe length from weld face (mm)',true),
        field('size','Branch DN',true),field('schedule','Branch schedule'),field('line','New line number'),
        {key:'direction',name:'Branch direction',value:input.direction,
          options:picked[0].directions.map((v,i)=>[String(i),['X','Y','Z'].map((axis,j)=>axis+' '+Number(Object.values(v)[j].toFixed(3))).join(' / ')])});
    }
    if(alternative.length)fields.push({key:'record',name:'Exact tee record',value:input.record,
      options:[['','Choose an exact catalogue row'],...alternative.map(row=>[row.id,row.id+' · '+row.standard+' · '+row.length+' mm'])]});
    const selected=picked.length===required();
    if(selected)buttons.push({label:'Preview tee and branch',run:()=>void preview()});
    if(picked.length||choices.length)buttons.push({label:'Pick again',run:()=>reset()});
    strip.fields(fields);strip.ways(buttons);
    const next=mode==='INTERIOR'?'Pick a straight pipe span in plan.':'Pick the end for '+ends[picked.length]+'.';
    const names=picked.map(p=>p.label).join(' · ');
    strip.say(message||(choices.length?'Choose the intended line and elevation.':selected?names:names?names+'. '+next:next),tone);
  }
  function choose(item){
    if(!item)return;
    if(picked.some(p=>p.routeId===item.routeId&&p.segmentId===item.segmentId)){
      show('This span has already been selected. Pick a different leg.','problem');return;
    }
    choices=[];choice='';picked.push(item);
    if(mode==='INTERIOR'){
      if(!input.length)input.length='1000';
      Object.assign(input,{station:item.vertical?'':String(item.station),size:dnText(item.pipe.values.size),
        schedule:String(item.pipe.values.schedule),direction:'0'});
    }
    mark(item.point);
    show(mode==='INTERIOR'&&item.vertical?'Enter an exact station from the start of the vertical pipe.':'');
  }
  function offer(items,message){
    if(items.length===1&&!confirmOwner)choose(items[0]);
    else if(items.length){choices=items;choice='';show();}
    else show(message||'No straight pipe at this point.','problem');
  }

  function command(){
    const [run,,end]=picked, size=dnText(run.pipe.values.size),schedule=run.pipe.values.schedule;
    const interior=mode==='INTERIOR',branchSize=dnText(interior?input.size:end.pipe.values.size);
    const branchSchedule=interior?input.schedule.trim():end.pipe.values.schedule;
    const want={size,branchSize,schedule,branchSchedule,endType:'BW',subtype:size===branchSize?'EQUAL':'REDUCING'};
    const found=finder.find('TEE',want),raw=finder.byId('TEE',input.record)||found.row;
    if(!raw){
      if(/^\d+ records in/.test(found.reason))alternative=found.near;
      throw Error('DN '+size+' × '+branchSize+' tee: '+found.reason);
    }
    const teeRow=finder.mate(raw,want),refs=picked.map(({routeId,segmentId,end})=>({routeId,segmentId,end}));
    if(!interior)return {teeRow,corner:refs};
    const rows=finder.exactPipeRows(branchSize,branchSchedule);
    if(rows.length!==1)throw Error('The new branch needs one exact DN '+branchSize+' schedule '+branchSchedule+' source pipe');
    return {teeRow,host:{...refs[0],stationMm:parse(input.station)},branchRow:rows[0],
      newPipe:{lengthMm:parse(input.length),direction:run.directions[Number(input.direction)],lineNumber:input.line.trim()}};
  }
  async function preview(){
    if(closed||busy||picked.length!==required())return;
    const current=++ticket,live=()=>!closed&&current===ticket;
    busy=true;strip.say('Checking takeout, weld fit and nearby pipe envelopes…');
    try{
      const failure=await ready;if(failure)throw failure;
      if(!live())return;
      const form=JSON.stringify(input),prepared=await prepare(command());
      if(!live())return;
      if(form!==JSON.stringify(input)){show('Tee inputs changed. Preview the current values.');return;}
      plan=prepared;
      const c=plan.change;
      draw(c);mark(c.center);strip.fields([]);
      strip.say([c.catalogue.id+' · Takeout '+c.trims.map(mm).join(' / ')+' · '+c.anchors.length+' hosted attachments retained · '+
        c.lines.map(item=>item.line).join(', ')+' · '+c.fit.length+' matching weld ends.',...plan.warnings].join(' '));
      strip.ways([{label:'Apply tee and branch',run:()=>void apply()},{label:'Cancel preview',run:()=>{
        if(!busy){plan=null;clear();show();}
      }}]);
    }catch(error){if(live())show(error.message,'problem');}
    finally{if(live())busy=false;}
  }
  async function apply(){
    if(!plan||busy)return;
    const prepared=plan;
    busy=true;
    try{
      const receipt=await commit(prepared,{isCurrent:()=>!closed&&prepared===plan});
      if(!closed&&receipt){onApplied(receipt);reset('Tee and branch applied. Pick the next run.');}
    }catch(error){if(!closed)reset(error.message);}
    finally{busy=false;}
  }
  show();
  return {choose,offer,reset,show,mode:()=>mode,canPick:()=>!closed&&!busy&&!plan&&!choices.length&&picked.length<required(),
    dispose(){closed=true;ticket++;mark(null);clear();strip.destroy();}};
}
