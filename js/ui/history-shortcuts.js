// Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z for the engineering model. Text fields keep their own undo;
// a list or an empty command line has none, so there the model steps back.
export function historyShortcut(ev){
 if(!(ev.ctrlKey||ev.metaKey)||ev.altKey||ev.defaultPrevented)return null;
 const t=ev.target;if(t?.isContentEditable||t?.closest?.('dialog[open]')||/^(INPUT|TEXTAREA)$/.test(t?.tagName||'')&&!(t.value===''&&t.closest?.('#hifi-cad-cmdbar'))&&!/^(button|checkbox|radio|range|color|file)$/.test(t.type||''))return null;
 const key=String(ev.key||'').toLowerCase();return key==='z'?(ev.shiftKey?'redo':'undo'):key==='y'&&!ev.shiftKey?'redo':null;
}
