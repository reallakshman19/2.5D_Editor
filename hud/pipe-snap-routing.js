import {physicalPortKey, resolvePhysicalPort} from '../core/engineering/physical-port.js';
import {checkBranchPortPair} from '../core/engineering/branch-port-connection.js';
import {branchPointerRegion, portSnapPixels} from '../js/renderer/engineering-port-pick.js';
import {findBareSpanRuns} from './bare-span-snap.js';

const portKinds = ['outlet', 'terminal'];
const mm = value => Number(value.toFixed(3));
const distance = (a, b) => Math.hypot(a.x-b.x, a.y-b.y, a.z-b.z);
const label = port => [port.line, port.fitting || 'Pipe end', port.dn ? 'DN ' + port.dn : 'DN unresolved', 'EL ' + mm(port.point.z) + ' mm'].join(' · ');
const portChoices = ports => ports.map(port => ({key:physicalPortKey(port.ref),
  label:label(port) + (port.warning ? ' · ' + port.warning : ''), target:port, point:port.point}));

async function findPorts(query, region, model, excludeRouteId) {
  const result = await query(region.point, {mode: 'plan', tolerance: region.tolerance, kinds: portKinds, excludeRouteId});
  if (!result) return {unavailable:true, ports:[]};
  if (result.total > result.hits.length) return {overflow: true, ports: []};
  const hits = result.hits.map(hit => ({hit, pixels: region.distance(hit.point)}))
    .filter(({pixels}) => pixels <= portSnapPixels).sort((a, b) => a.pixels - b.pixels);
  // Same-screen picks require a choice when their projected distance is indistinguishable.
  const closest = hits[0]?.pixels ?? Infinity;
  const ports = hits.filter(hit => hit.pixels <= closest + 2)
    .map(({hit}) => resolvePhysicalPort(model, hit.ref)).filter(Boolean);
  const outlets = ports.filter(port => port.kind === 'outlet');
  // A colocated terminal can be connected through its authored outlet.
  return {ports: ports.filter(port => port.kind !== 'terminal' || !outlets.some(outlet => distance(outlet.point, port.point) <= 1e-6))};
}

