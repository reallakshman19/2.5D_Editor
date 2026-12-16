import {BINARY_DXF_SIGNATURE,binaryGroupType,binaryValue} from '../dxf-binary-tags.js';
import {drainCadSteps} from '../../../core/cad-work-slices.js';
import { dxfVersionNumber } from '../native-units.js';
/** Lossless byte-backed token views. Values are decoded lazily; source bytes never normalize. */
class DxfToken {
  constructor(stream, code, line, start, codeEnd, valueStart, valueEnd, end, binaryLexeme=null) {
    this.stream=stream;this.code=code;this.line=line;this.start=start;this.codeEnd=codeEnd;
    this.valueStart=valueStart;this.valueEnd=valueEnd;this.end=end;this.binaryLexeme=binaryLexeme;
    Object.freeze(this);
  }
  get value() { return this.binaryLexeme ?? this.stream.decodeSpan(this.valueStart, this.valueEnd); }
  get rawCode() { return this.stream.binary ? String(this.code) : this.stream.decodeSpan(this.start, this.codeEnd); }
  get span() { return { start: this.start, end: this.end }; }
  get codeSpan() { return { start: this.start, end: this.codeEnd }; }
  get valueSpan() { return { start: this.valueStart, end: this.valueEnd }; }
}

const CODEPAGES = {
  ANSI_1250: 'windows-1250', ANSI_1251: 'windows-1251', ANSI_1252: 'windows-1252',
  ANSI_1253: 'windows-1253', ANSI_1254: 'windows-1254', ANSI_1255: 'windows-1255',
  ANSI_1256: 'windows-1256', ANSI_1257: 'windows-1257', ANSI_1258: 'windows-1258',
  ANSI_932: 'shift_jis', ANSI_936: 'gbk', ANSI_949: 'euc-kr', ANSI_950: 'big5',
  DOS866: 'ibm866', UTF_8: 'utf-8', UTF8: 'utf-8',
};

