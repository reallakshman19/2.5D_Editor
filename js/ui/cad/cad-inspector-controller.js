import {appendNativeAttributeEditor} from './native-attribute-editor.js';
import {inspectorPointPatch} from './inspector-point3.js';
import {bindInspectorInputCommit} from './inspector-input-commit.js';
import {sameInspectorSnapshot} from './inspector-selection-snapshot.js';
/**
 * js/ui/cad/cad-inspector-controller.js
 *
 * Interactive Two-Way CAD Inspector Controller.
 * Mounts editable property controls (layer dropdown, text string/height, circle radius),
 * multi-entity aggregate summaries, and one-click property table export.
 */

import {
  formatCadInspectorSections,
  formatCadMultiEntitySections,
  computeEntityLength,
  computeEntityArea,
  CAD_ACI_OPTIONS,
  buildColorPropertyPatch,
  buildLineTypePropertyPatch,
  buildTextFieldEditUpdates,
} from './cad-inspector-adapter.js';
import {
  exportToCsv,
  exportToJson,
  copyTableToClipboard,
  buildScheduleSummary,
  buildSectionPropertyReport,sectionReportRows,exportSectionProperties,
} from './cad-property-exporter.js';
import {DrawingOverviewJob} from './drawing-overview-job.js';
import {appendNativePipingEditor} from './native-piping-editor.js';
import {appendSteelConversion} from './steel-conversion-panel.js';
import { collectDocumentLayerEntries } from './cad-layer-closure.js';
import {
  ChangeLayerCommand,
  ChangePropertiesCommand,
  DeleteEntitiesCommand,
  EditTextCommand,
  EditGeometryCommand,
} from '../../../core/commands/cad/index.js';

export class CadInspectorController {
  /**
   * @param {Object} options
   * @param {HTMLElement} [options.container] Inspector side panel DOM container
   * @param {import('../../renderer/scene-renderer.js').SceneRenderer} [options.renderer]
   * @param {import('./cad-document-session.js').CadDocumentSession} [options.cadSession]
   * @param {import('../../renderer/cad-grip-controller.js').CadGripController} [options.gripController]
   * @param {Function} [options.emit] Custom event emitter
   */
  constructor({
    container = null,
    renderer = null,
    cadSession = null,
    gripController = null,
    emit = null,
  } = {}) {
    this.container = container;
    this.renderer = renderer;
    this.cadSession = cadSession;
    this.gripController = gripController;
    this.emit = emit || (() => {});

    this.selectedEntities = [];this._overviewJob=null;this._overviewTimer=null;this._overviewHost=null;
  }

  setContainer(container) {
    this.cancelOverview();this._sheetSnapshot=null;this.container = container;
  }

  cancelOverview(){if(this._overviewTimer!==null){clearTimeout(this._overviewTimer);this._overviewTimer=null;}this._overviewJob=null;this._overviewHost=null;}
  resumeOverview(){
    const job=this._overviewJob,host=this._overviewHost;
    if(!job||job.done||!job.current||!host?.isConnected||this.selectedEntities.length||this._overviewTimer!==null||!host.getClientRects().length)return;
    this._overviewTimer=setTimeout(()=>{this._overviewTimer=null;if(this._overviewJob!==job||this.cadSession?.document!==job.document||!job.current||!host.isConnected||!host.getClientRects().length)return;
      try{const started=performance.now();do{job.step();}while(!job.done&&performance.now()-started<8);if(job.done){const s=job.summary;for(const [key,value] of Object.entries({occurrenceCount:String(s.occurrenceCount),totalLength:s.totalLength.toFixed(2)+' '+s.unit,totalArea:s.totalArea.toFixed(2)+' '+s.unit+'²'})){const node=host.querySelector('[data-overview-metric="'+key+'"]');if(node)node.textContent=value;}}else this.resumeOverview();}catch(e){for(const node of host.querySelectorAll('[data-overview-metric]'))node.textContent='Unavailable';this.emit('debug:trace',{scope:'cad-inspector',event:'OVERVIEW_ERROR',message:e.message});}
    },0);
  }
  destroy(){this.cancelOverview();this._sheetSnapshot=null;}

