import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRouteEngine } from '../editor/route-engine.js';
import { initMacroTerminal } from '../macro/macro-terminal.js';

const terminal = fs.readFileSync('macro/macro-terminal.js', 'utf8');

function countOf(source, text) {
  return source.split(text).length - 1;
}

assert.ok(
  ['host', 'ctx', 'runScript', 'lintScript', 'setScript', 'getScript', 'toggleScriptPanel', 'exportLastReport'].every((m) => terminal.includes(m)),
  'initMacroTerminal must expose script panel API'
);

// Click the real Run button: it must execute the textarea script and follow the Stop on error box.
async function clickRun(stopOnError) {
  const nodes = new Map(), previous = globalThis.document, engine = createRouteEngine();
  const make = () => ({ style: {}, value: '', checked: false, textContent: '', listeners: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, addEventListener(type, fn) { this.listeners[type] = fn; }, removeEventListener() {}, appendChild() {}, after() {}, setAttribute() {}, querySelectorAll: () => [], querySelector(s) { if (!nodes.has(s)) nodes.set(s, make()); return nodes.get(s); } });
  globalThis.document = { createElement: make, body: make(), getElementById: () => null, addEventListener() {}, removeEventListener() {} };
  try {
    initMacroTerminal({ container: make(), renderer: {}, getComponents: () => [], setComponents() {}, getDomain: () => ({}), getRouteEngine: () => engine });
    nodes.get('#macro-script-textarea').value = 'LINE 0,0,0 1000,0,0\nNOT_A_COMMAND\nLINE 0,500,0 1000,500,0';
    nodes.get('#macro-script-stop-on-error').checked = stopOnError;
    await nodes.get('#macro-run-script').listeners.click();
    return engine.getRoutes().length;
  } finally {
    engine.dispose();
    globalThis.document = previous;
  }
}
assert.equal(await clickRun(true), 0, 'Stop on error rolls the script back');
assert.equal(await clickRun(false), 2, 'without it the valid lines are kept');

assert.ok(
  terminal.includes('createMacroScriptDownloadPayload(lastScriptReport)'),
  'Export must serialize last script report through IO helper'
);

assert.ok(
  terminal.includes('setScript(buildMacroScriptExample())'),
  'Example button must populate deterministic example script'
);

assert.equal(
  countOf(terminal, 'lastScriptReport = report'),
  1,
  'runScript should update lastScriptReport exactly once'
);

console.log('PASS macro-script-panel-api-contract.smoke.mjs');
