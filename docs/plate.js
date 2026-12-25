/* Gizmo and Adjust-button edits for the C-2 family and I-2 (window.PLATE).
   R1-1 / RT / RM (r11.js) and the Massing Atlas (atlas.js) have their own
   edit; these engines get sc.plate = { placed, edited, floors, edit(sc, kind,
   a, b) } with the same mv / wl / fl / reset operations, so app.js
   editScenario, the panel's Adjust buttons and the gizmo treat them alike.

   C-2A (c2a.js, PLATE.poly): edits go through the core's own rebuild(spec) —
   the plate polygon moves or stretches, storeys come and go — and the core
   re-measures every row against the parcel edges.

   C-2, the C-2C family and I-2 (PLATE.bands): those cores build the plate
   from the yards they resolve, with no placement input. An edit moves or
   push-pulls the building's storey bands directly; the adapter's replate then
   re-derives floor area from the edited bands and re-runs the core's checks,
   so FSR, coverage and every row measured from the geometry follow the edit.
   Storeys stay the core's (C-2C keeps its own storey buttons).

   Where a plate may go is the caller's rule, not this file's: the map's
   gumball and the site panel's steps keep it inside the region the core
   generated (gizmo.js fits, app.js r11Edit), so the yards the core resolved
   still hold there; the building editor lets it go anywhere on the lot. A
   plate that stands past that region carries one failing row of this
   adapter's own saying so — the cores do not re-measure every yard from an
   edited plate, and a move must never look clean because nothing looked.

   Classic script; relies on GEO (vendor/geo7.js) at call time. */

