import {checkBranchPortPair} from '../../core/engineering/branch-port-connection.js';
import {physicalPortKey, resolvePhysicalPort} from '../../core/engineering/physical-port.js';
import {sceneXYZ} from '../../core/engineering/scene-axes.js';
import {cadPointerNdc} from '../renderer/cad-entity-pick.js';
import {openStrip} from './strip.js';

const snapPixels = 10;
const mm = value => Number(value.toFixed(3));
const portLabel = port => [port.line, port.fitting || 'Pipe terminal', port.dn ? 'DN ' + port.dn : 'DN unresolved', 'EL ' + mm(port.point.z) + ' mm'].join(' · ');

export function isBranchPlanView(renderer) {
  const camera = renderer._camera;
  return camera?.isOrthographicCamera && Math.abs(camera.getWorldDirection(new (renderer.getThree().Vector3)()).y) > 1 - 1e-10;
}

export function branchPointerRegion(event, renderer, host) {
  const ndc = cadPointerNdc(event, renderer, host);
  if (!ndc || !isBranchPlanView(renderer) || Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1) return null;
  const {x, y, rect} = ndc;
  const point = renderer.pickPlane(x, y, 0);
  const offset = renderer.pickPlane(x + 2 * snapPixels / rect.width, y + 2 * snapPixels / rect.height, 0);
  if (!point || !offset) return null;
  const tolerance = Math.hypot(point.x - offset.x, point.y - offset.y);
  const distance = p => {
    const q = renderer.projectWorldToNdc(...sceneXYZ(p.x, p.y, p.z), true);
    if (!q || Math.abs(q.z) > 1) return Infinity;
    return Math.hypot((q.x - x) * rect.width / 2, (q.y - y) * rect.height / 2);
  };
  return {point, tolerance, distance};
}

