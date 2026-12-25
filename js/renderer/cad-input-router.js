/**
 * js/renderer/cad-input-router.js
 *
 * Single deterministic keyboard & shortcut router for CAD tools, grips, hover cycling,
 * context menus, modals, and idle selection. Signs in with js/commands/keys.js, so Escape and the
 * shortcuts come before the late listeners. Letters are not used here: they start a word in the command line.
 */

import { onKey } from '../commands/keys.js';
import { handleCadEscapeKey } from '../tabs/viewer-cad-esc.js';

export class CadInputRouter {
  constructor(coordinator = null) {
    this.coordinator = coordinator;
    this._onKeyDown = null;
  }

  attach() {
    this.destroy();
    this._onKeyDown = onKey((ev) => this.handleKeyDown(ev));
  }

  handleKeyDown(ev) {
    const coord = this.coordinator;
    if (!coord?.hasDocument?.() || ev?.defaultPrevented || coord._ctx?.isViewerActive?.()===false) return false;

    const fnKey = String(ev.key || '').toUpperCase();
    const target = ev.target || (typeof document !== 'undefined' ? document.activeElement : null);
    const tag = String(target?.tagName || '').toUpperCase();
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target?.isContentEditable);

    if(coord._ctx?.isSharedNativeEditActive?.()&&['Escape','Enter','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','PageUp','PageDown'].includes(ev.key))return false;
    if (fnKey === 'F8') {
      ev.preventDefault?.();
      coord.toggleOrtho?.();
      return true;
    }
    if (fnKey === 'F10') {
      ev.preventDefault?.();
      coord.togglePolar?.();
      return true;
    }
    if (fnKey === 'F3' && !isTyping) {
      ev.preventDefault?.();
      coord.toggleSnap?.();
      return true;
    }
    if (fnKey === 'F9' && !isTyping) {
      ev.preventDefault?.();
      coord.toggleGridSnap?.();
      return true;
    }

    if (ev.key === 'Escape') {
      return handleCadEscapeKey(coord, ev, { isTyping, target });
    }

    if (coord._textEditPrompt?.isOpen?.() || coord.annotateController?._textPrompt?.isOpen?.() || isTyping) {
      return false;
    }

    const mod = Boolean(ev.ctrlKey || ev.metaKey);
    const key = String(ev.key || '').toLowerCase();
    if (mod && !ev.altKey && (key === 'z' || key === 'y' || key === 's')) {
      ev.preventDefault?.();
      return coord.handleShortcutKey
        ? Boolean(coord.handleShortcutKey(key, ev.shiftKey))
        : (key === 's' ? (coord.submitSaveDxf?.(), true) : (key === 'z' && !ev.shiftKey ? (coord.undo?.(), true) : (coord.redo?.(), true)));
    }

    if (coord.draftController?.isToolActive?.()) {
      if (key === 'c') return false; // "C" closes the line from the command line, like every other word; Ctrl+C never does
      coord.draftController._onKeyDown?.(ev);
      return true;
    }
    if (coord.insertController?.isToolActive?.()) {
      coord.insertController._onKeyDown?.(ev);
      return true;
    }
    if (coord.annotateController?.isToolActive?.()) {
      return Boolean(coord.annotateController.handleKeyDown?.(ev));
    }
    if (coord.modifyController?.isToolActive?.()) {
      coord.modifyController.handleKeyDown?.(ev);
      return true;
    }

    if (ev.key === 'Tab') {
      coord.hoverController?._handleKeyDown?.(ev);
      return true;
    }

    if (mod && !ev.altKey) {
      if (['a', 'c', 'x', 'v'].includes(key)) {
        const handled = coord.handleShortcutKey
          ? coord.handleShortcutKey(key, ev.shiftKey)
          : (key === 'a' ? (coord.selectAllVisible?.(), true)
            : key === 'c' ? coord.copySelection?.()
            : key === 'x' ? coord.cutSelection?.()
            : coord.pasteClipboard?.());
        if (handled) ev.preventDefault?.();
        return Boolean(handled);
      }
      return false;
    }

    if (!ev.altKey && !coord.isAnyToolActive()) {
      if (ev.key === 'Delete' || ev.key === 'Backspace') {
        const res = coord.modifyController?.deleteSelection?.();
        if (res) { ev.preventDefault?.(); ev.stopPropagation?.(); }
        return true;
      }
    }
    return false;
  }

  destroy() {
    this._onKeyDown?.();
    this._onKeyDown = null;
  }
}
