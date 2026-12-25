/* Massing Atlas adapter (window.ATLAS): a massing for districts that have no
   deterministic engine, from apps/massing-atlas (its DOM-free engine
   model/massing.js and data model/atlas-data.json, served as they are by
   server.py at /atlas/...). Used only when deterministicEngine(code) is null
   and the Atlas has exactly that district code (not CD-1); app.js decides.

   The Atlas runs on a rectangular lot {w, d} in a plan frame (x along the
   frontage from the left property line, y from the front property line).
   Here that frame is the lot's front-edge frame (lotframe.js), w the frontage
   and d the depth that gives the real lot area (area / frontage, never more
   than the real depth), so the FSR checks read against the real lot. What the
   Atlas cannot see — whether the lot fits its rectangle — is one more check:
   every mass inside the real lot outline. When that rectangle puts the
   default massing across the outline (a lot narrowing to the rear, a corner
   cut), the Atlas runs on the largest rectangle inside the lot instead. A lot
   the edge classifier leaves unread (curved or bent front, through lot,
   concave or many-sided outline) gets LOTFRAME.fallbackFrame — a frame facing
   the street side, no edge classes — and that same inside rectangle. Both are
   reported in the panel's lot-reading strip. The map supplies the Atlas context
   (lane, R district across the left side, north edge, corner); each stays
   overridable in the panel.

   Buildings: the Atlas emits one volume per storey band; volumes stacked on
   each other (or sharing a generator group) are one building, carrying a
   building index bi. edit() moves a building, push-pulls a wall (every band
   of the building moves that side together, keeping their setbacks) or adds
   / removes a storey, then MASSING.recheck re-runs the Atlas's own checks —
   FSR, height, storeys, coverage, yards, envelope — on the edited volumes. A
   generator's extra checks (separation, building depth, ...) are not
   re-measured after an edit and say so.

   Drawn as basic massing in one colour, the district family's (palette.js):
   the volumes, their roofs and their floor lines, nothing else.

   Status: UNREVIEWED. The Atlas is a research prototype — one arrangement
   inside the outright envelope; floor-area exclusions, Section 10, guidelines
   and design review are not modelled — not a reviewed rulepack. Every result
   carries that status, and the panel and plan tooltips show it.

   Classic script; relies on MASSING, MASSING_ATLAS_DATA, LOTFRAME, GEO and
   LABELS. */

