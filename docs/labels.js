/* Face-locked dimension labels (window.LABELS): every dimension is drawn as
   a decal lying ON the face it describes — a strip of text along the edge it
   measures, like the annotations of a volume diagram — instead of a
   billboard floating at a point. A building's width sits on its top face
   along the front edge, its height on the line below, its depth along the
   side edge (on the roof slope that faces the camera for a pitched roof, on
   the wall under the eave at a gable end); the frontage lies in the street
   along the front lot line; a setback lies in its yard beside the tick that
   measures it; an envelope height lies on the envelope's top face. The
   decals turn with the model, so they stay attached while the view rotates;
   only the reading direction is chosen per frame (never upside down, never
   mirrored) and, for a pitched roof, which slope carries the label.

   Each dimension record from an engine carries `place`:
     { kind: "edge", a, b, side, z?, gap?, room?, at?, beside? }
         a flat strip along the line a->b (metres, xy) extending in `side`
         (unit, xy) from the line, at height z; `room` is how far the strip
         may extend; `at` (0..1) puts the text at that fraction of the line,
         `beside` shifts it so its near end sits there (a setback's tick)
     { kind: "wall", a, b, out, z0, z1 }
         horizontal text on the vertical wall a->b (outward normal `out`),
         hanging under its top edge z1
     { kind: "building", b: B, role: "width" | "depth" | "height" }
         B = { ring (xy, any orientation), z0, z1 (eave / top), roof?:
         { type: "flat" | "gable" | "hip", ridge, axis: "x" | "y" }, front,
         right (edge indices; rear/left opposite) }: width and height on the
         face above the front edge (the rear's when that one faces away),
         depth on the face above the right edge (else the left)
   `text` is the display text (uppercase, no clause reference: those stay in
   the panel's clause rows), `short` a fallback when the full text does not
   fit, `tone` one of site / massing / envelope / existing, `tick` draws the
   record's `path` as a thin tick (setbacks). A record without `place` (the
   server's estimate dimensions) gets a flat strip along its path.

   Text is rasterised once per string (Inter, uppercase, letter-spaced, a
   faint halo for faces of the same tone) and mapped onto a quad of a fixed
   height on the ground (SIZE_M), so a label reads at the model's own scale
   and never grows with the zoom; a label too long for its edge or its strip
   shrinks, then falls back to `short`, then stays off. Presentation only:
   every number comes from the engine. */

