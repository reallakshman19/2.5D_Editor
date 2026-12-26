import { gzipUxml, buildStandardUxmlZ, stripUxmlExtension } from '../popups/shared/uxml-transport.js';
import { projectFileStem } from '../../core/engineering/project-filenames.js';

function triggerDownload(bytesOrText, filename, mime) {
  const blob = bytesOrText instanceof Blob ? bytesOrText : new Blob([bytesOrText], { type: mime });
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click();
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1000);
}

export async function exportEditorUxml(format, context) {
  try { await runExport(format, context); }
  catch (e) { context.status?.(e?.message || 'UXML export failed', 'error'); }
}

async function runExport(format, { cad, routeEngine, engineeringWorkspace, cegGraph, components, sceneComponents, bridge, status }) {
  const hasEngineModel = !cad.hasDocument() && (routeEngine?.getDerivedComponents().length || routeEngine?.getState().model.uxmlSource);
  if (format === 'uxml') {
    if (hasEngineModel && engineeringWorkspace?.export) {
      await engineeringWorkspace.export('uxml', { sourceGraph: cegGraph, sourceComponents: components, model: routeEngine.getState().model });
      return;
    }
    const res = bridge.exportModelToUXML({
      cegGraph,
      cadDoc: cad.hasDocument() ? cad.getDocument() : null,
      sourceName: cad.session?.sourceName || 'DXF Export',
      sceneComponents,
    });
    status?.(res.ok ? 'UXML download requested (scene.uxml)' + (res.message ? ' — ' + res.message : '') : res.message, res.kind === 'warning' ? 'active' : res.ok ? 'ok' : 'error');
    return;
  }

  let xml = null, baseName = 'scene', warnings = [], notice = '', tone = 'ok';
  if (hasEngineModel) {
    const { serializeEngineeringExport } = await import('../../formats/engineering/export-snapshot.js');
    const projectName = engineeringWorkspace?.projectName?.();
    const res = serializeEngineeringExport('uxml', { sourceGraph: cegGraph, sourceComponents: components, model: routeEngine.getState().model, projectName });
    xml = res.text;
    baseName = projectFileStem(projectName);
    warnings = res.warnings || [];
    notice = res.warning || '';
    tone = warnings.length ? 'active' : 'ok';
  } else {
    const res = bridge.prepareModelUXML({
      cegGraph,
      cadDoc: cad.hasDocument() ? cad.getDocument() : null,
      sourceName: cad.session?.sourceName || engineeringWorkspace?.projectName?.() || 'DXF Export',
      sceneComponents,
    });
    if (!res.ok) {
      status?.(res.message, res.kind === 'warning' ? 'active' : 'error');
      return;
    }
    xml = bridge.cegToUxmlXml(res.graph);
    baseName = stripUxmlExtension(cad.session?.sourceName || engineeringWorkspace?.projectName?.() || 'scene');
    notice = res.message || '';
    tone = res.kind === 'warning' ? 'active' : 'ok';
  }

  if (format === 'uxmlgz') {
    const bytes = await gzipUxml(xml);
    triggerDownload(bytes, `${baseName}.uxmlgz`, 'application/gzip');
    status?.(`UXML.GZ download requested (${baseName}.uxmlgz, ${bytes.byteLength} bytes)${notice ? ' — ' + notice : ''}`, tone);
    return;
  }
  if (format === 'uxmlz') {
    const pkg = await buildStandardUxmlZ(xml, {
      sourceName: `${baseName}.uxml`,
      scope: 'EDITOR_UXMLZ_EXPORT',
      metadata: {
        workspace: engineeringWorkspace?.workspace?.() || 'plant',
        projectName: engineeringWorkspace?.projectName?.() || baseName,
        warningsCount: warnings.length,
      },
    });
    triggerDownload(pkg.bytes, `${baseName}.uxmlz`, 'application/zip');
    status?.(`UXMLZ download requested (${baseName}.uxmlz, ${pkg.bytes.byteLength} bytes)${notice ? ' — ' + notice : ''}`, tone);
    return;
  }
  throw new Error('Unsupported UXML container format: ' + format);
}
