/* Building editor (window.EDITOR) — parcel mode: double-click the open lot
   (or "Edit building" in the panel) to work on a building of the selected
   massing the way it is modelled, in three steps:

   1  Volume    move it, push-pull its walls, raise or lower it a storey — on
                the building itself (gizmo.js: a wall or the roof is dragged,
                or the grip on it; the grip at the centre moves the building),
                by typing a width, a depth or a yard, or with the arrow keys.
                Every step is the district engine's own edit, so its clause
                checks are re-run and say at once what the move costs: a
                yard, the coverage, the floor area, the height. A building
                may be dragged out of the buildable region (shown on the
                ground) — the checks then fail and say which — but not off
                the lot.
   2  Roof      a form over the volume's eave, with its pitch (arch.js); the
                designed ridge is held to the height limit the engine uses.
   3  Openings  windows by facade — a pattern, how many to a floor, how much
                glass — and an entrance (arch.js).

   The rules are in the drawing, not only in the list: the envelope stands
   over the lot; each wall of the building in hand carries its yard, the
   distance to the lot line it faces (gauge.js), in red with the minimum when
   it is under it; the part of a footprint outside the buildable region is
   marked; pointing at a check in the panel points at what it measures. The
   panel shows what is used of each limit (FSR, coverage, height) as a gauge
   read off the engine's own rows. A dragged wall lands on a yard line when it
   comes near (Alt: no snap); a double-click on a wall, the roof or a grip
   sends it to its limit — as far as no check newly fails, or back to where a
   failing one passes — found by trying positions through the engine's own
   edit and verdicts, so it holds for every district without a rule of its
   own. Ctrl+Z / Ctrl+Shift+Z step back and forward through the changes; Esc
   lets go of a drag, and asks once before it discards a changed building.

   Where the engine can count what is taken away (r11.js: the rulepacks'
   plain buildings) a building is also cut into (carve.js): a click on a
   storey takes it, and those above, in hand — its walls then step back on
   their own; Shift-click splits a wall, and a part is pushed in or out by
   itself. The form lives inside the engine's rectangle, so what the engine
   measures on the rectangle still bounds the building and only the areas its
   checks read change. "plan" turns the view straight down; on a designed,
   pitched roof the ridge is a grip and its travel the pitch.

   The page is the isometric drawing with only the lot and its buildings on
   it, and this panel in the site panel's place. Confirm keeps the building
   as it now is — the map, the isometric view, the checks in the site panel,
   the shadow and the exports all follow — and keeps it for this lot and
   massing across visits: its volume, the form cut into it, its roof and its
   openings; Cancel (×) puts back the massing and the design that were there.

   Classic script; relies on the app.js globals (S, deck, AXON, GIZMO,
   isoShow, isoViewport, isoScreen, labelCamera, placedOf, editScenario, mapLL,
   dimLayers, envelopeFrame, ...) and on ARCH and GAUGE. */