  /**
   * Render single-entity, multi-entity, or drawing overview sheet.
   * @param {Array<import('../../../formats/dxf/model/dxf-entity.js').DxfEntity>} [entities=[]]
   */
  renderSelection(entities = []) {
    if (!this.container || typeof document === 'undefined') return;
    const list = Array.isArray(entities) ? entities.filter(Boolean) : (entities ? [entities] : []);
    const doc=this.cadSession?.document;if(!list.length&&!this.selectedEntities.length&&this._overviewJob?.document===doc&&this._overviewJob.current&&this._overviewHost?.isConnected){this.resumeOverview();return;}
    const snapshot={container:this.container,document:doc,revision:doc?.revision,entities:list};
    if(list.length&&this.container.firstChild&&sameInspectorSnapshot(this._sheetSnapshot,snapshot))return;
    this.cancelOverview();this.selectedEntities = list;this._sheetSnapshot=snapshot;

    this.container.innerHTML = '';
    this.container.classList.remove('empty');

    // 1. Render Top Export & Actions Toolbar
    const toolbar = this._createToolbar(list);
    this.container.appendChild(toolbar);

    // 2. Render Body Content
    if (list.length === 0) {
      this._renderDrawingOverview();
    } else if (list.length === 1) {
      const context={documentId:doc?.id,baseRevision:doc?.revision};
      this._renderSingleEntitySheet(list[0]);
      const commit=cmd=>this._commitInspectorCommand(cmd,[list[0].id],context);
      appendNativePipingEditor(this.container,list[0],this.cadSession,commit,this.onConvertNative);
      appendNativeAttributeEditor(this.container,list[0],this.cadSession,commit);
    } else {
      this._renderMultiEntitySheet(list);
    }
    appendSteelConversion(this.container,list,this.cadSession,this.steelHost);
  }

  _createToolbar(entities) {
    const bar = document.createElement('div');
    bar.className = 'cad-inspector-toolbar';
    

    const targetList = entities.length ? entities : (this.cadSession?.document?.entities || []);

    const btnCsv = document.createElement('button');
    btnCsv.className = 'cad-inspector-btn';
    btnCsv.textContent = 'Export CSV';
    btnCsv.title = 'Download property table as CSV';
    this._styleButton(btnCsv);
    btnCsv.onclick = () => {
      exportToCsv(targetList,undefined,this.cadSession?.document);
      this.emit('debug:trace', { scope: 'cad-inspector', event: 'EXPORT_CSV', ok: true, count: targetList.length });
    };

    const btnJson = document.createElement('button');
    btnJson.className = 'cad-inspector-btn';
    btnJson.textContent = 'Export JSON';
    btnJson.title = 'Download properties as JSON';
    this._styleButton(btnJson);
    btnJson.onclick = () => {
      exportToJson(targetList,undefined,this.cadSession?.document);
      this.emit('debug:trace', { scope: 'cad-inspector', event: 'EXPORT_JSON', ok: true, count: targetList.length });
    };

    const btnCopy = document.createElement('button');
    btnCopy.className = 'cad-inspector-btn';
    btnCopy.textContent = 'Copy Table';
    btnCopy.title = 'Copy TSV table to clipboard';
    this._styleButton(btnCopy);
    btnCopy.onclick = async () => {
      await copyTableToClipboard(targetList,this.cadSession?.document);
      btnCopy.textContent = 'Copied!';
      setTimeout(() => { btnCopy.textContent = 'Copy Table'; }, 1500);
      this.emit('debug:trace', { scope: 'cad-inspector', event: 'COPY_TABLE', ok: true, count: targetList.length });
    };

    bar.appendChild(btnCsv);
    bar.appendChild(btnJson);
    bar.appendChild(btnCopy);
    if(targetList.length){const b=document.createElement('button');b.className='cad-inspector-btn';b.textContent='Section Properties';this._styleButton(b);b.onclick=()=>this._showSectionProperties(targetList);bar.appendChild(b);}
    return bar;
  }