window.LABELS = (() => {
  const PX = 56;                                        // raster glyph size (canvas px); the quad is 1.35x that
  const FONT = (px) => `700 ${px}px Inter, "Segoe UI", system-ui, sans-serif`;
  const SPACING = "0.08em";
  const TONE = { site: [48, 58, 86, 172], massing: [34, 42, 66, 180], envelope: [44, 78, 158, 184], existing: [96, 92, 86, 168] };
  const HALO = "rgba(255,255,255,.58)";
  const SIZE_M = 0.6;                                   // quad height in metres: fixed, never follows the zoom
  const MIN_FIT = 0.25;                                 // a label squeezed under this (m) is dropped
  const ROOM_DEFAULT = 2.4;                             // a strip with no outline given stops here (m)
  const GAP = 0.3, OFF = 0.035, LINE = 1.25;            // edge gap, lift off the face, line pitch (x quad height)

  // ---- text rasters (one canvas per string + tone)
  const cache = new Map();
  const readyCbs = [];
  if (typeof document !== "undefined" && document.fonts && document.fonts.load) {
    document.fonts.load(FONT(PX)).then(() => { cache.clear(); readyCbs.forEach((f) => f()); }).catch(() => {});
  }
  function raster(text, tone) {
    const key = text + "|" + tone.join(",");
    let r = cache.get(key);
    if (r) return r;
    if (typeof document === "undefined") {              // headless (node tests): the quad's proportions only
      r = { image: null, aspect: (text.length * 0.62 + 0.6) / 1.35 };
      cache.set(key, r);
      return r;
    }
    const c = document.createElement("canvas"), pad = Math.round(PX * 0.3);
    let ctx = c.getContext("2d");
    ctx.font = FONT(PX); ctx.letterSpacing = SPACING;
    const tw = Math.ceil(ctx.measureText(text).width);
    c.width = tw + pad * 2; c.height = Math.round(PX * 1.35);
    ctx = c.getContext("2d");
    ctx.font = FONT(PX); ctx.letterSpacing = SPACING;
    ctx.textBaseline = "middle"; ctx.textAlign = "left"; ctx.lineJoin = "round";
    ctx.lineWidth = PX * 0.16; ctx.strokeStyle = HALO;
    ctx.strokeText(text, pad, c.height / 2);
    ctx.fillStyle = `rgba(${tone[0]},${tone[1]},${tone[2]},${(tone[3] == null ? 255 : tone[3]) / 255})`;
    ctx.fillText(text, pad, c.height / 2);
    r = { image: c, aspect: c.width / c.height };
    cache.set(key, r);
    return r;
  }
  // "Front building · 9.7 m width · §3.2.2.3" -> "9.7 M WIDTH"
  const tidy = (label) => String(label || "").replace(/\s*·\s*§.*$/, "").replace(/\s*·\s*Atlas\s*$/i, "")
    .replace(/^.*?·\s*(?=\d)/, "").toUpperCase().replace(/\s+/g, " ").trim();

  // ---- vectors (3-vectors; xy pairs are promoted with z 0)
  const z3 = (p) => [p[0], p[1], p[2] || 0];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], (a[2] || 0) + (b[2] || 0)];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], (a[2] || 0) - (b[2] || 0)];
  const mul = (a, k) => [a[0] * k, a[1] * k, (a[2] || 0) * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + (a[2] || 0) * (b[2] || 0);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = (a) => Math.hypot(a[0], a[1], a[2] || 0);
  const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, (a[2] || 0) / l]; };
  const neg = (a) => [-a[0], -a[1], -(a[2] || 0)];
  const signedArea = (ring) => ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;

  // ---- cameras: `right` (screen right) and `toCam` (towards the eye), unit, world metres
  function mapCamera(bearingDeg, pitchDeg) {
    const b = bearingDeg * Math.PI / 180, p = pitchDeg * Math.PI / 180;
    return { right: [Math.cos(b), -Math.sin(b), 0], toCam: [-Math.sin(b) * Math.sin(p), -Math.cos(b) * Math.sin(p), Math.cos(p)] };
  }
  // from a deck viewport (the isometric OrbitView): the rows of the view
  // matrix's rotation are the camera axes in world space
  function viewportCamera(vp) {
    const V = vp.viewMatrix;
    return { right: norm([V[0], V[4], V[8]]), toCam: norm([V[2], V[6], V[10]]) };
  }

  // ---- faces a label can lie on: { N (unit normal), e (unit along the edge), a, b (the edge, 3D),
  // L, U (unit, in the face, away from the edge), room (extent along U), lift (off the face), taper }
  function edgeFace(a2, b2, side2, z, room) {
    const a = [a2[0], a2[1], z], b = [b2[0], b2[1], z], d = sub(b, a);
    return { N: [0, 0, 1], e: norm(d), a, b, L: len(d), U: norm([side2[0], side2[1], 0]),
      room: room == null ? ROOM_DEFAULT : room, lift: [0, 0, OFF], taper: 0 };
  }
  function wallFace(a2, b2, out2, z0, z1) {
    const a = [a2[0], a2[1], z1], b = [b2[0], b2[1], z1], d = sub(b, a), N = norm([out2[0], out2[1], 0]);
    return { N, e: norm(d), a, b, L: len(d), U: [0, 0, -1], room: z1 - z0, lift: mul(N, OFF), taper: 0 };
  }
  // the faces above each edge of a building's top ring: the flat top, the
  // roof slope rising from that eave, or (a gable end) the wall under it
  function buildingFaces(B, plan2D) {
    const ring = B.ring, n = ring.length, ccw = signedArea(ring) > 0, roof = B.roof || { type: "flat" };
    const front = B.front == null ? 0 : B.front, right = B.right == null ? (front + 1) % n : B.right;
    const rear = B.rear == null ? (front + 2) % n : B.rear, left = B.left == null ? (right + 2) % n : B.left;
    const faces = [];
    for (let i = 0; i < n; i++) {
      const a2 = ring[i], b2 = ring[(i + 1) % n], d2 = [b2[0] - a2[0], b2[1] - a2[1]], L2 = Math.hypot(d2[0], d2[1]) || 1;
      const e2 = [d2[0] / L2, d2[1] / L2];
      const out2 = ccw ? [e2[1], -e2[0]] : [-e2[1], e2[0]], in2 = [-out2[0], -out2[1]];
      const room = Math.max(0.1, ...ring.map((p) => (p[0] - a2[0]) * in2[0] + (p[1] - a2[1]) * in2[1]));
      // (a shed — the building editor's form — is one slope rising from the front eave across the whole depth)
      const shed = roof.type === "shed", pitched = roof.type === "gable" || roof.type === "hip" || shed;
      const parallel = roof.axis === "y" ? (i === right || i === left) : (i === front || i === rear);
      let f;
      const side = i === right || i === left;
      if (B.sides === "wall" && side && !plan2D) f = wallFace(a2, b2, out2, B.z0, B.z1);   // the depth on the side wall (a partial top storey's deck is short)
      else if (!pitched) f = edgeFace(a2, b2, in2, B.z1, room);
      else if (shed ? i !== front : (roof.type === "gable" && !parallel)) f = wallFace(a2, b2, out2, B.z0, B.z1);
      else {
        const half = shed ? room : room / 2, k = Math.max(0.05, (roof.ridge == null ? B.z1 : roof.ridge) - B.z1) / Math.max(0.3, half);
        const s = Math.sqrt(1 + k * k), a = [a2[0], a2[1], B.z1], b = [b2[0], b2[1], B.z1];
        const N = [k * out2[0] / s, k * out2[1] / s, 1 / s];
        f = { N, e: norm(sub(b, a)), a, b, L: L2, U: [in2[0] / s, in2[1] / s, k / s], room: half * s,
          lift: mul(N, OFF), taper: roof.type === "hip" ? (parallel ? 0.6 : (L2 / 2) / (half * s)) : 0 };
      }
      faces.push({ ...f, edge: i, kind: f.U[2] === -1 ? "wall" : !pitched ? "top" : "slope" });
    }
    return { faces, front, right, rear, left };
  }
  const visibility = (f, cam) => dot(f.N, cam.toCam);
  function pickFace(faces, prefer, cam) {
    for (const i of prefer) { const f = faces.find((x) => x.edge === i); if (f && visibility(f, cam) > 0.12) return f; }
    return faces.filter((f) => visibility(f, cam) > 0.12).sort((p, q) => visibility(q, cam) - visibility(p, cam))[0] || null;
  }

  // a text strip on a face: centred along the edge (or at `at`, beside it),
  // `line` strips in from the edge; shrunk to fit the edge and the face
  // `line` counts earlier strips on this face (their height is `lineH`), so
  // stacked labels never overlap; the strip never runs past the face's room
  function placeOn(face, text, tone, cam, h0, { line = 0, lineH = 0, at = 0.5, beside = false } = {}) {
    const { image, aspect } = raster(text, tone);
    const off = GAP + line * lineH * LINE;
    let h = Math.min(h0, Math.max(0, face.room - off - 0.05)), w = h * aspect;
    const margin = 0.12 + face.taper * (off + h);
    const avail = Math.max(0, face.L - 2 * margin);
    if (w > avail) { h *= avail / w; w = avail; }
    if (!(h >= MIN_FIT)) return null;
    const m = add(face.a, mul(sub(face.b, face.a), at));
    const shift = beside ? (at < 0.5 ? 1 : -1) * (w / 2 + 0.22) : 0;
    const c = add(add(m, mul(face.U, off + h / 2)), add(mul(face.e, shift), face.lift));
    const flip = dot(face.e, cam.right) < 0;
    const u = flip ? neg(face.e) : face.e, v = cross(face.N, u);
    const hw = mul(u, w / 2), hh = mul(v, h / 2);
    return { image, h, w, off, key: `${face.edge == null ? "" : face.edge}${flip ? "r" : "f"}${Math.round(h * 20)}`,
      bounds: [sub(sub(c, hw), hh), add(sub(c, hw), hh), add(add(c, hw), hh), sub(add(c, hw), hh)] };
  }
  // the full text, unless it would shrink well under the size the short form keeps
  function placeBest(face, dim, tone, cam, h0, opts) {
    const full = placeOn(face, dim.text || tidy(dim.label), tone, cam, h0, opts);
    if (!dim.short) return full;
    const brief = placeOn(face, dim.short, tone, cam, h0, opts);
    if (!full) return brief;
    return brief && full.h < 0.7 * brief.h ? brief : full;
  }

  // a record without `place` (the server's estimate dimensions): a strip
  // along its path, or at the top of a vertical post
  function fallbackPlace(dim) {
    const p = dim.path || [];
    if (p.length < 2) return null;
    const a = z3(p[0]), b = z3(p[p.length - 1]), d = sub(b, a);
    if (Math.abs(d[2]) > Math.hypot(d[0], d[1])) {
      const top = Math.max(a[2], b[2]), m = dim.mid || a;
      return { kind: "edge", a: [m[0] - 1, m[1]], b: [m[0] + 1, m[1]], side: [0, 1], z: top, gap: 0.1 };
    }
    const e = norm(d);
    return { kind: "edge", a: [a[0], a[1]], b: [b[0], b[1]], side: [-e[1], e[0]], z: a[2], gap: 0.15 };
  }

  const toneOf = (dim) => TONE[dim.tone] || (dim.scope === "envelope" ? TONE.envelope
    : dim.place && dim.place.kind === "building" ? TONE.massing : TONE.site);

  // placements for a set of dimension records: { image, bounds, h, w, key, dim }
  function plan({ dims, cam, plan2D }) {
    if (!dims || !dims.length) return [];
    const view = plan2D ? { right: [1, 0, 0], toCam: [0, 0, 1] } : cam;
    const h0 = SIZE_M;
    const built = new Map(), stacked = new Map(), out = [];
    for (const dim of dims) {
      const tone = toneOf(dim), text = dim.text || tidy(dim.label);
      if (!text) continue;
      const p = dim.place || fallbackPlace(dim);
      if (!p) continue;
      let face = null, opts = {};
      if (p.kind === "edge") {
        face = edgeFace(p.a, p.b, p.side, p.z || 0, p.room);
        if (p.gap != null) face.gapOverride = p.gap;
        opts = { at: p.at == null ? 0.5 : p.at, beside: !!p.beside };
      } else if (p.kind === "wall") {
        face = wallFace(p.a, p.b, p.out, p.z0 || 0, p.z1);
        if (visibility(face, view) <= 0.12) continue;
      } else if (p.kind === "building" && p.b && p.b.ring && p.b.ring.length > 2) {
        let bf = built.get(p.b);
        if (!bf) { bf = buildingFaces(p.b, plan2D); built.set(p.b, bf); }
        // fixed faces: width and height above the front edge, depth above the
        // right edge, whatever the view (a face turned away hides its label)
        const edge = p.role === "depth" ? bf.right : bf.front;
        face = bf.faces.find((f) => f.edge === edge) || null;
        if (!face) continue;
        // labels that land on the same face stack away from its edge
        const key = bf.faces.indexOf(face), st = stacked.get(p.b) || new Map();
        const prev = st.get(key) || { n: 0, h: 0 };
        opts = { line: prev.n, lineH: prev.h };
        const placed = placeBest(face, dim, tone, view, h0, opts);
        if (placed) { out.push({ ...placed, dim }); st.set(key, { n: prev.n + 1, h: Math.max(prev.h, placed.h) }); stacked.set(p.b, st); }
        continue;
      }
      if (!face) continue;
      if (face.gapOverride != null) { const g = face.gapOverride; face.a = add(face.a, mul(face.U, g - GAP)); face.b = add(face.b, mul(face.U, g - GAP)); face.room -= g - GAP; }
      const placed = placeBest(face, dim, tone, view, h0, opts);
      if (placed) out.push({ ...placed, dim });
    }
    return out;
  }
  const signature = (opts) => plan(opts).map((p) => p.key).join("|");

  // deck layers: one BitmapLayer per label, plus the ticks. `toCoord` maps a
  // metric [x, y, z] to the layer's coordinate system (lng/lat on the map,
  // centred metres in the isometric view); in the 2D plan view every decal
  // and tick is flattened to the ground, over the flattened faces.
  function layers(opts) {
    const { toCoord, plan2D, iso, prefix = "dims" } = opts;
    const coord = iso ? { coordinateSystem: deck.COORDINATE_SYSTEM.CARTESIAN } : {};
    const at = (q) => toCoord(plan2D ? [q[0], q[1], 0.07] : q);
    const out = plan(opts).map((p, i) => new deck.BitmapLayer({
      id: `${prefix}-label-${i}`, image: p.image, bounds: p.bounds.map(at), pickable: false, ...coord,
      parameters: { depthWriteEnabled: false, depthCompare: plan2D ? "always" : "less-equal" },
    }));
    // the ticks: the label's colour through everything on the map; in a
    // drawing (opts.tick = { color, depth: true }) a thin grey line that a
    // building in front hides
    const ticks = (opts.dims || []).filter((d) => d.tick && d.path && d.path.length >= 2);
    const tk = opts.tick || {};
    if (ticks.length) out.push(new deck.PathLayer({
      id: `${prefix}-label-ticks`, data: ticks, ...coord, billboard: !!iso,
      getPath: (d) => d.path.map((q) => at([q[0], q[1], (q[2] || 0) + 0.05])),
      getColor: (d) => tk.color || toneOf(d), getWidth: tk.color ? 0.8 : 0.07, widthUnits: tk.color ? "pixels" : "meters", widthMinPixels: 1,
      parameters: { depthWriteEnabled: false, depthCompare: tk.depth ? "less-equal" : "always" },
    }));
    return out;
  }

  // ---- helpers for the engines' `place` records
  // the edge of a ring whose midpoint is nearest a point (the front lot edge's midpoint)
  function nearestEdge(ring, pt) {
    let best = 0, bd = Infinity;
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length], m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const d = Math.hypot(m[0] - pt[0], m[1] - pt[1]);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }
  // inward unit normal of edge i of a ring (towards its interior)
  function inwardOf(ring, i) {
    const p = ring[i], q = ring[(i + 1) % ring.length], d = [q[0] - p[0], q[1] - p[1]], L = Math.hypot(d[0], d[1]) || 1;
    const n = signedArea(ring) > 0 ? [-d[1] / L, d[0] / L] : [d[1] / L, -d[0] / L];
    return n;
  }
  // a flat strip along edge i of a ring, inward (on a top face) or outward
  function alongEdge(ring, i, z, outward, extra = {}) {
    const n = inwardOf(ring, i), a = ring[i];
    const room = outward ? undefined : Math.max(0.1, ...ring.map((p) => (p[0] - a[0]) * n[0] + (p[1] - a[1]) * n[1]));
    return { kind: "edge", a, b: ring[(i + 1) % ring.length], side: outward ? [-n[0], -n[1]] : n, z, room, ...extra };
  }
  const fmt = (v) => (Math.round(v * 100) / 100).toString();
  // the frontage of a front-edge frame (lotframe.js: x along the front lot
  // line, y inward), lying in the street just outside that line
  function frontageDim(frame, { clause, suffix, width, word = "frontage" } = {}) {
    const w = fmt(width == null ? frame.frontage : width);
    const a = frame.toWorld([0, 0]), b = frame.toWorld([w === fmt(frame.frontage) ? frame.frontage : width, 0]);
    const o = frame.toWorld([0, -1]);
    return { path: [[a[0], a[1], 0], [b[0], b[1], 0]], mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0],
      label: `${w} m ${word}${clause ? " · §" + clause : ""}${suffix ? " · " + suffix : ""}`, text: `${w} M ${word.toUpperCase()}`,
      scope: "massing", tone: "site", place: { kind: "edge", a, b, side: [o[0] - a[0], o[1] - a[1]], z: 0, gap: 0.45, room: 3 } };
  }
  // the three records of a building: width, depth, height (with its limit)
  function buildingDims(B, { name, width, depth, height, limit, scope = "massing", clause } = {}) {
    const who = name ? name + " · " : "";
    const lim = limit != null && isFinite(limit) ? ` · LIMIT ${fmt(limit)} M` : "";
    const ref = clause ? " · §" + clause : "";
    return [
      { label: `${who}${fmt(width)} m width${ref}`, text: `${fmt(width)} M WIDE`, scope, tone: "massing", place: { kind: "building", b: B, role: "width" } },
      { label: `${who}${fmt(depth)} m depth${ref}`, text: `${fmt(depth)} M DEEP`, scope, tone: "massing", place: { kind: "building", b: B, role: "depth" } },
      { label: `${who}${fmt(height)} m height${limit != null && isFinite(limit) ? " / " + fmt(limit) + " m limit" : ""}${ref}`,
        text: `${fmt(height)} M HIGH${lim}`, short: `${fmt(height)} M HIGH`, scope, tone: "massing", place: { kind: "building", b: B, role: "height" } },
    ];
  }

  return { TONE, SIZE_M, mapCamera, viewportCamera, plan, signature, layers, tidy, raster,
    nearestEdge, inwardOf, alongEdge, buildingDims, frontageDim, fmt, onReady: (cb) => readyCbs.push(cb) };
})();

if (typeof module !== "undefined") module.exports = window.LABELS;
