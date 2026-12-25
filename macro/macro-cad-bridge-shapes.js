import {commitNativeMacro,finishNativeMacro} from './macro-native-transaction.js';
import {ASYNC_ROUTE_CONTEXT} from './macro-prepared-route.js';
import {committedWorkspaceCommand,createdWorkspaceEntities} from '../js/ui/cad/native-workspace-action.js';
/**
 * macro/macro-cad-bridge-shapes.js
 *
 * Modular CAD Macro Engine handlers for POLYGON, ELLIPSE, LEADER, and HATCH
 * keeping macro-cad-bridge.js concise and under the 600-line gate.
 */

import { DxfEntity } from '../formats/dxf/model/dxf-entity.js';
import { AddEntityCommand, CompositeCadCommand, CreateBlockCommand, DeleteEntitiesCommand } from '../core/commands/cad/index.js';
import { buildRegularPolygonVertices, buildEllipseGeometry } from '../core/geometry/cad-primitive-generators.js';
import { isolateLayers, turnOffLayers, turnAllLayersOn } from '../js/ui/cad/cad-layer-quick-ops.js';
import { sectionPropertyReport } from '../core/geometry/cad-section-properties.js';
import { buildScheduleSummary, exportToCsv, exportToJson, exportSectionProperties } from '../js/ui/cad/cad-property-exporter.js';

