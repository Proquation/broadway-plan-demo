/* C-2A deterministic engine adapter.

   C-2A uses the envelope-based core (buildable polygon = parcel clipped by
   per-edge setbacks; tenure/corner-conditioned FSR; base vs TOA height), not
   the r31/r32 storey-stack family core in c2c.js, so it has its own adapter.
   Restored from archive/c2-conrad-2026-08 (27847a7) and brought to the
   current adapter contract: enhance(site, proj, declared, ctx) takes plan
   mode's pre-fetched context, results carry a status, scenarios carry their
   clause rows as sc.det. Every zoning threshold and clause id lives in the
   vendored core (vendor/c2a-core.js, made by vendor_engines.py from
   districts/c-2-family/c-2a/model). Unknown context is never promoted to a
   permissive branch: the core degrades to "Data needed".

   Status (districts/catalog.json): unverified draft — PDF byte-check and
   Card A clause reconciliation pending — shown as UNDER REVIEW in the panel
   and plan tooltips. The volumes are drawn as basic massing in one colour,
   the district family's (palette.js).

   One building per scenario: every face carries bi 0. The gizmo moves,
   stretches and restacks it through the core's own rebuild (plate.js). */

window.C2A = (() => {
  const E = window.C2A_ENGINE;
  if (!E) return { supports: () => false };
  const C = E.CORE, D = E.DATA;
  const DISTRICT = C.IR.district;                       // "C-2A"
  const STATUS = { level: "draft", label: "under review", district: DISTRICT,
    detail: "C-2A rules are under review as an unverified draft: PDF byte-check and Card A clause reconciliation are pending. Not a permitting basis." };
  const UNKNOWN = "unknown";
  const COM = [228, 168, 135];   // retail plinth
  const RES = [186, 198, 214];   // residential
  const PENT = [183, 169, 138];  // rooftop mechanical
  // on the map (palette.js loaded) one colour, the district family's; the use palette otherwise
  const BASE = () => (window.PALETTE ? PALETTE.base(DISTRICT) : null);
  let irPromise = null;

  const clone = (v) => JSON.parse(JSON.stringify(v));
  const known = (v) => C.known(v);
  const supports = (code) => code === DISTRICT;
  const shade = (color, factor) => color.map((v) => Math.max(0, Math.min(255, Math.round(v * factor))));
  const wallFactor = (a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    return 0.78 + 0.2 * (0.5 + 0.5 * ((dy / L) * 0.35 + (-dx / L) * -0.94));
  };

  async function loadIR() {
    if (!irPromise) irPromise = fetch("districts/c-2a.json", { signal: AbortSignal.timeout(9000) })
      .then((r) => { if (!r.ok) throw new Error("C-2A IR HTTP " + r.status); return r.json(); })
      .then((ir) => {
        if (ir.district !== DISTRICT || JSON.stringify(ir) !== JSON.stringify(C.IR))
          throw new Error("vendored C-2A IR and generated core bundle do not match");
        return ir;
      })
      .catch((err) => { irPromise = null; throw err; });
    return irPromise;
  }

  // the C-2A parcel P from the classified lot (lotframe.js), pts in the front-edge frame
  function baseParcel(lot, site) {
    const edge_context = lot.classes.map((c, i) => {
      if (c !== "side_interior") return null;              // yards only depend on interior-side context
      const z = LOTFRAME.serverEdgeFor(lot, i);
      const zoningIsR = z?.status === "derived" ? z.zoning_is_r_district : UNKNOWN;
      const lane_intervenes = LOTFRAME.laneIntervenes(lot, i);
      const adjoins_r_district = lane_intervenes === true || lot.adj[i] === "street" ? false
        : lot.adj[i] === "neighbour" && known(zoningIsR) ? zoningIsR : UNKNOWN;
      return { adjoins_r_district, lane_intervenes };
    });
    const streetCount = lot.classes.filter((c) => c === "front_street" || c === "side_flanking").length;
    const attrs = {
      frontage: C.R(lot.frame.frontage, 1),
      area: C.R(lot.area, 1),
      is_corner: lot.classes.includes("side_flanking") || streetCount > 1,
      // the server's TOA tier decides the TOA height branch; plan lots carry none (unknown)
      in_toa: ("toa" in site) ? !!site.toa : UNKNOWN,
    };
    return { pts: lot.frame.localPts, adj: lot.adj, classes: lot.classes, edge_context, attrs, declared: {} };
  }

  const ATTR_KEYS = new Set(["in_toa", "is_corner", "frontage", "area"]);
  function applyOverrides(P, states, declared) {
    for (const [path, value] of Object.entries(declared || {})) {
      if (value === "auto" || value === undefined) continue;
      if (path.startsWith("edge.")) {
        const [, i, key] = path.split(".");
        if (!P.edge_context[i]) P.edge_context[i] = {};
        P.edge_context[i][key] = value;
      } else if (ATTR_KEYS.has(path)) {
        P.attrs[path] = value;
      } else {
        P.declared[path] = value;                     // engine fact() reads attrs then declared
      }
      states[path] = { value, source: "declared" };
    }
  }

  // the FSR-limited storey stack extruded to world faces (one building, bi 0)
  function facesForC2A(b, frame) {
    const faces = [], floorLines = [];
    const ringWorld = b.poly.map(frame.toWorld);
    let yb = 0;
    for (let i = 0; i < b.storeys; i++) {
      const isCom = b.isMurb ? i === 0 : true;          // MURB: storey 1 commercial, rest residential
      const yt = yb + (isCom ? b.groundH : b.resFtf);
      const color = shade(BASE() || (isCom ? COM : RES), 1 - 0.018 * Math.min(isCom ? i : i - 1, 2));
      // (use: the storey's own, for the isometric drawing's use colours — axon.js USE;
      // the mechanical penthouse below is no use and carries none)
      const use = isCom ? "nondwelling" : "dwelling";
      for (let e = 0; e < ringWorld.length; e++) {
        const a = ringWorld[e], bb = ringWorld[(e + 1) % ringWorld.length];
        faces.push({ ring: [[a[0], a[1], yb], [bb[0], bb[1], yb], [bb[0], bb[1], yt], [a[0], a[1], yt]],
          color: shade(color, wallFactor(a, bb)), bi: 0, use });
      }
      if (i === b.storeys - 1)
        faces.push({ ring: ringWorld.map((p) => [p[0], p[1], yt]), color: shade(color, 1.08), bi: 0, use });
      else floorLines.push({ path: [...ringWorld, ringWorld[0]].map((p) => [p[0], p[1], yt]), color: shade(color, 0.58) });
      yb = yt;
    }
    if (b.penthouse && b.penthouse.present) {
      const cw = C.centroid(b.poly), pf = Math.sqrt(b.penthouse.frac);
      const pent = b.poly.map((q) => [cw[0] + (q[0] - cw[0]) * pf, cw[1] + (q[1] - cw[1]) * pf]).map(frame.toWorld);
      const yt = yb + b.penthouse.h;
      for (let e = 0; e < pent.length; e++) {
        const a = pent[e], bb = pent[(e + 1) % pent.length];
        faces.push({ ring: [[a[0], a[1], yb], [bb[0], bb[1], yb], [bb[0], bb[1], yt], [a[0], a[1], yt]],
          color: shade(BASE() ? shade(BASE(), 0.92) : PENT, wallFactor(a, bb)), bi: 0 });
      }
      faces.push({ ring: pent.map((p) => [p[0], p[1], yt]), color: shade(BASE() ? shade(BASE(), 0.92) : PENT, 1.08), bi: 0 });
    }
    return { faces, floorLines };
  }
  // the frontage in the street; the plate's width, depth and height on its
  // own faces (labels.js): its top face carries them, along the edge nearest
  // the street and the edge on the right
  function dimensionsForC2A(b, frame) {
    const poly = b.poly, n = poly.length, ring = poly.map(frame.toWorld);
    const mids = poly.map((p, i) => { const q = poly[(i + 1) % n]; return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; });
    const pick = (better) => mids.reduce((bi, m, i) => (better(m, mids[bi]) ? i : bi), 0);
    const B = { ring, z0: 0, z1: b.heightM, roof: { type: "flat" },
      front: pick((m, c) => m[1] < c[1]), rear: pick((m, c) => m[1] > c[1]),
      right: pick((m, c) => m[0] > c[0]), left: pick((m, c) => m[0] < c[0]) };
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
    return [LABELS.frontageDim(frame, { clause: b.dens.clause || "3.1.1" }),
      ...LABELS.buildingDims(B, { width: C.R(Math.max(...xs) - Math.min(...xs), 1), depth: C.R(Math.max(...ys) - Math.min(...ys), 1),
        height: b.heightM, clause: b.ht.clause || "3.1.2.1" })];
  }
  function stackOf(b) {
    const out = [];
    if (b.isMurb) {
      out.push({ label: "non-dwelling · storey 1", color: BASE() || COM, height: b.groundH });
      if (b.storeys > 1) out.push({ label: `dwelling · storeys 2–${b.storeys}`, color: BASE() || RES,
        height: C.R(b.heightM - b.groundH, 1) });
    } else out.push({ label: `non-dwelling · ${b.storeys} st`, color: BASE() || COM, height: b.heightM });
    return out;
  }
  const mapRow = (row) => ({ clause: row.cl, name: row.name, measured: row.measured,
    status: row.na ? "na" : row.dep ? "data-needed" : row.pass ? "pass" : "fail", branch: "" });

  // gizmo / Adjust edits (plate.js PLATE.poly) go through the core's own
  // rebuild(spec): the plate polygon moves or stretches, storeys come and go,
  // and checksC2A re-measures every row against the parcel edges
  function toScenario(pw, formPw, b, rows, frame, P) {
    const sc = scenarioOf(pw, formPw, b, rows, frame, P);
    if (!window.PLATE) return sc;
    return PLATE.poly(sc, { frame, name: "Principal building",
      spec: { poly: b.poly, comFloors: b.comFloors, resFloors: b.resFloors },
      storeyKey: () => (b.isMurb ? "resFloors" : "comFloors"),
      rebuild: (s, spec) => {
        const nb = C.rebuild(P, formPw, spec);
        if (!nb || nb.err) return false;
        Object.assign(s, scenarioOf(pw, formPw, nb, C.checksC2A(P, formPw, nb), frame, P));
        return true;
      },
      storeysOf: (s) => s.det.build.storeys, topOf: (s) => s.det.build.heightM, height: b.ht && b.ht.cap });
  }
  function scenarioOf(pw, formPw, b, rows, frame, P) {
    const geom = facesForC2A(b, frame), det = rows.map(mapRow);
    return {
      id: pw.id + "-max", label: pw.name,
      tagline: "§" + pw.clauses + " · " + (b.isMurb ? "mixed-use residential" : "commercial"),
      faces: geom.faces, floor_lines: geom.floorLines, dimensions: dimensionsForC2A(b, frame),
      faces_ll: null,
      volumes: stackOf(b).map((s) => ({ use: s.label, color: s.color, height: s.height })),
      stats: { gfa_m2: b.gfa, fsr_achieved: C.R(b.gfa / b.area, 3), height_m: b.heightM,
        coverage_used: C.R(b.plate / b.area, 3), units_est: null },
      det: { engine: "c2a", rows: det, build: b, pw, formPw, stack: stackOf(b),
        dataNeeded: det.filter((r) => r.status === "data-needed").length,
        fails: det.filter((r) => r.status === "fail").length },
    };
  }

  const shownVal = (v) => v === true ? "yes" : v === false ? "no"
    : (v === "unknown" || v == null) ? "unknown" : String(v);

  function pathwayList(P, frame, ir) {
    const flat = [], pathways = [];
    for (const pw of ir.pathways) {
      const ev = C.evalPathway(pw, P);
      const g = C.geoScreenC2A(P, pw);
      const entry = { id: pw.id, name: pw.name, cat: pw.cat, channel: pw.channel,
        regime: pw.regime, clauses: pw.clauses, status: ev.status,
        fails: ev.fails.map((f) => `${f.label} is ${shownVal(f.value)}; requires ${f.req} (§${f.clause})`),
        unknowns: ev.unknowns.map((u) => ({ label: u.label, clause: u.clause })),
        scenIdx: [], dataNeeded: 0 };
      if (g.status === "nofit") entry.nofit = [g.note || "no geometry fit"];
      const showable = ev.status !== "fail" && ev.status !== "delegated"
        && g.status !== "na" && g.status !== "nofit";
      if (showable) {
        const formPw = pw.renders_as ? (C.pathway(pw.renders_as) || pw) : pw;
        const b = C.buildC2A(P, formPw);
        if (b && !b.err) {
          const sc = toScenario(pw, formPw, b, C.checksC2A(P, formPw, b), frame, P);
          entry.dataNeeded = sc.det.dataNeeded;
          entry.scenIdx.push(flat.length);
          flat.push(sc);
        } else if (b && b.err) entry.nofit = [b.err];
      }
      pathways.push(entry);
    }
    return { flat, pathways };
  }

  // the declarations the panel offers (generic renderer in app.js)
  function declarations(P, classes) {
    const val = (k) => {
      if (k.startsWith("edge.")) { const [, i, key] = k.split("."); return (P.edge_context[i] || {})[key]; }
      return k in P.attrs ? P.attrs[k] : P.declared[k];
    };
    const out = [
      { key: "in_toa", label: "In a Transit-Oriented Area (height)", clause: "3.1.2.6", kind: "bool" },
      { key: "is_corner", label: "Corner site (FSR bonus)", clause: "3.1.1.1(a)", kind: "bool" },
      { key: "residential_tenure", label: "Residential tenure", clause: "2.2.2", kind: "enum",
        options: [["secured-100pct-rental", "100% secured rental"], ["strata", "strata / other"]] },
      { key: "first_storey_street_facing_non_dwelling_fsr", label: "First-storey street commercial FSR", clause: "3.1.1.1", kind: "num" },
      { key: "two_or_more_bedroom_unit_share_percent", label: "2+ bedroom unit share (%)", clause: "3.1.1.1(a)(ii)", kind: "num" },
    ];
    classes.forEach((c, i) => {
      if (c !== "side_interior") return;
      out.push({ key: `edge.${i}.adjoins_r_district`, label: `Edge ${i + 1} (interior side) adjoins an R district`, clause: "3.1.2.3", kind: "bool" });
      out.push({ key: `edge.${i}.lane_intervenes`, label: `Edge ${i + 1} (interior side) lane intervenes`, clause: "3.1.2.3", kind: "bool" });
    });
    return out.map((d) => ({ ...d, value: val(d.key) }));
  }

  async function enhance(site, proj, declared, ctx) {
    const ir = await loadIR();
    const prepared = await LOTFRAME.prepare(site, proj, ctx);
    if (!prepared.classified) return { classified: false, novelty: prepared.novelty || [] };
    const P = baseParcel(prepared, site), states = {};
    applyOverrides(P, states, declared);
    const result = pathwayList(P, prepared.frame, ir);
    const formPwDefault = C.pathway("murb-rental") || ir.pathways[0];
    return {
      classified: true,
      parcel: { label: site.parcel.address || "site", pts: prepared.frame.localPts, attrs: P.attrs },
      context: P, factStates: states,
      scenarios: result.flat, pathways: result.pathways,
      schedLabel: DISTRICT + " · " + ir.source.edition + " schedule · " + STATUS.label,
      status: STATUS,
      advisories: (ir.uncompiled || []).map((a) => ({ clause: a.clause, text: a.scope || "" })),
      signals: C.detector(P, formPwDefault).map((s) => ({ level: s.lv === "ok" ? "ok" : "warn", text: s.t })),
      notes: C.jitAmbiguities(P, formPwDefault).map((j) => j.title),
      edgeClasses: prepared.classes, mapNotes: prepared.notes || [],
      declarations: declarations(P, prepared.classes),
      ir,
    };
  }

  return { supports, enhance, status: () => STATUS, meta: () => ({ district: DISTRICT, ...D.meta }) };
})();

if (typeof module !== "undefined") module.exports = window.C2A;
