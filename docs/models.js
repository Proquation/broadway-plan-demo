/* Default buildings for a set of lots — plan mode's model for every lot in a
   study area; parcel mode uses the same default-pathway pick for the open
   site. (The lots around an open site are drawn as they stand: fabric.js.)

   A lot in a district with a compiled rulepack runs through the SAME
   deterministic engine site mode uses (r11.js: R1-1, RT-7, RT-9, RM-8, RM-8A;
   c2c.js: C-2C): edge classification -> pathway -> placed model with clause
   verdicts. What is kept is the district's default pathway — for R1-1 the
   laneway-house pathways (sdh-lane, then sdh-suite-lane); elsewhere the first
   pathway that yields a scenario, exactly as site mode picks one. The engine's
   map context (neighbouring parcels, lanes, streets, zoning adjacency) is
   handed in, fetched once per area by the server. Which eligible pathway a lot
   shows is a seeded draw per lot — R1-1 lots mostly (not all) take a
   laneway-house pathway, the rest spread over the other eligible pathways, and
   every scenario the engine produced for that pathway is equally likely — so a
   street reads as a mix of forms, not one repeated. A default never fails its
   engine's own checks. A lot the engine cannot classify, or leaves without a
   passing scenario, takes the Massing Atlas massing, labelled as a fallback
   (app.js atlasFallbackReason), as in parcel mode.
   A district with no rulepack,
   or a lot nothing fits, is "pending" and is drawn as its
   translucent regulatory envelope tagged "processing".

   Nothing here invents a rule value or a building: every face comes from the
   rulepack engine, every envelope from the server's capacity model.

   Classic script; relies on the app.js globals (deck, map, deterministicEngine)
   and the engine adapters (R11, C2C) being loaded. */

