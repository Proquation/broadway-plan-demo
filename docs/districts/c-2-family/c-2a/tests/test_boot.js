/* Boot smoke test: execute the workbench's app script under a minimal THREE + DOM
   stub and assert it initialises without throwing. The stub gives 3D objects a
   NON-WRITABLE `position` (as three.js does), so mistakes like Object.assign(obj,
   {position}) — which black-screened the page — fail here instead of in the browser. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { CORE, DATA } = require('../model/core.js');

const html = fs.readFileSync(path.join(__dirname, '../C-2A_Workbench_v1.html'), 'utf8');
const afterThree = html.indexOf('three.min.js');
const appOpen = html.indexOf('<script>', afterThree);
const app = html.slice(html.indexOf('>', appOpen) + 1, html.indexOf('</script>', appOpen));

/* ---- minimal stubs ---- */
const v3 = (x = 0, y = 0, z = 0) => { const o = { x, y, z }; o.set = (a, b, c) => (o.x = a, o.y = b, o.z = c, o); o.copy = w => (o.x = w.x, o.y = w.y, o.z = w.z, o); o.clone = () => v3(o.x, o.y, o.z); o.lookAt = () => o; o.normalize = () => o; return o; };
function obj3d() {
  const o = {};
  Object.defineProperty(o, 'position', { value: v3(), writable: false, configurable: true }); // three.js semantics
  o.rotation = v3(); o.scale = v3(); o.quaternion = { setFromUnitVectors: () => o }; o.userData = {}; o.children = [];
  o.add = c => (o.children.push(c), o); o.remove = () => o; o.lookAt = () => o; o.copy = () => o;
  o.computeLineDistances = () => o; o.updateProjectionMatrix = () => o; return o;
}
const geo = () => ({ setFromPoints: () => geo(), setAttribute: () => geo(), computeVertexNormals: () => {}, rotateX: () => {}, dispose: () => {} });
const canvas = () => ({ left: 0, top: 0, width: 800, height: 600, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }), addEventListener: () => {}, setPointerCapture: () => {}, style: {} });
const THREE = new Proxy({}, { get: (_, name) => {
  if (name === 'Vector3') return function (x, y, z) { return v3(x, y, z); };
  if (name === 'Vector2') return function (x = 0, y = 0) { return { x, y, set: () => {} }; };
  if (name === 'Color') return function () { return { offsetHSL: () => {}, getHexString: () => '000000', setHex: () => {} }; };
  if (name === 'WebGLRenderer') return function () { return { setPixelRatio: () => {}, setClearColor: () => {}, setSize: () => {}, render: () => {}, domElement: canvas() }; };
  if (name === 'Raycaster') return function () { return { setFromCamera: () => {}, intersectObjects: () => [] }; };
  if (/Geometry$/.test(name)) return function () { return geo(); };
  if (/Material|Texture|Shape$/.test(name)) return function () { return {}; };
  return function () { return obj3d(); };   // Scene, Group, Mesh, Line, LineSegments, Sprite, Camera, lights…
} });

const ctx = { font: '', textAlign: '', textBaseline: '', fillStyle: '', strokeStyle: '', lineWidth: 0, measureText: () => ({ width: 12 }), fillRect: () => {}, strokeRect: () => {}, fillText: () => {} };
const els = {};
const el = id => (els[id] || (els[id] = { id, innerHTML: '', checked: true, value: '', dataset: {}, setAttribute: () => {}, getAttribute: () => null, addEventListener: () => {}, appendChild: () => {}, style: {}, clientWidth: 800, clientHeight: 600, querySelectorAll: () => [] }));
const document = { getElementById: el, createElement: () => ({ width: 0, height: 0, getContext: () => ctx }), querySelectorAll: () => Object.assign([], { forEach: Array.prototype.forEach }) };

const sandbox = { CORE, DATA, THREE, document, console, Math, JSON, Object, Array, String, Number, Boolean, isNaN, isFinite, requestAnimationFrame: () => 0, devicePixelRatio: 1, ResizeObserver: class { observe() {} } };
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

let threw = null;
try { vm.runInContext(app, sandbox, { timeout: 5000, filename: 'C-2A_Workbench_v1.html#app' }); }
catch (e) { threw = e; }

let n = 0; const A = (name, fn) => { fn(); n++; console.log('  ok  ' + name); };
A('workbench app boots without throwing (renderAll + first render)', () => {
  assert.equal(threw, null, threw && (threw.message + '\n' + (threw.stack || '').split('\n').slice(0, 4).join('\n')));
});
A('boot populated the parcel chips and pathway list', () => {
  assert.ok(els['pchips'] && els['pchips'].innerHTML.length > 0, 'parcel chips should be rendered');
  assert.ok(els['list'] && els['list'].innerHTML.length > 0, 'pathway list should be rendered');
});
A('boot drew the envelope + massing without a render throw', () => {
  assert.ok(els['checks'] && els['checks'].innerHTML.length > 0, 'checks panel should be rendered');
});
console.log(`\n${n} C-2A boot tests passed.`);
