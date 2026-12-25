/* C-2A rule regressions (v2): tenure/corner FSR, contextual side yard, TOA height,
   the commercial+residential storey stack, live-editor rebuild math, JIT validators,
   the Card B lock-off fix, honest data-needed degradation, and forbidden-literals. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { CORE: C, DATA: D } = require('../model/core.js');

let n = 0;
function A(name, fn) { fn(); n++; console.log('  ok  ' + name); }
const clone = o => JSON.parse(JSON.stringify(o));
const withCtx = (id, mut) => { const p = clone(D.parcels[id]); mut(p); return p; };
const density = (id, pwid) => C.resolveDensity(D.parcels[id], C.pathway(pwid));

/* ---- density: tenure + corner ---- */
A('corner rental MURB -> 3.70', () => { const d = density('qualifying-corner', 'murb-rental'); assert.equal(d.cap, 3.70); assert.equal(d.status, 'resolved-corner'); });
A('corner other-tenure MURB stays 2.50 (3.1.1.3 overrides only (a))', () => { const d = density('qualifying-corner', 'murb-other'); assert.equal(d.cap, 2.50); assert.equal(d.status, 'resolved'); });
A('corner hotel -> 3.70 ((a) case)', () => assert.equal(density('qualifying-corner', 'hotel').cap, 3.70));
A('corner commercial-other stays 2.50 ((b) case)', () => assert.equal(density('qualifying-corner', 'commercial-other').cap, 2.50));
A('midblock rental MURB -> 3.50', () => assert.equal(density('typical-midblock', 'murb-rental').cap, 3.50));
A('frontage 45.6 m (area ok) -> falls back to 3.50', () => {
  const d = C.resolveDensity(withCtx('qualifying-corner', q => { q.attrs.frontage = 45.6; }), C.pathway('murb-rental'));
  assert.equal(d.cap, 3.50); assert.equal(d.status, 'resolved');
});
A('first-storey commercial FSR < 0.35 -> failed prerequisite (cap null)', () => {
  const d = C.resolveDensity(withCtx('typical-midblock', q => { q.declared.first_storey_street_facing_non_dwelling_fsr = 0.3; }), C.pathway('murb-rental'));
  assert.equal(d.status, 'failed-prerequisite'); assert.equal(d.cap, null);
});

/* ---- Card B fix: lock-off has no independent density / corner bonus ---- */
A('CARD B: lock-off defers to host (no independent FSR, no corner bonus)', () => {
  const lp = C.pathway('lock-off');
  assert.equal(lp.form, null); assert.equal(lp.fsrCap, null);
  assert.ok(!lp.fsrCapContext, 'lock-off must not carry its own fsrCapContext');
  assert.equal(C.resolveDensity(D.parcels['qualifying-corner'], lp).cap, null);   // no 3.70 leak
  assert.ok(C.buildC2A(D.parcels['qualifying-corner'], lp).err);                    // no independent massing
});

/* ---- contextual side yard ---- */
A('side abuts R, no lane -> 1.8 m', () => { const s = C.resolveSide(D.parcels['side-r-no-lane'], 'left'); assert.equal(s.req, 1.8); assert.equal(s.required, true); });
A('lane intervenes -> side yard not required', () => assert.equal(C.resolveSideEdge(withCtx('side-r-no-lane', q => { q.edge_context[3].lane_intervenes = true; }), 3).required, false));
A('in TOA -> height 27.5 m', () => { const h = C.resolveHeight(D.parcels['side-r-no-lane']); assert.equal(h.cap, 27.5); assert.equal(h.status, 'toa'); });
A('undeclared context -> density/height/side all data-needed', () => {
  const p = D.parcels['undeclared-context'];
  assert.equal(C.resolveDensity(p, C.pathway('murb-rental')).status, 'data-needed');
  assert.equal(C.resolveHeight(p).status, 'data-needed');
  assert.equal(C.resolveSide(p, 'left').status, 'data-needed');
});

/* ---- numeric storey stack ---- */
A('storey stack: commercial ground + residential floors, FSR-bound', () => {
  const p = D.parcels['typical-midblock'], b = C.buildC2A(p, C.pathway('murb-rental'));
  assert.equal(b.comFloors, 1); assert.ok(b.resFloors >= 1);
  assert.equal(b.storeys, b.comFloors + b.resFloors);
  assert.ok(Math.abs(b.gfa - b.plate * b.storeys) < 0.5);
  assert.ok(b.gfa <= b.permittedGfa + 1e-3, 'default stack must not exceed FSR');
  assert.equal(b.binding, 'FSR');           // full-plate C-2A is FSR-limited before height
  assert.ok(b.penthouse.present);
});
A('commercial-requirement + two-bed rows present and pass on a compliant rental', () => {
  const p = D.parcels['typical-midblock'], pw = C.pathway('murb-rental'), b = C.buildC2A(p, pw);
  const rows = C.checksC2A(p, pw, b);
  assert.ok(rows.find(r => r.name.startsWith('Street commercial FSR')).pass);
  assert.ok(rows.find(r => r.name.startsWith('Two-bedroom')).pass);
});
A('two-bed share unknown -> PENDING (data-needed), never silent pass', () => {
  const p = withCtx('typical-midblock', q => { q.declared.two_or_more_bedroom_unit_share_percent = 'unknown'; });
  const pw = C.pathway('murb-rental'); const rows = C.checksC2A(p, pw, C.buildC2A(p, pw));
  const tb = rows.find(r => r.name.startsWith('Two-bedroom')); assert.equal(tb.dep, true); assert.equal(tb.pass, false);
});

