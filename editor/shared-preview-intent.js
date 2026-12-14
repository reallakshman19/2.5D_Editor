// One source-bound preparation at a time. Transfer intent, not worker output.
export function createPreviewIntent(){
 let generation=0,pending=null,prepared=null,committing=false;
 const invalidate=()=>{generation++;pending=null;prepared=null;};
 return {
 invalidate,
 begin(command){if(committing)throw Error('Apply is in progress');invalidate();pending={generation,command:structuredClone(command)};return generation;},
 complete(ticket){if(ticket!==generation||pending?.generation!==ticket)return false;prepared=pending.command;pending=null;return true;},
 fail(ticket){if(pending?.generation===ticket)pending=null;},
 read(){const command=prepared??pending?.command;return command?structuredClone(command):null;},
 capture(){return committing?null:{previewed:Boolean(prepared||pending),command:prepared||pending?structuredClone(prepared??pending.command):null};},
 beginApply(){if(committing)return false;committing=true;generation++;pending=null;return true;},
 finishApply(applied=false){if(applied)invalidate();committing=false;},
 get committing(){return committing;}
 };
}