  _showSectionProperties(entities,initial={}){
    this.container.querySelector('[data-section-properties]')?.remove();
    const panel=document.createElement('div');panel.setAttribute('data-section-properties','');
    const density=document.createElement('input');density.type='number';density.min='0';density.placeholder='Density (kg/m³, optional)';density.value=initial.densityKgM3??'';
    const scale=document.createElement('input');scale.type='number';scale.min='0';scale.placeholder='mm per drawing unit (optional override)';scale.value=initial.mmPerUnit??'';
    const output=document.createElement('div');let report;
    const button=(label,action)=>{const b=document.createElement('button');b.textContent=label;this._styleButton(b);b.onclick=action;return b;};
    const compute=()=>{
      const options={...(density.value!==''?{densityKgM3:Number(density.value)}:{}),...(scale.value!==''?{mmPerUnit:Number(scale.value)}:{})};
      report=buildSectionPropertyReport(entities,this.cadSession?.document,options);output.replaceChildren();
      const table=document.createElement('table');
      for(const [name,value,unit] of sectionReportRows(report)){const tr=document.createElement('tr'),a=document.createElement('td'),b=document.createElement('td');a.textContent=name;b.textContent=(value==null?'—':typeof value==='number'?Number(value.toPrecision(8)).toString():String(value))+(unit?' '+unit:'');tr.append(a,b);table.appendChild(tr);}
      output.appendChild(table);
      this.emit?.('debug:trace', { scope: 'cad-inspector', event: 'SECTION_PROPERTIES', ok: Boolean(report?.properties), issues: report?.issues || [] });
    };
    panel.append(density,scale,button('Recalculate',compute),button('Section CSV',()=>{compute();exportSectionProperties(report,'csv');}),button('Section JSON',()=>{compute();exportSectionProperties(report,'json');}),output);
    this.container.appendChild(panel);compute();panel.scrollIntoView?.({ block: 'nearest' });
  }

  _styleButton(btn, isDanger = false) {
    btn.classList.add('cad-inspector-btn');btn.classList.toggle('danger',isDanger);
  }

  _renderDrawingOverview() {
    const doc = this.cadSession?.document;
    if (!doc) {
      const p = document.createElement('div');
      p.classList.add('cad-inspector-message');
      p.textContent = 'No drawing loaded';
      this.container.appendChild(p);
      return;
    }

    const totalEntities = doc.entities?.length || 0;
    const layers = collectDocumentLayerEntries(doc).map((l) => l.name);

    const job=new DrawingOverviewJob(doc);this._overviewJob=job;const value=job.done?'0':'Calculating…';

    const sections = [
      {
        title: 'Drawing Overview',
        rows: [
          { label: 'Total Entities', value: String(totalEntities), highlight: true },
          { label: 'Total Layers', value: String(layers.length) },
          {label:'Placed leaf occurrences',value,overviewMetric:'occurrenceCount'},
          { label: 'Cumulative Length', value:job.done?'0.00 '+job.summary.unit:value,overviewMetric:'totalLength' },
          {label:'Cumulative Area',value:job.done?'0.00 '+job.summary.unit+'²':value,overviewMetric:'totalArea'},
          { label: 'Selection', value: 'None (select entities or drag marquee)' },
        ],
      },
    ];

    this._renderSectionsTable(sections);this._overviewHost=this.container;this.resumeOverview();
  }

  _renderSingleEntitySheet(entity) {
    const sections = formatCadInspectorSections(entity,null,this.cadSession?.document);
    if(entity.type==='INSERT')sections.push(this._occurrenceSection([entity]));
    this._renderSectionsTable(sections, entity);
    this._appendDeleteAction([entity]);
  }

  _renderMultiEntitySheet(entities) {
    const sections = formatCadMultiEntitySections(entities, this.cadSession?.document);
    if(entities.some(e=>e.type==='INSERT'))sections.push(this._occurrenceSection(entities));
    this._renderSectionsTable(sections, null, entities);
    this._appendDeleteAction(entities);
  }

