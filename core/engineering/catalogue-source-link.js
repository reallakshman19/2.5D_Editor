/** Web address of a catalogue source row. The catalogue sits beside this site's own repository, so its
 *  owner is read from the page address; null where the page is not served from there. */
export function catalogueSourceUrl(revision,source,row,host=globalThis.location?.hostname||''){
 const owner=/^([a-z\d-]+)\.github\.io$/i.exec(host)?.[1];
 return owner?`https://github.com/${owner}/PipeComponentData/blob/${revision}/${source}#L${row}`:null;
}
