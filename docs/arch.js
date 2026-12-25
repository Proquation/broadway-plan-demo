/* Building design (window.ARCH) — the architectural layer the building editor
   (editor.js) puts on a scenario's massing, per building: a roof form, windows
   by facade, an entrance.

   Not a second engine. Moving and resizing a building is the engine's own
   edit (the editor's gumball: gizmo.js), and its clause checks answer for
   that. What is here only reshapes the roof over the massing's own eave and
   dresses the walls the engine drew; the editor holds the designed ridge to
   the district's height limit and checks no roof-form or glazing rule. The
   options are a basic vocabulary, to be replaced by the Vancouver typology
   survey.

   Two parts:
   - roofFor(): the roof the massing draws for a designed building (r11.js
     asks it while it builds the faces and the labels, so both follow);
   - dress(): windows and a door on the walls of any engine's faces (found
     by geometry: vertical rectangles, sorted to front / rear / sides by the
     building's own frame), each where its facade's rhythm puts it — or where
     the editor moved it on its wall (windows.moves). attach() makes a
     scenario's `faces` answer with the design applied, so the map, the
     drawing, the shadow and the exports all see the same building.

   Classic script, no dependencies. */

window.ARCH = (() => {
  const ROOFS = [{ id: "model", name: "As modelled" }, { id: "flat", name: "Flat" }, { id: "gable", name: "Gable" },
    { id: "gableY", name: "Front gable" }, { id: "hip", name: "Hip" }, { id: "shed", name: "Shed" }];
  const PATTERNS = [{ id: "none", name: "None" }, { id: "punched", name: "Punched" }, { id: "ribbon", name: "Ribbon" }, { id: "glazed", name: "Glazed" }];
  const FACADES = [{ id: "front", name: "Front" }, { id: "rear", name: "Rear" }, { id: "sides", name: "Sides" }];
  const DOORS = [{ id: "none", name: "None" }, { id: "left", name: "Left" }, { id: "centre", name: "Centre" }, { id: "right", name: "Right" }];
  // slider ranges: [min, max, step]
  const RANGE = { pitch: [2, 12, 0.5], wwr: [5, 60, 5], bay: [2, 5, 0.2], sill: [0.3, 1.2, 0.1] };
  const DEFAULT_PITCH = 6;                       // rise in 12, where the massing has no pitch of its own
  const OFF = 0.06;                              // an opening sits this far off its wall: clear of the wall's own hatch
  const GLASS = [92, 110, 132], DOOR = [78, 66, 56];
  const DOOR_W = 1.0, DOOR_H = 2.1, MARGIN = 0.45, MULLION = 0.1;
  // a facade's windows per floor: `count` on its longest wall (null: one to a
  // bay of `bay` metres — the automatic rhythm); never more than fit at MIN_BAY
  const MIN_BAY = 0.9, COUNT = [1, 60];
  // A punched window (or the door) can be moved on its wall by the building
  // editor: windows.moves[key] = [along, up] in metres. `along` runs along the
  // building's own axis — across the frontage for the street and rear walls,
  // front to back for the side walls — so a move means the same whichever way
  // its wall was drawn; `up` is within the storey. The key names the side of
  // the building (F B L R), the storey, and the window's place in that storey's
  // row counted along that axis: "F1.2" (the door: "F0.d"). A moved opening
  // stays EDGE off the wall's ends, GAP off its neighbours, and inside its
  // storey (MIN_SILL above the floor, HEAD under the next).
  const MOVE = { along: [-60, 60], up: [-4, 4] }, MOVE_KEY = /^[FBLR]\d{1,2}\.(\d{1,3}|d)$/;
  const EDGE = 0.15, GAP = 0.1, MIN_SILL = 0.1, HEAD = 0.15;
  const r2 = (v) => Math.round(v * 100) / 100;

  const blank = () => ({ roof: { form: "model", pitch: null },
    windows: { front: { pattern: "none", wwr: 25, count: null }, rear: { pattern: "none", wwr: 20, count: null },
      sides: { pattern: "none", wwr: 10, count: null }, bay: 3, sill: 0.9, moves: {} },
    door: "none" });
  const clamp = (v, [lo, hi], fallback) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : fallback);
  const oneOf = (list, id, fallback) => (list.some((x) => x.id === id) ? id : fallback);
  // a complete design from whatever was stored: unknown choices fall back, numbers stay in range
  function normalize(d) {
    const b = blank(), src = d || {}, w = src.windows || {};
    const count = (v) => { const n = v == null ? null : clamp(v, COUNT, null); return n == null ? null : Math.round(n); };
    const facade = (id) => ({ pattern: oneOf(PATTERNS, (w[id] || {}).pattern, b.windows[id].pattern),
      wwr: clamp((w[id] || {}).wwr, RANGE.wwr, b.windows[id].wwr), count: count((w[id] || {}).count) });
    const roof = src.roof || {}, moves = {};
    for (const [key, v] of Object.entries(w.moves || {})) {
      if (!MOVE_KEY.test(key) || !Array.isArray(v)) continue;
      const mv = [r2(clamp(v[0], MOVE.along, 0)), r2(clamp(v[1], MOVE.up, 0))];
      if (mv[0] || mv[1]) moves[key] = mv;
    }
    return { roof: { form: oneOf(ROOFS, roof.form, "model"), pitch: roof.pitch == null ? null : clamp(roof.pitch, RANGE.pitch, null) },
      windows: { front: facade("front"), rear: facade("rear"), sides: facade("sides"), bay: clamp(w.bay, RANGE.bay, b.windows.bay),
        sill: clamp(w.sill, RANGE.sill, b.windows.sill), moves },
      door: oneOf(DOORS, src.door, "none") };
  }
  const isBlank = (d) => JSON.stringify(normalize(d)) === JSON.stringify(blank());
  const dresses = (d) => !!d && (d.door !== "none" || FACADES.some((f) => d.windows[f.id].pattern !== "none"));

  // ------------------------------------------------------------- the roof
  // spec: the massing's own roof { type: flat | gable | gableY | hip, eave,
  // ridge, ... } over a placed building pl (rect.w across the frontage,
  // rect.d front to back; pl.p3: a partial top storey, the roofed part).
  // The eave stays where the massing has it; the form, and with a pitch the
  // ridge, are the design's. A gable's ridge runs across the frontage, a
  // front gable's front to back; a shed rises from the front eave to the rear.
  function roofFor(spec, pl, roof) {
    const form = roof && roof.form;
    if (!form || form === "model" || spec.wings || (pl.stack && pl.stack.bands && pl.stack.bands.length)) return spec;
    const eave = spec.eave;
    if (form === "flat") return { ...spec, type: "flat", axis: "x", ridge: eave, designed: true };
    const w = pl.rect.w, d = pl.p3 ? pl.p3.d : pl.rect.d;
    const run = form === "gableY" ? w / 2 : form === "hip" ? Math.min(w, d) / 2 : form === "shed" ? d : d / 2;
    const own = spec.ridge - spec.eave;            // the massing's own rise, kept when the design names no pitch
    const rise = roof.pitch ? run * roof.pitch / 12 : own > 0.3 ? own : run * DEFAULT_PITCH / 12;
    return { ...spec, type: form, axis: form === "gableY" ? "y" : "x", ridge: Math.round((eave + rise) * 100) / 100, run, designed: true };
  }
  // rise in 12 of a roof spec (roofFor's, or the massing's with its run)
  const pitchOf = (spec, run) => (run > 0 ? Math.round((spec.ridge - spec.eave) / run * 12 * 10) / 10 : 0);

  // ------------------------------------------------------------- the walls
  // a face that is an upright rectangle: its lower-left corner seen from
  // outside (a), the unit vector along it (u), its length, its heights and
  // its outward unit normal (away from the building's centre c)
  function wallOf(f, c) {
    const r = f.ring;
    if (!r || r.length !== 4) return null;
    const zs = r.map((p) => p[2] || 0), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const low = r.filter((p) => Math.abs((p[2] || 0) - z0) < 0.01), high = r.filter((p) => Math.abs((p[2] || 0) - z1) < 0.01);
    if (low.length !== 2 || high.length !== 2 || z1 - z0 < 0.5) return null;
    const upright = (p) => high.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.01);
    if (!low.every(upright)) return null;
    let [a, b] = low;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.5) return null;
    let u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n = [u[1], -u[0]];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    // (a face that says which way it faces is believed — a carved building's notch, r11.js; otherwise away from the centre)
    if (f.n ? n[0] * f.n[0] + n[1] * f.n[1] < 0 : n[0] * (mid[0] - c[0]) + n[1] * (mid[1] - c[1]) < 0) n = [-n[0], -n[1]];
    // from outside (looking along -n) the wall runs left to right along u
    if (u[0] * -n[1] + u[1] * n[0] < 0) { [a, b] = [b, a]; u = [-u[0], -u[1]]; }
    return { a, u, n, L, z0, z1 };
  }
  // front / rear / sides of a wall by its normal in the building's frame
  // (theta degrees: local x across the frontage, local y from the front to the rear)
  function facadeOf(n, theta) {
    const t = theta * Math.PI / 180, y = -n[0] * Math.sin(t) + n[1] * Math.cos(t);
    return y < -0.7 ? "front" : y > 0.7 ? "rear" : "sides";
  }
  // the side of the building a wall stands on (F the street wall, B the rear, L, R), that side's own axis in
  // the drawing — across the frontage for F and B, front to back for L and R — and which way a metre along
  // that axis runs along the wall as it was found (dir): a move is kept along the axis (windows.moves)
  function sideOf(wall, theta) {
    const t = theta * Math.PI / 180, ex = [Math.cos(t), Math.sin(t)], ey = [-Math.sin(t), Math.cos(t)];
    const lx = wall.n[0] * ex[0] + wall.n[1] * ex[1], ly = wall.n[0] * ey[0] + wall.n[1] * ey[1];
    const letter = ly < -0.7 ? "F" : ly > 0.7 ? "B" : lx < -0.7 ? "L" : lx > 0.7 ? "R" : null;
    if (!letter) return null;
    const axis = letter === "F" || letter === "B" ? ex : ey;
    return { letter, axis, dir: wall.u[0] * axis[0] + wall.u[1] * axis[1] < 0 ? -1 : 1 };
  }
  // the bays of a wall of length L at a bay of `bay` metres (none on a wall too short for one)
  const baysOf = (L, bay) => (L - 2 * MARGIN < 0.9 ? 0 : Math.max(1, Math.floor((L - 2 * MARGIN) / bay + 1e-6)));
  // the windows a storey of that wall carries: one to a bay — a glazed wall's
  // narrow panes only once their number is set (fixed), else about 1.5 m each
  const perFloor = (L, win, bay, fixed) => (L - 2 * MARGIN < 0.9 ? 0
    : win.pattern === "glazed" && !fixed ? Math.max(1, Math.round((L - 2 * MARGIN) / 1.5)) : baysOf(L, bay));
  // the openings of one storey of a wall of length L: [{ s, w, zb, h, part }]
  // (s along the wall, zb above the floor). door: "left" | "centre" | "right" | null;
  // fixed: the bay comes from the facade's window count
  function rowOf(L, fh, win, bay, sill, door, fixed = false) {
    const usable = L - 2 * MARGIN, out = [];
    if (usable < 0.9) return out;
    const bays = baysOf(L, bay), bayW = usable / bays;
    const doorBay = !door ? -1 : door === "left" ? 0 : door === "right" ? bays - 1 : Math.floor(bays / 2);
    if (doorBay >= 0) out.push({ s: MARGIN + (doorBay + 0.5) * bayW - DOOR_W / 2, w: DOOR_W, zb: 0, h: Math.min(DOOR_H, fh - 0.2), part: "door" });
    const clear = (s, w) => doorBay < 0 || s + w <= MARGIN + doorBay * bayW + 0.05 || s >= MARGIN + (doorBay + 1) * bayW - 0.05;
    if (win.pattern === "punched") {
      const h = Math.max(0.6, Math.min(2.1, fh - sill - 0.45));
      const w = Math.max(0.5, Math.min(bayW - 0.4, win.wwr / 100 * bayW * fh / h));
      for (let i = 0; i < bays; i++) if (i !== doorBay) out.push({ s: MARGIN + (i + 0.5) * bayW - w / 2, w, zb: sill, h, part: "glass" });
    } else if (win.pattern === "ribbon") {        // one band, its panes a bay wide
      const h = Math.max(0.5, Math.min(fh - sill - 0.3, win.wwr / 100 * fh * L / usable));
      for (let i = 0; i < bays; i++) {
        const s = MARGIN + i * bayW + (i ? MULLION / 2 : 0), w = bayW - (i ? MULLION / 2 : 0) - (i < bays - 1 ? MULLION / 2 : 0);
        if (clear(s, w)) out.push({ s, w, zb: sill, h, part: "glass" });
      }
    } else if (win.pattern === "glazed") {        // floor to head, in narrow panes
      const panes = perFloor(L, win, bay, fixed), pw = usable / panes;
      for (let i = 0; i < panes; i++) {
        const s = MARGIN + i * pw + MULLION / 2, w = pw - MULLION;
        if (clear(s, w)) out.push({ s, w, zb: 0.12, h: Math.max(0.8, fh - 0.5), part: "glass" });
      }
    }
    return out;
  }

  // faces: [{ ring, color, bi }]; bodies: per building { theta, levels: [floor
  // heights], fh }; designs: per building, normalized. Returns the faces with
  // the openings added (the engine's own faces are passed through as they
  // are), and per designed building the glazing it ends up with:
  // stats[bi] = { front | rear | sides: { wall, glass, bays, max }, windows, doors }
  // (bays: the windows a floor of that facade's longest wall carries; max: the most that fit).
  function dress(faces, bodies, designs) {
    const centre = new Map();
    for (const f of faces) {
      if (!designs[f.bi] || !bodies[f.bi]) continue;
      const c = centre.get(f.bi) || { x: 0, y: 0, n: 0 };
      for (const p of f.ring) { c.x += p[0]; c.y += p[1]; c.n++; }
      centre.set(f.bi, c);
    }
    const walls = faces.map((f) => {
      const c = centre.get(f.bi);
      const wall = designs[f.bi] && bodies[f.bi] && c ? wallOf(f, [c.x / c.n, c.y / c.n]) : null;
      return wall ? { ...wall, side: facadeOf(wall.n, bodies[f.bi].theta), at: sideOf(wall, bodies[f.bi].theta) } : null;
    });
    // the longest wall of each facade of each building: a window count is the
    // number on that wall, and sets the bay every wall of the facade is cut to
    const longest = {};
    walls.forEach((wall, i) => { if (wall && !(longest[faces[i].bi + wall.side] >= wall.L)) longest[faces[i].bi + wall.side] = wall.L; });
    const rhythm = (bi, side) => {
      const d = designs[bi], n = d.windows[side].count, usable = longest[bi + side] - 2 * MARGIN;
      return n && usable >= 0.9 ? { bay: Math.max(MIN_BAY, usable / n), fixed: true } : { bay: d.windows.bay, fixed: false };
    };
    const out = [], stats = {};
    // 1  every storey's row of openings on every wall, where the rhythm puts them
    const rows = new Map();                                   // face index -> [{ k, zf, wall, bi, fh, movable, items }]
    faces.forEach((f, i) => {
      const d = designs[f.bi], body = bodies[f.bi], wall = walls[i];
      if (!wall) return;
      const side = wall.side, { bay, fixed } = rhythm(f.bi, side);
      const st = stats[f.bi] || (stats[f.bi] = { front: { wall: 0, glass: 0, bays: 0, max: 0 }, rear: { wall: 0, glass: 0, bays: 0, max: 0 },
        sides: { wall: 0, glass: 0, bays: 0, max: 0 }, windows: 0, doors: 0 });
      st[side].wall += wall.L * (wall.z1 - wall.z0);
      const win = d.windows[side];
      if (wall.L === longest[f.bi + side]) {
        st[side].bays = perFloor(wall.L, win, bay, fixed);
        st[side].max = baysOf(wall.L, MIN_BAY);
      }
      body.levels.forEach((zf, k) => {
        if (zf < wall.z0 - 0.05) return;                      // this storey starts below the wall (the plinth, a step-back)
        // one entrance: on the ground storey of the first front wall long enough for it
        const door = side === "front" && k === 0 && d.door !== "none" && !st.doors && wall.L >= DOOR_W + 2 * MARGIN ? d.door : null;
        const items = rowOf(wall.L, body.fh, win, bay, d.windows.sill, door, fixed)
          .filter((o) => zf + o.zb + o.h <= wall.z1 + 0.02);  // (one that would run past the top of the wall is left out)
        for (const o of items) { if (o.part === "door") st.doors++; else { st.windows++; st[side].glass += o.w * o.h; } }
        if (!items.length) return;
        if (!rows.has(i)) rows.set(i, []);
        // (a ribbon's or a glazed wall's panes are one band: nothing on such a row is moved by itself)
        rows.get(i).push({ k, zf, wall, bi: f.bi, fh: body.fh, movable: !!wall.at && (win.pattern === "punched" || win.pattern === "none"), items });
      });
    });
    // 2  the name of each opening that can be moved: its side of the building, its storey, and its place in
    //    that storey's row counted along the side's own axis (whichever walls of that side carry the row)
    const places = new Map();
    for (const list of rows.values()) for (const row of list) {
      if (!row.movable) continue;
      const { letter, axis } = row.wall.at, { a, u } = row.wall;
      for (const o of row.items) {
        if (o.part === "door") { o.key = `${letter}${row.k}.d`; continue; }
        const mid = o.s + o.w / 2, group = `${row.bi}|${letter}${row.k}.`;
        if (!places.has(group)) places.set(group, []);
        places.get(group).push({ o, at: (a[0] + u[0] * mid) * axis[0] + (a[1] + u[1] * mid) * axis[1], name: `${letter}${row.k}.` });
      }
    }
    for (const list of places.values()) list.sort((p, q) => p.at - q.at).forEach((x, j) => { x.o.key = x.name + j; });
    // 3  the moves — on the wall, in the storey, and off each other. A row nothing was moved on is its rhythm, untouched.
    for (const list of rows.values()) for (const row of list) {
      const moves = (designs[row.bi].windows || {}).moves || {}, L = row.wall.L, dir = row.wall.at ? row.wall.at.dir : 1;
      let moved = false;
      for (const o of row.items) {
        const mv = o.key ? moves[o.key] : null;
        o.s0 = o.s; o.zb0 = o.zb; o.moved = !!mv;
        if (!mv) continue;
        o.s += dir * mv[0];
        if (o.part !== "door") o.zb += mv[1];
        moved = true;
      }
      if (!moved) continue;
      // only what was moved gives way: it stops at the wall's ends and at its neighbours (in the row's own
      // order), which stay where they are — left to right, then back, so two moved towards each other settle
      const order = row.items.slice().sort((p, q) => p.s0 - q.s0);
      order.forEach((o, j) => {
        if (o.moved) o.s = Math.max(j ? order[j - 1].s + order[j - 1].w + GAP : EDGE, Math.min(L - o.w - EDGE, o.s));
      });
      for (let j = order.length - 1; j >= 0; j--) {
        const o = order[j];
        if (o.moved) o.s = Math.min(o.s, (j + 1 < order.length ? order[j + 1].s - GAP : L - EDGE) - o.w);
      }
      for (const o of order) if (o.moved && o.part !== "door") o.zb = Math.max(MIN_SILL, Math.min(Math.min(row.fh - HEAD, row.wall.z1 - row.zf) - o.h, o.zb));
    }
    // each wall, then its openings (the engine's own faces are passed through as they are)
    faces.forEach((f, i) => {
      out.push(f);
      for (const row of rows.get(i) || []) {
        const wall = row.wall, at = (s, z) => [wall.a[0] + wall.u[0] * s + wall.n[0] * OFF, wall.a[1] + wall.u[1] * s + wall.n[1] * OFF, z];
        for (const o of row.items) {
          const z0 = row.zf + o.zb, z1 = z0 + o.h;
          const face = { ring: [at(o.s, z0), at(o.s + o.w, z0), at(o.s + o.w, z1), at(o.s, z1)], color: o.part === "door" ? DOOR : GLASS, bi: f.bi, part: o.part };
          // what the editor takes it in hand by: its name, its wall's line, and the move it now has (as the wall let it be)
          if (o.key) face.win = { key: o.key, a: wall.a, u: wall.u, dir: wall.at.dir, move: [r2(wall.at.dir * (o.s - o.s0)), r2(o.zb - o.zb0)] };
          out.push(face);
        }
      }
    });
    return { faces: out, stats };
  }
  // glazing as a share of the wall, in percent
  const ratio = (s) => (s && s.wall > 0 ? Math.round(100 * s.glass / s.wall) : 0);

  // ------------------------------------------------------------- on a scenario
  // sc.design: { [bi]: design }; sc.designRev: bumped whenever it changes.
  // bodiesOf(sc): the buildings' frames and floor levels (the engine's, kept
  // current by the caller's function). After attach(), sc.faces is the
  // engine's faces dressed by the designs — the same array until either changes.
  function attach(sc, bodiesOf) {
    const have = Object.getOwnPropertyDescriptor(sc, "faces");
    if (have && have.get) { sc._bodiesOf = bodiesOf; return sc; }
    let raw = sc.faces, kept = null;
    sc._bodiesOf = bodiesOf;
    const dressed = () => {
      const designs = sc.design || {}, active = Object.keys(designs).filter((bi) => dresses(designs[bi]));
      if (!active.length || !raw) return { faces: raw, stats: {} };
      if (!kept || kept.raw !== raw || kept.rev !== sc.designRev) {
        const use = {};
        for (const bi of active) use[bi] = designs[bi];
        kept = { raw, rev: sc.designRev, ...dress(raw, sc._bodiesOf(sc) || {}, use) };
      }
      return kept;
    };
    Object.defineProperty(sc, "faces", { configurable: true, enumerable: true, get: () => dressed().faces, set: (v) => { raw = v; } });
    Object.defineProperty(sc, "designStats", { configurable: true, enumerable: false, get: () => dressed().stats });
    return sc;
  }

  // the sides of the building a facade's choices are for (front -> F, rear -> B, sides -> L and R)
  const LETTERS = { front: ["F"], rear: ["B"], sides: ["L", "R"] };
  // a design without the moves of those sides' openings (all of them with no sides given): what a new pattern,
  // a new count or a new door asks — the row they were moved on is no longer that row
  function unmoved(d, letters) {
    const moves = {};
    if (letters) for (const [key, mv] of Object.entries((d.windows || {}).moves || {})) if (!letters.includes(key[0])) moves[key] = mv;
    d.windows.moves = moves;
    return d;
  }

  return { ROOFS, PATTERNS, FACADES, DOORS, RANGE, DEFAULT_PITCH, OFF, GLASS, DOOR, EDGE, GAP, LETTERS,
    blank, normalize, isBlank, dresses, roofFor, pitchOf, wallOf, facadeOf, sideOf, baysOf, rowOf, dress, ratio, unmoved, attach };
})();

if (typeof module !== "undefined") module.exports = window.ARCH;
