import {facetBounds,facetPayload} from './rvm-facet-group.js';
import { normalizeRvmMaterialId, rvmMaterialIdForNode } from './rvm-material-layer-contract.js';
import { rvmPrimitiveCodeForKind } from './rvm-primitive-kind-contract.js';
import { buildRvmPrimitiveTransform } from './rvm-axis-basis-policy.js';
import { resolveRvmCntbPosition } from './rvm-cntb-coordinate-policy.js';
import { RVM_COLR_BODY_VERSION, collectRvmColrMaterialRecords } from './rvm-colr-material-policy.js';
import {
  assertExperimentalRvmCode4ElbowWriterCandidate,
  buildRvmCode4ElbowLocalBbox
} from './rvm-experimental-code4-elbow-writer-policy.js';

/**
 * Writes a compact binary AVEVA Review Model tree for Navisworks import.
 * Parameters: export tree from buildRvmExportModel with named nodes and primitive records.
 * Output: ArrayBuffer containing HEAD, MODL, CNTB, PRIM, CNTE, optional COLR, and END chunks.
 * CNTB payloads use RMSS/RHBG-style node reference coordinates:
 * version, Review name, x, y, z, material id.
 * COLR payloads use RMSS-style material color records:
 * version, material id, packed color.
 * Fallback: unsupported primitive kinds raise explicit errors so geometry is not silently dropped.
 */
const REVIEW_CHUNK_HEADER_MARKER = 1;
const REVIEW_CONTAINER_CLOSE_BODY_MARKER = 2;
const REVIEW_END_BODY_MARKER = 1;

export const RVM_WRITER_PRIMITIVE_BODY_BUILDERS = new Map([
  ['facet', (primitive, common) => concatBuffers([...common,facetPayload(primitive)])],
  ['cylinder', cylinderPrimitiveBody],
  ['box', boxPrimitiveBody],
  ['pyramid', pyramidPrimitiveBody],
  ['sphere', spherePrimitiveBody],
  ['elbow', elbowPrimitiveBody],
  ['snout', snoutPrimitiveBody]
]);

export const RVM_WRITER_PRIMITIVE_LOCAL_BBOX_BUILDERS = new Map([
  ['facet', facetBounds],
  ['cylinder', cylinderLocalBbox],
  ['box', boxLocalBbox],
  ['pyramid', pyramidLocalBbox],
  ['sphere', sphereLocalBbox],
  ['elbow', elbowLocalBbox],
  ['snout', snoutLocalBbox]
]);

export function writeRvm(exportModel, options = {}) {
  const writer = createChunkWriter();
  writer.writeChunk('HEAD', headBody(exportModel.file), null);
  writer.writeChunk('MODL', modelBody(exportModel.file), null);
  writeNode(writer, exportModel.root, options);
  for (const colorRecord of collectRvmColrMaterialRecords(exportModel)) {
    writer.writeChunk('COLR', colorBody(colorRecord), null);
  }
  writer.writeChunk('END:', uint32Body(REVIEW_END_BODY_MARKER), null);
  return writer.finish();
}

function writeNode(writer, node, options = {}) {
  writer.writeChunk('CNTB', groupBody(node), () => {
    for (const primitive of node.primitives || []) {
      writer.writeChunk('PRIM', primitiveBody(primitive, options), null);
    }
    for (const child of node.children || []) {
      writeNode(writer, child, options);
    }
    writer.writeChunk('CNTE', uint32Body(REVIEW_CONTAINER_CLOSE_BODY_MARKER), null);
  });
}

// `file` is optional: {program, user, project, name} of the model that was exported.
function headBody(file = {}) {
  return concatBuffers([
    uint32Body(2),
    rvmString(file.program || 'inputxml-rvm-standalone'),
    rvmEmptyString(),
    rvmString(new Date().toISOString()),
    rvmString(file.user || 'Codex'),
    rvmString('UTF-8')
  ]);
}

function modelBody(file = {}) {
  return concatBuffers([
    uint32Body(1),
    rvmString(file.project || 'INPUTXML'),
    rvmString(file.name || 'INPUTXML_RVM_MODEL')
  ]);
}

function groupBody(node) {
  const [x, y, z] = resolveRvmCntbPosition(node);
  return concatBuffers([
    uint32Body(2),
    rvmString(reviewNodeName(node)),
    float32Body(x),
    float32Body(y),
    float32Body(z),
    uint32Body(rvmMaterialIdForNode(node))
  ]);
}

function colorBody(record) {
  return concatBuffers([
    uint32Body(RVM_COLR_BODY_VERSION),
    uint32Body(record.materialId),
    uint32Body(record.packedColor)
  ]);
}

function reviewNodeName(node) {
  return node?.reviewName || node?.name || 'UNNAMED';
}

