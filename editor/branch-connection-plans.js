import {uid} from './route-engine-utils.js';
import {CommandTypes} from './command-types.js';

const staleMessage = 'Model changed. Refresh the branch preview before applying.';
export const requiresBranchPreview = type => ['connectBranch', 'connectPipeSnap', 'insertProductionTee'].includes(type);
const immutable = value => {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) immutable(child);
    Object.freeze(value);
  }
  return value;
};

export function createBranchConnectionPlans({getState, getRevision, getEpoch, preview, commit}) {
  const sessionId = uid('branch-session'), previews = new WeakMap();
  const current = ticket => ticket.model === getState().model && ticket.revision === getRevision() && ticket.epoch === getEpoch();

  async function prepare(command) {
    const ticket = {model: getState().model, revision: getRevision(), epoch: getEpoch()};
    const result = await preview(command);
    if (!current(ticket)) throw Error(staleMessage);
    const plan = immutable({
      sessionId, epoch: ticket.epoch, baseRevision: ticket.revision, commandId: command.id,
      change: result.branch, warnings: result.warnings,
    });
    previews.set(plan, {...ticket, command: {...command, expectedBranch: plan.change}});
    return plan;
  }

  function previewBranchConnection(input) {
    const command = {
      type: 'connectBranch', id: uid('connection'), toleranceMm: input.toleranceMm,
      outlet: structuredClone(input.outlet),
      ...(input.terminal ? {terminal: structuredClone(input.terminal)} : {}),
      ...(input.newPipe ? {newPipe: {
        id: uid('route'), lengthMm: input.newPipe.lengthMm, lineNumber: String(input.newPipe.lineNumber ?? '').trim(),
      }} : {}),
    };
    return prepare(command);
  }

  function previewPipeSnapConnection(input) {
    const id = uid('pipe-snap');
    const command = {...structuredClone(input), type: 'connectPipeSnap', id};
    command.commands = command.commands.map((step, index) => {
      const key = `${id}/${index}`, payload = {...step.payload};
      if (step.type === CommandTypes.ROUTE_POLYLINE_CREATE) payload.recordIdPrefix = key;
      else {
        payload.nodeId ??= key + '/node';
        if (step.type === CommandTypes.ROUTE_SEGMENT_ADD) payload.segmentId ??= key + '/span';
      }
      return {...step, payload};
    });
    return prepare(command);
  }

  async function applyBranchConnection(plan, {isCurrent = () => true} = {}) {
    const ticket = previews.get(plan);
    if (!ticket || !current(ticket)) throw Error(staleMessage);
    const done = await commit(ticket.command, {isCurrent: () => isCurrent() && current(ticket)});
    if (!done?.applied) {
      if (!current(ticket)) throw Error(staleMessage);
      return null;
    }
    previews.delete(plan);
    return immutable({
      sessionId, epoch: ticket.epoch, baseRevision: ticket.revision, revision: ticket.revision + 1,
      commandId: plan.commandId, undoRecordId: done.undoRecordId, change: structuredClone(done.branch), warnings: (done.warnings || []).slice(),
    });
  }

  return {previewBranchConnection, previewPipeSnapConnection, applyBranchConnection,
    previewProductionTee: input => prepare({...structuredClone(input),type:'insertProductionTee',id:uid('tee')})};
}
