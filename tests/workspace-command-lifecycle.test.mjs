import test from 'node:test';import assert from 'node:assert/strict';
import {engineeringHudIntent,activatePaletteCommand,paletteToolId} from '../js/ui/palette-activation.js';
import {hudIconKey,hudIconSvg} from '../hud/hud-command-icons.js';
import {COMMON_PALETTE} from '../js/ui/shared-palette-intents.js';
import {buildCadToolViewSpec} from '../hud/hud-cad-schema.js';
test('CF1 all 41 command identities have distinct monochrome paths',()=>{const icons=COMMON_PALETTE.map(d=>hudIconSvg(d.id));assert.equal(icons.length,41);assert.equal(new Set(icons.map(x=>x.match(/<path d="([^"]+)"/)[1])).size,41);assert.ok(icons.every(x=>x.includes('stroke="currentColor"')));});
test('CF2 all engineering HUD families resolve real intent',()=>{for(const k of ['line','polyline','spline','circle','arc'])assert.equal(engineeringHudIntent({mode:k+'-draw'}),k);for(const k of ['RECTANGLE','POLYGON','ELLIPSE'])assert.equal(engineeringHudIntent({mode:'planar-guide',guideType:k}),k.toLowerCase());assert.equal(engineeringHudIntent({mode:'insert-component',insertContext:{component:'VALVE'}}),'valve');assert.equal(engineeringHudIntent({mode:'modify-tool',activeTool:'COPY'}),'copy');});
test('CF3 idle/absent controllers cannot report an active command',()=>{assert.equal(engineeringHudIntent(null),null);assert.equal(engineeringHudIntent({mode:'idle',activeTool:'BLOCK'}),null);assert.equal(engineeringHudIntent({mode:'cad-tool',activeTool:'MOVE'}),null);});
test('CF4 native CAD and engineering icon identity agree',()=>{for(const d of COMMON_PALETTE){const k=hudIconKey(d.id);assert.notEqual(k,'idle');assert.equal(buildCadToolViewSpec({family:'idle',tool:k}).icon,k);}});
test('CF5 icon injection is impossible through arbitrary command strings',()=>{assert.equal(hudIconKey('<script>'),'idle');assert.ok(!hudIconSvg('<script>').includes('<script>'));});
test('GF1 non-CAD annotation/modify external form intent is canonical',()=>{for(const k of ['dim-linear','dim-aligned','dim-radius','mtext','hatch','leader','copy'])assert.equal(engineeringHudIntent({mode:'external-edit',activeTool:k}),k);});
test('GF2 idle, elbow and reducer retain unique paths',()=>{assert.equal(new Set(['idle','ELBOW','REDUCER',...COMMON_PALETTE.map(d=>d.id)].map(x=>hudIconSvg(x).match(/<path d="([^"]+)"/)[1])).size,44);});

test('CF6 canonical command identity handles native, engineering and OCR aliases',()=>{for(const d of COMMON_PALETTE){assert.equal(paletteToolId(hudIconKey(d.id)),paletteToolId(d.id));}assert.equal(paletteToolId('OCR'),'ocr-convert');assert.equal(paletteToolId('dim_linear'),'dim-linear');assert.equal(paletteToolId('idle'),null);});