/* ---- HARDEN fix #1: commercial storeys are each charged the commercial floor-to-floor ---- */
const HOTEL_LOT = () => ({ pts: [[0, 0], [40, 0], [40, 50], [0, 50]], adj: ['street', 'neighbour', 'lane', 'neighbour'],
  attrs: { frontage: 40, depth: 50, area: 2000, is_corner: false, in_toa: false }, declared: {},
  context: { edges: { left: { adjoins_r_district: false, lane_intervenes: false }, right: { adjoins_r_district: false, lane_intervenes: false }, rear: { adjoins_r_district: false, lane_intervenes: true } } } });
A('commercial-only stack charges every storey the commercial floor-to-floor (no false height PASS)', () => {
  const P = HOTEL_LOT(), pw = C.pathway('hotel'), b = C.buildC2A(P, pw);
  assert.equal(b.resFloors, 0);
  assert.ok(Math.abs(b.heightM - b.comFloors * C.GROUND_H) < 1e-6, 'each commercial storey must be ' + C.GROUND_H + ' m');
  assert.ok(b.heightM <= b.ht.cap + 1e-4, 'default solver must respect the 23 m height cap');
  // 6 commercial storeys = 6 × 4.5 = 27 m > 23 (the OLD buggy formula gave 4.5+5×3 = 19.5, a false PASS)
  const s = C.stackDefault(P, pw).spec; s.comFloors = 6; s.resFloors = 0;
  const b6 = C.rebuild(P, pw, s);
  assert.ok(Math.abs(b6.heightM - 6 * C.GROUND_H) < 1e-6, 'six commercial storeys must be 6 × ' + C.GROUND_H + ' m');
  assert.equal(C.checksC2A(P, pw, b6).find(r => r.name.startsWith('Building height')).pass, false, 'a 27 m commercial stack must FAIL the 23 m height cap');
});
A('MURB height unchanged by the fix (ground commercial + residential floors)', () => {
  const p = D.parcels['typical-midblock'], b = C.buildC2A(p, C.pathway('murb-rental'));
  assert.ok(Math.abs(b.heightM - (C.GROUND_H + b.resFloors * C.RES_FTF)) < 1e-6);
});

/* ---- live-editor rebuild math ---- */
A('EDITOR: forcing 6 storeys on the midblock fails FSR, passes height', () => {
  const p = D.parcels['typical-midblock'], pw = C.pathway('murb-rental');
  const s = C.stackDefault(p, pw).spec; s.comFloors = 1; s.resFloors = 5;
  const b = C.rebuild(p, pw, s), rows = C.checksC2A(p, pw, b);
  assert.equal(b.storeys, 6);
  assert.equal(rows.find(r => r.name.startsWith('FSR')).pass, false);
  assert.equal(rows.find(r => r.name.startsWith('Building height')).pass, true);
});
A('EDITOR: moving the footprint into the front yard fails the front yard', () => {
  const p = D.parcels['typical-midblock'], pw = C.pathway('murb-rental');
  const s = C.stackDefault(p, pw).spec; s.poly = C.translatePoly(s.poly, 0, -2.2);   // toward the street
  const rows = C.checksC2A(p, pw, C.rebuild(p, pw, s));
  assert.equal(rows.find(r => r.name.startsWith('Front yard')).pass, false);
});

/* ---- irregular lots: polygon setback clipping + street-aligned massing ---- */
A('angled lot (parallelogram): valid buildable, front/rear yards held, sheared side lines', () => {
  const P = D.parcels['angled'], pw = C.pathway('murb-rental');
  const bp = C.buildablePoly(P); assert.ok(bp.length >= 3, 'buildable polygon must be non-empty');
  const b = C.buildC2A(P, pw); assert.equal(b.err, null);
  assert.ok(Math.abs(b.yards.front - 2.5) < 0.2, 'front yard ~2.5 m');
  assert.ok(Math.abs(b.yards.rear - 1.5) < 0.2, 'rear yard ~1.5 m');
  const a = P.pts[1], c = P.pts[2];               // a side lot line is sheared (both dx and dy non-zero)
  assert.ok(Math.abs(c[0] - a[0]) > 1 && Math.abs(c[1] - a[1]) > 1, 'side lot line is slanted (parallelogram)');
  assert.deepEqual(C.checksC2A(P, pw, b).filter(r => !r.pass && !r.na && !r.dep).map(r => r.name), []);
});
A('corner lot: flanking-street edge classified, 3.70 bonus, side-yard row present', () => {
  const P = D.parcels['qualifying-corner'], pw = C.pathway('murb-rental');
  assert.ok(C.classifyEdges(P).includes('side_flanking'), 'a flanking street edge must exist on the corner');
  const b = C.buildC2A(P, pw); assert.equal(b.dens.cap, 3.70);
  assert.ok(C.checksC2A(P, pw, b).some(r => r.name.indexOf('Side yard') >= 0));
});
A('R-abutting interior side holds 1.8 m on a real lot; TOA gives 27.5 m', () => {
  const P = D.parcels['side-r-no-lane'], pw = C.pathway('murb-rental'), b = C.buildC2A(P, pw);
  assert.equal(b.ht.cap, 27.5);
  const side = C.checksC2A(P, pw, b).find(r => r.name.indexOf('Side yard') >= 0);
  assert.ok(side && side.pass, 'the R-abutting interior side (1.8 m) must hold');
});
A('buildable footprint stays within the lot (angled + corner)', () => {
  for (const id of ['angled', 'qualifying-corner', 'undeclared-context', 'typical-midblock']) {
    const P = D.parcels[id], bp = C.buildablePoly(P);
    assert.ok(C.area(bp) <= C.area(P.pts) + 1e-6, id + ': buildable area must be <= lot area');
    assert.ok(C.pip(C.centroid(bp), P.pts), id + ': buildable centroid must be inside the lot');
  }
});

