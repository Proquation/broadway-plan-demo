/* Public trees (window.TREES): the City's public-trees Open Data layer (trees.py)
   — street and park trees the City maintains, each at its recorded point with
   its recorded height — drawn as line-art elevation silhouettes, the way an
   architectural axonometric draws them: a crown outline with a few inner
   foliage strokes, a trunk, a translucent fill, so the massing behind
   still reads; a paper halo along the outline cuts the lines of what
   stands behind. Broadleaf trees take one of four crown shapes, conifers one of
   two, chosen by the tree's id so a street keeps its mix from view to view;
   the sprite is scaled to the recorded height (sizeUnits: meters); on the
   coloured map the same shapes take a soft green fill. A silhouette
   is a billboard, so it only makes sense from an oblique view: the layer hides
   itself when the map is nearly top-down (pitch under MAP_MIN_PITCH, the 2D
   plan view) and when the isometric camera rises past ISO_MAX_ELEVATION, and
   comes back as the view tilts. The card stands upright in depth and is
   cleared of any building its crown reaches, so a tree is never cut where it
   would run into a wall (see "standing whole among the buildings").

   Nearby: the trees within a radius of the open site (parcel mode) or around
   a study area (plan mode), fetched once per place. Citywide: the same
   TILE_M tiles as the existing buildings (/api/fabric/grid), the nearest to
   the view first, far ones dropped — the same budget as fabric.js.

   Presentation only: the point, height and diameter are the City's records
   (an estimate; private trees are not in the data), and every tooltip says so.
   Classic script; relies on the app.js globals (deck). */

