/**
 * js/renderer/cad-viewport-controls.js
 *
 * Manages CAD viewport mouse bindings, Spacebar temporary pan, viewport lock,
 * and safe GLB blob download delivery without bloating SceneRenderer.
 */
import {onKey} from '../commands/keys.js';

export function applyCadMouseMapping(controls, THREE, {
  profileName = 'draft2d',
  spacePanning = false,
  viewLocked = false,
  orbit = false,
} = {}) {
  if (!controls || !THREE?.MOUSE) return;
  const is3d = profileName === '3d';

  controls.enabled = !viewLocked;
  controls.enableRotate = is3d || Boolean(orbit);
  controls.screenSpacePanning = !is3d;

  // The same in every view: the left button picks, the middle button moves the view.
  // The controls themselves turn the view while Shift is held with a button that moves it.
  controls.mouseButtons = { LEFT: spacePanning ? THREE.MOUSE.PAN : null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
}

/**
 * Alt + left drag turns a 3D view, and a double click with the middle button fits it.
 * Works on the canvas's parent in the capture phase, just before the view controls see the press.
 */
export function installViewDrag(renderer, THREE) {
  const canvas = renderer._renderer.domElement, host = canvas.parentElement;
  if (!host?.addEventListener) return () => {};
  let lastMiddle = 0, drag = null;
  const down = (ev) => {
    drag = null;
    if (ev.target !== canvas || renderer._viewLocked) return;
    if (ev.button === 0) {
      const turn = (ev.altKey || renderer._orbitTool) && renderer._controls.enableRotate && !renderer._spacePanning;
      renderer._controls.mouseButtons.LEFT = renderer._spacePanning ? THREE.MOUSE.PAN : (turn ? THREE.MOUSE.ROTATE : null);
      if (turn && renderer._orbitTool) { drag = { x: ev.clientX, y: ev.clientY, moved: false }; standUpright(renderer); }
    }
    if (ev.button !== 1) return;
    if (ev.timeStamp - lastMiddle < 350) { lastMiddle = 0; renderer.fitAll?.(); } else lastMiddle = ev.timeStamp;
  };
  // The browser's own scrolling with the middle button would get in the way.
  const mouse = (ev) => { if (ev.button === 1 && ev.target === canvas) ev.preventDefault(); };
  // Turning the view ends with a click on the page. It must not pick or place anything.
  const move = (ev) => { if (drag && ev.buttons & 1 && Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) > 4) drag.moved = true; };
  const click = (ev) => { if (drag?.moved && ev.target === canvas) { ev.preventDefault(); ev.stopImmediatePropagation(); } drag = null; };
  const all = [['pointerdown', down], ['mousedown', mouse], ['pointermove', move], ['click', click]];
  for (const [name, run] of all) host.addEventListener(name, run, true);
  return () => { for (const [name, run] of all) host.removeEventListener(name, run, true); };
}

// A plan is seen with north at the top. To turn it, the height of the model has to be the upright of the view.
function standUpright(renderer) {
  const camera = renderer._camera;
  if (renderer._isCadMode || camera.up.y === 1) return;
  camera.up.set(0, 1, 0); renderer._controls.update();
}

/** Left-button dragging turns the view, in the flat views too, until it is switched off. */
export function setOrbitTool(renderer, on) {
  renderer._orbitTool = Boolean(on);
  renderer._applyControlsForProfile(renderer._visualProfile);
  renderer._renderer.domElement.style.cursor = renderer._orbitTool ? 'grab' : '';
}

export function setViewportLocked(controls, locked, setViewerStatus = null) {
  const isLocked = Boolean(locked);
  if (controls) controls.enabled = !isLocked;
  setViewerStatus?.(isLocked ? 'View locked' : 'View unlocked', isLocked ? 'active' : 'idle');
  return isLocked;
}

