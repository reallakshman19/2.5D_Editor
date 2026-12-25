import {nativeBarAction,committedBarCommand,nativeBarSave} from './cad-command-bar-native-action.js';
import {finishNativeAction} from '../../renderer/cad-interactive-transaction.js';
import {COMMON_PALETTE} from '../shared-palette-intents.js';
import {commands,findCommand,wordHelp} from '../../commands/index.js';
import {isTypedPoint} from '../../../hud/hud-typed-point.js';
import {openingTool} from '../tool-opening.js';
import {submitCommandBarMacro} from './cad-command-macro-dispatch.js';
import {runDraftingAidCommand} from './cad-drafting-aid-commands.js';
import {BooleanRegionCommand,EditInsertAttributesCommand} from '../../../core/commands/cad/index.js';
/**
 * js/ui/cad/cad-command-bar.js
 *
 * Inline Precision CAD Command & Coordinate Bar (#hifi-cad-cmdbar).
 * - When an interactive CAD tool is active: feeds parsed precision coordinates
 *   (x,y, @dx,dy, @dist<angle, X.. Y..), scalar radii/params, and C/CLOSE/DONE directly
 *   into the active CAD controller.
 * - When idle: forwards full command lines to MacroTerminal.executeInputLine()
 *   so Macro Terminal & the CAD command bar share execution & history cleanly.
 */

import { parseDraftCommandOrThrow } from '../../../editor/draft-command-parser.js';
import { buildScheduleSummary, exportToCsv, exportToJson, buildSectionPropertyReport,exportSectionProperties,downloadBlob } from './cad-property-exporter.js';

// What a command of the list means for the drawing itself, when no page is attached (tests).
const KINDS=[[/^onShowHudInsertMode$/,'insert','activateInsertTool'],[/^onActivateModifyTool$/,'modify','activateModifyTool'],[/^onActivateAnnotateTool$/,'annotate','activateAnnotateTool'],[/^onShowHud/,'draft','activateDraftTool']];
const CONVERT={'auto-bend':'AUTO_BEND','auto-tee':'AUTO_TEE',ocr:'OCR_CONVERT'};
// Words that a running tool understands itself. They never start another command.
const OWN_WORDS=/^(CLOSE|DONE|FINISH|END|SOLID|ANSI31|RECT|POLAR)$/;

export class CadCommandBar {
  constructor({
    container = null,
    promptEl = null,
    inputEl = null,
    coordinator = null,
    getMacroTerminal = null,
    setViewerStatus = null,
    getHudApi = null,
  } = {}) {
    this.container = container;
    this.promptEl = promptEl;
    this.inputEl = inputEl;
    this.coordinator = coordinator;
    this.getMacroTerminal = getMacroTerminal || (() => null);
    this.setViewerStatus = setViewerStatus || (() => {});
    // WT-01 SP-11: the Piping Smart 2D HUD route Line tool takes typed points from this bar.
    this.getHudApi = getHudApi || (() => (typeof window !== 'undefined' ? window.__hudApi : null));

    this.history = [];
    this.historyIndex = -1;
    this.lastPoint = { x: 0, y: 0, z: 0 };

    this.routed = false; // the focus came here with a letter typed over the canvas
    this._onKeyDown = this._handleKeyDown.bind(this);
    this.attach();
  }

  attach() {
    if (this.inputEl) this.inputEl.addEventListener('keydown', this._onKeyDown);
  }

  destroy() {
    if (this.inputEl) this.inputEl.removeEventListener('keydown', this._onKeyDown);
  }

  setPrompt(text) {
    if (!this.promptEl) return;
    const clean = String(text || '').trim();
    if (!clean) {
      this.promptEl.textContent = '›';
      this.promptEl.title = 'Ready for CAD coordinates or Macro command';
      return;
    }
    const short = clean.length > 44 ? `${clean.slice(0, 41)}...` : clean;
    this.promptEl.textContent = `${short} ›`;
    this.promptEl.title = clean;
  }

