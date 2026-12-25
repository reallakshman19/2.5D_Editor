const MAX_MACRO_HISTORY = 200;
const _entries = [];
const _redo = [];

export function pushHistory(entry) {
  if (!entry) return;
  if (_entries.length >= MAX_MACRO_HISTORY) {
    _entries.shift();
  }
  _entries.push(entry);
  _redo.length = 0;
}

export function historyCount() {
  return _entries.length;
}

export function redoCount() {
  return _redo.length;
}

export function clearHistory() {
  _entries.length = 0;
  _redo.length = 0;
}

export function undoLast(context) {
  const entry = _entries.pop();
  if (!entry) return { ok: false, message: 'Nothing to undo' };
  if (typeof entry.undo !== 'function') return { ok: false, message: 'Last command is not undoable' };
  entry.undo(context);
  if (typeof entry.redo === 'function') _redo.push(entry);
  return { ok: true, message: entry.undoMessage || `Undid ${entry.label || 'last command'}` };
}

export function redoLast(context) {
  const entry = _redo.pop();
  if (!entry || typeof entry.redo !== 'function') return { ok: false, message: 'Nothing to redo' };
  entry.redo(context);
  _entries.push(entry);
  return { ok: true, message: entry.redoMessage || `Redid ${entry.label || 'last undo'}` };
}
