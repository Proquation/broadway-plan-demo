/* C-2 family (r31/r32 storey-stack) deterministic engine adapter: C-2C,
   C-2C1 and C-2B.

   Engine decision (2026-07-14): vendor the reviewed generated C-2C core in
   vendor/c2c-core.js. The shared core6.js low-rise runtime cannot execute the
   commercial-to-residential storey stack, per-storey rear-yard branches, or
   the front/north height-envelope resolvers. C-2C1 and C-2B share that core
   contract (scenariosFor / build<district> / checks<district>), each with its
   own generated bundle and IR (vendor/c2c1-core.js, vendor/c2b-core.js, made
   by vendor_engines.py). This adapter contains map/context plumbing and
   rendering geometry only. All zoning thresholds and clause ids used to
   adjudicate a proposal remain in the vendored IR/core of the lot's district.

   Status (districts/catalog.json): C-2C is the reviewed core; C-2C1 and C-2B
   are unverified drafts, shown as UNDER REVIEW on every result (status).
   All three are drawn as basic massing in one colour, the district
   family's (palette.js): the storey bands, their floor lines, nothing else.

   Source of truth: districts/c-2-family/<district>/model/core.js and
   model/district-<district>.json, generated/reviewed by that pipeline.
   Unknown context is never promoted to a permissive branch. */