export function createPipeSnapRouting({host, shell, enabled, present, openTee}) {
  const renderer = shell.renderer, engine = () => shell.getRouteEngine?.();
  let pending = null, start = null, geometryOnly = false;
  let ticket = 0, frame = 0, hover = null, signature = '';

  function show(phase = '', message = '', choices = [], selectedKey = '') {
    const value = {phase, message, choices, selectedKey, geometryOnly};
    const key = JSON.stringify(value);
    if (key !== signature) { signature = key; present(value); }
  }

  function stopHover() {
    ticket++;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    hover = null;
  }

  function cancel({forgetStart = false, silent = false} = {}) {
    stopHover();
    const canceled = pending?.canceled;
    pending = null;
    if (forgetStart) start = null;
    renderer.clearSnapGlyph?.();
    if (silent) signature = '';
    else { canceled?.(); showStart(); }
  }

  function showStart() {
    if (start) show('start', 'Start at ' + label(start) + '. Draw along the connection axis.');
    else show();
  }

  function block(message) {
    pending = {phase: 'blocked', canceled: pending?.canceled};
    show('blocked', message);
  }

  function openRegion(event) {
    return !geometryOnly && enabled() && typeof shell.queryRoutePorts === 'function' && branchPointerRegion(event, renderer, host);
  }

  function leadPoint(raw, region, anchor) {
    const port = anchor && startAt(anchor);
    if (!port?.axis || !raw || !region) return null;
    const {point, axis} = port, xy = axis.x*axis.x + axis.y*axis.y;
    if (xy < 1e-8) return null;
    const t = ((raw.x-point.x)*axis.x + (raw.y-point.y)*axis.y) / xy;
    if (t * (port.kind === 'outlet' ? 1 : -1) <= 1) return null;
    const projected = {x: point.x + axis.x*t, y: point.y + axis.y*t, z: point.z + axis.z*t};
    return region.distance(projected) <= portSnapPixels ? projected : null;
  }

  function move(event, scope, update) {
    if (pending) return;
    const region = openRegion(event);
    if (!region) { stopHover(); update(null, null); return; }
    hover = {region, scope, update};
    ticket++;
    if (frame) return;
    frame = requestAnimationFrame(async () => {
      frame = 0;
      const pick = hover, currentTicket = ticket, routeEngine = engine(), model = routeEngine?.getState().model;
      if (!model) return;
      const result = await findPorts(shell.queryRoutePorts, pick.region, model, pick.scope.excludeRouteId);
      if (currentTicket !== ticket || pending || !pick.scope.current() || engine() !== routeEngine || routeEngine.getState().model !== model) return;
      const first = result.ports[0];
      if (result.overflow) show('hover', 'Zoom in to identify the intended pipe end.');
      else if (result.ports.length > 1) show('hover', 'Click to choose the pipe end and elevation.');
      else if (first) show('hover', label(first) + (first.warning ? ' · ' + first.warning : ' · Click for a connection.'));
      else showStart();
      pick.update(first || null, leadPoint(pick.scope.raw, pick.region, pick.scope.anchor));
    });
  }

  function showChoices(pick, choices, use, message, phase = 'choice') {
    Object.assign(pick, {phase, use, choiceMessage:message, choices, selectedKey:'',
      options:choices.map(({key,label}) => ({key,label}))});
    show(phase, message, pick.options);
  }

  function setChoice(key) {
    const pick = pending;
    if (!['choice','run-owner'].includes(pick?.phase)) return;
    if (!pick.current()) return cancel();
    const selected = pick.choices.find(option => option.key === key);
    if (key && !selected) return;
    pick.selectedKey = key;
    if (selected?.point) renderer.setSnapGlyph?.({mode:'END',point:selected.point});
    else renderer.clearSnapGlyph?.();
    show(pick.phase, pick.choiceMessage, pick.options, key);
  }

  function choose() {
    const pick = pending;
    if (!['choice','run-owner'].includes(pick?.phase) || !pick.selectedKey) return;
    if (!pick.current()) return cancel();
    const selected = pick.choices.find(option => option.key === pick.selectedKey);
    if (selected) void pick.use(selected.target);
  }

  async function select(pick, port) {
    if (pending !== pick || !pick.current()) return cancel();
    if (port.warning || !(port.dn > 0)) return block(port.warning || 'Resolve the selected nominal size before connecting.');
    if (port.kind === 'outlet' && pick.linkExisting) {
      pick.phase = 'finding-mate';
      show('preparing', 'Checking for a pipe end at this outlet…');
      const routeEngine = engine(), model = routeEngine.getState().model;
      const tolerance = routeEngine.getProjectDefaults()?.connectionToleranceMm ?? 1;
      if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance > 25) return block('Connection tolerance must be 0–25 mm.');
      let result;
      try { result = await shell.queryRoutePorts(port.point, {kind:'terminal', mode:'3d', tolerance:tolerance+1e-6, excludeRouteId:port.ref.routeId}); }
      catch (error) { if (pending === pick) block(error.message); return; }
      if (pending !== pick) return;
      if (!pick.current()) return cancel();
      if (result?.total > result.hits.length) return block('Several pipe ends meet this outlet. Review the ends before connecting.');
      const rejected = new Set(), mates = [];
      for (const hit of result?.hits || []) {
        const terminal = resolvePhysicalPort(model, hit.ref);
        try {
          checkBranchPortPair(port, terminal, tolerance);
          if (!(terminal.dn > 0)) throw Error('Resolve the existing pipe nominal size before connecting.');
          mates.push(terminal);
        } catch (error) { rejected.add(error.message); }
      }
      const link = terminal => { pending = null; pick.linkExisting(port, terminal); };
      if (mates.length === 1) return link(mates[0]);
      if (mates.length > 1) return showChoices(pick, portChoices(mates), link, 'Choose the existing pipe end to connect.');
      if (rejected.size) return block([...rejected].join('. '));
    }
    pending = null;
    pick.consume(port, port.point);
  }

  async function handOffTee(pick, run) {
    const current = () => pending === pick && pick.current();
    pick.phase = 'opening-tee';
    show('preparing', 'Opening tee placement for the selected run…');
    try {
      if (!await openTee(run, current) && pending === pick) cancel();
    } catch (error) {
      if (!current()) return;
      pick.phase = 'run-owner';
      show('run-owner', error.message, pick.options, pick.selectedKey);
    }
  }

  function placePointOnly() {
    const pick = pending;
    if (pick?.phase !== 'run-owner') return;
    if (!pick.current()) return cancel();
    const selected = pick.choices.find(option => option.key === pick.selectedKey);
    pending = null;
    showStart();
    pick.consume(null, selected && !selected.target.vertical ? selected.point : null);
  }

  async function click(event, scope, consume) {
    if (pending) return;
    stopHover();
    const region = openRegion(event), routeEngine = engine(), model = routeEngine?.getState().model;
    if (!region || !model) return consume(null, null);
    const pick = {current: () => scope.current() && engine() === routeEngine && routeEngine.getState().model === model, consume, linkExisting:scope.linkExisting};
    pending = pick;
    let result;
    try { result = await findPorts(shell.queryRoutePorts, region, model, scope.excludeRouteId); }
    catch (error) { if (pending === pick) block(error.message); return; }
    if (pending !== pick) return;
    if (!pick.current()) return cancel();
    const {ports, overflow} = result;
    if (overflow) return block('Zoom in to identify the intended pipe end.');
    if (ports.length === 1) return select(pick, ports[0]);
    if (ports.length > 1) {
      showChoices(pick, portChoices(ports), port => select(pick, port), 'Choose the pipe end and elevation.');
      return;
    }
    if (!result.unavailable && openTee && typeof shell.queryRouteSpatial === 'function') {
      let bare;
      try { bare = await findBareSpanRuns(shell.queryRouteSpatial, region, model); }
      catch (error) { if (pending === pick) block(error.message); return; }
      if (pending !== pick) return;
      if (!pick.current()) return cancel();
      if (bare.overflow) return block('Zoom in to identify the pipe span.');
      if (bare.choices.length) return showChoices(pick, bare.choices, run => handOffTee(pick, run),
        'Choose the run owner before opening tee placement for a new branch.', 'run-owner');
    }
    pending = null;
    showStart();
    consume(null, leadPoint(scope.raw, region, scope.anchor));
  }

  function startAt(point) { return start && point && distance(start.point, point) <= 1e-6 ? start : null; }

  async function preview({build, ends, current, applied, canceled}) {
    if (pending) return;
    stopHover();
    const routeEngine = engine(), base = routeEngine.getState().model;
    const review = {current, applied, canceled, routeEngine, phase: 'preparing'};
    pending = review;
    show('preparing', 'Checking pipe fit and connection…');
    const valid = () => pending === review && current() && engine() === routeEngine && routeEngine.getState().model === base;
    try {
      const draft = await build(valid);
      if (!valid() || !draft) return;
      const toleranceMm = routeEngine.getProjectDefaults()?.connectionToleranceMm ?? 1;
      const plan = await routeEngine.previewPipeSnapConnection({...draft, ends, toleranceMm});
      if (!valid()) return;
      Object.assign(review, {plan, phase: 'review'});
      show('review', ['Connect to ' + plan.change.ends.map(end => label(end.target)).join(' and ') + '.', ...plan.warnings].join(' '));
    } catch (error) {
      if (pending === review) block(error.message);
    } finally {
      if (pending === review && review.phase === 'preparing') cancel();
    }
  }

  async function apply() {
    const review = pending;
    if (!review?.plan || review.phase !== 'review') return;
    review.phase = 'applying';
    show('applying', 'Applying pipe connection…');
    try {
      const receipt = await review.routeEngine.applyBranchConnection(review.plan, {isCurrent: () => pending === review && review.current()});
      if (pending !== review) return;
      if (!receipt) return cancel();
      pending = null;
      cancel({forgetStart: true});
      review.applied(receipt);
    } catch (error) {
      if (pending === review) block(error.message);
    }
  }

  return {
    move, click, preview, apply, startAt, cancel,
    busy: () => Boolean(pending),
    remember(port) { start = port; showStart(); },
    clearStart() { start = null; if (!pending) show(); },
    setChoice, choose, placePointOnly,
    leave() { stopHover(); if (!pending) showStart(); },
    retire() { geometryOnly = false; cancel({forgetStart: true, silent: true}); },
    setGeometryOnly(value) { geometryOnly = value; cancel({forgetStart: true}); },
    modelChanged() {
      stopHover();
      if (pending?.phase === 'applying') return;
      if (pending || start) { start = null; block('Model changed. Pick the pipe connection again.'); }
    },
  };
}
