/* Rhino-style gumball for one placed building of an r11-engine, Massing
   Atlas (atlas.js) or C-2 family / I-2 (plate.js) scenario, shared by site
   mode (the open lot's scenario) and plan mode (any lot's default model).
   Red / green arrows move the building along the lot's
   across / depth axes, the white centre square moves it freely, the blue
   squares push-pull a wall. Every drag step goes through app.js editScenario
   (R11.edit, ATLAS.edit or PLATE.edit) — the same mv / wl operations as the panel buttons — so the
   engine re-places the building and re-runs the clause checks; a step is refused only when it
   would leave the buildable region or shrink the footprint below the engine's
   minimum. Handles sit on the ground at the footprint (drawn over everything)
   so they stay exactly under the pointer while dragging.

   The host sets a target ({ sc, bi, onChange, onEnd }) and forwards the map's
   mousedown / mousemove / mouseup; everything else is here. The building
   editor (editor.js) uses the same gumball on the isometric drawing: it draws
   layers(false, { at }) in the drawing's own metres and feeds grab() /
   dragTo() the pointer's ground point; its target carries `limit` (the lot),
   so a building may leave the buildable region there — the clause checks then
   say what that costs — but not the lot.

   In the editor the gumball gives way to grips on the building itself
   (target.grips): a round grip at the middle of each wall, one on top, one at
   the centre of the footprint — and the walls and the roof are handles
   themselves (faceHandle). A wall is pushed or pulled along its normal, the
   top is dragged up or down a storey at a time, the centre grip moves the
   building (Shift: along one axis). A dragged wall lands on the edge of the
   buildable region when it comes within a few pixels of it (target.snap;
   Alt: no snap): on a 2 cm lattice just inside it, not on the 0.1 m grid
   (a centimetre lattice trips rounding edges in the engines' rows — a
   partial storey's depth is half the building's, rounded). The host says
   what a drag reads (target.readout) and hears a press that did not move
   (target.onClick). Classic script;
   uses the app.js globals map, overlay, deck, CORE, GEO, R11, m2ll, ll2m and
   isoViewport, and GAUGE (gauge.js), at call time. */

