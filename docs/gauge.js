/* What a building measures against its lot (window.GAUGE) — the building
   editor's eyes (editor.js, gizmo.js). Geometry and row reading only; no rule
   value lives here:

   - yards():   from each wall of a placed building to the lot line it faces,
                and what the buildable region (the region the district's yards
                leave, sc.det_geometry.region) asks on that side — the gap
                between that region and the same lot line;
   - limits():  how far each wall may go before it leaves that region — what
                a dragged wall snaps to;
   - outside(): the part of a footprint that lies outside the region — what the
                drawing marks when a yard is entered;
   - gauges():  the engine's own check rows read as "value / limit" (FSR 0.56 of
                0.70, coverage 27 of 45 %), so the panel can show what is left;
   - subject(): what a check row is about (a yard and its side, the height,
                the floor area, the coverage, a separation), so a row can be
                pointed out in the drawing.

   A placed building is its rect { x0, y0, w, d, theta, origin }: local x across
   the frontage, y from the street to the rear, turned by theta degrees about
   origin into the drawing's metres (the engines' own convention: r11.js,
   atlas.js, plate.js). Sides: F the street wall (y0), B the rear (y0 + d),
   L (x0), R (x0 + w).

   Classic script, no dependencies; pure, so Node runs it
   (tests/map-explorer/test_gauge.js). */