export function installSpacePanArbitrator({
  container,
  renderer,
  cadSession,
  onRightClick = null,
  isActive = () => Boolean(cadSession?.hasDocument?.()),
} = {}) {
  if (!container || typeof window === 'undefined') {
    return { isSpacePanning: () => false, destroy() {} };
  }

  let spaceHeld = false;
  let rightDownPos = null;
  let panningGrab = false;
  let deferredRelease = false;

  const setSpaceState = (active) => {
    const next = Boolean(active);
    if (next && renderer?._viewLocked) return;
    if (spaceHeld === next) return;
    spaceHeld = next;
    renderer?.setSpacePanning?.(next);
    if (!panningGrab) {
      container.style.cursor = next && !renderer?._viewLocked ? 'grab' : '';
    }
  };

  const onKeyDown = (ev) => {
    if (ev.code !== 'Space') return;
    const focus = document.activeElement, tag = focus?.tagName?.toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || focus?.isContentEditable) return;
    // A button reached with the keyboard keeps its Space key.
    if (!isActive() || focus?.matches?.('button:focus-visible,summary:focus-visible,a:focus-visible,[role="menuitem"]')) return;
    ev.preventDefault();
    deferredRelease = false;
    setSpaceState(true);
  };

  const onKeyUp = (ev) => {
    if (ev.code !== 'Space') return;
    if (panningGrab) {
      deferredRelease = true;
      return;
    }
    setSpaceState(false);
  };

  const onBlur = () => {
    deferredRelease = false;
    panningGrab = false;
    setSpaceState(false);
  };

  const onPointerDown = (ev) => {
    if (!renderer?._viewLocked && spaceHeld && ev.button === 0) {
      panningGrab = true;
      container.style.cursor = 'grabbing';
    }
    if (ev.button === 2) {
      rightDownPos = { x: ev.clientX, y: ev.clientY, target: ev.target };
    }
  };

  const onPointerUp = (ev) => {
    if (panningGrab && ev.button === 0) {
      panningGrab = false;
      if (deferredRelease) {
        deferredRelease = false;
        setSpaceState(false);
      }
      container.style.cursor = spaceHeld ? 'grab' : '';
    }
    if (ev.button === 2 && rightDownPos) {
      const dist = Math.hypot(ev.clientX - rightDownPos.x, ev.clientY - rightDownPos.y);
      const target = rightDownPos.target;
      rightDownPos = null;
      if (dist < 4 && cadSession?.hasDocument?.() && typeof onRightClick === 'function') {
        onRightClick(ev, target);
      }
    }
  };

  const onContextMenu = (ev) => {
    if (cadSession?.hasDocument?.()) ev.preventDefault();
  };

  const offKeys = onKey(onKeyDown, { late: true });
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  container.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('pointerup', onPointerUp);
  container.addEventListener('contextmenu', onContextMenu);

  return {
    // While the left button moves or turns the view, it neither drags parts nor draws a rectangle.
    isSpacePanning: () => spaceHeld || Boolean(renderer?._orbitTool),
    destroy() {
      offKeys();
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      container.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointerup', onPointerUp);
      container.removeEventListener('contextmenu', onContextMenu);
      setSpaceState(false);
    },
  };
}

export function attachWebGLContextRecovery(domElement, { onLost, onRestored } = {}) {
  if (!domElement || typeof domElement.addEventListener !== 'function') return () => {};
  const handleLost = (ev) => {
    ev?.preventDefault?.();
    onLost?.(ev);
  };
  const handleRestored = (ev) => {
    onRestored?.(ev);
  };
  domElement.addEventListener('webglcontextlost', handleLost, false);
  domElement.addEventListener('webglcontextrestored', handleRestored, false);
  return () => {
    domElement.removeEventListener('webglcontextlost', handleLost, false);
    domElement.removeEventListener('webglcontextrestored', handleRestored, false);
  };
}

export function triggerSafeBlobDownload(blob, filename = 'scene.glb') {
  if (!blob || typeof document === 'undefined' || typeof URL === 'undefined') return false;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body?.appendChild?.(a);
  a.click();
  setTimeout(() => {
    try { URL.revokeObjectURL(url); } catch (_) {}
    try { a.remove(); } catch (_) {}
  }, 1000);
  return true;
}
