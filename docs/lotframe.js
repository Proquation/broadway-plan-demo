/* Map plumbing shared by the district adapters that drive their engine in a
   front-edge frame (c2a.js, c2.js, i2.js): take plan mode's study-area
   context or fetch the lot's own (parcels, lanes, streets, server zoning
   adjacency), classify its edges (GEO, geo7.js), build the frame, resolve
   edge roles. The same steps as c2c.js's prepare, which predates this file.
   No zoning logic lives here: thresholds and clause ids stay in each
   district's vendored core.

   Classic script; relies on GEO (vendor/geo7.js). */

window.LOTFRAME = (() => {
  const UNKNOWN = "unknown";
  const ODS = "https://opendata.vancouver.ca/api/explore/v2.1/catalog/datasets";
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  let cache = null;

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

  // ---- lot reading, shared with r11.js and c2c.js (their own prepare calls
  // these at run time). Each step only acts where the strict path already
  // failed, so a lot that classified before reads exactly as before; every
  // relaxation is reported in `notes`, which the panel shows.

  // Simplification: geo7's strict guard first (5 cm, 0.05 % / 0.5 m2). A
  // boundary it rejects is retried once with a looser guard — vertices still
  // within 10 cm, area within 0.25 % / 2 m2 — far below zoning precision.
  // A curved or bent front (crescents, curving streets: 2419 McMullen Av,
  // 4388 Pine Crescent) needs more: a last tier straightens it within 40 cm
  // and 1 % / 8 m² of area (an arc of 20-25 m turning 6-7° bows 0.3-0.35 m
  // off its chord), so the rulepacks read the lot instead of handing it to
  // the Massing Atlas; the note gives the shift and the area change.
  const LOOSE = { tol: 0.10, ratio: 0.0025, m2: 2.0 };
  const ARC = { tol: 0.40, ratio: 0.01, m2: 8.0 };
  function simplify(raw) {
    const strict = GEO.simplifyRingDetailed(raw);
    if (!strict.rejected) return strict;
    // A looser tier can move the area by up to 2 / 8 m², enough to carry a lot
    // across a site-area minimum (R1-1 306 m²): siteArea keeps the parcel's
    // own area for the rulepacks' area gates and FSR, the straightened ring
    // only shapes the frame and the yards.
    const tell = (s, what) => `${what} (vertex shift ${s.maxDeviation.toFixed(2)} m, ` +
      `area ${s.areaAfter >= s.areaBefore ? "+" : "−"}${s.areaDelta.toFixed(2)} m², ${(s.areaDeltaRatio * 100).toFixed(3)} %); ` +
      "the strict guard (5 cm, 0.05 % / 0.5 m²) refused it. Site-area rules use the parcel's own area, " +
      `${s.areaBefore.toFixed(1)} m².`;
    const loose = GEO.simplifyRingDetailed(raw, undefined, LOOSE.tol, LOOSE.ratio, LOOSE.m2);
    if (!loose.rejected) {
      loose.note = tell(loose, "Boundary simplified with the looser guard"); loose.siteArea = loose.areaBefore;
      return loose;
    }
    const arc = GEO.simplifyRingDetailed(raw, undefined, ARC.tol, ARC.ratio, ARC.m2);
    if (arc.rejected) return strict;
    arc.note = tell(arc, "Curved or bent boundary straightened within 40 cm (a straightened line may sit up to that much off the real curve)");
    arc.siteArea = arc.areaBefore;
    return arc;
  }

  // Wide rights-of-way: geo7 calls an edge a street only when a centreline is
  // within 18 m. On arterials (Cambie, Broadway, Marine Drive ...) the
  // centreline is 20-35 m out. An edge left "unknown" is read as a street when
  // a roughly parallel centreline lies within WIDE_STREET_M outward and no
  // parcel stands in between.
  const WIDE_STREET_M = 35;
  function resolveWideStreets(pts, adj, neighbourRings, streetLines) {
    const out = adj.slice(), notes = [];
    const ce = GEO.centroid(pts);
    adj.forEach((kind, i) => {
      if (kind !== "unknown") return;
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const d = sub(b, a), L = Math.hypot(d[0], d[1]) || 1, u = [d[0] / L, d[1] / L];
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      let n = [-u[1], u[0]];
      if (dot(n, sub(m, ce)) < 0) n = [-n[0], -n[1]];
      let best = Infinity;
      for (const line of streetLines) for (let k = 0; k < line.length - 1; k++) {
        const s = sub(line[k + 1], line[k]), sl = Math.hypot(s[0], s[1]);
        if (sl < 1e-6 || Math.abs(dot(u, s)) / sl < Math.cos(25 * Math.PI / 180)) continue;   // not parallel
        const dist = GEO.distPtSeg(m, line[k], line[k + 1]);
        // the centreline must lie on the outward side, not behind the lot
        const t = Math.max(0, Math.min(1, dot(sub(m, line[k]), s) / (sl * sl)));
        const q = [line[k][0] + s[0] * t, line[k][1] + s[1] * t];
        if (dot(sub(q, m), n) > 0 && dist < best) best = dist;
      }
      if (!(best <= WIDE_STREET_M)) return;
      for (let t = 1; t < best - 1; t += 1.5) {
        const probe = [m[0] + n[0] * t, m[1] + n[1] * t];
        if (neighbourRings.some((r) => GEO.pip(probe, r))) return;
      }
      out[i] = "street";
      notes.push(`Edge ${i} read as a street across a wide right-of-way: centreline ${Math.round(best * 10) / 10} m out, ` +
        "no parcel in between (the edge classifier reaches 18 m).");
    });
    return { adj: out, notes };
  }

  // Lane-end fronts: beside a side lane, the lane's centreline runs out to the
  // street, so at the lot's front its end lies nearer than the street's
  // centreline and geo7 reads the front as a lane (2650 Turner St, 2915 E
  // Broadway) — the lot then has no street edge and is refused. On such a
  // lot only, a "lane" edge whose nearest lane runs ACROSS it (over 60° to the
  // edge) is read as a street when resolveWideStreets would: a roughly
  // parallel street centreline within its reach outward, no parcel between.
  // The nearest lane point must lie beyond the edge's ends (the lane runs past
  // the lot's side), never in front of the edge, where a lane meets the lot
  // head-on.
  function resolveLaneEndFronts(pts, adj, neighbourRings, streetLines, laneLines) {
    if (adj.includes("street") || !adj.includes("lane")) return { adj, notes: [] };
    const across = (i) => {
      const a = pts[i], b = pts[(i + 1) % pts.length], d = sub(b, a), L = Math.hypot(d[0], d[1]) || 1;
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      let near = null;
      for (const line of laneLines) for (let k = 0; k < line.length - 1; k++) {
        const s = sub(line[k + 1], line[k]), sl2 = dot(s, s);
        const t = sl2 > 1e-12 ? Math.max(0, Math.min(1, dot(sub(m, line[k]), s) / sl2)) : 0;
        const q = [line[k][0] + s[0] * t, line[k][1] + s[1] * t];
        const dist = Math.hypot(q[0] - m[0], q[1] - m[1]);
        if (!near || dist < near.dist) near = { dist, s, q };
      }
      if (!near) return false;
      const sl = Math.hypot(near.s[0], near.s[1]) || 1;
      const along = dot(sub(near.q, a), d) / L;                  // where the lane point falls along the edge
      return Math.abs(dot(d, near.s)) / (L * sl) < 0.5 && (along < 0 || along > L);
    };
    const cand = adj.map((k, i) => (k === "lane" && across(i) ? "unknown" : k));
    if (!cand.includes("unknown")) return { adj, notes: [] };
    const wide = resolveWideStreets(pts, cand, neighbourRings, streetLines);
    const out = adj.slice(), notes = [];
    wide.adj.forEach((k, i) => {
      if (adj[i] !== "lane" || cand[i] !== "unknown" || k !== "street") return;
      out[i] = "street";
      notes.push(`Edge ${i} read as the street front: the lane beside the lot runs out to the street across this edge, ` +
        "so its end lay nearer than the street's centreline (" + wide.notes.find((n) => n.startsWith(`Edge ${i} `))
          .replace(/^Edge \d+ read as a street across a wide right-of-way: /, "").replace(/\.$/, "") + ").");
    });
    return { adj: out, notes };
  }

  // Unmapped lanes: the City's lanes layer misses some lanes. Behind 3658 W
  // 11th Av the parcels across stand 6.25 m off the rear line, with no lane
  // geometry within 40 m and the nearest street centreline 47 m out, so geo7
  // leaves the edge "unknown" and the lot is refused. An edge is read as a
  // lane when, probing straight out at 1/4, 1/2 and 3/4 of its length:
  //  - the parcels across begin LANE_GAP.min-max out at every probe, at gaps
  //    within LANE_GAP.spread of each other (a strip of constant width);
  //  - the edge stands opposite the lot's front — the shorter of its other
  //    street edges, as geo7 picks the front of a corner lot — since lanes
  //    run behind the lots: a gap beside a lot (a walkway, a missing
  //    neighbour, the interior side across from a corner lot's flanking
  //    street) never qualifies;
  //  - the gap is not inside a mapped street (no centreline within
  //    LANE_GAP.streetClear of its middle) and runs on past at least one end
  //    of the edge (a lane continues behind the neighbours, though it may end
  //    at a T or a dead end beside the lot; a closed pocket does not).
  // Widths: Vancouver lanes are 20 ft (6.10 m) as a rule, some 16 ft (4.88 m)
  // or 24 ft (7.32 m). A parcel nearer than 4.5 m was already a neighbour to
  // geo7; 8 m is geo7's own LANE_MAX, far under a 66 ft (20.1 m) street.
  // Candidates: edges still "unknown", and a lane edge geo7 took for a street
  // only because a CROSS street's centreline is within 18 m of its midpoint
  // (corner lots of such blocks: no parallel centreline in reach). Such a lot
  // has two opposite street edges, which geo7 refuses, so a lot that read
  // before reads as before.
  const LANE_GAP = { min: 4.5, max: 8.0, spread: 0.75, oppositeDeg: 25, streetReach: 18, streetClear: 10, extend: 4 };
  function resolveUnmappedLanes(pts, adj, neighbourRings, streetLines) {
    const out = adj.slice(), notes = [], G = LANE_GAP, n = pts.length, ce = GEO.centroid(pts);
    const at = (p, v, t) => [p[0] + v[0] * t, p[1] + v[1] * t];
    const edgeAt = (i) => {
      const a = pts[i], b = pts[(i + 1) % n], d = sub(b, a), L = Math.hypot(d[0], d[1]) || 1;
      const u = [d[0] / L, d[1] / L], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      let o = [-u[1], u[0]];
      if (dot(o, sub(m, ce)) < 0) o = [-o[0], -o[1]];        // outward, as geo7 and resolveWideStreets
      return { i, a, b, d, L, u, m, o };
    };
    const inParcel = (p) => neighbourRings.some((r) => GEO.pip(p, r));
    const firstParcel = (p, o) => {
      for (let t = 0.1; t <= G.max + 1e-9; t += 0.1) if (inParcel(at(p, o, t))) return t;
      return null;
    };
    const segs = (fn) => streetLines.some((line) => line.slice(0, -1).some((p, k) => fn(p, line[k + 1])));
    // a roughly parallel street centreline on the outward side within reach: a real street
    const parallelStreet = (e) => segs((p, q) => {
      const s = sub(q, p), sl2 = dot(s, s);
      if (sl2 < 1e-12 || Math.abs(dot(e.u, s)) / Math.sqrt(sl2) < Math.cos(25 * Math.PI / 180)) return false;
      const c = at(p, s, Math.max(0, Math.min(1, dot(sub(e.m, p), s) / sl2)));
      return dot(sub(c, e.m), e.o) > 0 && Math.hypot(...sub(c, e.m)) < G.streetReach;
    });
    const streets = adj.map((k, i) => (k === "street" ? edgeAt(i) : null)).filter(Boolean);
    adj.forEach((kind, i) => {
      if (kind !== "unknown" && kind !== "street") return;
      const e = edgeAt(i);
      if (e.L < 2) return;
      if (kind === "street" && parallelStreet(e)) return;
      const front = streets.filter((s) => s.i !== i && s.L >= 2).reduce((a, s) => (a == null || s.L < a.L ? s : a), null);
      if (!front || dot(front.o, e.o) > -Math.cos(G.oppositeDeg * Math.PI / 180)) return;
      const gaps = [0.25, 0.5, 0.75].map((f) => firstParcel(at(e.a, e.d, f), e.o));
      if (gaps.some((g) => g == null || g < G.min)) return;
      if (Math.max(...gaps) - Math.min(...gaps) > G.spread) return;
      const half = gaps[1] / 2;
      if (segs((p, q) => GEO.distPtSeg(at(e.m, e.o, half), p, q) < G.streetClear)) return;
      if ([at(e.a, e.u, -G.extend), at(e.b, e.u, G.extend)].every((p) => inParcel(at(p, e.o, half)))) return;
      out[i] = "lane";
      notes.push(`Edge ${i} read as a lane missing from the City's lanes layer: the parcels across begin ` +
        `${Math.round(gaps[1] * 10) / 10} m out along the whole edge, a lane's width` +
        (kind === "street" ? " (geo7 took it for a street from a cross street's centreline nearby)" : "") +
        "; lane-dependent rules (rear lane, laneway house) follow from this reading.");
    });
    return { adj: out, notes };
  }

  // Open Data rows near a point, nearest first: /records stops at `limit`
  // rows, and without an order it could drop a lot's own neighbours.
  const nearestFirst = (lng, lat) => `distance(geo_point_2d, geom'POINT(${lng} ${lat})')`;

  // plan mode's study-area context, shaped like the /records rows the live path reads
  const contextRows = (ctx) => [
    (ctx.parcels || []).map((ring) => ({ geom: { geometry: { type: "Polygon", coordinates: [ring] } } })),
    (ctx.lanes || []).map((geometry) => ({ geom: { geometry } })),
    (ctx.streets || []).map((geometry) => ({ geom: { geometry } })),
    ctx.server || null,
  ];

  function edgeMid(pts, i) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  }

  function frameFor(pts, frontIndex) {
    const origin = pts[frontIndex], end = pts[(frontIndex + 1) % pts.length];
    const d = sub(end, origin), frontage = Math.hypot(d[0], d[1]);
    if (!(frontage > 0)) return null;
    const ux = [d[0] / frontage, d[1] / frontage];
    const inward = [-ux[1], ux[0]]; // CCW ring: parcel interior is left of the front edge
    const toLocal = (p) => { const q = sub(p, origin); return [dot(q, ux), dot(q, inward)]; };
    const toWorld = ([x, y]) => [origin[0] + ux[0] * x + inward[0] * y,
      origin[1] + ux[1] * x + inward[1] * y];
    const localPts = pts.map(toLocal);
    return { origin, ux, inward, frontage, depth: Math.max(...localPts.map((p) => p[1])),
      localPts, toLocal, toWorld };
  }

  // front / rear / left / right edge indices (left = low x in the front frame)
  function roleEdges(pts, classes, frame) {
    const roles = { front: classes.indexOf("front_street"), rear: null, left: null, right: null };
    const localMid = (i) => frame.toLocal(edgeMid(pts, i));
    const rear = classes.map((value, i) => ({ value, i, mid: localMid(i) }))
      .filter((x) => x.value === "rear_lane").sort((a, b) => b.mid[1] - a.mid[1]);
    if (rear.length) roles.rear = rear[0].i;
    const len = (i) => Math.hypot(...sub(pts[(i + 1) % pts.length], pts[i]));
    classes.forEach((value, i) => {
      if (i === roles.front || i === roles.rear) return;
      const key = localMid(i)[0] <= frame.frontage / 2 ? "left" : "right";
      if (roles[key] == null || len(i) > len(roles[key])) roles[key] = i;
    });
    return roles;
  }

  // Bearing is an interpretation aid, not a zoning threshold: within one
  // octant of a cardinal axis counts as that general orientation.
  function orientation(frame) {
    const axis = ((Math.atan2(frame.ux[0], frame.ux[1]) * 180 / Math.PI) + 360) % 180;
    const northSouth = Math.min(axis, 180 - axis), eastWest = Math.abs(axis - 90);
    return { value: northSouth <= 22.5 ? "generally-north-south" : eastWest <= 22.5 ? "generally-east-west" : "other",
      bearing: Math.round(axis * 10) / 10 };
  }

  function serverEdgeFor(lot, index) {
    // degenerate edges come back without a midpoint (server.py _parcel_edge_zoning_context)
    const serverEdges = (lot.server?.zoning_adjacency?.edges || []).filter((edge) => edge.midpoint);
    if (!serverEdges.length) return null;
    const m = edgeMid(lot.pts, index);
    const ranked = serverEdges.map((edge) => ({ edge,
      dist: Math.hypot(...sub(lot.ll2m(edge.midpoint), m)) })).sort((a, b) => a.dist - b.dist);
    return ranked[0] && ranked[0].dist <= 3 ? ranked[0].edge : null;
  }
  // the district code across an edge from the server's zoning samples, or unknown
  function edgeDistrict(lot, index) {
    const z = serverEdgeFor(lot, index);
    return z && z.status === "derived" ? z.zoning_district : UNKNOWN;
  }
  // lane between the lot and whatever is across the edge (true / false / unknown)
  function laneIntervenes(lot, index) {
    const adjacent = lot.adj[index];
    return adjacent === "lane" ? true : adjacent === "neighbour" || adjacent === "street" ? false : UNKNOWN;
  }

  // Which yard of the neighbouring lot faces this edge — only when that lot
  // can itself be edge-classified; anything ambiguous stays unknown.
  function neighbourYardType(lot, edgeIndex) {
    const { pts, neighbours, laneLines, streetLines } = lot;
    if (edgeIndex == null) return UNKNOWN;
    const a = pts[edgeIndex], b = pts[(edgeIndex + 1) % pts.length];
    const mid = edgeMid(pts, edgeIndex), ce = GEO.centroid(pts);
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
    const others = [pts, ...neighbours.filter((n) => n !== neighbour).map((n) => n.pts)];
    const adj = GEO.edgeAdjacency(neighbour.pts, others, laneLines, streetLines);
    const cls = GEO.classifyEdges(neighbour.pts, adj, neighbour.simplification);
    if (!cls.classes) return UNKNOWN;
    const ranked = neighbour.pts.map((p, i) => ({ i,
      d: GEO.distPtSeg(mid, p, neighbour.pts[(i + 1) % neighbour.pts.length]) })).sort((x, y) => x.d - y.d);
    if (!ranked.length || (ranked[1] && Math.abs(ranked[0].d - ranked[1].d) < 0.2)) return UNKNOWN;
    const klass = cls.classes[ranked[0].i];
    return klass === "front_street" ? "front" : klass === "rear_lane" ? "rear"
      : klass && klass.startsWith("side_") ? "side" : UNKNOWN;
  }

  async function build(site, proj, ctx) {
    const ll2m = ([lng, lat]) => [(lng - proj.lng0) * proj.mx, (lat - proj.lat0) * proj.my];
    const { lng, lat } = site.click;
    const [parcelRows, laneRows, streetRows, server] = ctx ? contextRows(ctx) : await Promise.all([
      ods("property-parcel-polygons", { where: near(lng, lat, 140), limit: 100, order_by: nearestFirst(lng, lat) }),
      ods("lanes", { where: near(lng, lat, 220), limit: 60, order_by: nearestFirst(lng, lat) }),
      ods("public-streets", { where: near(lng, lat, 260), limit: 90, order_by: nearestFirst(lng, lat) }),
      fetch(`/api/context?lng=${lng}&lat=${lat}`, { signal: AbortSignal.timeout(9000) })
        .then((r) => r.ok ? r.json() : null).catch(() => null),
    ]);
    const subjectSimplification = simplify(GEO.ensureCCW(GEO.dropClosing(site.parcel.coords.map(ll2m))));
    const pts = GEO.ensureCCW(subjectSimplification.pts);
    const neighbours = parcelRows
      .filter((row) => row.geom?.geometry?.type === "Polygon")
      .map((row) => {
        const simplification = simplify(
          GEO.ensureCCW(GEO.dropClosing(row.geom.geometry.coordinates[0]).map(ll2m)));
        return { simplification, pts: GEO.ensureCCW(simplification.pts) };
      })
      .filter((n) => !GEO.pip(GEO.centroid(n.pts), pts));
    const laneLines = laneRows.flatMap((row) => GEO.lineCoords(row.geom?.geometry)).map((line) => line.map(ll2m));
    const streetLines = streetRows.flatMap((row) => GEO.lineCoords(row.geom?.geometry)).map((line) => line.map(ll2m));
    const wide = resolveWideStreets(pts, GEO.edgeAdjacency(pts, neighbours.map((n) => n.pts), laneLines, streetLines),
      neighbours.map((n) => n.pts), streetLines);
    const ends = resolveLaneEndFronts(pts, wide.adj, neighbours.map((n) => n.pts), streetLines, laneLines);
    const unmapped = resolveUnmappedLanes(pts, ends.adj, neighbours.map((n) => n.pts), streetLines);
    const adj = unmapped.adj;
    // what the map read, kept on an unclassified lot for fallbackFrame
    const reading = { pts, adj, neighbours, laneLines, streetLines, server, ll2m,
      area: subjectSimplification.siteArea ?? GEO.area(pts),
      notes: [subjectSimplification.note, ...wide.notes, ...ends.notes, ...unmapped.notes].filter(Boolean) };
    const cls = GEO.classifyEdges(pts, adj, subjectSimplification);
    if (!cls.classes) return { classified: false, novelty: cls.novelty || [], reading };
    const frame = frameFor(pts, cls.front);
    if (!frame || !(frame.depth > 0)) return { classified: false, novelty: ["front-edge frame is degenerate"], reading };
    const lot = { ...reading, classified: true, classes: cls.classes, frame };
    lot.roles = roleEdges(pts, cls.classes, frame);
    return lot;
  }

  // ---- fitting a rectangle into the lot, and a frame for a lot the edge
  // classifier leaves unread. Used by the Massing Atlas only (atlas.js): its
  // massing is an unreviewed research prototype on a rectangle, so it may sit
  // on a lot no compiled engine reads. Geometry only — no edge roles are
  // invented for an engine, and every use is reported by the caller.

  // a frame with the given origin and x axis (interior to the left, as frameFor)
  function makeFrame(pts, origin, ux, frontage) {
    const inward = [-ux[1], ux[0]];
    const toLocal = (p) => { const q = sub(p, origin); return [dot(q, ux), dot(q, inward)]; };
    const toWorld = ([x, y]) => [origin[0] + ux[0] * x + inward[0] * y, origin[1] + ux[1] * x + inward[1] * y];
    const localPts = pts.map(toLocal);
    return { origin, ux, inward, frontage, depth: Math.max(...localPts.map((p) => p[1])), localPts, toLocal, toWorld };
  }

  // Liang-Barsky: does segment ab meet the box?
  function segHitsBox(a, b, x0, y0, x1, y1) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    let t0 = 0, t1 = 1;
    for (const [p, q] of [[-dx, a[0] - x0], [dx, x1 - a[0]], [-dy, a[1] - y0], [dy, y1 - a[1]]]) {
      if (Math.abs(p) < 1e-12) { if (q < 0) return false; continue; }
      const t = q / p;
      if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
    }
    return t0 <= t1;
  }
  // an axis-aligned rectangle lies in the (simple) polygon: corners in or on
  // the outline, and no outline edge passes through its interior
  function rectInside(r, poly) {
    const n = poly.length, tol = 0.01;
    const inOrOn = (p) => GEO.pip(p, poly) || poly.some((a, i) => GEO.distPtSeg(p, a, poly[(i + 1) % n]) <= tol);
    if (![[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]].every(inOrOn)) return false;
    for (let i = 0; i < n; i++)
      if (segHitsBox(poly[i], poly[(i + 1) % n], r.x0 + tol, r.y0 + tol, r.x1 - tol, r.y1 - tol)) return false;
    return true;
  }

  // The largest axis-aligned rectangle inside a polygon given in frame
  // coordinates (y = 0 the street side): a raster of cells wholly inside the
  // outline, the maximal rectangle over it, preferring among rectangles within
  // 85 % of the largest the one nearest the street, then each side grown back
  // to the outline. Null when nothing fits.
  function largestRect(poly) {
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
    const X0 = Math.min(...xs), Y0 = Math.min(...ys), W = Math.max(...xs) - X0, D = Math.max(...ys) - Y0;
    const c = Math.max(0.25, Math.max(W, D) / 200);
    const nx = Math.floor(W / c), ny = Math.floor(D / c), n = poly.length;
    if (nx < 1 || ny < 1) return null;
    const clear = c * Math.SQRT1_2 + 1e-6, ok = new Uint8Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const p = [X0 + (i + 0.5) * c, Y0 + (j + 0.5) * c];
      if (!GEO.pip(p, poly)) continue;
      let dmin = Infinity;
      for (let k = 0; k < n && dmin >= clear; k++) dmin = Math.min(dmin, GEO.distPtSeg(p, poly[k], poly[(k + 1) % n]));
      if (dmin >= clear) ok[j * nx + i] = 1;
    }
    // every maximal rectangle ending on each row (largest rectangle in a histogram)
    const h = new Int32Array(nx);
    const scan = (visit) => {
      h.fill(0);
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) h[i] = ok[j * nx + i] ? h[i] + 1 : 0;
        const stack = [];
        for (let i = 0; i <= nx; i++) {
          const cur = i < nx ? h[i] : 0;
          while (stack.length && h[stack[stack.length - 1]] >= cur) {
            const height = h[stack.pop()], left = stack.length ? stack[stack.length - 1] + 1 : 0;
            if (height) visit(left, i - 1, j - height + 1, j);
          }
          stack.push(i);
        }
      }
    };
    let best = 0, pick = null;
    scan((l, r, b, t) => { best = Math.max(best, (r - l + 1) * (t - b + 1)); });
    if (!best) return null;
    scan((l, r, b, t) => {
      const a = (r - l + 1) * (t - b + 1);
      if (a >= 0.85 * best && (!pick || b < pick.b || (b === pick.b && a > pick.a))) pick = { l, r, b, t, a };
    });
    const rect = { x0: X0 + pick.l * c, x1: X0 + (pick.r + 1) * c, y0: Y0 + pick.b * c, y1: Y0 + (pick.t + 1) * c };
    for (const [key, sign] of [["y0", -1], ["x0", -1], ["x1", 1], ["y1", 1]]) {
      let lo = 0, hi = 2 * c;
      for (let it = 0; it < 14; it++) {
        const mid = (lo + hi) / 2;
        if (rectInside({ ...rect, [key]: rect[key] + sign * mid }, poly)) lo = mid; else hi = mid;
      }
      rect[key] += sign * lo;
    }
    return rect;
  }

  function hull(pts) {
    const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = (list) => list.reduce((h, q) => {
      while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop();
      h.push(q); return h;
    }, []);
    const lower = half(p), upper = half(p.slice().reverse());
    return lower.slice(0, -1).concat(upper.slice(0, -1));
  }

  // A frame for an unclassified lot: x along a side of the lot's minimum-area
  // rectangle, y = 0 on the side facing the street. The street side is the
  // one whose edges carry the most street frontage (the shorter of two street
  // sides, as on a corner lot); with no street edge, the side facing the
  // nearest street centreline within NEAR_STREET_M, else the shorter side.
  // Pseudo roles (the longest edge facing each side) feed the Atlas context;
  // they are not edge classes.
  const NEAR_STREET_M = 60;
  const outwardOf = (pts, i) => {
    const d = sub(pts[(i + 1) % pts.length], pts[i]), L = Math.hypot(d[0], d[1]) || 1;
    return [d[1] / L, -d[0] / L];          // CCW ring: outside is to the right
  };
  function fallbackFrame(reading) {
    const { pts, adj, streetLines } = reading;
    const H = hull(pts);
    let mrr = null;
    for (let i = 0; i < H.length; i++) {
      const d = sub(H[(i + 1) % H.length], H[i]), L = Math.hypot(d[0], d[1]);
      if (L < 1e-6) continue;
      const u = [d[0] / L, d[1] / L], v = [-u[1], u[0]];
      const xs = H.map((p) => dot(p, u)), ys = H.map((p) => dot(p, v));
      const W = Math.max(...xs) - Math.min(...xs), D = Math.max(...ys) - Math.min(...ys);
      if (!mrr || W * D < mrr.W * mrr.D) mrr = { u, v, W, D };
    }
    if (!mrr) return null;
    const { u, v } = mrr;
    const sides = [{ n: [-v[0], -v[1]], len: mrr.W }, { n: v, len: mrr.W }, { n: u, len: mrr.D }, { n: [-u[0], -u[1]], len: mrr.D }];
    const facing = (i) => sides.reduce((a, s) => (dot(outwardOf(pts, i), s.n) > dot(outwardOf(pts, i), a.n) ? s : a));
    const len = (i) => Math.hypot(...sub(pts[(i + 1) % pts.length], pts[i]));
    for (const s of sides) s.street = 0;
    adj.forEach((kind, i) => { if (kind === "street") facing(i).street += len(i); });
    let front, how;
    const streetSides = sides.filter((s) => s.street >= 0.5 * s.len);
    if (streetSides.length) {
      front = streetSides.reduce((a, s) => (s.len < a.len - 0.5 || (Math.abs(s.len - a.len) <= 0.5 && s.street > a.street) ? s : a));
      how = `the side with ${Math.round(front.street)} m of street edge`;
    } else if (sides.some((s) => s.street > 0)) {
      front = sides.reduce((a, s) => (s.street > a.street ? s : a));
      how = `the side with ${Math.round(front.street)} m of street edge`;
    } else {
      // No street edge (a landlocked lot, or one on a private road): the side
      // facing the nearest centreline. This only orients the frame, so a
      // parcel in between does not matter — and parcel mode and plan mode
      // fetch different neighbours, which must not change the answer.
      let near = null;
      pts.forEach((_, i) => {
        const m = edgeMid(pts, i), n = outwardOf(pts, i);
        for (const line of streetLines) for (let k = 0; k < line.length - 1; k++) {
          const s = sub(line[k + 1], line[k]), sl2 = dot(s, s);
          if (sl2 < 1e-12) continue;
          const t = Math.max(0, Math.min(1, dot(sub(m, line[k]), s) / sl2));
          const q = [line[k][0] + s[0] * t, line[k][1] + s[1] * t], dist = Math.hypot(...sub(q, m));
          if (dist <= NEAR_STREET_M && (!near || dist < near.dist) && dot(sub(q, m), n) > 0) near = { i, dist };
        }
      });
      if (near) {
        front = facing(near.i);
        how = `the nearest street centreline (${Math.round(near.dist)} m out; the lot has no street edge)`;
      } else {
        // no street in reach at all: the lot's shorter side, as most lots front
        front = sides.reduce((a, s) => (s.len < a.len ? s : a));
        how = `the lot's shorter side (no street edge, no street centreline within ${NEAR_STREET_M} m)`;
      }
    }
    let inward = [-front.n[0], -front.n[1]], ux = [inward[1], -inward[0]];
    // The Atlas runs with the street along its x axis. The minimum-area
    // rectangle follows the lot's body, which on a skewed front or a wedge
    // can turn the massing against the street; turn the frame to the longest
    // street edge on the front side instead, when a rectangle in that
    // direction fits (nearly) as large (a single edge, so a corner cut never
    // tilts it)
    let st = null;
    adj.forEach((kind, i) => { if (kind === "street" && facing(i) === front && (st == null || len(i) > len(st))) st = i; });
    if (st != null) {
      const d = sub(pts[(st + 1) % pts.length], pts[st]), L = len(st);
      const sux = [d[0] / L, d[1] / L], sin = [-sux[1], sux[0]];            // CCW ring: interior left of the edge
      const fitArea = (a, b) => { const r = largestRect(pts.map((p) => [dot(p, a), dot(p, b)])); return r ? (r.x1 - r.x0) * (r.y1 - r.y0) : 0; };
      if (dot(sux, ux) < 0.9999 && fitArea(sux, sin) >= 0.9 * fitArea(ux, inward)) {
        ux = sux; inward = sin;
        how += ", the frame along its longest street edge";
      }
    }
    const raw = pts.map((p) => [dot(p, ux), dot(p, inward)]);
    const x0 = Math.min(...raw.map((p) => p[0])), y0 = Math.min(...raw.map((p) => p[1]));
    const frame = makeFrame(pts, [ux[0] * x0 + inward[0] * y0, ux[1] * x0 + inward[1] * y0], ux,
      Math.max(...raw.map((p) => p[0])) - x0);
    const role = (dir) => {
      let best = null;
      pts.forEach((_, i) => { if (dot(outwardOf(pts, i), dir) >= Math.SQRT1_2 && (best == null || len(i) > len(best))) best = i; });
      return best;
    };
    const roles = { front: role([-inward[0], -inward[1]]), rear: role(inward), left: role([-ux[0], -ux[1]]), right: role(ux) };
    // a corner: a street side across from neither the front nor the rear, and
    // which side of the frame it is on (the Atlas puts its corner yard on x = w)
    const flank = sides.find((s) => Math.abs(dot(s.n, front.n)) < 0.5 && s.street >= 0.5 * s.len);
    return { frame, roles, corner: !!flank, flankSide: flank ? (dot(flank.n, ux) > 0 ? "right" : "left") : null, how };
  }

  // The classified lot for a site. With ctx (plan mode) it is built from the
  // study-area context and not cached; otherwise the last site's lot is reused.
  async function prepare(site, proj, ctx) {
    if (ctx) return build(site, proj, ctx);
    const key = siteKey(site);
    if (!cache || cache.key !== key) cache = { key, lot: await build(site, proj) };
    return cache.lot;
  }

  return { UNKNOWN, prepare, frameFor, roleEdges, orientation, edgeDistrict, laneIntervenes,
    neighbourYardType, serverEdgeFor, edgeMid, simplify, resolveWideStreets, resolveLaneEndFronts, resolveUnmappedLanes, nearestFirst,
    makeFrame, rectInside, largestRect, fallbackFrame };
})();