window.EDITOR = (() => {
  const $ = (id) => document.getElementById(id);
  const STORE = "zl_building_designs", KEEP = 40;
  const STEP = 0.1, LEAP = 1;            // an arrow key's nudge, and with Shift (m)
  const SNAP_PX = 5;                     // a dragged wall lands on a yard line from this far (px)
  const PAPER_MIX = 0.55;                // the buildings not in hand recede towards the paper
  const GOOD = [21, 128, 61], BAD = [185, 28, 28], ACCENT = [42, 93, 143], DIM = [84, 92, 108];
  const SIDES = ["F", "B", "L", "R"];
  const DIM_Z = 0.07;                    // the yard dimensions lie just over the lot
  let E = null;       // { sc, bi, before, was, say, hist, at, opened, focus, armed } while the editor is open

  // ---- a building's frame and floor levels: the R1-1 / RT / RM engine keeps
  // them on the scenario (r11.js sc.bodies, with its roof and height limit);
  // for the other engines they are read off the placed rect — storeys of equal
  // height, no roof to change (their forms are flat-roofed; the typology survey decides more)
  function bodiesOf(sc) {
    if (sc.r11 && sc.bodies) return sc.bodies;
    return (placedOf(sc) || []).map((pl) => {
      const storeys = Math.max(1, Math.round(pl.storeys || pl.top / 3)), fh = pl.top / storeys;
      return { name: pl.name, theta: pl.rect.theta, w: pl.rect.w, d: pl.rect.d, storeys, fh,
        levels: Array.from({ length: storeys }, (_, k) => Math.round(k * fh * 100) / 100), checked: pl.top, roofEditable: false };
    });
  }
  const designable = (sc) => !!sc && !sc.existing && !!(placedOf(sc) || []).length && !!sc.faces && sc.faces.length > 0;
  const lot = () => S.scenarios.lot_ring_m;
  // the region the yards leave (the engines' det_geometry.region). For the C-2
  // family and I-2 it is the plate their core placed, which FSR or a depth cap
  // may hold inside the yards: there it asks no minimum of a yard (plate.js).
  const regionOf = (sc) => (sc.det_geometry && sc.det_geometry.region) || null;
  // The region is the principal building's: a rear or a laneway building of the R1-1 / RT / RM engine is
  // sited by rules of its own (its rows say so), so the region is neither its yards' measure, nor a line for
  // its walls to land on, nor a ground it can be said to stand outside of.
  const inRegion = (sc, bi) => !(sc.r11 && ((bodiesOf(sc)[bi] || {}).role || "front") !== "front");
  const asksYards = (sc, bi) => !sc.plate && inRegion(sc, bi);
  const yardsOf = (sc, bi) => {
    const pl = (placedOf(sc) || [])[bi];
    return pl && window.GAUGE ? GAUGE.yards(pl.rect, lot(), regionOf(sc), asksYards(sc, bi)) : {};
  };
  // ---- the form inside the engine's rectangle (carve.js): a storey stepped
  // back from a wall, a wall split and a part pushed in. Where the engine can
  // count what is cut away (r11.js: the rulepacks' plain buildings) the
  // building is "carvable"; its form lives on the scenario (sc.form[bi]).
  const carves = (sc, bi) => !!(window.CARVE && sc.r11 && (bodiesOf(sc)[bi] || {}).carvable);
  const sizeOf = (sc, bi) => { const pl = placedOf(sc)[bi]; return [pl.rect.w, pl.rect.d, bodiesOf(sc)[bi].tops.length]; };
  const formOf = (sc, bi) => CARVE.normalize((sc.form || {})[bi], ...sizeOf(sc, bi));
  // the insets the engine itself gives a storey (a partial top storey stands at the rear), and one of them
  const basesOf = (sc, bi) => bodiesOf(sc)[bi].bases || [];
  const baseOf = (sc, bi, k, side) => (basesOf(sc, bi)[k] || {})[side] || 0;
  const SIDE_WORD = { F: "street", B: "rear", L: "left", R: "right" }, SIDE_NAME = { F: "front", B: "rear", L: "left", R: "right" };

  // the scenario shows its design: the roof and the labels through the engine
  // (r11.js), the walls through ARCH.attach's faces
  function apply(sc, roof = true) {
    sc.designRev = (sc.designRev || 0) + 1;
    ARCH.attach(sc, bodiesOf);
    if (roof && sc.r11 && window.R11) R11.refresh(sc);
    mapLL(sc);
  }

  // ---- the building as confirmed, kept per lot and massing across visits: its
  // roof and openings, and — where it was moved, resized or cut into — its
  // volume: the rectangles and storeys the engine holds (shapeOf) and the form
  // inside them (carve.js). An entry is { v: 2, designs, shape, forms }; one
  // kept before the volume was is the designs alone ({ bi: design }).
  const keyOf = (sc) => [S.site.parcel.address || "", S.site.district, sc.id].join("|");
  const stored = () => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch (_) { return {}; } };
  function keep(sc) {
    const all = stored(), key = keyOf(sc), designs = {};
    for (const [bi, d] of Object.entries(sc.design || {})) if (!ARCH.isBlank(d)) designs[bi] = d;
    const moved = wasEdited(sc), forms = sc.form && Object.keys(sc.form).length ? sc.form : null;
    delete all[key];
    if (Object.keys(designs).length || moved || forms)             // the newest last
      all[key] = { v: 2, designs, ...(moved ? { shape: shapeOf(sc) } : {}), ...(forms ? { forms } : {}) };
    const keys = Object.keys(all);
    for (const old of keys.slice(0, Math.max(0, keys.length - KEEP))) delete all[old];
    try { localStorage.setItem(STORE, JSON.stringify(all)); } catch (_) { /* a full store keeps the design for this visit only */ }
  }
  // called when a site's scenarios arrive: a massing worked on before stands as it was confirmed — its volume
  // through the engine's own edits (so the checks are the engine's), then its form, its roof and its openings
  function restore(scenarios) {
    if (!S.site || S.mode !== "site") return;
    const all = stored();
    for (const sc of scenarios || []) {
      const entry = designable(sc) && !sc.design && !wasEdited(sc) ? all[keyOf(sc)] : null;
      if (!entry) continue;
      const n = (placedOf(sc) || []).length, designs = entry.v === 2 ? entry.designs || {} : entry;
      try {
        if (entry.v === 2 && Array.isArray(entry.shape) && entry.shape.length === n) putBack(sc, { shape: entry.shape, edited: true });
        if (entry.v === 2 && entry.forms && sc.r11 && window.CARVE) { sc.form = entry.forms; sc.r11.edited = true; }
      } catch (_) { /* a volume the engine no longer takes: the engine's own stands */ }
      sc.design = {};
      for (const [bi, d] of Object.entries(designs)) if (+bi < n) sc.design[bi] = ARCH.normalize(d);
      apply(sc);
    }
  }

  // ---- the massing as it stood when the editor opened, for Cancel: through
  // the engine's own edits, so its checks and numbers come back with it
  const shapeOf = (sc) => (placedOf(sc) || []).map((pl) => ({ x0: pl.rect.x0, y0: pl.rect.y0, w: pl.rect.w, d: pl.rect.d, st: pl.fullSt }));
  const wasEdited = (sc) => !!(sc.r11 ? sc.r11.edited : sc.atlas ? sc.atlas.edited : sc.plate && sc.plate.edited);
  function putBack(sc, before) {
    if (JSON.stringify(shapeOf(sc)) === JSON.stringify(before.shape)) return;
    if (!before.edited) { editScenario(sc, 0, "reset"); return; }        // it was the engine's own massing
    before.shape.forEach((want, bi) => {
      const now = () => shapeOf(sc)[bi], far = (a, b) => Math.abs(a - b) > 0.005;
      if (want.st != null && want.st !== now().st) editScenario(sc, bi, "fl", want.st - now().st);
      if (far(want.w, now().w)) editScenario(sc, bi, "wl", "R", want.w - now().w);
      if (far(want.d, now().d)) editScenario(sc, bi, "wl", "B", want.d - now().d);
      if (far(want.x0, now().x0) || far(want.y0, now().y0)) editScenario(sc, bi, "mv", want.x0 - now().x0, want.y0 - now().y0);
    });
  }

  // ---- the checks: the engine's clause rows as they stand after the last
  // step, and the designed roof against the height limit the engine uses
  const m = (v, d = 1) => (Math.round(v * 10 ** d) / 10 ** d).toFixed(d);
  function checksOf(sc) {
    const rows = [];
    if (sc.r11 && sc.r11.rows) for (const r of sc.r11.rows) rows.push({ clause: r.cl, name: r.name, measured: r.measured,
      state: r.na ? "na" : r.relaxed || r.status === "data_needed" || r.dep ? "need" : r.pass ? "pass" : "fail" });
    else for (const r of ((sc.c2c || sc.det || {}).rows || [])) rows.push({ clause: r.clause, name: r.name, measured: r.measured,
      state: r.status === "fail" ? "fail" : r.status === "data-needed" ? "need" : r.status === "na" ? "na" : "pass" });
    bodiesOf(sc).forEach((b, i) => {
      const d = sc.design && sc.design[i];
      if (!b.roofEditable || !d || d.roof.form === "model") return;
      const top = Math.round((b.ridge - (b.lift || 0)) * 100) / 100;
      rows.push({ clause: null, name: `${b.name}: designed roof within the height limit`,
        measured: b.limit == null ? `${m(top)} m · no height limit on record for this building` : `${m(top)} m · limit ${m(b.limit)} m`,
        state: b.limit == null ? "need" : top <= b.limit + 0.005 ? "pass" : "fail" });
    });
    return rows;
  }
  function verdictOf(rows) {
    const counted = rows.filter((r) => r.state !== "na"), fails = counted.filter((r) => r.state === "fail"), needs = counted.filter((r) => r.state === "need");
    return { n: counted.length, fails, needs,
      cls: fails.length ? "bad" : needs.length || !counted.length ? "need" : "ok",
      text: !counted.length ? "No clause checks for this massing"
        : fails.length ? `✗ ${fails.length} of ${counted.length} checks fail`
        : needs.length ? `${counted.length - needs.length} of ${counted.length} checks pass · ${needs.length} need data or a relaxation`
        : `✓ All ${counted.length} checks pass` };
  }

  // ---- the steps taken, to go back and forward through (Ctrl+Z, Ctrl+Shift+Z):
  // the massing as the engine holds it (shapeOf) and the design, after every
  // change; going to one is the engine's own edits again (putBack)
  const snapshot = (sc) => ({ shape: shapeOf(sc), edited: wasEdited(sc), design: JSON.stringify(sc.design || {}), form: JSON.stringify(sc.form || {}) });
  const sameSnap = (a, b) => !!a && !!b && JSON.stringify(a.shape) === JSON.stringify(b.shape) && a.design === b.design && a.form === b.form;
  function commit() {
    if (!E) return;
    const now = snapshot(E.sc);
    if (sameSnap(now, E.hist[E.at])) return;
    E.hist.length = E.at + 1;
    E.hist.push(now);
    if (E.hist.length > 120) E.hist.shift();
    E.at = E.hist.length - 1;
  }
  function wear(snap) {
    const sc = E.sc;
    putBack(sc, snap);
    if (!snap.edited && wasEdited(sc)) editScenario(sc, 0, "reset");     // (cut, but its rectangle never moved: the engine's own again)
    sc.design = JSON.parse(snap.design);
    const forms = JSON.parse(snap.form || "{}");
    sc.form = Object.keys(forms).length ? forms : undefined;
    apply(sc);
  }
  function travel(by) {
    if (!E || GIZMO.isDragging()) return;
    const to = E.hist[E.at + by];
    if (!to) { E.say = by < 0 ? "Nothing more to undo." : "Nothing more to redo."; sync(); return; }
    E.at += by;
    wear(to);
    E.say = ""; retarget(); sync(); draw();
  }

  // ---- open / close
  // what the gizmo needs of the building in hand: where its walls end and its
  // roof tops out (the grips sit there), a storey's height, whether storeys can change
  const PITCHED = ["gable", "gableY", "hip", "shed"];
  // the run a roof form's pitch is measured over (arch.js roofFor)
  const runOf = (form, span) => (form === "gableY" ? span.w / 2 : form === "hip" ? Math.min(span.w, span.d) / 2 : form === "shed" ? span.d : span.d / 2);
  function gripBody(sc, bi) {
    const pl = placedOf(sc)[bi], b = bodiesOf(sc)[bi] || {}, r = pl.rect, d = (sc.design || {})[bi];
    const roofed = pl.p3 ? pl.p3.d : r.d;                  // (a partial top storey stands at the rear, the roof over it)
    return { eave: pl.wall != null ? pl.wall + (b.lift || 0) : pl.top, top: b.ridge != null ? b.ridge : pl.top,
      apex: [r.x0 + r.w / 2, r.y0 + r.d - roofed / 2], fh: b.fh || pl.fh || 3,
      // (from straight above nothing can be dragged up: the plan view has no top grip)
      floors: (!sc.plate || !!sc.plate.floors) && !E.plan,
      // a designed, pitched roof on a whole building: its ridge is a grip (the pitch); a carved one keeps its own
      ridge: !E.plan && !!b.roofEditable && !!d && PITCHED.includes(d.roof.form) && !(sc.form && sc.form[bi]) };
  }
  // the ridge to `dz` metres above where the drag took it: the roof's pitch, on the half steps and in the range the forms take
  function raiseTo(dz) {
    const g = E && E.grab, d = E && E.sc.design[E.bi];
    if (!g || !g.roof || !d) return null;
    const [lo, hi, st] = ARCH.RANGE.pitch, pitch = Math.max(lo, Math.min(hi, Math.round(((g.roof.ridge + dz - g.roof.eave) / g.roof.run * 12) / st) * st));
    if (pitch === d.roof.pitch) return null;
    change((x) => { x.roof.pitch = pitch; }, true, false);
    return pitch - g.roof.pitch0;
  }
  // what a drag reads beside the grip: the yard a wall leaves (in red, with the
  // minimum, when it is under it), the size; the storeys and the height
  function readout(h, drag) {
    if (!E) return null;
    const { sc, bi } = E, pl = placedOf(sc)[bi], y = yardsOf(sc, bi);
    const yard = (side) => { const s = y[side]; return !s ? "" : `${s.name} yard ${m(s.actual)} m` + (s.required != null && !s.ok ? ` · min ${m(s.required)}` : ""); };
    if (h.kind === "top" || h.kind === "ridge") {
      const b = bodiesOf(sc)[bi], top = b.ridge != null ? b.ridge - (b.lift || 0) : pl.top, over = b.limit != null && top > b.limit + 0.005;
      const lead = h.kind === "top" ? `${b.storeys} storey${b.storeys === 1 ? "" : "s"}` : `pitch ${m(ARCH.pitchOf(b, runOf(sc.design[bi].roof.form, b.span)))} : 12`;
      return { text: `${lead} · ${m(top)} m` + (b.limit != null ? ` · limit ${m(b.limit)}` : ""), bad: over };
    }
    if (h.kind === "wall") {
      const s = y[h.side];
      return { text: [yard(h.side), `${m(pl.rect.w)} × ${m(pl.rect.d)} m`].filter(Boolean).join(" · ") + (drag.snapped ? " · on the yard line" : ""), bad: !!s && !s.ok };
    }
    if (h.kind === "window") {                 // where it now is, from where the rhythm had it — said on the window itself
      const f = openingOf(sc, bi, h.win), mv = f ? f.win.move : [0, 0], zs = f ? f.ring.map((p) => p[2]) : [0];
      const mid = f ? center0([(f.ring[0][0] + f.ring[1][0]) / 2, (f.ring[0][1] + f.ring[1][1]) / 2, Math.max(...zs)]) : null;
      const along = mv[0] ? `${m(Math.abs(mv[0]), 2)} m ${h.dir * mv[0] > 0 ? "right" : "left"}` : "", up = mv[1] ? `${m(Math.abs(mv[1]), 2)} m ${mv[1] > 0 ? "up" : "down"}` : "";
      return { text: [along, up].filter(Boolean).join(" · ") || "in its place", pos: mid };
    }
    if (h.kind === "part" || h.kind === "break") {
      const form = formOf(sc, bi), st = sc.stats || {};
      if (h.kind === "break") return { text: `split ${m(form.breaks[h.side][h.seg])} m along the ${SIDE_WORD[h.side]} wall` };
      const k = Math.min(h.k || 0, form.ins[h.side].length - 1), inset = Math.max(form.ins[h.side][k][h.part == null ? 0 : h.part], baseOf(sc, bi, k, h.side));
      return { text: (h.k ? `storey ${h.k + 1} and up · ` : "") + `${m(inset)} m in from the ${SIDE_WORD[h.side]} wall`
        + (st.fsr_achieved != null ? ` · FSR ${st.fsr_achieved}` : "") };
    }
    const sides = ["F", "B", "L", "R"].filter((k) => y[k]).sort((p, q) => (y[p].actual - (y[p].required || 0)) - (y[q].actual - (y[q].required || 0))).slice(0, 2);
    return { text: sides.map(yard).join(" · ") + (drag.snapped ? " · on the yard line" : "") || "moved", bad: sides.some((k) => !y[k].ok) };
  }

  // ---- the form in the hand (carve.js): what the gizmo shows of it, and what a drag makes of it
  // the storey in hand (null: the whole building), each wall's parts at that storey, the splits
  function formInHand() {
    const { sc, bi } = E;
    if (!carves(sc, bi)) return null;
    const [w, d, n] = sizeOf(sc, bi), form = formOf(sc, bi), b = bodiesOf(sc)[bi];
    const k = E.scope == null ? 0 : Math.min(E.scope, n - 1), base = (b.bases || [])[k] || {};
    return { scope: E.scope == null ? null : k, k, z: E.scope == null ? null : ((k > 0 ? b.tops[k - 1] : 0) + b.tops[k]) / 2, breaks: form.breaks,
      parts: Object.fromEntries(CARVE.SIDES.map((s) => [s, CARVE.partsOf(form, w, d, s, k).map((p) => ({ ...p, inset: Math.max(p.inset, base[s] || 0) }))])) };
  }
  // the building in hand takes a form: through the engine, so its areas and its checks follow
  function reform(form) {
    const { sc, bi } = E;
    R11.reform(sc, bi, form);
    apply(sc, false);
  }
  // ---- a window in the hand (arch.js windows.moves): the opening of the building's dressed faces by its
  // name, the point of its wall's plane under a canvas point, and the move a drag makes of it
  const openingOf = (sc, bi, key) => (sc.faces || []).find((f) => f.bi === bi && f.win && f.win.key === key) || null;
  // [s along the wall from its start, z above the ground] under canvas point p. The view is parallel, so the
  // canvas is an affine image of the wall's plane (null where the wall is seen edge-on, as from straight above).
  function onWall(win, p) {
    const at = (s, z) => isoScreen(center0([win.a[0] + win.u[0] * s, win.a[1] + win.u[1] * s, z]));
    const o = at(0, 0), eu = at(1, 0), ez = at(0, 1);
    if (!o || !eu || !ez) return null;
    const a = eu[0] - o[0], b = ez[0] - o[0], c = eu[1] - o[1], d = ez[1] - o[1], det = a * d - b * c;
    if (Math.abs(det) < 1e-3) return null;
    const x = p.x - o[0], y = p.y - o[1];
    return [(x * d - b * y) / det, (a * y - x * c) / det];
  }
  // The window in hand to where the pointer has taken it on its wall, on a 5 cm grid (Shift: along the wall
  // or straight up, whichever the pointer has gone further). arch.js keeps it on the wall, inside its storey
  // and off its neighbours; what it answers is what is kept, so a move never runs ahead of the window.
  function windowTo(h, ptr, ptr0) {
    const g = E && E.grab;
    if (!g || !g.win) return null;
    const p0 = onWall(h, ptr0), p1 = onWall(h, ptr);
    if (!p0 || !p1) return null;
    let ds = p1[0] - p0[0], dz = h.door ? 0 : p1[1] - p0[1];
    if (ptr.shift) { if (Math.abs(ds) >= Math.abs(dz)) dz = 0; else ds = 0; }
    const { sc, bi } = E, moves = sc.design[bi].windows.moves, grid = (v) => Math.round(v * 20) / 20;
    moves[h.win] = [grid(g.win[0] + h.dir * ds), grid(g.win[1] + dz)];
    apply(sc, false);
    const f = openingOf(sc, bi, h.win), got = f ? f.win.move : [0, 0];
    if (got[0] || got[1]) moves[h.win] = got; else delete moves[h.win];
    return Math.hypot(got[0] - g.win[0], got[1] - g.win[1]);
  }
  function grabbed(h) {
    if (!E) return;
    const { sc, bi } = E, b = bodiesOf(sc)[bi] || {}, d = sc.design[bi];
    E.grab = { form: carves(sc, bi) ? CARVE.copy(formOf(sc, bi)) : null, grown: 0,
      win: h && h.kind === "window" ? (d.windows.moves[h.win] || [0, 0]).slice() : null,
      roof: h && h.kind === "ridge" && b.span ? { ridge: b.ridge, eave: b.eave, run: runOf(d.roof.form, b.span), pitch0: d.roof.pitch == null ? ARCH.pitchOf(b, runOf(d.roof.form, b.span)) : d.roof.pitch } : null };
  }
  // A part of a wall — or, with a storey in hand, that storey's wall and those
  // above — to `travel` metres out of where the drag took it from. A part at
  // the ground that is asked out past the rectangle's edge leads the wall out:
  // the rectangle grows through the engine (never off the lot) and the other
  // parts keep their place. Returns the travel it made.
  function carveTo(h, travel) {
    const g = E && E.grab;
    if (!g || !g.form) return null;
    const { sc, bi } = E, side = h.side, k = h.k || 0, j = h.part == null ? 0 : h.part, r2 = (v) => Math.round(v * 100) / 100;
    // where the wall in hand stands: the form's inset — or the engine's own, where that is deeper (a partial
    // top storey stands at the rear: its street wall is taken from there, not from the rectangle's edge)
    const kk = Math.min(k, g.form.ins[side].length - 1), own = baseOf(sc, bi, k, side);
    const ins0 = Math.max(g.form.ins[side][kk][j], own);
    const lead = k === 0 ? Math.max(0, r2(travel - ins0)) : 0, delta = r2(lead - g.grown);
    if (delta && (delta < 0 || GIZMO.allows(sc, bi, "wl", side, delta, lot()))) {
      const was = shapeOf(sc)[bi];
      editScenario(sc, bi, "wl", side, delta);
      const now = shapeOf(sc)[bi];
      g.grown = r2(g.grown + (side === "F" || side === "B" ? now.d - was.d : now.w - was.w));
    }
    const from = CARVE.shift(g.form, side, g.grown, true);
    if (travel < 0) for (let q = kk; q < from.ins[side].length; q++) from.ins[side][q][j] = Math.max(from.ins[side][q][j], own);
    const res = CARVE.push(from, ...sizeOf(sc, bi), { side, part: h.part, from: k, by: -travel, bases: basesOf(sc, bi) });
    reform(res.form);
    const ins1 = Math.max(formOf(sc, bi).ins[side][kk][j], own);
    return r2(g.grown - (ins1 - ins0));
  }
  // a split slid along its wall, by `travel` metres from where the drag took it
  function slideTo(h, travel) {
    const g = E && E.grab;
    if (!g || !g.form) return null;
    const { sc, bi } = E, at = g.form.breaks[h.side][h.seg];
    reform(CARVE.slide(g.form, ...sizeOf(sc, bi), h.side, h.seg, at + travel, basesOf(sc, bi)));
    return Math.round((formOf(sc, bi).breaks[h.side][h.seg] - at) * 100) / 100;
  }
  // after a drag: a wall whose every part stands in at the ground gives the
  // distance back — the rectangle comes in to the nearest part, through the
  // engine, so the yard is measured where the building now ends
  function tidy() {
    const { sc, bi } = E;
    if (!carves(sc, bi)) return;
    for (const side of CARVE.SIDES) {
      const form = formOf(sc, bi), slack = CARVE.slack(form, side);
      if (slack < 0.005) continue;
      const was = shapeOf(sc)[bi];
      editScenario(sc, bi, "wl", side, -slack);
      const now = shapeOf(sc)[bi], came = Math.round((side === "F" || side === "B" ? was.d - now.d : was.w - now.w) * 100) / 100;
      if (came > 0) reform(CARVE.shift(form, side, -came, true));
    }
  }
  // a press on a wall or the roof that moved nothing. Shift: the wall is split
  // there. Otherwise the storey under the pointer is taken in hand (its wall,
  // and those above it, then move on their own); the same storey again, the
  // ground storey or the roof gives the whole building back.
  function pressed(h, ptr) {
    if (!E || !h) return;
    const { sc, bi } = E;
    if (!carves(sc, bi)) return;
    if ((h.kind === "wall" || h.kind === "part") && ptr && ptr.shift && h.s != null) { splitWall(h.side, h.s); return; }
    if (h.kind === "top") E.scope = null;
    else if ((h.kind === "wall" || h.kind === "part") && h.z != null) {
      const tops = bodiesOf(sc)[bi].tops, k = tops.findIndex((t) => h.z < t - 0.02);
      E.scope = k <= 0 || k === E.scope ? null : k;
    } else return;
    E.say = E.scope == null ? "" : `Storey ${E.scope + 1} and up are in hand: drag a wall to step them back.`;
    sync(); draw();
  }
  // split a wall: at `at` metres along it, or (from the panel) in the middle of its longest part
  function splitWall(side, at) {
    const { sc, bi } = E, [w, d, n] = sizeOf(sc, bi), form = formOf(sc, bi);
    const longest = CARVE.partsOf(form, w, d, side, 0).sort((p, q) => (q.to - q.from) - (p.to - p.from))[0];
    const next = CARVE.split(form, w, d, n, side, Math.round((at == null ? (longest.from + longest.to) / 2 : at) * 10) / 10);
    if (JSON.stringify(next.breaks) === JSON.stringify(form.breaks)) { E.say = "No room to split the wall there: a part is at least " + CARVE.MIN_PART + " m."; sync(); return; }
    reform(next);
    E.say = `The ${SIDE_WORD[side]} wall is split: drag a part in, or the dark grip to move the split.`;
    commit(); sync(); draw();
  }
  // every cut and split of the building in hand taken away: the engine's rectangle again
  function uncut() {
    if (!E || !carves(E.sc, E.bi)) return;
    reform(null);
    E.scope = null; E.say = "";
    commit(); sync(); draw();
  }
  function retarget() {
    const { sc, bi } = E;
    GIZMO.setTarget({ sc, bi, limit: lot(), grips: true,
      body: () => gripBody(sc, bi), readout,
      snap: () => ({ region: inRegion(sc, bi) ? regionOf(sc) : null, tol: SNAP_PX / Math.pow(2, isoZoom) }),
      fails: () => failingOf(sc).length,       // (a wall that lands on a yard line settles on the side with fewer failing checks)
      form: formInHand, carve: carveTo, slide: slideTo, raise: raiseTo, window: windowTo, onGrab: grabbed, onClick: pressed,
      onChange: () => { if (E) { E.say = ""; mapLL(sc); sync(); draw(); } },
      onEnd: (moved, h) => { if (E) { if (moved) { if (h && h.kind === "part") tidy(); commit(); } sync(); draw(); } } });
  }
  function open(bi) {
    const sc = S.scenarios && S.scenarios.scenarios && S.scenarios.scenarios[S.selected];
    if (E || S.mode !== "site" || !S.site) return;
    if (!designable(sc)) {
      flashHint(sc && sc.existing ? 'The existing building is shown as surveyed.<br><span class="dim">Pick a rule massing to edit it.</span>'
        : '<span class="dim">Nothing to edit yet: pick a massing first.</span>');
      return;
    }
    const n = placedOf(sc).length;
    E = { sc, bi: bi != null && bi >= 0 && bi < n ? bi : 0, say: "", focus: null, armed: 0, scope: null, grab: null, plan: false, axon: null,
      before: { design: JSON.stringify(sc.design || {}), shape: shapeOf(sc), edited: wasEdited(sc) }, form: JSON.stringify(sc.form || {}),
      was: { iso: S.show.iso, view: S.isoView } };
    sc.design = sc.design || {};
    for (let i = 0; i < n; i++) sc.design[i] = ARCH.normalize(sc.design[i]);
    apply(sc);
    E.opened = snapshot(sc); E.hist = [E.opened]; E.at = 0;
    S.edit = true;
    hideTip();
    document.body.classList.add("editing");
    $("panel").hidden = true;
    $("editPanel").hidden = false;
    $("editPanel").scrollTop = 0;
    setIso(true);
    // the lot and its buildings fill the view, turned a little off the street grid
    const xs = lot().map((p) => p[0]), ys = lot().map((p) => p[1]);
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 14);
    const top = Math.max(...bodiesOf(sc).map((b) => b.checked || 9));
    S.isoView = { target: [0, 0, top / 3], rotationX: 30, rotationOrbit: -38,
      zoom: Math.log2(Math.max(320, Math.min(innerWidth - 420, (innerHeight - 80) * 1.4)) / (span * 1.4)), minZoom: 0, maxZoom: 8 };
    isoZoom = S.isoView.zoom;
    if (isoDeck) isoDeck.setProps({ viewState: S.isoView, views: isoOrbitView(S.isoView.zoom) });
    $("edPlan").classList.remove("on");
    retarget(); build(); sync(); draw();
  }
  function close(kept) {
    if (!E) return;
    const { sc, before, was } = E;
    if (kept) {
      // (a move whose window is no longer there — its storey was taken off, its wall cut away — is not kept)
      for (const bi of Object.keys(sc.design)) for (const key of Object.keys(sc.design[bi].windows.moves || {})) if (!openingOf(sc, +bi, key)) delete sc.design[bi].windows.moves[key];
      for (const bi of Object.keys(sc.design)) if (ARCH.isBlank(sc.design[bi])) delete sc.design[bi];
      // (a wall that was split and nothing cut from it is no form to keep)
      for (const bi of Object.keys(sc.form || {})) if (!carves(sc, +bi) || !CARVE.cuts(sc.form[bi], ...sizeOf(sc, +bi), basesOf(sc, +bi))) delete sc.form[bi];
      if (sc.form && !Object.keys(sc.form).length) sc.form = undefined;
      apply(sc);
      keep(sc);
    } else {
      putBack(sc, before);
      if (!before.edited && wasEdited(sc)) editScenario(sc, 0, "reset");
      const old = JSON.parse(before.design);
      const forms = JSON.parse(E.form || "{}");
      sc.design = Object.keys(old).length ? old : undefined;
      sc.form = Object.keys(forms).length ? forms : undefined;
      apply(sc);
    }
    E = null; S.edit = false;
    GIZMO.clear();
    document.body.classList.remove("editing");
    S.isoCursor = "";
    $("editPanel").hidden = true;
    $("edType").hidden = true;
    $("panel").hidden = !S.site;
    // back where the editor was opened from: the map, or the site's own isometric at its own camera
    S.isoView = was.view;
    if (was.iso && was.view) {
      isoZoom = was.view.zoom;
      if (isoDeck) isoDeck.setProps({ viewState: was.view, views: isoOrbitView(was.view.zoom) });
    } else setIso(false);
    renderSelected();                      // the site panel's numbers and checks follow the building (and the drawing, if open)
    drawMap();
    if (kept) flashHint('Building updated.<br><span class="dim">The map, the isometric view and the checks show it; double-click the lot to edit again.</span>');
  }

  // ---- the panel: the controls with sliders are built once per opening and
  // then only synced (a slider keeps its drag); the rest is rewritten
  const ICON = {
    model: '<path d="M4 17V8l13-5 13 5v9z" stroke-dasharray="2.5 2"/>',
    flat: '<path d="M4 17V7h26v10zM4 7h26"/>',
    gable: '<path d="M4 17v-7h26v7zM4 10l4-6h18l4 6M8 4h18"/>',
    gableY: '<path d="M4 17V10l13-7 13 7v7zM4 10h26"/>',
    hip: '<path d="M4 17v-6h26v6zM4 11l7-7h12l7 7"/>',
    shed: '<path d="M4 17v-5l26-8v13zM4 12h26"/>',
  };
  const seg = (group, items) => items.map((x) =>
    `<button type="button" data-ed="${group}:${x.id}">${ICON[x.id] && group === "roof" ? `<svg viewBox="0 0 34 20">${ICON[x.id]}</svg>` : ""}${hesc(x.name)}</button>`).join("");
  const range = (el, [min, max, step]) => { el.min = min; el.max = max; el.step = step; };
  function build() {
    $("edRoof").innerHTML = seg("roof", ARCH.ROOFS);
    $("edWindows").innerHTML = ARCH.FACADES.map((f) => `<div class="edFacade">
        <span class="nm">${f.name}</span><div class="edSeg">${seg("win:" + f.id, ARCH.PATTERNS)}</div>
        <div class="edCount" data-ed-count="${f.id}"><label>Per floor</label>
          <button type="button" data-ed="cnt:${f.id}:-1" title="one window fewer on each floor">−</button><b data-ed-val="cnt:${f.id}"></b>
          <button type="button" data-ed="cnt:${f.id}:1" title="one window more on each floor">+</button>
          <button type="button" class="edAuto" data-ed="cnt:${f.id}:auto" title="back to the automatic rhythm: a window to every bay of about ${ARCH.blank().windows.bay} m"></button></div>
        <div class="sl"><label>Glazing <b data-ed-val="wwr:${f.id}"></b></label><input type="range" data-ed-range="wwr:${f.id}"></div>
      </div>`).join("");
    $("edDoor").innerHTML = seg("door", ARCH.DOORS);
    range($("edPitch"), ARCH.RANGE.pitch); range($("edSill"), ARCH.RANGE.sill);
    for (const el of $("edWindows").querySelectorAll("input[type=range]")) range(el, ARCH.RANGE.wwr);
  }
  const MARK = { pass: "✓", fail: "✗", need: "?", na: "–" }, ORDER = { fail: 0, need: 1, pass: 2, na: 3 };
  // what a row or a gauge points at in the drawing, as an attribute: "yard:F", "yard:LR", "height", "fsr", ...
  const focusKey = (s) => (!s || s.kind === "other" ? "" : s.kind + (s.sides ? ":" + s.sides.join("") : ""));
  // (a bare ratio — FSR — to two places, three when it has them: 0.60, 0.562)
  const ratio = (v) => (Math.abs(v * 100 - Math.round(v * 100)) < 1e-6 ? (+v).toFixed(2) : (+v).toFixed(3));
  const fmt = (v, unit) => (unit === "%" ? `${+(+v).toFixed(1)}%` : unit === "m" ? `${m(v)} m` : unit === "m²" ? `${Math.round(v).toLocaleString()} m²` : ratio(v));
  // a yard and its minimum, to one place — to two where one place would print them alike though the yard is under
  const under = (actual, required) => (m(actual) === m(required) ? [m(actual, 2), m(required, 2)] : [m(actual), m(required)]);
  // a limit and what is used of it: the bar fills to the limit and turns when it is passed
  function gaugeRow(name, g) {
    const over = g.state === "fail" || (g.max ? g.value > g.limit + 1e-6 : false), share = Math.max(0, Math.min(1, g.share));
    return `<div class="edGauge${over ? " over" : ""}" data-focus="${focusKey(g)}" title="${hesc(g.label)} — ${g.max ? "limit" : "minimum"} ${hesc(fmt(g.limit, g.unit))}">
        <span class="nm">${hesc(name)}</span><span class="bar"><i style="width:${Math.round(share * 100)}%"></i></span>
        <span class="val"><b>${hesc(fmt(g.value, g.unit))}</b> / ${hesc(fmt(g.limit, g.unit))}</span></div>`;
  }
  function sync() {
    if (!E) return;
    const { sc, bi } = E, bodies = bodiesOf(sc), body = bodies[bi], d = sc.design[bi], pl = placedOf(sc)[bi], st = sc.stats || {};
    $("edAddress").textContent = S.site.parcel.address || "site";
    $("edScenario").textContent = `${sc.label} · building editor`;
    $("edBuildings").innerHTML = bodies.length > 1 ? bodies.map((b, i) =>
      `<button type="button" data-ed="b:${i}" class="${i === bi ? "on" : ""}">${hesc(b.name)}</button>`).join("") : "";
    const on = (group, id) => { for (const b of $("editPanel").querySelectorAll(`[data-ed^="${group}:"]`)) b.classList.toggle("on", b.dataset.ed === `${group}:${id}`); };

    // the checks, and their verdict under the building's name
    const rows = checksOf(sc), v = verdictOf(rows);
    $("edVerdict").className = "edVerdict " + v.cls;
    $("edVerdict").textContent = v.text + (v.fails.length ? ` — ${v.fails[0].name}` : "");
    $("edChecks").innerHTML = rows.slice().sort((p, q) => ORDER[p.state] - ORDER[q.state]).map((r) =>
      `<div class="edCheck ${r.state}" data-focus="${window.GAUGE ? focusKey(GAUGE.subject(r.name)) : ""}">
        <span class="mk">${MARK[r.state]}</span><b>${hesc(r.name)}</b><span class="cl">${r.clause ? "§" + hesc(r.clause) : "editor"}</span>
        <div class="ms">${hesc(r.measured)}</div></div>`).join("") || `<div class="edLine">This massing carries no clause checks.</div>`;

    // 1 volume: what is used of each limit, the sizes that can be typed, the yards
    const gauges = window.GAUGE ? GAUGE.gauges(rows) : [], first = (kind) => gauges.find((g) => g.kind === kind && g.max);
    const fsr = first("fsr"), cover = first("coverage");
    const top = body.ridge != null ? body.ridge - (body.lift || 0) : pl.top;
    const height = body.limit != null ? { label: "Height", value: top, limit: body.limit, unit: "m", max: true, kind: "height", share: body.limit > 0 ? top / body.limit : 1,
      state: top > body.limit + 0.005 ? "fail" : "pass" } : gauges.find((g) => g.kind === "height" && g.max && g.unit === "m");
    const floors = !sc.plate || sc.plate.floors, pct = (x) => (x == null ? "—" : Math.round(x * 100) + "%");
    const yd = yardsOf(sc, bi);
    const yard = (side, name) => {
      const s = yd[side];
      if (!s) return "";
      const [has, min] = s.required != null && !s.ok ? under(s.actual, s.required) : [m(s.actual), s.required != null ? m(s.required) : null];
      return `<label class="${s.ok ? "" : "under"}" data-focus="yard:${side}" title="the ${name} wall to the lot line it faces${min != null ? ` — the buildable region asks ${min} m here` : ""}">
          <span>${name}</span><input type="number" step="0.1" min="0" data-ed-num="y:${side}" value="${has}"><i>m</i>${min != null ? `<em>min ${min}</em>` : ""}</label>`;
    };
    // the form inside the rectangle (carve.js): a storey stepped back, a wall split and a part pushed in — its
    // own block of the panel, with what to do said in it; where the engine cannot count a cut, why there is none
    let cut;
    if (carves(sc, bi)) {
      const [w, dp, n] = sizeOf(sc, bi), form = formOf(sc, bi), has = !CARVE.isBlank(form), k = E.scope == null ? 0 : Math.min(E.scope, n - 1);
      const from = (j) => `<button type="button" data-ed="scope:${j}" class="${k === j ? "on" : ""}" title="${j
        ? `storey ${j + 1}${j + 1 < n ? " and those above" : ""}: its walls then move on their own — drag one in, or type how far, to step it back from the storey below`
        : "the whole building: its walls move through the district's engine"}">${j ? `${j + 1}${j + 1 < n ? " and up" : ""}` : "whole"}</button>`;
      const wall = (side, name) => `<button type="button" data-ed="split:${side}" title="split the ${name} wall in the middle of its longest part — each part is then pushed in on its own (in the drawing: Shift-click the wall where it is to be split)">${name}${form.breaks[side].length ? ` · ${form.breaks[side].length + 1}` : ""}</button>`;
      // how far in each wall of the storey in hand stands (each part of a split wall), to be typed
      const sides = CARVE.SIDES.filter((s) => E.scope != null || form.breaks[s].length);
      const insetOf = (s, j) => Math.max(form.ins[s][k][j], baseOf(sc, bi, k, s));
      // (to the centimetre where it is off the 0.1 m grid: 2.85, not 2.9)
      const exact = (v) => (Math.abs(v * 10 - Math.round(v * 10)) < 1e-6 ? m(v) : m(v, 2));
      const fields = (s) => CARVE.partsOf(form, w, dp, s, k).map((p) => `<input type="number" step="0.1" min="0" data-ed-num="i:${s}:${p.part}" value="${exact(insetOf(s, p.part))}"
          title="how far ${form.breaks[s].length ? `this part of the ${SIDE_NAME[s]} wall (${m(p.from)}–${m(p.to)} m along it)` : `the ${SIDE_NAME[s]} wall`} stands in from the building's edge${E.scope != null ? ` at storey ${k + 1}${k + 1 < n ? " and up" : ""}` : ""}">`).join("");
      cut = `<div class="edForm"><div class="hd">Step back · split ${has
          ? `<button type="button" class="edUncut" data-ed="uncut" title="take every step-back and split away: the engine's rectangle again">↺ whole again</button>`
          : `<span class="dim">— cut into the volume</span>`}</div>
        <div class="edRow edCut"><span class="nm" title="which storeys move when a wall is dragged: click a storey of the building in the drawing, or pick here">Storeys</span><div class="edSeg">${Array.from({ length: n }, (_, j) => from(j)).join("")}</div></div>
        <div class="edRow edCut"><span class="nm" title="a split wall's parts are pushed in or out one by one">Split wall</span><div class="edSeg">${wall("F", "front")}${wall("B", "rear")}${wall("L", "left")}${wall("R", "right")}</div></div>
        ${sides.length ? `<div class="edIns"><div class="hd2">${E.scope != null ? `Storey ${k + 1}${k + 1 < n ? " and up" : ""}` : "Parts of a split wall"} — in from the edge, m</div>
          ${sides.map((s) => `<label data-focus="yard:${s}"><span>${SIDE_NAME[s]}</span>${fields(s)}</label>`).join("")}</div>` : ""}
        <div class="edHow">${E.scope != null
          ? `<b>Storey ${k + 1}${k + 1 < n ? " and up" : ""}</b> ${k + 1 < n ? "are" : "is"} in hand: drag one of ${k + 1 < n ? "their" : "its"} walls in, or type how far — a terrace is left below. <b>whole</b> gives the building back.`
          : `<b>Step back:</b> pick <b>2 and up</b>${n > 2 ? " or <b>" + n + "</b>" : ""} (or click that storey in the drawing), then drag one of its walls in. <b>Recess, L, U:</b> split a wall (or Shift-click it), then drag one part in.`}</div></div>`;
    } else {
      cut = `<div class="edForm off"><div class="hd">Step back · split</div><div class="edHow">${sc.r11
        ? "This building's form is its engine's own (wings, or a stacked block): it is not cut into."
        : "Not for this massing yet: step-backs and split walls work on the R1-1 / RT / RM engine's buildings. This district's engine builds its own storey bands, which the editor moves and push-pulls whole."}</div></div>`;
    }
    const active = typeof document !== "undefined" && document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.edNum : null;
    $("edVolume").innerHTML = `<div class="edGauges">${fsr ? gaugeRow("FSR", fsr) : ""}${cover ? gaugeRow("Coverage", cover) : ""}${height ? gaugeRow("Height", height) : ""}</div>
      <div class="edNums">
        <div>Floor area <b>${st.gfa_m2 == null ? "—" : Math.round(st.gfa_m2).toLocaleString()} m²</b></div>
        <div>${fsr ? "" : `FSR <b>${st.fsr_achieved == null ? "—" : st.fsr_achieved}</b> · `}${cover ? "" : `cover <b>${pct(st.coverage_used)}</b>`}</div>
      </div>
      <div class="edSizes">
        <label title="type a width: the right wall moves"><span>Width</span><input type="number" step="0.1" min="0" data-ed-num="w" value="${m(pl.rect.w)}"><i>m</i></label>
        <label title="type a depth: the rear wall moves"><span>Depth</span><input type="number" step="0.1" min="0" data-ed-num="d" value="${m(pl.rect.d)}"><i>m</i></label>
        <div class="edSt" data-focus="height"><span>Storeys</span>${floors ? `<button type="button" data-ed="fl:-1" title="one storey fewer">−</button>` : ""}<b>${body.storeys}</b>${floors
          ? `<button type="button" data-ed="fl:1" title="one storey more">+</button>` : ""}<em>${m(top)} m</em></div>
      </div>
      <div class="edYards"><div class="hd">Yards <span class="dim">— to the lot line; type one to move that wall</span></div>
        ${yard("F", "front")}${yard("B", "rear")}${yard("L", "left")}${yard("R", "right")}</div>
      ${cut}
      <div class="edLine">${E.say ? `<span class="over">${hesc(E.say)}</span>`
        : "Drag a wall, the roof or a grip; double-click one to send it to its limit. <b>Alt</b> no snap · <b>Shift</b> one axis · <b>arrows</b> nudge · <b>Ctrl+Z</b> undo. The floor area and site figures are the whole massing's."}</div>`;
    if (active) { const el = $("edVolume").querySelector(`[data-ed-num="${active}"]`); if (el && el.focus) { el.focus(); if (el.select) el.select(); } }
    $("edUndo").disabled = E.at <= 0; $("edRedo").disabled = E.at >= E.hist.length - 1;
    // the legend at the foot of the view lists what this building can do
    if ($("editKey").classList) { $("editKey").classList.toggle("noCut", !carves(sc, bi)); $("editKey").classList.toggle("noFloors", !floors); }

    // 2 roof
    const pitched = ["gable", "gableY", "hip", "shed"].includes(d.roof.form);
    on("roof", d.roof.form);
    for (const b of $("edRoof").querySelectorAll("button")) b.disabled = !body.roofEditable;
    if (body.roofEditable) {
      const run = d.roof.form === "gableY" ? body.span.w / 2 : d.roof.form === "hip" ? Math.min(body.span.w, body.span.d) / 2
        : d.roof.form === "shed" ? body.span.d : body.span.d / 2;
      const pitch = pitched ? ARCH.pitchOf(body, run) : null;
      $("edPitchRow").hidden = !pitched;
      if (pitched) {
        $("edPitch").value = d.roof.pitch == null ? Math.max(ARCH.RANGE.pitch[0], Math.min(ARCH.RANGE.pitch[1], pitch)) : d.roof.pitch;
        $("edPitchVal").textContent = `${m(pitch)} : 12 · ${m(Math.atan(pitch / 12) * 180 / Math.PI)}°`;
      }
      $("edRoofNote").innerHTML = `Eave <b>${m(body.eave)} m</b> · ${body.ridge - body.eave > 0.05 ? "ridge" : "top"} <b>${m(body.ridge)} m</b>` +
        (body.limit == null ? "" : ` · height limit <b>${m(body.limit)} m</b>` + (top > body.limit + 0.005 ? ` <span class="over">▲ ${m(top - body.limit)} m over</span>` : ""));
    } else {
      $("edPitchRow").hidden = true;
      $("edRoofNote").textContent = sc.r11 ? "This building's roof is part of its form (wings or a stacked block) and stays as modelled."
        : "This massing is flat-roofed as its district's engine draws it; roof forms for it follow the typology survey.";
    }

    // 3 openings: per facade the pattern, the windows on each floor (of its longest wall), the glass
    const op = (sc.designStats || {})[bi];
    for (const f of ARCH.FACADES) {
      const w = d.windows[f.id], sized = w.pattern === "punched" || w.pattern === "ribbon", s = op && op[f.id];
      on("win:" + f.id, w.pattern);
      const slider = $("edWindows").querySelector(`[data-ed-range="wwr:${f.id}"]`);
      slider.value = w.wwr; slider.disabled = !sized; slider.closest(".sl").style.display = sized ? "" : "none";
      $("edWindows").querySelector(`[data-ed-val="wwr:${f.id}"]`).textContent = `${w.wwr}% of a bay`;
      const row = $("edWindows").querySelector(`[data-ed-count="${f.id}"]`), [less, more, auto] = row.querySelectorAll("button");
      row.style.display = w.pattern !== "none" && s && s.bays ? "" : "none";
      if (s && s.bays) {
        row.querySelector("b").textContent = s.bays;
        less.disabled = s.bays <= 1; more.disabled = s.bays >= s.max;
        auto.textContent = w.count == null ? "auto" : "↺ auto"; auto.classList.toggle("on", w.count == null); auto.disabled = w.count == null;
      }
    }
    $("edSill").value = d.windows.sill; $("edSillVal").textContent = `${m(d.windows.sill)} m`;
    on("door", d.door);
    // (a punched window and the door are moved in the drawing: said here, with the way back)
    const nMoved = Object.keys(d.windows.moves || {}).filter((key) => openingOf(sc, bi, key)).length;
    const canMove = d.door !== "none" || ARCH.FACADES.some((f) => d.windows[f.id].pattern === "punched");
    $("edOpenings").innerHTML = (op && (op.windows || op.doors)
      ? `<b>${op.windows}</b> windows${op.doors ? ` · <b>${op.doors}</b> door` : ""} · glazing: front <b>${ARCH.ratio(op.front)}%</b> · rear <b>${ARCH.ratio(op.rear)}%</b> · sides <b>${ARCH.ratio(op.sides)}%</b> of the wall`
      : "No openings yet.")
      + (canMove ? `<div class="edMove">In the drawing: <b>drag a punched window</b> on its wall — along it, or up and down within its storey (<b>Shift</b>: straight) — and the door along its wall; a double-click puts it back.${nMoved
        ? ` <button type="button" class="edUncut" data-ed="unmove" title="every moved window and the door back where the rhythm has them">↺ ${nMoved} moved: back in place</button>` : ""}</div>`
        : `<div class="edMove dim">Punched windows and the door can be dragged on their wall in the drawing; a ribbon or a glazed wall is one band, set by its sliders.</div>`);

    $("ihAddress").textContent = (S.site.parcel.address || "site").toUpperCase();
    $("ihDistrict").textContent = `${S.site.district_full} · ${sc.label}`;
    $("ihScenario").textContent = `BUILDING EDITOR · ${String(body.name || "").toUpperCase()}`;
  }

  // ---- the two kinds of change
  // the volume: one of the engine's own edits (mv / wl / fl), kept on the lot
  function step(kind, a, b) {
    if (!E) return;
    const { sc, bi } = E;
    if (kind !== "fl" && !GIZMO.allows(sc, bi, kind, a, b, lot())) {
      E.say = kind === "mv" ? "That step would take the building off the lot." : "That step would take the wall off the lot, or the building under the smallest footprint the engine builds.";
      sync(); return;
    }
    const before = JSON.stringify(shapeOf(sc)[bi]);
    editScenario(sc, bi, kind, a, b);
    E.say = JSON.stringify(shapeOf(sc)[bi]) === before ? "The engine keeps this building as it is: that step is outside what it builds." : "";
    commit();
    mapLL(sc); sync(); draw();
  }
  // the roof and the openings: fn(design); the roof goes through the engine, the openings only re-dress
  // (settled: a button — one step to undo; a slider is one step when it is let go)
  function change(fn, roof = false, settled = true) {
    if (!E) return;
    fn(E.sc.design[E.bi]);
    apply(E.sc, roof);
    if (settled) commit();
    sync(); draw();
  }
  // a facade's windows per floor: one more or fewer than it now has (whether
  // that number was set or is the automatic rhythm's), or back to automatic
  function count(facade, how) {
    if (!E) return;
    const s = ((E.sc.designStats || {})[E.bi] || {})[facade];
    change((d) => { d.windows[facade].count = how === "auto" || !s || !s.bays ? null : Math.max(1, Math.min(s.max, s.bays + (+how))); ARCH.unmoved(d, ARCH.LETTERS[facade]); });
  }
  // a typed size: the width and the depth move the right and the rear wall; a
  // yard moves the wall that faces that lot line
  function typed(key, value) {
    if (!E) return;
    // (on the 2 cm lattice the grips land on: gizmo.js — the size that is typed, so 16 is 16.00 whatever it was before)
    const { sc, bi } = E, pl = placedOf(sc)[bi], v = parseFloat(value), r2 = (x) => Math.round(x * 50) / 50, cm = (x) => Math.round(x * 100) / 100;
    if (!isFinite(v) || v < 0) { sync(); return; }
    if (key === "w") step("wl", "R", cm(r2(v) - pl.rect.w));
    else if (key === "d") step("wl", "B", cm(r2(v) - pl.rect.d));
    else if (key && key.startsWith("i:")) inset(key.split(":")[1], +key.split(":")[2] || 0, v);
    else if (key && key.startsWith("y:")) {
      // (a lot line askew to the wall: the yard does not close metre for metre, so the move is corrected twice)
      const side = key.slice(2), gap = () => { const s = yardsOf(sc, bi)[side]; return s ? r2(s.actual - v) : 0; };
      for (let i = 0, by = gap(); i < 3 && Math.abs(by) >= 0.02; i++, by = gap()) {
        const was = JSON.stringify(shapeOf(sc)[bi]);
        step("wl", side, by);
        if (JSON.stringify(shapeOf(sc)[bi]) === was) break;         // refused: the lot's edge, or the smallest footprint
      }
    }
  }
  // a typed step-back: the wall of the storey in hand (part j of a split wall) to `v` metres in from the
  // building's edge — as a drag would take it there (carve.js push: never past what leaves the storey whole,
  // never out past the storey below or the engine's own line)
  function inset(side, j, v) {
    const { sc, bi } = E;
    if (!carves(sc, bi)) return;
    const size = sizeOf(sc, bi), n = size[2], form = formOf(sc, bi), k = E.scope == null ? 0 : Math.min(E.scope, n - 1), cm = (x) => Math.round(x * 100) / 100;
    const own = baseOf(sc, bi, k, side), now = Math.max(form.ins[side][k][j] || 0, own), want = Math.max(own, cm(v));
    const from = CARVE.copy(form);
    for (let q = k; q < n; q++) from.ins[side][q][j] = Math.max(from.ins[side][q][j], own);
    const res = CARVE.push(from, ...size, { side, part: form.breaks[side].length ? j : null, from: k, by: cm(want - now), bases: basesOf(sc, bi) });
    reform(res.form);
    if (k === 0) tidy();
    const got = cm(now + res.moved);
    E.say = Math.abs(got - want) > 0.005 ? `The ${SIDE_NAME[side]} wall stands ${m(got, 2)} m in: ${want > got
      ? `no further without leaving that storey under ${CARVE.MIN_LEFT} m across` : "no further out than the storey below"}.` : "";
    commit(); sync(); draw();
  }
  // an arrow key: the building a step along whichever of its own axes runs
  // closest to that direction on the screen
  function nudge(key, by) {
    const want = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key];
    if (!E || !want) return;
    const r = placedOf(E.sc)[E.bi].rect, th = r.theta * Math.PI / 180, o = [r.origin[0], r.origin[1]];
    const on = (p) => (typeof isoScreen === "function" ? isoScreen(center0([p[0], p[1], 0])) : null);
    const s0 = on(o), sx = on([o[0] + Math.cos(th), o[1] + Math.sin(th)]), sy = on([o[0] - Math.sin(th), o[1] + Math.cos(th)]);
    const ax = s0 && sx ? [sx[0] - s0[0], sx[1] - s0[1]] : [1, 0], ay = s0 && sy ? [sy[0] - s0[0], sy[1] - s0[1]] : [0, -1];
    const along = (a) => (a[0] * want[0] + a[1] * want[1]) / (Math.hypot(a[0], a[1]) || 1);
    const dx = along(ax), dy = along(ay);
    if (Math.abs(dx) >= Math.abs(dy)) step("mv", Math.sign(dx) * by, 0); else step("mv", 0, Math.sign(dy) * by);
  }

  // ---- to the limit (a double-click on a wall, the roof or a grip): a wall as
  // far out as no check newly fails — or, where it cannot go out, back to where
  // a failing check passes; the storeys as high. Nothing here knows a rule: a
  // position is tried through the engine's own edit and judged by its own rows,
  // on the 0.1 m grid and then to the centimetre (a storey at a time).
  const failingOf = (sc) => checksOf(sc).filter((r) => r.state === "fail").map((r) => r.name);
  function toLimit(kind, side) {
    if (!E || GIZMO.isDragging()) return;
    const { sc, bi } = E, start = snapshot(sc), base = failingOf(sc), r2 = (v) => Math.round(v * 100) / 100;
    const wall = kind === "wl", unit = wall ? 0.1 : 1, cap = wall ? 900 : 12, name = wall ? `${GAUGE.SIDE_NAME[side]} wall` : "building";
    // the wall `delta` out of where it started (the storeys `delta` up): the failing rows there, or null where
    // the lot or the engine refuses it. The building is left there; what was read is kept.
    const read = new Map();
    const go = (delta) => {
      putBack(sc, start);
      if (!delta) return failingOf(sc);
      const was = shapeOf(sc)[bi];
      if (wall) { if (!GIZMO.allows(sc, bi, "wl", side, delta, lot())) return null; editScenario(sc, bi, "wl", side, delta); }
      else for (let i = 0; i < Math.abs(delta); i++) editScenario(sc, bi, "fl", Math.sign(delta));
      const now = shapeOf(sc)[bi];
      if (wall ? JSON.stringify(now) === JSON.stringify(was) : now.st !== was.st + delta) return null;
      return failingOf(sc);
    };
    const at = (delta) => { const k = r2(delta); if (!read.has(k)) read.set(k, go(k)); return read.get(k); };
    const noNew = (f) => !!f && f.every((n) => base.includes(n));
    // finer than the grid: the furthest of the four 2 cm positions short of the next grid step that still holds.
    // Each is read on its own — a row may trip on a rounding edge at one position and not the next (a partial
    // storey's depth is half the building's, rounded to the centimetre: hence 2 cm, not 1)
    const fine = (ok, from) => { for (let j = 4; j >= 1; j--) if (ok(at(from + j * 0.02))) return r2(from + j * 0.02); return from; };
    let to = 0, said = "";
    // 1  a building that fails checks: back in, a step at a time, to the first position where as many of them pass
    //    as coming in can make pass (a check that would newly fail there counts against it); it stops where all pass
    if (base.length) {
      const left = (f) => f.reduce((n, x) => n + (base.includes(x) ? 1 : 100), 0);
      let best = base.length, steps = 0;
      for (let k = 1; k <= cap; k++) {
        const f = at(-k * unit);
        if (!f) break;                           // the engine builds nothing smaller
        if (left(f) < best) { best = left(f); steps = k; if (!best) break; }
      }
      if (steps) {
        to = r2(-steps * unit);
        if (wall) to = fine((f) => left(f) <= best, to);
        const passed = base.filter((n) => !(at(to) || []).includes(n));
        said = (wall ? `The ${name} came in ${m(-to, 2)} m` : `${-to} storey${to === -1 ? "" : "s"} taken off`)
          + `: “${passed[0]}”${passed.length > 1 ? ` and ${passed.length - 1} more now pass` : " now passes"}.`;
      }
    }
    // 2  otherwise out, as far as no check newly fails (once one does, it does from there on)
    if (!to) {
      let lo = 0, hi = 1;
      while (hi <= cap && noNew(at(hi * unit))) { lo = hi; hi *= 2; }
      hi = Math.min(hi, cap + 1);
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (noNew(at(mid * unit))) lo = mid; else hi = mid; }
      const next = at((lo + 1) * unit), stop = next ? next.filter((n) => !base.includes(n))[0] : null;
      to = r2(lo * unit);
      if (wall) to = fine(noNew, to);
      if (to > 0) said = (wall ? `The ${name} went out ${m(to, 2)} m` : `${to} storey${to === 1 ? "" : "s"} added`)
        + (stop ? `: stopped by “${stop}”.` : wall ? ": stopped at the lot line." : ": the engine builds no more.");
      else said = stop ? `${wall ? "The " + name : "The building"} is at its limit: “${stop}” stops it.` : "";
    }
    go(to);
    E.say = said || (wall ? `The ${name} is at its limit.` : "The building is as high as the checks allow.");
    commit();
    mapLL(sc); retarget(); sync(); draw();
  }
  // a double-click in the drawing: on a grip, or on a wall or the roof of the building in hand. A wall or the
  // roof goes to its limit; a part of a split wall goes back flush with it; a split is taken away.
  function dbl(p) {
    if (!E || !isoDeck) return;
    const grip = isoDeck.pickObject({ x: p.x, y: p.y, radius: 8, layerIds: ["grip-handles"] });
    const h = grip && grip.object ? grip.object : (faceAt(p) || {}).object;
    if (!h) return;
    if (h.kind === "window") {                     // a moved window (or the door): back where the rhythm has it
      if (!(h.win in E.sc.design[E.bi].windows.moves)) return;
      E.say = `${h.door ? "Door" : "Window"} back in its place.`;
      change((d) => { delete d.windows.moves[h.win]; });
    }
    else if (h.kind === "wall") toLimit("wl", h.side);
    else if (h.kind === "top") toLimit("fl");
    else if (h.kind === "break") { reform(CARVE.merge(formOf(E.sc, E.bi), ...sizeOf(E.sc, E.bi), h.side, h.seg)); E.say = "Split taken away."; commit(); sync(); draw(); }
    else if (h.kind === "part") {
      const form = formOf(E.sc, E.bi), k = Math.min(h.k || 0, form.ins[h.side].length - 1), j = h.part == null ? 0 : h.part;
      reform(CARVE.push(form, ...sizeOf(E.sc, E.bi), { side: h.side, part: h.part, from: k, by: -form.ins[h.side][k][j], bases: basesOf(E.sc, E.bi) }).form);
      E.say = "Back flush with the wall below."; commit(); sync(); draw();
    }
  }
  // the wall or roof of the building in hand under a point of the canvas, as a handle (gizmo.js faceHandle):
  // with where along the wall and how high the point is (s, z) — a press splits the wall there or takes that
  // storey in hand — and, on a wall that is split or while a storey is in hand, as that part's own handle
  function faceAt(p) {
    if (!E || !isoDeck) return null;
    const hit = isoDeck.pickObject({ x: p.x, y: p.y, radius: 1, layerIds: ["iso-massing"], unproject3D: true });
    // a window that can be moved (or the door) is its own handle, before the wall it is on
    const w = hit && hit.object && hit.object.bi === E.bi ? hit.object.win : null;
    if (w) return { object: { kind: "window", win: w.key, a: w.a, u: w.u, dir: w.dir, door: hit.object.part === "door" } };
    const h = hit && hit.object && hit.object.bi === E.bi ? GIZMO.faceHandle(hit.object) : null;
    if (!h) return null;
    if (h.kind !== "wall" || !carves(E.sc, E.bi)) return { object: h };
    // Where on that face the pointer is (the view is parallel: the canvas is an affine image of the face's
    // plane), then which piece of the carved building's outline that is (carve.js locate) — so the face that is
    // grabbed is the one that moves: the return of a recess slides the split it stands at; a stepped-back
    // storey's wall, or a part of a split wall, moves by itself; only the ground storey's unsplit wall is the
    // rectangle's own (the engine's edit).
    const r = hit.object.ring, a = r[0], b = r.find((q) => Math.hypot(q[0] - a[0], q[1] - a[1]) > 0.01);
    if (!b) return { object: h };
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const scr = (s, z) => isoScreen([a[0] + u[0] * s, a[1] + u[1] * s, z]), o = scr(0, 0), eu = scr(1, 0), ez = scr(0, 1);
    const A = eu[0] - o[0], B = ez[0] - o[0], C = eu[1] - o[1], D = ez[1] - o[1], det = A * D - B * C;
    if (Math.abs(det) < 1e-3) return { object: h };
    const x = p.x - o[0], y = p.y - o[1], s = (x * D - B * y) / det, z = (A * y - x * C) / det;
    const { sc, bi } = E, pl = placedOf(sc)[bi], q = GAUGE.toLocal([a[0] + u[0] * s + S.c0[0], a[1] + u[1] * s + S.c0[1]], pl.rect);
    const uu = q[0] - pl.rect.x0, vv = q[1] - pl.rect.y0;
    h.s = h.side === "F" || h.side === "B" ? uu : vv; h.z = z;
    const [bw, bd, n] = sizeOf(sc, bi), form = formOf(sc, bi), body = bodiesOf(sc)[bi];
    const above = body.tops.findIndex((t) => z < t - 0.02), k = above < 0 ? n - 1 : above;
    const band = CARVE.bands(form, bw, bd, body.tops, body.bases).find((x) => k >= x.k0 && k <= x.k1);
    // (a storey taken in hand inside the band that was grabbed moves from there up; otherwise the band itself)
    const from = !band ? 0 : E.scope != null && E.scope > band.k0 && E.scope <= band.k1 ? E.scope : band.k0;
    const at = CARVE.locate(form, bw, bd, k, (body.bases || [])[k], h.side, uu, vv);
    if (at && at.kind === "break") return { object: { kind: "break", side: at.side, seg: at.seg } };
    const part = at ? at.part : null;
    if (from > 0 || part != null) Object.assign(h, { kind: "part", part, k: from });
    return { object: h };
  }

  function onClick(ev) {
    const b = ev.target.closest("[data-ed]");
    if (!b || b.disabled || !E) return;
    const [group, a, c] = b.dataset.ed.split(":");
    if (group === "b") { E.bi = +a; E.scope = null; E.say = ""; retarget(); sync(); draw(); }
    else if (group === "scope") { E.scope = +a > 0 ? +a : null; E.say = E.scope == null ? "" : `Storey ${E.scope + 1} and up are in hand: drag a wall to step them back.`; sync(); draw(); }
    else if (group === "split") splitWall(a);
    else if (group === "uncut") uncut();
    else if (group === "mv") step("mv", +a * STEP, +c * STEP);
    else if (group === "wl") step("wl", a, +c * STEP);
    else if (group === "fl") step("fl", +a);
    else if (group === "roof") change((d) => { d.roof = { form: a, pitch: null }; }, true);
    // (a new pattern, count or door makes new rows: the windows moved on the old ones of those walls go back)
    else if (group === "win") change((d) => { d.windows[a].pattern = c; ARCH.unmoved(d, ARCH.LETTERS[a]); });
    else if (group === "cnt") count(a, c);
    else if (group === "door") change((d) => { d.door = a; ARCH.unmoved(d, ARCH.LETTERS.front); });
    else if (group === "unmove") { E.say = "Every window is back in its place."; change((d) => { ARCH.unmoved(d); }); }
  }
  function onInput(ev) {
    const t = ev.target;
    if (!E || t.type !== "range") return;
    const v = parseFloat(t.value);
    if (t.id === "edPitch") change((d) => { d.roof.pitch = v; }, true, false);
    else if (t.id === "edSill") change((d) => { d.windows.sill = v; }, false, false);
    else if (t.dataset.edRange) change((d) => { d.windows[t.dataset.edRange.split(":")[1]].wwr = v; }, false, false);
  }
  // a number typed and entered; a slider let go (one step to undo)
  function onChange(ev) {
    const t = ev.target;
    if (!E) return;
    if (t.dataset && t.dataset.edNum) typed(t.dataset.edNum, t.value);
    else if (t.type === "range") { commit(); sync(); }
  }
  // a check, a gauge or a yard under the pointer in the panel is pointed at in the drawing
  function onOver(ev) {
    if (!E) return;
    const el = ev.target.closest ? ev.target.closest("[data-focus]") : null, key = el ? el.dataset.focus : "";
    const [kind, sides] = (key || "").split(":"), focus = kind ? { kind, sides: sides ? sides.split("") : null, key } : null;
    if ((focus && focus.key) === (E.focus && E.focus.key)) return;
    E.focus = focus;
    draw();
  }
  // this building as the engine first placed it, with its own roof and no openings
  function reset() {
    if (!E) return;
    editScenario(E.sc, 0, "reset");
    E.sc.design[E.bi] = ARCH.blank(); E.say = "";
    apply(E.sc);
    commit();
    retarget(); sync(); draw();
  }
  // The lot from straight above, the street at the foot of the view: yards and
  // sizes read true, and a wall is pushed in plan. Back to the view it was
  // called from on the second press.
  function plan(on) {
    if (!E || !S.isoView) return;
    E.plan = on == null ? !E.plan : !!on;
    if (E.plan) {
      E.axon = { rotationX: S.isoView.rotationX, rotationOrbit: S.isoView.rotationOrbit };
      S.isoView = { ...S.isoView, rotationX: 90, rotationOrbit: -placedOf(E.sc)[E.bi].rect.theta };
    } else if (E.axon) S.isoView = { ...S.isoView, ...E.axon };
    if (isoDeck) isoDeck.setProps({ viewState: S.isoView, views: isoOrbitView(S.isoView.zoom) });
    $("edPlan").classList.toggle("on", E.plan);
    draw();
  }
  // Esc: let go of a drag (the building back where the drag took it from);
  // otherwise leave — a building that was changed asks once first
  function escape() {
    if (!E) return;
    if (GIZMO.isDragging()) {
      GIZMO.cancel();
      wear(E.hist[E.at]);
      S.isoCursor = ""; E.say = "Drag let go: the building is where it was.";
      retarget(); sync(); draw();
      return;
    }
    if (!$("edType").hidden) { $("edType").hidden = true; return; }
    if (!sameSnap(snapshot(E.sc), E.opened) && !(E.armed && Date.now() - E.armed < 5000)) {
      E.armed = Date.now();
      E.say = "Esc again discards every change (Ctrl+Z takes back one step; Confirm keeps the building).";
      sync(); return;
    }
    close(false);
  }

  // ---- the page: the lot, the region the yards leave, the envelope over it,
  // and the buildings, in the drawing's style; the building in hand at full
  // strength with its grips and its yards, the others receding; over it, what
  // the checks say
  function draw() {
    if (!E) return;
    const { sc, bi } = E, AX = window.AXON, cam = labelCamera(true), light = AX.lightFor(cam), ppm = Math.pow(2, isoZoom);
    // (tint: the drawing's use-colour version, when "use colours" is on — and its key under the title)
    const drawing = AX.build(sc.faces, { light, ppm, tint: S.show.use });
    if (typeof isoUseKey === "function") isoUseKey(sc.faces);
    const mine = (f) => f.bi === bi, paper = AX.PAPER, focus = E.focus || {};
    const fade = (c) => c.map((v, i) => Math.round(v + (paper[i] - v) * PAPER_MIX));
    const tint = (c, t) => c.map((v, i) => Math.round(v + (ACCENT[i] - v) * t));
    // the wall or roof under the pointer (or in the hand) is the handle: it takes a tint
    const hot = GIZMO.hot(), isHot = (f) => {
      if (!hot || !mine(f.src)) return false;
      // (a window in hand, or under the pointer, is the handle — not the wall it is on)
      if (hot.kind === "window") return !!f.src.win && hot.key === GIZMO.keyOf({ kind: "window", win: f.src.win.key });
      if (f.src.part || (hot.kind !== "wall" && hot.kind !== "top" && hot.kind !== "part")) return false;
      const h = GIZMO.faceHandle(f);
      return !!h && h.kind === (hot.kind === "part" ? "wall" : hot.kind) && (h.side || null) === (hot.side || null);
    };
    // the storey in hand: a line round its plate at its floor (it and those above move together)
    let scoped = [];
    if (E.scope != null && carves(sc, bi)) {
      const [w, d, n] = sizeOf(sc, bi), b = bodiesOf(sc)[bi], k = Math.min(E.scope, n - 1), z = (k > 0 ? b.tops[k - 1] : 0) + 0.04;
      scoped = CARVE.wallsOf(CARVE.plateOf(formOf(sc, bi), w, d, k, (b.bases || [])[k])).map((wl) => ({ path: [wl.a, wl.b].map(([u, v]) => {
        const p = GAUGE.toWorld([placedOf(sc)[bi].rect.x0 + u + wl.n[0] * 0.05, placedOf(sc)[bi].rect.y0 + v + wl.n[1] * 0.05], placedOf(sc)[bi].rect);
        return center0([p[0], p[1], z]);
      }) }));
    }
    const faces = drawing.fills.map((f) => {
      const base = mine(f.src) ? f.color : fade(f.color);
      return { ring: f.ring.map(center0), color: isHot(f) ? tint(base, f.src.win ? 0.5 : 0.24) : focus.kind === "fsr" && !f.src.part ? tint(base, 0.1) : base,
        bi: f.src.bi, n: f.n, kind: f.kind, part: f.src.part, win: f.src.win };
    });
    const path = (l) => ({ path: l.path.map(center0), mine: l.b === bi });
    const outlines = drawing.lines.map(path), profile = AX.silhouette(drawing.lines, cam.toCam).map(path);
    const hatch = drawing.hatch.map((l) => ({ path: l.path.map(center0) })), openings = drawing.fine.map(path);
    const floors = (sc.floor_lines || []).map((l) => ({ path: l.path.map(center0) }));
    const lotRing = lot().map((p) => center0([p[0], p[1], 0.02])), lotLine = lot().map((p) => center0([p[0], p[1], 0.35]));
    const dots = AX.stipple(lot(), 0.8).map(([x, y]) => ({ p: center0([x, y, 0.03]) }));
    const regionM = regionOf(sc) || [], region = regionM.map((p) => center0([p[0], p[1], 0.04]));
    const placed = placedOf(sc), v = verdictOf(checksOf(sc)), pl = placed[bi], r = pl.rect, t = r.theta * Math.PI / 180;
    const cx = r.x0 + r.w / 2 - r.origin[0], cy = r.y0 + r.d / 2 - r.origin[1];
    const centre = center0([r.origin[0] + cx * Math.cos(t) - cy * Math.sin(t), r.origin[1] + cx * Math.sin(t) + cy * Math.cos(t), pl.top + 1.5]);
    const tag = v.fails.length ? `✗ ${v.fails[0].name}${v.fails.length > 1 ? `  +${v.fails.length - 1} more` : ""}` : v.n && !v.needs.length ? "✓ complies" : "";
    const CART = { coordinateSystem: deck.COORDINATE_SYSTEM.CARTESIAN }, ROUND = { jointRounded: true, capRounded: true, billboard: true };
    const strong = (d) => (d.mine ? AX.LINE : [...AX.LINE.slice(0, 3), 110]), key = [bi, sc.designRev, r.x0, r.y0, r.w, r.d, pl.top];
    const OVER = { parameters: { depthWriteEnabled: false, depthCompare: "always" } };

    // the envelope over the lot (the envelope toggle), as in the site's drawing
    const envs = S.show.envelope && sc.det_geometry ? (sc.det_geometry.envelopes || []).map((band) => ({ ...band, ring: band.ring.map((p) => center0([p[0], p[1], 0])) })) : [];
    // every footprint's part outside the buildable region: a yard is entered there
    const beyond = window.GAUGE && regionM.length > 2 ? placed.flatMap((p, i) => (inRegion(sc, i) ? GAUGE.outside(p.rect, regionM) : []))
      .map((ring) => ({ ring: ring.map((p) => center0([p[0], p[1], 0.05])) })) : [];
    // the yards of the building in hand: from each wall to the lot line it faces
    const yd = yardsOf(sc, bi), pointed = (side) => focus.kind === "yard" && (focus.sides || []).includes(side);
    const dims = Object.values(yd).map((s) => {
      const a = s.from, b = s.to, L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n = [-(b[1] - a[1]) / L * 0.35, (b[0] - a[0]) / L * 0.35];
      const at = (p, k = 0) => center0([p[0] + n[0] * k, p[1] + n[1] * k, DIM_Z]);
      return { dim: "y:" + s.side, side: s.side, value: s.actual, under: !s.ok, hot: pointed(s.side), pos: at([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]),
        paths: [[at(a), at(b)], [at(a, -1), at(a, 1)], [at(b, -1), at(b, 1)]],
        text: s.ok ? `${m(s.actual)} M` : `${under(s.actual, s.required).join(" / MIN ")} M` };
    }).filter((d) => d.value > 0.05);
    const dimColor = (d) => (d.under ? [...BAD, 255] : d.hot ? [...ACCENT, 255] : [...DIM, 235]);
    // the footprints, pointed at by the coverage check
    const feet = focus.kind === "coverage" ? placed.map((p) => ({ path: [...GAUGE.corners(p.rect), GAUGE.corners(p.rect)[0]].map((q) => { const w = GAUGE.toWorld(q, p.rect); return center0([w[0], w[1], 0.08]); }) })) : [];
    // the building's own sizes on its faces (the dimensions toggle), as the site's drawing letters them
    const sizes = S.show.dims && typeof dimLayers === "function" ? dimLayers((sc.dimensions || []).filter((d) => d.scope !== "envelope"), true) : [];

    isoShow([
      new deck.PolygonLayer({ id: "iso-ground", data: [{}], ...CART, pickable: true,
        getPolygon: () => [[-900, -900, -0.35], [900, -900, -0.35], [900, 900, -0.35], [-900, 900, -0.35]],
        getFillColor: [...AX.PAPER, 255], material: false, stroked: false }),
      new deck.PolygonLayer({ id: "iso-lot", data: [{ p: lotRing }], ...CART,
        getPolygon: (d) => d.p, getFillColor: [255, 255, 255, 255], stroked: false, filled: true, material: false }),
      new deck.ScatterplotLayer({ id: "iso-lot-stipple", data: dots, ...CART,
        getPosition: (d) => d.p, getRadius: 0.045, radiusUnits: "meters", radiusMinPixels: 0.4,
        getFillColor: [120, 120, 118, 150], stroked: false, updateTriggers: { getPosition: [S.site.parcel.address] } }),
      // the buildable region: where the yards let a building stand
      ...(region.length > 2 ? [new deck.PolygonLayer({ id: "iso-det-buildable-region", data: [{ p: region }], ...CART,
        getPolygon: (d) => d.p, filled: true, stroked: true, getFillColor: [120, 120, 118, 18], getLineColor: [110, 110, 108, 160],
        getLineWidth: 1, lineWidthUnits: "pixels", material: false, parameters: { depthWriteEnabled: false } })] : []),
      new deck.SolidPolygonLayer({ id: "iso-massing", data: faces, ...CART, pickable: true,
        getPolygon: (d) => d.ring, getFillColor: (d) => [...d.color, 255], material: false, filled: true, _full3d: true,
        updateTriggers: { getPolygon: key, getFillColor: key } }),
      new deck.PathLayer({ id: "iso-hatch", data: hatch, ...CART, ...ROUND,
        getPath: (d) => d.path, getColor: AX.HATCH, getWidth: 0.7, widthUnits: "pixels" }),
      new deck.PathLayer({ id: "iso-floors", data: floors, ...CART, ...ROUND,
        getPath: (d) => d.path, getColor: AX.FLOOR, getWidth: 0.7, widthUnits: "pixels" }),
      new deck.PathLayer({ id: "iso-outlines", data: outlines, ...CART, ...ROUND,
        getPath: (d) => d.path, getColor: strong, getWidth: 1.1, widthUnits: "pixels" }),
      new deck.PathLayer({ id: "iso-profile-halo", data: profile, ...CART, ...ROUND,
        getPath: (d) => d.path, getColor: [...AX.PAPER, 255], getWidth: 3.6, widthUnits: "pixels" }),
      new deck.PathLayer({ id: "iso-profile", data: profile, ...CART, ...ROUND,
        getPath: (d) => d.path, getColor: strong, getWidth: 1.7, widthUnits: "pixels" }),
      // the windows and the door: hairlines (their frames, a mullion down a wide pane)
      new deck.PathLayer({ id: "iso-openings", data: openings, ...CART, ...ROUND, getPath: (d) => d.path,
        getColor: (d) => (d.mine ? AX.OPENING_LINE : [...AX.OPENING_LINE.slice(0, 3), 90]), getWidth: 0.6, widthUnits: "pixels" }),
      new deck.PathLayer({ id: "iso-lot-line", data: [{ p: [...lotLine, lotLine[0]] }], ...CART, ...ROUND, billboard: false,
        getPath: (d) => d.p, getColor: [...INK, 230], getWidth: 1.6, widthUnits: "pixels" }),
      ...(envs.length ? [new deck.PolygonLayer({ id: "iso-det-height-envelope", data: envs, ...CART,
        getPolygon: (d) => d.ring, extruded: true, getElevation: (d) => d.height, filled: true, getFillColor: [120, 132, 160, 10],
        wireframe: false, material: false, parameters: { depthWriteEnabled: false }, updateTriggers: { getPolygon: key, getElevation: key } }),
      new deck.PathLayer({ id: "iso-det-envelope-frame", data: envelopeFrame(envs), ...CART, ...ROUND, getPath: (d) => d.path,
        getColor: focus.kind === "height" ? [...ACCENT, 255] : [84, 96, 128, 150], getWidth: focus.kind === "height" ? 1.5 : 0.8, widthUnits: "pixels",
        getDashArray: [5, 3], dashJustified: true, extensions: [new deck.PathStyleExtension({ dash: true })], ...OVER,
        updateTriggers: { getPath: key, getColor: [focus.kind], getWidth: [focus.kind] } })] : []),
      ...sizes,
      // what stands outside the buildable region: marked on the ground, and seen through the building over it
      ...(beyond.length ? [new deck.PolygonLayer({ id: "ed-beyond", data: beyond, ...CART, getPolygon: (d) => d.ring, filled: true, stroked: true,
        getFillColor: [...BAD, 40], getLineColor: [...BAD, 210], getLineWidth: 1.2, lineWidthUnits: "pixels", material: false,
        ...OVER, updateTriggers: { getPolygon: key } })] : []),
      ...(feet.length ? [new deck.PathLayer({ id: "ed-feet", data: feet, ...CART, ...ROUND, billboard: false, getPath: (d) => d.path,
        getColor: [...ACCENT, 255], getWidth: 1.8, widthUnits: "pixels", ...OVER })] : []),
      ...(scoped.length ? [new deck.PathLayer({ id: "ed-scope", data: scoped, ...CART, ...ROUND, getPath: (d) => d.path,
        getColor: [...ACCENT, 255], getWidth: 2, widthUnits: "pixels", updateTriggers: { getPath: [key, E.scope, sc.designRev] } })] : []),
      // the yards: a dimension from each wall of the building in hand to its lot line, and its figure (a click types it)
      new deck.PathLayer({ id: "ed-dim-lines", data: dims.flatMap((d) => d.paths.map((p) => ({ path: p, d }))), ...CART, ...ROUND, billboard: false,
        getPath: (x) => x.path, getColor: (x) => dimColor(x.d), getWidth: (x) => (x.d.under || x.d.hot ? 1.4 : 0.9), widthUnits: "pixels", ...OVER,
        updateTriggers: { getPath: key, getColor: [key, focus.key], getWidth: [key, focus.key] } }),
      new deck.TextLayer({ id: "ed-dims", data: dims, ...CART, pickable: true, getPosition: (d) => d.pos, getText: (d) => d.text, getSize: 11, billboard: true,
        getColor: dimColor, background: true, getBackgroundColor: [255, 255, 255, 232], backgroundPadding: [4, 2],
        fontFamily: "Inter, sans-serif", fontWeight: 600, characterSet: "auto", ...OVER,
        updateTriggers: { getPosition: key, getText: key, getColor: [key, focus.key] } }),
      // the grips of the building in hand (gizmo.js), in the drawing's own metres
      ...GIZMO.layers(false, { at: center0 }),
      ...(tag ? [new deck.TextLayer({ id: "ed-verdict", data: [{ p: centre, text: tag }], ...CART,
        getPosition: (d) => d.p, getText: (d) => d.text, getSize: 12, billboard: true, getPixelOffset: [0, -10],
        getColor: [...(v.fails.length ? BAD : GOOD), 255], background: true, getBackgroundColor: [255, 255, 255, 235], backgroundPadding: [7, 4],
        fontFamily: "Inter, sans-serif", fontWeight: 600, characterSet: "auto",
        parameters: { depthWriteEnabled: false, depthCompare: "always" }, updateTriggers: { getPosition: key, getText: [tag], getColor: [tag] } })] : []),
    ]);
  }
  // a click in the drawing: a yard's figure is typed over; another building is taken in hand
  function pick(object) {
    if (!E || GIZMO.isDragging() || !object) return;
    if (object.dim) { typeAt(object); return; }
    if (object.bi == null || object.bi === E.bi) return;
    E.bi = object.bi; E.scope = null; E.say = ""; retarget(); sync(); draw();
  }
  // the box a figure in the drawing is typed in, on that figure
  function typeAt(d) {
    const el = $("edType"), at = typeof isoScreen === "function" ? isoScreen(d.pos) : null;
    if (!el || !at) return;
    el.hidden = false;
    el.style.left = Math.round(at[0]) + "px"; el.style.top = Math.round(at[1]) + "px";
    el.value = m(d.value); el.dataset.key = d.dim;
    el.focus(); el.select();
  }

  // (the grips' pointer — a wall, the roof or a grip takes the drag before the
  // camera does — and the hover cursor are the drawing's own, shared with the
  // open site's isometric view: app.js onIsoHover and the #iso pointer handlers)

  $("editPanel").addEventListener("click", onClick);
  $("editPanel").addEventListener("input", onInput);
  $("editPanel").addEventListener("change", onChange);
  $("editPanel").addEventListener("mouseover", onOver);
  $("editPanel").addEventListener("mouseleave", () => { if (E && E.focus) { E.focus = null; draw(); } });
  $("edType").addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") { const el = ev.target; el.hidden = true; typed(el.dataset.key, el.value); }
  });
  $("edType").addEventListener("blur", (ev) => { ev.target.hidden = true; });
  $("edConfirm").onclick = () => close(true);
  $("edCancel").onclick = () => close(false);
  $("edClose").onclick = () => close(false);
  $("edReset").onclick = reset;
  $("edUndo").onclick = () => travel(-1);
  $("edRedo").onclick = () => travel(1);
  $("edPlan").onclick = () => plan();
  $("edVerdict").onclick = () => $("edChecksSec").scrollIntoView({ block: "start", behavior: "smooth" });
  $("btnEditBuilding").onclick = () => open(S.bsel);
  document.addEventListener("keydown", (ev) => {
    if (!E) return;
    const t = ev.target || {}, typing = t.tagName === "TEXTAREA" || (t.tagName === "INPUT" && t.type !== "range");
    if (ev.key === "Escape" && !typing) { ev.stopPropagation(); escape(); return; }
    if (typing) return;
    const mod = ev.ctrlKey || ev.metaKey, k = String(ev.key || "").toLowerCase();
    if (mod && k === "z") { ev.preventDefault(); travel(ev.shiftKey ? 1 : -1); }
    else if (mod && k === "y") { ev.preventDefault(); travel(1); }
    else if (/^arrow/.test(k) && !mod) { ev.preventDefault(); nudge(ev.key, ev.shiftKey ? LEAP : STEP); }
  }, true);

  return { open, close, draw, pick, dbl, faceAt, restore, bodiesOf, checksOf, verdictOf, shapeOf, putBack, toLimit, typed, travel, commit,
    active: () => !!E, building: () => (E ? E.bi : null) };
})();
