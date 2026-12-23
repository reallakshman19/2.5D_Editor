/*
 * formats/gltf/ceg-to-gltf.js
 *
 * Serialize a CEG into a minimal glTF-like metadata object.
 * This does NOT rebuild mesh geometry — it preserves canonical IDs, types,
 * anchors and attributes via extras.glbPcfEditor for round-trip fidelity.
 * Actual geometry must be attached by domain-specific consumers.
 */

const json = value => JSON.parse(JSON.stringify(value));

/**
 * @param {Object} graph CEG.
 * @returns {Object} glTF-like JSON (asset, nodes, meshes).
 */
export function cegToGltf(graph) {
  if (!graph || typeof graph !== 'object') throw new TypeError('cegToGltf expects a canonical edit graph');

  const nodes  = [];
  const meshes = [];
  let   meshCounter = 0;

  function getAnchorPoint(comp, role) {
    for (const aid of (comp.anchorIds || [])) {
      const a = graph.anchors[aid];
      if (a && a.role === role) return a.point;
    }
    return null;
  }

  for (const comp of Object.values(graph.components)) {
    const meta = {
      schemaVersion: '1.0',
      canonicalId:   comp.id,
      componentType: comp.type,
      sourceFormat:  graph.document?.sourceFormat || 'CEG'
    };
    if (comp.attributes?.lineNo) meta.lineNo = comp.attributes.lineNo;
    if (comp.attributes?.size)   meta.size   = comp.attributes.size;
    if (comp.attributes?.spec)   meta.spec   = comp.attributes.spec;
    if (comp.attributes?.tag)    meta.tag    = comp.attributes.tag;

    if (comp.type === 'PIPE' || comp.type === 'LINE') {
      const ep1 = getAnchorPoint(comp, 'EP1');
      const ep2 = getAnchorPoint(comp, 'EP2');
      if (ep1 && ep2) { meta.ep1 = { x: ep1.x, y: ep1.y, z: ep1.z }; meta.ep2 = { x: ep2.x, y: ep2.y, z: ep2.z }; }
    } else if (comp.type === 'BLOCK_COMPONENT' || comp.type === 'MESH_OBJECT') {
      const origin = getAnchorPoint(comp, 'ORIGIN');
      if (origin) meta.origin = { x: origin.x, y: origin.y, z: origin.z };
    }

    // Full record in model space (mm, Z up): every fitting type keeps its own anchors.
    meta.component = json({
      layerId: comp.layerId, geometryRole: comp.geometryRole,
      attributes: comp.attributes, rawAttributes: comp.rawAttributes, derived: comp.derived, diagnostics: comp.diagnostics,
      anchors: (comp.anchorIds || []).map(id => graph.anchors[id]).filter(Boolean)
        .map(({ id, role, point, connectedTo, locked }) => ({ id, role, point, connectedTo, locked }))
    });

    nodes.push({ name: comp.id, mesh: meshCounter, extras: { glbPcfEditor: meta } });
    meshes.push({});
    meshCounter += 1;
  }

  const document = json({ document: graph.document, topologyLinks: graph.topologyLinks || [] });
  return { asset: { version: '2.0', generator: 'ceg-to-gltf', extras: { glbPcfEditor: document } }, nodes, meshes };
}