  /** A letter or number typed over the canvas starts here. Nothing given: only go to the line, to write in it. */
  type(text = '') {
    const input = this.inputEl;
    if (!input || input.checkVisibility?.() === false) return;
    input.focus({ preventScroll: true });
    this.routed = Boolean(text);
    if (!text) return;
    input.value = text;
    input.setSelectionRange?.(text.length, text.length);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  _handleKeyDown(ev) {
    if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      this.historyIndex = Math.min(this.historyIndex + 1, this.history.length - 1);
      this.inputEl.value = this.history[this.historyIndex] || '';
      return;
    }
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      this.historyIndex = Math.max(this.historyIndex - 1, -1);
      this.inputEl.value = this.historyIndex >= 0 ? this.history[this.historyIndex] : '';
      return;
    }
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation?.();
      if (this.inputEl.value) {
        this.inputEl.value = '';
        if (this.routed) this.inputEl.blur();
      } else {
        if (!this.coordinator?.hasDocument?.()) commands.cancel();
        this.coordinator?._deactivateAllTools?.();
        this.coordinator?._ctx?.clearActiveToolUi?.();
        this.coordinator?._ctx?.syncCadHud?.('',null);
        this.inputEl.blur();
      }
      return;
    }
    if (ev.key !== 'Enter') return;

    ev.preventDefault();
    ev.stopPropagation?.();
    const raw = String(this.inputEl.value || '').trim();
    if (raw) {
      this.history.unshift(raw);
      this.historyIndex = -1;
      this.inputEl.value = '';
    }
    // Typed over the canvas: the line lets go again, before a window can open that would give the focus back to it.
    if (this.routed) this.inputEl.blur?.();
    this.routed = this.started = false;
    const result=this.submit(raw);
    // The next numbers belong to the tool that was started.
    if (this.started) this.inputEl.blur?.();
    if(result?.catch)void result.catch(error=>this.setViewerStatus(error.message,'error'));
  }

  _submitMacro(raw){return submitCommandBarMacro(this.getMacroTerminal?.(),raw,this.setViewerStatus);}

  submit(rawInput) {
    const raw = String(rawInput || '').trim();
    const coord = this.coordinator;
    const draft = coord?.draftController;
    const insert = coord?.insertController;
    const annotate = coord?.annotateController;
    const modify = coord?.modifyController;

    // 0. The name of another command ends the running tool. C first closes an outline, and U never throws away what is half drawn.
    const writes=/^(MTEXT|LEADER)$/i.test(annotate?.activeTool||'');
    const word=raw.toUpperCase(), owned=word==='U' || (word==='C' ? Boolean(/^(line|polyline|spline)$/i.test(draft?.activeTool||'') && draft.anchorPoint) || modify?.utilityController?.activeTool==='AREA' : OWN_WORDS.test(word));
    if (!owned && !writes && [draft,insert,annotate,modify].some(c=>c?.isToolActive?.()) && findCommand(raw,'draw')?.command) {
      coord?._deactivateAllTools?.();
      return this._tryIdleCadCommand(raw);
    }

    // 1. Active Draft tool (Line, Polyline, Spline, Circle, Arc)
    if (draft?.isToolActive?.()) {
      const upper = raw.toUpperCase();
      if (upper === 'C' || upper === 'CLOSE') {
        return finishNativeAction(draft.commitActiveChain(true),res=>({ok:res!==null,mode:'draft-close'}));
      }
      if (!raw || upper === 'DONE' || upper === 'FINISH' || upper === 'END') {
        return finishNativeAction(draft.commitActiveChain(false),res=>({ok:res!==null,mode:'draft-finish'}));
      }
      const anchor = draft.anchorPoint || this.lastPoint;
      if (draft.activeTool === 'polygon') {
        const sidesMatch = raw.match(/^(?:[SN]\s*=\s*)?(\d+)$/i);
        if (sidesMatch && (!draft.anchorPoint || /^[SN]\s*=/i.test(raw))) {
          const sides = draft.setPolygonSides(Number(sidesMatch[1]));
          return { ok: true, mode: 'polygon-sides', sides };
        }
      }
      const scalarMatch = raw.match(/^(?:R\s*=\s*)?([+-]?\d+(?:\.\d+)?)$/i);
      if (draft.activeTool === 'circle' && draft.anchorPoint && scalarMatch) {
        const radius = Number(scalarMatch[1]);
        if (radius > 0) {
          const edgePt = { x: anchor.x + radius, y: anchor.y, z: anchor.z || 0 };
          return finishNativeAction(draft.handlePointClick(edgePt),res=>{const ok=res!==false&&res!==null;if(ok)this.lastPoint={...anchor};return {ok,mode:'circle-radius',radius};});
        }
      }
      try {
        const parsed = parseDraftCommandOrThrow(raw, anchor, { axisLock: 'X' });
        return finishNativeAction(draft.handlePointClick(parsed.toPoint),res=>{const ok=res!==false&&res!==null;if(ok)this.lastPoint={...parsed.toPoint};return {ok,mode:'draft-point',point:parsed.toPoint};});
      } catch (err) {
        if (/^(?:LINE|POLYLINE|PLINE|RECTANGLE|RECT|RECTANG|POLYGON|CIRCLE|ARC|ELLIPSE|SPLINE|RAY|XLINE|MTEXT|TEXT|VALVE|FLANGE|TEE|SUPPORT|PIPE|ELBOW|REDUCER|UNDO|REDO|FIT|ZE|ORTHO|POLAR|SNAP|OSNAP|LAYERS|LA)\b/i.test(raw)) {
          coord?._deactivateAllTools?.();
          return this._tryIdleCadCommand(raw) || this._submitMacro(raw);
        }
        this.setViewerStatus(`Invalid coordinate: ${err.message}`, 'error');
        return { ok: false, error: err.message };
      }
    }

    // 2. Active Insert tool
    if (insert?.isToolActive?.()) {
      if (!raw) return null;
      const rotKv = raw.match(/^(?:ROT|R)\s*=\s*([+-]?\d+(?:\.\d+)?)$/i);
      if (rotKv) {
        insert.manualAngleOffset = Number(rotKv[1]) || 0;
        this.setViewerStatus(`${insert.activeBlockName || insert.activeComponent} rotation offset: ${insert.manualAngleOffset}°`, 'active');
        return { ok: true, mode: 'insert-rot' };
      }
      try {
        const parsed = parseDraftCommandOrThrow(raw, this.lastPoint, { axisLock: 'X' });
        return finishNativeAction(insert.processAction(null,parsed.toPoint),ent=>{if(ent)this.lastPoint={...parsed.toPoint};return {ok:Boolean(ent),mode:'insert-point',entity:ent};});
      } catch (err) {
        this.setViewerStatus(`Insert input error: ${err.message}`, 'error');
        return { ok: false, error: err.message };
      }
    }

    // 3. Active Annotate tool (Dim Linear / Aligned / MText)
    if (annotate?.isToolActive?.()) {
      if (!raw) return null;
      const aTool = String(annotate.activeTool).toUpperCase();
      if (aTool === 'HATCH') {
        const up = raw.toUpperCase();
        if (up === 'SOLID' || up === 'ANSI31') {
          annotate.hatchSolid = up === 'SOLID';
          annotate.hatchPattern = up;
          annotate._updatePrompt?.();
          return { ok: true, mode: 'hatch-pattern', pattern: up };
        }
      }
      if ((aTool === 'MTEXT' || aTool === 'LEADER') && !/^[+-]?@?[\d.]/.test(raw)) {
        const cleanText = raw.replace(/^(?:TEXT|T)\s*=\s*/i, '').replace(/^["']|["']$/g, '');
        annotate.setPendingText?.(aTool, cleanText);
        this.setViewerStatus(`${aTool}: Text set to "${cleanText}" [Esc: Cancel]`, 'active');
        return { ok: true, mode: `${aTool.toLowerCase()}-text` };
      }
      try {
        const base = annotate.points?.at?.(-1) || this.lastPoint;
        const parsed = parseDraftCommandOrThrow(raw, base, { axisLock: 'X' });
        return finishNativeAction(annotate.processAction(parsed.toPoint),res=>{const ok=res!==null&&res?.ok!==false;if(ok)this.lastPoint={...parsed.toPoint};return {ok,mode:'annotate-point',res};});
      } catch (err) {
        this.setViewerStatus(`Annotate input error: ${err.message}`, 'error');
        return { ok: false, error: err.message };
      }
    }

    // 4. Active Transform tool (MOVE, COPY, ROTATE, SCALE, STRETCH, MIRROR)
    const tc = modify?.transformController;
    if (tc?.activeTool) {
      if (!raw) return null;
      const axes=tc.step===2&&tc.activeTool==='SCALE'?raw.match(/^XYZ\s*=\s*([^,]+),([^,]+)(?:,([^,]+))?$/i):null;
      if(axes){try{return finishNativeAction(tc.executeScalarParam({x:Number(axes[1]),y:Number(axes[2]),z:Number(axes[3]??1)}),res=>({ok:Boolean(res),mode:'transform-scale',res}));}catch(err){this.setViewerStatus(err.message,'error');return {ok:false,error:err.message};}}
      const scalarMatch = raw.match(/^([+-]?\d+(?:\.\d+)?)$/);
      if (tc.step === 2 && scalarMatch && ['ROTATE', 'SCALE'].includes(tc.activeTool)) {
        const toolLabel = String(tc.activeTool).toLowerCase();
        return finishNativeAction(tc.executeScalarParam(Number(scalarMatch[1])),res=>({ok:Boolean(res),mode:`transform-${toolLabel}`,res}));
      }
      if (tc.step >= 1) {
        try {
          const base = tc.basePoint || this.lastPoint;
          const parsed = parseDraftCommandOrThrow(raw, base, { axisLock: 'X' });
          const beforeStep = tc.step;
          return finishNativeAction(tc.processAction(null, parsed.toPoint, { exact: true }), res => {
            const ok = beforeStep === 1 || Boolean(res);
            if (ok) this.lastPoint = { ...parsed.toPoint };
            return { ok, mode: 'transform-point', point: parsed.toPoint, res };
          });
        } catch (err) {
          this.setViewerStatus(`Transform input error: ${err.message}`, 'error');
          return { ok: false, error: err.message };
        }
      }
      this.setViewerStatus(`${tc.activeTool}: Select entity or drag marquee on canvas first [Esc: Cancel]`, 'active');
      return { ok: false, mode: 'transform-select-required' };
    }

    // 5. Active Modify / Auto-Bend parameter entry (FILLET R, CHAMFER D, OFFSET D, AUTO_BEND R)
    if (modify?.activeTool && ['FILLET', 'CHAMFER', 'OFFSET'].includes(modify.activeTool)) {
      const m = raw.match(/^(?:[RD]\d?\s*=\s*)?([+-]?\d+(?:\.\d+)?)$/i);
      if (m) {
        const val = Number(m[1]);
        if (modify.activeTool === 'FILLET') modify.setParam('filletRadius', Math.max(0, val));
        else if (modify.activeTool === 'OFFSET') modify.setParam('offsetDistance', Math.max(0.1, val));
        else { modify.setParam('chamferDist1', Math.max(0, val)); modify.setParam('chamferDist2', Math.max(0, val)); }
        return { ok: true, mode: 'modify-param', val };
      }
    }
    if (modify?.routingModifyController?.activeTool === 'AUTO_BEND') {
      const m = raw.match(/^(?:R\s*=\s*)?([+-]?\d+(?:\.\d+)?)$/i);
      if (m) {
        const val = Number(m[1]);
        if (val > 0) {
          modify.routingModifyController.setBendRadius(val);
          return { ok: true, mode: 'autobend-radius', val };
        }
      }
    }

    // 5b. Active Utility Inquiry / Pattern tool (DIST, AREA, ARRAY)
    const uc = modify?.utilityController;
    if (uc?.activeTool === 'DIST') {
      if (!raw) return null;
      try {
        const base = uc.firstPoint || this.lastPoint;
        const parsed = parseDraftCommandOrThrow(raw, base, { axisLock: 'X' });
        const res = uc.processAction(null, parsed.toPoint);
        this.lastPoint = { ...parsed.toPoint };
        return { ok: true, mode: 'utility-dist', point: parsed.toPoint, res };
      } catch (err) {
        this.setViewerStatus(`DIST input error: ${err.message}`, 'error');
        return { ok: false, error: err.message };
      }
    }

    if (uc?.activeTool === 'AREA') {
      const upper = raw.toUpperCase();
      if (!raw || upper === 'C' || upper === 'CLOSE' || upper === 'DONE' || upper === 'END') {
        const res = uc.finishAreaContour?.();
        if (!res) this.setViewerStatus('AREA: Need at least 3 vertices or click a closed entity', 'idle');
        return { ok: Boolean(res), mode: 'utility-area-finish', res };
      }
      try {
        const base = uc.areaPoints?.at?.(-1) || this.lastPoint;
        const parsed = parseDraftCommandOrThrow(raw, base, { axisLock: 'X' });
        const res = uc.processAction(null, parsed.toPoint);
        this.lastPoint = { ...parsed.toPoint };
        return { ok: true, mode: 'utility-area-point', point: parsed.toPoint, res };
      } catch (err) {
        this.setViewerStatus(`AREA input error: ${err.message}`, 'error');
        return { ok: false, error: err.message };
      }
    }

    if (uc?.activeTool === 'ARRAY' && uc.step === 2) {
      if (!raw) return null;
      try {
        const parts = raw.split(/\s+/);
        const mode = String(parts[0] || '').toUpperCase();
        let params;
        if (mode === 'RECT') {
          params = { mode: 'RECT', rows: Number(parts[1]), cols: Number(parts[2]), rowSpacing: Number(parts[3] ?? 0), colSpacing: Number(parts[4] ?? 0) };
        } else if (mode === 'POLAR') {
          const center = parseDraftCommandOrThrow(parts[2] || '0,0', this.lastPoint, { axisLock: 'X' }).toPoint;
          const fillAngleDeg = parts[3] && !/NOROTATE/i.test(parts[3]) ? Number(parts[3]) : 360;
          const rotateItems = !parts.some((p) => /NOROTATE/i.test(p));
          params = { mode: 'POLAR', count: Number(parts[1]), center, fillAngleDeg, rotateItems };
        } else {
          throw new Error('Use RECT rows cols rowSpacing colSpacing OR POLAR count cx,cy [angle]');
        }
        return finishNativeAction(uc.executeArray?.(params),res=>{if(res?.ok)coord?._ctx?.clearActiveToolUi?.();return {ok:Boolean(res?.ok),mode:'utility-array',res};});
      } catch (err) {
        this.setViewerStatus(`ARRAY input error: ${err.message}`, 'error');
        return { ok: false, error: err.message };
      }
    }

    // 5a. The tool that was just started is still loading: its points wait for it.
    if (openingTool() && isTypedPoint(raw)) return openingTool().then(() => this.submit(raw));

    // 5b. HUD route Line tool (Piping Smart 2D): x,y,z or @dx,dy,dz is its next point; Enter or C ends it.
    const hud = this.getHudApi?.();
    if (/^(|C|CLOSE|DONE)$/i.test(raw) && hud?.getState?.()?.pathOwner && hud.getState().draftPoints?.length) return finishNativeAction(hud.finishPath(), ok => ({ ok, mode: 'path-finish' }));
    if (!raw) return null;
    if ((hud?.getState?.()?.mode === 'line-draw' || hud?.getState?.()?.pathOwner && hud.getState().mode === 'planar-guide') && isTypedPoint(raw)) {
      return finishNativeAction(hud.submitTypedPoint(raw), res => {
        if (res?.ok) { this.lastPoint = { ...res.point }; this.setViewerStatus(`Point accepted (${[res.point.x, res.point.y, res.point.z].map(v => Math.round(v * 100) / 100).join(', ')})`, 'active'); }
        else if (res?.error) this.setViewerStatus(`Line point not accepted: ${res.error}`, 'error');
        return { ok: Boolean(res?.ok), mode: 'hud-line-point', point: res?.point };
      });
    }

    // 6. Idle CAD Tool & Drafting Aid Launcher (single-keyword or aid toggle)
    const idleRes = this._tryIdleCadCommand(raw);
    if (idleRes) return idleRes;

    // 7. Idle or explicit Macro Command -> delegate straight to MacroTerminal!
    return this._submitMacro(raw);
  }

  _tryIdleCadCommand(raw) {
    const coord = this.coordinator;
    const tokens = String(raw || '').trim().split(/\s+/);
    let cmd = tokens[0]?.toUpperCase();
    if (!cmd) return null;
    if (tokens.length === 1) {
      const mode = commands.mode() || (coord?.hasDocument?.() ? 'draw' : 'model'), found = findCommand(cmd, mode), run = found?.command?.runs[mode];
      if (found && !run) {
        this.setViewerStatus(wordHelp(found), 'active');
        return { ok: false, mode: 'which-command', choices: (found.choices || [found.elsewhere]).map((c) => c.id) };
      }
      if (run?.startsWith('word:')) cmd = run.slice(5);
      else if (run) return this._start(found.command, mode);
    }
    // A whole line such as LINE 0,0 1000,0 opens a drawing first. START= and the like belong to the model.
    if (tokens.length > 1 && !/=/.test(raw) && !coord?.hasDocument?.() && findCommand(cmd, 'draw')?.command?.runs.draw.startsWith('tool:')) commands.startDrawing();
    if (!coord?.hasDocument?.()) return null;

    const draftingAid = runDraftingAidCommand(coord, cmd, tokens);
    if (draftingAid !== undefined) return draftingAid;

    if ((cmd === 'BLOCK' || cmd === 'BDEF') && tokens.length >= 2) {
      const name = tokens[1];
      let basePoint = null;
      if (tokens[2]) {
        try { basePoint = parseDraftCommandOrThrow(tokens[2], this.lastPoint, { axisLock: 'X' }).toPoint; } catch (_) {}
      }
      const created = coord.createBlockFromSelection?.(name, basePoint);
      return finishNativeAction(created,block=>({ok:Boolean(block),mode:'cad-block',block}));
    }

    if (cmd === 'INSERT' && tokens.length >= 2) {
      const targetName = tokens[1];
      const upperSym = targetName.toUpperCase();
      if (tokens.length === 2) {
        const ok = coord.activateBlockInsertTool?.(targetName)
          || (['VALVE', 'FLANGE', 'TEE', 'SUPPORT'].includes(upperSym) && coord.activateInsertTool?.(upperSym));
        return { ok: Boolean(ok), mode: 'cad-insert-activate', blockName: targetName };
      }
      const coordTok = tokens.slice(2).find((t) => !/^(?:ROT|R|SCALE|S)=/i.test(t));
      const rotTok = tokens.find((t) => /^(?:ROT|R)=/i.test(t));
      const scaleTok = tokens.find((t) => /^(?:SCALE|S)=/i.test(t));
      const rot = rotTok ? Number(rotTok.split('=')[1]) || 0 : 0;
      const scale = scaleTok ? Number(scaleTok.split('=')[1]) || 1 : 1;
      if (coordTok) {
        const pt = parseDraftCommandOrThrow(coordTok, this.lastPoint, { axisLock: 'X' }).toPoint;
        const ent=(coord.session||coord.insertController?.cadSession)?.document?.getBlock(targetName)?coord.insertController?.insertBlock?.(targetName,pt,rot,scale):(['VALVE','FLANGE','TEE','SUPPORT'].includes(upperSym)?coord.insertController?.insertComponent?.(upperSym,pt,rot):null);
        return finishNativeAction(ent,entity=>{if(entity)this.lastPoint={...pt};return {ok:Boolean(entity),mode:'cad-insert-direct',entity};});
      }
    }

    if(cmd==='ATTEDIT'){
      const session=coord.session||coord.cadSession,selected=coord.inspectorController?.selectedEntities||[];
      try{if(selected.length!==1||selected[0].type!=='INSERT')throw Error('Select one INSERT');
        const value=tokens.slice(1).join(' '),at=value.indexOf('=');if(at<1)throw Error('ATTEDIT TAG=value');
        return nativeBarAction(session,new EditInsertAttributesCommand(selected[0].id,{[value.slice(0,at)]:value.slice(at+1)}),res=>{coord._ctx?.renderer?.renderCadModel?.(res.renderModel,{autoFit:false});this.setViewerStatus('Attribute updated','ok');return {ok:true,mode:'cad-attribute-edit'};},err=>{this.setViewerStatus(err.message,'info');return {ok:false,error:err.message};});
      }catch(err){this.setViewerStatus(err.message,'info');return {ok:false,error:err.message};}
    }
    if(cmd==='BOOLEAN'||['UNION','INTERSECT','SUBTRACT','XOR'].includes(cmd)){
      const session=coord.session||coord.cadSession;
      const op=cmd==='BOOLEAN'?String(tokens[1]||'union').toLowerCase():({UNION:'union',INTERSECT:'intersection',SUBTRACT:'difference',XOR:'xor'})[cmd];
      const selected=coord.inspectorController?.selectedEntities||[];
      try{
        if(selected.length!==2)throw Error('Select two closed source entities; for subtraction select the retained region first');
        const command=new BooleanRegionCommand([selected[0].id],[selected[1].id],op);
        const selection=session.selectionManager.getIds();
        return nativeBarAction(session,command,res=>{const out=(res.changeSet?.added||[]).map(e=>session.getEntity(e.entityId)).filter(Boolean);if(!out.length){this.setViewerStatus('Boolean '+op+': no boundary generated; original operands retained','info');return {ok:true,mode:'cad-boolean',result:null,entityIds:[]};}const committed=committedBarCommand(session,command);
          coord._ctx?.renderer?.renderCadModel?.(res.renderModel,{autoFit:false});
          if(out.length&&JSON.stringify(session.selectionManager.getIds())===JSON.stringify(selection))coord._applySelection?.(out,'Boolean '+op+': '+out.length+' native boundary entities');
          this.setViewerStatus('Boolean '+op+': area '+committed.result.area.toPrecision(8)+' (drawing units²); original operands retained','ok');
          return {ok:true,mode:'cad-boolean',result:committed.result,entityIds:out.map(e=>e.id)};},err=>{this.setViewerStatus(err.message,'info');return {ok:false,error:err.message};});
      }catch(err){this.setViewerStatus(err.message,'info');return {ok:false,error:err.message};}
    }
    if(cmd==='SAVEASR12'||cmd==='SAVEASVERSION'){
      const session=coord.session||coord.cadSession;
      try{
        const version=cmd==='SAVEASR12'?'AC1009':String(tokens[1]||'').toUpperCase(),format=String(tokens[cmd==='SAVEASR12'?1:2]||'ascii').toLowerCase();
        const name=String(session.sourceName||'drawing.dxf').replace(/\.dxf$/i,'')+'-'+version+'.dxf';
        return nativeBarSave(session,name,{version,format},result=>{if(result.versionReport){const report=result.versionReport;downloadBlob(JSON.stringify(report,null,2),name.replace(/\.dxf$/i,'')+'-conversion-report.json','application/json');this.setViewerStatus('R12 compatibility export: '+report.converted+' converted, '+report.omitted+' omitted, '+report.issues.length+' notices; see conversion report',result.error?'error':'info');}
        else this.setViewerStatus(result.error||('Compatible version upgrade '+version+' — '+result.delivery),result.error?'error':'ok');
        return {ok:!result.error,mode:'cad-save-version',result};},err=>{this.setViewerStatus(err.message,'error');return {ok:false,error:err.message};});
      }catch(err){this.setViewerStatus(err.message,'error');return {ok:false,error:err.message};}
    }
    if(cmd==='SAVEASASCII'||cmd==='SAVEASBINARY'){
      const session=coord.session||coord.cadSession,format=cmd==='SAVEASBINARY'?'binary':'ascii';
      try{const name=tokens.slice(1).join(' ')||String(session.sourceName||'drawing.dxf').replace(/\.dxf$/i,'')+'-'+format+'.dxf';
        return nativeBarSave(session,name,{format},result=>{this.setViewerStatus(result.error||('Save As '+format+' — '+result.delivery),result.error?'error':'ok');return {ok:!result.error,mode:'cad-save-as',result};},err=>{this.setViewerStatus(err.message,'error');return {ok:false,error:err.message};});
      }catch(err){this.setViewerStatus(err.message,'error');return {ok:false,error:err.message};}
    }
    if(['SECTIONPROPS','SECTIONCSV','SECTIONJSON'].includes(cmd)){
      const cadDoc=(coord.session||coord.cadSession)?.document,selected=coord.inspectorController?.selectedEntities||[];
      const options={};for(const token of tokens.slice(1)){const [key,value]=token.split('=');if(key.toUpperCase()==='DENSITY')options.densityKgM3=Number(value);if(key.toUpperCase()==='MM_PER_UNIT')options.mmPerUnit=Number(value);}
      const report=buildSectionPropertyReport(selected,cadDoc,options),delivery=cmd==='SECTIONPROPS'?null:exportSectionProperties(report,cmd==='SECTIONJSON'?'json':'csv');
      if(cmd==='SECTIONPROPS'&&selected.length)coord.inspectorController?._showSectionProperties?.(selected,options);
      this.setViewerStatus(report.properties?`Section: A=${report.properties.area.toPrecision(8)} ${report.unit}² | Ixx=${report.properties.Ixx.toPrecision(8)} | Iyy=${report.properties.Iyy.toPrecision(8)}`:'Section: '+report.issues.map(x=>x.code).join(', '),report.properties?'ok':'info');
      return {ok:true,mode:'section-properties',report,delivery};
    }
    if (tokens.length === 1) {
      if (cmd === 'LAYISO') return finishNativeAction(coord.isolateSelectedLayers?.(),result=>({ok:result!==false,mode:'layer-quick-iso',result}));
      if (cmd === 'LAYOFF') return finishNativeAction(coord.turnOffSelectedLayers?.(),result=>({ok:result!==false,mode:'layer-quick-off',result}));
      if (cmd === 'LAYON') return finishNativeAction(coord.turnAllLayersOn?.(),result=>({ok:result!==false,mode:'layer-quick-on',result}));
      if (cmd === 'LAYCUR') return { ok: true, mode: 'layer-quick-cur', result: coord.makeEntityLayerCurrent?.() };
      if (cmd === 'CUT') return finishNativeAction(coord.cutSelection?.(),result=>({ok:Boolean(result),mode:'cad-cut'}));
      if (cmd === 'LAYERS' || cmd === 'LA') {
        coord.layerManager?.toggle?.();
        return { ok: true, mode: 'aid-layers' };
      }
      if (cmd === 'SELALL' || cmd === 'SELECTALL') {
        coord.selectAllVisible?.();
        return { ok: true, mode: 'aid-selall' };
      }
      if (cmd === 'FIT' || cmd === 'ZE') {
        coord._ctx?.renderer?.fitAll?.();
        this.setViewerStatus('View fitted to drawing extents', 'ok');
        return { ok: true, mode: 'aid-fit' };
      }
      if (cmd === 'EXPORTCSV' || cmd === 'CSV' || cmd === 'EXPORTJSON' || cmd === 'SCHEDULE' || cmd === 'BOM') {
        const selected = coord.inspectorController?.selectedEntities;
        const cadDoc = (coord.session || coord.cadSession)?.document;
        const targetList = selected?.length ? selected : (cadDoc?.entities || []);
        if (cmd === 'EXPORTCSV' || cmd === 'CSV') {
          const csv = exportToCsv(targetList,undefined,cadDoc);
          this.setViewerStatus(`Exported properties for ${targetList.length} source entities to CSV`, 'ok');
          return { ok: true, mode: 'schedule-export-csv', count: targetList.length, csv };
        }
        if (cmd === 'EXPORTJSON') {
          const json = exportToJson(targetList,undefined,cadDoc);
          this.setViewerStatus(`Exported properties for ${targetList.length} source entities to JSON`, 'ok');
          return { ok: true, mode: 'schedule-export-json', count: targetList.length, json };
        }
        const summary = buildScheduleSummary(targetList,cadDoc);
        this.setViewerStatus(
          `Schedule: ${summary.sourceEntityCount} source entities / ${summary.totalEntities} property rows | Length=${summary.totalLength.toFixed(1)} ${summary.unit} | Area=${summary.totalArea.toFixed(1)} ${summary.unit}²`,
          'ok'
        );
        return { ok: true, mode: 'schedule-summary', summary };
      }
      if (cmd === 'SELECTSIMILAR') {
        coord.activateModifyTool?.(cmd);
        return { ok: true, mode: 'idle-tool-launch', kind: 'modify', tool: cmd };
      }
    }

    return null;
  }

  /** Starts a command of the list: through the page, or directly on the drawing when there is none. */
  _start(command, mode) {
    this.started = true;
    if (commands.mode()) return finishNativeAction(commands.run(command, mode), (value) => ({ ok: value !== false, mode: 'idle-tool-launch', tool: command.id }));
    const id = command.runs[mode].replace(/^tool:/, ''), row = COMMON_PALETTE.find((r) => r.id === id), launch = this.coordinator?._ctx?.launchPaletteTool;
    if (row && launch) return finishNativeAction(launch(id), (value) => ({ ok: value !== false, mode: 'idle-tool-launch', tool: id }));
    if (!row || mode !== 'draw') return null;
    const [, kind, start] = row.conversion ? [null, 'modify', 'activateModifyTool'] : KINDS.find(([test]) => test.test(row.callback)), tool = CONVERT[id] || row.arg || id;
    this.coordinator[start]?.(tool);
    return { ok: true, mode: 'idle-tool-launch', kind, tool };
  }
}