  /** Appends a Delete Selected action button for single or multi-entity inspector sheets. */
  _appendDeleteAction(entities) {
    const ids = (entities || []).map((e) => e?.id).filter(Boolean);
    if (!ids.length) return;
    const actionsDiv = document.createElement('div');
    actionsDiv.className='cad-inspector-actions';

    const btnDelete = document.createElement('button');
    btnDelete.className = 'cad-inspector-btn danger';
    btnDelete.textContent = ids.length > 1 ? `Delete Selected (${ids.length})` : 'Delete Selected';
    this._styleButton(btnDelete, true);
    

    const context={documentId:this.cadSession?.document?.id,baseRevision:this.cadSession?.document?.revision};
    btnDelete.onclick = async () => {
      if (!this.cadSession?.hasDocument?.()) return;
      const cmd = new DeleteEntitiesCommand(ids);
      try{
        const doc=this.cadSession.document;
        const res=await this.cadSession.submitCommand(cmd,context);
        if(doc.id!==this.cadSession.document?.id||res.document!==this.cadSession.document)return;
        this.renderer?.renderCadModel?.(res.renderModel,{autoFit:false});
        this.renderer?.highlightEntityIds?.([]);
        this.cadSession.selectionManager?.clear();this.gripController?.clearSelection();this.renderSelection([]);
      }catch(err){this._showCommandError(err);}
    };

    actionsDiv.appendChild(btnDelete);
    this.container.appendChild(actionsDiv);
  }

  _occurrenceSection(entities){
    const s=buildScheduleSummary(entities,this.cadSession?.document);
    return {title:'Placed geometry (including selected source entities)',rows:[{label:'Placed leaf occurrences',value:String(s.occurrenceCount)},{label:'Total length',value:`${s.totalLength.toFixed(3)} ${s.unit}`},{label:'Total area',value:`${s.totalArea.toFixed(3)} ${s.unit}²`},...(s.issues.length?[{label:'Unresolved blocks',value:String(s.issues.length)}]:[])]};
  }

