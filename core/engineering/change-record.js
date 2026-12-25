// The change record: one line for every change made through the change panel. It is part of the model, so it is
// saved with the project, and undo takes the line away together with the change.
const LIMIT=500;
export function withChangeRecord(patch,before,record){
 if(!record||!patch.model||patch.model===before)return patch;
 return {...patch,model:{...patch.model,changeRecord:[...(before.changeRecord||[]),record].slice(-LIMIT)}};
}