function primitiveBody(primitive, options = {}) {
  assertPrimitiveMaterial(primitive);
  const kind = String(primitive.kind || '');
  const buildBody = RVM_WRITER_PRIMITIVE_BODY_BUILDERS.get(kind);
  if (!buildBody) {
    throw new Error(`Unsupported RVM primitive kind: ${primitive.kind}`);
  }
  const matrix = buildRvmPrimitiveTransform(primitive);
  const bbox = localBboxForPrimitive(primitive);
  const code = rvmPrimitiveCodeForKind(kind);
  const common = [
    uint32Body(1),
    uint32Body(code),
    float32ArrayBody(matrix),
    float32ArrayBody(bbox)
  ];
  return buildBody(primitive, common, bbox, options);
}

function elbowPrimitiveBody(primitive, common, bbox, options) {
  const candidate = assertExperimentalRvmCode4ElbowWriterCandidate(primitive, bbox, options);
  return concatBuffers(common.concat(candidate.payload.map((value) => float32Body(value))));
}

function cylinderPrimitiveBody(primitive, common) {
  return concatBuffers(common.concat([
    float32Body(positiveNumber(primitive.radius, 'radius')),
    float32Body(positiveNumber(primitive.length, 'length'))
  ]));
}

function boxPrimitiveBody(primitive, common) {
  return concatBuffers(common.concat(float32ArrayBody(lengths3(primitive.lengths))));
}

function pyramidPrimitiveBody(primitive, common) {
  const bottom = lengths2(primitive.bottom);
  const top = lengths2(primitive.top);
  const offset = numberPair(primitive.offset, 'offset');
  return concatBuffers(common.concat([
    float32Body(bottom[0]),
    float32Body(bottom[1]),
    float32Body(top[0]),
    float32Body(top[1]),
    float32Body(offset[0]),
    float32Body(offset[1]),
    float32Body(positiveNumber(primitive.height, 'height'))
  ]));
}

function spherePrimitiveBody(primitive, common) {
  return concatBuffers(common.concat([float32Body(spherePayloadDiameter(primitive))]));
}

function spherePayloadDiameter(primitive) {
  const diameter = positiveNumber(primitive.diameter, 'diameter');
  const roleTag = String(primitive.primitiveRoleTag || primitive.primitiveRole || primitive.localName || '');
  if (roleTag === 'valveBodySphere' && primitive.disableExternalRvmSpherePayloadCompensation !== true) {
    return diameter / 2;
  }
  return diameter;
}

function snoutPrimitiveBody(primitive, common) {
  return concatBuffers(common.concat([
    float32Body(nonNegativeNumber(primitive.radiusBottom, 'radiusBottom')),
    float32Body(nonNegativeNumber(primitive.radiusTop, 'radiusTop')),
    float32Body(positiveNumber(primitive.height, 'height')),
    float32Body(finiteNumberOrDefault(primitive.offsetX, 0, 'offsetX')),
    float32Body(finiteNumberOrDefault(primitive.offsetY, 0, 'offsetY')),
    float32Body(0),
    float32Body(0),
    float32Body(0),
    float32Body(0)
  ]));
}

function assertPrimitiveMaterial(primitive) {
  if (primitive.material !== undefined && primitive.material !== null && primitive.material !== '') {
    normalizeRvmMaterialId(primitive.material, `RVM primitive material for ${primitive.name || 'UNNAMED_PRIMITIVE'}`);
  }
}

export function localBboxForPrimitive(primitive) {
  const kind = String(primitive.kind || '');
  const buildBbox = RVM_WRITER_PRIMITIVE_LOCAL_BBOX_BUILDERS.get(kind);
  if (!buildBbox) {
    throw new Error(`Unsupported RVM primitive kind: ${primitive.kind}`);
  }
  return buildBbox(primitive);
}

function elbowLocalBbox(primitive) {
  return buildRvmCode4ElbowLocalBbox(primitive);
}

function cylinderLocalBbox(primitive) {
  const radius = positiveNumber(primitive.radius, 'radius');
  const half = positiveNumber(primitive.length, 'length') / 2;
  return [-radius, -radius, -half, radius, radius, half];
}

function boxLocalBbox(primitive) {
  const lengths = lengths3(primitive.lengths);
  return [-lengths[0] / 2, -lengths[1] / 2, -lengths[2] / 2, lengths[0] / 2, lengths[1] / 2, lengths[2] / 2];
}

function pyramidLocalBbox(primitive) {
  const bottom = lengths2(primitive.bottom);
  const top = lengths2(primitive.top);
  const offset = numberPair(primitive.offset, 'offset');
  const radiusX = Math.max(bottom[0], top[0]) / 2 + Math.abs(offset[0]) / 2;
  const radiusY = Math.max(bottom[1], top[1]) / 2 + Math.abs(offset[1]) / 2;
  const half = positiveNumber(primitive.height, 'height') / 2;
  return [-radiusX, -radiusY, -half, radiusX, radiusY, half];
}