export function executeShapeMacroCommand(cmdName, args, ctx, helpers) {
  const { target, values, opts, layerId, parseCadPoint, resolvePointSequence, commitEntity, splitArgsAndOpts } = helpers;
  const { session, renderer } = target;
  const doc = session.document;

  if (cmdName === 'RAY' || cmdName === 'XLINE') {
    if (values.length < 2) throw new Error(`${cmdName} requires origin and direction point: ${cmdName} x1,y1 x2,y2`);
    const p1 = parseCadPoint(values[0], ctx.lastPoint || { x: 0, y: 0, z: 0 });
    const p2 = parseCadPoint(values[1], p1);
    const dx = p2.x - p1.x, dy = p2.y - p1.y, dz = (p2.z || 0) - (p1.z || 0);
    const len = Math.hypot(dx, dy, dz);
    if (!(len > 1e-9)) throw new Error(`${cmdName} requires two distinct points`);
    const ent = new DxfEntity({
      type: cmdName, layerId,
      geometry: { point: p1, direction: { x: dx / len, y: dy / len, z: dz / len } },
      state: { generated: true, modified: true },
    });
    return commitEntity(target, ent, ctx, `CAD ${cmdName} created`, { lastPoint: p1 });
  }

  if (cmdName === 'POLYGON') {
    const polyVals = values.filter((v) => !/^(CIRCUMSCRIBED|INSCRIBED)$/i.test(v));
    const inscribed = !values.some((v) => /^CIRCUMSCRIBED$/i.test(v)) && !/^CIRCUMSCRIBED$/i.test(String(opts.FIT || ''));
    const rOpt = Number(opts.R ?? opts.RADIUS);
    if (!polyVals.length || (polyVals.length < 2 && !(Number.isFinite(rOpt) && rOpt > 0))) {
      throw new Error('POLYGON requires center and vertex/radius point: POLYGON cx,cy rx,ry [SIDES=6]');
    }
    const center = parseCadPoint(polyVals[0], ctx.lastPoint || { x: 0, y: 0, z: 0 });
    let ref;
    const scalar = polyVals[1]?.match(/^(?:R\s*=\s*)?([+-]?\d+(?:\.\d+)?)$/i);
    if (Number.isFinite(rOpt) && rOpt > 0 && !polyVals[1]) {
      ref = { x: center.x + rOpt, y: center.y, z: center.z || 0 };
    } else if (scalar && Number(scalar[1]) > 0) {
      ref = { x: center.x + Number(scalar[1]), y: center.y, z: center.z || 0 };
    } else {
      ref = parseCadPoint(polyVals[1], center);
    }
    const sides = Number(opts.SIDES ?? polyVals[2] ?? 6);
    const vertices = buildRegularPolygonVertices(center, ref, sides, { inscribed });
    const poly = new DxfEntity({
      type: 'LWPOLYLINE',
      layerId,
      geometry: { vertices, closed: true },
      state: { generated: true, modified: true },
    });
    return commitEntity(target, poly, ctx, `CAD POLYGON (${vertices.length} sides) created`, { lastPoint: center });
  }

  if (cmdName === 'ELLIPSE') {
    if (values.length < 2) throw new Error('ELLIPSE requires center and major axis point: ELLIPSE cx,cy mx,my [RATIO=0.5|px,py]');
    const center = parseCadPoint(values[0], ctx.lastPoint || { x: 0, y: 0, z: 0 });
    const majorPt = parseCadPoint(values[1], center);
    const majorLen = Math.hypot(majorPt.x - center.x, majorPt.y - center.y);
    let minorInput = majorLen * 0.5;
    if (opts.RATIO != null) {
      minorInput = Number(opts.RATIO) * majorLen;
    } else if (values[2]) {
      const mScalar = values[2].match(/^([+-]?\d+(?:\.\d+)?)$/);
      minorInput = mScalar ? Number(mScalar[1]) : parseCadPoint(values[2], center);
    }
    const geom = buildEllipseGeometry(center, majorPt, minorInput);
    const ellipse = new DxfEntity({
      type: 'ELLIPSE',
      layerId,
      geometry: geom,
      state: { generated: true, modified: true },
    });
    return commitEntity(target, ellipse, ctx, `CAD ELLIPSE created (ratio=${geom.ratio.toFixed(3)})`, { lastPoint: center });
  }

  if (cmdName === 'LEADER') {
    const lv = args.filter((t) => !/^(?:H|HEIGHT|LAYER)=\S+$/i.test(String(t)));
    if (lv.length < 2) throw new Error('LEADER requires tip and landing points: LEADER x1,y1 x2,y2 ["NOTE"]');
    const tip = parseCadPoint(lv[0], ctx.lastPoint || { x: 0, y: 0, z: 0 });
    const landing = parseCadPoint(lv[1], tip);
    const noteText = lv.slice(2).join(' ').replace(/^["']|["']$/g, '').trim() || 'NOTE';
    const height = Math.max(10, Number(opts.H ?? opts.HEIGHT ?? 220));
    const dx = landing.x - tip.x;
    const leader = new DxfEntity({
      type: 'LEADER',
      layerId,
      geometry: { vertices: [tip, landing] },
      state: { generated: true, modified: true },
    });
    const mtext = new DxfEntity({
      type: 'MTEXT',
      layerId,
      geometry: { insertionPoint: { x: landing.x + (dx >= 0 ? 40 : -40), y: landing.y + height * 0.5, z: landing.z || 0 }, direction: { x: 1, y: 0, z: 0 }, extrusion: { x: 0, y: 0, z: 1 } },
      attributes: { text: noteText, height, rotation: 0, attachmentPoint: dx >= 0 ? 1 : 3, width: Math.max(1200, noteText.length * height * 0.8) },
      state: { generated: true, modified: true },
    });
    const cmd = new CompositeCadCommand([new AddEntityCommand(leader), new AddEntityCommand(mtext)], 'ADD_LEADER', 'Create Leader Callout');
    return finishNativeMacro(commitNativeMacro(session,cmd,ctx),res=>{renderer?.renderCadModel?.(res.renderModel,{autoFit:false});ctx.lastPoint={...landing};ctx.lastEntities=createdWorkspaceEntities(session,res);return {cadEntity:ctx.lastEntities[0],cadEntities:ctx.lastEntities,renderModel:res.renderModel,message:`CAD LEADER created ("${noteText}")`};});
  }

  if (cmdName === 'HATCH') {
    const cleanVals = values.filter((v) => !/^SOLID$/i.test(v));
    const isSolid = values.some((v) => /^SOLID$/i.test(v)) || String(opts.PATTERN || '').toUpperCase() === 'SOLID' || Boolean(opts.SOLID);
    const patternName = String(opts.PATTERN || (isSolid ? 'SOLID' : 'ANSI31'));
    const angle = Number(opts.ANGLE ?? 45);
    const scale = Number(opts.SCALE ?? 1) || 1;
    let boundaryPts = [];
    let elev = 0;

    const selId = !cleanVals.length ? (session.selectionManager?.getIds?.()?.[0] || '') : '';
    const entityRef = cleanVals.length === 1 ? cleanVals[0] : selId;
    if (entityRef && doc.getEntity(entityRef)) {
      const ent = doc.getEntity(entityRef);
      if (ent.type === 'CIRCLE' && ent.geometry?.center && ent.geometry?.radius > 0) {
        boundaryPts = buildRegularPolygonVertices(ent.geometry.center, { x: ent.geometry.center.x + ent.geometry.radius, y: ent.geometry.center.y }, 48);
      } else if (Array.isArray(ent.geometry?.vertices) && ent.geometry.vertices.length >= 3) {
        boundaryPts = ent.geometry.vertices.map((v) => ({ x: v.x, y: v.y, z: v.z ?? ent.geometry.elevation ?? 0 }));
        elev = ent.geometry.elevation ?? 0;
      }
    } else if (cleanVals.length >= 3) {
      boundaryPts = resolvePointSequence(cleanVals, opts, ctx).points;
    }

    if (boundaryPts.length < 3) throw new Error('HATCH requires boundary entityId or >= 3 polygon points');
    const hatch = new DxfEntity({
      type: 'HATCH',
      layerId,
      geometry: { boundaries: [{ points: boundaryPts }], elevation: elev },
      attributes: { patternName, isSolid, angle, scale },
      state: { generated: true, modified: true },
    });
    return commitEntity(target, hatch, ctx, `CAD HATCH (${patternName}) created`, { lastPoint: boundaryPts.at(-1) });
  }

  if (cmdName === 'BLOCK') {
    if (!values.length) throw new Error('BLOCK requires name: BLOCK <name> [ids...] [BASE=x,y]');
    const blockName = values[0];
    const base = opts.BASE ? parseCadPoint(opts.BASE, { x: 0, y: 0, z: 0 }) : { x: 0, y: 0, z: 0 };
    const selIds = session.selectionManager?.getIds?.() || [];
    const targetIds = values.slice(1).length
      ? values.slice(1).flatMap((v) => String(v).split(',')).map((s) => s.trim()).filter(Boolean)
      : (selIds.length ? selIds : (ctx.lastEntities || []).map((e) => e?.id).filter(Boolean));
    if (!targetIds.length) throw new Error('BLOCK requires selected or listed entity IDs');
    const cmd = new CreateBlockCommand(blockName, targetIds, base, { layerId });
    return finishNativeMacro(commitNativeMacro(session,cmd,ctx),res=>{const committed=committedWorkspaceCommand(session,cmd);renderer?.renderCadModel?.(res.renderModel,{autoFit:false});ctx.lastPoint={...base};ctx.lastEntities=committed.createdEntity?[committed.createdEntity]:[];return {cadEntity:committed.createdEntity,cadBlock:committed.createdBlock,renderModel:res.renderModel,message:`CAD BLOCK '${blockName}' created (${targetIds.length} entities)`};});
  }

  if (cmdName === 'INSERT') {
    if (values.length < 2) throw new Error('INSERT requires blockName and point: INSERT <name> x,y [ROT=0] [SCALE=1]');
    const blockName = values[0];
    if (!doc.getBlock(blockName)) throw new Error(`Unknown DXF block: ${blockName}`);
    const pt = parseCadPoint(values[1], ctx.lastPoint || { x: 0, y: 0, z: 0 });
    const rot = Number(opts.ROT ?? opts.ANGLE ?? 0) || 0;
    const scale = Number(opts.SCALE ?? 1) || 1;
    const ins = new DxfEntity({
      type: 'INSERT',
      layerId,
      geometry: { insertionPoint: pt, scale: { x: scale, y: scale, z: scale }, rotation: rot },
      attributes: { blockName },
      state: { generated: true, modified: true },
    });
    return commitEntity(target, ins, ctx, `CAD INSERT '${blockName}' at (${Math.round(pt.x)}, ${Math.round(pt.y)})`, { lastPoint: pt });
  }

  if (cmdName === 'LAYISO' || cmdName === 'LAYOFF' || cmdName === 'LAYON' || cmdName === 'LAYCUR') {
    if (cmdName === 'LAYCUR') {
      const targetLayer = values[0] || session.getEntity(session.selectionManager?.getIds?.()?.[0])?.layerId || '0';
      if (!doc.getLayer(targetLayer)) throw new Error(`Layer not found: ${targetLayer}`);
      session.setActiveLayer?.(targetLayer);
      target.coordinator?.layerManager?.refresh?.();
      return { message: `LAYCUR: active layer set to '${targetLayer}'` };
    }
    const selLayers = [...new Set((session.selectionManager?.getIds?.() || []).map((id) => doc.getEntity(id)?.layerId).filter(Boolean))];
    const options = { live: !!ctx[ASYNC_ROUTE_CONTEXT] };
    const names = values.length ? values : (selLayers.length ? selLayers : [session.activeLayer || '0']);
    const result = cmdName === 'LAYON' ? turnAllLayersOn(doc, session, options) : (cmdName === 'LAYISO' ? isolateLayers(doc, names, session, options) : turnOffLayers(doc, names, session, options));
    return finishNativeMacro(result, () => {
      renderer?.renderCadModel?.(session.renderModel, { autoFit: false });
      target.coordinator?.layerManager?.refresh?.();
      return { message: `${cmdName} applied (${names.join(', ')})`, renderModel: session.renderModel, layers: names };
    });
  }

  if (cmdName === 'SECTIONPROPS' || cmdName === 'SECTIONCSV' || cmdName === 'SECTIONJSON') {
    const reqIds = values.flatMap((x) => String(x).split(',')).map((s) => s.trim()).filter(Boolean);
    const ids = reqIds.length ? reqIds : (session.selectionManager?.getIds?.()?.length ? session.selectionManager.getIds() : (target.coordinator?.inspectorController?.selectedEntities?.map((e) => e.id).filter(Boolean) || ctx.lastEntities?.map((e) => e?.id).filter(Boolean) || []));
    if (!ids.length) throw new Error(`${cmdName} requires entity IDs or active selection`);
    const selected = ids.map((id) => doc.getEntity(id)), valid = selected.filter(Boolean);
    const options = { densityKgM3: opts.DENSITY, mmPerUnit: opts.MM_PER_UNIT };
    const report = sectionPropertyReport(valid, doc, options);
    if (selected.some((e) => !e)) { report.issues.push({ code: 'missing-source-entity' }); report.properties = null; report.physical = null; }
    if (cmdName === 'SECTIONPROPS' && report.properties) target.coordinator?.inspectorController?._showSectionProperties?.(valid, options);
    const delivery = cmdName === 'SECTIONPROPS' ? null : exportSectionProperties(report, cmdName === 'SECTIONJSON' ? 'json' : 'csv');
    return { message: report.properties ? `Section area=${report.properties.area} ${report.unit}²` : `Section: ${report.issues.map((x) => x.code).join(', ')}`, report, ...(delivery ? { delivery } : {}) };
  }

  if (cmdName === 'EXPORTCSV' || cmdName === 'CSV' || cmdName === 'EXPORTJSON' || cmdName === 'SCHEDULE' || cmdName === 'BOM') {
    const selEnts = (session.selectionManager?.getIds?.() || []).map((id) => doc.getEntity(id)).filter(Boolean);
    const targetList = selEnts.length ? selEnts : doc.entities.filter((e) => !e.state?.deleted);
    if (cmdName === 'EXPORTCSV' || cmdName === 'CSV') {
      const csv = exportToCsv(targetList, undefined, doc);
      return { message: `EXPORTCSV: Exported properties for ${targetList.length} entity(s)`, count: targetList.length, csv };
    }
    if (cmdName === 'EXPORTJSON') {
      const json = exportToJson(targetList, undefined, doc);
      return { message: `EXPORTJSON: Exported properties for ${targetList.length} entity(s)`, count: targetList.length, json };
    }
    const summary = buildScheduleSummary(targetList, doc);
    return { message: `SCHEDULE: ${summary.sourceEntityCount} source entities / ${summary.totalEntities} rows | Length=${summary.totalLength.toFixed(1)} ${summary.unit} | Area=${summary.totalArea.toFixed(1)} ${summary.unit}²`, summary };
  }

  if (cmdName === 'SELALL' || cmdName === 'SELECTALL') {
    if (target.coordinator?.selectAllVisible) {
      const count = target.coordinator.selectAllVisible();
      return { message: `SELALL: Selected ${count ?? (session.selectionManager?.getIds?.()?.length || 0)} visible entity(s)` };
    }
    const visibleIds = doc.entities.filter((e) => !e.state?.deleted && !doc.getLayer(e.layerId || '0')?.off && !doc.getLayer(e.layerId || '0')?.frozen).map((e) => e.id);
    session.selectionManager?.select?.(visibleIds);
    return { message: `SELALL: Selected ${visibleIds.length} visible entity(s)`, count: visibleIds.length };
  }

  if (cmdName === 'LA' || cmdName === 'LAYERS') {
    target.coordinator?.layerManager?.toggle?.();
    const layers = [...(doc.layers?.values?.() || doc.layers || [])].map((l) => `${l.name} (${l.off ? 'off' : 'on'}${l.frozen ? ', frozen' : ''}, ACI ${l.colorIndex ?? 7})`);
    return { message: `CAD Layers: ${layers.length}`, lines: layers };
  }

  if (cmdName === 'CUT') {
    if (target.coordinator?.cutSelection) {
      return finishNativeMacro(target.coordinator.cutSelection(), (res) => ({ message: res ? 'CUT applied to selection' : 'CUT: Nothing selected', ok: Boolean(res) }));
    }
    const ids = session.selectionManager?.getIds?.() || [];
    if (!ids.length) throw new Error('CUT requires an active selection');
    return finishNativeMacro(commitNativeMacro(session, new DeleteEntitiesCommand(ids), ctx), (res) => {
      renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
      session.selectionManager?.clear?.();
      return { message: `CUT removed ${ids.length} entity(s)`, cadEntities: [] };
    });
  }

  if (cmdName === 'LIST') {
    const want = values[0] ? values[0].toUpperCase() : null;
    const list = doc.entities.filter((e) => !e.state?.deleted && (!want || e.type === want));
    const shown = list.slice(0, 50).map((e) => `${e.handle || e.id}  ${e.type}  layer=${e.layerId}`);
    if (list.length > 50) shown.push(`... truncated at 50 of ${list.length}; filter by TYPE or use INSPECT <id>`);
    return { message: `CAD ${want || 'ENTITIES'}: ${list.length}${list.length > 50 ? ' (showing first 50)' : ''}`, lines: shown, truncated: list.length > 50 };
  }

  return null;
}