  _showCommandError(err){
    this.emit('debug:trace',{scope:'cad-inspector',event:'COMMAND_ERROR',ok:false,message:err.message});
    if(this.container&&typeof document!=='undefined'){this.container.querySelector('[data-cad-command-error]')?.remove();const msg=document.createElement('div');msg.setAttribute('data-cad-command-error','');msg.textContent=err.message;this.container.prepend(msg);}
  }
  async _commitInspectorCommand(cmd, targetIds = [], context={}) {
    if (!cmd || !targetIds.length || !this.cadSession?.hasDocument?.()) return false;
    const doc=this.cadSession.document,selection=this.cadSession.selectionManager.getIds();
    let res;try{res=await this.cadSession.submitCommand(cmd,context);}catch(err){if(doc.id===this.cadSession.document?.id)this._showCommandError(err);return false;}
    if(doc.id!==this.cadSession.document?.id||res.document!==this.cadSession.document)return false;
    this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false,incremental:res.publication==='patch',affectedSourceIds:res.publication==='patch'?res.changeSet?.affectedIds:null });
    const currentIds=this.cadSession.selectionManager.getIds();
    const fresh = (JSON.stringify(currentIds)===JSON.stringify(selection)?targetIds:currentIds)
      .map((id) => this.cadSession.getEntity(id))
      .filter((e) => e && !e.state?.deleted);
    this.renderer?.highlightEntityIds?.(fresh.map((e) => e.id));
    this.gripController?.setSelectedEntities?.(fresh, this.cadSession.document);
    this.renderSelection(fresh);
    return true;
  }

  _createStyledSelect(field, options, currentVal, includeVaries = false) {
    const select = document.createElement('select');
    select.className = 'cad-inspector-select';
    select.setAttribute('data-cad-field', field);
    
    if (includeVaries) {
      const optV = document.createElement('option');
      optV.value = '';
      optV.textContent = '*VARIES*';
      optV.selected = true;
      select.appendChild(optV);
    }
    for (const item of options) {
      const opt = document.createElement('option');
      opt.value = String(item.value);
      opt.textContent = item.label;
      if (!includeVaries && String(item.value) === String(currentVal)) opt.selected = true;
      select.appendChild(opt);
    }
    return select;
  }

  _renderEditableValueCell(row, tdValue, singleEntity, multiEntities, doc, availableLayers) {
    const context={documentId:doc?.id,baseRevision:doc?.revision};
    const commit=(cmd,ids)=>this._commitInspectorCommand(cmd,ids,context);
    const targetIds = singleEntity
      ? [singleEntity.id]
      : (multiEntities ? multiEntities.map((e) => e.id).filter(Boolean) : []);

    if (row.field === 'layer' || row.field === 'batch-layer') {
      const select = this._createStyledSelect(
        row.field,
        availableLayers.map((l) => ({ value: l, label: l })),
        row.value,
        row.value === '*VARIES*'
      );
      select.onchange = () => {
        if (select.value) return commit(new ChangeLayerCommand(targetIds, select.value), targetIds);
        return false;
      };
      tdValue.appendChild(select);
      return;
    }

    if (row.field === 'color' || row.field === 'batch-color') {
      const varies = row.value === '*VARIES*';
      const opts = [...CAD_ACI_OPTIONS];
      if (!varies && row.rawValue !== '' && !opts.some((o) => String(o.value) === String(row.rawValue))) {
        opts.push({ value: row.rawValue, label: `ACI ${row.rawValue}` });
      }
      const select = this._createStyledSelect(row.field, opts, row.rawValue, varies);
      select.onchange = () => {
        const patch = buildColorPropertyPatch(select.value);
        if (patch) return commit(new ChangePropertiesCommand(targetIds, patch), targetIds);
        return false;
      };
      tdValue.appendChild(select);
      return;
    }

    if (row.field === 'lineType' || row.field === 'batch-lineType') {
      const varies = row.value === '*VARIES*';
      const tableNames = (doc?.tables?.lineTypes?.orderedRecords || []).map((r) => r.name).filter(Boolean);
      const uniqueNames = Array.from(new Set(['BYLAYER', 'BYBLOCK', 'CONTINUOUS', ...tableNames.map((n) => n.toUpperCase())]));
      if (!varies && row.rawValue && !uniqueNames.includes(String(row.rawValue).toUpperCase())) {
        uniqueNames.push(String(row.rawValue));
      }
      const select = this._createStyledSelect(
        row.field,
        uniqueNames.map((n) => ({ value: n, label: n })),
        String(row.rawValue || '').toUpperCase(),
        varies
      );
      select.onchange = () => {
        if (!select.value) return false;
        const patch = buildLineTypePropertyPatch(select.value);
        return commit(new ChangePropertiesCommand(targetIds, patch), targetIds);
      };
      tdValue.appendChild(select);
      return;
    }

    if (row.type === 'geometry-select' && singleEntity) {
      const raw = String(row.rawValue ?? row.value ?? '').trim();
      const baseOpts = Array.isArray(row.options) ? [...row.options] : [];
      if (raw && !baseOpts.includes(raw)) baseOpts.push(raw);
      const select = this._createStyledSelect(
        row.field,
        baseOpts.map((v) => ({ value: v, label: v })),
        raw
      );
      select.onchange = () => {
        if (!select.value) return false;
        return commit(new EditGeometryCommand(singleEntity.id, { [row.field]: select.value }), [singleEntity.id]);
      };
      tdValue.appendChild(select);
      return;
    }

    if (row.type === 'boolean-select' && singleEntity) {
      const select = this._createStyledSelect(
        row.field,
        [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }],
        String(Boolean(row.rawValue))
      );
      select.onchange = () =>
        commit(new EditGeometryCommand(singleEntity.id, { [row.field]: select.value === 'true' }), [singleEntity.id]);
      tdValue.appendChild(select);
      return;
    }

    if (row.type === 'point3' && singleEntity && row.rawPoint) {
      const wrap=document.createElement('div');wrap.classList.add('cad-inspector-field-group');
      for(const axis of row.axes || ['x','y','z']){
        const label=document.createElement('label'),inp=document.createElement('input');label.textContent=axis.toUpperCase()+' ';
        inp.type='number';inp.step='any';inp.setAttribute('data-cad-field',row.field+'.'+axis);inp.setAttribute('aria-label',row.field+' '+axis.toUpperCase());
        inp.value=String(row.rawPoint[axis]??0);inp.classList.add('cad-inspector-input');
        bindInspectorInputCommit(inp,raw=>{const value=raw.trim()===''?NaN:Number(raw),patch=inspectorPointPatch(singleEntity,row.field,row.rawPoint,axis,value);
          if(!patch){inp.value=String(row.rawPoint[axis]??0);return false;}
          if(value===row.rawPoint[axis])return false;
          return commit(new EditGeometryCommand(singleEntity.id,{[row.field]:patch}),[singleEntity.id]);
        },error=>this._showCommandError(error));label.appendChild(inp);wrap.appendChild(label);
      }
      tdValue.appendChild(wrap);return;
    }

    if (row.type === 'style-select' && singleEntity) {
      const opts = Array.from(new Set(['STANDARD', row.rawValue, ...(row.options || [])].filter(Boolean)));
      const select = this._createStyledSelect(row.field, opts.map((s) => ({ value: s, label: s })), row.rawValue || 'STANDARD');
      select.onchange = () => {
        const updates = buildTextFieldEditUpdates(singleEntity, row.field, select.value);
        return updates ? commit(new EditTextCommand(singleEntity.id, updates), [singleEntity.id]) : false;
      };
      tdValue.appendChild(select);
      return;
    }

    if (row.type === 'mtext-format-bool' && singleEntity) {
      const select = this._createStyledSelect(row.field, [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }], String(Boolean(row.rawValue)));
      select.onchange = () => {
        const updates = buildTextFieldEditUpdates(singleEntity, row.field, select.value === 'true');
        return updates ? commit(new EditTextCommand(singleEntity.id, updates), [singleEntity.id]) : false;
      };
      tdValue.appendChild(select);
      return;
    }

    if ((row.type === 'mtext-format-text' || row.type === 'mtext-format-num') && singleEntity) {
      const input = document.createElement('input');
      input.type = row.type === 'mtext-format-num' ? 'number' : 'text';
      if (input.type === 'number') input.step = 'any';
      input.className = 'cad-inspector-input';
      input.setAttribute('data-cad-field', row.field);
      input.value = row.rawValue ?? '';
      this._styleInput(input);
      input.onchange = () => {
        const updates = buildTextFieldEditUpdates(singleEntity, row.field, input.value);
        return updates ? commit(new EditTextCommand(singleEntity.id, updates), [singleEntity.id]) : false;
      };
      tdValue.appendChild(input);
      return;
    }

    if (row.type === 'mtext-strip-btn' && singleEntity) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cad-inspector-btn';
      btn.setAttribute('data-cad-field', row.field);
      btn.textContent = 'Strip Formatting';
      this._styleButton(btn);
      btn.onclick = () => {
        const updates = buildTextFieldEditUpdates(singleEntity, row.field, null);
        return updates ? commit(new EditTextCommand(singleEntity.id, updates), [singleEntity.id]) : false;
      };
      tdValue.appendChild(btn);
      return;
    }

    if (row.type === 'text' && singleEntity) {
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'cad-inspector-input';
      input.setAttribute('data-cad-field', row.field);
      input.value = row.rawValue ?? row.value ?? '';
      if (row.placeholder) input.placeholder = row.placeholder;
      this._styleInput(input);
      const apply = (value) => {
        const updates = (singleEntity.type === 'MTEXT' || singleEntity.type === 'TEXT')
          ? buildTextFieldEditUpdates(singleEntity, row.field, value)
          : { text: value };
        return commit(new EditTextCommand(singleEntity.id, updates || { text: value }), [singleEntity.id]);
      };
      if (singleEntity.type === 'DIMENSION') {
        input.setAttribute('aria-label', row.label);
        bindInspectorInputCommit(input, apply, error => this._showCommandError(error));
      } else input.onchange = () => apply(input.value);
      tdValue.appendChild(input);
      if (row.canUseMeasurement) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'cad-inspector-btn';
        button.textContent = 'Use measurement';
        this._styleButton(button);
        button.onclick = async () => {
          if (input.readOnly) return;
          const previous = input.value;
          button.disabled = true;
          input.value = '';
          if (!await input.onchange()) input.value = previous;
          button.disabled = false;
        };
        tdValue.appendChild(button);
      }
      return;
    }

    if (row.type === 'number' && singleEntity) {
      const input = document.createElement('input');
      input.type = 'number';
      input.step = 'any';
      input.className = 'cad-inspector-input';
      input.setAttribute('data-cad-field', row.field);
      const initialNum = Number.isFinite(Number(row.rawValue)) ? Number(row.rawValue) : 0;
      if (row.field === 'measurement') {
        input.value = String(initialNum);
        this._styleInput(input);
        bindInspectorInputCommit(input, raw => {
          const value = Number(raw);
          if (!Number.isFinite(value) || value <= row.min) {
            input.value = String(initialNum);
            return false;
          }
          return commit(new EditGeometryCommand(singleEntity.id, { measurement: value }), [singleEntity.id]);
        }, error => this._showCommandError(error));
        tdValue.appendChild(input);
        return;
      }
      input.value = String(Math.round(initialNum * 1000) / 1000);
      this._styleInput(input);
      input.onchange = () => {
        const num = Number(input.value);
        if (!Number.isFinite(num) || (row.min != null && num < row.min) || (row.max != null && num > row.max)) {
          input.value = String(Math.round(initialNum * 1000) / 1000);
          return false;
        }
        const isTextAttr = (singleEntity.type === 'TEXT' || singleEntity.type === 'MTEXT') && (row.field === 'height' || row.field === 'rotation');
        const cmd = isTextAttr
          ? new EditTextCommand(singleEntity.id, row.isMTextRad ? { rotation: (num * Math.PI) / 180 } : { [row.field]: num })
          : new EditGeometryCommand(singleEntity.id, { [row.field]: num });
        return commit(cmd, [singleEntity.id]);
      };
      tdValue.appendChild(input);
      return;
    }

    tdValue.textContent = row.value || '—';
  }

  _renderSectionsTable(sections, singleEntity = null, multiEntities = null) {
    const doc = this.cadSession?.document;
    const availableLayers = [...new Set(['0', ...collectDocumentLayerEntries(doc).map((l) => l.name)])];

    for (const sec of sections) {
      if (!sec.rows || sec.rows.length === 0) continue;

      const secDiv = document.createElement('div');
      secDiv.className = 'panel-section';
      

      const titleDiv = document.createElement('div');
      titleDiv.className = 'panel-section-title';
      titleDiv.textContent = sec.title;
      secDiv.appendChild(titleDiv);

      const table = document.createElement('table');
      table.className = 'panel-table';
      

      for (const row of sec.rows) {
        const tr = document.createElement('tr');
        if (row.highlight) tr.className = 'row-highlight';

        const tdLabel = document.createElement('td');
        tdLabel.className = 'panel-label';
        tdLabel.textContent = row.label;
        

        const tdValue = document.createElement('td');
        tdValue.className = 'panel-value';if(row.overviewMetric)tdValue.dataset.overviewMetric=row.overviewMetric;

        if (row.editable) {
          this._renderEditableValueCell(row, tdValue, singleEntity, multiEntities, doc, availableLayers);
        } else {
          tdValue.textContent = row.value || '—';
        }

        tr.appendChild(tdLabel);
        tr.appendChild(tdValue);
        table.appendChild(tr);
      }

      secDiv.appendChild(table);
      this.container.appendChild(secDiv);
    }
  }

  _styleInput(input) {
    input.classList.add('cad-inspector-input');
    input.addEventListener?.('keydown', (ev) => {
      if (ev.key === 'Enter') input.blur?.();
    });
  }
}
