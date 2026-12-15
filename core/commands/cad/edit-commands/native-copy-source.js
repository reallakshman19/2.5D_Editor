/** A copy can borrow immutable source tags only from its own native document.
 * The descriptor is value-only and safe across the worker boundary. */
export function resolveNativeCopySource(document,descriptor,type){
 if(!descriptor)return [];
 const record=document.recordByStart.get(descriptor.recordStart);
 if(document.id!==descriptor.documentId||!record||record.id!==descriptor.recordId||record.type!==type)throw Error('Clipboard native source record no longer matches');
 validateCopyReferences(record.rawTags);
 return record.rawTags;
}
export function nativeCopySource(document,entity){
 const raw=entity.source.rawTags?.length?entity.source.rawTags:entity.source.copiedRawTags||[];
 if(entity.source.affineNativePayload?.length||entity.source.affinePayloadRelocated)throw Error('Relocated native payload requires a lossless move');
 if(!raw.length)return null;
 const record=document.recordByStart.get(raw[0].start);
 if(!record||record.type!==entity.type||record.rawTags.length!==raw.length||raw.some((t,i)=>t!==record.rawTags[i]))throw Error('Native copy record does not match source custody');
 validateCopyReferences(raw);
 return {documentId:document.id,recordStart:record.span.start,recordId:record.id};
}

function validateCopyReferences(raw){
 // Borrow opaque values, not opaque handle ownership. Existing source command
 // validation also refuses compound records. Ordinary owner 330 is regenerated.
 let owners=0;for(const t of raw){const c=t.code;if(c===330&&++owners===1)continue;if(c===102||(c>=320&&c<=369)||(c>=390&&c<=399)||c===480||c===481||c===1005)throw Error('Native reference closure requires a lossless move');}
}
