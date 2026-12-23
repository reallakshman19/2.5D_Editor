/**
 * normalizePcfModel.js
 * Converts splitPcfBlocks output into a normalized component model.
 * Each component has: id, type, ep1, ep2, coOrds, cp, bp, bore, attributes{}, raw{}.
 */

import {boreToMm,coordToMm} from '../../formats/pcf/pcf-units.js';

const GEOMETRY_KEYS = new Set(['END-POINT', 'CO-ORDS', 'CENTRE-POINT', 'BRANCH1-POINT']);

function parsePoint(str, includeBore, units) {
  const parts = String(str || '').trim().split(/\s+/).map(Number);
  if (parts.length < 3 || !parts.slice(0, 3).every(Number.isFinite)) return null;
  const pt = { x: coordToMm(parts[0], units), y: coordToMm(parts[1], units), z: coordToMm(parts[2], units) };
  if (includeBore) pt.bore = Number.isFinite(parts[3]) ? boreToMm(parts[3], units) : 0;
  return pt;
}

function normalizeBlock(block, log, idx, units) {
  const comp = {
    id: `comp_${idx}`,
    type: block.type,
    raw: block.rawAttrs,     // raw key-value pairs from splitPcfBlocks
    attributes: { ...(block.inherited || {}) }, // inherit only component-level header attributes
    ep1: null,
    ep2: null,
    coOrds: null,            // support placement coordinate — separate from pipe endpoints
    cp: null,                // CENTRE-POINT (elbows, bends)
    bp: null,                // BRANCH1-POINT (tees, olets)
    bore: null,
    warnings: [],
  };

  // Clean geometry keys from attributes
  GEOMETRY_KEYS.forEach(k => delete comp.attributes[k]);

  const endPoints = [];
  // Source lines the two-port component model cannot hold; the exporter writes them back.
  const extraLines = [], lineOf = new Map();
  const setAttribute = (key, value, line) => {
    if (lineOf.has(key)) extraLines.push(lineOf.get(key));
    lineOf.set(key, line);
    comp.attributes[key] = value;
  };
  let squareText = null;
  const hasExplicitSquareText=block.type==='MESSAGE-SQUARE'&&block.lines.slice(1).some(line=>/^\s*TEXT(?:\s|$)/.test(line));

  // Skip block.lines[0] — it is the type keyword itself
  for (const line of block.lines.slice(1)) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Native MESSAGE-SQUARE is a free text record (often all uppercase).
    // Explicit TEXT is the unambiguous application representation.
    if (block.type === 'MESSAGE-SQUARE' && !hasExplicitSquareText && squareText === null && !/^(?:TEXT|CO-ORDS|ENGINEERING-[A-Z0-9-]+|PIPELINE-REFERENCE)(?:\s|$)/.test(trimmed)) {
      squareText = trimmed;
      continue;
    }

    if (trimmed.startsWith('END-POINT')) {
      const match = trimmed.match(/^END-POINT\s*(.*)$/);
      if (match) {
        const val = match[1];
        if (val.includes(' TO ')) {
          const parts = val.split(' TO ');
          const pt1 = parsePoint(parts[0], true, units);
          const pt2 = parsePoint(parts[1], true, units);
          if (pt1) endPoints.push(pt1);
          if (pt2) endPoints.push(pt2);
        } else {
          const pt = parsePoint(val, true, units);
          if (pt) endPoints.push(pt);
          if (!pt || endPoints.length > 2) extraLines.push(trimmed);
        }
      }

    } else if (trimmed.startsWith('CO-ORDS')) {
      // Support placement — NOT a pipe endpoint
      const pt = parsePoint(trimmed.replace(/^CO-ORDS\s*/, ''), true, units);
      if (pt) {
        comp.coOrds = pt;
        if (trimmed.split(/\s+/).length > 4) comp.coordBore = pt.bore;
      }

    } else if (trimmed.startsWith('CENTRE-POINT')) {
      const pt = parsePoint(trimmed.replace(/^CENTRE-POINT\s*/, ''), false, units);
      if (pt) comp.cp = { x: pt.x, y: pt.y, z: pt.z };

    } else if (trimmed.startsWith('BRANCH1-POINT')) {
      const pt = parsePoint(trimmed.replace(/^BRANCH1-POINT\s*/, ''), true, units);
      if (pt) comp.bp = { x: pt.x, y: pt.y, z: pt.z, bore: pt.bore || 0 };

    } else {
      // Attribute line — support both plain keys and angle-bracket keys like <SUPPORT_NAME>
      const kv = trimmed.match(/^(<[^>]+>|[A-Z][A-Z0-9_\-]*)\s+(.*)/);
      if (kv) {
        setAttribute(kv[1], kv[2].trim(), trimmed);
      } else {
        const single = trimmed.match(/^(<[^>]+>|[A-Z][A-Z0-9_\-]*)$/);
        if (single) setAttribute(single[1], '', trimmed);
        else extraLines.push(trimmed);
      }
    }
  }

  // The optional role extension identifies a lone downstream endpoint without
  // inventing an upstream endpoint. Standard PCF otherwise uses line order.
  if(comp.attributes['ENGINEERING-ENDPOINT-ROLES']){
    try{
      const roles=JSON.parse(comp.attributes['ENGINEERING-ENDPOINT-ROLES']);
      if(!Array.isArray(roles)||roles.length!==endPoints.length||roles.length>2||roles.some(r=>!['EP1','EP2'].includes(r))||new Set(roles).size!==roles.length)throw Error('invalid roles');
      roles.forEach((r,i)=>{comp[r.toLowerCase()]=endPoints[i];});
    }catch{comp.warnings.push('Invalid ENGINEERING-ENDPOINT-ROLES; native endpoint ordering retained');comp.ep1=endPoints[0]||null;comp.ep2=endPoints[1]||null;}
  }else{comp.ep1=endPoints[0]||null;comp.ep2=endPoints[1]||null;}
  if(comp.attributes['ENGINEERING-CLOSURE']==='BLIND_INLET'&&endPoints.length===1){
    const back=parsePoint(comp.attributes['ENGINEERING-BLIND-BACK-FACE'],false,units);if(back)comp.ep2=back;else comp.warnings.push('Blind physical back face unavailable');
  }
  if(endPoints.length>2)comp.warnings.push('Additional PCF endpoints retained in original source; two-port projection is incomplete');

  if (comp.attributes['BORE'] && Number.isFinite(parseFloat(comp.attributes['BORE']))) {
    comp.bore = boreToMm(parseFloat(comp.attributes['BORE']), units);
    if (units && units.bore !== 'MM') comp.attributes['BORE'] = String(comp.bore);
  } else {
    comp.bore = (comp.ep1 && Number.isFinite(comp.ep1.bore)) ? comp.ep1.bore : 0;
  }

  // MESSAGE-CIRCLE: circleCoord from CO-ORDS, text from TEXT attribute
  if (block.type === 'MESSAGE-CIRCLE') {
    const co = comp.coOrds;
    comp.circleCoord = co ? { x: co.x, y: co.y, z: co.z } : null;
    comp.circleText = comp.attributes['TEXT'] || '';
  }

  // MESSAGE-SQUARE: annotation text is the first non-blank content line
  if (block.type === 'MESSAGE-SQUARE') {
    comp.squareText = comp.attributes.TEXT ?? squareText;
  }

  // Endpoints define the component; a separate placement coordinate is still part of the source.
  if (comp.coOrds && (comp.ep1 || comp.ep2)) extraLines.push(...block.lines.slice(1).map(l => l.trim()).filter(l => /^CO-ORDS\s/.test(l)));
  comp.extraLines = extraLines;
  return comp;
}

