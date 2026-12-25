/* Existing building fabric (window.FABRIC): the real buildings around an
   open site (parcel mode, every lot but the site's own), around a study area
   (plan mode, outside the area; inside too while "view existing fabric" is
   on), and — with the top bar's "existing buildings" button — everywhere in
   view, in either mode. Server side is fabric.py: 2015 outlines with 2009
   LiDAR heights, walls on the real outline, gable / hip / flat roofs from the
   survey's roof type. Outlines the 2009 survey missed (garages, laneway
   houses, anything newer) stand at a flagged default height. A lot with a New
   Building or Demolition permit since the surveys is flagged. All of it is an
   estimate and says so wherever it surfaces (NOTE).

   Look: a quiet card-model palette — warm light stone walls, a step darker
   roofs, light flat roofs, thin roof-edge lines — so the coloured rulepack
   models read against it. Default-height buildings are paler with dashed
   edges (height unknown); lots with a permit since the surveys get amber
   roof edges (may have changed). Faces arrive with a surface type t and a
   light factor k; every colour is set here.

   Classic script; relies on the app.js globals (deck). */

window.FABRIC = (() => {
  const NOTE = "existing: 2015 outlines · 2009 LiDAR heights — estimate";
  const LEGEND = "pale, dashed edges: height not in the 2009 survey (default) · a new-building or demolition permit since the surveys is named in the tip";
  const ROOF_NAME = { gable: "gable roof", hip: "hip roof", flat: "flat roof" };
  const PALETTE = {
    w: [226, 221, 213],    // walls: warm light stone
    r: [205, 198, 189],    // pitched roof planes, a step darker than the walls
    f: [236, 233, 226],    // flat roofs
  };
  const PALE = [247, 245, 241], PALE_MIX = 0.45;   // default-height buildings drift towards this
  // one edge colour for every building (dashed where the height is a
  // default); a permit since the surveys is said in the tooltip, not drawn
  const EDGE = [84, 80, 74, 125], EDGE_PALE = [84, 80, 74, 90];
  const EDGE_PX = 0.6, EDGE_LIFT_M = 0.12;    // a hairline, just off the roof so it never fights it
  // the surroundings are drawn as translucent volumes (this alpha, after the
  // rule massing), so the subject reads through them. Their depth comes from
  // a pre-pass (DEPTH_PASS, the same faces with no colour), so of the fabric
  // only its nearest surface blends over what stands behind — a building
  // never x-rays the buildings, roof edges or trees behind it — whichever
  // order the faces or the tree layer happen to come in
  const CONTEXT_ALPHA = 204;
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

  function colorOf(f, b) {
    const base = PALETTE[f.t] || PALETTE.w;
    const c = base.map((v) => Math.min(255, Math.round(v * (f.k || 1))));
    return b && b.height === "default" ? mix(c, PALE, PALE_MIX) : c;
  }

  // server payload -> map-ready faces and roof-edge paths (lng/lat) keyed to
  // their building record; the metric faces get the same colours for the
  // shadow pass and the isometric view (which draws its own full outlines,
  // axon.js). On the map only the roof edges are drawn: the volumes read
  // through their shading, and vertical lines would clutter the coloured map.
  function prepare(out, proj) {
    const m2ll = ([x, y, z = 0]) => [x / proj.mx + proj.lng0, y / proj.my + proj.lat0, z];
    const byId = new Map(out.buildings.map((b) => [b.id, b]));
    const facesLL = [], edgesLL = [];
    for (const f of out.faces) {
      const b = byId.get(f.b);
      f.color = colorOf(f, b);
      const ring = f.ring.map(m2ll);
      facesLL.push({ ring, color: f.color, b });
      if (f.t !== "w") edgesLL.push({ path: [...ring, ring[0]], b });
    }
    return { ...out, byId, facesLL, edgesLL };
  }

  const edgeColor = (d) => (d.b.height === "default" ? EDGE_PALE : EDGE);

  // faces + roof edges; flattened to roof outlines in the 2D plan view.
  // alpha < 255: translucent context (CONTEXT_ALPHA) — the caller draws it
  // after the opaque layers it should blend over
  function layers({ id, faces, edges, plan2D, hover, trig = [], alpha = 255 }) {
    const getPolygon = (d) => plan2D ? d.ring.map(([x, y]) => [x, y, 0.04]) : d.ring;
    const polygonTrig = { getPolygon: [plan2D, ...trig] };
    const out = [];
    if (alpha < 255) out.push(new deck.SolidPolygonLayer({   // DEPTH_PASS: depth only
      id: id + "-depth", data: faces, getPolygon,
      filled: true, material: false, _full3d: !plan2D, getFillColor: [0, 0, 0, 0],
      updateTriggers: polygonTrig,
    }));
    out.push(new deck.SolidPolygonLayer({
      id, data: faces, getPolygon,
      filled: true, material: false, _full3d: !plan2D,
      getFillColor: (d) => alpha < 255 ? [d.color[0], d.color[1], d.color[2], alpha] : d.color,
      pickable: !!hover, onHover: hover,
      ...(alpha < 255 ? { parameters: { depthWriteEnabled: false, depthCompare: "less-equal" } } : {}),
      updateTriggers: { ...polygonTrig, getFillColor: [alpha, ...trig] },
    }));
    if (edges && edges.length) out.push(new deck.PathLayer({
      id: id + "-edges", data: edges,
      getPath: (d) => plan2D ? d.path.map(([x, y]) => [x, y, 0.06]) : d.path.map(([x, y, z]) => [x, y, (z || 0) + EDGE_LIFT_M]),
      getColor: edgeColor, getWidth: EDGE_PX,
      widthUnits: "pixels", widthMinPixels: EDGE_PX,
      getDashArray: (d) => d.b.height === "default" ? [3, 2] : [0, 0], dashJustified: true,
      extensions: [new deck.PathStyleExtension({ dash: true })],
      updateTriggers: { getPath: [plan2D, ...trig], getColor: trig },
    }));
    return out;
  }

  // The buildings standing on a lot as that lot's massing, where no rule
  // massing reaches it (CD-1, whose site-specific by-law is not modelled; a
  // lot nothing else fits). The same faces as the surrounding fabric, a step
  // deeper so the subject lot reads against its context; never a permitted
  // form, and the panel and tooltips say so. GFA is the estimate plan mode's
  // existing totals use: outline area x max(1, floor(height / 3 m)).
  const SITE_DEEPEN = [150, 140, 128], SITE_MIX = 0.32;
  function siteScenario(out, proj, lotArea) {
    const fab = prepare(out, proj);
    if (!fab.buildings.length) return null;
    const r1 = (v) => Math.round(v * 10) / 10;
    const footprint = fab.buildings.reduce((t, b) => t + b.area_m2, 0);
    const gfa = fab.buildings.reduce((t, b) => t + b.area_m2 * Math.max(1, Math.floor(b.top_m / 3)), 0);
    const top = Math.max(...fab.buildings.map((b) => b.top_m));
    return { id: "existing", label: "Existing building", tagline: NOTE,
      faces: fab.faces.map((f) => ({ ring: f.ring, color: mix(f.color, SITE_DEEPEN, SITE_MIX), bi: 0 })),
      floor_lines: [], dimensions: [],
      // one stack row per roof kind ("existing · gable roof · up to 11.9 m")
      volumes: fab.buildings.map((b) => ({ use: `existing · ${b.height === "default" ? "height not surveyed" : ROOF_NAME[b.roof] || b.roof}`,
        color: mix(PALETTE.w, SITE_DEEPEN, SITE_MIX), height: r1(b.top_m) })),
      stats: { gfa_m2: Math.round(gfa), fsr_achieved: Math.round(1000 * gfa / lotArea) / 1000, height_m: r1(top),
        coverage_used: footprint / lotArea, units_est: null },
      existing: { buildings: fab.buildings, note: NOTE } };
  }
  // plan mode: a lot's own buildings, drawn as its massing in the same tone
  const siteTone = (d) => mix(d.color, SITE_DEEPEN, SITE_MIX);

  const PERMIT_WORD = { "new building": "new-building", demolition: "demolition" };
  // one short line: what is drawn, where its height comes from, and whether
  // the lot has changed since the surveys
  function describe(b) {
    if (!b) return "";
    const top = Number(b.top_m).toFixed(1);
    const h = b.height === "default"
      ? `${top} m default (not in the 2009 survey) · 2015 outline — estimate`
      : `${ROOF_NAME[b.roof] || b.roof} ${top} m · 2015 outline · 2009 LiDAR — estimate`;
    const p = b.permits && b.permits[0];
    const flag = p ? ` · ⚠ ${p.date.slice(0, 4)} ${PERMIT_WORD[p.type] || p.type} permit` +
      (b.permits.length > 1 ? ` +${b.permits.length - 1}` : "") : "";
    return `existing · ${h}${flag}`;
  }

  // ---- whole-area layer: fabric.py tiles for whatever is in view --------
  // Tiles are fixed squares of the server's metric frame; the nearest ones to
  // the map centre load first, a few at a time, and far ones are dropped.
  const ALL = { on: false, grid: null, tiles: new Map(), active: 0, queue: [], rev: 0, wantKey: "" };
  const MAX_TILES_IN_VIEW = 30, KEEP_TILES = 72, CONCURRENT = 4, REACH_M = 1600;

  async function ensureGrid() {
    if (!ALL.grid) ALL.grid = await (await fetch("/api/fabric/grid")).json();
    return ALL.grid;
  }

  function wanted(map) {
    const g = ALL.grid;
    if (!g || map.getZoom() < g.min_zoom) return [];
    const toM = ([lng, lat]) => [(lng - g.proj.lng0) * g.proj.mx, (lat - g.proj.lat0) * g.proj.my];
    const b = map.getBounds(), c = toM(map.getCenter().toArray());
    const [x0, y0] = toM([b.getWest(), b.getSouth()]), [x1, y1] = toM([b.getEast(), b.getNorth()]);
    // a pitched view's bounds run to the horizon: stay within REACH_M of the centre
    const lo = (v, cv) => Math.max(v, cv - REACH_M), hi = (v, cv) => Math.min(v, cv + REACH_M);
    const t = g.tile_m, out = [];
    for (let ix = Math.floor(lo(x0, c[0]) / t); ix <= Math.floor(hi(x1, c[0]) / t); ix++)
      for (let iy = Math.floor(lo(y0, c[1]) / t); iy <= Math.floor(hi(y1, c[1]) / t); iy++)
        out.push({ ix, iy, key: ix + "," + iy, d: Math.hypot((ix + 0.5) * t - c[0], (iy + 0.5) * t - c[1]) });
    return out.sort((a, b2) => a.d - b2.d).slice(0, MAX_TILES_IN_VIEW);
  }

  function pump(onChange) {
    while (ALL.active < CONCURRENT && ALL.queue.length) {
      const t = ALL.queue.shift();
      if (ALL.tiles.has(t.key)) continue;
      ALL.tiles.set(t.key, { status: "loading" });
      ALL.active++;
      fetch(`/api/fabric/tile?ix=${t.ix}&iy=${t.iy}`)
        .then((r) => r.json().then((out) => { if (!r.ok) throw new Error(out.error || r.status); return out; }))
        .then((out) => { ALL.tiles.set(t.key, { status: "ready", data: prepare(out, ALL.grid.proj), at: Date.now() }); })
        .catch(() => { ALL.tiles.delete(t.key); })
        .finally(() => { ALL.active--; ALL.rev++; onChange(); pump(onChange); });
    }
  }

  // (re)plan the tiles for the current view; onChange redraws as they land
  async function refreshAll(map, onChange) {
    if (!ALL.on) return;
    await ensureGrid();
    const want = wanted(map), keys = new Set(want.map((t) => t.key));
    ALL.wantKey = [...keys].join(";");
    ALL.queue = want.filter((t) => !ALL.tiles.has(t.key));
    // drop ready tiles beyond the keep budget, farthest from the view first
    const ready = [...ALL.tiles.entries()].filter(([k, v]) => v.status === "ready" && !keys.has(k));
    if (ALL.tiles.size > KEEP_TILES) {
      ready.sort((a, b) => a[1].at - b[1].at);
      for (const [k] of ready.slice(0, ALL.tiles.size - KEEP_TILES)) ALL.tiles.delete(k);
      ALL.rev++;
    }
    pump(onChange);
    onChange();
  }

  // Draw arrays for the loaded tiles, minus the buildings that `mask` hides
  // (on the open site's lots, or on a plan's lots while the plan draws its
  // models there). mask: { key, rings } — rings in lng/lat.
  let _allGeom = null;
  function allGeometry(mask) {
    const key = ALL.rev + "|" + (mask ? mask.key : "");
    if (_allGeom && _allGeom.key === key) return _allGeom;
    const boxes = (mask ? mask.rings : []).map((ring) => {
      const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
      return { ring, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    });
    const hidden = (b) => {
      if (b._maskKey === key) return b._hidden;
      const [x, y] = b.rep;
      b._maskKey = key;
      b._hidden = boxes.some((m) => x >= m.x0 && x <= m.x1 && y >= m.y0 && y <= m.y1 && pointInRing([x, y], m.ring));
      return b._hidden;
    };
    const faces = [], edges = [];
    for (const t of ALL.tiles.values()) {
      if (t.status !== "ready") continue;
      for (const f of t.data.facesLL) if (!hidden(f.b)) faces.push(f);
      for (const e of t.data.edgesLL) if (!hidden(e.b)) edges.push(e);
    }
    _allGeom = { key, faces, edges };
    return _allGeom;
  }

  const allState = () => ({ on: ALL.on, loading: ALL.active + ALL.queue.length,
    tooFar: !!ALL.grid && ALL.wantKey === "", tiles: [...ALL.tiles.values()].filter((t) => t.status === "ready").length });
  function setAll(on) { ALL.on = !!on; ALL.rev++; if (!on) ALL.queue = []; }

  return { NOTE, LEGEND, CONTEXT_ALPHA, prepare, layers, describe, siteScenario, siteTone, refreshAll, allGeometry, allState, setAll,
    allOn: () => ALL.on };
})();