export class DxfTokenStream {
  #bytes;
  #decoder = new TextDecoder('utf-8', { fatal: true });
  #reportedDecodeOffsets = new Set();
  constructor(input, {defer=false}={}) {
    this.inputKind = typeof input === 'string' ? 'text' : 'bytes';
    if (typeof input === 'string') this.#bytes = new TextEncoder().encode(input);
    else if (input instanceof ArrayBuffer) this.#bytes = new Uint8Array(input.slice(0));
    else if (input instanceof Uint8Array) this.#bytes = new Uint8Array(input);
    else throw new TypeError('DXF input must be a string, Uint8Array or ArrayBuffer');
    this.tokens = [];
    this.diagnostics = [];
    this.cursor = 0;
    this.encoding = 'utf-8';
    this.declaredCodepage = null;
    this.acadVersion = null;
    this.newline = null;
    const signature = BINARY_DXF_SIGNATURE;
    this.binary = this.#bytes.length >= signature.length && [...signature].every((c, i) => this.#bytes[i] === c.charCodeAt(0));
    this.binaryCodeWidth=null;
    if(!defer)drainCadSteps(this.prepareSteps());
  }
  *prepareSteps(){
    if(this.binary)yield* this._tokenizeBinary(BINARY_DXF_SIGNATURE.length);
    else yield* this._tokenize();
    yield* this._encoding();
  }
  /** Compact, lossless token custody for the preparation worker. No entity model is duplicated. */
  preparedPacket(){return drainCadSteps(this.preparedPacketSteps());}
  *preparedPacketSteps() {
    const Word=this.#bytes.length>0xffffffff?Float64Array:Uint32Array;
    const spans=new Word(this.tokens.length*7);
    for(let i=0;i<this.tokens.length;i++){
      if((i&1023)===0)yield {phase:'Packing source custody',completed:i,total:this.tokens.length};
      const t=this.tokens[i],at=i*7;
      spans[at]=t.code===null?0:t.code+6;spans[at+1]=t.line;spans[at+2]=t.start;
      spans[at+3]=t.codeEnd;spans[at+4]=t.valueStart;spans[at+5]=t.valueEnd;spans[at+6]=t.end;
    }
    return {schema:'dxf-token-custody/v1',bytes:this.#bytes.slice(),spans,
      metadata:{inputKind:this.inputKind,encoding:this.encoding,declaredCodepage:this.declaredCodepage,acadVersion:this.acadVersion,newline:this.newline,binary:this.binary,binaryCodeWidth:this.binaryCodeWidth,bomLength:this.bomLength},
      diagnostics:this.diagnostics,reportedDecodeOffsets:[...this.#reportedDecodeOffsets]};
  }
  static *restorePreparedSteps(input,packet) {
    const source=typeof input==='string'?new TextEncoder().encode(input):input instanceof ArrayBuffer?new Uint8Array(input):input;
    if(packet?.schema!=='dxf-token-custody/v1'||!(packet.bytes instanceof Uint8Array)||!(packet.spans instanceof Uint32Array||packet.spans instanceof Float64Array)||packet.spans.length%7||source.length!==packet.bytes.length)throw Error('Invalid prepared DXF custody');
    // A checkpoint may own the source itself. A separately supplied source
    // still requires exact byte comparison; identity is not a hash shortcut.
    if(source===packet.bytes)yield {phase:'Verifying prepared source',completed:source.length,total:source.length};
    else for(let i=0;i<source.length;i++){
      if((i&65535)===0)yield {phase:'Verifying prepared source',completed:i,total:source.length};
      if(source[i]!==packet.bytes[i])throw Error('Prepared DXF source bytes differ');
    }
    const stream=new DxfTokenStream(packet.bytes,{defer:true}),m=packet.metadata;
    if(m.inputKind!==(typeof input==='string'?'text':'bytes')||m.binary!==stream.binary)throw Error('Prepared DXF format differs');
    for(const k of ['inputKind','encoding','declaredCodepage','acadVersion','newline','binary','binaryCodeWidth','bomLength'])stream[k]=m[k];
    stream.#decoder=new TextDecoder(stream.encoding,{fatal:true});
    stream.diagnostics=packet.diagnostics;stream.#reportedDecodeOffsets=new Set(packet.reportedDecodeOffsets);
    const a=packet.spans,wide=a instanceof Float64Array;
    let previousEnd=0;
    for(let i=0;i<a.length;i+=7){
      if((i/7&1023)===0)yield {phase:'Adopting prepared tokens',completed:i/7,total:a.length/7};
      // Read packed fields directly; avoid one typed-array view, iterator and
      // temporary validation array per native token. Uint32 already guarantees
      // nonnegative safe integers; wide packets retain individual checks.
      const code=a[i],line=a[i+1],start=a[i+2],codeEnd=a[i+3],valueStart=a[i+4],valueEnd=a[i+5],end=a[i+6];
      if((wide&&(!Number.isSafeInteger(code)||!Number.isSafeInteger(line)||!Number.isSafeInteger(start)||!Number.isSafeInteger(codeEnd)||!Number.isSafeInteger(valueStart)||!Number.isSafeInteger(valueEnd)||!Number.isSafeInteger(end)))||code>1077||start<previousEnd||start>codeEnd||codeEnd>valueStart||valueStart>valueEnd||valueEnd>end||end>source.length)throw Error('Invalid prepared DXF token span');
      const c=code===0?null:code-6,lexeme=stream.binary?binaryValue(stream.#bytes,valueStart,binaryGroupType(c)).value:null;
      stream.tokens.push(new DxfToken(stream,c,line,start,codeEnd,valueStart,valueEnd,end,lexeme));previousEnd=end;
    }
    return stream;
  }
  get originalBytes() { return this.#bytes.slice(); }
  get byteLength() { return this.#bytes.length; }
  get text() { return this.binary?this.tokens.map(t=>t.code+'\n'+t.value+'\n').join(''):this.decodeSpan(0, this.#bytes.length); }
  byteSlice(start = 0, end = this.#bytes.length) { return this.#bytes.slice(start, end); }
  decodeSpan(start, end) {
    try { return this.#decoder.decode(this.#bytes.subarray(start, end)); }
    catch {
      if (!this.#reportedDecodeOffsets.has(start)) {
        this.#reportedDecodeOffsets.add(start);
        this.diagnostics.push({ code: 'DECODE_ERROR', severity: 'error', offset: start, encoding: this.encoding });
      }
      return new TextDecoder(this.encoding).decode(this.#bytes.subarray(start, end));
    }
  }
  *_tokenizeBinary(offset) {
    // The canonical first tag is 0/SECTION (or 0/EOF). Its code width is distinguishable
    // before reading the header, including headerless R12 files.
    this.binaryCodeWidth=this.#bytes[offset+1]===0?2:1;
    const width=this.binaryCodeWidth,bytes=this.#bytes;
    let at=offset;
    while(at<bytes.length){
      if((this.tokens.length&1023)===0)yield {phase:'Tokenizing',completed:at,total:bytes.length};
      const start=at;
      try{
        let code=bytes[at++];
        if(width===2){if(at>=bytes.length)throw Error('Truncated group code');code+=bytes[at++]*256;}
        else if(code===255){if(at+2>bytes.length)throw Error('Truncated extended group code');code=bytes[at]+bytes[at+1]*256;at+=2;}
        if(code>1071)throw Error('Invalid binary DXF group code '+code);
        const v=binaryValue(bytes,at,binaryGroupType(code));
        this.tokens.push(new DxfToken(this,code,this.tokens.length+1,start,at,at,v.valueEnd,v.end,v.value));
        at=v.end;
      }catch(err){this.diagnostics.push({code:'INVALID_BINARY_TAG',severity:'error',offset:start,message:err.message});break;}
    }
  }
  *_tokenize() {
    // Byte-backed two-line reader. Keep only the current group-code and value
    // lines; a complete intermediate line inventory duplicates large drawings.
    const bytes=this.#bytes,ascii=new TextDecoder('utf-8');
    let at=bytes[0]===239&&bytes[1]===187&&bytes[2]===191?3:0,line=1;
    this.bomLength=at;
    const readLine=()=>{
      if(at>=bytes.length)return null;
      const start=at;let end=at;
      while(end<bytes.length&&bytes[end]!==10&&bytes[end]!==13)end++;
      at=end;
      if(at<bytes.length){
        const newline=bytes[at]===13&&bytes[at+1]===10?'\r\n':bytes[at]===13?'\r':'\n';
        at+=newline.length;
        if(this.newline===null)this.newline=newline;
        else if(this.newline!==newline)this.newline='mixed';
      }
      return {start,end,next:at,line:line++};
    };
    const decode=r=>ascii.decode(bytes.subarray(r.start,r.end));
    let eof=false,lastNonblank=Infinity;
    while(at<bytes.length){
      if((this.tokens.length&1023)===0)yield {phase:'Tokenizing',completed:at,total:bytes.length};
      const a=readLine();
      if(eof&&a.start>lastNonblank)break;
      const b=readLine();
      if(!b){this.diagnostics.push({code:'MISSING_GROUP_VALUE',severity:'error',line:a.line,offset:a.start});break;}
      const lexeme=decode(a).trim(),parsed=/^-?[0-9]+$/.test(lexeme)?Number(lexeme):NaN;
      const code=Number.isInteger(parsed)&&parsed>=-5&&parsed<=1071?parsed:null;
      if(code===null)this.diagnostics.push({code:'INVALID_GROUP_CODE',severity:'error',line:a.line,offset:a.start});
      this.tokens.push(new DxfToken(this,code,a.line,a.start,a.end,b.start,b.end,b.next));
      if(!eof&&code===0&&decode(b).trim().toUpperCase()==='EOF'){
        eof=true;
        // Preserve the old rule: ignore only an entirely whitespace suffix
        // after EOF, but keep malformed trailing tags for structural diagnosis.
        // Scan once, not once per post-EOF tag. The suffix still contributes
        // to source newline metadata even when it has no native tokens.
        const restart=at,restartLine=line;lastNonblank=-1;
        while(at<bytes.length){
          if((line&2047)===0)yield {phase:'Reading trailing records',completed:at,total:bytes.length};
          const tail=readLine();if(!/^\s*$/.test(decode(tail)))lastNonblank=tail.start;
        }
        at=restart;line=restartLine;
      }
    }
  }
  *_encoding() {
    for (let i = 0; i + 1 < this.tokens.length; i++) {
      if((i&2047)===0)yield {phase:'Resolving encoding',completed:i,total:this.tokens.length};
      const t = this.tokens[i], next = this.tokens[i + 1];
      if(t.code!==9)continue;
      const ascii=new TextDecoder('utf-8');
      const key=ascii.decode(this.#bytes.subarray(t.valueStart,t.valueEnd)).trim();
      if(key==='$ACADVER')this.acadVersion=ascii.decode(this.#bytes.subarray(next.valueStart,next.valueEnd)).trim();
      if(key==='$DWGCODEPAGE')this.declaredCodepage=ascii.decode(this.#bytes.subarray(next.valueStart,next.valueEnd)).trim();
    }
    const ver = dxfVersionNumber(this.acadVersion);
    if (this.inputKind === 'text' || this.bomLength || (ver !== null && ver >= 1021)) return;
    const label = this.declaredCodepage ? CODEPAGES[this.declaredCodepage.toUpperCase()] : this.binary ? 'windows-1252' : 'utf-8';
    try {
      if (!label) throw new RangeError('Unsupported codepage');
      this.#decoder = new TextDecoder(label, { fatal: true });
      this.encoding = label;
    } catch {
      this.diagnostics.push({ code: 'UNSUPPORTED_CODEPAGE', severity: 'error', codepage: this.declaredCodepage });
    }
  }
  substream(start, end) {
    const child = new DxfTokenStream(new Uint8Array());
    child.#bytes = this.#bytes;
    child.#decoder = this.#decoder;
    child.tokens = this.tokens.slice(start, end);
    child.diagnostics = this.diagnostics;
    child.encoding = this.encoding;
    child.binary=this.binary;child.binaryCodeWidth=this.binaryCodeWidth;child.acadVersion=this.acadVersion;
    return child;
  }
  get length() { return this.tokens.length; }
  hasNext() { return this.cursor < this.tokens.length; }
  next() { return this.hasNext() ? this.tokens[this.cursor++] : null; }
  peek(offset = 0) { return this.tokens[this.cursor + offset] || null; }
  rewind(count = 1) { this.cursor = Math.max(0, this.cursor - count); }
  seek(position) { this.cursor = Math.max(0, Math.min(this.tokens.length, position)); }
  tell() { return this.cursor; }
}
