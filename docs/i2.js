/* I-2 deterministic engine adapter (never wired before 2026-10-27).

   The I-2 core (vendor/i2-core.js, made by vendor_engines.py from
   districts/i-2/model) routes a lot by its Map 1 sub-area to the section 3.1
   or 3.2 regime and builds a massing from a proposal: floor-to-floor heights
   and a plate width x depth, placed at the left side yard and the front yard
   in the front-edge frame, with the regime's height bands. Uses (114 in the
   matrix) do not change the massing, so the map's "pathways" are the
   workbench's massing presets (base and discretionary density modes); the
   use matrix is summarised as a signal.

   The proposal plate is this adapter's choice: the largest plate the base
   yards leave — lot width less the left and right yards the core resolves,
   lot depth less the front yard it resolves and the regime's base rear yard
   (rear_yard_depth in the IR), clamped to the section 3.2 width/depth caps
   when routed there. The core then places the bands and adjudicates every
   yard, height and floor-profile row. The floor-area ledger is not run: it
   needs the use allocation, which the map cannot know, so the massing GFA is
   never presented as FSR-checked.

   Status (districts/catalog.json): PROTOTYPE. The panel and plan tooltips
   say so. One building per scenario (bi 0), moved and push-pulled with the
   gizmo (plate.js; see replated). */

