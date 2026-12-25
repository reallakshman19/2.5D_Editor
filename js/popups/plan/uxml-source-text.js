// Reads UXML text into sections and items with their positions, so an export can change one item and leave
// every other character of the file as it was. One reader for the browser and for Node.
// More forgiving than strict XML inside quoted values ("<" and ">" are taken as text); a cut-off file is refused.
const NAMED = { quot: '"', apos: "'", lt: '<', gt: '>', amp: '&' };
const decode = s => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(quot|apos|lt|gt|amp));/gi, (all, hex, dec, name) => {
  if (name) return NAMED[name.toLowerCase()];
  const code = hex ? parseInt(hex, 16) : Number(dec);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
});
/** ">" may stand as it is in XML; it is escaped unless the text being replaced had it bare. */
export const escapeUxmlAttr = (value, quote = "'", bareGt = false) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, bareGt ? '>' : '&gt;').replace(quote === '"' ? /"/g : /'/g, quote === '"' ? '&quot;' : '&apos;');
const localName = name => name.slice(name.indexOf(':') + 1).toLowerCase();
const incomplete = what => Error(`Incomplete UXML document: ${what}`);

function readAttributes(text, from, to) {
  const out = [], re = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  re.lastIndex = from;
  for (let m; (m = re.exec(text)) && m.index < to;) {
    const quote = m[2] === undefined ? "'" : '"', raw = m[2] ?? m[3], end = m.index + m[0].length - 1;
    out.push({ name: m[1], value: decode(raw), start: end - raw.length, end, quote });
  }
  return out;
}

/** Each tag of the document in turn; quoted values, comments, CDATA and instructions are stepped over whole. */
function* tags(text) {
  let i = 0;
  while ((i = text.indexOf('<', i)) >= 0) {
    const skip = [['<!--', '-->', 'a comment'], ['<![CDATA[', ']]>', 'a CDATA block'], ['<?', '?>', 'an instruction'], ['<!', '>', 'a declaration']].find(([open]) => text.startsWith(open, i));
    if (skip) {
      const end = text.indexOf(skip[1], i + skip[0].length);
      if (end < 0) throw incomplete(`${skip[2]} is not closed`);
      i = end + skip[1].length; continue;
    }
    const name = /^<(\/?)([A-Za-z_][\w:.-]*)/.exec(text.slice(i, i + 200));
    if (!name) { i++; continue; }
    let j = i + name[0].length, quote = null;
    for (; j < text.length; j++) {
      const ch = text[j];
      if (quote) { if (ch === quote) quote = null; } else if (ch === '"' || ch === "'") quote = ch; else if (ch === '>') break;
    }
    if (j >= text.length) throw incomplete(`<${name[2]}> is not closed`);
    yield { name: name[2], closing: !!name[1], start: i, end: j + 1, nameEnd: i + name[0].length, selfClosed: text[j - 1] === '/' };
    i = j + 1;
  }
}

/**
 * @returns {{attrs:Object, sections:Array, closeStart:number}} `sections` are the elements directly under <UXML>, each
 * with `attributes` and `items`; positions are offsets into `text`.
 */
export function scanUxmlSource(text) {
  let root = null, section = null, closeStart = -1;
  const sections = [], stack = [];
  for (const tag of tags(text)) {
    if (!root) {
      if (tag.closing || localName(tag.name) !== 'uxml') throw Error('Expected <UXML> root element');
      root = tag; if (tag.selfClosed) { closeStart = tag.end; break; }
      stack.push(tag.name); continue;
    }
    if (tag.closing) {
      if (stack.at(-1)?.toLowerCase() !== tag.name.toLowerCase()) throw Error(`Malformed UXML: </${tag.name}> closes <${stack.at(-1)}>`);
      stack.pop();
      if (stack.length === 1) { section.closeStart = tag.start; section.end = tag.end; section = null; }
      if (!stack.length) { closeStart = tag.start; break; }
      continue;
    }
    const attributes = readAttributes(text, tag.nameEnd, tag.end);
    if (stack.length === 1) {
      section = { tag: tag.name, start: tag.start, openEnd: tag.end, closeStart: tag.end, end: tag.end, selfClosed: tag.selfClosed, attributes, items: [] };
      sections.push(section);
      if (tag.selfClosed) section = null;
    } else if (stack.length === 2 && ['item', 'component'].includes(localName(tag.name))) section.items.push({ start: tag.start, end: tag.end, attributes });
    if (!tag.selfClosed) stack.push(tag.name);
  }
  if (!root) throw Error('Expected <UXML> root element');
  if (closeStart < 0) throw incomplete(`<${stack.at(-1)}> is not closed`);
  return { attrs: Object.fromEntries(readAttributes(text, root.nameEnd, root.end).map(a => [a.name, a.value])), sections, closeStart };
}

const plain = attributes => Object.fromEntries(attributes.filter(a => a.name !== 'data').map(a => [a.name, a.value]));
export function readUxmlData(element, label, warnings) {
  const data = element.attributes.find(a => a.name === 'data');
  if (!data) return element.attributes.length ? plain(element.attributes) : null;
  try { return JSON.parse(data.value); }
  catch (err) { warnings.push(`Malformed JSON in ${label}: ${err?.message || 'parse error'} (skipped)`); return null; }
}
const sectionIndexCache = new WeakMap();
export const uxmlSection = (scan, tag) => {
  if (!scan?.sections) return undefined;
  let index = sectionIndexCache.get(scan.sections);
  if (!index) {
    index = new Map();
    for (const s of scan.sections) {
      const name = localName(s.tag);
      if (!index.has(name)) index.set(name, s);
    }
    sectionIndexCache.set(scan.sections, index);
  }
  return index.get(tag.toLowerCase());
};

/**
 * Applies changes to the text itself. `changes`: [{tag, value}] for a single-record section, [{tag, index, value}] for
 * an item, [{tag, append:[values]}] for new items. Everything not named keeps its exact characters.
 */
export function patchUxmlSource(text, scan, changes) {
  const edits = [], added = new Map(), eol = text.includes('\r\n') ? '\r\n' : '\n';
  const setData = (element, value) => {
    const data = element.attributes.find(a => a.name === 'data');
    if (data) edits.push([data.start, data.end, escapeUxmlAttr(JSON.stringify(value), data.quote, text.slice(data.start, data.end).includes('>'))]);
    else {
      const at = element.end ?? element.openEnd, head = text.slice(element.start, element.openEnd ?? at), tail = /\s*\/?>$/.exec(head)[0];
      const from = element.start + /^<[\w:.-]+/.exec(head)[0].length, to = element.start + head.length - tail.length;
      edits.push([from, to, ` data='${escapeUxmlAttr(JSON.stringify(value))}'`]);
    }
  };
  for (const c of changes) {
    const section = uxmlSection(scan, c.tag);
    if (c.append) added.set(c.tag, [...(added.get(c.tag) || []), ...c.append]);
    else if (c.index !== undefined) setData(section.items[c.index], c.value);
    else if (section) setData(section, c.value);
    else edits.push([scan.closeStart, scan.closeStart, `  <${c.tag} data='${escapeUxmlAttr(JSON.stringify(c.value))}'/>${eol}`]);
  }
  for (const [tag, values] of added) {
    const section = uxmlSection(scan, tag), rows = values.map(v => `    <Item data='${escapeUxmlAttr(JSON.stringify(v))}'/>${eol}`).join('');
    if (!section) edits.push([scan.closeStart, scan.closeStart, `  <${tag}>${eol}${rows}  </${tag}>${eol}`]);
    else if (section.selfClosed) {
      const head = text.slice(section.start, section.openEnd).replace(/\s*\/>$/, '>');
      edits.push([section.start, section.openEnd, `${head}${eol}${rows}  </${section.tag}>`]);
    } else {
      const last = section.items.at(-1), before = text.slice(last ? last.end : section.openEnd, section.closeStart), lineStart = before.lastIndexOf('\n') + 1;
      const at = section.closeStart - (before.length - lineStart), clean = lineStart > 0 && !before.slice(lineStart).trim();
      edits.push(clean ? [at, at, rows] : [section.closeStart, section.closeStart, eol + rows + '  ']);
    }
  }
  let out = '', at = 0;
  for (const [start, end, value] of edits.map((e, i) => [...e, i]).sort((a, b) => a[0] - b[0] || a[3] - b[3])) { out += text.slice(at, start) + value; at = end; }
  return out + text.slice(at);
}
