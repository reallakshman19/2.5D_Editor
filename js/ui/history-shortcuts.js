// Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z for the engineering model. Text fields keep their own undo.
export function historyShortcut(ev){
 if(!(ev.ctrlKey||ev.metaKey)||ev.altKey||ev.defaultPrevented)return null;
 const t=ev.target;if(t?.isContentEditable||t?.closest?.('dialog[open]')||/^(INPUT|TEXTAREA|SELECT)$/.test(t?.tagName||'')&&!/^(button|checkbox|radio|range|color|file)$/.test(t.type||''))return null;
 const key=String(ev.key||'').toLowerCase();return key==='z'?(ev.shiftKey?'redo':'undo'):key==='y'&&!ev.shiftKey?'redo':null;
}