function sphereLocalBbox(primitive) {
  const radius = positiveNumber(primitive.diameter, 'diameter') / 2;
  return [-radius, -radius, -radius, radius, radius, radius];
}

function snoutLocalBbox(primitive) {
  const radiusBottom = nonNegativeNumber(primitive.radiusBottom, 'radiusBottom');
  const radiusTop = nonNegativeNumber(primitive.radiusTop, 'radiusTop');
  if (radiusBottom <= 0 && radiusTop <= 0) {
    throw new Error('Invalid RVM snout radii: at least one radius must be positive');
  }
  const height = positiveNumber(primitive.height, 'height');
  const offsetX = finiteNumberOrDefault(primitive.offsetX, 0, 'offsetX');
  const offsetY = finiteNumberOrDefault(primitive.offsetY, 0, 'offsetY');
  return [
    Math.min(-radiusBottom, offsetX - radiusTop),
    Math.min(-radiusBottom, offsetY - radiusTop),
    -height / 2,
    Math.max(radiusBottom, offsetX + radiusTop),
    Math.max(radiusBottom, offsetY + radiusTop),
    height / 2
  ];
}

function createChunkWriter() {
  const parts = [];
  let offset = 0;

  function append(buffer) {
    parts.push(buffer);
    offset += buffer.byteLength;
  }

  function writeChunk(id, body, writeChildren) {
    const header = new ArrayBuffer(24);
    const view = new DataView(header);
    const padded = id.padEnd(4, ' ').slice(0, 4);
    for (let index = 0; index < 4; index += 1) {
      view.setUint32(index * 4, padded.charCodeAt(index), false);
    }
    const nextOffset=offset+24+body.byteLength;
    if(nextOffset>0xffffffff)throw Error('RVM exceeds uint32 chunk offset capacity');
    view.setUint32(16, nextOffset, false);
    view.setUint32(20, REVIEW_CHUNK_HEADER_MARKER, false);
    append(header);
    append(body);
    if (writeChildren) writeChildren();
  }

  function finish() {
    return concatBuffers(parts);
  }

  return { writeChunk, finish };
}

function rvmString(value) {
  const encoded = new TextEncoder().encode(String(value || ''));
  const wordCount = Math.ceil((encoded.length + 1) / 4);
  const body = new ArrayBuffer(4 + wordCount * 4);
  const view = new DataView(body);
  view.setUint32(0, wordCount, false);
  new Uint8Array(body, 4).set(encoded);
  return body;
}

function rvmEmptyString() {
  return uint32Body(0);
}

function uint32Body(value) {
  const buffer = new ArrayBuffer(4);
  new DataView(buffer).setUint32(0, value >>> 0, false);
  return buffer;
}

function float32Body(value) {
  const buffer = new ArrayBuffer(4);
  new DataView(buffer).setFloat32(0, Number(value), false);
  return buffer;
}

function float32ArrayBody(values) {
  const buffer = new ArrayBuffer(values.length * 4);
  const view = new DataView(buffer);
  values.forEach((value, index) => view.setFloat32(index * 4, Number(value), false));
  return buffer;
}

function concatBuffers(buffers) {
  const size = buffers.reduce((sum, buffer) => sum + buffer.byteLength, 0);
  const output = new Uint8Array(size);
  let offset = 0;
  for (const buffer of buffers) {
    output.set(new Uint8Array(buffer), offset);
    offset += buffer.byteLength;
  }
  return output.buffer;
}

function lengths2(value) {
  if (!Array.isArray(value) || value.length !== 2) {
    throw new Error('Invalid RVM length pair');
  }
  return value.map((entry) => {
    const parsed = Number(entry);
    if (!Number.isFinite(parsed)) throw new Error('Invalid RVM length pair: contains non-finite value');
    return Math.max(parsed, 0.001);
  });
}

function numberPair(value, fieldName) {
  if (!Array.isArray(value) || value.length !== 2) {
    throw new Error(`Invalid RVM ${fieldName}: expected [x, y]`);
  }
  const pair = value.map((entry) => Number(entry));
  if (pair.some((entry) => !Number.isFinite(entry))) {
    throw new Error(`Invalid RVM ${fieldName}: contains non-finite value`);
  }
  return pair;
}

function lengths3(value) {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new Error('Invalid RVM length triple');
  }
  return value.map((entry) => {
    const parsed = Number(entry);
    if (!Number.isFinite(parsed)) throw new Error('Invalid RVM length triple: contains non-finite value');
    return Math.max(parsed, 0.001);
  });
}

function positiveNumber(value, fieldName) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid RVM ${fieldName}: expected positive number`);
  }
  return parsed;
}

function nonNegativeNumber(value, fieldName) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`Invalid RVM ${fieldName}: expected non-negative number`);
  }
  return parsed;
}

function finiteNumberOrDefault(value, defaultValue, fieldName) {
  if (value === undefined || value === null || value === '') return defaultValue;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid RVM ${fieldName}: expected finite number`);
  }
  return parsed;
}