export function normalizePcfModel(parsed, log) {
  const components = [];

  const usedIds=new Set();
  parsed.blocks.forEach((block, idx) => {
    const comp = normalizeBlock(block, log, idx, parsed.document?.units);
    if (!comp)return;
    // Source order and header-inherited keys let the exporter rebuild the original document.
    if(parsed.document)comp.pcf={index:idx,inherited:block.inherited||{},...(comp.extraLines.length?{extraLines:comp.extraLines}:{}),...(comp.coordBore!==undefined?{coordBore:comp.coordBore}:{}),...(comp.type==='MESSAGE-SQUARE'?{verbatim:block.lines}:{}),...(idx===0?{document:parsed.document}:{})};
    const requested=String(comp.attributes['ENGINEERING-ID']||comp.id);
    let id=requested;
    if(['__proto__','constructor','prototype'].includes(id)||usedIds.has(id)){
      let suffix=0;do{id='comp_'+idx+':'+(++suffix);}while(usedIds.has(id));
      comp.warnings.push('Duplicate or reserved engineering ID retained as source attribute: '+requested);
    }
    usedIds.add(id);comp.id=id;components.push(comp);
  });

  // Post-process MESSAGE-SQUARE: assign squarePos from the next real component's ep1
  for (let i = 0; i < components.length; i++) {
    if (components[i].type === 'MESSAGE-SQUARE' && components[i].squareText) {
      if(components[i].coOrds){const {x,y,z}=components[i].coOrds;components[i].squarePos={x,y,z};continue;}
      for (let j = i + 1; j < components.length; j++) {
        const next = components[j];
        if (next.type !== 'MESSAGE-SQUARE' && next.type !== 'MESSAGE-CIRCLE') {
          const pt = next.ep1 || next.ep2 || next.coOrds;
          if (pt) components[i].squarePos = { x: pt.x, y: pt.y, z: pt.z };
          break;
        }
      }
    }
  }

  return {
    meta: parsed.meta,
    components,
  };
}