window.ATLAS = (() => {
  const M = window.MASSING, DATA = window.MASSING_ATLAS_DATA;
  if (!M || !DATA) return { supports: () => false, edit: (sc) => sc, adoptEdits: () => false, placed: () => null };
  const BY_CODE = new Map(DATA.districts.map((P) => [P.code, P]));
  const UNKNOWN = "unknown";
  const MIN_W = 3.4, MIN_D = 4.2;                       // smallest plate an edit may leave (as R11.edit)
  const COMMON = new Set(["Floor space ratio", "Building height", "Storeys", "Site coverage",
    "Inside required yards", "Height envelope / upper setbacks"]);
  const FIT = "Inside the real lot outline";
  const USE = { res: [226, 198, 156], res2: [214, 188, 150], townhouse: [222, 186, 142],
    retail: [228, 168, 135], office: [170, 190, 214], industrial: [176, 186, 160],
    podium: [212, 186, 156], tower: [186, 198, 214], deck: [214, 214, 214] };
  const USE_NAME = { res: "dwelling", res2: "dwelling (rear)", townhouse: "townhouse", retail: "retail",
    office: "office", industrial: "industrial", podium: "podium", tower: "tower", deck: "deck" };
  // the Atlas's word for a volume -> the isometric drawing's use colours (axon.js USE).
  // "podium" and "tower" name a form, not a use: in the Atlas's high-rise apartment
  // districts (typology "tower": R5, RM-3) they are the apartment building, a dwelling;
  // under an official development plan (typology "odp") the Atlas names no use, so
  // they carry none — nor does a "deck".
  const DRAW_USE = { res: "dwelling", res2: "dwelling", townhouse: "dwelling", townhouse2: "dwelling",
    retail: "nondwelling", office: "nondwelling", industrial: "industrial" };
  const drawUse = (P, v) => DRAW_USE[v.use]
    || ((v.use === "podium" || v.use === "tower") && P.typology === "tower" ? "dwelling" : undefined);
  const shade = (color, f) => color.map((v) => Math.max(0, Math.min(255, Math.round(v * f))));
  const wallFactor = (a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    return 0.78 + 0.2 * (0.5 + 0.5 * ((dy / L) * 0.35 + (-dx / L) * -0.94));
  };
  const r2 = (v) => Math.round(v * 100) / 100;
  const clone = (v) => JSON.parse(JSON.stringify(v));

  const supports = (code) => { const P = BY_CODE.get(code); return !!P && code !== "CD-1" && P.typology !== "cd"; };
  // on the map (palette.js loaded) one colour, the district family's; the use palette otherwise
  const colorOf = (code, use) => (window.PALETTE ? PALETTE.base(code) : USE[use] || [214, 200, 178]);
  const statusFor = (code) => ({ level: "unreviewed", label: "unreviewed", district: code,
    source: "Massing Atlas",
    detail: `${code} has no reviewed rulepack. This massing comes from the Massing Atlas research prototype: one arrangement inside the outright envelope, fitted to this lot; floor-area exclusions, Section 10, guidelines and design review are not modelled. Not a permitting basis.` });

  // ---- the Atlas context from the map (each overridable in the panel). A
  // lot read by the fallback frame has pseudo roles and no edge classes.
  function mapContext(lot) {
    const { roles, frame } = lot;
    const rear = roles.rear, left = roles.left, right = roles.right;
    const across = (i) => (i == null || lot.adj[i] !== "neighbour" ? null : LOTFRAME.edgeDistrict(lot, i));
    const isR = (code) => typeof code === "string" && /^R/.test(code);
    const leftCode = across(left), rightCode = across(right);
    // the side of the Atlas rectangle that FACES north (its RM-4 plane acts on
    // that property line): world north (0, 1) in frame coordinates is
    // (ux[1], inward[1]); an insideFit frame keeps the same axes
    const nx = frame.ux[1], ny = frame.inward[1];
    // which side the flanking street is on (the Atlas puts its corner yard on x = w)
    const fl = lot.classes ? lot.classes.indexOf("side_flanking") : -1;
    const flankSide = fl >= 0 ? (frame.toLocal(LOTFRAME.edgeMid(lot.pts, fl))[0] <= frame.frontage / 2 ? "left" : "right")
      : (lot.flankSide || null);
    return {
      lane: rear == null ? UNKNOWN : lot.adj[rear] === "lane" ? true : lot.adj[rear] === "neighbour" ? false : UNKNOWN,
      adjR_side: leftCode == null || leftCode === UNKNOWN ? (left == null || lot.adj[left] !== "neighbour" ? false : UNKNOWN) : isR(leftCode),
      adjR_kind: isR(leftCode) && /^RM/.test(leftCode) ? "RM" : "R",
      adjR_right: rightCode == null || rightCode === UNKNOWN ? (right == null || lot.adj[right] !== "neighbour" ? false : UNKNOWN) : isR(rightCode),
      adjR_right_kind: isR(rightCode) && /^RM/.test(rightCode) ? "RM" : "R",
      corner: lot.classes ? lot.classes.includes("side_flanking") : !!lot.corner,
      flankSide,
      north: Math.abs(ny) >= Math.abs(nx) ? (ny > 0 ? "rear" : "front") : (nx > 0 ? "right" : "left"),
      northDiagonal: Math.abs(Math.abs(nx) - Math.abs(ny)) < 0.17,       // within ~7° of a diagonal (√2·sin 7°)
      tenure: "rental",
    };
  }

  // The Atlas generators model a one-sided rule on a fixed side of their
  // rectangle: the R3 corner (lowrise) exterior side yard at x = w, the
  // R-adjacent side yard of C-1 / C-2 / C-2A / I-2 at x = 0. When the real
  // flanking street is on the left, or the R district only across the right,
  // the Atlas runs as if mirrored and its result is reflected in x, so the
  // rule lands on the real side (mirrorRes). The frame itself never flips.
  const ADJ_R_GENERATORS = new Set(["c1", "c2", "c2a", "industrial"]);
  // why to mirror: "corner" (R3 corner yard to the left), "adjR" (R district
  // only across the right), or null
  function mirrorFor(P, mc, variant) {
    const g = variant.ctx.mode === "basic" ? null : P.generator;
    if (g === "lowrise") return mc.corner === true && mc.flankSide === "left" ? "corner" : null;
    if (ADJ_R_GENERATORS.has(g)) return mc.adjR_side !== true && mc.adjR_right === true ? "adjR" : null;
    return null;
  }
  function mirrorRes(res, w, why) {
    const fx = (o) => {
      if (o && o.x0 != null && o.x1 != null) { const a = r2(w - o.x1); o.x1 = r2(w - o.x0); o.x0 = a; }
      return o;
    };
    res.volumes.forEach(fx);
    (res.marks || []).forEach(fx);
    for (const e of res.envelope || []) for (const l of e.levels || []) fx(l.rect);
    if (res.limits && res.limits.base) res.limits.base = fx({ ...res.limits.base });
    if (res.limits && res.limits.constraints) res.limits.constraints = res.limits.constraints.map((c) =>
      ({ ...c, line: c.line === "left" ? "right" : c.line === "right" ? "left" : c.line }));
    for (const p of res.params || []) if (typeof p.value === "string") p.value = p.value.replace("(left side adjoins", "(right side adjoins");
    res.mirrored = why;
    return res;
  }

  function applyOverrides(mc, declared) {
    for (const [k, v] of Object.entries(declared || {})) if (k in mc && v !== "auto" && v !== undefined) mc[k] = v;
  }

  // the MASSING.run context: unknowns resolve to the Atlas's own defaults and
  // are reported; a mirrored run swaps the sides the Atlas sees (mirrorFor)
  function runContext(mc, w, d, variant, mirror) {
    const swap = (s) => (mirror ? ({ left: "right", right: "left" }[s] || s) : s);
    return Object.assign({
      lot: { w, d },
      lane: mc.lane === UNKNOWN ? true : !!mc.lane,
      adjR: mirror && mc.adjR_right === true && mc.adjR_side !== true ? { side: true, kind: mc.adjR_right_kind }
        : mc.adjR_side === true ? { side: true, kind: mc.adjR_kind } : {},
      corner: !!mc.corner, north: swap(mc.north), tenure: mc.tenure,
    }, variant.ctx);
  }

  // ---- variants offered as the panel's pathways
  function variantsFor(P) {
    const out = [{ id: "atlas-default", name: `Atlas default · ${P.typology || "massing"}`, ctx: {},
      channel: (P.fsr && P.fsr.basis) || "outright", clauses: (P.fsr && P.fsr.clause) || "" }];
    const t = P.toggles || [];
    if (t.includes("discretionary")) out.push({ id: "atlas-discretionary", name: "Atlas · with the Director's discretionary increase",
      ctx: { discretionary: true }, channel: "conditional", clauses: "" });
    if (t.includes("tenure")) out.push({ id: "atlas-strata", name: "Atlas · strata tenure", ctx: { tenure: "strata" },
      channel: (P.fsr && P.fsr.basis) || "outright", clauses: "" });
    if (P.generator) out.push({ id: "atlas-basic", name: "Atlas · basic single mass", ctx: { mode: "basic" },
      channel: (P.fsr && P.fsr.basis) || "outright", clauses: (P.fsr && P.fsr.clause) || "" });
    return out;
  }

  // ---- buildings: volumes stacked on each other, or sharing a generator group
  function groupVolumes(vols) {
    const parent = vols.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const overlap = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.01 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.01;
    for (let i = 0; i < vols.length; i++) for (let j = i + 1; j < vols.length; j++) {
      const a = vols[i], b = vols[j];
      if (a.group && b.group && a.group !== b.group) continue;
      const touch = a.z1 >= b.z0 - 0.01 && b.z1 >= a.z0 - 0.01;
      if ((a.group && a.group === b.group) || (touch && overlap(a, b))) parent[find(i)] = find(j);
    }
    const byRoot = new Map();
    vols.forEach((v, i) => { const r = find(i); if (!byRoot.has(r)) byRoot.set(r, []); byRoot.get(r).push(v); });
    return [...byRoot.values()].sort((a, b) => Math.min(...a.map((v) => v.y0)) - Math.min(...b.map((v) => v.y0)));
  }

  const topOf = (v) => (v.roof ? v.roof.ridge : v.z1);
  const storeysOf = (vs) => Math.max(...vs.map((v) => (v.storey || 1) + (v.floors ? v.floors.length : 0) + (v.attic ? 1 : 0)));
  function nameOf(vs, i, n) {
    const g = vs.find((v) => v.group);
    if (g) return g.group === "front" ? "Front building" : g.group === "rear" ? "Rear building" : g.group;
    const uses = [...new Set(vs.map((v) => v.use))];
    if (uses.includes("tower")) return "Podium + tower";
    return n > 1 ? `Building ${i + 1}` : "Principal building";
  }

  // gizmo rect of a building: its plan bbox in the front frame, placed in
  // world metres the way R11's rects are (rotated by theta about origin)
  function placedOf(st) {
    const { frame } = st, theta = Math.atan2(frame.ux[1], frame.ux[0]) * 180 / Math.PI;
    return st.groups.map((vs, i) => {
      const x0 = Math.min(...vs.map((v) => v.x0)), x1 = Math.max(...vs.map((v) => v.x1));
      const y0 = Math.min(...vs.map((v) => v.y0)), y1 = Math.max(...vs.map((v) => v.y1));
      return { name: nameOf(vs, i, st.groups.length), storeys: storeysOf(vs), top: Math.max(...vs.map(topOf)),
        rect: { x0: frame.origin[0] + x0, y0: frame.origin[1] + y0, w: x1 - x0, d: y1 - y0, theta, origin: frame.origin } };
    });
  }

  // ---- geometry: volume rectangles in the front frame -> world faces
  function facesOf(st) {
    const { frame } = st, faces = [], lines = [];
    st.groups.forEach((vs, bi) => {
      for (const v of vs) {
        const color = colorOf(st.P.code, v.use), use = drawUse(st.P, v);
        const ring = [[v.x0, v.y0], [v.x1, v.y0], [v.x1, v.y1], [v.x0, v.y1]].map(frame.toWorld);
        const eave = v.z1, roof = v.roof;
        // walls; under a gable the two end walls rise to the ridge as a gable triangle
        for (let i = 0; i < 4; i++) {
          const a = ring[i], b = ring[(i + 1) % 4];
          faces.push({ ring: [[a[0], a[1], v.z0], [b[0], b[1], v.z0], [b[0], b[1], eave], [a[0], a[1], eave]],
            color: shade(color, wallFactor(a, b)), bi, use });
        }
        if (roof && roof.type === "gable") {
          // ridge along x (axis "x": across the frontage) or y (along the depth)
          const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
          const [A, B, C, D] = ring;                     // A front-left, B front-right, C rear-right, D rear-left
          const along = roof.axis === "y";
          const r0 = along ? mid(A, B) : mid(A, D), r1 = along ? mid(D, C) : mid(B, C);
          const z = roof.ridge, rc = shade(color, 0.9);
          if (along) {
            faces.push({ ring: [[A[0], A[1], eave], [r0[0], r0[1], z], [r1[0], r1[1], z], [D[0], D[1], eave]], color: rc, bi, use });
            faces.push({ ring: [[B[0], B[1], eave], [C[0], C[1], eave], [r1[0], r1[1], z], [r0[0], r0[1], z]], color: shade(rc, 1.06), bi, use });
            faces.push({ ring: [[A[0], A[1], eave], [B[0], B[1], eave], [r0[0], r0[1], z]], color: shade(color, wallFactor(A, B)), bi, use });
            faces.push({ ring: [[C[0], C[1], eave], [D[0], D[1], eave], [r1[0], r1[1], z]], color: shade(color, wallFactor(C, D)), bi, use });
          } else {
            faces.push({ ring: [[A[0], A[1], eave], [B[0], B[1], eave], [r1[0], r1[1], z], [r0[0], r0[1], z]], color: rc, bi, use });
            faces.push({ ring: [[D[0], D[1], eave], [r0[0], r0[1], z], [r1[0], r1[1], z], [C[0], C[1], eave]], color: shade(rc, 1.06), bi, use });
            faces.push({ ring: [[D[0], D[1], eave], [A[0], A[1], eave], [r0[0], r0[1], z]], color: shade(color, wallFactor(D, A)), bi, use });
            faces.push({ ring: [[B[0], B[1], eave], [C[0], C[1], eave], [r1[0], r1[1], z]], color: shade(color, wallFactor(B, C)), bi, use });
          }
        } else {
          faces.push({ ring: ring.map((p) => [p[0], p[1], eave]), color: shade(color, 1.08), bi, use });
        }
        for (const z of v.floors || [])
          if (z > v.z0 + 0.01 && z < eave - 0.01) lines.push({ path: [...ring, ring[0]].map((p) => [p[0], p[1], z]), color: shade(color, 0.58) });
      }
    });
    return { faces, lines };
  }

  // the yard rectangle and the envelope levels, in world metres (site mode draws them)
  function envelopeOf(st) {
    const env = (st.res.envelope || [])[0];
    if (!env || !env.levels || !env.levels.length) return null;
    const ringOf = (r) => [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]].map(st.frame.toWorld);
    return { region: ringOf(env.levels[0].rect),
      envelopes: env.levels.slice(1).map((l) => ({ ring: ringOf(l.rect), height: l.z, color: [44, 78, 158] })) };
  }

  // every mass inside the real lot outline (the Atlas sees only its rectangle)
  function fitRow(st) {
    const pts = st.frame.localPts, tol = 0.05;
    const inside = (p) => GEO.pip(p, pts) || pts.some((a, i) => GEO.distPtSeg(p, a, pts[(i + 1) % pts.length]) <= tol);
    let out = 0;
    for (const v of st.res.volumes) for (const p of [[v.x0, v.y0], [v.x1, v.y0], [v.x1, v.y1], [v.x0, v.y1]]) if (!inside(p)) out++;
    return { clause: "", name: FIT, measured: out ? `${out} plan corner(s) outside the lot` : "every mass inside",
      status: out ? "fail" : "pass", branch: `Atlas lot ${r2(st.w)} × ${r2(st.d)} m, ${st.fitLabel}` };
  }

  // A generator that records no yard limit (so the Atlas checks no yards) still
  // drew its yard envelope: every building that the generator placed inside it
  // must stay inside it.
  const yardRect = (res) => ((res.envelope || [])[0] && res.envelope[0].levels[0] ? res.envelope[0].levels[0].rect : null);
  const within = (vs, r) => vs.filter((v) => v.use !== "deck")
    .every((v) => v.x0 >= r.x0 - 0.01 && v.x1 <= r.x1 + 0.01 && v.y0 >= r.y0 - 0.01 && v.y1 <= r.y1 + 0.01);
  function envelopeRow(st) {
    const r = yardRect(st.res0);
    const tracked = st.groups.filter((vs) => vs.some((v) => v.inEnv));
    if (!r || (st.res.limits && st.res.limits.base) || !tracked.length) return [];
    const out = tracked.filter((vs) => !within(vs, r)).length;
    return [{ clause: "", name: `Inside the Atlas yard envelope${(st.res0.envelope[0].label || "").replace(/^Yard envelope/, "")}`,
      measured: out ? `${out} building(s) outside` : "yes", status: out ? "fail" : "pass",
      branch: "the generator's own yard rectangle; this generator records no yards check" }];
  }

  // checks -> panel rows; after an edit the generator's own extra checks are kept as generated
  function rowsOf(st) {
    const live = st.res.checks.map((c) => ({ clause: c.clause || "", name: c.label,
      measured: `${c.measured} / ${c.limit}`, status: c.ok ? "pass" : "fail", branch: "" }));
    const extras = st.edited ? st.extras.map((c) => ({ ...c, status: "data-needed",
      branch: "generator check as generated — not re-measured after the edit" })) : [];
    return [...live, ...extras, ...envelopeRow(st), fitRow(st)];
  }

  // (re)derive everything the map and the panel read from the scenario's state
  function refresh(sc) {
    const st = sc.atlas;
    const g = facesOf(st), rows = rowsOf(st), m = st.res.metrics || {};
    st.placed = placedOf(st);
    sc.faces = g.faces; sc.floor_lines = g.lines; sc.faces_ll = null;
    sc.det_geometry = envelopeOf(st);
    sc.stats = { gfa_m2: m.gfa || 0, fsr_achieved: m.fsr || 0, height_m: m.height || 0,
      coverage_used: m.coverage || 0, units_est: null };
    const stack = st.groups.map((vs, i) => ({
      label: `${st.placed[i].name} · ${[...new Set(vs.map((v) => USE_NAME[v.use] || v.use))].join(" + ")} · ${st.placed[i].storeys} st · ${r2(st.placed[i].rect.w)} × ${r2(st.placed[i].rect.d)} m`,
      color: colorOf(st.P.code, vs[0].use), height: r2(st.placed[i].top) }));
    sc.volumes = stack.map((s) => ({ use: s.label, color: s.color, height: s.height }));
    sc.det = { engine: "atlas", rows, stack,
      dataNeeded: rows.filter((r) => r.status === "data-needed").length,
      fails: rows.filter((r) => r.status === "fail").length };
    // dimensions (labels.js): the frontage (or the fitted width) in the
    // street; each building's width, depth and height on its own top volume;
    // the envelope's steps and its cap on their top faces along the front edge
    const hRow = st.res.checks.find((c) => c.label === "Building height");
    sc.dimensions = [LABELS.frontageDim(st.frame, { width: st.w, word: st.fitLabel === FRONTAGE ? "frontage" : "wide", suffix: "Atlas" })];
    st.groups.forEach((vs, i) => {
      const top = vs.reduce((t, v) => (topOf(v) > topOf(t) ? v : t), vs[0]), pl = st.placed[i];
      const B = { ring: [[top.x0, top.y0], [top.x1, top.y0], [top.x1, top.y1], [top.x0, top.y1]].map(st.frame.toWorld),
        z0: top.z0, z1: top.z1, roof: top.roof ? { type: "gable", axis: top.roof.axis, ridge: top.roof.ridge } : { type: "flat" } };
      sc.dimensions.push(...LABELS.buildingDims(B, { name: pl.name, width: r2(pl.rect.w), depth: r2(pl.rect.d),
        height: r2(pl.top), clause: hRow && hRow.clause }));
    });
    (sc.det_geometry ? sc.det_geometry.envelopes : []).forEach((band, i, all) => {
      const cap = i === all.length - 1;
      sc.dimensions.push({ label: `${r2(band.height)} m ${cap ? "height limit" : "envelope step"}${hRow && hRow.clause && cap ? " · §" + hRow.clause : ""}`,
        text: `${r2(band.height)} M ${cap ? "HEIGHT LIMIT" : "ENVELOPE STEP"}`, scope: "envelope",
        place: LABELS.alongEdge(band.ring, 0, band.height, false, { gap: 0.3 }) });
    });
    return sc;
  }

  function scenarioFor(P, variant, mc, fit) {
    const { w, d } = fit;
    const mirror = mirrorFor(P, mc, variant);
    const res = M.run(clone(P), runContext(mc, w, d, variant, mirror));
    if (!res.volumes.length) return { err: res.notes[0] || "no massing for this lot" };
    if (mirror) mirrorRes(res, w, mirror);        // before groups, yard flags and res0: edits, recheck and reset stay mirrored
    const st = { P, variant, frame: fit.frame, w, d, fitLabel: fit.label, res, edited: false,
      extras: res.checks.filter((c) => !COMMON.has(c.label)).map((c) => ({ clause: c.clause || "", name: c.label,
        measured: `${c.measured} / ${c.limit}`, status: c.ok ? "pass" : "fail", branch: "" })) };
    st.groups = groupVolumes(st.res.volumes);
    const yr = yardRect(res);                 // flag the buildings placed inside the yard envelope
    if (yr) for (const vs of st.groups) if (within(vs, yr)) vs.forEach((v) => { v.inEnv = true; });
    st.res0 = clone(res);
    const sc = { id: variant.id, label: variant.name,
      tagline: `Massing Atlas · ${res.generator}${variant.clauses ? " · §" + variant.clauses : ""} · unreviewed`,
      compliance: null, atlas: st };
    return refresh(sc);
  }

  // ---- edits (the gizmo and the panel's Adjust buttons)
  function edit(sc, bi, kind, a, b) {
    const st = sc && sc.atlas;
    if (!st) return sc;
    if (kind === "reset") {
      st.res = clone(st.res0); st.groups = groupVolumes(st.res.volumes); st.edited = false;
      return refresh(sc);
    }
    const vs = st.groups[bi];
    if (!vs) return sc;
    if (kind === "mv") for (const v of vs) { v.x0 = r2(v.x0 + a); v.x1 = r2(v.x1 + a); v.y0 = r2(v.y0 + b); v.y1 = r2(v.y1 + b); }
    if (kind === "wl") {
      const k = { F: ["y0", -1], B: ["y1", 1], L: ["x0", -1], R: ["x1", 1] }[a];
      if (!k) return sc;
      const next = vs.map((v) => ({ ...v, [k[0]]: r2(v[k[0]] + k[1] * b) }));
      if (next.some((v) => v.x1 - v.x0 < MIN_W || v.y1 - v.y0 < MIN_D)) return sc;
      vs.forEach((v, i) => { v[k[0]] = next[i][k[0]]; });
    }
    if (kind === "fl") {
      const top = vs.reduce((t, v) => (topOf(v) > topOf(t) ? v : t), vs[0]);
      const fl = top.floors || [];
      const ftf = fl.length ? top.z1 - fl[fl.length - 1] : top.z1 - top.z0;
      if (a > 0) {
        if (top.roof) { top.roof.eave += ftf; top.roof.ridge += ftf; }
        fl.push(top.z1); top.floors = fl; top.z1 = r2(top.z1 + ftf);
      } else if (fl.length) {
        top.z1 = fl.pop();
        if (top.roof) { top.roof.eave -= ftf; top.roof.ridge -= ftf; }
      } else if (vs.length > 1) {
        st.res.volumes.splice(st.res.volumes.indexOf(top), 1); vs.splice(vs.indexOf(top), 1);
      } else return sc;
    }
    M.recheck(st.res, st.P);
    st.edited = true;
    return refresh(sc);
  }
  const placed = (sc) => (sc && sc.atlas ? sc.atlas.placed : null);
  // a plan model edited on the map before its lot was inspected: the panel's
  // freshly built scenario takes over those edits
  function adoptEdits(to, from) {
    if (!to?.atlas || !from?.atlas || !from.atlas.edited || to.atlas.edited || to.id !== from.id) return false;
    // only between the same frame and run: plan mode and the panel read the
    // lot from different data, and edits made in another frame would land
    // shifted or turned
    const a = to.atlas, b = from.atlas, near = (p, q, t) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= t;
    if (a.fitLabel !== b.fitLabel || Math.abs(a.w - b.w) > 0.05 || Math.abs(a.d - b.d) > 0.05
        || !near(a.frame.ux, b.frame.ux, 1e-3) || !near(a.frame.origin, b.frame.origin, 0.05)
        || JSON.stringify(a.res0.ctx) !== JSON.stringify(b.res0.ctx) || (a.res0.mirrored || null) !== (b.res0.mirrored || null)) return false;
    to.atlas.res = clone(from.atlas.res); to.atlas.groups = groupVolumes(to.atlas.res.volumes); to.atlas.edited = true;
    refresh(to);
    return true;
  }

  // ---- where the Atlas rectangle sits in the lot. Normally the front-edge
  // frame's frontage by the depth that gives the real lot area; when that
  // rectangle puts the default massing across the real outline, or the edge
  // classifier left the lot unread (LOTFRAME.fallbackFrame), the largest
  // rectangle inside the lot instead. Either is reported in mapNotes.
  const FRONTAGE = "in the lot's front-edge frame";
  function frontageFit(lot) {
    const w = lot.frame.frontage, d = Math.min(lot.frame.depth, lot.area / w);
    return { frame: lot.frame, w, d, label: FRONTAGE,
      how: `the front-edge frame's frontage, and the depth that gives the real lot area (${r2(lot.area)} m²)` };
  }
  function insideFit(pts, frame, area, label) {
    const rect = LOTFRAME.largestRect(frame.localPts);
    if (!rect) return null;
    const w = rect.x1 - rect.x0, d = rect.y1 - rect.y0;
    return { frame: LOTFRAME.makeFrame(pts, frame.toWorld([rect.x0, rect.y0]), frame.ux, w), w, d, label,
      how: `the largest rectangle inside the lot (${r2(w * d)} m², ${Math.round(100 * w * d / area)} % of the lot's ` +
        `${r2(area)} m²); FSR, coverage and yards are measured on that rectangle` };
  }
  // geo7's novelty signals, shortened for the note
  function unreadWhy(novelty) {
    const text = (novelty || []).map((s) => s.t || s).join(" ");
    const why = [[/polyline|Two street edges/, "front not one straight street edge"], [/Concave/, "concave outline"],
      [/vertices after/, "many-sided outline"], [/No street edge/, "no street edge"],
      [/Adjacency unresolved/, "edges facing no mapped parcel, lane or street"],
      [/simplification withheld/, "outline not simplifiable"], [/degenerate/, "degenerate front edge"]]
      .filter(([re]) => re.test(text)).map(([, s]) => s);
    return why.length ? why.join(", ") : "outside the compiled cases";
  }

  function runAll(P, mc, fit) {
    const flat = [], pathways = [];
    for (const variant of variantsFor(P)) {
      const sc = scenarioFor(P, variant, mc, fit);
      const entry = { id: variant.id, name: variant.name, cat: "Massing Atlas (unreviewed)", channel: variant.channel,
        clauses: variant.clauses, regime: "Massing Atlas research prototype", status: variant.channel,
        fails: [], unknowns: [], scenIdx: [], dataNeeded: 0 };
      if (sc.err) entry.nofit = [sc.err];
      else { entry.dataNeeded = sc.det.dataNeeded; entry.scenIdx.push(flat.length); flat.push(sc); }
      pathways.push(entry);
    }
    return { flat, pathways };
  }
  const crossesOutline = (run) => {
    const sc = run.flat.find((s) => s.id === "atlas-default");
    return !sc || sc.det.rows.some((r) => r.name === FIT && r.status === "fail");
  };

  // ---- the engine contract (as c2a.js / c2.js / i2.js)
  async function enhance(site, proj, declared, ctx) {
    const code = site.district, P = BY_CODE.get(code);
    if (!P || !supports(code)) return { classified: false, novelty: [`${code} is not in the Massing Atlas`] };
    const lot = await LOTFRAME.prepare(site, proj, ctx);
    const notes = [];
    let reading = lot, fit;
    if (lot.classified) fit = frontageFit(lot);
    else {
      const fb = lot.reading && LOTFRAME.fallbackFrame(lot.reading);
      fit = fb && insideFit(lot.reading.pts, fb.frame, lot.reading.area, "in a fallback frame facing the street");
      if (!fit) return { classified: false, novelty: lot.novelty || [] };
      reading = { ...lot.reading, roles: fb.roles, corner: fb.corner, flankSide: fb.flankSide, frame: fb.frame };
      notes.push(`Edges not classified (${unreadWhy(lot.novelty)}); the Atlas massing faces ${fb.how} ` +
        `and sits in ${fit.how}.`);
    }
    const mc = mapContext(reading);
    applyOverrides(mc, declared);
    let run = runAll(P, mc, fit);
    if (lot.classified && crossesOutline(run)) {
      const inside = insideFit(lot.pts, lot.frame, lot.area, "inside the lot, in its front-edge frame");
      const rerun = inside && runAll(P, mc, inside);
      if (rerun && !crossesOutline(rerun)) {
        notes.push(`The ${r2(fit.w)} × ${r2(fit.d)} m Atlas rectangle put the massing across the lot outline; ` +
          `it sits in ${inside.how}.`);
        run = rerun; fit = inside;
      }
    }
    const { flat, pathways } = run;
    const first = flat[0] && flat[0].atlas.res;
    const mirrored = (first && first.mirrored) || null;          // "corner" | "adjR" | null
    // only RM-4's generator applies a north rule (its north envelope)
    const northRule = !!(first && ((first.limits && first.limits.constraints) || []).some((c) => c.label === "north envelope"));
    const signals = [
      { level: "ok", text: `Atlas lot ${r2(fit.w)} × ${r2(fit.d)} m: ${fit.how}.` },
      ...(mc.lane === UNKNOWN ? [{ level: "warn", text: "Rear lane undetermined from the map; the Atlas default (a lane) is used." }] : []),
      ...(mc.adjR_side === UNKNOWN ? [{ level: "warn", text: "Zoning across the left side undetermined; the Atlas default (no R district) is used — declare it below." }] : []),
      ...(ADJ_R_GENERATORS.has(P.generator) && mc.adjR_right === UNKNOWN
        ? [{ level: "warn", text: "Zoning across the right side undetermined; the Atlas default (no R district) is used — declare it below." }] : []),
      // (only the generators that model an R-adjacent side yard care)
      ...(!ADJ_R_GENERATORS.has(P.generator) || mc.adjR_right !== true ? []
        : mirrored === "adjR" ? [{ level: "ok", text: "The R district is across the right side: the Atlas massing is mirrored so its R-adjacent side yard lands there (its generators model it on the left)." }]
        : mc.adjR_side === true ? [{ level: "warn", text: "Both sides adjoin an R district; the Atlas generators model the R-adjacent side yard on the left side only." }] : []),
      ...(mirrored === "corner"
        ? [{ level: "ok", text: "The flanking street is on the left: the Atlas massing is mirrored so its corner (exterior) side yard faces it." }] : []),
      ...(P.generator === "lowrise" && mc.corner === true && mc.flankSide !== "left" && mc.flankSide !== "right"
        ? [{ level: "warn", text: "Corner site, but the map did not read which side the flanking street is on; the Atlas puts the exterior side yard on the right — declare the flanking side below." }] : []),
      ...(mc.northDiagonal && northRule ? [{ level: "warn", text: `The lot sits near a diagonal to north: two property lines face north-east and north-west; the Atlas applies its north rule to the ${mc.north} one — declare another below.` }] : []),
      ...((first && first.notes) || []).map((t) => ({ level: "warn", text: t })),
    ];
    const register = first ? [
      ...first.params.map((p) => ({ clause: p.clause || "", text: `${p.label}: ${p.value}`, tag: p.assume ? "ASSUMPTION" : "VALUE" })),
      ...first.assumptions.map((a) => ({ clause: "", text: `${a.text}: ${a.value}`, tag: "ASSUMPTION" })),
    ] : [];
    const decl = [
      { key: "lane", label: "Rear lane", clause: "", kind: "bool", value: mc.lane },
      { key: "adjR_side", label: "Left side adjoins an R district (no lane)", clause: "", kind: "bool", value: mc.adjR_side },
      { key: "adjR_right", label: "Right side adjoins an R district (no lane)", clause: "", kind: "bool", value: mc.adjR_right },
      { key: "corner", label: "Corner site", clause: "", kind: "bool", value: mc.corner },
      ...(P.generator === "lowrise" ? [{ key: "flankSide", label: "Flanking street side", clause: "", kind: "enum",
        options: [["left", "left"], ["right", "right"]], value: mc.flankSide }] : []),
      { key: "north", label: "North property line", clause: "", kind: "enum",
        options: [["front", "front"], ["rear", "rear"], ["left", "left"], ["right", "right"]], value: mc.north },
    ];
    return {
      classified: true, parcel: { label: site.parcel.address || "site", pts: fit.frame.localPts, attrs: { area: reading.area } },
      context: mc, scenarios: flat, pathways,
      schedLabel: `${code} · ${P.edition || ""} schedule · Massing Atlas · unreviewed`,
      status: statusFor(code), signals, notes: [], edgeClasses: lot.classified ? lot.classes : null,
      mapNotes: [...(reading.notes || []), ...notes], declarations: decl,
      advisories: register, registerTitle: "Values and assumptions used by the Atlas",
      defaultOnly: ["atlas-default"],
    };
  }

  // ---- the Atlas standing in for a district engine (app.js
  // atlasFallbackReason): on a lot that engine could not read, or — in the C-2
  // family — left without a massing that passes its own checks. Relabelled so
  // the panel banner, the pathway list, the scenario chips and the plan
  // tooltips all say whose massing it is and why.
  function asFallback(ar, engineId, reason, rr) {
    const code = ar.status.district, engine = `${code} ${engineId === "r11" ? "rulepack" : "engine"}`;
    const stopped = ((rr && rr.novelty) || []).map((s) => s.t || s);
    // what the engine found ineligible, so the reason travels with the massing
    const ineligible = [...new Set(((rr && rr.pathways) || []).flatMap((p) => p.fails || []))].slice(0, 4);
    stopped.push(...ineligible);
    return { ...ar, fallbackOf: engineId, canJit: !!(rr && rr.canJit),
      status: { level: "unreviewed", label: "Atlas fallback · unreviewed", district: code, source: "Massing Atlas",
        detail: `The ${engine} ${reason}. This massing is the Massing Atlas research prototype's instead — not the ` +
          `${engine}'s: one arrangement inside the outright envelope, fitted to this lot; floor-area exclusions, ` +
          "Section 10, guidelines and design review are not modelled. Not a permitting basis." },
      schedLabel: `${code} · Massing Atlas fallback for the ${engine} · unreviewed`,
      pathways: ar.pathways.map((p) => ({ ...p, cat: `Massing Atlas fallback (unreviewed — not the ${engine})` })),
      scenarios: ar.scenarios.map((sc) => Object.assign(sc, { tagline: sc.tagline.replace(/^Massing Atlas/, "Massing Atlas fallback") })),
      signals: [...stopped.map((t) => ({ level: "warn", text: `Why the ${engine} stopped: ${t}` })), ...ar.signals],
    };
  }

  // the district schedule's official PDF, as the Atlas records it (clause links
  // of a district with no page index open it)
  const scheduleUrl = (code) => { const P = BY_CODE.get(code); return P && P.scheduleUrl || null; };

  return { supports, enhance, asFallback, edit, placed, adoptEdits, scheduleUrl, status: statusFor, MIN_W, MIN_D };
})();

if (typeof module !== "undefined") module.exports = window.ATLAS;
