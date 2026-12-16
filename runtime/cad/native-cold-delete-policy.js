import {DeleteEntitiesCommand} from '../../core/commands/cad/index.js';

/** Cold bounded deletes need not transfer an entire acknowledged graph before
 * mutating it. Preserve an existing exclusive writer; large or uncertain work
 * follows the ordinary worker path. This is a user-editable routing heuristic,
 * never a source, geometry, transaction, or latency guarantee. */
export function useColdLocalDelete({authority,renderModel,lease,command,kind,budget}) {
 if(!Number.isSafeInteger(budget)||budget<=0||lease.owner||lease.active)return false;
 const doc=authority.document,history=authority.commandHistory;
 if(!doc||!history||history._batch||!renderModel||!doc.tokenStream)return false;
 const operation=kind==='execute'?command:kind==='undo'?history.undoStack.at(-1):kind==='redo'?history.redoStack.at(-1):null;
 if(!operation||Object.getPrototypeOf(operation)!==DeleteEntitiesCommand.prototype||operation.execute!==DeleteEntitiesCommand.prototype.execute||operation.undo!==DeleteEntitiesCommand.prototype.undo)return false;
 if(!Array.isArray(operation.entityIds)||!operation.entityIds.length)return false;
 const work=doc.tokenStream.tokens.length+doc.entities.length+renderModel.primitives.length+operation.entityIds.length;
 return Number.isSafeInteger(work)&&work<=budget;
}
