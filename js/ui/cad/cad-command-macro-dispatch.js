// Both command bar and terminal use the live ordered authority path.
export function submitCommandBarMacro(macro,raw,status){
 if(macro?.executeInputLineAsync)return macro.executeInputLineAsync(raw);
 if(macro?.executeInputLine)return macro.executeInputLine(raw);
 status('Macro terminal unavailable','error');return {ok:false};
}