window.PLATE = (() => {
  const MIN_W = 3.4, MIN_D = 4.2, TOL = 0.01;   // the gizmo's minimum footprint (gizmo.js, R11.edit, ATLAS.edit)
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const r2 = (v) => Math.round(v * 100) / 100;
  const SIDE = { F: ["y0", -1], B: ["y1", 1], L: ["x0", -1], R: ["x1", 1] };
  const bbox = (pts) => ({ x0: Math.min(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])),
    x1: Math.max(...pts.map((p) => p[0])), y1: Math.max(...pts.map((p) => p[1])) });
  const ringOf = (r) => [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]];
  const cornersOf = (bands) => bands.flatMap(ringOf);

  // a gizmo rect for a local bbox: world metres, rotated about the frame origin
  // (the convention of R11's and the Atlas's placed rects)
  function placedRect(frame, b) {
    const theta = Math.atan2(frame.ux[1], frame.ux[0]) * 180 / Math.PI;
    return { x0: frame.origin[0] + b.x0, y0: frame.origin[1] + b.y0, w: b.x1 - b.x0, d: b.y1 - b.y0,
      theta, origin: frame.origin };
  }
  // the building's outline and where it may go, for the gizmo and the panel;
  // the envelope drawn around it: that region up to the height cap the core
  // resolved (the adapter's `height`), as R1-1's and the Atlas's envelopes
  const ENVELOPE = [44, 78, 158];
  function place(sc, frame, outline, region, name, storeys, top, height) {
    sc.plate.placed = [{ name, storeys, top, rect: placedRect(frame, bbox(outline)) }];
    const ring = region.map(frame.toWorld);
    sc.det_geometry = { region: ring, envelopes: height > 0 ? [{ ring, height, color: ENVELOPE }] : [] };
    // the cap's label on the envelope's top face, along its edge nearest the street (labels.js)
    if (Array.isArray(sc.dimensions) && window.LABELS) {
      sc.dimensions = sc.dimensions.filter((d) => !d.cap);
      if (height > 0) sc.dimensions.push({ label: `${height} m height limit`, text: `${LABELS.fmt(height)} M HEIGHT LIMIT`,
        scope: "envelope", cap: true,
        place: LABELS.alongEdge(ring, LABELS.nearestEdge(ring, frame.toWorld([frame.frontage / 2, 0])), height, false, { gap: 0.3 }) });
    }
    sc.faces_ll = null;
    return sc;
  }

  // A scenario's check rows live on sc.det (C-2A, C-2, I-2) or sc.c2c (the C-2C
  // family): one more row, this adapter's own, and the failure count with it.
  function addRow(s, row) {
    const home = s.det || s.c2c;
    if (!home || !row) return;
    home.rows = [...(home.rows || []), row];
    home.fails = home.rows.filter((r) => r.status === "fail").length;
  }
  const WORD = { x0: "to the left", x1: "to the right", y0: "towards the street", y1: "towards the rear" };

  // ---- C-2, C-2C family, I-2: storey bands, each generated on a plate by its core.
  // A band may be moved or pushed past that plate — the map's gumball keeps it
  // inside (its own rule: the region below), the building editor lets it go
  // anywhere on the lot — but the core resolved its yards and built to them, and
  // re-measures only some of them from an edited band. So what stands past a
  // plate is said, as a failing row: how far, and on which sides.
  function bands(sc, { frame, bands: list, name, storeys, replate, height }) {
    const st = { now: clone(list), gen: clone(list) };
    const region = ringOf(bbox(cornersOf(st.gen)));
    const top = () => Math.max(...st.now.map((v) => v.top));
    // the furthest any band stands past its own plate, per side (m)
    const past = () => {
      const out = { x0: 0, x1: 0, y0: 0, y1: 0 };
      st.now.forEach((v, i) => { const g = st.gen[i];
        out.x0 = Math.max(out.x0, g.x0 - v.x0); out.x1 = Math.max(out.x1, v.x1 - g.x1);
        out.y0 = Math.max(out.y0, g.y0 - v.y0); out.y1 = Math.max(out.y1, v.y1 - g.y1); });
      const sides = Object.keys(out).filter((k) => out[k] > TOL);
      return sides.length ? { clause: "", name: "Inside the plate the core placed", status: "fail",
        measured: sides.map((k) => `${r2(out[k])} m past it ${WORD[k]}`).join(", "),
        branch: "the core builds each storey band to the yards and setbacks it resolved: past its plate one of them is entered" } : null;
    };
    sc.plate = { edited: false, floors: false, edit(s, kind, a, b) {
      if (kind === "reset") { st.now = clone(st.gen); s.plate.edited = false; }
      else {
        let next;
        if (kind === "mv") next = st.now.map((v) => ({ ...v, x0: r2(v.x0 + a), x1: r2(v.x1 + a), y0: r2(v.y0 + b), y1: r2(v.y1 + b) }));
        else if (kind === "wl" && SIDE[a]) { const [k, sg] = SIDE[a]; next = st.now.map((v) => ({ ...v, [k]: r2(v[k] + sg * b) })); }
        else return s;
        if (next.some((v) => v.x1 - v.x0 < MIN_W || v.y1 - v.y0 < MIN_D)) return s;
        st.now = next; s.plate.edited = true;
      }
      replate(s, clone(st.now));
      addRow(s, past());
      return place(s, frame, cornersOf(st.now), region, name, storeys, top(), height);
    } };
    return place(sc, frame, cornersOf(st.now), region, name, storeys, top(), height);
  }

  // ---- C-2A: the core's own spec { poly, comFloors, resFloors }; rebuild(spec)
  // returns false when the core refuses it
  function poly(sc, { frame, spec, name, storeyKey, rebuild, storeysOf, topOf, height }) {
    const st = { now: clone(spec), gen: clone(spec) }, region = clone(spec.poly);
    sc.plate = { edited: false, floors: true, edit(s, kind, a, b) {
      let next = clone(st.now);
      if (kind === "reset") next = clone(st.gen);
      else if (kind === "mv") next.poly = next.poly.map(([x, y]) => [r2(x + a), r2(y + b)]);
      else if (kind === "wl" && SIDE[a]) {
        // stretch the plate from its opposite side, keeping its shape
        const r = bbox(next.poly), w = r.x1 - r.x0, d = r.y1 - r.y0;
        const f = (a === "L" || a === "R" ? (w + b) / w : (d + b) / d);
        if ((a === "L" || a === "R" ? w + b < MIN_W : d + b < MIN_D) || !(f > 0)) return s;
        next.poly = next.poly.map(([x, y]) => [
          r2(a === "R" ? r.x0 + (x - r.x0) * f : a === "L" ? r.x1 - (r.x1 - x) * f : x),
          r2(a === "B" ? r.y0 + (y - r.y0) * f : a === "F" ? r.y1 - (r.y1 - y) * f : y)]);
      } else if (kind === "fl") {
        const key = storeyKey(next), min = key === "comFloors" ? 1 : 0;
        if (next[key] + a < min) return s;
        next[key] += a;
      } else return s;
      const r = bbox(next.poly);
      if (r.x1 - r.x0 < MIN_W - TOL || r.y1 - r.y0 < MIN_D - TOL) return s;
      if (!rebuild(s, next)) return s;
      st.now = next; s.plate.edited = kind !== "reset";
      // Past the buildable polygon the core generated: its rows re-measure the
      // yards against the parcel's edges (and fail there on their own), but not
      // whether the plate still lies in that polygon — so that is said too.
      // (The map's gumball keeps the plate inside it; the building editor lets
      // it go anywhere on the lot.)
      const out = next.poly.filter((p) => !(GEO.pip(p, region)
        || region.some((q, i) => GEO.distPtSeg(p, q, region[(i + 1) % region.length]) <= TOL))).length;
      if (out) addRow(s, { clause: "", name: "Inside the buildable polygon the core generated", status: "fail",
        measured: `${out} corner${out === 1 ? "" : "s"} of the plate outside it`,
        branch: "the polygon is the parcel less the yards the core requires: outside it one of them is entered" });
      return place(s, frame, st.now.poly, region, name, storeysOf(s), topOf(s), height);
    } };
    return place(sc, frame, st.now.poly, region, name, storeysOf(sc), topOf(sc), height);
  }

  const edit = (sc, bi, kind, a, b) => (sc && sc.plate && (bi === 0 || kind === "reset") ? sc.plate.edit(sc, kind, a, b) : sc);
  return { bands, poly, edit, MIN_W, MIN_D };
})();

if (typeof module !== "undefined") module.exports = window.PLATE;
