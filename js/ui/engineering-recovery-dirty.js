// Dirty here means authored model/history absent from the last acknowledged
// recovery and absent from the original opened document. Selection is UI only.
export function hasUnsavedEngineeringRecovery(current,acknowledged,opened){
 const same=s=>s?.model===current?.model&&s?.history===current?.history;
 return Boolean(current?.model&&!same(acknowledged)&&!same(opened));
}
