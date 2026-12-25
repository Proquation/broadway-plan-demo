/* C-2A UI contract (v2): every C.* used by the workbench exists, every inline handler
   resolves, required panels/strings are present (incl. JIT + docket + editor), and the
   page is English-only. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { CORE, DATA } = require('../model/core.js');

const html = fs.readFileSync(path.join(__dirname, '../C-2A_Workbench_v1.html'), 'utf8');
const coreStart = html.indexOf('<script id="core">');
const coreEnd = html.indexOf('</script>', coreStart);
assert.ok(coreStart >= 0 && coreEnd > coreStart, 'workbench must contain one <script id="core"> block');
const app = html.slice(coreEnd, html.indexOf('</script>', html.indexOf('<script>', coreEnd)));

let n = 0;
function A(name, fn) { fn(); n++; console.log('  ok  ' + name); }

A('title, kicker and required panels present', () => {
  assert.ok(html.includes('<title>C-2A Integrated Workbench v1</title>'));
  assert.ok(html.includes('PROVISIONAL PROTOTYPE'));
  ['id="context"', 'id="signals"', 'id="jitzone"', 'id="docket"', 'id="checks"', 'id="editor"',
   'id="advisories"', 'id="omissions"', 'id="pchips"', 'id="list"'].forEach(s => assert.ok(html.includes(s), 'missing panel ' + s));
});

A('deterministic-adjudication + honest-degradation vocabulary present', () => {
  assert.ok(html.includes('Data needed'));
  assert.ok(/declarative/i.test(html), 'JIT framing must describe a declarative interpretation');
  assert.ok(/no model-authored code is executed/i.test(html), 'must state model code is not executed');
  assert.ok(/deterministic/i.test(html));
});

A('every C.<method> called in the UI exists in CORE exports', () => {
  const called = new Set();
  for (const m of app.matchAll(/\bC\.([A-Za-z0-9_]+)\s*[\(.]/g)) called.add(m[1]);
  const missing = [...called].filter(name => !(name in CORE));
  assert.deepEqual(missing, [], 'UI references undefined CORE members: ' + missing.join(', '));
  ['buildC2A', 'rebuild', 'stackDefault', 'checksC2A', 'resolveDensity', 'resolveHeight',
   'jitAmbiguities', 'validateInterp', 'computeFrontage', 'acceptFrontage'].forEach(k => assert.ok(k in CORE, 'engine missing ' + k));
});

A('every inline onclick/onchange handler is defined in the UI script', () => {
  const handlers = new Set();
  for (const m of html.matchAll(/on(?:click|change)="([A-Za-z0-9_]+)\s*\(/g)) handlers.add(m[1]);
  const undef = [...handlers].filter(h => !(new RegExp('window\\.' + h + '\\s*=').test(app) || new RegExp('function\\s+' + h + '\\b').test(app)));
  assert.deepEqual(undef, [], 'inline handlers not defined: ' + undef.join(', '));
  ['setParcel', 'setPath', 'ctxPick', 'drawAll', 'edit', 'jitCall', 'jitExample', 'approve'].forEach(h => assert.ok(handlers.has(h), 'expected handler ' + h));
});

A('JIT adjudicates via a validator + trusted computation, not model-authored code', () => {
  assert.ok(/validateInterp/.test(app) && /computeFrontage/.test(app) && /acceptFrontage/.test(app), 'JIT must validate + compute in trusted code');
  assert.ok(!/new Function/.test(app), 'JIT must NOT execute model-authored code (security)');
});

A('docket escapes model-supplied strings before innerHTML (no XSS)', () => {
  assert.ok(/const esc=/.test(app), 'an HTML escaper must exist');
  assert.ok(/esc\(d\.title\)/.test(app) && /esc\(d\.rationale\)/.test(app), 'docket must escape model-supplied title + rationale');
});

A('advisory clauses appear in the rulepack uncompiled register', () => {
  const unc = JSON.stringify(DATA.rulepack.uncompiled);
  ['3.1.2.7', '4.1.3', '5.1'].forEach(cl => assert.ok(unc.includes(cl), 'advisory clause missing: ' + cl));
});

A('no Object.assign onto a THREE object (position is non-writable → black screen)', () => {
  assert.ok(!/Object\.assign\(\s*new THREE/.test(app), 'set .position via .copy()/.set(), never Object.assign');
});

A('workbench is English-only (no CJK)', () => assert.equal(html.match(/[一-鿿]/), null, 'CJK found in workbench HTML'));

console.log(`\n${n} C-2A UI-contract tests passed.`);