window.MODELS = (() => {
  // preferred pathways per district (R1-1: laneway-house pathways; I-2: the
  // base-density massing presets, not the discretionary ones)
  const DEFAULT_PATHWAY = { "R1-1": ["sdh-lane", "sdh-suite-lane"],
    "I-2": ["industrial-three", "base-height-threshold"] };
  const NEIGHBOUR_RADIUS_M = 150;      // engine context per lot: site mode fetches parcels within 140 m of the click
  const SLATE = [178, 186, 198];
  const toM = (proj) => ([lng, lat]) => [(lng - proj.lng0) * proj.mx, (lat - proj.lat0) * proj.my];
  const toLL = (proj) => ([x, y, z = 0]) => [x / proj.mx + proj.lng0, y / proj.my + proj.lat0, z];
  const modelKey = (p, district) => `${p.pid}|${district}`;
  const fmtK = (v) => Math.abs(v) >= 10000 ? (v / 1000).toFixed(1) + "k" : Math.round(v).toLocaleString();

  // vertex average of a lng/lat ring (closed or open)
  function ringCentroid(ring) {
    const last = ring.length - 1;
    const n = last > 0 && ring[0][0] === ring[last][0] && ring[0][1] === ring[last][1] ? last : ring.length;
    let x = 0, y = 0;
    for (let i = 0; i < n; i++) { x += ring[i][0]; y += ring[i][1]; }
    return [x / n, y / n];
  }

  // Small seeded PRNG (FNV-1a hash -> mulberry32): the same lot always draws the
  // same pathway, so a plan or a neighbourhood looks the same every time it is
  // opened and only changes when its district changes.
  function seededRandom(seed) {
    let h = 2166136261;
    for (const ch of String(seed)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    let a = h >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Share of lots that get a preferred pathway (R1-1: laneway-house pathways)
  // when the district lists one; the other eligible pathways split the rest.
  // Within the chosen pathway every scenario the engine produced (unit counts,
  // rental/strata, courtyard/stacked) is equally likely.
  const PREFER_SHARE = 0.6;

  // a lot's default is never a scenario its own engine FAILs: every engine
  // keeps some failing scenarios in the panel (I-2's discretionary heights,
  // RT/RM courtyard multiplexes on lots under the courtyard site depth, C-2
  // mixed-use with a shallow ground floor), each counting its failed checks
  // on det (C-2A / C-2 / I-2 / Atlas), c2c (C-2C family) or r11 (R1-1, RT, RM)
  const failsOf = (sc) => (sc ? (sc.det ? sc.det.fails : sc.c2c ? sc.c2c.fails : sc.r11 ? sc.r11.fails : 0) || 0 : 0);
  const usable = (rr, pw) => (pw.scenIdx || []).filter((i) => !failsOf(rr.scenarios[i]));

  function defaultScenario(district, rr, seed) {
    if (!rr || !rr.classified) return null;
    const modelled = (rr.pathways || []).filter((pw) => usable(rr, pw).length);
    // a pathway modelled on a Director's relaxation (r11.js: ineligible as of
    // right, every failed gate relaxable) is the default only when nothing is
    // eligible outright or conditionally
    const asOfRight = modelled.filter((pw) => pw.status !== "fail");
    const fits = asOfRight.length ? asOfRight : modelled;
    if (!fits.length) return null;
    const rnd = seededRandom(`${seed == null ? "" : seed}|${district}`);
    const preferredIds = DEFAULT_PATHWAY[district] || [];
    // an engine may name the only pathways a default may come from (the
    // Atlas: its default pick, not the discretionary / strata / basic variants)
    const only = rr.defaultOnly ? fits.filter((pw) => rr.defaultOnly.includes(pw.id)) : null;
    if (only && only.length) return pickFrom(only, rr, rnd);
    const prefer = fits.filter((pw) => preferredIds.includes(pw.id));
    const others = fits.filter((pw) => !preferredIds.includes(pw.id));
    const pool = prefer.length && others.length ? (rnd() < PREFER_SHARE ? prefer : others)
      : (prefer.length ? prefer : others);
    return pickFrom(pool, rr, rnd);
  }
  function pickFrom(pool, rr, rnd) {
    const pw = pool[Math.floor(rnd() * pool.length)];
    const idxs = usable(rr, pw), idx = idxs[Math.floor(rnd() * idxs.length)];
    return { pathway: pw, sc: rr.scenarios[idx] };
  }

  // the server's context + metric centroids, so each lot can be handed only
  // the neighbours within the radius site mode would have fetched
  function prepareContext(ctx, proj) {
    const ll2m = toM(proj);
    return { ...ctx, centroids: (ctx.parcels || []).map((ring) => ll2m(ringCentroid(ring))) };
  }

  function contextFor(p, ctx, proj) {
    const [cx, cy] = toM(proj)(ringCentroid(p.ring));
    const parcels = ctx.parcels.filter((_, i) => {
      const [x, y] = ctx.centroids[i];
      return Math.hypot(x - cx, y - cy) <= NEIGHBOUR_RADIUS_M;
    });
    const zoning = ctx.zoning_adjacency && ctx.zoning_adjacency[p.pid];
    return { parcels, lanes: ctx.lanes, streets: ctx.streets,
      server: zoning ? { zoning_adjacency: zoning } : null };
  }

  async function modelFor(p, district, ctx, proj) {
    const engine = districtEngine(district);   // a deterministic engine, else the Massing Atlas
    if (!engine) return { status: "pending", reason: "no compiled rulepack for " + district };
    const c = ringCentroid(p.ring);
    const site = { district, parcel: { coords: p.ring, address: p.address },
      click: { lng: c[0], lat: c[1] }, flood: p.flood || [] };
    const lotCtx = contextFor(p, ctx, proj), seed = p.pid != null ? p.pid : p.address;
    try {
      let rr, id = engine.id;
      try {
        rr = await engine.api.enhance(site, proj, {}, lotCtx);
      } catch (err) {
        rr = { error: err.message };
      }
      // the same Atlas fallback as parcel mode (app.js atlasFallbackReason)
      const reason = atlasFallbackReason(engine.id, rr, district, seed);
      if (reason) {
        const ar = await ATLAS.enhance(site, proj, {}, lotCtx).catch(() => null);
        if (ar && ar.classified && ar.scenarios.length) { rr = ATLAS.asFallback(ar, engine.id, reason, rr); id = "atlas"; }
      }
      if (rr.error) throw new Error(rr.error);
      if (!rr.classified) return { status: "pending",
        reason: "boundary not classified — " + (rr.novelty || []).map((s) => s.t || s).join(" ") };
      const pick = defaultScenario(district, rr, seed);
      if (!pick) {
        // Only the rulepack's own verdict (nothing eligible / nothing fits)
        // starts "no pathway" (plan.js standingWhy); a pathway waiting on a
        // declaration plan mode cannot make is a data gap, not a verdict.
        const ps = rr.pathways || [];
        const gaps = [...new Set(ps.filter((p) => p.status === "unknown")
          .flatMap((p) => (p.unknowns || []).map((u) => u.label || u.attr)))];
        const decided = ps.some((p) => p.status !== "fail" && p.status !== "unknown");
        const why = [...new Set(ps.flatMap((p) => p.fails || []))][0];
        const reason = id === "atlas" ? "the Massing Atlas has no massing that passes its checks on this lot"
          : decided ? "no pathway yields a model that passes its checks on this lot"
            + (gaps.length ? ` (others need data: ${gaps.slice(0, 2).join(", ")})` : "")
          : gaps.length ? `data needed — ${gaps.slice(0, 2).join(", ")} (not declared in plan mode)`
          : `no pathway is eligible on this lot${why ? " (" + why + ")" : ""}`;
        return { status: "pending", reason };
      }
      // engineStatus: review status of a non-reviewed core (draft / under review / prototype / Atlas fallback)
      const m = { status: "built", engine: id, pathway: pick.pathway, sc: pick.sc,
        engineStatus: rr.status && rr.status.level !== "reviewed" ? rr.status : null,
        relaxation: pick.sc.relaxation || null };          // modelled on a Director's relaxation (r11.js)
      refreshModel(m, proj);
      return m;
    } catch (err) {
      return { status: "pending", reason: "engine error — " + err.message };
    }
  }

  // (re)derive a built model's draw arrays from its engine scenario — after
  // the engine re-places a building (gizmo edit) the faces are new objects
  function refreshModel(m, proj) {
    const sc = m.sc, m2ll = toLL(proj);
    m.facesM = sc.faces; m.linesM = sc.floor_lines || [];
    m.faces = sc.faces.map((f) => ({ ring: f.ring.map(m2ll), color: f.color, bi: f.bi }));
    m.lines = (sc.floor_lines || []).map((l) => ({ path: l.path.map(m2ll), color: l.color }));
    return m;
  }

  // Runs modelFor over `items` ([{ p, district }]) into `models` (a Map keyed
  // by modelKey), a few lots per frame so the map keeps responding.
  // `cancelled()` aborts between lots; `onProgress(done, total)` fires per
  // chunk. Lots already in `models` are skipped.
  async function buildAll(items, ctx, proj, models, { onProgress, cancelled, chunk = 6 } = {}) {
    let n = 0;
    for (const { p, district } of items) {
      if (cancelled && cancelled()) return false;
      const key = modelKey(p, district);
      if (!models.has(key)) models.set(key, await modelFor(p, district, ctx, proj));
      n++;
      if (n % chunk === 0 || n === items.length) {
        if (onProgress) onProgress(n, items.length);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    return true;
  }

  // flattened draw arrays for a set of lots: built models' faces/lines, and
  // the lots still pending
  function geometry(parcels, modelOf, alphaOf) {
    const faces = [], lines = [], pending = [];
    for (const p of parcels) {
      const m = modelOf(p);
      if (!m || m.status !== "built") { pending.push(p); continue; }
      const a = alphaOf ? alphaOf(p) : 235;
      for (const f of m.faces) faces.push({ ring: f.ring, color: f.color, bi: f.bi, a, p });
      for (const l of m.lines) lines.push(l);
    }
    return { faces, lines, pending };
  }

  // deck layers: rulepack models as their baked-shaded faces (flattened to
  // roof silhouettes in the 2D plan view), floor lines in 3D, and for pending
  // lots the translucent envelope with a "processing" tag at its top
  function layers({ prefix, faces, lines, pending, envOf, hover, trig, plan2D, pendingColor, tint, showEnvelope = true }) {
    const out = [];
    out.push(new deck.SolidPolygonLayer({
      id: prefix + "-models", data: faces,
      getPolygon: (d) => plan2D ? d.ring.map(([x, y]) => [x, y, 0.05]) : d.ring,
      filled: true, material: false, _full3d: !plan2D,
      getFillColor: (d) => [...(tint ? tint(d) : d.color), d.a],
      pickable: !!hover, onHover: hover,
      updateTriggers: { getPolygon: trig, getFillColor: trig, onHover: trig },
    }));
    if (!plan2D && lines.length) out.push(new deck.PathLayer({
      id: prefix + "-model-lines", data: lines, getPath: (d) => d.path,
      getColor: (d) => [...d.color, 200], getWidth: 0.1, widthUnits: "meters",
      updateTriggers: { getPath: trig, getColor: trig },
    }));
    // the pending envelopes and their tags follow the top bar's envelope toggle
    if (pending.length && showEnvelope) {
      out.push(new deck.SolidPolygonLayer({
        id: prefix + "-pending", data: pending,
        getPolygon: (d) => envOf(d).footprint,
        extruded: !plan2D, getElevation: (d) => envOf(d).height_m,
        getFillColor: (d) => [...((pendingColor && pendingColor(d)) || SLATE), 75],
        wireframe: !plan2D, getLineColor: [110, 118, 132, 150],
        material: { ambient: 0.55, diffuse: 0.55 }, pickable: !!hover, onHover: hover,
        updateTriggers: { getPolygon: trig, getElevation: trig, getFillColor: trig, onHover: trig },
      }));
      out.push(new deck.TextLayer({
        id: prefix + "-pending-tag", data: pending,
        getPosition: (d) => {
          const c = ringCentroid(d.ring);
          return [c[0], c[1], plan2D ? 0.3 : envOf(d).height_m + 1.2];
        },
        getText: () => "processing", getSize: 10, billboard: true,
        getColor: [70, 80, 100, 255], background: true,
        getBackgroundColor: [255, 255, 255, 215], backgroundPadding: [4, 2],
        fontFamily: "Inter, sans-serif", fontWeight: 600,
        // annotation: never occluded by the envelopes it sits on. (No
        // CollisionFilterExtension: with these text props it culled every
        // label in deck.gl 9.0.38.)
        parameters: { depthWriteEnabled: false, depthCompare: "always" },
        updateTriggers: { getPosition: trig },
      }));
    }
    return out;
  }

  return { DEFAULT_PATHWAY, PREFER_SHARE, NEIGHBOUR_RADIUS_M, modelKey, fmtK, ringCentroid, seededRandom, defaultScenario,
    failsOf, usable,
    prepareContext, contextFor, modelFor, refreshModel, buildAll, geometry, layers };
})();
