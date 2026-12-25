/* C-2 deterministic engine adapter (never wired before 2026-10-27).

   The C-2 core (vendor/c2-core.js, made by vendor_engines.py from
   districts/c-2-family/c-2/model) is the older C-2 contract: buildC2 /
   checksC2 over a parcel P = { pts (front-edge frame), adj, attrs, context
   (per-edge arrays), cached.classes }. Its ctxOf reads the four edges by
   position — front, the next edge as right, the one after as rear, the last
   as left — so this adapter only runs it on lots that classify to exactly
   four edges; any other boundary is reported as not classified rather than
   given a guessed role. Every threshold and clause id stays in the core.

   Status (districts/catalog.json): UNDER RA REGULATORY REVIEW. The panel and
   plan tooltips say so. One building per scenario (bi 0), moved and
   push-pulled with the gizmo inside the plates the core placed (plate.js). */

window.C2 = (() => {
  const E = window.C2_ENGINE;
  if (!E) return { supports: () => false };
  const C = E.CORE, D = E.DATA;
  const DISTRICT = D.meta.district;                     // "C-2"
  const STATUS = { level: "review", label: "under RA review", district: DISTRICT,
    detail: "C-2 rules are under RA regulatory review (" + (D.meta.prototype_status || "review open") + "). Not a permitting basis." };
  const UNKNOWN = "unknown";
  const NON_DWELLING = [205, 181, 137];
  const DWELLING = [151, 177, 211];
  // on the map (palette.js loaded) one colour, the district family's; the
  // use palette otherwise
  const colorOf = (v) => (window.PALETTE ? PALETTE.base(DISTRICT) : v.use === "nondw" ? NON_DWELLING : DWELLING);
  const shade = (color, f) => color.map((v) => Math.max(0, Math.min(255, Math.round(v * f))));
  const wallFactor = (a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    return 0.78 + 0.2 * (0.5 + 0.5 * ((dy / L) * 0.35 + (-dx / L) * -0.94));
  };
  const supports = (code) => code === DISTRICT;
  const known = (v) => !(v === null || v === undefined || v === UNKNOWN);

  // application facts the map cannot know; each stays unknown until declared
  const DECLARED = ["in_subarea_A", "proposal_use", "proposed_dwelling_units", "all_units_non_stratified",
    "all_units_secured_residential_rental_tenure", "two_or_more_bedroom_unit_share_percent",
    "storey_three_and_above_use", "street_width", "in_broadway_plan"];

  function parcelFor(lot, site) {
    const n = lot.classes.length, f = lot.classes.indexOf("front_street");
    const orient = LOTFRAME.orientation(lot.frame);
    const attrs = {
      area: C.R(lot.area, 1), frontage: C.R(lot.frame.frontage, 2), depth: C.R(lot.frame.depth, 2),
      is_corner: lot.classes.includes("side_flanking"),
      street_ns: orient.value === "generally-north-south" ? true : orient.value === "generally-east-west" ? false : UNKNOWN,
      in_toa: ("toa" in site) ? !!site.toa : UNKNOWN,
    };
    for (const k of DECLARED) attrs[k] = UNKNOWN;
    const edges = [...Array(n).keys()];
    const context = {
      edge_adjacent_district: edges.map((i) => LOTFRAME.edgeDistrict(lot, i)),
      lane_intervenes: edges.map((i) => LOTFRAME.laneIntervenes(lot, i)),
      adjacent_site_yard_type: edges.map((i) => lot.adj[i] === "neighbour" ? LOTFRAME.neighbourYardType(lot, i) : UNKNOWN),
      official_building_grade_plane: UNKNOWN,
    };
    return { label: site.parcel.address || "site", pts: lot.frame.localPts, adj: lot.adj, attrs, context,
      cached: { classes: lot.classes, front: f,
        provenance: "map parcel flow (GEO.classifyEdges, street-width bearing " + orient.bearing + "°)" } };
  }

  function applyOverrides(P, declared) {
    for (const [path, value] of Object.entries(declared || {})) {
      if (value === "auto" || value === undefined) continue;
      if (path.startsWith("edge.")) {
        const [, i, key] = path.split(".");
        if (Array.isArray(P.context[key])) P.context[key][+i] = value;
      } else if (path in P.context) P.context[path] = value;
      else P.attrs[path] = value;
    }
  }

  function facesFor(b, frame) {
    const faces = [], floorLines = [];
    for (const v of b.vols) {
      const ring = [[v.x0, v.y0], [v.x1, v.y0], [v.x1, v.y1], [v.x0, v.y1]].map(frame.toWorld);
      const color = colorOf(v);
      // (use: the band's own, for the isometric drawing's use colours — axon.js USE)
      const use = v.use === "nondw" ? "nondwelling" : "dwelling";
      for (let i = 0; i < 4; i++) {
        const a = ring[i], c = ring[(i + 1) % 4];
        faces.push({ ring: [[a[0], a[1], v.bottom], [c[0], c[1], v.bottom], [c[0], c[1], v.top], [a[0], a[1], v.top]],
          color: shade(color, wallFactor(a, c)), bi: 0, use });
      }
      faces.push({ ring: ring.map((p) => [p[0], p[1], v.top]), color: shade(color, 1.08), bi: 0, use });
      for (const t of b.tops) if (t.k >= v.k0 && t.k < v.k1)
        floorLines.push({ path: [...ring, ring[0]].map((p) => [p[0], p[1], t.top]), color: shade(color, 0.58) });
    }
    return { faces, floorLines };
  }

  // the frontage in the street; the plate's width, depth and height on its
  // own faces (labels.js): the top band's top face carries them
  function dimensionsFor(b, frame, pw) {
    const top = b.vols.reduce((t, v) => (v.top > t.top ? v : t), b.vols[0]), g = b.vols[0];
    const B = { ring: [[top.x0, top.y0], [top.x1, top.y0], [top.x1, top.y1], [top.x0, top.y1]].map(frame.toWorld),
      z0: 0, z1: b.topH, roof: { type: "flat" } };
    return [LABELS.frontageDim(frame, { clause: pw.clauses, suffix: pw.clauses ? "" : DISTRICT }),
      ...LABELS.buildingDims(B, { width: g.w, depth: g.d, height: b.topH, clause: REGIME_CLAUSE(b.regKey) })];
  }
  const REGIME_CLAUSE = (regKey) => C.REG[regKey].cl.height;

  const ROW_STATUS = { pass: "pass", fail: "fail", "data-needed": "data-needed", na: "na", advisory: "data-needed" };

  // gizmo / Adjust edits (plate.js PLATE.bands): the bands move or push-pull
  // inside the plates the core placed; floor area and each band's distance
  // to the rear line are re-derived and checksC2 re-runs on them
  function replated(b, bands) {
    const vols = b.vols.map((v, i) => {
      const e = bands[i];
      return { ...v, x0: e.x0, y0: e.y0, x1: e.x1, y1: e.y1, w: C.R(e.x1 - e.x0), d: C.R(e.y1 - e.y0), rear: C.R(b.dLot - e.y1) };
    });
    let gfa = 0, nonDwelling = 0, residential = 0;
    for (const v of vols) {
      const ar = v.w * v.d * (v.k1 - v.k0 + 1);
      gfa += ar;
      if (v.use === "nondw") nonDwelling += ar; else residential += ar;
    }
    const g = vols[0];
    return { ...b, vols, gfa: C.R(gfa, 1), gfaNonDwelling: C.R(nonDwelling, 1), gfaResidential: C.R(residential, 1),
      gfaGroundNonDwelling: g && g.use === "nondw" ? C.R(g.w * g.d, 1) : 0, groundDepth: g ? g.d : 0 };
  }
  function toScenario(pw, scen, b, P, frame) {
    const sc = scenarioOf(pw, scen, b, P, frame);
    if (!window.PLATE) return sc;
    // the height cap checksC2 tests against (its tall branch needs a non-dwelling
    // ground storey at the regime's floor-to-floor; otherwise the low cap)
    const reg = C.REG[b.regKey], h = reg && reg.h;
    const height = h ? (b.scen.nonDwellingFloors >= 1 && b.scen.groundH >= h.f2f ? h.tall : h.low) : null;
    return PLATE.bands(sc, { frame, name: "Principal building", storeys: b.tops.length, height,
      bands: b.vols.map((v) => ({ x0: v.x0, y0: v.y0, x1: v.x1, y1: v.y1, bottom: v.bottom, top: v.top })),
      replate: (s, bands) => Object.assign(s, scenarioOf(pw, scen, replated(b, bands), P, frame)) });
  }
  function scenarioOf(pw, scen, b, P, frame) {
    const rows = C.checksC2(P, pw, b, b.regKey).map((r) => ({ clause: r.cl, name: r.name, measured: r.measured,
      status: ROW_STATUS[r.status] || r.status, branch: r.advisory ? "advisory — Director decision" : "" }));
    const g = facesFor(b, frame);
    const stack = b.vols.map((v) => ({ label: `${v.use === "nondw" ? "non-dwelling" : "dwelling"} · storeys ${v.k0}–${v.k1} · ${v.w} × ${v.d} m`,
      color: colorOf(v), height: C.R(v.top - v.bottom, 1) }));
    const base = b.vols[0];
    return {
      id: pw.id + "-" + scen.id, label: scen.title,
      tagline: (pw.clauses ? "§" + pw.clauses + " · " : "") + (b.regKey === "rrtb" ? "§3.1 rental mixed-use" : "§3.2 regime"),
      faces: g.faces, floor_lines: g.floorLines, dimensions: dimensionsFor(b, frame, pw), faces_ll: null,
      volumes: stack.map((s) => ({ use: s.label, color: s.color, height: s.height })),
      stats: { gfa_m2: b.gfa, fsr_achieved: C.R(b.gfa / P.attrs.area, 3), height_m: b.topH,
        coverage_used: C.R(base.w * base.d / P.attrs.area, 3), units_est: null },
      det: { engine: "c2", rows, build: b, pw, stack,
        dataNeeded: rows.filter((r) => r.status === "data-needed").length,
        fails: rows.filter((r) => r.status === "fail").length },
    };
  }

  function pathwayList(P, frame) {
    const flat = [], pathways = [];
    for (const pw of D.pathways) {
      const ev = C.evalPathway(pw, P.attrs);
      const entry = { id: pw.id, name: pw.name, cat: pw.cat || "Uses", channel: pw.channel,
        regime: pw.legal_regime, clauses: pw.clauses, status: ev.status,
        fails: ev.fails.map((f) => `${f.label} is ${f.value}; requires ${f.req} (§${f.clause})`),
        unknowns: ev.unknowns.map((u) => ({ label: u.label, clause: u.clause })),
        scenIdx: [], dataNeeded: 0 };
      if ((ev.status === "outright" || ev.status === "conditional") && pw.form) {
        const route = C.resolveLegalRegime(P, pw);
        if (route.status !== "resolved") entry.nofit = [route.note];
        else for (const scen of D.scenarios.filter((s) => s.form === pw.form)) {
          const b = C.buildC2(P, scen, route.regime);
          if (b.err) { entry.nofit = (entry.nofit || []).concat(b.err); continue; }
          const sc = toScenario(pw, scen, b, P, frame);
          entry.dataNeeded = Math.max(entry.dataNeeded, sc.det.dataNeeded);
          entry.scenIdx.push(flat.length);
          flat.push(sc);
        }
      } else if (ev.status === "outright" || ev.status === "conditional") {
        entry.nofit = ["form geometry for this use is not compiled in the C-2 core"];
      }
      pathways.push(entry);
    }
    return { flat, pathways };
  }

  function declarations(P) {
    const lab = (k) => D.attr_label[k] || k;
    // clause = where the core reads the fact: a pathway predicate, or the rule using it
    const predClause = (k) => (D.pathways.flatMap((p) => p.preds || []).find((pr) => pr.attr === k) || {}).clause || "";
    const out = [
      { key: "in_subarea_A", label: lab("in_subarea_A"), clause: predClause("in_subarea_A"), kind: "bool" },
      { key: "street_width", label: lab("street_width"), clause: C.RULE["rrtb-streetwall"].clause, kind: "num" },
      { key: "street_ns", label: lab("street_ns"), clause: C.RULE["rrtb-streetwall"].clause, kind: "bool" },
      { key: "official_building_grade_plane", label: "Official building-grade plane available", clause: C.REG.oth.cl.grade, kind: "bool" },
      { key: "all_units_secured_residential_rental_tenure", label: lab("all_units_secured_residential_rental_tenure"), clause: predClause("all_units_secured_residential_rental_tenure"), kind: "bool" },
      { key: "all_units_non_stratified", label: lab("all_units_non_stratified"), clause: predClause("all_units_non_stratified"), kind: "bool" },
      { key: "two_or_more_bedroom_unit_share_percent", label: lab("two_or_more_bedroom_unit_share_percent"), clause: predClause("two_or_more_bedroom_unit_share_percent"), kind: "num" },
    ];
    const val = (k) => (k in P.context ? P.context[k] : P.attrs[k]);
    return out.map((d) => ({ ...d, value: val(d.key) }));
  }

  async function enhance(site, proj, declared, ctx) {
    const lot = await LOTFRAME.prepare(site, proj, ctx);
    if (!lot.classified) return { classified: false, novelty: lot.novelty || [] };
    if (lot.classes.length !== 4)
      return { classified: false, novelty: [`the C-2 core reads a four-edge lot by edge position; this lot keeps ${lot.classes.length} edges`] };
    const P = parcelFor(lot, site);
    applyOverrides(P, declared);
    const result = pathwayList(P, lot.frame);
    const regKey = known(P.attrs.in_subarea_A) && P.attrs.in_subarea_A ? "rrtb" : "oth";
    return {
      classified: true, parcel: P, context: P,
      scenarios: result.flat, pathways: result.pathways,
      schedLabel: DISTRICT + " · " + D.meta.edition + " schedule · " + STATUS.label,
      status: STATUS,
      advisories: (D.uncompiled || []).map((a) => ({ clause: a.clause, text: a.scope || "" })),
      signals: C.detector(P, regKey).map((s) => ({ level: s.lv === "ok" ? "ok" : "warn", text: s.t })),
      notes: [],
      edgeClasses: lot.classes, mapNotes: lot.notes || [],
      declarations: declarations(P),
    };
  }

  return { supports, enhance, status: () => STATUS, meta: () => D.meta };
})();

if (typeof module !== "undefined") module.exports = window.C2;
