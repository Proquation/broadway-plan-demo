/* A building's form inside its engine's rectangle (window.CARVE) — what the
   building editor takes away from the volume an engine placed: a storey
   stepped back from a wall, a wall split in parts and a part pushed in (an L,
   a U, a recess, a corner terrace).

   The engine's building is a rectangle w x d of so many storeys. A form keeps,
   for each of its four walls,
     breaks[side]      where the wall is split, in metres from the wall's start;
     ins[side][k][j]   how far part j of that wall stands in from the
                       rectangle's edge at storey k (0 = on the edge).
   A storey never overhangs the one below (ins only grows upwards), so the
   ground storey's plate is the footprint and the rectangle stays the building's
   full extent: what an engine measures on the rectangle — yards, depth, width —
   still bounds the carved building, and only the areas change (areas(): each
   storey's own plate). Nothing here is a rule.

   Local coordinates: u across the frontage 0..w, v from the street wall 0..d.
   Walls: F (v = 0) and B (v = d) run along u from 0; L (u = 0) and R (u = w)
   run along v from 0.

   Classic script, no dependencies; pure (tests/map-explorer/test_carve.js). */

window.CARVE = (() => {
  const SIDES = ["F", "B", "L", "R"];
  const MIN_PART = 0.6;          // the shortest part a wall is split into (m)
  const MIN_LEFT = 2.4;          // what an inset must leave of the building across it (m)
  const MIN_AREA = 8;            // the smallest plate a storey may be cut to (m²)
  const EPS = 1e-6;
  const r2 = (v) => Math.round(v * 100) / 100;
  const along = (side, w, d) => (side === "F" || side === "B" ? w : d);      // the wall's length
  const across = (side, w, d) => (side === "F" || side === "B" ? d : w);     // the building's extent behind it

  const blank = (storeys = 1) => ({ breaks: { F: [], B: [], L: [], R: [] },
    ins: Object.fromEntries(SIDES.map((s) => [s, Array.from({ length: Math.max(1, storeys) }, () => [0])])) });
  const copy = (form) => JSON.parse(JSON.stringify(form));
  const isBlank = (form) => !form || SIDES.every((s) => !(form.breaks[s] || []).length && (form.ins[s] || []).every((row) => row.every((t) => !(t > EPS))));

  // a form that fits a w x d building of `storeys`: breaks inside the wall and
  // apart, a row of insets per storey and a figure per part, no inset deeper
  // than leaves MIN_LEFT, none smaller than the storey below
  function normalize(form, w, d, storeys) {
    const src = form || {}, out = blank(storeys), n = Math.max(1, storeys);
    for (const side of SIDES) {
      const L = along(side, w, d), deep = Math.max(0, across(side, w, d) - MIN_LEFT);
      const raw = ((src.breaks || {})[side] || []).map(Number).filter((b) => isFinite(b)).sort((a, b) => a - b), breaks = [];
      for (const b of raw) if (b >= MIN_PART - EPS && b <= L - MIN_PART + EPS && (!breaks.length || b - breaks[breaks.length - 1] >= MIN_PART - EPS)) breaks.push(r2(b));
      out.breaks[side] = breaks;
      const rows = (src.ins || {})[side] || [], parts = breaks.length + 1;
      out.ins[side] = Array.from({ length: n }, (_, k) => {
        const row = rows[Math.min(k, rows.length - 1)] || [];          // a new storey on top takes the top storey's insets
        return Array.from({ length: parts }, (_, j) => Math.max(0, Math.min(deep, r2(+row[Math.min(j, row.length - 1)] || 0))));
      });
      for (let k = 1; k < n; k++) for (let j = 0; j < parts; j++) out.ins[side][k][j] = Math.max(out.ins[side][k][j], out.ins[side][k - 1][j]);
    }
    return out;
  }

  // ---- a storey's plate: the rectangle less a strip per inset part. base:
  // insets the engine itself gives this storey ({ F: ... } — a partial top
  // storey stands at the rear), taken with the form's, whichever is deeper.
  function stripsOf(form, w, d, k, base) {
    const out = [];
    for (const side of SIDES) {
      const L = along(side, w, d), br = [0, ...form.breaks[side], L], row = form.ins[side][Math.min(k, form.ins[side].length - 1)] || [];
      for (let j = 0; j + 1 < br.length; j++) {
        const t = Math.min(across(side, w, d), Math.max(row[j] || 0, (base && base[side]) || 0));
        if (t <= EPS) continue;
        // [u0, v0, u1, v1, the wall it is taken from]
        out.push(side === "F" ? [br[j], 0, br[j + 1], t, side] : side === "B" ? [br[j], d - t, br[j + 1], d, side]
          : side === "L" ? [0, br[j], t, br[j + 1], side] : [w - t, br[j], w, br[j + 1], side]);
      }
    }
    return out;
  }
  const uniq = (vals, hi) => { const out = []; for (const v of vals.map((x) => Math.max(0, Math.min(hi, x))).sort((a, b) => a - b)) if (!out.length || v - out[out.length - 1] > 1e-4) out.push(v); return out; };
  function plateOf(form, w, d, k, base) {
    const strips = stripsOf(form, w, d, k, base);
    const xs = uniq([0, w, ...strips.flatMap((s) => [s[0], s[2]])], w), ys = uniq([0, d, ...strips.flatMap((s) => [s[1], s[3]])], d);
    const cut = (x, y) => strips.some((s) => x > s[0] && x < s[2] && y > s[1] && y < s[3]);
    const fill = [];
    let area = 0;
    for (let iy = 0; iy + 1 < ys.length; iy++) {
      fill.push([]);
      for (let ix = 0; ix + 1 < xs.length; ix++) {
        const on = !cut((xs[ix] + xs[ix + 1]) / 2, (ys[iy] + ys[iy + 1]) / 2);
        fill[iy].push(on);
        if (on) area += (xs[ix + 1] - xs[ix]) * (ys[iy + 1] - ys[iy]);
      }
    }
    return { xs, ys, fill, area, strips, w, d, key: JSON.stringify(strips.map((s) => s.slice(0, 4).map(r2))) };
  }
  const at = (p, ix, iy) => iy >= 0 && iy < p.fill.length && ix >= 0 && ix < p.fill[iy].length && p.fill[iy][ix];
  // is the point inside the plate
  const has = (p, x, y) => x > 0 && x < p.w && y > 0 && y < p.d && !p.strips.some((s) => x > s[0] && x < s[2] && y > s[1] && y < s[3]);
  // one piece, not cut to nothing, and no thinner than MIN_LEFT between two insets that face each other
  function whole(p) {
    if (p.area < MIN_AREA) return false;
    for (const s of p.strips) for (const t of p.strips) {
      // (by the walls they are taken from: two parts of one wall stand side by side, whatever edges they reach)
      const faceV = s[4] === "F" && t[4] === "B" && Math.min(s[2], t[2]) - Math.max(s[0], t[0]) > 1e-4;   // a street-side and a rear inset over one span
      const faceU = s[4] === "L" && t[4] === "R" && Math.min(s[3], t[3]) - Math.max(s[1], t[1]) > 1e-4;   // a left and a right one
      if ((faceV && t[1] - s[3] < MIN_LEFT - 1e-4) || (faceU && t[0] - s[2] < MIN_LEFT - 1e-4)) return false;
    }
    const seen = p.fill.map((row) => row.map(() => false)), stack = [];
    let total = 0, reached = 0;
    for (let iy = 0; iy < p.fill.length; iy++) for (let ix = 0; ix < p.fill[iy].length; ix++) if (p.fill[iy][ix]) { total++; if (!stack.length && !reached) { stack.push([ix, iy]); seen[iy][ix] = true; reached = 1; } }
    while (stack.length) {
      const [ix, iy] = stack.pop();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const jx = ix + dx, jy = iy + dy;
        if (at(p, jx, jy) && !seen[jy][jx]) { seen[jy][jx] = true; reached++; stack.push([jx, jy]); }
      }
    }
    return total > 0 && reached === total;
  }
  // the plate as one rectangle [u0, v0, u1, v1], or null when it is not one
  function rectOf(p) {
    let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
    for (let iy = 0; iy < p.fill.length; iy++) for (let ix = 0; ix < p.fill[iy].length; ix++) if (p.fill[iy][ix]) {
      u0 = Math.min(u0, p.xs[ix]); u1 = Math.max(u1, p.xs[ix + 1]); v0 = Math.min(v0, p.ys[iy]); v1 = Math.max(v1, p.ys[iy + 1]);
    }
    return u1 > u0 && Math.abs((u1 - u0) * (v1 - v0) - p.area) < 1e-3 ? [u0, v0, u1, v1] : null;
  }
  // the plate's walls: every edge between the plate and what is not it, the
  // edges on one line joined — { a: [u, v], b: [u, v], n: [nu, nv] } with the
  // normal pointing out of the plate
  function wallsOf(p) {
    const runs = new Map();
    const add = (key, n, fixed, lo, hi, horizontal) => { if (!runs.has(key)) runs.set(key, { n, fixed, horizontal, spans: [] }); runs.get(key).spans.push([lo, hi]); };
    for (let iy = 0; iy < p.fill.length; iy++) for (let ix = 0; ix < p.fill[iy].length; ix++) {
      if (!p.fill[iy][ix]) continue;
      const x0 = p.xs[ix], x1 = p.xs[ix + 1], y0 = p.ys[iy], y1 = p.ys[iy + 1];
      if (!at(p, ix, iy - 1)) add("h" + r2(y0) + "-", [0, -1], y0, x0, x1, true);
      if (!at(p, ix, iy + 1)) add("h" + r2(y1) + "+", [0, 1], y1, x0, x1, true);
      if (!at(p, ix - 1, iy)) add("v" + r2(x0) + "-", [-1, 0], x0, y0, y1, false);
      if (!at(p, ix + 1, iy)) add("v" + r2(x1) + "+", [1, 0], x1, y0, y1, false);
    }
    const out = [];
    for (const run of runs.values()) {
      const spans = run.spans.sort((a, b) => a[0] - b[0]), merged = [];
      for (const s of spans) { const last = merged[merged.length - 1]; if (last && s[0] - last[1] < 1e-4) last[1] = Math.max(last[1], s[1]); else merged.push([s[0], s[1]]); }
      for (const [lo, hi] of merged) out.push(run.horizontal ? { a: [lo, run.fixed], b: [hi, run.fixed], n: run.n } : { a: [run.fixed, lo], b: [run.fixed, hi], n: run.n });
    }
    return out;
  }
  // what of plate p the plate above (q, or none) leaves open to the sky: rectangles [u0, v0, u1, v1]
  function openOf(p, q) {
    const xs = q ? uniq([...p.xs, ...q.xs], p.w) : p.xs, ys = q ? uniq([...p.ys, ...q.ys], p.d) : p.ys, out = [];
    for (let iy = 0; iy + 1 < ys.length; iy++) for (let ix = 0; ix + 1 < xs.length; ix++) {
      const x = (xs[ix] + xs[ix + 1]) / 2, y = (ys[iy] + ys[iy + 1]) / 2;
      if (has(p, x, y) && !(q && has(q, x, y))) out.push([xs[ix], ys[iy], xs[ix + 1], ys[iy + 1]]);
    }
    return out;
  }

  // ---- the building as bands of storeys that share a plate. tops[k]: the
  // height of storey k's ceiling (the ground storey starts at 0); bases[k]: the
  // engine's own insets of storey k, if any. Each band: { k0, k1, z0, z1, plate,
  // walls, open (the terraces it leaves under the band above; the last band's
  // is its whole plate: the roof), rect (the plate as a rectangle, or null) }
  function bands(form, w, d, tops, bases) {
    const out = [];
    let z = 0;
    tops.forEach((top, k) => {
      const plate = plateOf(form, w, d, k, bases && bases[k]), last = out[out.length - 1];
      if (last && last.plate.key === plate.key) { last.k1 = k; last.z1 = top; last.levels.push(z); }
      else out.push({ k0: k, k1: k, z0: z, z1: top, plate, levels: [] });
      z = top;
    });
    out.forEach((b, i) => { b.walls = wallsOf(b.plate); b.open = openOf(b.plate, out[i + 1] && out[i + 1].plate); b.rect = rectOf(b.plate); });
    return out;
  }
  // the areas an engine is to count: the footprint (the ground storey's plate)
  // and the floor area (every storey's own plate)
  function areas(form, w, d, storeys, bases) {
    const plates = Array.from({ length: storeys }, (_, k) => plateOf(form, w, d, k, bases && bases[k]));
    return { foot: plates[0] ? plates[0].area : 0, floor: plates.reduce((s, p) => s + p.area, 0), plates };
  }
  const valid = (form, w, d, storeys, bases) => areas(form, w, d, storeys, bases).plates.every(whole);
  // form g, made out of f, holds: every plate is whole — or is left as it was (a plate the change does not
  // touch is not judged: the engine's own partial storey may be smaller than anything a cut is allowed to leave)
  function holds(g, f, w, d, storeys, bases) {
    const was = areas(f, w, d, storeys, bases).plates;
    return areas(g, w, d, storeys, bases).plates.every((p, k) => p.key === was[k].key || whole(p));
  }
  // the same building with nothing cut from it: the engine's own plates (its splits kept)
  const uncut = (form, storeys) => ({ breaks: form.breaks, ins: blank(storeys).ins });
  // does the form take anything away: some storey's plate is no longer the engine's own (a wall that is only
  // split, or an inset no deeper than the engine's own at that storey, cuts nothing)
  function cuts(form, w, d, storeys, bases) {
    if (!form) return false;
    const own = areas(uncut(form, storeys), w, d, storeys, bases).plates;
    return areas(form, w, d, storeys, bases).plates.some((p, k) => p.key !== own[k].key);
  }
  // the form fitted to a building that may have changed under it (a wall moved in, a storey taken off): where
  // it no longer leaves every plate whole it gives way — its insets halved until it does, down to none
  function fit(form, w, d, storeys, bases) {
    const f = normalize(form, w, d, storeys), own = uncut(f, storeys);
    for (let i = 0; i < 6 && !holds(f, own, w, d, storeys, bases); i++)
      for (const s of SIDES) f.ins[s] = f.ins[s].map((row) => row.map((t) => (i === 5 ? 0 : r2(t / 2))));
    return f;
  }

  // ---- the changes
  // part j of a wall (null: every part), from storey `from` up, moved by
  // `by` metres inwards (negative: back out). A storey above that would
  // overhang comes in with it; a part cannot come out past the storey below,
  // nor past the rectangle's edge. Returns { form, moved } — moved: how far the
  // part actually went (the request is cut to what keeps every plate whole).
  // bases: the engine's own insets per storey (plateOf) — a cut is judged on
  // the plate that is left of both.
  function push(form, w, d, storeys, { side, part = null, from = 0, by, bases = null }) {
    const f = normalize(form, w, d, storeys), parts = f.breaks[side].length + 1, deep = Math.max(0, across(side, w, d) - MIN_LEFT);
    const which = part == null ? Array.from({ length: parts }, (_, j) => j) : [Math.max(0, Math.min(parts - 1, part))];
    const k0 = Math.max(0, Math.min(storeys - 1, from));
    const tryBy = (amount) => {
      const g = copy(f);
      for (const j of which) {
        const floor = k0 > 0 ? g.ins[side][k0 - 1][j] : 0;
        const to = Math.max(floor, Math.min(deep, r2(f.ins[side][k0][j] + amount)));
        for (let k = k0; k < storeys; k++) g.ins[side][k][j] = k === k0 ? to : Math.max(to, amount < 0 ? Math.min(f.ins[side][k][j], Math.max(to, f.ins[side][k][j] + amount)) : f.ins[side][k][j]);
        for (let k = k0 + 1; k < storeys; k++) g.ins[side][k][j] = Math.max(g.ins[side][k][j], g.ins[side][k - 1][j]);
      }
      return g;
    };
    let amount = r2(by), g = tryBy(amount);
    // an inset that would cut a plate in two, or to nothing, goes as far as every plate stays whole: found to
    // the centimetre between where the part stands and where it was asked to (a drag past that point holds
    // the wall there — it does not jump back)
    if (amount > 0 && !holds(g, f, w, d, storeys, bases)) {
      let lo = 0, hi = amount;
      for (let i = 0; i < 16 && hi - lo > 0.004; i++) { const mid = (lo + hi) / 2; if (holds(tryBy(r2(mid)), f, w, d, storeys, bases)) lo = mid; else hi = mid; }
      amount = Math.floor(lo * 100 + 1e-6) / 100;
      g = tryBy(amount);
    }
    if (!holds(g, f, w, d, storeys, bases)) return { form: f, moved: 0 };
    const j0 = which[0];
    return { form: g, moved: r2(g.ins[side][k0][j0] - f.ins[side][k0][j0]) };
  }
  // split a wall at `at` metres from its start: the two parts start as the part they were
  function split(form, w, d, storeys, side, at) {
    const f = normalize(form, w, d, storeys), L = along(side, w, d), b = r2(Math.max(MIN_PART, Math.min(L - MIN_PART, at)));
    if (L < 2 * MIN_PART || f.breaks[side].some((x) => Math.abs(x - b) < MIN_PART - EPS)) return f;
    const j = f.breaks[side].filter((x) => x < b).length;
    f.breaks[side].splice(j, 0, b);
    for (const row of f.ins[side]) row.splice(j, 0, row[j]);
    return f;
  }
  // take a split away: the two parts become one, standing where the one further out stood
  function merge(form, w, d, storeys, side, index) {
    const f = normalize(form, w, d, storeys);
    if (index < 0 || index >= f.breaks[side].length) return f;
    f.breaks[side].splice(index, 1);
    for (const row of f.ins[side]) row.splice(index, 2, Math.min(row[index], row[index + 1]));
    return normalize(f, w, d, storeys);
  }
  // slide a split along its wall to `to` metres from the wall's start (it stops short of its neighbours)
  function slide(form, w, d, storeys, side, index, to, bases = null) {
    const f = normalize(form, w, d, storeys), br = f.breaks[side], L = along(side, w, d);
    if (index < 0 || index >= br.length) return f;
    const lo = (index > 0 ? br[index - 1] : 0) + MIN_PART, hi = (index + 1 < br.length ? br[index + 1] : L) - MIN_PART;
    if (hi < lo) return f;
    const g = copy(f);
    g.breaks[side][index] = r2(Math.max(lo, Math.min(hi, to)));
    return holds(g, f, w, d, storeys, bases) ? g : f;
  }
  // the parts of a wall at storey k: [{ part, from, to, inset }] (from / to along the wall)
  function partsOf(form, w, d, side, k = 0) {
    const L = along(side, w, d), br = [0, ...form.breaks[side], L], row = form.ins[side][Math.min(k, form.ins[side].length - 1)] || [];
    return br.slice(0, -1).map((from, j) => ({ part: j, from, to: br[j + 1], inset: row[j] || 0 }));
  }
  // What of the form a point of a storey's outline belongs to — so the face under the pointer is the thing
  // that moves. side: the way the wall there faces (F B L R); (u, v): the point; k: its storey; base: the
  // engine's own insets of that storey. Answers
  //   { kind: "part", side, part }   a wall of that side: the rectangle's edge, or the inner edge of the part
  //                                  that stands in there (part: its place along the wall; null: not split)
  //   { kind: "break", side, seg }   the return of a recess — the face between two parts of a split wall of
  //                                  side `side` that stand at different depths: sliding that split moves it
  //   null                           neither (a point that is not on the storey's outline)
  function locate(form, w, d, k, base, side, u, v) {
    const eps = 0.04, own = (s) => (base && base[s]) || 0;
    const sOf = (s) => (s === "F" || s === "B" ? u : v);                                 // along wall s
    const tOf = (s) => (s === "F" ? v : s === "B" ? d - v : s === "L" ? u : w - u);      // in from wall s's edge
    const parts = partsOf(form, w, d, side, k), s = sOf(side), t = tOf(side);
    const hit = parts.filter((x) => s >= x.from - eps && s <= x.to + eps && Math.abs(t - Math.max(x.inset, own(side))) < eps)
      .sort((p, q) => Math.abs(s - (p.from + p.to) / 2) - Math.abs(s - (q.from + q.to) / 2))[0];
    if (hit) return { kind: "part", side, part: parts.length > 1 ? hit.part : null };
    for (const m of side === "F" || side === "B" ? ["L", "R"] : ["F", "B"]) {
      const pm = partsOf(form, w, d, m, k), at = sOf(m), deep = tOf(m);
      for (let i = 0; i + 1 < pm.length; i++) {
        const a = Math.max(pm[i].inset, own(m)), b = Math.max(pm[i + 1].inset, own(m));
        if (Math.abs(at - pm[i].to) < eps && Math.abs(a - b) > eps && deep >= Math.min(a, b) - eps && deep <= Math.max(a, b) + eps) return { kind: "break", side: m, seg: i };
      }
    }
    return null;
  }
  // every part of a wall stands in at the ground: the rectangle can come in by this much (the least inset)
  const slack = (form, side) => Math.min(...(form.ins[side][0] || [0]));
  // the same form after its rectangle's wall on `side` moved out by `by` (in, when negative). The splits of the
  // two walls that run into it keep their place when it is their start that moved (F for L and R, L for F and B).
  // stay: the parts of the moved wall keep their place too — their insets grow or shrink by as much (one part led
  // the wall out; the others did not follow); otherwise they move with the wall, as a stepped-back storey does.
  function shift(form, side, by, stay = false) {
    const f = copy(form);
    if (stay) for (const row of f.ins[side]) for (let j = 0; j < row.length; j++) row[j] = Math.max(0, r2(row[j] + by));
    if (side === "F" || side === "L") for (const s of side === "F" ? ["L", "R"] : ["F", "B"]) f.breaks[s] = f.breaks[s].map((b) => r2(b + by));
    return f;
  }

  return { SIDES, MIN_PART, MIN_LEFT, MIN_AREA, blank, copy, isBlank, normalize, fit, cuts, plateOf, wallsOf, openOf, rectOf, whole, bands, areas, valid,
    push, split, merge, slide, partsOf, locate, slack, shift, along, across };
})();

if (typeof module !== "undefined") module.exports = window.CARVE;