window.GAUGE = (() => {
  const SIDES = ["F", "B", "L", "R"];
  const SIDE_NAME = { F: "front", B: "rear", L: "left", R: "right" };
  const rad = (deg) => deg * Math.PI / 180;
  // local (the rect's frame) -> the drawing's metres, and back
  function toWorld(p, rect) {
    const c = Math.cos(rad(rect.theta)), s = Math.sin(rad(rect.theta)), o = rect.origin, x = p[0] - o[0], y = p[1] - o[1];
    return [o[0] + x * c - y * s, o[1] + x * s + y * c];
  }
  function toLocal(p, rect) {
    const c = Math.cos(rad(rect.theta)), s = Math.sin(rad(rect.theta)), o = rect.origin, x = p[0] - o[0], y = p[1] - o[1];
    return [o[0] + x * c + y * s, o[1] - x * s + y * c];
  }
  const corners = (r) => [[r.x0, r.y0], [r.x0 + r.w, r.y0], [r.x0 + r.w, r.y0 + r.d], [r.x0, r.y0 + r.d]];
  // a wall of the rect, in local coordinates: its two ends (left to right seen
  // from outside is not kept: a to b runs along +x or +y) and its outward normal
  function wallOf(r, side) {
    const x1 = r.x0 + r.w, y1 = r.y0 + r.d;
    return side === "F" ? { a: [r.x0, r.y0], b: [x1, r.y0], n: [0, -1] }
      : side === "B" ? { a: [r.x0, y1], b: [x1, y1], n: [0, 1] }
      : side === "L" ? { a: [r.x0, r.y0], b: [r.x0, y1], n: [-1, 0] }
      : { a: [x1, r.y0], b: [x1, y1], n: [1, 0] };
  }
  function closest(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
    return [a[0] + dx * t, a[1] + dy * t];
  }
  const area = (ring) => { let s = 0; for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length]; s += p[0] * q[1] - q[0] * p[1]; } return s / 2; };
  const open = (ring) => { const n = ring.length - 1; return n > 2 && Math.hypot(ring[0][0] - ring[n][0], ring[0][1] - ring[n][1]) < 1e-6 ? ring.slice(0, n) : ring; };

  // the nearest point of a ring that lies outward of p (within 60 degrees of
  // the normal n): the lot line a wall faces, not the side line beside its corner
  const CONE = 0.5;
  function facing(p, n, ring) {
    let best = null;
    for (let i = 0; i < ring.length; i++) {
      const q = closest(p, ring[i], ring[(i + 1) % ring.length]), v = [q[0] - p[0], q[1] - p[1]], d = Math.hypot(v[0], v[1]);
      if (d > 1e-6 && (v[0] * n[0] + v[1] * n[1]) / d < CONE) continue;
      if (!best || d < best.d) best = { d, p, q };
    }
    return best;
  }

  // ---- yards: per side { actual, required, ok, from, to, wall }
  // actual: the least distance from the wall (its two ends and its middle) to
  // the lot line it faces — the engines' own measure of a yard; from / to: that
  // distance as a line, in the drawing's metres; required: the least gap
  // between the buildable region and the same lot line (null with no region,
  // or when `asks` is false: a region that is not the yards' — plate.js);
  // ok: actual is not under required.
  function yards(rect, lot, region, asks = true) {
    const L = open(lot || []), G = open(region || []), out = {};
    if (L.length < 3) return out;
    for (const side of SIDES) {
      const w = wallOf(rect, side), n = toWorld([rect.origin[0] + w.n[0], rect.origin[1] + w.n[1]], rect);
      const nw = [n[0] - rect.origin[0], n[1] - rect.origin[1]];
      const a = toWorld(w.a, rect), b = toWorld(w.b, rect), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      let best = null;
      for (const p of [m, a, b]) { const hit = facing(p, nw, L); if (hit && (!best || hit.d < best.d - 1e-9)) best = hit; }
      if (!best) continue;
      let required = null;
      if (asks && G.length >= 3) for (const v of G) { const hit = facing(v, nw, L); if (hit && (required == null || hit.d < required)) required = hit.d; }
      // (to the centimetre, and within the 2 cm the engines allow a yard: the row and this agree on what is under)
      const cm = (v) => Math.round(v * 100) / 100;
      out[side] = { side, name: SIDE_NAME[side], actual: best.d, required, ok: required == null || cm(best.d) >= cm(required) - 0.0201,
        from: best.p, to: best.q, wall: [a, b], normal: nw };
    }
    return out;
  }

  // ---- limits: the furthest each wall may stand without leaving the region,
  // in the rect's own coordinates { F, B, L, R } (null where the region does
  // not reach the wall's span). A convex region is assumed: what binds a wall
  // is the region's edge over the wall's two ends.
  function span(poly, axis, c) {      // the reach of poly along the other axis on the line axis = c
    const o = 1 - axis; let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length], u = p[axis] - c, v = q[axis] - c;
      if (Math.abs(u) < 1e-9) { lo = Math.min(lo, p[o]); hi = Math.max(hi, p[o]); }
      if ((u < 0 && v > 0) || (u > 0 && v < 0)) { const y = p[o] + (q[o] - p[o]) * (u / (u - v)); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    }
    return lo <= hi ? [lo, hi] : null;
  }
  function limits(rect, region) {
    const G = open(region || []);
    if (G.length < 3) return { F: null, B: null, L: null, R: null };
    const P = G.map((p) => toLocal(p, rect)), x1 = rect.x0 + rect.w, y1 = rect.y0 + rect.d;
    const both = (axis, c0, c1, pick, fold) => { const s0 = span(P, axis, c0), s1 = span(P, axis, c1); return s0 && s1 ? fold(s0[pick], s1[pick]) : null; };
    return { F: both(0, rect.x0, x1, 0, Math.max), B: both(0, rect.x0, x1, 1, Math.min),
      L: both(1, rect.y0, y1, 0, Math.max), R: both(1, rect.y0, y1, 1, Math.min) };
  }

  // ---- outside: the footprint's parts beyond the region, as rings in the
  // drawing's metres that do not overlap (the region's edges are taken in
  // turn: what lies outside an edge is one part, the rest goes on to the next)
  function clip(poly, a, b, keepLeft) {    // Sutherland-Hodgman against the line a -> b
    const side = (p) => ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) * (keepLeft ? 1 : -1);
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length], sp = side(p), sq = side(q);
      if (sp >= 0) out.push(p);
      if ((sp > 0 && sq < 0) || (sp < 0 && sq > 0)) { const t = sp / (sp - sq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    }
    return out;
  }
  function outside(rect, region) {
    let G = open(region || []);
    if (G.length < 3) return [];
    if (area(G) < 0) G = G.slice().reverse();             // counter-clockwise: the inside is on the left of every edge
    let rest = corners(rect).map((p) => toWorld(p, rect));
    const parts = [];
    for (let i = 0; i < G.length && rest.length >= 3; i++) {
      const a = G[i], b = G[(i + 1) % G.length], out = clip(rest, a, b, false);
      if (out.length >= 3 && Math.abs(area(out)) > 0.02) parts.push(out);
      rest = clip(rest, a, b, true);
    }
    return parts;
  }

  // ---- gauges: the check rows that state a limit, read as value / limit.
  // A row is { name, measured, state } (editor.js checksOf). Two wordings are
  // read: the limit in the name ("FSR ≤ 0.70", "Front yard ≥ 4.9 m" — r11) or
  // beside the measure ("1.20 / ≤ 1.45" — the Massing Atlas). Anything else is
  // not a gauge. No limit is invented: both numbers are the row's own.
  const num = (s) => { const m = /-?\d+(?:\.\d+)?/.exec(String(s == null ? "" : s).replace(/(\d),(?=\d{3})/g, "$1")); return m ? parseFloat(m[0]) : null; };
  const UNIT = "(%|m²|m2|m\\b)?";
  const IN_NAME = new RegExp("^(.*?)\\s*(≤|≥|<=|>=)\\s*(-?\\d+(?:\\.\\d+)?)\\s*" + UNIT);
  const IN_MEASURE = new RegExp("^\\s*(-?\\d+(?:\\.\\d+)?)\\s*" + UNIT + "\\s*/\\s*(≤|≥|<=|>=)\\s*(-?\\d+(?:\\.\\d+)?)\\s*" + UNIT);
  const YARDS = [[/front yard|front setback/i, ["F"]], [/rear yard|rear setback/i, ["B"]], [/side yard|side setback|flanking/i, ["L", "R"]]];
  function subject(name) {
    const s = String(name || "");
    // a yard: the one the name speaks of first ("Right exterior side yard equals front yard" is about the side
    // yard), and of the two side yards the one it names, if it names one
    const yard = YARDS.map(([re, sides]) => ({ at: s.search(re), sides })).filter((y) => y.at >= 0).sort((a, b) => a.at - b.at)[0];
    if (yard) return { kind: "yard", sides: yard.sides.length < 2 ? yard.sides : /\bleft\b/i.test(s) ? ["L"] : /\bright\b/i.test(s) ? ["R"] : yard.sides };
    if (/yards?\b/i.test(s)) return { kind: "yard", sides: SIDES };
    if (/separation|corner break/i.test(s)) return { kind: "separation" };
    if (/height|storeys?/i.test(s)) return { kind: "height" };
    if (/\bFSR\b|floor space|floor area/i.test(s)) return { kind: "fsr" };
    if (/coverage/i.test(s)) return { kind: "coverage" };
    if (/depth|width/i.test(s)) return { kind: "size" };
    return { kind: "other" };
  }
  function valueOf(measured, kind, unit) {
    const s = String(measured == null ? "" : measured);
    if (kind === "fsr") { const m = /FSR\s*(-?\d+(?:\.\d+)?)/i.exec(s); if (m) return parseFloat(m[1]); }
    if (unit === "%") { const m = /(-?\d+(?:\.\d+)?)\s*%/.exec(s); if (m) return parseFloat(m[1]); }
    if (unit === "m") { const m = /(-?\d+(?:\.\d+)?)\s*m(?![²2\w])/.exec(s); if (m) return parseFloat(m[1]); }
    return num(s);
  }
  const unitOf = (u) => (u === "m2" ? "m²" : u || "");
  function gauges(rows) {
    const out = [];
    (rows || []).forEach((row, i) => {
      if (!row || row.state === "na") return;
      let m = IN_NAME.exec(row.name || ""), label, op, limit, unit, value;
      if (m) {
        label = m[1].trim(); op = m[2]; limit = parseFloat(m[3]); unit = unitOf(m[4]);
        value = valueOf(row.measured, subject(label).kind, unit);
      } else if ((m = IN_MEASURE.exec(row.measured || ""))) {
        label = String(row.name || "").trim(); value = parseFloat(m[1]); op = m[3]; limit = parseFloat(m[4]); unit = unitOf(m[5] || m[2]);
      } else return;
      if (value == null || !isFinite(value) || !isFinite(limit) || !label) return;
      const max = op === "≤" || op === "<=";
      out.push({ index: i, label, value, limit, unit, max, state: row.state, ...subject(label),
        // how full the gauge is: of a cap, the share used; of a minimum, the share of it that is met
        share: limit > 0 ? value / limit : (max ? (value > 0 ? 2 : 0) : 1) });
    });
    return out;
  }

  return { SIDES, SIDE_NAME, toWorld, toLocal, corners, wallOf, yards, limits, outside, gauges, subject, area };
})();

if (typeof module !== "undefined") module.exports = window.GAUGE;