window.C2C = (() => {
  const FAMILY = [
    { engine: window.C2C_ENGINE, ir: "districts/c-2c.json",
      status: { level: "reviewed", label: "reviewed core" } },
    { engine: window.C2C1_ENGINE, ir: "districts/c-2c1.json",
      status: { level: "draft", label: "under review",
        detail: "C-2C1 rules are under review as an unverified draft: PDF byte-check, Card A clause reconciliation and Card B review are pending. Not a permitting basis." } },
    { engine: window.C2B_ENGINE, ir: "districts/c-2b.json",
      status: { level: "draft", label: "under review",
        detail: "C-2B rules are under review as an unverified draft: PDF byte-check, Card A clause reconciliation and Card B review are pending. Not a permitting basis." } },
  ];
  const ENGINES = {};
  for (const { engine, ir, status } of FAMILY) {
    if (!engine) continue;
    const C = engine.CORE, D = engine.DATA, code = D.meta.district;
    // build*/checks* carry the district suffix (buildC2C / buildC2C1 / buildC2B)
    ENGINES[code] = { code, C, D, irFile: ir, irPromise: null, status,
      build: C["build" + code.replace("-", "")], checks: C["checks" + code.replace("-", "")] };
  }
  const anyEngine = Object.values(ENGINES)[0];
  if (!anyEngine) return { supports: () => false };
  const C = anyEngine.C;              // district-neutral helpers only (R, known, edgeInfo)
  const UNKNOWN = "unknown";
  const ODS = "https://opendata.vancouver.ca/api/explore/v2.1/catalog/datasets";
  const NON_DWELLING = [205, 181, 137];
  const DWELLING = [151, 177, 211];
  // on the map (palette.js loaded) one colour, the district family's; the use palette otherwise
  const colorOf = (code, isCom) => (window.PALETTE ? PALETTE.base(code) : isCom ? NON_DWELLING : DWELLING);
  let PR = null;
  let cache = null;

  const clone = (v) => JSON.parse(JSON.stringify(v));
  const known = (v) => C.known(v);
  const supports = (code) => !!ENGINES[code];
  const ll2m = ([lng, lat]) => [(lng - PR.lng0) * PR.mx, (lat - PR.lat0) * PR.my];
  const m2ll = ([x, y]) => [x / PR.mx + PR.lng0, y / PR.my + PR.lat0];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const shade = (color, factor) => color.map((v) => Math.max(0, Math.min(255, Math.round(v * factor))));

  async function loadIR(eng) {
    if (!eng.irPromise) eng.irPromise = fetch(eng.irFile, { signal: AbortSignal.timeout(9000) })
      .then((r) => {
        if (!r.ok) throw new Error(eng.code + " IR HTTP " + r.status);
        return r.json();
      })
      .then((ir) => {
        if (ir.district !== eng.code || JSON.stringify(ir) !== JSON.stringify(eng.C.IR))
          throw new Error("vendored " + eng.code + " IR and generated core bundle do not match");
        return ir;
      })
      .catch((err) => { eng.irPromise = null; throw err; });
    return eng.irPromise;
  }

  async function ods(dataset, params) {
    const r = await fetch(ODS + "/" + dataset + "/records?" + new URLSearchParams(params),
      { signal: AbortSignal.timeout(9000) });
    if (!r.ok) throw new Error(dataset + " HTTP " + r.status);
    const body = await r.json();
    if (body.error_key) throw new Error(dataset + ": " + body.message);
    return body.results || [];
  }

  const near = (lng, lat, radius) =>
    `within_distance(geo_point_2d, geom'POINT(${lng} ${lat})', ${radius}m)`;
  const siteKey = (site) => (site.parcel.address || "") + "|" + JSON.stringify(site.click);

  function edgeMid(pts, i) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  }

  function roleEdges(pts, classes, frame) {
    const roles = { front: classes.indexOf("front_street"), rear: null, left: null, right: null };
    const localMid = (i) => frame.toLocal(edgeMid(pts, i));
    const rear = classes.map((value, i) => ({ value, i, mid: localMid(i) }))
      .filter((x) => x.value === "rear_lane")
      .sort((a, b) => b.mid[1] - a.mid[1]);
    if (rear.length) roles.rear = rear[0].i;
    classes.forEach((value, i) => {
      if (i === roles.front || i === roles.rear) return;
      const key = localMid(i)[0] <= frame.frontage / 2 ? "left" : "right";
      if (roles[key] == null) roles[key] = i;
      else {
        const old = C.edgeInfo({ pts })[roles[key]].len;
        const next = C.edgeInfo({ pts })[i].len;
        if (next > old) roles[key] = i;
      }
    });
    return roles;
  }

  function frameFor(pts, frontIndex) {
    const origin = pts[frontIndex], end = pts[(frontIndex + 1) % pts.length];
    const d = sub(end, origin), frontage = Math.hypot(d[0], d[1]);
    if (!(frontage > 0)) return null;
    const ux = [d[0] / frontage, d[1] / frontage];
    const inward = [-ux[1], ux[0]]; // CCW ring: parcel interior is left of the front edge
    const toLocal = (p) => {
      const q = sub(p, origin);
      return [dot(q, ux), dot(q, inward)];
    };
    const toWorld = ([x, y]) => [origin[0] + ux[0] * x + inward[0] * y,
      origin[1] + ux[1] * x + inward[1] * y];
    const localPts = pts.map(toLocal);
    return { origin, ux, inward, frontage, depth: Math.max(...localPts.map((p) => p[1])),
      localPts, toLocal, toWorld };
  }

  function orientationFromFront(frame) {
    // Bearing is an interpretation aid, not a zoning threshold. Values within
    // one octant of a cardinal axis are assigned to that general orientation;
    // diagonal chords remain "other" and are visibly overridable in the panel.
    const axis = ((Math.atan2(frame.ux[0], frame.ux[1]) * 180 / Math.PI) + 360) % 180;
    const northSouth = Math.min(axis, 180 - axis);
    const eastWest = Math.abs(axis - 90);
    const octant = 22.5;
    const value = northSouth <= octant ? "generally-north-south"
      : eastWest <= octant ? "generally-east-west" : "other";
    return { value, bearing: C.R(axis, 1) };
  }

  function northEdge(pts, roles) {
    const ranked = Object.entries(roles).filter(([, i]) => i != null)
      .map(([role, i]) => ({ role, northing: edgeMid(pts, i)[1] }))
      .sort((a, b) => b.northing - a.northing);
    if (!ranked.length || (ranked[1] && Math.abs(ranked[0].northing - ranked[1].northing) < 0.3))
      return UNKNOWN;
    return ranked[0].role;
  }

  function serverEdgeFor(pts, index, serverEdges) {
    if (!serverEdges || !serverEdges.length) return null;
    const m = edgeMid(pts, index);
    // degenerate edges come back without a midpoint (server.py _parcel_edge_zoning_context)
    const ranked = serverEdges.filter((edge) => edge.midpoint).map((edge) => ({ edge,
      dist: Math.hypot(...sub(ll2m(edge.midpoint), m)) })).sort((a, b) => a.dist - b.dist);
    return ranked[0] && ranked[0].dist <= 3 ? ranked[0].edge : null;
  }

  function neighbourYardType(subjectPts, edgeIndex, neighbours, laneLines, streetLines) {
    if (edgeIndex == null) return UNKNOWN;
    const a = subjectPts[edgeIndex], b = subjectPts[(edgeIndex + 1) % subjectPts.length];
    const mid = edgeMid(subjectPts, edgeIndex), ce = GEO.centroid(subjectPts);
    const d = sub(b, a), length = Math.hypot(d[0], d[1]) || 1;
    let outward = [-d[1] / length, d[0] / length];
    if (dot(outward, sub(mid, ce)) < 0) outward = [-outward[0], -outward[1]];
    let neighbour = null;
    for (const distance of [0.8, 2.5, 4.5]) {
      const probe = [mid[0] + outward[0] * distance, mid[1] + outward[1] * distance];
      neighbour = neighbours.find((n) => GEO.pip(probe, n.pts));
      if (neighbour) break;
    }
    if (!neighbour) return UNKNOWN;
    const others = [subjectPts, ...neighbours.filter((n) => n !== neighbour).map((n) => n.pts)];
    const adj = GEO.edgeAdjacency(neighbour.pts, others, laneLines, streetLines);
    const cls = GEO.classifyEdges(neighbour.pts, adj, neighbour.simplification);
    if (!cls.classes) return UNKNOWN;
    const ranked = neighbour.pts.map((p, i) => ({ i,
      d: GEO.distPtSeg(mid, p, neighbour.pts[(i + 1) % neighbour.pts.length]) }))
      .sort((x, y) => x.d - y.d);
    if (!ranked.length || (ranked[1] && Math.abs(ranked[0].d - ranked[1].d) < 0.2)) return UNKNOWN;
    const klass = cls.classes[ranked[0].i];
    return klass === "front_street" ? "front-yard"
      : klass === "rear_lane" ? "rear-yard"
      : klass && klass.startsWith("side_") ? "side-yard" : UNKNOWN;
  }

  function setState(states, path, value, source, detail) {
    states[path] = { value, source, detail: detail || "", autoValue: value };
  }

  function baseContext(pts, adj, classes, roles, frame, neighbours, laneLines, streetLines, server) {
    const context = {}, states = {};
    const set = (name, value, source, detail) => {
      context[name] = value;
      setState(states, name, value, source, detail);
    };
    const orientation = orientationFromFront(frame);
    const streetEdges = adj.filter((x) => x === "street").length;
    const flankingClass = classes.indexOf("side_flanking");
    const flankingRole = Object.entries(roles).find(([, i]) => i === flankingClass)?.[0] || "none";
    set("in_subarea_a", UNKNOWN, "declaration-required", "official Sub-Area A map is not digitized");
    set("is_corner", classes.includes("side_flanking"), "derived-from-map", "parcel/street edge classification");
    set("exterior_side_edge", flankingRole, "derived-from-map", "flanking-street edge classification");
    set("flanking_street_edge", flankingRole, "derived-from-map", "flanking-street edge classification");
    set("fronting_street_orientation", orientation.value, "derived-from-map",
      "front-edge chord bearing " + orientation.bearing + " degrees");
    set("north_property_line_edge", northEdge(pts, roles), "derived-from-map", "parcel edge northings");
    set("street_width_property_line_to_property_line_m", UNKNOWN, "declaration-required", "official map or survey");
    set("building_lines_exist", UNKNOWN, "declaration-required", "official building-line map");
    set("street_width_building_line_to_building_line_m", UNKNOWN, "declaration-required", "official map or survey");
    set("official_building_grade_plane", UNKNOWN, "declaration-required", "official building grades");
    set("fronting_street_designation", streetEdges === 1 ? "front" : UNKNOWN,
      streetEdges === 1 ? "derived-from-map" : "declaration-required",
      streetEdges === 1 ? "single street edge" : "Director determination where multiple streets abut");
    set("site_street_abutment_count", streetEdges, "derived-from-map", "parcel/street edge classification");

    context.edges = {};
    const serverEdges = server?.zoning_adjacency?.edges || [];
    for (const role of ["left", "right", "rear"]) {
      const index = roles[role], adjacent = index == null ? UNKNOWN : adj[index];
      const lane = adjacent === "lane" ? true
        : ["neighbour", "street"].includes(adjacent) ? false : UNKNOWN;
      const zedge = index == null ? null : serverEdgeFor(pts, index, serverEdges);
      const family = zedge?.status === "derived" ? zedge.district_family : UNKNOWN;
      const zoningIsR = zedge?.status === "derived" ? zedge.zoning_is_r_district : UNKNOWN;
      const adjoinsR = lane === true || adjacent === "street" ? false
        : adjacent === "neighbour" && known(zoningIsR) ? zoningIsR : UNKNOWN;
      const yardType = lane === false && adjacent === "neighbour"
        ? neighbourYardType(pts, index, neighbours, laneLines, streetLines) : UNKNOWN;
      context.edges[role] = {
        district_family: family, adjoins_r_district: adjoinsR,
        lane_intervenes: lane, adjacent_site_yard_type: yardType,
      };
      const prefix = "edge." + role + ".";
      setState(states, prefix + "district_family", family,
        zedge?.status === "derived" ? "derived-from-map" : "unknown",
        zedge?.status === "derived" ? "server zoning polygon index · " + zedge.zoning_district
          : (zedge?.reason || "zoning edge sample unavailable"));
      setState(states, prefix + "adjoins_r_district", adjoinsR,
        known(adjoinsR) ? "derived-from-map" : "unknown",
        "server zoning family combined with client lane/street adjacency");
      setState(states, prefix + "lane_intervenes", lane,
        known(lane) ? "derived-from-map" : "unknown", "GEO.edgeAdjacency lane/parcel/street flow");
      setState(states, prefix + "adjacent_site_yard_type", yardType,
        known(yardType) ? "derived-from-map" : "unknown", "adjacent parcel edge classification");
    }

    const applicationFacts = ["building_form", "mixed_use_residential_building", "dwelling_unit_count",
      "all_units_non_stratified", "all_units_secured_residential_rental_tenure",
      "two_or_more_bedroom_unit_share_percent", "storey_three_and_above_use",
      "first_storey_street_facing_non_dwelling_fsr", "parking_area_geometry",
      "rear_yard_decrease_under_3_1_2_16_resolved_true", "distance_from_adjoining_site_m",
      "decreased_portion_width_m", "ultimate_exterior_side_property_line",
      "storey_elevation_relative_to_street_grade_m"];
    applicationFacts.forEach((name) => set(name, UNKNOWN, "declaration-required", "proposal/application declaration"));
    return { context, states };
  }

  function applyOverrides(context, states, declared) {
    for (const [path, value] of Object.entries(declared || {})) {
      if (value === "auto") continue;
      const previous = states[path] || { value: UNKNOWN, autoValue: UNKNOWN };
      if (path.startsWith("edge.")) {
        const [, edge, key] = path.split(".");
        if (context.edges?.[edge] && key) context.edges[edge][key] = value;
      } else context[path] = value;
      states[path] = { value, source: "declared", detail: "user override",
        autoValue: previous.autoValue };
    }
  }

  // Plan mode hands the adapter a study-area-wide context (parcel rings,
  // lane/street centrelines and the server's zoning adjacency for this lot)
  // instead of fetching per lot. Shaped like the /records rows the live path
  // reads, so everything after this point is the same code for both.
  const contextRows = (ctx) => [
    (ctx.parcels || []).map((ring) => ({ geom: { geometry: { type: "Polygon", coordinates: [ring] } } })),
    (ctx.lanes || []).map((geometry) => ({ geom: { geometry } })),
    (ctx.streets || []).map((geometry) => ({ geom: { geometry } })),
    ctx.server || null,
  ];

  async function prepare(site, proj, ctx) {
    PR = proj;
    const LF = window.LOTFRAME;          // shared lot reading (lotframe.js, loaded after this file)
    const { lng, lat } = site.click;
    const [parcelRows, laneRows, streetRows, server] = ctx ? contextRows(ctx) : await Promise.all([
      ods("property-parcel-polygons", { where: near(lng, lat, 140), limit: 100, order_by: LF.nearestFirst(lng, lat) }),
      ods("lanes", { where: near(lng, lat, 220), limit: 60, order_by: LF.nearestFirst(lng, lat) }),
      ods("public-streets", { where: near(lng, lat, 260), limit: 90, order_by: LF.nearestFirst(lng, lat) }),
      fetch(`/api/context?lng=${lng}&lat=${lat}`, { signal: AbortSignal.timeout(9000) })
        .then((r) => r.ok ? r.json() : null).catch(() => null),
    ]);
    const subjectRaw = GEO.ensureCCW(GEO.dropClosing(site.parcel.coords.map(ll2m)));
    const subjectSimplification = LF.simplify(subjectRaw);
    const pts = GEO.ensureCCW(subjectSimplification.pts);
    const neighbours = parcelRows
      .filter((row) => row.geom?.geometry?.type === "Polygon")
      .map((row) => {
        const raw = GEO.ensureCCW(GEO.dropClosing(row.geom.geometry.coordinates[0]).map(ll2m));
        const simplification = LF.simplify(raw);
        return { row, simplification, pts: GEO.ensureCCW(simplification.pts) };
      })
      .filter((n) => !GEO.pip(GEO.centroid(n.pts), pts));
    const laneLines = laneRows.flatMap((row) => GEO.lineCoords(row.geom?.geometry)).map((line) => line.map(ll2m));
    const streetLines = streetRows.flatMap((row) => GEO.lineCoords(row.geom?.geometry)).map((line) => line.map(ll2m));
    const wide = LF.resolveWideStreets(pts, GEO.edgeAdjacency(pts, neighbours.map((n) => n.pts), laneLines, streetLines),
      neighbours.map((n) => n.pts), streetLines);
    const ends = LF.resolveLaneEndFronts(pts, wide.adj, neighbours.map((n) => n.pts), streetLines, laneLines);
    const unmapped = LF.resolveUnmappedLanes(pts, ends.adj, neighbours.map((n) => n.pts), streetLines);
    const adj = unmapped.adj;
    const cls = GEO.classifyEdges(pts, adj, subjectSimplification);
    if (!cls.classes) return { classified: false, novelty: cls.novelty || [] };
    const frame = frameFor(pts, cls.front);
    if (!frame || !(frame.depth > 0)) return { classified: false, novelty: ["front-edge frame is degenerate"] };
    const roles = roleEdges(pts, cls.classes, frame);
    if (["front", "rear", "left", "right"].some((role) => roles[role] == null))
      return { classified: false, novelty: ["parcel edge roles do not resolve to front, rear, left and right"] };
    const derived = baseContext(pts, adj, cls.classes, roles, frame, neighbours, laneLines, streetLines, server);
    return { classified: true, pts, adj, classes: cls.classes, roles, frame,
      context: derived.context, states: derived.states, server,
      siteArea: subjectSimplification.siteArea ?? GEO.area(pts),     // the parcel's own area (LOTFRAME.simplify)
      notes: [subjectSimplification.note, ...wide.notes, ...ends.notes, ...unmapped.notes].filter(Boolean) };
  }

  function wallFactor(a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy) || 1;
    return 0.78 + 0.2 * (0.5 + 0.5 * ((dy / length) * 0.35 + (-dx / length) * -0.94));
  }

  // the storey bands as world faces, one building (bi = band index)
  function facesFor(build, frame, code) {
    const faces = [], floorLines = [];
    for (const [volumeIndex, volume] of build.vols.entries()) {
      const local = [[volume.x0, volume.y0], [volume.x1, volume.y0],
        [volume.x1, volume.y1], [volume.x0, volume.y1]];
      const ring = local.map(frame.toWorld);
      const isCom = volume.use === "non-dwelling-only";
      const color = colorOf(code, isCom);
      // (use: the band's own, for the isometric drawing's use colours — axon.js USE)
      const use = isCom ? "nondwelling" : "dwelling";
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        faces.push({ ring: [[a[0], a[1], volume.bottom], [b[0], b[1], volume.bottom],
          [b[0], b[1], volume.top], [a[0], a[1], volume.top]],
          color: shade(color, wallFactor(a, b)), bi: volumeIndex, use });
      }
      faces.push({ ring: ring.map((p) => [p[0], p[1], volume.top]),
        color: shade(color, 1.08), bi: volumeIndex, use });
      for (let storey = volume.k0; storey <= volume.k1; storey++) {
        const top = build.tops[storey - 1]?.top;
        if (top != null && top < build.topH)
          floorLines.push({ path: [...ring, ring[0]].map((p) => [p[0], p[1], top]),
            color: shade(color, 0.58) });
      }
    }
    return { faces, floorLines };
  }

  // the frontage in the street; the building's width, depth and height on
  // its own faces (labels.js): the top band's top face carries them
  function dimensionsFor(build, frame) {
    const top = build.vols.reduce((t, v) => (v.top > t.top ? v : t), build.vols[0]), g = build.tops[0];
    const B = { ring: [[top.x0, top.y0], [top.x1, top.y0], [top.x1, top.y1], [top.x0, top.y1]].map(frame.toWorld),
      z0: 0, z1: build.topH, roof: { type: "flat" } };
    return [LABELS.frontageDim(frame, { clause: build.density.clause }),
      ...LABELS.buildingDims(B, { width: C.R(g.x1 - g.x0, 1), depth: C.R(g.y1 - g.y0, 1), height: build.topH, clause: build.height.clause })];
  }

  function refreshScenario(sc, build) {
    const parcel = sc.c2c.parcel, path = sc.c2c.path, frame = sc.c2c.frame;
    const geometry = facesFor(build, frame, sc.c2c.eng.code);
    build.rows = sc.c2c.eng.checks(parcel, path, build, path.form);
    sc.faces = geometry.faces;
    sc.floor_lines = geometry.floorLines;
    sc.dimensions = dimensionsFor(build, frame);
    sc.faces_ll = null;
    sc.volumes = build.vols.map((v) => ({
      use: v.use === "non-dwelling-only" ? "non-dwelling" : "dwelling",
      color: colorOf(sc.c2c.eng.code, v.use === "non-dwelling-only"),
      height: v.top,
    }));
    const footprint = (build.tops[0].x1 - build.tops[0].x0) * (build.tops[0].y1 - build.tops[0].y0);
    sc.stats = { gfa_m2: build.gfa, fsr_achieved: C.R(build.gfaRaw / parcel.attrs.area, 3),
      height_m: build.topH, coverage_used: C.R(footprint / parcel.attrs.area, 3),
      units_est: known(parcel.context.dwelling_unit_count) ? parcel.context.dwelling_unit_count : null };
    sc.c2c.build = build;
    sc.c2c.rows = build.rows;
    sc.c2c.fails = build.rows.filter((row) => row.status === "fail").length;
    sc.c2c.dataNeeded = build.rows.filter((row) => row.status === "data-needed").length;
    return sc;
  }

  function toScenario(eng, path, scenario, build, parcel, frame, classes) {
    const sc = { id: path.id + "-" + scenario.id, label: scenario.title,
      tagline: "§" + path.clauses + " · " + (path.form === "r31" ? "rental mixed-use" : "use class"),
      compliance: null,
      c2c: { eng, build, parcel, frame, classes, path, srcScenario: clone(scenario), edited: false } };
    return withPlate(refreshScenario(sc, build));
  }

  // gizmo / Adjust edits (plate.js PLATE.bands) on the storey bands of the
  // current build: they move or push-pull inside the plates the core placed,
  // so the yards it resolved still hold (its rear rows read the required
  // rear it stored); floor area, ground floor area and commercial unit
  // frontage are re-derived and the core's checks re-run. A storey edit
  // (edit below) rebuilds from the core and starts the bands afresh.
  function replated(build, bands) {
    const vols = build.vols.map((v, i) => {
      const e = bands[i];
      return { ...v, x0: e.x0, y0: e.y0, x1: e.x1, y1: e.y1, w: C.R(e.x1 - e.x0), d: C.R(e.y1 - e.y0) };
    });
    const tops = build.tops.map((s) => {
      const v = vols.find((x) => s.k >= x.k0 && s.k <= x.k1) || vols[0];
      return { ...s, x0: v.x0, x1: v.x1, y0: v.y0, y1: v.y1 };
    });
    let gfa = 0, nonDwelling = 0, dwelling = 0;
    for (const s of tops) {
      const ar = Math.max(0, s.x1 - s.x0) * Math.max(0, s.y1 - s.y0);
      gfa += ar;
      if (s.use === "dwelling") dwelling += ar; else nonDwelling += ar;
    }
    const g = tops[0], groundGfa = g.use === "non-dwelling-only" ? (g.x1 - g.x0) * (g.y1 - g.y0) : 0;
    const comWidth = build.scen.comFloors
      ? Math.max(...tops.filter((s) => s.use === "non-dwelling-only").map((s) => s.x1 - s.x0)) : 0;
    return { ...build, vols, tops, gfa: C.R(gfa, 1), gfaRaw: gfa, gfaNonDwelling: C.R(nonDwelling, 1),
      gfaDwelling: C.R(dwelling, 1), groundGfa: C.R(groundGfa, 1), groundGfaRaw: groundGfa,
      groundDepth: C.R(g.y1 - g.y0),
      maxCommercialUnitFrontage: build.commercialUnits ? C.R(comWidth / build.commercialUnits) : null,
      rearBands: (build.rearBands || []).map((r, i) => ({ ...r, setback: C.R(build.dLot - tops[i].y1) })) };
  }
  function withPlate(sc) {
    if (!window.PLATE) return sc;
    const build = sc.c2c.build;
    return PLATE.bands(sc, { frame: sc.c2c.frame, name: "Principal building", storeys: build.tops.length,
      height: build.height && build.height.cap,
      bands: build.vols.map((v) => ({ x0: v.x0, y0: v.y0, x1: v.x1, y1: v.y1, bottom: v.bottom, top: v.top })),
      replate: (s, bands) => refreshScenario(s, replated(build, bands)) });
  }

  function pathwayList(eng, parcel, frame, ir, classes) {
    const C = eng.C, flat = [], pathways = [];
    for (const path of ir.pathways) {
      const ev = C.evalPathway(path, parcel);
      const entry = { id: path.id, name: path.name, cat: path.cat, regime: path.regime,
        clauses: path.clauses, channel: path.channel, status: ev.status, detail: path.note || "",
        // normalized to the shared contract: RelaxRef[] (docs/02_schemas.md)
        relaxAvailable: Array.isArray(ev.relaxAvailable) ? clone(ev.relaxAvailable)
          : ev.relaxAvailable === true && ev.relaxRef ? [clone(ev.relaxRef)] : [],
        unknowns: ev.unknowns.map((item) => ({ label: item.label, clause: item.clause })),
        fails: ev.fails.map((item) => `${item.label} is ${item.value}; requires ${item.req} (§${item.clause})`),
        scenIdx: [], advisoryCount: 0, dataNeeded: 0 };
      if (["outright", "conditional"].includes(ev.status)) {
        for (const scenario of C.scenariosFor(path)) {
          const build = eng.build(parcel, scenario, path.form, path);
          if (build.err) {
            entry.nofit = (entry.nofit || []).concat(build.err);
            continue;
          }
          const sc = toScenario(eng, path, scenario, build, parcel, frame, classes);
          entry.dataNeeded = Math.max(entry.dataNeeded, sc.c2c.dataNeeded);
          entry.scenIdx.push(flat.length);
          flat.push(sc);
        }
      }
      entry.advisoryCount = ir.uncompiled.filter((item) => item.clause === "1.1" || item.clause === "2.1"
        || item.clause === "2.2.4" || item.clause === "5.1"
        || item.clause.startsWith(path.form === "r31" ? "3.1" : "3.2")).length;
      pathways.push(entry);
    }
    const atlas = pathways.map((entry) => ({ name: entry.name, cat: entry.cat, clauses: entry.clauses,
      text: entry.status === "unknown" ? "Data needed"
        : entry.status === "fail" ? "Ineligible"
        : entry.nofit && !entry.scenIdx.length ? "Passes route · no geometry fit"
        : entry.dataNeeded ? "Modeled · checks need data" : "Modeled · fits",
      cls: entry.status === "fail" || (entry.nofit && !entry.scenIdx.length) ? "bad"
        : entry.status === "unknown" || entry.dataNeeded ? "cond" : "ok" }));
    return { flat, pathways, atlas };
  }

  // ctx (optional): plan mode's pre-fetched map context — see contextRows. With
  // it the call is self-contained and bypasses the per-site cache.
  async function enhance(site, proj, declared, ctx) {
    const eng = ENGINES[site.district];
    if (!eng) return { classified: false, novelty: ["district " + site.district + " is outside the C-2 family cores"] };
    const C = eng.C, D = eng.D;
    const ir = await loadIR(eng);
    let prepared;
    if (ctx) prepared = await prepare(site, proj, ctx);
    else {
      const key = siteKey(site);
      if (!cache || cache.key !== key) { cache = await prepare(site, proj); cache.key = key; }
      prepared = cache;
    }
    if (!prepared.classified) return { classified: false, novelty: prepared.novelty || [] };
    const context = clone(prepared.context), states = clone(prepared.states);
    applyOverrides(context, states, declared);
    const parcel = { label: site.parcel.address || "site", pts: prepared.frame.localPts,
      attrs: { frontage: C.R(prepared.frame.frontage), depth: C.R(prepared.frame.depth),
        area: C.R(prepared.siteArea, 1) }, context };
    const qualification = C.deriveQualification(parcel);
    states.qualifies_for_section_3_1 = { value: qualification.value,
      source: "deterministic-derived", detail: "§" + ir.context_contract.derived_context_fields.qualifies_for_section_3_1.clause,
      autoValue: qualification.value };
    const result = pathwayList(eng, parcel, prepared.frame, ir, prepared.classes);
    return { classified: true, parcel, context, factStates: states,
      scenarios: result.flat, pathways: result.pathways, atlas: result.atlas,
      schedLabel: eng.code + " · " + ir.source.edition + " schedule · " + eng.status.label,
      mapNotes: prepared.notes || [],
      status: { ...eng.status, district: eng.code },
      contextUi: D.context_ui, advisories: ir.uncompiled,
      signals: C.detector(parcel, ir.pathways.find((path) => path.form === "r31")),
      edgeRoles: clone(prepared.roles), serverContext: prepared.server, ir };
  }

  function edit(sc, kind, value) {
    const { C, D } = sc.c2c.eng, current = sc.c2c.build;
    let scenario = kind === "reset" ? clone(sc.c2c.srcScenario) : clone(current.scen);
    if (kind === "res") scenario.resFloors = Math.max(0, scenario.resFloors + value);
    if (kind === "ground") {
      const rule = C.rule("r31-principal-height");
      const high = rule.effect.branches[0].when.first_storey_street_facing_non_dwelling_floor_to_floor_m_gte;
      const low = D.scenarios.find((s) => s.id === "r31-six-low").groundH;
      scenario.groundH = value === "high" ? high : low;
    }
    const build = sc.c2c.eng.build(sc.c2c.parcel, scenario, sc.c2c.path.form, sc.c2c.path);
    if (build.err) { sc.c2c.editError = build.err; return sc; }
    sc.c2c.edited = kind !== "reset";
    sc.c2c.editError = null;
    return withPlate(refreshScenario(sc, build));
  }

  function editorOptions(sc) {
    if (!sc?.c2c || sc.c2c.path.form !== "r31") return null;
    const { C, D } = sc.c2c.eng;
    const rule = C.rule("r31-principal-height");
    return { highGround: rule.effect.branches[0].when.first_storey_street_facing_non_dwelling_floor_to_floor_m_gte,
      lowGround: D.scenarios.find((s) => s.id === "r31-six-low").groundH,
      clause: rule.clause };
  }

  return { supports, enhance, edit, editorOptions,
    contextUI: (code) => (ENGINES[code] || anyEngine).D.context_ui,
    meta: (code) => (ENGINES[code] || anyEngine).D.meta,
    status: (code) => ENGINES[code] && ENGINES[code].status };
})();

if (typeof module !== "undefined") module.exports = window.C2C;