window.TREES = (() => {
  const NOTE = "public tree · City open data (recorded height and diameter — estimate; private trees not included)";
  const MAP_MIN_PITCH = 30;        // map: a billboard reads only from an oblique view
  const ISO_MAX_ELEVATION = 68;    // isometric: hidden as the camera rises towards the top view

  // ---- sprites: line-art silhouettes on one atlas canvas
  const SP = 256, PAD = 8;         // sprite height (px); the whole tree fits in SP with PAD above and below
  const SHAPES = [
    { key: "b0", conifer: false, w: 232, cx: 128, cy: 104, rx: 104, ry: 92, lobes: 4, seed: 11 },
    { key: "b1", conifer: false, w: 212, cx: 128, cy: 98, rx: 92, ry: 98, lobes: 3, seed: 29 },
    { key: "b2", conifer: false, w: 244, cx: 128, cy: 112, rx: 112, ry: 84, lobes: 5, seed: 47 },
    { key: "b3", conifer: false, w: 200, cx: 128, cy: 92, rx: 84, ry: 102, lobes: 3, seed: 73 },
    { key: "c0", conifer: true, w: 150, cx: 128, seed: 5 },
    { key: "c1", conifer: true, w: 122, cx: 128, seed: 17 },
  ];
  // two styles: "ink" (the drawing: a fine dark line over a translucent crown)
  // and "map" (the coloured map: a soft green fill with a darker green line).
  // The ink crown carries a paper halo along its outline, which cuts the lines
  // of whatever stands behind the tree (the drawing convention), and a light
  // foliage texture, denser the larger the tree draws, which tells it from a
  // blank wall.
  //
  // The outline is a hairline, and sharp. In a drawing of buildings a tree is
  // the lighter thing: its edge sits with the buildings' fine lines (min..max
  // on screen, whatever the zoom — it no longer thickens as the tree grows)
  // and must not be soft. A sprite drawn once at 256 px and shrunk to the
  // 20-40 px a tree has in a zoomed-out view is filtered into a thick grey
  // smear, so nothing is resampled:
  //   - every tree's sprite is drawn at exactly the size it has on screen, in
  //     device pixels. The City records heights in 10 ft classes, so a tree
  //     list needs a few dozen sprites, one per height and shape (needsOf);
  //     the atlas is redrawn when the zoom comes to rest (a quarter-step
  //     atlas, stretched, serves while it moves);
  //   - the drawing's own view puts each sprite on the pixel grid (TreeLayer
  //     snaps the anchor) and reads the atlas without mipmaps (SHARP), so
  //     what the canvas drew is what is shown, texel for pixel;
  //   - the strokes are the same at every size. Only a very small sprite
  //     drops what cannot fit (detailOf): the foliage and branches first,
  //     then the inner lobes.
  const PAPER = "rgba(255, 255, 255, 1)";
  // the crown's translucent fill: white, as the paper (a tint read as a
  // coloured wash on a white drawing)
  const CROWN_TINT = [255, 255, 255];
  // w, wi, wh: the outline, the inner strokes and the halo in the sprite's
  // design units (SP to a tree), which set their proportions; min, max: the
  // outline's width on screen (CSS px) — about the surroundings' 0.7 px lines
  const STYLES = {
    ink: { ink: "rgba(58, 58, 58, 0.8)", inner: "rgba(90, 90, 90, 0.4)", fill: "rgba(" + CROWN_TINT.join(", ") + ", 0.7)",
      trunk: "rgba(58, 58, 58, 0.8)", w: 0.9, wi: 0.55, halo: PAPER, wh: 2.6, texture: true, min: 0.6, max: 0.8 },
    map: { ink: "rgba(84, 118, 76, 0.9)", inner: "rgba(70, 104, 64, 0.32)", fill: "rgba(154, 190, 132, 0.86)",
      trunk: "rgba(112, 96, 78, 0.9)", w: 1.5, wi: 0.9, min: 0.6, max: 1.1 },
  };
  // a sprite's cell is the tree's height on screen, in whole (even) device
  // pixels, up to MAX_CELL; an atlas holds AREA_BUDGET texels at most (close
  // up the largest sprites are drawn smaller and stretched)
  const MIN_CELL = 10, MAX_CELL = 640, GUTTER = 2, ATLAS_W = 2048, AREA_BUDGET = 9e6, KEEP_ATLASES = 6;
  // what a sprite of that many device pixels can carry: 2 everything, 1 no foliage or branches, 0 the outline and trunk
  const detailOf = (px) => (px >= 100 ? 2 : px >= 40 ? 1 : 0);
  // the iso view scales every tree alike, so its atlas is read at its own
  // resolution; the map's perspective shrinks the far trees and keeps mipmaps
  const SHARP = { minFilter: "linear", magFilter: "linear", mipmapFilter: "none" };
  const atlases = new Map();

  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  // a wobbly closed outline: an ellipse with two sine ripples and a little
  // noise. A very small sprite (rough = false) keeps only the broad five-lobe
  // ripple — the same lobes, since the phases are drawn first either way —
  // because the fine ripple and the noise are under a pixel there.
  function crownPath(ctx, cx, cy, rx, ry, r, rough = true) {
    const p1 = r() * 6.28, p2 = r() * 6.28, n = rough ? 160 : 72;
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const th = i / n * Math.PI * 2;
      const fine = rough ? 0.045 * Math.sin(11 * th + p2) + (i === n ? 0 : (r() - 0.5) * 0.035) : 0;
      const w = 1 + 0.07 * Math.sin(5 * th + p1) + fine;
      const x = cx + Math.cos(th) * rx * w, y = cy + Math.sin(th) * ry * w;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
  // the paper halo under an outline: the same path, wider, in paper
  function halo(ctx, st) {
    if (!st.halo) return;
    ctx.strokeStyle = st.halo; ctx.lineWidth = st.wh; ctx.lineJoin = "round"; ctx.lineCap = "round"; ctx.stroke();
  }
  // foliage: short scallops scattered over the crown (even over the ellipse),
  // more of them the larger the tree draws; the random draws come after the
  // outline's, so the crown's shape is the same at every density
  function foliage(ctx, r, cx, cy, rx, ry, n, st) {
    ctx.strokeStyle = st.inner; ctx.lineWidth = st.wi; ctx.lineCap = "round";
    for (let i = 0; i < n; i++) {
      const a = r() * 6.28, d = Math.sqrt(r());
      const x = cx + Math.cos(a) * rx * d, y = cy + Math.sin(a) * ry * d, rad = 5 + r() * 6, tilt = (r() - 0.5) * 0.8;
      ctx.beginPath(); ctx.arc(x, y, rad, Math.PI * 1.08 + tilt, Math.PI * 1.92 + tilt); ctx.stroke();
    }
  }
  // (both shapes draw in the design units, the cell's corner at the origin; st.lod is the detail level)
  function broadleaf(ctx, s, st) {
    const r = rng(s.seed), cx = s.cx, cy = PAD + s.cy, base = SP - PAD, lod = st.lod;
    const bottom = cy + s.ry * 0.78;
    // trunk: two tapered lines (haloed first) — one stroke on a very small
    // sprite, where the two would close up — then, on a full one, branches
    // into the crown (drawn first, under the crown's fill)
    const trunk = (width, color) => {
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = "round";
      if (!lod) { ctx.beginPath(); ctx.moveTo(cx, base); ctx.lineTo(cx, bottom + 6); ctx.stroke(); return; }
      ctx.beginPath(); ctx.moveTo(cx - 7, base); ctx.lineTo(cx - 4.5, bottom + 6); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx + 7, base); ctx.lineTo(cx + 4.5, bottom + 6); ctx.stroke();
    };
    if (st.halo) trunk(st.w * 1.4 + st.wh, st.halo);
    trunk(st.w * 1.4, st.trunk);
    if (lod === 2) {
      ctx.strokeStyle = st.inner; ctx.lineWidth = st.wi;
      for (const [dx, dy] of [[-30, -34], [26, -40], [-8, -52], [14, -28]]) {
        ctx.beginPath(); ctx.moveTo(cx + dx * 0.15, bottom + 4); ctx.lineTo(cx + dx, bottom + dy); ctx.stroke();
      }
    }
    // crown: the halo, a translucent fill, the outline, a few inner lobes in a lighter line
    crownPath(ctx, cx, cy, s.rx, s.ry, r, lod > 0);
    halo(ctx, st);
    ctx.fillStyle = st.fill; ctx.fill();
    ctx.strokeStyle = st.ink; ctx.lineWidth = st.w; ctx.lineJoin = "round"; ctx.stroke();
    if (!lod) return;
    ctx.strokeStyle = st.inner; ctx.lineWidth = st.wi;
    for (let i = 0; i < s.lobes; i++) {
      const a = r() * 6.28, d = 0.25 + r() * 0.35;
      crownPath(ctx, cx + Math.cos(a) * s.rx * d, cy + Math.sin(a) * s.ry * d, s.rx * (0.3 + r() * 0.25), s.ry * (0.3 + r() * 0.25), r);
      ctx.stroke();
    }
    if (st.texture && lod === 2) foliage(ctx, r, cx, cy, s.rx * 0.8, s.ry * 0.8, Math.round(10 * st.dens), st);
  }
  function conifer(ctx, s, st) {
    const r = rng(s.seed), cx = s.cx, top = PAD + 4, base = SP - PAD, half = s.w / 2 - 4, lod = st.lod;
    const foot = base - 22;                                   // where the crown stops and the trunk shows
    const trunk = (width, color) => {
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = "round";
      if (!lod) { ctx.beginPath(); ctx.moveTo(cx, base); ctx.lineTo(cx, foot); ctx.stroke(); return; }
      ctx.beginPath(); ctx.moveTo(cx - 4, base); ctx.lineTo(cx - 3, foot); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx + 4, base); ctx.lineTo(cx + 3, foot); ctx.stroke();
    };
    if (st.halo) trunk(st.w * 1.4 + st.wh, st.halo);
    trunk(st.w * 1.4, st.trunk);
    // a serrated triangle: tiers of branches stepping out towards the foot,
    // traced down the right side and back up the left (one simple outline);
    // fewer, broader tiers on a small sprite
    const tiers = lod ? 9 : 5, tier = (i, side) => {
      const t = i / tiers, y = top + (foot - top) * t, x = cx + side * half * (0.12 + 0.88 * t) * (0.92 + r() * 0.16);
      return [[x - side * half * 0.14 * t, y - 9 * (1 - t * 0.4)], [x, y]];
    };
    ctx.beginPath(); ctx.moveTo(cx, top);
    for (let i = 1; i <= tiers; i++) for (const [x, y] of tier(i, 1)) ctx.lineTo(x, y);
    ctx.lineTo(cx, foot + 4);
    for (let i = tiers; i >= 1; i--) for (const [x, y] of tier(i, -1).reverse()) ctx.lineTo(x, y);
    ctx.closePath();
    halo(ctx, st);
    ctx.fillStyle = st.fill; ctx.fill();
    ctx.strokeStyle = st.ink; ctx.lineWidth = st.w; ctx.lineJoin = "round"; ctx.stroke();
    if (!lod) return;
    ctx.strokeStyle = st.inner; ctx.lineWidth = st.wi;
    for (let i = 2; i < tiers; i += 2) {                     // inner branch lines
      const t = i / tiers, y = top + (foot - top) * t;
      ctx.beginPath(); ctx.moveTo(cx, y - 14); ctx.lineTo(cx - half * 0.55 * t, y + 4); ctx.moveTo(cx, y - 14); ctx.lineTo(cx + half * 0.55 * t, y + 4); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(cx, top + 10); ctx.lineTo(cx, foot - 4); ctx.stroke();
    if (st.texture && lod === 2) {                            // needles: short strokes falling outward from the axis
      ctx.lineCap = "round";
      for (let i = 0, n = Math.round(6 * st.dens); i < n; i++) {
        const t = 0.2 + r() * 0.75, side = r() < 0.5 ? -1 : 1, y = top + (foot - top) * t;
        const x = cx + side * half * t * (0.15 + r() * 0.6);
        ctx.beginPath(); ctx.moveTo(x, y - 6); ctx.lineTo(x + side * 6, y + 3); ctx.stroke();
      }
    }
  }
  // ---- the atlas: one sprite per height and shape, at its size on screen
  const quantPpm = (ppm) => Math.pow(2, Math.round(Math.log2(ppm) * 4) / 4);
  const pixelRatio = () => (typeof window !== "undefined" && window.devicePixelRatio) || 1;
  // the sprites a tree list needs, the tallest first (kept per list)
  const _needs = new WeakMap();
  function needsOf(trees) {
    let needs = _needs.get(trees);
    if (!needs) {
      const pairs = new Map();
      for (const t of trees) {
        const shape = iconOf(t), key = t.h + ":" + shape;
        if (!pairs.has(key)) pairs.set(key, { key, h: t.h, shape: SHAPES_BY_KEY[shape] });
      }
      needs = { pairs: [...pairs.values()].sort((x, y) => y.h - x.h || (x.key < y.key ? -1 : 1)) };
      needs.id = hash(needs.pairs.map((x) => x.key).join(","));
      _needs.set(trees, needs);
    }
    return needs;
  }
  // One sprite's cell and line set for a tree `px` device pixels tall on
  // screen: the cell is that size in whole even pixels (so the trunk's axis
  // falls on a pixel edge), up to `cap`; the outline is held between the
  // style's min and max on screen, the inner strokes and the halo keep their
  // proportion to it. A capped cell is stretched on screen by `grow`, and its
  // lines are drawn that much finer.
  function spriteSpec(base, px, dpr, cap = MAX_CELL) {
    const cell = Math.max(MIN_CELL, Math.min(2 * Math.floor(cap / 2), 2 * Math.round(px / 2)));
    const k = cell / SP, grow = px > cap ? px / cell : 1, css = k * grow / dpr;    // css: screen (CSS) px per design unit
    const line = Math.max(base.min, Math.min(base.max, base.w * css)), w = line / css;
    return { cell, k, grow, line, lod: detailOf(px), w, wi: w * base.wi / base.w, wh: base.wh ? w * base.wh / base.w : 0,
      dens: Math.min(3, Math.max(0.5, px / dpr / 96)) };
  }
  // exact: the view is at rest, so each sprite is drawn at its size at this
  // very scale and shown at 1:1 (layer() sets the size to the cell); otherwise
  // the scale is taken to a quarter zoom step, so a pinch redraws the atlas a
  // few times and not every frame
  const atlasKey = (style, ppm, exact, needs) => [style, exact ? ppm.toFixed(5) : "~" + quantPpm(ppm), pixelRatio(), needs.id].join("|");
  function buildAtlas(style, ppm, trees, exact = true) {
    const needs = needsOf(trees), key = atlasKey(style, ppm, exact, needs);
    if (atlases.has(key)) {                       // most recently used last
      const hit = atlases.get(key);
      atlases.delete(key); atlases.set(key, hit);
      return hit;
    }
    if (typeof document === "undefined") return null;
    const base = STYLES[style] || STYLES.ink, dpr = pixelRatio(), scale = (exact ? ppm : quantPpm(ppm)) * dpr;
    // every sprite at its own size; over the budget, the largest are capped lower
    let cap = MAX_CELL, sprites;
    for (;;) {
      sprites = needs.pairs.map((n) => ({ ...n, ...spriteSpec(base, n.h * scale, dpr, cap) }));
      if (cap <= 128 || sprites.reduce((t, x) => t + (x.cell + 2 * GUTTER) ** 2, 0) <= AREA_BUDGET) break;
      cap = Math.round(cap * 0.85);
    }
    // shelves, tallest first; each sprite inside a transparent gutter, so its edge never samples a neighbour
    let x = 0, y = 0, shelf = 0;
    for (const sp of sprites.slice().sort((p, q) => q.cell - p.cell)) {
      const side = sp.cell + 2 * GUTTER;
      if (x + side > ATLAS_W) { x = 0; y += shelf; shelf = 0; }
      sp.x = x + GUTTER; sp.y = y + GUTTER;
      x += side; shelf = Math.max(shelf, side);
    }
    const c = document.createElement("canvas");
    c.width = ATLAS_W; c.height = Math.max(1, y + shelf);
    const ctx = c.getContext("2d"), mapping = {}, cells = {};
    for (const sp of sprites) {
      ctx.setTransform(sp.k, 0, 0, sp.k, sp.x, sp.y);
      const st = { ...base, lod: sp.lod, dens: sp.dens, w: sp.w, wi: sp.wi, wh: sp.wh };
      if (sp.shape.conifer) conifer(ctx, sp.shape, st); else broadleaf(ctx, sp.shape, st);
      // the whole cell, so a halo or a wobbly crown is never cut at the cell's edge; whole-pixel anchors keep it on the grid
      mapping[sp.key] = { x: sp.x, y: sp.y, width: sp.cell, height: sp.cell, anchorX: sp.cell / 2, anchorY: Math.round(sp.cell - PAD * sp.k), mask: false };
      cells[sp.key] = sp;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    atlases.set(key, { key, canvas: c, mapping, cells, exact, scale });
    for (const old of [...atlases.keys()]) { if (atlases.size <= KEEP_ATLASES) break; atlases.delete(old); }
    return atlases.get(key);
  }
  const hash = (v) => { let h = 2166136261; for (const ch of String(v)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const iconOf = (t) => (t.conifer ? "c" + (hash(t.id) % 2) : "b" + (hash(t.id) % 4));
  const SHAPES_BY_KEY = Object.fromEntries(SHAPES.map((s) => [s.key, s]));

  // ---- visibility by view angle
  const visibleOnMap = (map, plan2D) => !plan2D && map.getPitch() >= MAP_MIN_PITCH;
  const visibleInIso = (viewState) => !!viewState && viewState.rotationX <= ISO_MAX_ELEVATION;

  // ---- standing whole among the buildings
  // A billboard takes the depth of its anchor: the sprite is a sheet square to
  // the line of sight through the trunk's foot, so seen from above it leans
  // back — a 12 m tree by 7 m at the isometric's 35° — straight into the wall
  // behind it, and that building cut the crown off wherever the sheet went in.
  // Two things keep a tree whole:
  //   1. the card stands upright (TreeLayer): each row of the sprite takes the
  //      depth of the trunk at that height, so only what stands in front of
  //      the trunk hides the tree and nothing behind it can;
  //   2. a crown wider than the gap to a wall would still run into it, and
  //      which part went missing changed as the view turned. Each such tree's
  //      card is moved in depth only (pulls): towards the camera, clear of a
  //      building it stands in front of or beside, so it draws whole over it;
  //      away from the camera, behind the whole of a building that hides its
  //      foot, so it reads behind it. The drawing on screen does not move.
  const MARGIN_M = 0.3;            // the card clears the building by this
  const ORDER = 0.002;             // trees cleared of one building keep their own order in depth
  const MAX_PULL_M = 120, MAX_BACK_M = 12, MIN_OBSTACLE_M = 1.2, CELL_M = 24;
  const halfWidth = (t) => (SHAPES_BY_KEY[iconOf(t)].w / 2 / SP) * t.h;       // the sprite's half width (m)

  function convexHull(pts) {
    const p = pts.map((q) => [q[0], q[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = (list) => {
      const h = [];
      for (const q of list) { while (h.length >= 2 && turn(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); }
      h.pop();
      return h;
    };
    return p.length < 3 ? p : [...half(p), ...half(p.slice().reverse())];
  }
  // what a tree can run into: per building (faces with metric rings, keyed by
  // keyOf) the convex hull of its outline and its top. A hull is a little
  // generous in the notch of an L-shaped building: a tree there draws in front.
  let _obsSeq = 0;
  function obstacles(faces, keyOf = (f) => (f.bi != null ? f.bi : f.b)) {
    const groups = new Map();
    for (const f of faces || []) {
      if (!f.ring || f.ring.length < 3) continue;
      const k = keyOf(f);
      let g = groups.get(k);
      if (!g) groups.set(k, g = { pts: [], top: 0 });
      for (const p of f.ring) { g.pts.push(p); if ((p[2] || 0) > g.top) g.top = p[2] || 0; }
    }
    const out = [];
    for (const g of groups.values()) {
      if (g.top < MIN_OBSTACLE_M) continue;
      const hull = convexHull(g.pts);
      if (hull.length < 3) continue;
      const xs = hull.map((p) => p[0]), ys = hull.map((p) => p[1]);
      out.push({ hull, top: g.top, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) });
    }
    out.id = ++_obsSeq;
    return out;
  }
  // the buildings within a crown's reach of each trunk (the same whichever way
  // the view turns), through a coarse grid; kept per tree list
  function candidates(trees, obs) {
    if (!obs._near) {
      const grid = new Map();
      for (const b of obs)
        for (let ix = Math.floor(b.x0 / CELL_M); ix <= Math.floor(b.x1 / CELL_M); ix++)
          for (let iy = Math.floor(b.y0 / CELL_M); iy <= Math.floor(b.y1 / CELL_M); iy++) {
            const k = ix + "," + iy;
            if (!grid.has(k)) grid.set(k, []);
            grid.get(k).push(b);
          }
      obs._grid = grid; obs._near = new WeakMap();
    }
    let near = obs._near.get(trees);
    if (near) return near;
    near = new Array(trees.length);
    trees.forEach((t, i) => {
      const r = halfWidth(t), hit = new Set();
      for (let ix = Math.floor((t.x - r) / CELL_M); ix <= Math.floor((t.x + r) / CELL_M); ix++)
        for (let iy = Math.floor((t.y - r) / CELL_M); iy <= Math.floor((t.y + r) / CELL_M); iy++)
          for (const b of obs._grid.get(ix + "," + iy) || [])
            if (t.x >= b.x0 - r && t.x <= b.x1 + r && t.y >= b.y0 - r && t.y <= b.y1 + r) hit.add(b);
      if (hit.size) near[i] = [...hit];
    });
    obs._near.set(trees, near);
    return near;
  }
  // a polygon in view axes [a across, s away from the camera] cut to |a| <= r
  function clipBand(poly, r) {
    let out = poly;
    for (const side of [1, -1]) {
      const src = out; out = [];
      for (let i = 0; i < src.length; i++) {
        const p = src[i], q = src[(i + 1) % src.length], pin = side * p[0] <= r, qin = side * q[0] <= r;
        if (pin) out.push(p);
        if (pin !== qin) { const k = (side * r - p[0]) / (q[0] - p[0]); out.push([side * r, p[1] + (q[1] - p[1]) * k]); }
      }
      if (out.length < 3) return [];
    }
    return out;
  }
  // where the line of sight through the trunk (a = 0) meets the polygon: [nearest, farthest] s, or null
  function sightSpan(poly) {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      if ((p[0] < 0) === (q[0] < 0)) continue;
      const s = p[1] + (q[1] - p[1]) * (0 - p[0]) / (q[0] - p[0]);
      if (s < lo) lo = s;
      if (s > hi) hi = s;
    }
    return hi >= lo ? [lo, hi] : null;
  }
  // metres each tree's card moves towards the camera (negative: away), for a
  // view { toCam: unit [x, y] on the ground, elevation: degrees above it }
  function pulls(trees, obs, { toCam, elevation }) {
    const out = new Float32Array(trees.length);
    if (!obs || !obs.length || !trees.length) return out;
    const near = candidates(trees, obs);
    const el = Math.max(8, Math.min(88, Math.abs(elevation))) * Math.PI / 180, reachPerM = 1 / Math.tan(el);
    const fx = -toCam[0], fy = -toCam[1], ax = -fy, ay = fx;     // away from the camera; across the view
    for (let i = 0; i < trees.length; i++) {
      if (!near[i]) continue;
      const t = trees[i], r = halfWidth(t);
      let fwd = 0, back = 0;
      for (const b of near[i]) {
        const poly = b.hull.map((p) => [(p[0] - t.x) * ax + (p[1] - t.y) * ay, (p[0] - t.x) * fx + (p[1] - t.y) * fy]);
        let s0 = Infinity, s1 = -Infinity;
        for (const q of clipBand(poly, r)) { if (q[1] < s0) s0 = q[1]; if (q[1] > s1) s1 = q[1]; }
        // wholly in front under the crown (it hides the tree, as it should), wholly behind, or out of reach
        if (!(s0 < 0 && s1 > 0)) continue;
        // further in front than this, a building of this height draws below the tree's foot
        const reach = b.top * reachPerM, span = sightSpan(poly);
        if (span && span[1] < 0 && -span[1] < reach) back = Math.max(back, Math.min(s1, MAX_BACK_M));   // it hides the foot
        else fwd = Math.max(fwd, Math.min(-s0, reach, MAX_PULL_M));
      }
      out[i] = back > 0 ? -(back + MARGIN_M) : fwd > 0 ? fwd * (1 - ORDER) + MARGIN_M : 0;
    }
    return out;
  }
  // each tree's pull for a camera { toCam } (labels.js mapCamera /
  // viewportCamera) against `obs` (obstacles()): the ground direction to the
  // camera and the pulls along it; with no obstacles the cards only stand upright
  function stand(cam, trees, obs) {
    const h = Math.hypot(cam.toCam[0], cam.toCam[1]) || 1, toCam = [cam.toCam[0] / h, cam.toCam[1] / h];
    const elevation = Math.asin(Math.max(-1, Math.min(1, cam.toCam[2]))) * 180 / Math.PI;
    return { toCam, elevation,
      pulls: obs && obs.length && trees && trees.length ? pulls(trees, obs, { toCam, elevation }) : null,
      key: [toCam[0].toFixed(4), toCam[1].toFixed(4), elevation.toFixed(2), obs ? obs.id : 0].join("|") };
  }

  // the IconLayer with an upright card. The shader measures how many pixels a
  // metre of trunk rises on screen at this tree (so it holds in the map's
  // perspective and the isometric's parallel view alike, whatever the tilt),
  // and gives each vertex the depth of the trunk at its row's height, the
  // foot moved along the ground by the tree's pull. With `snap` (the drawing's
  // view at rest) it also moves each sprite by under half a pixel, so that its
  // texels land on the screen's pixels.
  let _TreeLayer = null;
  function treeLayerClass() {
    if (_TreeLayer) return _TreeLayer;
    class TreeLayer extends deck.IconLayer {
      getShaders() {
        const s = super.getShaders();
        return { ...s, inject: { ...(s.inject || {}),
          "vs:#decl": "uniform vec2 treeToCam;\nuniform float treeSnap;\nin float instancePulls;\n",
          "vs:#main-end": `
  if (billboard) {
    vec3 treeAlong = vec3(treeToCam * project_size(instancePulls), 0.0);
    float treeMetre = project_size(1.0);
    vec4 treeFoot = project_position_to_clipspace(instancePositions, instancePositions64Low, treeAlong);
    vec4 treeUp = project_position_to_clipspace(instancePositions, instancePositions64Low, treeAlong + vec3(0.0, 0.0, treeMetre));
    float treePx = length((treeUp.xy / treeUp.w - treeFoot.xy / treeFoot.w) * project_uViewportSize) * 0.5 / project_uDevicePixelRatio;
    if (treePx > 0.0001) {
      vec4 treeAt = project_position_to_clipspace(instancePositions, instancePositions64Low,
        treeAlong + vec3(0.0, 0.0, treeMetre * pixelOffset.y / treePx));
      gl_Position.z = treeAt.z / treeAt.w * gl_Position.w;
    }
    if (treeSnap > 0.5) {
      // the anchor on a whole device pixel: a sprite shown at its cell's size then has its texels on the pixel grid
      vec4 treeAnchor = project_position_to_clipspace(instancePositions, instancePositions64Low, vec3(0.0));
      vec2 treePixel = (treeAnchor.xy / treeAnchor.w * 0.5 + 0.5) * project_uViewportSize;
      gl_Position.xy += (floor(treePixel + 0.5) - treePixel) / project_uViewportSize * 2.0 * gl_Position.w;
    }
  }
` } };
      }
      initializeState() {
        super.initializeState();
        this.getAttributeManager().addInstanced({ instancePulls: { size: 1, accessor: "getPull", defaultValue: 0 } });
      }
      draw(opts) {
        if (this.state.model) this.state.model.setUniforms({ treeToCam: this.props.toCam, treeSnap: this.props.snap ? 1 : 0 });
        super.draw(opts);
      }
    }
    TreeLayer.layerName = "TreeLayer";
    TreeLayer.defaultProps = { getPull: { type: "accessor", value: 0 }, toCam: { type: "array", value: [0, 0] }, snap: false };
    return (_TreeLayer = TreeLayer);
  }

  // one icon layer: at() maps a record to the layer's coordinate ([lng, lat, 0]
  // on the map; centred metres in the isometric view, with CARTESIAN); ppm is
  // the view's pixels per metre, which sizes the sprites and their lines;
  // exact: the view is at rest (buildAtlas); standing (stand()) carries the
  // trees' pulls for the view; alpha: each tree's strength, 0-255 by index (a
  // plan's drawing fades the trees outside its area), redrawn when alphaKey changes
  function layer({ id, trees, at, iso, hover, trig = [], style = "ink", ppm = null, standing = null, exact = true, alpha = null, alphaKey = "" }) {
    if (!trees || !trees.length) return [];
    const scale = ppm > 0 ? ppm : 8, a = buildAtlas(style, scale, trees, exact);
    if (!a) return [];
    const pull = standing && standing.pulls, icon = (t) => t.h + ":" + iconOf(t);
    // At rest in the drawing's view a sprite is shown at exactly its cell —
    // within a pixel of the recorded height — and on the pixel grid, texel for
    // pixel. (The map's perspective sizes every tree differently: it scales them.)
    const fit = !!iso && a.exact, perM = scale * pixelRatio();
    const size = fit ? (t) => { const sp = a.cells[icon(t)]; return sp.grow === 1 ? sp.cell / perM : t.h; } : (t) => t.h;
    return [new (treeLayerClass())({
      id, data: trees, iconAtlas: a.canvas, iconMapping: a.mapping, getIcon: icon,
      getPosition: at, getSize: size, sizeUnits: "meters",
      // the ink sprite carries its own translucency (the crown) under an opaque halo, so its layer is opaque
      sizeMinPixels: 6, billboard: true, alphaCutoff: 0.08, opacity: style === "ink" ? 1 : 0.92,
      pickable: !!hover, onHover: hover,
      toCam: standing ? standing.toCam : [0, 0], snap: fit,
      getPull: pull ? (t, { index }) => pull[index] || 0 : 0,
      // (the sprite's own colours are kept; only the alpha of this colour is used)
      getColor: alpha ? (t, { index }) => [0, 0, 0, alpha[index]] : [0, 0, 0, 255],
      ...(iso ? { coordinateSystem: deck.COORDINATE_SYSTEM.CARTESIAN, textureParameters: SHARP } : {}),
      updateTriggers: { getPosition: trig, getSize: [a.key, fit, ...trig], getIcon: [a.key], getPull: [standing ? standing.key : "", ...trig],
        getColor: [alpha ? alphaKey : "", ...trig] },
    })];
  }

  function describe(t) {
    if (!t) return "";
    const name = t.name || [t.genus, t.species].filter(Boolean).join(" ") || "tree";
    return `${name} · ${t.h} m · Ø ${t.d} cm trunk · ${NOTE}`;
  }

  // ---- nearby: one fetch per place (the open site's click, a plan's centre)
  const NEAR = { key: null, trees: [], radius: 0, loading: false };
  async function ensureNearby({ lng, lat, radius, key }, onDone) {
    if (NEAR.key === key) return NEAR.trees;
    NEAR.key = key; NEAR.trees = []; NEAR.loading = true;
    try {
      const r = await fetch(`/api/trees?lng=${lng}&lat=${lat}&radius=${Math.round(radius)}`);
      const out = await r.json();
      if (!r.ok) throw new Error(out.error || ("HTTP " + r.status));
      if (NEAR.key !== key) return NEAR.trees;      // the place changed meanwhile
      NEAR.trees = out.trees || []; NEAR.radius = out.radius_m;
    } catch (err) {
      if (NEAR.key === key) NEAR.key = null;
      throw err;
    } finally {
      NEAR.loading = false;
      if (onDone) onDone();
    }
    return NEAR.trees;
  }
  const nearby = () => NEAR.trees;
  const nearbyKey = () => NEAR.key;
  function clearNearby() { NEAR.key = null; NEAR.trees = []; }

  // ---- citywide: the fabric grid's tiles, nearest to the view first
  const ALL = { on: false, grid: null, tiles: new Map(), active: 0, queue: [], rev: 0, wantKey: "" };
  const MAX_TILES_IN_VIEW = 30, KEEP_TILES = 90, CONCURRENT = 4, REACH_M = 1600;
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
      fetch(`/api/trees/tile?ix=${t.ix}&iy=${t.iy}`)
        .then((r) => r.json().then((out) => { if (!r.ok) throw new Error(out.error || r.status); return out; }))
        .then((out) => { ALL.tiles.set(t.key, { status: "ready", trees: out.trees || [], at: Date.now() }); })
        .catch(() => { ALL.tiles.delete(t.key); })
        .finally(() => { ALL.active--; ALL.rev++; onChange(); pump(onChange); });
    }
  }
  async function refreshAll(map, onChange) {
    if (!ALL.on) return;
    await ensureGrid();
    const want = wanted(map), keys = new Set(want.map((t) => t.key));
    ALL.wantKey = [...keys].join(";");
    ALL.queue = want.filter((t) => !ALL.tiles.has(t.key));
    const ready = [...ALL.tiles.entries()].filter(([k, v]) => v.status === "ready" && !keys.has(k));
    if (ALL.tiles.size > KEEP_TILES) {
      ready.sort((a, b) => a[1].at - b[1].at);
      for (const [k] of ready.slice(0, ALL.tiles.size - KEEP_TILES)) ALL.tiles.delete(k);
      ALL.rev++;
    }
    pump(onChange);
    onChange();
  }
  let _all = null;
  function allTrees() {
    if (_all && _all.rev === ALL.rev) return _all.trees;
    const trees = [];
    for (const t of ALL.tiles.values()) if (t.status === "ready") trees.push(...t.trees);
    _all = { rev: ALL.rev, trees };
    return trees;
  }
  const allState = () => ({ on: ALL.on, loading: ALL.active + ALL.queue.length,
    tooFar: !!ALL.grid && ALL.wantKey === "", tiles: [...ALL.tiles.values()].filter((t) => t.status === "ready").length });
  function setAll(on) { ALL.on = !!on; ALL.rev++; if (!on) ALL.queue = []; }

  return { NOTE, MAP_MIN_PITCH, ISO_MAX_ELEVATION, buildAtlas, spriteSpec, needsOf, detailOf, STYLES, iconOf, layer, describe,
    obstacles, pulls, stand, halfWidth,
    visibleOnMap, visibleInIso, ensureNearby, nearby, nearbyKey, clearNearby,
    refreshAll, allTrees, allState, setAll, allOn: () => ALL.on, allRev: () => ALL.rev };
})();

if (typeof module !== "undefined") module.exports = window.TREES;