window.I2 = (() => {
  const E = window.I2_ENGINE;
  if (!E) return { supports: () => false };
  const C = E.CORE, D = E.DATA, IR = C.IR;
  const DISTRICT = D.meta.district;                     // "I-2"
  const STATUS = { level: "prototype", label: "prototype", district: DISTRICT,
    detail: "I-2 is a prototype: workbench built from the reviewed rulepack, not yet map-reviewed. Parcel context and proposal facts stay declarations. Not a permitting basis." };
  const UNKNOWN = "unknown";
  const BAND_COLOR = { base: [176, 186, 160], middle: [160, 174, 150], upper: [146, 162, 140] };
  // on the map (palette.js loaded) one colour, the district family's; the band palette otherwise
  const bandColor = (s) => (window.PALETTE ? PALETTE.base(DISTRICT) : BAND_COLOR[s.id] || BAND_COLOR.base);
  const shade = (color, f) => color.map((v) => Math.max(0, Math.min(255, Math.round(v * f))));
  const wallFactor = (a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    return 0.78 + 0.2 * (0.5 + 0.5 * ((dy / L) * 0.35 + (-dx / L) * -0.94));
  };
  const supports = (code) => code === DISTRICT;
  const known = (v) => C.known(v);
  const minPlate = D.model_config.minimum_viable_plate_dimension_m.value;

  // authoritative edge class from a zoning code (the IR's enum; non-R otherwise)
  function districtClass(code) {
    if (!known(code)) return UNKNOWN;
    const c = String(code).toUpperCase();
    if (/^R1-/.test(c)) return "R1";
    if (/^RT-/.test(c)) return "RT";
    if (/^RA-/.test(c)) return "RA";
    if (/^RM-/.test(c)) return "RM";
    return /^R/.test(c) ? "other-R" : "non-R";
  }

  function parcelFor(lot) {
    const { roles, classes, frame } = lot;
    const sides = [roles.left, roles.right];
    const edge = (i, fn) => i == null ? UNKNOWN : fn(i);
    const flank = classes.indexOf("side_flanking");
    const context = {
      subarea: UNKNOWN,                                   // Map 1 is not digitized
      side_edge_indices: [0, 1],
      edge_adjacent_district: sides.map((i) => edge(i, (k) => lot.adj[k] === "street" ? null : LOTFRAME.edgeDistrict(lot, k))),
      edge_adjacent_district_class: sides.map((i) => edge(i, (k) => lot.adj[k] === "street" ? "none"
        : districtClass(LOTFRAME.edgeDistrict(lot, k)))),
      lane_intervenes: sides.map((i) => edge(i, (k) => LOTFRAME.laneIntervenes(lot, k))),
      rear_abuts_lane: roles.rear == null ? UNKNOWN : lot.adj[roles.rear] === "lane" ? true
        : lot.adj[roles.rear] === "neighbour" ? false : UNKNOWN,
      rear_property_line_to_lane_ultimate_centreline_m: UNKNOWN,
      is_corner: flank >= 0,
      exterior_side_edge: flank < 0 ? null : flank === roles.left ? 0 : flank === roles.right ? 1 : UNKNOWN,
      grade_property_line_plane: UNKNOWN,
    };
    return { pts: frame.localPts,
      attrs: { frontage: C.R(frame.frontage), depth: C.R(frame.depth), area: C.R(lot.area, 1) }, context };
  }

  function applyOverrides(P, declared) {
    for (const [path, value] of Object.entries(declared || {})) {
      if (value === "auto" || value === undefined) continue;
      if (path.startsWith("edge.")) {
        const [, i, key] = path.split(".");
        if (Array.isArray(P.context[key])) P.context[key][+i] = value;
      } else P.context[path] = value;
    }
  }

  // the largest plate the base yards leave (see the header)
  function fitPlate(P, preset) {
    const probe = C.buildMassing(P, { floor_heights_m: preset.floor_heights_m, plate_width_m: 1, plate_depth_m: 1 });
    const base = probe.slices[0];
    if (!base) return { err: "no storeys in this preset" };
    const rearRule = IR.regimes[probe.regime].form_rules.find((r) => r.metric === "rear_yard_depth" && known(r.value));
    let width = P.attrs.frontage - base.left_resolution.required - base.right_resolution.required;
    let depth = P.attrs.depth - base.y0 - rearRule.value;
    if (probe.regime === "s32") {
      width = Math.min(width, C.regimeRule("s32", "s32-building-width").value);
      depth = Math.min(depth, C.regimeRule("s32", "s32-building-depth").value);
    }
    if (!(width >= minPlate && depth >= minPlate))
      return { err: `the base yards leave ${C.R(width, 1)} × ${C.R(depth, 1)} m — below the ${minPlate} m viable plate` };
    // unrounded, so every yard lands exactly on the requirement the core resolved:
    // rounding up shaves a yard, rounding down leaves a sliver "provided" side yard
    return { width, depth };
  }

  function floorsOf(preset) {
    let h = 0;
    return preset.floor_heights_m.map((f) => { const b = h; h += f; return { bottom: b, top: h }; });
  }

  function facesFor(m, frame, floors) {
    const faces = [], floorLines = [];
    for (const s of m.slices) {
      const ring = [[s.x0, s.y0], [s.x1, s.y0], [s.x1, s.y1], [s.x0, s.y1]].map(frame.toWorld);
      const color = bandColor(s);
      // (use: the uses the matrix permits do not change the massing, so every band is the
      // district's own — industrial; for the isometric drawing's use colours, axon.js USE)
      const use = "industrial";
      for (let i = 0; i < 4; i++) {
        const a = ring[i], c = ring[(i + 1) % 4];
        faces.push({ ring: [[a[0], a[1], s.bottom], [c[0], c[1], s.bottom], [c[0], c[1], s.top], [a[0], a[1], s.top]],
          color: shade(color, wallFactor(a, c)), bi: 0, use });
      }
      faces.push({ ring: ring.map((p) => [p[0], p[1], s.top]), color: shade(color, 1.08), bi: 0, use });
      for (const f of floors) if (f.top > s.bottom + 1e-6 && f.top < s.top - 1e-6)
        floorLines.push({ path: [...ring, ring[0]].map((p) => [p[0], p[1], f.top]), color: shade(color, 0.58) });
    }
    return { faces, floorLines };
  }

  // gizmo / Adjust edits (plate.js PLATE.bands): the plate size is the
  // core's own proposal input, so a push-pull re-runs buildMassing at the new
  // width x depth and every row is the core's; a move shifts the core's
  // placement inside the room the edits freed (never past the generated
  // plate), which one row reports, since the core places at the yards
  function replated(preset, P, bands) {
    const b0 = bands[0];
    const m = C.buildMassing(P, { floor_heights_m: preset.floor_heights_m,
      plate_width_m: b0.x1 - b0.x0, plate_depth_m: b0.y1 - b0.y0 });
    const s0 = m.slices[0], dx = C.R(b0.x0 - s0.x0), dy = C.R(b0.y0 - s0.y0);
    if (!dx && !dy) return m;
    const slices = m.slices.map((s) => ({ ...s, x0: C.R(s.x0 + dx), x1: C.R(s.x1 + dx), y0: C.R(s.y0 + dy), y1: C.R(s.y1 + dy) }));
    return { ...m, slices, rows: [...m.rows, { clause: "", name: "Placement inside the yards the core resolved",
      measured: `moved ${dx} m across and ${dy} m toward the rear from the core's placement; the yard rows are measured there`,
      status: "pass", branch: "the edit keeps every band inside the plate the core generated for it" }] };
  }
  // the frontage in the street; the plate's width, depth and height on its
  // own faces (labels.js): the top band's top face carries them
  function dimensionsFor(m, frame) {
    const top = m.slices.reduce((t, s) => (s.top > t.top ? s : t), m.slices[0]), g = m.slices[0];
    const heightRow = m.rows.find((r) => /height/i.test(r.name));
    const B = { ring: [[top.x0, top.y0], [top.x1, top.y0], [top.x1, top.y1], [top.x0, top.y1]].map(frame.toWorld),
      z0: 0, z1: m.total_height_m, roof: { type: "flat" } };
    return [LABELS.frontageDim(frame), ...LABELS.buildingDims(B, { width: g.width, depth: g.depth,
      height: m.total_height_m, clause: heightRow && heightRow.clause })];
  }
  function toScenario(preset, m, P, frame) {
    const sc = scenarioOf(preset, m, P, frame);
    if (!window.PLATE) return sc;
    // the base height rule buildMassing tests against for the routed regime
    const rule = C.regimeRule(m.regime, m.regime === "s32" ? "s32-height-base" : "s31-height-base");
    return PLATE.bands(sc, { frame, name: "Principal building", storeys: preset.floor_heights_m.length,
      height: rule && rule.value,
      bands: m.slices.map((s) => ({ x0: s.x0, y0: s.y0, x1: s.x1, y1: s.y1, bottom: s.bottom, top: s.top })),
      replate: (s, bands) => Object.assign(s, scenarioOf(preset, replated(preset, P, bands), P, frame)) });
  }
  function scenarioOf(preset, m, P, frame) {
    const floors = floorsOf(preset);
    // massing floor area: each floor at the plate of the band its floor sits in
    let gfa = 0;
    for (const f of floors) {
      const s = m.slices.find((x) => f.bottom >= x.bottom - 1e-6 && f.bottom < x.top - 1e-6);
      if (s) gfa += s.width * s.depth;
    }
    const g = facesFor(m, frame, floors);
    const rows = m.rows.map((r) => ({ clause: r.clause, name: r.name, measured: r.measured,
      status: r.status, branch: r.branch || "" }));
    const stack = m.slices.map((s) => ({ label: `${s.id} band · ${C.R(s.bottom, 1)}–${C.R(s.top, 1)} m · ${s.width} × ${s.depth} m`,
      color: bandColor(s), height: C.R(s.top - s.bottom, 1) }));
    return {
      id: "i2-" + preset.id, label: preset.title,
      tagline: `${IR.regimes[m.regime].label.split(" - ")[0]}${m.route.status === "resolved" ? "" : " (conservative route)"} · ${preset.density_mode} density`,
      faces: g.faces, floor_lines: g.floorLines, faces_ll: null,
      dimensions: dimensionsFor(m, frame),
      volumes: stack.map((s) => ({ use: s.label, color: s.color, height: s.height })),
      stats: { gfa_m2: C.R(gfa, 1), fsr_achieved: C.R(gfa / P.attrs.area, 3), height_m: m.total_height_m,
        coverage_used: C.R(m.slices[0].width * m.slices[0].depth / P.attrs.area, 3), units_est: null },
      det: { engine: "i2", rows, build: m, stack,
        dataNeeded: rows.filter((r) => r.status === "data-needed").length,
        fails: rows.filter((r) => r.status === "fail").length },
    };
  }

  function pathwayList(P, frame) {
    const flat = [], pathways = [];
    const route = C.routeRegime(P.context);
    for (const preset of D.massing_scenarios) {
      const entry = { id: preset.id, name: preset.title,
        cat: preset.density_mode === "base" ? "Massing · base density" : "Massing · discretionary density",
        channel: preset.density_mode, clauses: IR.regime_routing.clause,
        status: route.status === "resolved" ? preset.density_mode : "unknown",
        fails: [], unknowns: route.status === "resolved" ? [] : [{ label: "Map 1 sub-area", clause: IR.regime_routing.clause }],
        scenIdx: [], dataNeeded: 0 };
      const plate = fitPlate(P, preset);
      if (plate.err) entry.nofit = [plate.err];
      else {
        const m = C.buildMassing(P, { floor_heights_m: preset.floor_heights_m,
          plate_width_m: plate.width, plate_depth_m: plate.depth });
        if (m.err) entry.nofit = [m.err];
        else {
          const sc = toScenario(preset, m, P, frame);
          entry.dataNeeded = sc.det.dataNeeded;
          entry.scenIdx.push(flat.length);
          flat.push(sc);
        }
      }
      pathways.push(entry);
    }
    return { flat, pathways, route };
  }

  function declarations(P) {
    const opts = (fact) => {
      for (const g of D.context_ui.context_groups || []) {
        const f = (g.fields || []).find((x) => x.fact === fact);
        if (f && f.options) return f.options.filter((o) => o.value !== "unknown").map((o) => [o.value, o.label]);
      }
      return null;
    };
    // clause = the IR context contract's required_by for the fact
    const by = (fact) => (IR.context_contract.fields[fact]?.required_by || []).join(" / ");
    const out = [
      { key: "subarea", label: "Map 1 sub-area", clause: IR.regime_routing.clause, kind: "enum", options: opts("subarea") || [["A", "Sub-area A"], ["B", "Sub-area B"], ["none", "Outside A and B"]] },
      { key: "rear_abuts_lane", label: "Rear abuts a lane", clause: by("rear_abuts_lane"), kind: "bool" },
      { key: "rear_property_line_to_lane_ultimate_centreline_m", label: "Rear property line to lane ultimate centre-line (m)", clause: by("rear_property_line_to_lane_ultimate_centreline_m"), kind: "num" },
      { key: "grade_property_line_plane", label: "Grade / property-line plane", clause: by("grade_property_line_plane"), kind: "enum", options: [["survey-confirmed", "survey-confirmed"]] },
    ];
    return out.map((d) => ({ ...d, value: P.context[d.key] }));
  }

  async function enhance(site, proj, declared, ctx) {
    const lot = await LOTFRAME.prepare(site, proj, ctx);
    if (!lot.classified) return { classified: false, novelty: lot.novelty || [] };
    if (["front", "rear", "left", "right"].some((r) => lot.roles[r] == null))
      return { classified: false, novelty: ["parcel edge roles do not resolve to front, rear, left and right"] };
    const P = parcelFor(lot);
    applyOverrides(P, declared);
    const result = pathwayList(P, lot.frame);
    const uses = C.evaluateUseMatrix(P.context).rows.reduce((n, r) => (n[r.status] = (n[r.status] || 0) + 1, n), {});
    const signals = [
      { level: result.route.status === "resolved" ? "ok" : "warn",
        text: result.route.status === "resolved" ? result.route.reason
          : `Data needed: ${result.route.reason} The conservative regime is drawn.` },
      { level: "warn", text: "Floor-area ledger not run: it needs the declared use allocation. The massing GFA is not checked against the FSR caps." },
      { level: "ok", text: "Use matrix (" + Object.entries(uses).map(([k, v]) => `${v} ${k}`).join(" · ") + "); uses do not change the massing." },
    ];
    return {
      classified: true, parcel: P, context: P,
      scenarios: result.flat, pathways: result.pathways,
      schedLabel: DISTRICT + " · " + D.meta.edition + " schedule · " + STATUS.label,
      status: STATUS,
      advisories: (IR.uncompiled || []).map((a) => ({ clause: a.clause || a.governed_by, text: a.scope || "" })),
      signals, notes: [], edgeClasses: lot.classes, mapNotes: lot.notes || [], declarations: declarations(P),
    };
  }

  return { supports, enhance, status: () => STATUS, meta: () => D.meta };
})();

if (typeof module !== "undefined") module.exports = window.I2;