export function openBranchConnectionTool({host, hud, renderer, getEngine, query, status, openTee}) {
  const engine = getEngine();
  if (!isBranchPlanView(renderer)) renderer.setView('plan');
  let closed = false, generation = 0, observed = engine.getModelRevision(), busy = null;
  let outlets = [], terminals = [], outlet = null, choice = '', plan = null, intent = null, drawing = false, stale = false;
  let branchLength = '', lineNumber = '';
  const model = () => engine.getState().model;
  const tolerance = () => engine.getProjectDefaults()?.connectionToleranceMm ?? 1;
  const strip = openStrip({host, name: 'Connect branch', image: 'tee', close: () => hud().cancel(), changed});
  strip.root.dataset.tool = 'connect-branch';
  const THREE = renderer.getThree(), group = new THREE.Group();
  renderer.addOverlayGroup(group);

  function mark(port) {
    if (port) renderer.setSnapGlyph({mode: 'END', point: port.point});
    else renderer.clearSnapGlyph();
  }
  function drawPreview(change) {
    for (const line of [...group.children]) {
      group.remove(line);
      line.geometry.dispose();
      line.material.dispose();
    }
    if (change?.newEnd) {
      const points = [change.outlet.point, change.newEnd].map(p => new THREE.Vector3(...sceneXYZ(p.x, p.y, p.z)));
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({color: 0x24cdda, depthTest: false}));
      line.renderOrder = 999;
      group.add(line);
    }
    renderer.invalidatePresentation();
  }
  function reset(message = 'Point to an authored tee or outlet face in plan.') {
    generation++;
    busy = null;
    outlets = []; terminals = []; outlet = null; choice = ''; plan = null; intent = null; drawing = stale = false;
    branchLength = ''; lineNumber = '';
    mark(null);
    drawPreview(null);
    strip.fields([]);
    strip.ways(openTee ? [{label:'Insert automatic tee',run:openTee}] : []);
    strip.say(message);
  }
  function changed(name, value) {
    if (name === 'outlet' || name === 'terminal') {
      choice = value;
      const ports = name === 'outlet' ? outlets : terminals;
      mark(ports.find(port => physicalPortKey(port.ref) === choice));
    }
  }
  const other = () => reset();
  const refresh = () => intent ? preview({...intent, toleranceMm:tolerance()}) : reset();
  function showChoices(name, ports, label, action) {
    strip.fields([{key: name, name: label, value: choice, options: [
      ['', 'Choose one'], ...ports.map(port => [physicalPortKey(port.ref), portLabel(port) + (port.warning ? ' · ' + port.warning : '')]),
    ]}]);
    strip.ways([{label: action === chooseOutlet ? 'Use outlet' : 'Preview connection', run: () => {
      const selected = ports.find(port => physicalPortKey(port.ref) === choice);
      if (selected) void action(selected);
      else strip.say('Choose a face from the list.','ask');
    }}, {label: 'Pick another', run: other}]);
  }
  function showDraw() {
    drawing = true;
    strip.fields([
      {key: 'branchLength', label: 'Branch length (mm)', value: branchLength, number: true, keep: true, input: value => { branchLength = value; }},
      {key: 'lineNumber', label: 'New line number', value: lineNumber, keep: true, input: value => { lineNumber = value; }},
    ]);
    strip.say(portLabel(outlet) + '. Enter the length along the outlet axis.');
    strip.ways([{label: 'Preview new branch', run: () => void preview({
      outlet: outlet.ref, newPipe: {lengthMm: Number(branchLength.replace(',', '.')), lineNumber}, toleranceMm: tolerance(),
    })}, {label: 'Pick another', run: other}]);
  }
  function showStale() {
    stale = true;
    plan = null;
    mark(null);
    drawPreview(null);
    strip.fields([]);
    strip.say('Model changed. Refresh the branch preview before applying.', 'ask');
    strip.ways([{label: intent ? 'Refresh preview' : 'Pick outlet again', run: refresh}, {label: 'Pick another', run: other}]);
  }
  async function preview(input) {
    if (closed || busy) return;
    intent = input;
    const ticket = ++generation;
    busy = 'preview';
    try {
      const ready = await engine.previewBranchConnection(input);
      if (closed || ticket !== generation) return;
      plan = ready;
      stale = false;
      const c = plan.change, target = c.routeId ? (c.spec.pipeline || 'new unnumbered line') : c.terminal.line;
      mark(c.outlet);
      drawPreview(c);
      strip.fields([]);
      const action = c.routeId ? 'Add one ' + mm(c.lengthMm) + ' mm pipe on ' + target : 'Link ' + c.outlet.line + ' to ' + target + ' · ' + mm(c.connection.gapAtLink) + ' mm gap · keep both line numbers';
      strip.say([action + ' · DN ' + c.outlet.dn + '.', ...plan.warnings].join(' '));
      strip.ways([{label: 'Apply branch connection', run: () => void apply()}, {label: 'Cancel preview', run: other}]);
    } catch (error) {
      if (!closed && ticket === generation) {
        if (stale || /[Mm]odel changed/.test(error.message)) showStale();
        else if (drawing) showDraw();
        strip.say(error.message, 'problem');
      }
    } finally {
      if (ticket === generation) busy = null;
    }
  }
  async function apply() {
    if (!plan || busy) return;
    const ready = plan;
    busy = 'apply';
    try {
      const receipt = await engine.applyBranchConnection(ready, {isCurrent: () => !closed && plan === ready});
      if (closed || plan !== ready) return;
      if (!receipt) return;
      status('Branch connected · revision ' + receipt.revision, 'ok');
      reset('Branch connected. Point to the next outlet.');
    } catch (error) {
      if (!closed && plan === ready) {
        showStale();
        strip.say(error.message, 'problem');
      }
    } finally { if (busy === 'apply') busy = null; }
  }
  const previewPair = port => preview({outlet: outlet.ref, terminal: port.ref, toleranceMm: tolerance()});
  async function chooseOutlet(candidate) {
    if (busy || closed) return;
    outlet = resolvePhysicalPort(model(), candidate.ref);
    if (!outlet || outlet.warning || !outlet.dn) {
      const reason = outlet?.warning || 'Resolve the outlet nominal size and position first.';
      reset(reason);
      return;
    }
    mark(outlet);
    const ticket = ++generation, source = model();
    busy = 'find';
    const result = await query(outlet.point, {mode: '3d', tolerance: tolerance() + 1e-6, kind: 'terminal', excludeRouteId: outlet.ref.routeId});
    if (closed || ticket !== generation || source !== model()) return;
    busy = null;
    if (!result || result.total > result.hits.length) {
      reset(result ? 'Multiple pipe ends at this face. Review the exact ends in the Inspector.' : 'Port index is unavailable. Use Connected network in the Inspector.');
      return;
    }
    const rejected = new Set();
    terminals = result.hits.map(hit => resolvePhysicalPort(source, hit.ref)).filter(port => {
      try {
        checkBranchPortPair(outlet, port, tolerance());
        if (!port.dn) throw Error('Resolve the pipe nominal size first');
        return true;
      } catch (error) { rejected.add(error.message); return false; }
    });
    if (terminals.length === 1) return previewPair(terminals[0]);
    choice = '';
    if (terminals.length > 1) {
      strip.say('Several compatible pipe terminals meet this face. Choose the line to connect.', 'ask');
      showChoices('terminal', terminals, 'Pipe terminal', previewPair);
    } else if (rejected.size) reset([...rejected].join('. '));
    else showDraw();
  }
  async function locate(event, click) {
    if (closed || busy || plan || outlet || outlets.length || stale) return;
    const region = branchPointerRegion(event, renderer, host), ticket = ++generation, source = model();
    if (!region) {
      mark(null);
      if (click) strip.say('Use an orthographic plan view to snap to an outlet.', 'ask');
      return;
    }
    if (click) busy = 'pick';
    const result = await query(region.point, {mode: 'plan', tolerance: region.tolerance, kind: 'outlet'});
    if (closed || ticket !== generation || source !== model()) return;
    if (click) busy = null;
    const points = (result?.hits || []).filter(hit => region.distance(hit.point) <= snapPixels)
      .sort((a, b) => region.distance(a.point) - region.distance(b.point))
      .map(hit => resolvePhysicalPort(source, hit.ref)).filter(Boolean);
    mark(points[0]);
    if (points[0]) strip.say(portLabel(points[0]) + (points[0].warning ? ' · ' + points[0].warning : ''));
    else strip.say(result ? 'Point to an authored tee or outlet face in plan.' : 'Port index is unavailable. Use Connected network in the Inspector.');
    if (!click) return;
    if (result?.total > result?.hits.length) {
      strip.say('Too many outlet faces here. Zoom in before selecting.', 'ask');
      return;
    }
    if (points.length === 1) return chooseOutlet(points[0]);
    if (points.length > 1) {
      outlets = points;
      strip.say('Choose the outlet and elevation.', 'ask');
      showChoices('outlet', outlets, 'Outlet and elevation', chooseOutlet);
    }
  }

  let frame = 0, latestMove = null;
  const pointer = (event, phase) => {
    if (phase === 'click') {
      cancelAnimationFrame(frame);
      frame = 0;
      void locate(event, true);
    } else {
      latestMove = event;
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; void locate(latestMove, false); });
    }
  };
  const leave = () => {
    cancelAnimationFrame(frame); frame = 0;
    if (!busy && !outlet && !outlets.length) { generation++; mark(null); }
  };
  host.addEventListener('mouseleave', leave);
  const unsubscribe = engine.subscribe(() => {
    const revision = engine.getModelRevision();
    if (revision === observed) return;
    observed = revision;
    if (busy === 'apply') return;
    generation++;
    busy = null;
    if (intent || outlet || outlets.length) showStale();
    else mark(null);
  });
  reset();
  hud().showPathMode({
    tool: 'connect-branch', pointer,
    closed() {
      closed = true;
      cancelAnimationFrame(frame);
      host.removeEventListener('mouseleave', leave);
      unsubscribe();
      mark(null);
      drawPreview(null);
      renderer.removeOverlayGroup(group);
      strip.destroy();
    },
  });
}
