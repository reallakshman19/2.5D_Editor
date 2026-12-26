const extension = /\.(solidplan|eng\d+d|uxmlz|uxmlgz|uxml)(?:\.gz)?$/i;

export function projectFileStem(name, fallback = 'engineering') {
  const stem = String(name ?? '').trim().replace(extension,'')
    .replace(/[\\/:*?"<>|\x00-\x1f]+/g,'-').slice(0,120).replace(/^[. ]+|[. ]+$/g,'');
  if (!stem) return fallback;
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem) ? '_'+stem : stem;
}