/* ---- JIT: declarative interpretation (no model-authored code) ---- */
A('JIT: corner parcel surfaces the street-facing ambiguity', () => assert.ok(C.jitAmbiguities(D.parcels['qualifying-corner'], C.pathway('murb-rental')).some(a => a.id === 'street-facing')));
A('JIT validator: enforces edge count, a front_street, and a method from the enum', () => {
  const P = D.parcels['qualifying-corner'], n = P.pts.length;
  const good = Array.from({ length: n }, (_, i) => i === 0 ? 'front_street' : i === n - 1 ? 'rear_lane' : 'side_interior');
  const noFront = good.map((c, i) => i === 0 ? 'side_interior' : c);
  assert.equal(C.validateInterp({ edge_classes: ['front_street'], frontage_method: 'sum', confidence: 0.9 }, P).ok, false);   // wrong count
  assert.equal(C.validateInterp({ edge_classes: noFront, frontage_method: 'sum', confidence: 0.8 }, P).ok, false);            // no front_street
  assert.equal(C.validateInterp({ edge_classes: good, frontage_method: 'bogus', confidence: 0.8 }, P).ok, false);            // method not in enum
  assert.equal(C.validateInterp({ edge_classes: good, frontage_method: 'chord', confidence: 0.8 }, P).ok, true);
});
A('JIT computeFrontage: trusted sum/max/chord on the front edges (no code executed)', () => {
  const P = D.parcels['qualifying-corner'];               // 150 ft corner; edge 0 is the front
  const a = P.pts[0], b = P.pts[1], fr = C.R(Math.hypot(b[0] - a[0], b[1] - a[1]), 2);
  assert.equal(C.computeFrontage(P.pts, [0], 'sum'), fr);
  assert.equal(C.computeFrontage(P.pts, [0], 'max'), fr);
  assert.equal(C.computeFrontage(P.pts, [0], 'chord'), fr);
  assert.equal(C.computeFrontage([[0,0],[10,0],[10,20],[0,20]], [], 'sum'), null); // no front edge -> null
});
A('JIT range check rejects an out-of-range frontage', () => {
  const P = D.parcels['qualifying-corner'];
  assert.equal(C.acceptFrontage(9999, P, [0]).ok, false);
  assert.equal(C.acceptFrontage(20, P, [0]).ok, true);
});

/* ---- delegation + grandfathering ---- */
A('CC/AL Class A -> delegated R1-1-scale form (FSR 1.0, 11.5 m), builds a lower envelope', () => {
  const pw = C.pathway('cc-al-class-a'), P = D.parcels['typical-midblock'];
  assert.equal(C.evalPathway(pw, P).status, 'delegated');
  const d = C.resolveDensity(P, pw); assert.equal(d.cap, 1.0); assert.equal(d.status, 'delegated-form');
  assert.equal(C.resolveHeight(P, pw).cap, 11.5);
  const b = C.buildC2A(P, pw); assert.equal(b.err, null);
  assert.ok(b.heightM <= 11.5 + 1e-6, 'care envelope respects the R1-1 11.5 m height');
});
A('existing-form pathway with unknown fact -> unknown', () => assert.equal(C.evalPathway(C.pathway('sdh-existing'), D.parcels['typical-midblock']).status, 'unknown'));

/* ---- forbidden zoning literals ---- */
A('no zoning literals in core.source.js', () => {
  const src = fs.readFileSync(path.join(__dirname, '../model/core.source.js'), 'utf8');
  const forbidden = ['3.50', '3.70', '2.50', '0.35', '45.7', '1672', '23.0', '27.5', '10.7', '4.6', '33.3', '1.8', '0.12'];
  const hits = forbidden.filter(f => src.includes(f));
  assert.deepEqual(hits, [], 'engine must read these from the IR, not hard-code them: ' + hits.join(', '));
});

console.log(`\n${n} C-2A rule tests passed.`);
