export const DWG_VERSIONS = Object.freeze(['AC1015','AC1018','AC1021','AC1024','AC1027','AC1032']);
export function signature(bytes) {
  return new TextDecoder('ascii').decode(new Uint8Array(bytes instanceof ArrayBuffer?bytes:bytes.buffer, bytes instanceof ArrayBuffer?0:bytes.byteOffset, Math.min(bytes.byteLength,6)));
}
export function requireDwg(bytes) {
  const version=signature(bytes);
  if(!DWG_VERSIONS.includes(version))throw Error('Not a supported binary DWG signature: '+version);
  if(bytes.byteLength<128)throw Error('Truncated DWG header');
  return version;
}
export async function sha256(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
}
