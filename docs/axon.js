/* Architectural drawing style for the isometric view (window.AXON): the
   massing as a line drawing on paper. Every face is filled in one of a few
   flat tones stepped by its orientation to one fixed light (tops and lit
   walls white, the walls across the light a light grey, the walls away
   from it a step darker), outlined with a thin dark line, and textured by
   a hatch that tells the material — vertical siding lines on the walls,
   course lines parallel to the eave on a pitched roof, nothing on a flat
   top. The same light casts the ground shadow (app.js shadowLayers), so the
   shaded walls and the shadow agree. The lot carries a stipple of dots, the
   surroundings are drawn as white translucent volumes with their outlines,
   and the public trees (trees.js) as line silhouettes.

   A second version of the same drawing, use colours (USE below; the "use
   colours" button), puts one pale colour per use — dwelling, non-dwelling,
   industrial — on the subject's faces in place of white and its greys.

   Presentation only: the faces are the engine's, moved by LIFT (3 cm) off
   their plane only so lines and hatch never fight the fill for depth.
   Classic script. */

window.AXON = (() => {
  const LIGHT = norm3([-0.55, -0.42, 0.72]);          // towards the light: high, from the front-left (the default)
  // A white drawing: the paper is white, and so is every face of the subject
  // the light reaches (tops, lit walls); the faces turned from it take
  // neutral greys, kept light. No warm paper tone and no colour tint anywhere:
  // an off-white read as pale yellow, and the whole as grey.
  const PAPER = [255, 255, 255];
  const TOP = [255, 255, 255], LIT = [255, 255, 255], LIGHT_ = [246, 246, 246], MID = [230, 230, 230], DARK = [212, 212, 212];
  // the surroundings sit between the white of the subject and the trees and
  // the grey of the blocks they stand on (app.js ISO_BLOCK, 247): a touch off
  // white, to tell them from the subject (pure white, they read as more of the
  // same building), yet lighter than the ground (under it — 242, 245 — they
  // read as too grey)
  const CONTEXT_FILL = [251, 251, 251, 235], CONTEXT_LINE = [104, 104, 104, 118];
  // the surroundings under the sun (the shadow toggle): the faces turned from
  // it take two more light steps, never darker than the subject's mid grey
  const CONTEXT_SHADE = [244, 244, 244, 235], CONTEXT_DARK = [239, 239, 239, 235];
  // (the hatch is a light texture: at full weight it turned every wall grey)
  const LINE = [48, 48, 48, 235], FLOOR = [84, 84, 84, 150], HATCH = [70, 70, 70, 62];
  const WALL_SPACING = 0.32, ROOF_SPACING = 0.3, LIFT = 0.03, MIN_AREA = 0.6;
  // an opening's lines: a hairline, lighter than a wall's edge; a pane wider than this carries a mullion (m)
  const OPENING_LINE = [62, 66, 74, 210], MULLION_OVER = 1.0;
  const HATCH_MIN_PX = 4.5;                              // hatch lines never closer than this on screen

  function norm3(v) { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

  // Newell's normal of a 3D ring (outward for the engines' rings) and its area
  function normalOf(ring) {
    let n = [0, 0, 0];
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q = ring[(i + 1) % ring.length];
      n = [n[0] + (p[1] - q[1]) * (p[2] + q[2]), n[1] + (p[2] - q[2]) * (p[0] + q[0]), n[2] + (p[0] - q[0]) * (p[1] + q[1])];
    }
    const area = Math.hypot(n[0], n[1], n[2]) / 2;
    return { n: area > 1e-9 ? mul(n, 1 / (2 * area)) : [0, 0, 1], area };
  }
  const kindOf = (n) => (n[2] > 0.95 ? "top" : Math.abs(n[2]) < 0.1 ? "wall" : n[2] < -0.5 ? "under" : "slope");
  // the light of a drawing sits high on the viewer's left, so of the two walls
  // that face the camera the left one is white and the right one mid grey
  // (cam: { right, toCam } unit vectors, labels.js)
  function lightFor(cam) {
    if (!cam) return LIGHT;
    const h = norm3([cam.toCam[0], cam.toCam[1], 0]), r = cam.right;
    return norm3([0.35 * h[0] - 0.55 * r[0], 0.35 * h[1] - 0.55 * r[1], 0.75]);
  }
  // the stepped grey of a face under `light`; an opening the building editor
  // put on a wall (arch.js: part "glass" / "door") is that wall's grey taken
  // down, so a window reads as a pane in whatever light its wall is in
  const OPENING = { glass: 0.8, door: 0.66 };
  // use: the drawing's second version (USE below) — the face's use takes the
  // place of white and its greys; null draws the white version
  function shadeOf(n, kind, light = LIGHT, part = null, use = null) {
    if (kind === "top") return use ? useTone(use, TOP) : TOP;
    const l = dot(n, light), grey = l > 0.45 ? LIT : l > 0.1 ? LIGHT_ : l > -0.45 ? MID : DARK;
    if (OPENING[part]) return grey.map((v) => Math.round(v * OPENING[part]));
    return use ? useTone(use, grey) : grey;
  }

  // ---- Use colours: the same drawing with one pale colour per use on the
  // subject's faces, where the white version has white and its greys. A use
  // has two tones — `pale` where the white drawing is white (tops, lit
  // walls), `deep` where it has its darkest grey — and the steps between are
  // mixed by the grey the face would have had, so the one light reads the same
  // in both versions and on every use. Which use a face has is its engine's
  // word (face.use, set by each adapter from the storey band it belongs to),
  // in the three classes the engines can tell apart: dwelling; non-dwelling
  // (the C-2 family's non-dwelling storeys whatever the pathway — a shop, an
  // office, a library — and a retail base); industrial (the I districts'
  // models). A face with none — an existing building, a basic envelope
  // volume, a mechanical penthouse — keeps the white drawing's tones, and an
  // opening stays a neutral pane. The hues are the map's zoning families'
  // (palette.js: residential yellow, commercial coral, industrial slate
  // blue), kept pale: a use's deepest tone is about as light as the white
  // drawing's darkest grey. The yellow sits between R1's and RM's, a touch
  // warm (at R1's own hue the shaded walls turned greenish).
  const USE = {
    dwelling: { name: "dwelling", pale: [254, 244, 215], deep: [238, 220, 164] },
    nondwelling: { name: "non-dwelling", pale: [253, 232, 223], deep: [243, 196, 180] },
    industrial: { name: "industrial", pale: [226, 238, 251], deep: [184, 208, 236] },
  };
  // the tone of a use where the white drawing has the neutral `grey`
  function useTone(use, grey) {
    const u = USE[use];
    if (!u) return grey;
    const t = Math.max(0, Math.min(1, (LIT[0] - grey[0]) / (LIT[0] - DARK[0])));
    return u.pale.map((v, i) => Math.round(v + (u.deep[i] - v) * t));
  }
  // the uses a set of faces carries, in the table's order, and the tone each
  // shows in the drawing's key (its mid step: a swatch that reads on white)
  function usesOf(faces) {
    const seen = new Set();
    for (const f of faces || []) if (f.use && USE[f.use]) seen.add(f.use);
    return Object.keys(USE).filter((k) => seen.has(k));
  }
  const useSwatch = (use) => useTone(use, MID);
  // a surrounding building's face: white towards the light, two light steps away from it
  function contextShadeOf(n, kind, light = LIGHT) {
    if (kind === "top") return CONTEXT_FILL;
    const l = dot(n, light);
    return l > 0.1 ? CONTEXT_FILL : l > -0.45 ? CONTEXT_SHADE : CONTEXT_DARK;
  }

  // an in-plane basis: u horizontal (along a wall; along the eave of a slope), v = n x u
  function basisOf(ring, n, kind) {
    let u;
    if (kind === "top") u = [1, 0, 0];
    else { const h = cross(n, [0, 0, 1]); u = Math.hypot(h[0], h[1], h[2]) > 1e-6 ? norm3(h) : [1, 0, 0]; }
    const v = norm3(cross(n, u));
    return { o: ring[0], u, v };
  }
  // scan lines across the face's (s, t) projection: `along` "v" keeps s fixed
  // (vertical lines on a wall), "u" keeps t fixed (lines parallel to the eave)
  function scan(ring, B, n, spacing, along) {
    const pts = ring.map((p) => { const d = [p[0] - B.o[0], p[1] - B.o[1], p[2] - B.o[2]]; return [dot(d, B.u), dot(d, B.v)]; });
    const ai = along === "v" ? 0 : 1, bi = 1 - ai;          // constant coordinate, varying coordinate
    const lo = Math.min(...pts.map((p) => p[ai])), hi = Math.max(...pts.map((p) => p[ai]));
    const lift = mul(n, LIFT), out = [];
    const back = (a, b) => { const st = ai === 0 ? [a, b] : [b, a]; return add(add(add(B.o, mul(B.u, st[0])), mul(B.v, st[1])), lift); };
    for (let c = lo + spacing / 2; c < hi; c += spacing) {
      const xs = [];
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[(i + 1) % pts.length];
        if ((p[ai] - c) * (q[ai] - c) < 0) xs.push(p[bi] + (q[bi] - p[bi]) * (c - p[ai]) / (q[ai] - p[ai]));
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > 0.05) out.push({ path: [back(c, xs[i]), back(c, xs[i + 1])] });
    }
    return out;
  }

  // The engines' rings are not all wound the same way (a roof triangle may run
  // clockwise seen from outside), so a face's normal is turned to point away
  // from its building's centre — faces carry a building index (bi, or the
  // fabric's b) — before it shades, lifts or hatches the face.
  function orient(faces) {
    const groups = new Map();
    faces.forEach((f, i) => { const k = f.bi != null ? f.bi : f.b != null ? f.b : 0; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); });
    const out = new Array(faces.length);
    for (const idx of groups.values()) {
      let c = [0, 0, 0], n = 0;
      for (const i of idx) for (const p of faces[i].ring) { c = add(c, p); n++; }
      c = mul(c, 1 / Math.max(1, n));
      for (const i of idx) {
        const ring = faces[i].ring, { n: nn, area } = normalOf(ring);
        let fc = [0, 0, 0];
        for (const p of ring) fc = add(fc, p);
        fc = mul(fc, 1 / ring.length);
        const away = fc[0] - c[0], awayY = fc[1] - c[1], awayZ = fc[2] - c[2];
        // (a face that says which way it faces is believed: a carved building's
        // notch has walls that face the building's own middle — r11.js carvedFaces)
        const told = faces[i].n;
        out[i] = { n: told ? (dot(nn, told) < 0 ? mul(nn, -1) : nn) : dot(nn, [away, awayY, awayZ]) < 0 ? mul(nn, -1) : nn, area };
      }
    }
    return out;
  }
  const key3 = (p) => `${Math.round(p[0] * 50)},${Math.round(p[1] * 50)},${Math.round(p[2] * 50)}`;

  // the drawing of a set of faces: flat stepped fills, one lifted line per
  // visible edge (an edge two coplanar faces share — the diagonal of a roof
  // split into triangles — is not drawn), material hatch
  // shade: the surroundings take the light too (the shadow toggle); otherwise flat white
  // tint: the use-colour version — each face of the subject in its use's tone (USE)
  // fine: the lines of the openings the building editor put on a wall (arch.js:
  // a face with a part) — a pane's frame and, on a wide pane, its mullion.
  // They are kept apart from `lines` so a caller draws them as hairlines and
  // the profile never takes them: a window outlined like a wall, haloed like a
  // silhouette, read as a hole punched in the drawing.
  function build(faces, { context = false, light = LIGHT, ppm = 8, shade = false, tint = false } = {}) {
    const fills = [], lines = [], hatch = [], fine = [];
    const wallSp = Math.max(WALL_SPACING, HATCH_MIN_PX / ppm), roofSp = Math.max(ROOF_SPACING, HATCH_MIN_PX / ppm);
    const kept = faces.filter((f) => f.ring && f.ring.length >= 3);
    const normals = orient(kept), edges = new Map();
    kept.forEach((f, i) => {
      const ring = f.ring, { n, area } = normals[i], kind = kindOf(n);
      // (n, kind and the source face ride along: a caller that keeps the drawing
      // re-steps the greys as the light turns, and picks a face's lot)
      fills.push({ ring, color: context ? (shade ? contextShadeOf(n, kind, light) : CONTEXT_FILL)
        : shadeOf(n, kind, light, f.part, tint ? f.use : null), n, kind, src: f });
      if (kind === "under") return;
      if (f.part) {                                  // an opening: its frame, and a mullion down a wide pane
        const off = mul(n, LIFT), up = (p) => add(p, off);
        fine.push({ path: [...ring, ring[0]].map(up), b: f.b != null ? f.b : f.bi });
        if (f.part === "glass" && ring.length === 4 && Math.hypot(ring[1][0] - ring[0][0], ring[1][1] - ring[0][1]) > MULLION_OVER) {
          const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
          fine.push({ path: [up(mid(ring[0], ring[1])), up(mid(ring[3], ring[2]))], b: f.b != null ? f.b : f.bi });
        }
        return;
      }
      for (let j = 0; j < ring.length; j++) {
        const p = ring[j], q = ring[(j + 1) % ring.length], kp = key3(p), kq = key3(q);
        if (kp === kq) continue;
        const k = kp < kq ? kp + "|" + kq : kq + "|" + kp;
        let e = edges.get(k);
        if (!e) { e = { p, q, normals: [], b: f.b != null ? f.b : f.bi, use: f.use, mixed: false }; edges.set(k, e); }
        else if (e.use !== f.use) e.mixed = true;       // the faces it joins differ in use
        e.normals.push(n);
      }
      // (an opening the building editor put on a wall carries no hatch)
      if (context || area < MIN_AREA || kind === "top" || f.part) return;
      const B = basisOf(ring, n, kind);
      if (kind === "wall") hatch.push(...scan(ring, B, n, wallSp, "v"));
      else hatch.push(...scan(ring, B, n, roofSp, "u"));
    });
    for (const e of edges.values()) {
      const ns = e.normals;
      // inside one plane: not drawn — but for the line where one use meets another on a
      // wall they share (the use-colour version: a retail base under the dwelling storeys)
      if (ns.length >= 2 && ns.every((n) => dot(n, ns[0]) > 0.995) && !(tint && e.mixed)) continue;
      let lift = ns.reduce((s, n) => add(s, n), [0, 0, 0]);
      lift = mul(norm3(lift), LIFT);
      lines.push({ path: [add(e.p, lift), add(e.q, lift)], b: e.b, normals: ns });
    }
    return { fills, lines, hatch, fine };
  }

  // a jittered dot stipple inside a ring (metric xy), the paper texture of the lot
  function stipple(ring, spacing = 0.8, seed = 7) {
    let a = seed >>> 0;
    const rnd = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const inside = (p) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) c = !c; } return c; };
    const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]), out = [];
    for (let x = Math.min(...xs); x < Math.max(...xs); x += spacing)
      for (let y = Math.min(...ys); y < Math.max(...ys); y += spacing) {
        const p = [x + (rnd() - 0.5) * spacing * 0.8, y + (rnd() - 0.5) * spacing * 0.8];
        if (inside(p)) out.push(p);
      }
    return out;
  }

  // the profile of a drawing: the edges where the surface turns away from
  // the viewer (one face towards the camera, the other away) and the open
  // edges with a single face — drawn heavier, haloed, as a drawing does
  const silhouette = (lines, toCam) => lines.filter((l) => {
    const ns = l.normals || [];
    if (ns.length < 2) return true;
    const front = ns.map((n) => dot(n, toCam) > 0);
    return front.some((v) => v !== front[0]);
  });

  // A chain line (long dash, dot — the drafting line for a boundary) along
  // closed rings, laid out edge by edge in screen pixels: every edge starts
  // and ends on half a dash, so every corner is solid, and a dot sits in each
  // gap; an edge too short for the pattern is drawn solid. toScreen(p) ->
  // [x, y] px; at(p) -> the layer's coordinate. Returns { dashes: [{ path }], dots: [{ p }] }.
  const CHAIN = { dash: 13, gap: 3.5 };
  function chainLine(rings, toScreen, at) {
    const period = CHAIN.dash + 2 * CHAIN.gap, dashes = [], dots = [];
    for (const ring of rings) for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], pa = toScreen(a), pb = toScreen(b);
      const px = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
      const along = (t) => at([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      if (px < period) { dashes.push({ path: [along(0), along(1)] }); continue; }
      const n = Math.round(px / period), half = CHAIN.dash / 2 / px;
      for (let k = 0; k <= n; k++) {
        dashes.push({ path: [along(Math.max(0, k / n - half)), along(Math.min(1, k / n + half))] });
        if (k < n) dots.push({ p: along((k + 0.5) / n) });
      }
    }
    return { dashes, dots };
  }

  return { LIGHT, PAPER, TOP, LIT, MID, DARK, LINE, FLOOR, HATCH, OPENING_LINE, CONTEXT_FILL, CONTEXT_SHADE, CONTEXT_DARK, CONTEXT_LINE, LIFT, CHAIN, USE,
    normalOf, kindOf, shadeOf, contextShadeOf, lightFor, build, stipple, silhouette, chainLine, useTone, usesOf, useSwatch };
})();

if (typeof module !== "undefined") module.exports = window.AXON;
