import {nominalDn} from './nominal-size.js';
import {routeDependencies} from './route-dependencies.js';

const physicalRoles = ['runIn', 'runOut', 'branch'];

export function physicalAttachmentPorts(record) {
  return physicalRoles.flatMap(role => {
    const nodeId = record.ports?.[role];
    return nodeId ? [{role, nodeId}] : [];
  });
}

export function branchPortRole(record) {
  if (['TEE', 'EQUAL-TEE', 'REDUCING-TEE'].includes(record.type)) return 'branch';
  if (record.type === 'OLET' && record.anchor && !record.ports?.runIn) return 'runOut';
  return null;
}

export function branchPortAt(route, nodeId, index = routeDependencies(route)) {
  for (const id of index.byNode.get(nodeId) || []) {
    const record = route.engineering[index.attachments.get(id)];
    const role = branchPortRole(record);
    if (role && record.ports?.[role] === nodeId) return {record, role};
  }
  return null;
}

export function attachmentPortSize(record, role) {
  const smallEnd = record.type === 'REDUCER' && role === 'runOut';
  const branch = role === 'branch' || branchPortRole(record) === role;
  const values = {...record.payload, ...record.properties};
  return nominalDn(smallEnd || branch ? values.branchSize || (record.type === 'OLET' ? values.size : null) : values.size);
}