window.GIZMO = (() => {
  const COL = { X: [214, 72, 58], Y: [46, 148, 78], MOVE: [255, 255, 255], WALL: [42, 93, 143] };
  const HOT = { X: [255, 128, 110], Y: [100, 205, 130], MOVE: [140, 185, 255], WALL: [110, 160, 225] };
  // the editor's grips: white, a hairline, the accent when hot — a drawing's own marks
  const GRIP = { fill: [255, 255, 255, 255], hot: [42, 93, 143, 255], line: [40, 46, 60, 255], mark: [40, 46, 60, 255] };
  const G = { target: null, hover: null, hoverHandle: null, drag: null, raf: 0, ptr: null, iso: null };
  const keyOf = (h) => h.kind + (h.axis || "") + (h.sign || "") + (h.side || "") + (h.k != null ? "@" + h.k : "") + (h.part != null ? "p" + h.part : "") + (h.seg != null ? "#" + h.seg : "")
    + (h.win != null ? "w" + h.win : "");

  // same scenario + building keeps hover/drag state (hosts re-sync every draw)
  function setTarget(t) {
    const same = t && G.target && t.sc === G.target.sc && t.bi === G.target.bi;
    G.target = t || null;
    if (!same) { G.hover = null; G.hoverHandle = null; G.drag = null; }
  }
  const clear = () => setTarget(null);
  const target = () => G.target;
  const isDragging = () => !!G.drag;

  // placedOf / editScenario: app.js (R1-1, Atlas, and plate.js for the C-2 family and I-2)
  function building() {
    const t = G.target;
    const placed = t && placedOf(t.sc);
    const pl = placed && placed[t.bi];
    return pl ? { t, pl } : null;
  }

  // handle geometry in the building's rect frame (x across, y toward the rear)
  function handles(pl) {
    const r = pl.rect, cx = r.x0 + r.w / 2, cy = r.y0 + r.d / 2;
    // arrows stay inside the footprint and the wall squares sit just outside
    // it, so an arrowhead can never land on a wall handle
    const L = Math.max(2.2, Math.min(7, Math.min(r.w, r.d) / 2 - 0.6));
    const H = Math.min(1.6, L * 0.5), HW = Math.min(0.75, L * 0.25);   // arrowhead length / half-width (m)
    const o = 1.0;                      // wall handle offset outside the wall (m)
    const sq = (x, y, s) => [[x - s, y - s], [x + s, y - s], [x + s, y + s], [x - s, y + s]];
    const tri = (tip, back, side) => [tip, [back[0] + side[0], back[1] + side[1]], [back[0] - side[0], back[1] - side[1]]];
    const arrows = [
      { kind: "axis", axis: "x", sign: "+", color: COL.X, hot: HOT.X,
        poly: tri([cx + L, cy], [cx + L - H, cy], [0, HW]), shaft: [[cx, cy], [cx + L - H, cy]] },
      { kind: "axis", axis: "x", sign: "-", color: COL.X, hot: HOT.X,
        poly: tri([cx - L, cy], [cx - L + H, cy], [0, HW]), shaft: [[cx, cy], [cx - L + H, cy]] },
      { kind: "axis", axis: "y", sign: "+", color: COL.Y, hot: HOT.Y,
        poly: tri([cx, cy + L], [cx, cy + L - H], [HW, 0]), shaft: [[cx, cy], [cx, cy + L - H]] },
      { kind: "axis", axis: "y", sign: "-", color: COL.Y, hot: HOT.Y,
        poly: tri([cx, cy - L], [cx, cy - L + H], [HW, 0]), shaft: [[cx, cy], [cx, cy - L + H]] },
    ];
    const squares = [
      { kind: "move", color: COL.MOVE, hot: HOT.MOVE, poly: sq(cx, cy, 0.7) },
      { kind: "wall", side: "F", color: COL.WALL, hot: HOT.WALL, poly: sq(cx, r.y0 - o, 0.55) },
      { kind: "wall", side: "B", color: COL.WALL, hot: HOT.WALL, poly: sq(cx, r.y0 + r.d + o, 0.55) },
      { kind: "wall", side: "L", color: COL.WALL, hot: HOT.WALL, poly: sq(r.x0 - o, cy, 0.55) },
      { kind: "wall", side: "R", color: COL.WALL, hot: HOT.WALL, poly: sq(r.x0 + r.w + o, cy, 0.55) },
    ];
    return { r, cx, cy, arrows, squares };
  }

  // ---- the building editor's grips: on the building, in three dimensions.
  // body(): { eave, top, apex: [x, y] local, fh, floors } from the host (the
  // wall grips sit at mid-height, the top grip on the roof's highest point)
  // form(): where the host lets a building be cut into (carve.js) — { scope:
  // the storey in hand or null, k, z: that storey's mid-height, parts: per
  // side [{ part, from, to, inset }], breaks: per side [m along the wall] }.
  // A wall that is split, or any wall while a storey is in hand, has a grip
  // per part ("part": pushed in and out on its own) and a small one per split
  // ("break": slid along the wall); otherwise the wall's own grip.
  function grips(pl, t) {
    const r = pl.rect, cx = r.x0 + r.w / 2, cy = r.y0 + r.d / 2, body = (t.body && t.body()) || {};
    const eave = body.eave != null ? body.eave : pl.top, top = body.top != null ? body.top : pl.top;
    const zw = Math.min(eave, Math.max(1.2, eave / 2)), apex = body.apex || [cx, cy], F = t.form ? t.form() : null;
    // a point of a wall: s along it from its start, t in from the rectangle's edge
    const on = (side, s, t0, z) => (side === "F" ? [r.x0 + s, r.y0 + t0, z] : side === "B" ? [r.x0 + s, r.y0 + r.d - t0, z]
      : side === "L" ? [r.x0 + t0, r.y0 + s, z] : [r.x0 + r.w - t0, r.y0 + s, z]);
    const out = [];
    for (const side of ["F", "B", "L", "R"]) {
      const L = side === "F" || side === "B" ? r.w : r.d, parts = F ? F.parts[side] : null;
      if (!parts || (F.scope == null && parts.length === 1)) { out.push({ kind: "wall", side, at: on(side, L / 2, 0, zw) }); continue; }
      for (const p of parts) out.push({ kind: "part", side, part: parts.length === 1 ? null : p.part, k: F.k, at: on(side, (p.from + p.to) / 2, p.inset, F.z != null ? F.z : zw) });
      (F.breaks[side] || []).forEach((b, i) => out.push({ kind: "break", side, seg: i, at: on(side, b, 0, 0.1) }));
    }
    out.push({ kind: "move", at: [cx, cy, 0.05] });
    // the top grip (storeys) on the roof's highest point — or, where the host lets the ridge be raised (a
    // designed, pitched roof: body.ridge), at the street wall's eave, the ridge taking the highest point
    if (body.floors !== false) out.push({ kind: "top", at: body.ridge ? on("F", r.w / 2, 0, eave) : [apex[0], apex[1], top] });
    if (body.ridge) out.push({ kind: "ridge", at: [apex[0], apex[1], top] });
    return out;
  }
  // a face of the building in hand as a handle: a wall by the side its normal
  // points to (n in the drawing's axes), the roof and every top as the top grip
  function faceHandle(face) {
    const b = building();
    if (!b || !b.t.grips || !face || !face.n) return null;
    const n = face.n, th = b.pl.rect.theta * Math.PI / 180;
    if (n[2] > 0.5) { const body = (b.t.body && b.t.body()) || {}; return body.floors === false ? null : { kind: "top" }; }
    if (Math.abs(n[2]) > 0.3) return null;
    const lx = n[0] * Math.cos(th) + n[1] * Math.sin(th), ly = -n[0] * Math.sin(th) + n[1] * Math.cos(th);
    const side = ly < -0.7 ? "F" : ly > 0.7 ? "B" : lx < -0.7 ? "L" : lx > 0.7 ? "R" : null;
    return side ? { kind: "wall", side } : null;
  }
  // the handle that is hot (under the pointer, or in the hand): the host tints its face
  const hot = () => { const h = G.drag ? G.drag.handle : G.hoverHandle; return h ? { kind: h.kind, side: h.side || null, key: keyOf(h) } : null; };

  function gripLayers(b, iso) {
    const { pl, t } = b, r = pl.rect, hotKey = G.drag ? keyOf(G.drag.handle) : G.hover;
    const W3 = ([x, y, z]) => { const [wx, wy] = CORE.rotPts([[x, y]], r.theta, r.origin)[0]; return iso.at([wx, wy, z]); };
    // a wall turned from the camera keeps its grip (it shows through the building), smaller and fainter
    const cam = typeof labelCamera === "function" ? labelCamera(true) : null, th = r.theta * Math.PI / 180;
    const away = (h) => {
      if (h.kind !== "wall" || !cam || !cam.toCam) return false;
      const n = { F: [0, -1], B: [0, 1], L: [-1, 0], R: [1, 0] }[h.side];
      return (n[0] * Math.cos(th) - n[1] * Math.sin(th)) * cam.toCam[0] + (n[0] * Math.sin(th) + n[1] * Math.cos(th)) * cam.toCam[1] < 0.02;
    };
    const items = grips(pl, t).map((h) => ({ ...h, key: keyOf(h), pos: W3(h.at), away: (h.kind === "wall" || h.kind === "part" || h.kind === "break") && away({ kind: "wall", side: h.side }) }));
    const common = { coordinateSystem: deck.COORDINATE_SYSTEM.CARTESIAN, parameters: { depthWriteEnabled: false, depthCompare: "always" } };
    const trig = [hotKey, t.bi, t.sc, items.map((d) => d.key + d.pos.join() + d.away).join("|")];
    const faint = (c, d) => (d.away && d.key !== hotKey ? [c[0], c[1], c[2], 120] : c);
    const out = [
      // (a split's grip is small and dark: it is slid along the wall, not pushed)
      new deck.ScatterplotLayer({ id: "grip-handles", data: items, getPosition: (d) => d.pos, billboard: true, pickable: true,
        radiusUnits: "pixels", getRadius: (d) => (d.kind === "move" ? 7 : d.kind === "break" ? 3.6 : d.away ? 4 : 5.5) + (d.key === hotKey ? 1.5 : 0),
        filled: true, getFillColor: (d) => (d.key === hotKey ? GRIP.hot : faint(d.kind === "break" ? GRIP.mark : GRIP.fill, d)),
        stroked: true, getLineColor: (d) => faint(d.kind === "break" ? GRIP.fill : GRIP.line, d), lineWidthUnits: "pixels", getLineWidth: (d) => (d.kind === "move" ? 1.8 : 1.2),
        updateTriggers: { getPosition: trig, getRadius: trig, getFillColor: trig, getLineColor: trig }, ...common }),
      // the centre grip and the top grip carry a dot: told from the wall grips at a glance
      new deck.ScatterplotLayer({ id: "grip-marks", data: items.filter((d) => d.kind === "move" || d.kind === "top" || d.kind === "ridge"), getPosition: (d) => d.pos, billboard: true,
        radiusUnits: "pixels", getRadius: 1.7, filled: true, stroked: false,
        getFillColor: (d) => (d.key === hotKey ? GRIP.fill : GRIP.mark), updateTriggers: { getPosition: trig, getFillColor: trig }, ...common }),
    ];
    if (G.drag && t.readout) {     // what the drag reads, beside the grip in hand
      const h = G.drag.handle, say = t.readout(h, G.drag);
      const at = items.find((d) => d.key === keyOf(h)) || items.find((d) => d.kind === h.kind && (d.side || null) === (h.side || null)) || items[0];
      // (a handle that is no grip — a window — says where its readout goes)
      if (say && say.text) out.push(new deck.TextLayer({ id: "gizmo-readout", data: [{ pos: say.pos || at.pos, text: say.text }],
        getPosition: (d) => d.pos, getText: (d) => d.text, getSize: 12, billboard: true, getPixelOffset: [0, -24],
        getColor: say.bad ? [153, 27, 27, 255] : [22, 33, 58, 255], background: true,
        getBackgroundColor: [255, 255, 255, 240], backgroundPadding: [6, 3],
        fontFamily: "Inter, sans-serif", fontWeight: 600, characterSet: "auto",
        updateTriggers: { getPosition: [trig, say.pos ? say.pos.join() : ""], getText: [say.text], getColor: [say.bad] }, ...common }));
    }
    return out;
  }

  function tip(h) {
    if (!h) return null;
    if (h.kind === "top") return "drag up or down: a storey at a time · double-click: as high as the checks allow";
    if (h.kind === "ridge") return "drag up or down: the roof's pitch";
    if (h.kind === "window") return h.door ? "drag along the wall to move the door · double-click: back in its place"
      : "drag to move this window on its wall (Shift: straight) · double-click: back in its place";
    if (h.kind === "part") return h.part == null ? "drag to step this storey, and those above, back from the " + ({ F: "street", B: "rear", L: "left", R: "right" })[h.side] + " wall"
      : "drag to push this part of the wall in or out · double-click: back flush";
    if (h.kind === "break") return "drag along the wall to move the split · double-click: take it away";
    if (h.kind === "wall" && G.target && G.target.grips)
      return "drag to push-pull the " + ({ F: "street", B: "rear", L: "left", R: "right" })[h.side] + " wall · double-click: out to its limit";
    if (h.kind === "move") return "drag to move the building";
    if (h.kind === "axis") return "drag to move " + (h.axis === "x" ? "across the lot" : "along the lot");
    return "drag to push-pull the " + ({ F: "street", B: "rear", L: "left", R: "right" })[h.side] + " wall";
  }

  // iso: { at } — on the isometric drawing: at([x, y, z]) maps metres to its coordinates
  function layers(plan2D, iso) {
    const b = building();
    G.iso = iso || null;
    if (!b) return [];
    if (iso && b.t.grips) return gripLayers(b, iso);      // the building editor's grips
    const { pl, t } = b, { r, arrows, squares } = handles(pl);
    const z = 0.3;
    const W = (pts) => CORE.rotPts(pts, r.theta, r.origin).map(([x, y]) => (iso ? iso.at([x, y, z]) : m2ll([x, y, z])));
    const hotKey = G.drag ? keyOf(G.drag.handle) : G.hover;
    const items = [...arrows, ...squares].map((h) => ({ ...h, key: keyOf(h), ring: W(h.poly) }));
    const shafts = arrows.map((h) => ({ path: W(h.shaft), color: h.color, key: keyOf(h), hot: h.hot }));
    const box = W([[r.x0, r.y0], [r.x0 + r.w, r.y0], [r.x0 + r.w, r.y0 + r.d], [r.x0, r.y0 + r.d], [r.x0, r.y0]]);
    const common = { parameters: { depthWriteEnabled: false, depthCompare: "always" },
      ...(iso ? { coordinateSystem: deck.COORDINATE_SYSTEM.CARTESIAN } : {}) };
    const trig = [r.x0, r.y0, r.w, r.d, hotKey, plan2D, t.bi, t.sc];
    const out = [
      new deck.PathLayer({ id: "gizmo-box", data: [{ path: box }], getPath: (d) => d.path,
        getColor: [...COL.WALL, 190], getWidth: 1.5, widthUnits: "pixels",
        getDashArray: [4, 3], dashJustified: true,
        extensions: [new deck.PathStyleExtension({ dash: true })],
        updateTriggers: { getPath: trig }, ...common }),
      new deck.PathLayer({ id: "gizmo-shafts", data: shafts, getPath: (d) => d.path,
        getColor: (d) => [...(d.key === hotKey ? d.hot : d.color), 240], getWidth: 3, widthUnits: "pixels",
        updateTriggers: { getPath: trig, getColor: trig }, ...common }),
      new deck.SolidPolygonLayer({ id: "gizmo-handles", data: items, getPolygon: (d) => d.ring,
        filled: true, material: false,
        getFillColor: (d) => [...(d.key === hotKey ? d.hot : d.color), 255],
        pickable: true,
        updateTriggers: { getPolygon: trig, getFillColor: trig }, ...common }),
      new deck.PathLayer({ id: "gizmo-handle-edges", data: items, getPath: (d) => [...d.ring, d.ring[0]],
        getColor: (d) => (d.kind === "move" ? [30, 40, 60, 255] : [255, 255, 255, 230]),
        getWidth: (d) => (d.key === hotKey ? 2 : 1.2), widthUnits: "pixels",
        updateTriggers: { getPath: trig, getWidth: trig }, ...common }),
    ];
    if (G.drag) {   // live readout next to the dragged handle
      const D = G.drag, h = D.handle, a = D.applied;
      const fmt = (v) => (v > 0 ? "+" : "") + v.toFixed(1) + " m";
      const text = h.kind === "wall"
        ? `${{ F: "street wall", B: "rear wall", L: "left wall", R: "right wall" }[h.side]} ${fmt(a.w)} · ${r.w.toFixed(1)} × ${r.d.toFixed(1)} m`
        : `${a.x ? "across " + fmt(a.x) : ""}${a.x && a.y ? " · " : ""}${a.y ? "depth " + fmt(a.y) : ""}` || "0.0 m";
      const at = items.find((d) => d.key === keyOf(h)) || items[0];
      out.push(new deck.TextLayer({ id: "gizmo-readout", data: [{ pos: at.ring[0], text }],
        getPosition: (d) => d.pos, getText: (d) => d.text, getSize: 12, billboard: true,
        getPixelOffset: [0, -24], getColor: [22, 33, 58, 255], background: true,
        getBackgroundColor: [255, 255, 255, 235], backgroundPadding: [6, 3],
        fontFamily: "Inter, sans-serif", fontWeight: 600, characterSet: "auto",
        updateTriggers: { getPosition: trig, getText: [text] }, ...common }));
    }
    return out;
  }

  // hover bookkeeping: the host tells us what deck picked; we say whether the
  // highlighted handle changed (so the host redraws only then)
  function setHover(info) {
    const id = info && info.layer && info.layer.id;
    const h = info && info.object && (id === "gizmo-handles" || id === "grip-handles") ? info.object : null;
    const key = h ? (h.key || keyOf(h)) : null;
    const changed = key !== G.hover;
    G.hover = key; G.hoverHandle = h;
    return { key, changed, tip: tip(h) };
  }
  // where the pointer is on the drawing, and what is held down with it (the
  // host reports every move: a vertical drag is read off the screen)
  function pointer(p, ev) { G.ptr = { x: p.x, y: p.y, alt: !!(ev && ev.altKey), shift: !!(ev && ev.shiftKey) }; }

  // a prospective rect may not leave the buildable region any more than the
  // engine's own placement already does. A corner on the region's edge (a
  // building placed right on a yard line) counts as inside: counted outside,
  // it let a step trade two edge corners for two corners past the line.
  // (limit: the target's own ring instead — the building editor's lot)
  function fits(sc, rect, next, limit) {
    const region = limit || (G.target && G.target.sc === sc && G.target.limit) || (sc.det_geometry && sc.det_geometry.region);
    if (!region || region.length < 3) return true;
    const corners = (q) => CORE.rotPts([[q.x0, q.y0], [q.x0 + q.w, q.y0],
      [q.x0 + q.w, q.y0 + q.d], [q.x0, q.y0 + q.d]], q.theta, q.origin);
    const far = (c) => Math.min(...region.map((a, i) => GEO.distPtSeg(c, a, region[(i + 1) % region.length])));
    const out = (c) => !GEO.pip(c, region) && far(c) > 0.02;
    const was = corners(rect), now = corners(next);
    if (now.filter(out).length > was.filter(out).length) return false;
    // ... and a corner that already stands outside goes no further out (a building the editor confirmed past
    // the region may come back in from the map, or slide along the line, but not walk away from it)
    return now.every((c, i) => !out(c) || !out(was[i]) || far(c) <= far(was[i]) + 0.005);
  }

  // the top grip: the pointer's travel up the screen, a storey at a time
  function lift(dz) {
    const D = G.drag, t = G.target, sc = t && t.sc;
    const now = () => { const pl = placedOf(sc) && placedOf(sc)[t.bi]; return pl ? (pl.fullSt != null ? pl.fullSt : pl.storeys) : null; };
    if (now() == null) return;
    const body = (t.body && t.body()) || {}, fh = body.fh > 0 ? body.fh : 3;
    const want = D.st0 + Math.round(dz / fh);
    let moved = false;
    for (let guard = 0; guard < 40 && now() !== want; guard++) {
      const before = now();
      editScenario(sc, t.bi, "fl", want > before ? 1 : -1);
      if (now() === before) break;                       // the engine builds no more (or no fewer) storeys
      moved = true;
    }
    D.applied.st = now() - D.st0;
    if (moved && !G.raf) G.raf = requestAnimationFrame(() => { G.raf = 0; if (t.onChange) t.onChange(); });
  }

  function step(lx, ly) {   // pointer travel since mousedown, in the building's frame (m)
    const D = G.drag, h = D.handle, t = G.target;
    const sc = t && t.sc, pl = placedOf(sc) && placedOf(sc)[t.bi];
    if (!pl) return;
    const snap = (v) => Math.round(v * 10) / 10, fine = (v) => Math.round(v * 100) / 100;
    // a part of a wall, or a split: the host's (the form inside the rectangle is its own: carve.js) — a part by
    // its travel out of the wall, a split by its travel along it; it answers with what it made of that
    if (h.kind === "part" || h.kind === "break") {
      const travel = h.kind === "part" ? (h.side === "F" ? -ly : h.side === "B" ? ly : h.side === "L" ? -lx : lx) : (h.side === "F" || h.side === "B" ? lx : ly);
      const fn = h.kind === "part" ? t.carve : t.slide;
      const done = fn ? fn(h, snap(travel), G.ptr || {}) : null;
      if (done == null || done === D.applied.w) return;
      D.applied.w = done;
      if (!G.raf) G.raf = requestAnimationFrame(() => { G.raf = 0; if (t.onChange) t.onChange(); });
      return;
    }
    const raw = h.kind === "wall" ? (h.side === "F" ? -ly : h.side === "B" ? ly : h.side === "L" ? -lx : lx) : 0;
    const want = h.kind === "move" ? { x: snap(lx), y: snap(ly) }
      : h.kind === "axis" ? (h.axis === "x" ? { x: snap(lx), y: 0 } : { x: 0, y: snap(ly) })
      : { w: snap(raw) };
    // Shift on the free move: along the axis the pointer has travelled furthest
    const locked = h.kind === "move" && G.ptr && G.ptr.shift ? (Math.abs(lx) >= Math.abs(ly) ? "x" : "y") : null;
    if (locked === "x") want.y = 0; else if (locked === "y") want.x = 0;
    // A wall within a few pixels of the buildable region's edge lands on it, at
    // the exact distance (the region's edge is where a yard ends: rarely on the
    // 0.1 m grid). Alt: off.
    D.snapped = null;
    const SN = t.snap && !(G.ptr && G.ptr.alt) && window.GAUGE ? t.snap() : null;
    if (SN && SN.region && SN.tol > 0 && D.rect0) {
      const r0 = D.rect0, near = (v, at) => at != null && Math.abs(v - at) <= SN.tol;
      // the landing, on a 2 cm lattice and never past the line: `out` is true
      // when a positive value takes the wall outwards (a growth; R and B on a move)
      const land = (v, out) => { const k = Math.abs(v) * 50, n = (v > 0) === out ? Math.floor(k + 1e-6) : Math.ceil(k - 1e-6); return Math.sign(v) * n / 50; };
      if (h.kind === "wall") {
        const lim = GAUGE.limits(r0, SN.region)[h.side];
        const at = lim == null ? null : h.side === "F" ? r0.y0 - lim : h.side === "B" ? lim - (r0.y0 + r0.d) : h.side === "L" ? r0.x0 - lim : lim - (r0.x0 + r0.w);
        if (near(raw, at)) { want.w = land(at, true); D.snapped = h.side; }
      } else {
        const lim = GAUGE.limits({ ...r0, x0: r0.x0 + want.x, y0: r0.y0 + want.y }, SN.region);
        const pick = (v, cands) => cands.filter((c) => near(v, c.at)).sort((p, q) => Math.abs(v - p.at) - Math.abs(v - q.at))[0];
        const alongX = h.kind === "move" ? locked !== "y" : h.axis === "x", alongY = h.kind === "move" ? locked !== "x" : h.axis === "y";
        const sx = alongX ? pick(lx, [{ side: "L", at: lim.L == null ? null : lim.L - r0.x0 }, { side: "R", at: lim.R == null ? null : lim.R - (r0.x0 + r0.w) }]) : null;
        const sy = alongY ? pick(ly, [{ side: "F", at: lim.F == null ? null : lim.F - r0.y0 }, { side: "B", at: lim.B == null ? null : lim.B - (r0.y0 + r0.d) }]) : null;
        if (sx) { want.x = land(sx.at, sx.side === "R"); D.snapped = sx.side; }
        if (sy) { want.y = land(sy.at, sy.side === "B"); D.snapped = (D.snapped || "") + sy.side; }
      }
    }
    const dx = fine((want.x || 0) - D.applied.x), dy = fine((want.y || 0) - D.applied.y), dw = fine((want.w || 0) - D.applied.w);
    if (!dx && !dy && !dw) return;
    const r = pl.rect;
    const nextRect = (ax, ay, aw) => {
      const n = { ...r };
      if (h.kind === "wall") {
        if (h.side === "F") { n.y0 = r.y0 - aw; n.d = r.d + aw; }
        else if (h.side === "B") n.d = r.d + aw;
        else if (h.side === "L") { n.x0 = r.x0 - aw; n.w = r.w + aw; }
        else n.w = r.w + aw;
        if (n.w < 3.4 || n.d < 4.2) return null;   // the engines' minimum footprint (R11.edit, ATLAS.edit)
      } else { n.x0 = r.x0 + ax; n.y0 = r.y0 + ay; }
      return n;
    };
    // The pointer may jump past the buildable region in one event: of each
    // candidate (full step; for a free move also each axis alone) take the
    // largest fraction that still fits, halving down to the 0.1 m grid, and
    // apply whichever candidate travels furthest.
    const cands = h.kind === "move" ? [[dx, dy, 0], [dx, 0, 0], [0, dy, 0]] : [[dx, dy, dw]];
    let best = null, bestLen = 0;
    for (const [ax, ay, aw] of cands) {
      for (let f = 1; f > 1e-4; f /= 2) {
        // (the whole step as asked — it may be a snap, off the grid; a part of it on the grid)
        const s = f === 1 ? [ax, ay, aw] : [snap(ax * f), snap(ay * f), snap(aw * f)];
        if (!s[0] && !s[1] && !s[2]) break;
        const n = nextRect(...s);
        if (n && fits(sc, r, n)) {
          const len = Math.hypot(s[0], s[1], s[2]);
          if (len > bestLen) { best = s; bestLen = len; }
          break;
        }
      }
    }
    if (!best) return;
    const before = { x0: r.x0, y0: r.y0, w: r.w, d: r.d };   // R11.edit mutates the rect in place
    if (h.kind === "wall") editScenario(sc, t.bi, "wl", h.side, best[2]); else editScenario(sc, t.bi, "mv", best[0], best[1]);
    const now = placedOf(sc)[t.bi].rect;
    if (h.kind === "wall") {
      let grew = h.side === "F" || h.side === "B" ? now.d - before.d : now.w - before.w;
      // A wall that landed on the line stands off the 0.1 m grid, where an
      // engine row may trip on a rounding edge or the line be a hair past the
      // yard: one lattice step back in is kept when fewer checks fail there.
      if (D.snapped && t.fails && Math.abs(grew) > 1e-9) {
        const f0 = t.fails();
        editScenario(sc, t.bi, "wl", h.side, -0.02);
        if (t.fails() < f0) grew -= 0.02; else editScenario(sc, t.bi, "wl", h.side, 0.02);
      }
      D.applied.w = Math.round((D.applied.w + grew) * 100) / 100;
    } else {
      D.applied.x = Math.round((D.applied.x + now.x0 - before.x0) * 100) / 100;
      D.applied.y = Math.round((D.applied.y + now.y0 - before.y0) * 100) / 100;
    }
    if (!G.raf) G.raf = requestAnimationFrame(() => { G.raf = 0; if (t.onChange) t.onChange(); });
  }

  // a drag, from any view: the handle picked and the pointer's ground point in
  // metres at the start (grab), then wherever it goes (dragTo)
  function grab(handle, startM) {
    const b = building();
    if (!b || !handle) return false;
    // a vertical drag is read off the screen: the pixels a metre of height takes in this view
    let pxZ = 0;
    const vp = (handle.kind === "top" || handle.kind === "ridge") && typeof isoViewport === "function" ? isoViewport() : null;
    if (vp) { const p0 = vp.project([0, 0, 0]), p1 = vp.project([0, 0, 1]); pxZ = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]); }
    G.drag = { handle, start: startM, applied: { x: 0, y: 0, w: 0, st: 0 }, theta: b.pl.rect.theta, rect0: { ...b.pl.rect },
      st0: b.pl.fullSt != null ? b.pl.fullSt : b.pl.storeys, ptr0: G.ptr ? { ...G.ptr } : null, pxZ, snapped: null };
    if (b.t.onGrab) b.t.onGrab(handle);
    return true;
  }
  function dragTo(cur) {
    if (!G.drag) return false;
    if (G.drag.handle.kind === "top") {
      if (G.drag.pxZ > 0.5 && G.drag.ptr0 && G.ptr) lift((G.drag.ptr0.y - G.ptr.y) / G.drag.pxZ);
      return true;
    }
    if (G.drag.handle.kind === "ridge") {      // the ridge: its travel up the screen is the host's to make a pitch of
      const t = G.target, D = G.drag;
      if (D.pxZ > 0.5 && D.ptr0 && G.ptr && t.raise) {
        const done = t.raise((D.ptr0.y - G.ptr.y) / D.pxZ);
        if (done != null && done !== D.applied.w) { D.applied.w = done; if (!G.raf) G.raf = requestAnimationFrame(() => { G.raf = 0; if (t.onChange) t.onChange(); }); }
      }
      return true;
    }
    if (G.drag.handle.kind === "window") {     // a window on its wall: the host reads the wall's plane under the pointer
      const t = G.target, D = G.drag;
      if (D.ptr0 && G.ptr && t.window) {
        const done = t.window(D.handle, G.ptr, D.ptr0);
        if (done != null && done !== D.applied.w) { D.applied.w = done; if (!G.raf) G.raf = requestAnimationFrame(() => { G.raf = 0; if (t.onChange) t.onChange(); }); }
      }
      return true;
    }
    const dX = cur[0] - G.drag.start[0], dY = cur[1] - G.drag.start[1];
    const th = G.drag.theta * Math.PI / 180;
    step(dX * Math.cos(th) + dY * Math.sin(th), -dX * Math.sin(th) + dY * Math.cos(th));
    return true;
  }
  // would one of the panel's steps (mv dx dy / wl side delta) keep the
  // building inside `limit` — the gizmo's own rule, for a caller's buttons
  function allows(sc, bi, kind, a, b, limit) {
    const pl = placedOf(sc) && placedOf(sc)[bi];
    if (!pl) return false;
    const r = pl.rect, n = { ...r };
    if (kind === "mv") { n.x0 = r.x0 + a; n.y0 = r.y0 + b; }
    else if (kind === "wl") {
      if (a === "F") { n.y0 = r.y0 - b; n.d = r.d + b; } else if (a === "B") n.d = r.d + b;
      else if (a === "L") { n.x0 = r.x0 - b; n.w = r.w + b; } else n.w = r.w + b;
      if (n.w < 3.4 || n.d < 4.2) return false;
    } else return true;
    return fits(sc, r, n, limit);
  }

  // map event delegation — each returns true when the gizmo consumed the event
  function mousedown(e) {
    if (!building()) return false;
    const info = overlay.pickObject({ x: e.point.x, y: e.point.y, radius: 6, layerIds: ["gizmo-handles"] });
    if (!info || !info.object) return false;
    e.preventDefault();                       // keep the map still while the handle is dragged
    return grab(info.object, ll2m([e.lngLat.lng, e.lngLat.lat]));
  }
  const mousemove = (e) => dragTo(ll2m([e.lngLat.lng, e.lngLat.lat]));
  function end() {
    if (!G.drag) return false;
    const D = G.drag, a = D.applied, still = !a.x && !a.y && !a.w && !a.st;
    G.drag = null;
    const t = G.target;
    // a press that moved nothing is a click on that handle (the host may select with it)
    if (t && still && t.onClick) t.onClick(D.handle, G.ptr || {});
    if (t && t.onEnd) t.onEnd(!still, D.handle);
    return true;
  }
  // let go without ending: the host puts the building back (Esc during a drag)
  function cancel() { if (!G.drag) return false; G.drag = null; return true; }

  return { setTarget, clear, target, isDragging, building, layers, setHover, tip, mousedown, mousemove, end, grab, dragTo, allows,
    pointer, faceHandle, hot, cancel, grips, keyOf };
})();
