/* Massing Atlas engine: DOM-free, deterministic, Node-testable.

   Input is one district spec P produced by model/build.py from the envelope checklist
   (docs/reference/zoning-envelope-checklist.json) plus model/defaults.json. Every regulatory
   number in P carries its clause; every non-regulatory number (floor-to-floor heights, lane
   width, tower floor plate, ...) comes from P.assumptions and is reported as an assumption.
   This file holds geometry and procedure only: no district threshold is written here.

   Plan frame: x runs along the frontage (0 = left property line, W = right), y runs from the
   front property line (0) to the rear property line (D), z is height above grade. */
(function (root) {
  "use strict";

  const EPS = 1e-6;
  const round = (v, d = 2) => (v == null || !isFinite(v) ? v : Math.round(v * 10 ** d) / 10 ** d);

  // ------------------------------------------------------------------ value helpers
  // A length spec is {m} | {pct, of: "width"|"depth"|"area"} | {none: true}; null means "absent".
  function len(spec, lot, fallback = 0) {
    if (!spec) return fallback;
    if (spec.none) return 0;
    if (spec.m != null) return spec.m;
    if (spec.pct != null) {
      if (spec.of === "width") return (spec.pct / 100) * lot.w;
      if (spec.of === "depth") return (spec.pct / 100) * lot.d;
    }
    return fallback;
  }
  const num = (spec, fallback = null) => (spec && spec.v != null ? spec.v : spec && spec.m != null ? spec.m : fallback);
  const pctArea = (spec) => (spec && spec.pct != null && spec.of === "area" ? spec.pct / 100 : null);

  function cite(spec) {
    if (!spec) return "";
    if (spec.assume) return "assumption";
    return spec.clause ? "§" + spec.clause : "";
  }

  // ------------------------------------------------------------------ result builder
  function newResult(P, ctx, generator) {
    return {
      code: P.code, generator, lot: { w: ctx.lot.w, d: ctx.lot.d, area: ctx.lot.w * ctx.lot.d },
      volumes: [], envelope: [], marks: [], checks: [], params: [], assumptions: [], notes: [],
      metrics: {}, toggles: [],
    };
  }
  function param(res, label, spec, shown) {
    if (!spec) return;
    res.params.push({
      label, value: shown != null ? shown : spec.text || (spec.v != null ? String(spec.v) : ""),
      clause: spec.clause || null, page: spec.page || null, basis: spec.basis || null,
      assume: spec.assume || null,
    });
  }
  function assume(res, key, value, text) {
    if (!res.assumptions.some((a) => a.key === key)) res.assumptions.push({ key, value, text });
    return value;
  }
  function check(res, label, measured, limit, ok, clause) {
    res.checks.push({ label, measured, limit, ok: !!ok, clause: clause || null });
  }
  function vol(res, o) {
    const v = Object.assign({ use: "res", floors: [] }, o);
    if (v.x1 - v.x0 > EPS && v.y1 - v.y0 > EPS && v.z1 - v.z0 > EPS) res.volumes.push(v);
    return v;
  }
  function A(P, key, fallback) {                       // assumption value from data
    const a = P.assumptions && P.assumptions[key];
    return a && a.value != null ? a.value : fallback;
  }
  function useAssumption(res, P, key, fallback) {
    const a = P.assumptions && P.assumptions[key];
    const value = a && a.value != null ? a.value : fallback;
    assume(res, key, value, a ? a.text : key);
    return value;
  }

  // ------------------------------------------------------------------ envelope core
  // A constraint limits how close to one property line mass may come at a given height:
  //   {line: "front"|"rear"|"left"|"right", kind: "plane", vertex: z0, runPerRise: k}
  //       mass above z0 must be at least (z - z0) * k from that line (angled envelope)
  //   {line, kind: "step", above: z0, minDist: d}
  //       mass above z0 must be at least d from that line (height band / upper setback)
  function minDistAt(c, z) {
    if (c.kind === "plane") return z > c.vertex ? (z - c.vertex) * c.runPerRise : 0;
    if (c.kind === "step") return z > c.above + EPS ? c.minDist : 0;
    return 0;
  }
  // Allowed rectangle for mass whose top is at height z.
  function rectAt(base, lot, constraints, z) {
    const r = { x0: base.x0, x1: base.x1, y0: base.y0, y1: base.y1 };
    for (const c of constraints || []) {
      const d = minDistAt(c, z);
      if (c.line === "front") r.y0 = Math.max(r.y0, d);
      if (c.line === "rear") r.y1 = Math.min(r.y1, lot.d - d);
      if (c.line === "left") r.x0 = Math.max(r.x0, d);
      if (c.line === "right") r.x1 = Math.min(r.x1, lot.w - d);
    }
    return r;
  }
  const area = (r) => Math.max(0, r.x1 - r.x0) * Math.max(0, r.y1 - r.y0);

  // Envelope levels for drawing: rectangles at increasing heights, lofted by the renderer.
  function envelopeLevels(base, lot, constraints, hMax) {
    const zs = new Set([0, hMax]);
    for (const c of constraints || []) {
      if (c.kind === "step") { zs.add(Math.min(hMax, c.above)); zs.add(Math.min(hMax, c.above + 0.001)); }
      if (c.kind === "plane" && c.vertex < hMax) zs.add(Math.max(0, c.vertex));
    }
    const levels = [...zs].filter((z) => z >= 0 && z <= hMax + EPS).sort((a, b) => a - b)
      .map((z) => ({ z, rect: rectAt(base, lot, constraints, z) }));
    return levels.filter((l) => l.rect.x1 > l.rect.x0 + EPS && l.rect.y1 > l.rect.y0 + EPS);
  }

  // Storey heights stacked up to hMax (and a storey cap).
  function storeyStack(hMax, storeyCap, groundFtf, upperFtf) {
    const tops = [];
    let z = 0;
    for (let i = 0; i < 200; i++) {
      const h = i === 0 ? groundFtf : upperFtf;
      if (z + h > hMax + EPS) break;
      if (storeyCap && tops.length >= storeyCap) break;
      z += h;
      tops.push(z);
    }
    return tops;
  }

  // Stack storeys inside the constraints, then trim to an FSR cap from the top storey down by
  // cutting the rear of the highest storeys (keeps the street wall, the usual design choice).
  function stackAndFit(res, opts) {
    const { base, lot, constraints, tops, gfaCap, use, useOf, minDepth = 0, name = "storey" } = opts;
    const plates = [];
    let bottom = 0;
    tops.forEach((top, i) => {
      const r = rectAt(base, lot, constraints, top);
      if (r.y1 - r.y0 >= Math.max(minDepth, 0.5) && r.x1 - r.x0 > 0.5) plates.push({ i, bottom, top, rect: r });
      bottom = top;
    });
    let gfa = plates.reduce((s, p) => s + area(p.rect), 0);
    if (gfaCap != null && gfa > gfaCap) {
      // remove whole top storeys first while that still leaves at least the cap
      while (plates.length > 1 && gfa - area(plates[plates.length - 1].rect) >= gfaCap - EPS) {
        gfa -= area(plates.pop().rect);
      }
      // then shorten the topmost storey(ies) from the rear so the total meets the cap exactly
      let excess = gfa - gfaCap;
      for (let k = plates.length - 1; k >= 0 && excess > EPS; k--) {
        const p = plates[k];
        const w = p.rect.x1 - p.rect.x0;
        const depth = p.rect.y1 - p.rect.y0;
        const cut = Math.min(depth - Math.max(minDepth, 0.5), excess / w);
        if (cut <= 0) continue;
        p.rect = Object.assign({}, p.rect, { y1: p.rect.y1 - cut });
        excess -= cut * w;
        gfa -= cut * w;
      }
    }
    for (const p of plates) {
      vol(res, Object.assign({ name: `${name}-${p.i + 1}`, use: useOf ? useOf(p.i) : use,
        z0: p.bottom, z1: p.top, storey: p.i + 1 }, p.rect));
    }
    return { plates, gfa };
  }

  // Merge vertically adjacent identical rectangles into one volume with floor lines.
  function mergeVolumes(res) {
    const out = [];
    for (const v of res.volumes) {
      const last = out[out.length - 1];
      if (last && last.use === v.use && last.group === v.group && !last.roof && !v.roof
          && Math.abs(last.z1 - v.z0) < EPS && Math.abs(last.x0 - v.x0) < EPS && Math.abs(last.x1 - v.x1) < EPS
          && Math.abs(last.y0 - v.y0) < EPS && Math.abs(last.y1 - v.y1) < EPS) {
        last.floors.push(v.z0);
        last.z1 = v.z1;
        last.name = last.name.replace(/-(\d+)(?:-\d+)?$/, `-$1-${v.storey}`);
      } else {
        out.push(Object.assign({}, v, { floors: (v.floors || []).slice() }));
      }
    }
    res.volumes = out;
  }

  // ------------------------------------------------------------------ metrics and checks
  function finish(res, P, ctx, limits) {
    res.limits = limits || {};          // kept so a host that edits the volumes can recheck()
    const site = ctx.lot.w * ctx.lot.d;
    const solids = res.volumes.filter((v) => v.use !== "deck");
    const gfa = solids.reduce((s, v) => s + (v.x1 - v.x0) * (v.y1 - v.y0) * Math.max(1, (v.floors || []).length + 1) * (v.gfaFactor || 1), 0);
    // footprint = union area at grade; volumes on the ground may overlap only by construction
    const ground = solids.filter((v) => v.z0 < EPS);
    const foot = unionArea(ground);
    const hTop = Math.max(0, ...solids.map((v) => (v.roof ? v.roof.ridge : v.z1)));
    const storeys = Math.max(0, ...solids.map((v) => (v.storey || 1) + (v.floors ? v.floors.length : 0) + (v.attic ? 1 : 0)));
    res.metrics = {
      site: round(site, 1), footprint: round(foot, 1), gfa: round(gfa, 1), fsr: round(gfa / site, 3),
      coverage: round(foot / site, 3), height: round(hTop, 2), storeys,
    };
    const L = limits || {};
    if (L.fsr != null) check(res, "Floor space ratio", res.metrics.fsr.toFixed(2), `≤ ${L.fsr.toFixed(2)}`, res.metrics.fsr <= L.fsr + 0.005, L.fsrClause);
    if (L.height != null) check(res, "Building height", `${res.metrics.height.toFixed(2)} m`, `≤ ${L.height.toFixed(1)} m`, res.metrics.height <= L.height + 0.01, L.heightClause);
    if (L.storeys) check(res, "Storeys", String(L.storeysMeasured != null ? L.storeysMeasured : storeys), `≤ ${L.storeys}`, (L.storeysMeasured != null ? L.storeysMeasured : storeys) <= L.storeys, L.heightClause);
    if (L.coverage != null) check(res, "Site coverage", `${(res.metrics.coverage * 100).toFixed(1)}%`, `≤ ${(L.coverage * 100).toFixed(0)}%`, res.metrics.coverage <= L.coverage + 0.002, L.coverageClause);
    // yards: every solid inside the yard rectangle
    if (L.base) {
      const b = L.base;
      const inside = solids.every((v) => v.x0 >= b.x0 - 0.01 && v.x1 <= b.x1 + 0.01 && v.y0 >= b.y0 - 0.01 && v.y1 <= b.y1 + 0.01);
      check(res, "Inside required yards", inside ? "yes" : "no", "front / side / rear yards clear", inside, L.yardClause);
    }
    // envelope constraints: every storey top respects them
    if (L.constraints && L.constraints.length && L.base) {
      let worst = Infinity;
      for (const v of solids) {
        const r = rectAt(L.base, ctx.lot, L.constraints, v.roof ? v.roof.ridge : v.z1);
        worst = Math.min(worst, v.x0 - r.x0, r.x1 - v.x1, v.y0 - r.y0, r.y1 - v.y1);
      }
      check(res, "Height envelope / upper setbacks", `worst clearance ${round(worst, 2)} m`, "no mass outside", worst >= -0.01, L.envelopeClause);
    }
    return res;
  }

  function unionArea(rects) {
    // exact union area of axis-aligned rectangles by coordinate compression (small n)
    if (!rects.length) return 0;
    const xs = [...new Set(rects.reduce((acc, r) => acc.concat([r.x0, r.x1]), []))].sort((a, b) => a - b);
    let total = 0;
    for (let i = 0; i < xs.length - 1; i++) {
      const xa = xs[i], xb = xs[i + 1];
      const spans = rects.filter((r) => r.x0 <= xa + EPS && r.x1 >= xb - EPS).map((r) => [r.y0, r.y1]).sort((a, b) => a[0] - b[0]);
      let covered = 0, cur = null;
      for (const s of spans) {
        if (!cur || s[0] > cur[1]) { if (cur) covered += cur[1] - cur[0]; cur = s.slice(); }
        else cur[1] = Math.max(cur[1], s[1]);
      }
      if (cur) covered += cur[1] - cur[0];
      total += covered * (xb - xa);
    }
    return total;
  }

  // ------------------------------------------------------------------ shared pieces
  function yardsBase(res, P, ctx, over = {}) {
    const lot = ctx.lot;
    const F = over.front != null ? over.front : len(P.front, lot);
    const Sl = over.left != null ? over.left : len(P.side, lot);
    const Sr = over.right != null ? over.right : len(P.side, lot);
    const R = over.rear != null ? over.rear : len(P.rear, lot);
    const base = { x0: Sl, x1: lot.w - Sr, y0: F, y1: lot.d - R };
    if (!over.silent) {
      param(res, "Front yard", P.front, P.front && P.front.none ? "not required" : `${round(F)} m`);
      param(res, "Side yard", P.side, P.side && P.side.none ? "not required" : `${round(Sl)} m`);
      param(res, "Rear yard", P.rear, P.rear && P.rear.none ? "not required" : `${round(R)} m`);
    }
    return base;
  }
  function gfaCapOf(res, P, ctx, fsrSpec) {
    const f = fsrSpec || P.fsr;
    if (!f || f.none || f.v == null) return { cap: null, fsr: null };
    const site = ctx.lot.w * ctx.lot.d;
    // floor-area forms: "0.25 plus 139 m2 …", "the greater of 0.10 or 334 m2, not to exceed 836 m2"
    let cap = f.v * site + (f.plusArea || 0);
    if (f.minArea != null) cap = Math.max(cap, f.minArea);
    if (f.maxArea != null) cap = Math.min(cap, f.maxArea);
    return { cap, fsr: cap / site };
  }

  // Podium plus point tower, used by the R5 generator and by basic tower / tall ODP massing.
  function towerMass(res, P, ctx, base, H, cap) {
    const lot = ctx.lot;
    const podSt = useAssumption(res, P, "podium_storeys", 3), podFtf = useAssumption(res, P, "ftf_podium", 3.6);
    const plateArea = useAssumption(res, P, "tower_floor_plate", 600), ftf = useAssumption(res, P, "ftf_tower", 3.0);
    const shoulder = useAssumption(res, P, "tower_front_setback_on_podium", 3.0);
    const pod = Object.assign({}, base);
    const podArea = area(pod);
    let podN = podSt;
    while (podN > 1 && podArea * podN > cap) podN--;
    if (podArea > cap) pod.y1 = pod.y0 + cap / (pod.x1 - pod.x0);
    const podTop = podN * podFtf;
    vol(res, { name: "podium", use: "podium", ...pod, z0: 0, z1: podTop, floors: Array.from({ length: podN - 1 }, (_, i) => (i + 1) * podFtf), storey: 1 });
    const rem = cap - area(pod) * podN;
    const tw = Math.min(base.x1 - base.x0, Math.sqrt(plateArea * 1.25));
    const ty0 = base.y0 + shoulder, td = Math.min(base.y1 - ty0, plateArea / tw);
    const floorsMax = Math.max(0, Math.floor((H - podTop) / ftf + EPS));
    const n = rem > 0 ? Math.max(0, Math.min(floorsMax, Math.floor(rem / (tw * td) + EPS))) : 0;
    if (n > 0) {
      const tx0 = base.x0 + (base.x1 - base.x0 - tw) / 2;
      vol(res, { name: "tower", use: "tower", x0: tx0, x1: tx0 + tw, y0: ty0, y1: ty0 + td, z0: podTop, z1: podTop + n * ftf,
        floors: Array.from({ length: n - 1 }, (_, i) => podTop + (i + 1) * ftf), storey: podN + 1 });
    }
    if (n === floorsMax && rem - n * tw * td > tw * td) res.notes.push("The height limit stops the tower before the FSR is used: a larger floor plate would be needed.");
    return { podN, n };
  }
  function gableRoof(v, eave, ridge, axis) {
    v.roof = { type: "gable", axis, eave, ridge };
    v.z1 = eave;
    return v;
  }
  function pitchRise(span, pitch) { return (span / 2) * pitch; }

  // ================================================================== generators
  const GEN = {};

  // ---------------------------------------------------------------- basic (all districts)
  GEN.basic = function (P, ctx) {
    const res = newResult(P, ctx, "basic");
    const lot = ctx.lot;
    if (P.typology === "cd") {
      res.notes.push("Site-specific CD-1 by-law: form and density are set per site, so no generic massing is drawn.");
      return finish(res, P, ctx, {});
    }
    const base = yardsBase(res, P, ctx);
    const { cap, fsr } = gfaCapOf(res, P, ctx);
    param(res, "FSR", P.fsr, P.fsr && P.fsr.v != null ? P.fsr.v.toFixed(2) : (P.fsr && P.fsr.text) || "not regulated");
    const H = num(P.height, null) != null ? num(P.height) : useAssumption(res, P, "height_if_unregulated", 12);
    param(res, "Height", P.height, `${round(H, 1)} m${P.storeys ? ` / ${P.storeys} storeys` : ""}`);
    if (P.coverage) param(res, "Site coverage", P.coverage);
    if (P.depth) param(res, "Building depth", P.depth);
    if (P.typology === "odp" && cap == null) {
      res.notes.push("The ODP sets floor area per sub-area rather than a floor space ratio, so only the height envelope is drawn.");
      res.envelope.push({ label: "Height envelope", levels: envelopeLevels(base, lot, [], H) });
      return finish(res, P, ctx, { height: H, heightClause: P.height && P.height.clause });
    }

    const t = P.typology;
    const pitched = ["house", "duplex_infill", "multiplex"].includes(t);
    const groundFtf = t === "mixed" || t === "commercial" ? useAssumption(res, P, "ftf_retail_ground", 4.5)
      : t === "industrial" ? useAssumption(res, P, "ftf_industrial_ground", 6.1)
      : t === "tower" ? useAssumption(res, P, "ftf_podium", 4.0)
      : useAssumption(res, P, "ftf_residential", 3.0);
    const upperFtf = t === "industrial" ? useAssumption(res, P, "ftf_industrial_upper", 4.0)
      : t === "commercial" ? useAssumption(res, P, "ftf_office", 3.8)
      : useAssumption(res, P, "ftf_residential", 3.0);

    // depth and coverage caps shrink the plate from the rear
    const rect = Object.assign({}, base);
    if (P.depth) {
      const dmax = P.depth.none ? Infinity : len(P.depth, lot, Infinity);
      rect.y1 = Math.min(rect.y1, rect.y0 + dmax);
    }
    const cov = pctArea(P.coverage);
    if (cov != null) rect.y1 = Math.min(rect.y1, rect.y0 + (cov * lot.w * lot.d) / Math.max(rect.x1 - rect.x0, EPS));
    if (rect.x1 - rect.x0 < 1 || rect.y1 - rect.y0 < 1) {
      res.notes.push("Required yards leave no buildable area on this lot.");
      return finish(res, P, ctx, {});
    }

    if (cap == null) res.notes.push("No maximum floor space ratio applies: the mass fills the yard and height envelope.");
    const footCap = area(rect);
    if (pitched || t === "townhouse") {
      // keep the storey count; fit FSR by shortening the plate
      const ftf = upperFtf, width = rect.x1 - rect.x0;
      const minRoof = pitched ? 1.0 : 0;
      let n = P.storeys || Math.floor((H - minRoof) / ftf + EPS);
      if (!pitched) while (n > 1 && n * ftf > H + EPS) n--;
      n = Math.max(1, n);
      // a pitched form whose storey cap leaves too little roof puts the top storey in the roof (attic)
      let wallN = n, attic = false;
      while (pitched && wallN > 1 && wallN * ftf + minRoof > H + EPS) { wallN--; attic = true; }
      const share = attic ? useAssumption(res, P, "attic_storey_share", 0.5) : 0;
      const areaStoreys = wallN + share;
      if (cap != null && footCap * areaStoreys > cap) rect.y1 = rect.y0 + cap / (areaStoreys * width);
      const eave = wallN * ftf;
      const v = vol(res, { name: "principal", use: t === "townhouse" ? "townhouse" : "res", z0: 0, z1: eave,
        floors: Array.from({ length: wallN - 1 }, (_, i) => (i + 1) * ftf), storey: 1, attic, gfaFactor: areaStoreys / wallN, ...rect });
      if (pitched) {
        const pitch = useAssumption(res, P, "roof_pitch", 7 / 12);
        const depth = rect.y1 - rect.y0, axis = width <= depth ? "y" : "x";
        gableRoof(v, eave, Math.min(H, eave + pitchRise(Math.min(width, depth), pitch)), axis);
      }
    } else if (cap != null && (t === "tower" || (t === "odp" && H >= 25))) {
      towerMass(res, P, ctx, rect, H, cap);
    } else {
      const tops = storeyStack(H, P.storeys || null, groundFtf, upperFtf);
      if (!tops.length) tops.push(Math.min(H, groundFtf));
      const useOf = (i) => (t === "mixed" && i === 0 ? "retail" : t === "commercial" ? "office"
        : t === "industrial" ? "industrial" : "res");
      stackAndFit(res, { base: rect, lot, constraints: [], tops, gfaCap: cap, useOf });
      mergeVolumes(res);
    }
    res.envelope.push({ label: "Yard / height envelope", levels: envelopeLevels(base, lot, [], H) });
    return finish(res, P, ctx, { fsr, fsrClause: P.fsr && P.fsr.clause, height: H, heightClause: P.height && P.height.clause,
      storeys: P.storeys, coverage: cov, coverageClause: P.coverage && P.coverage.clause, base });
  };

  // ---------------------------------------------------------------- multiplex (R1-1 family)
  // Front building + rear building around a courtyard (R1-1 §3.1 pattern, also RT-7 / RT-9 §3.1).
  GEN.multiplex = function (P, ctx) {
    const res = newResult(P, ctx, "multiplex");
    const D = P.detail, lot = ctx.lot;
    const ftf = useAssumption(res, P, "ftf_residential", 3.0);
    const pitch = useAssumption(res, P, "roof_pitch", 7 / 12);
    const F = len(D.front, lot), S = len(D.side, lot);
    const courtyard = lot.d >= num(D.minDepthCourtyard, Infinity) - EPS;
    const R = courtyard ? len(D.rearCourtyard, lot) : len(D.rearStd, lot);
    param(res, "Front yard", D.front); param(res, "Side yard", D.side);
    param(res, courtyard ? "Rear yard (courtyard configuration)" : "Rear yard", courtyard ? D.rearCourtyard : D.rearStd);
    param(res, "Courtyard configuration needs site depth", D.minDepthCourtyard, `${num(D.minDepthCourtyard)} m (lot is ${round(lot.d, 1)} m)`);
    const base = { x0: S, x1: lot.w - S, y0: F, y1: lot.d - R };
    const width = Math.min(base.x1 - base.x0, num(D.widthMax, Infinity));
    const x0 = base.x0 + (base.x1 - base.x0 - width) / 2, x1 = x0 + width;
    param(res, "Max building width", D.widthMax); param(res, "Max building depth", D.depthMax);
    const { cap, fsr } = gfaCapOf(res, P, ctx, D.fsr);
    param(res, "FSR", D.fsr, fsr != null ? fsr.toFixed(2) : "");
    const hF = num(D.hFront), stF = D.hFront.storeys || 3, hR = num(D.hRear), stR = D.hRear.storeys || 2;
    param(res, "Front building height", D.hFront, `${hF} m / ${stF} storeys`);
    param(res, "Rear building height", D.hRear, `${hR} m / ${stR} storeys`);
    param(res, "Separation, front to rear building", D.sep);
    const sep = num(D.sep, 6.1);
    const rearMin = useAssumption(res, P, "rear_building_min_depth", 6.0);
    const avail = base.y1 - base.y0;
    let df, dr = 0;
    const depthMax = num(D.depthMax, Infinity);
    if (courtyard && avail - sep >= rearMin + 6) {
      const share = useAssumption(res, P, "front_share_of_gfa", 0.62);
      df = Math.min(depthMax, avail - sep - rearMin, (cap * share) / (width * stF));
      dr = Math.min(avail - sep - df, depthMax, (cap - df * width * stF) / (width * stR));
      if (dr < rearMin - EPS) { dr = 0; df = Math.min(depthMax, avail, cap / (width * stF)); }
    } else {
      df = Math.min(depthMax, avail, cap / (width * stF));
    }
    const eaveF = stF * ftf, eaveR = stR * ftf;
    const front = vol(res, { name: "front-building", use: "res", group: "front", x0, x1, y0: base.y0, y1: base.y0 + df,
      z0: 0, z1: eaveF, floors: Array.from({ length: stF - 1 }, (_, i) => (i + 1) * ftf), storey: 1 });
    gableRoof(front, eaveF, Math.min(hF, eaveF + pitchRise(df, pitch)), "x");
    if (dr > 0) {
      const rear = vol(res, { name: "rear-building", use: "res2", group: "rear", x0, x1, y0: base.y1 - dr, y1: base.y1,
        z0: 0, z1: eaveR, floors: Array.from({ length: stR - 1 }, (_, i) => (i + 1) * ftf), storey: 1 });
      gableRoof(rear, eaveR, Math.min(hR, eaveR + pitchRise(dr, pitch)), "x");
      check(res, "Front-to-rear separation", `${round(base.y1 - dr - (base.y0 + df))} m`, `≥ ${sep} m`, base.y1 - dr - (base.y0 + df) >= sep - 0.01, D.sep.clause);
    } else {
      res.notes.push(courtyard ? "FSR is used up by the front building; no rear building." : `Lot shallower than ${num(D.minDepthCourtyard)} m: no courtyard configuration, standard rear yard applies.`);
    }
    // unit slices (front units face the street); count follows the unit ladder if provided
    const units = unitsFor(D.unitLadder, lot);
    if (units) {
      const nF = dr > 0 ? Math.ceil(units / 2) : units, nR = dr > 0 ? units - nF : 0;
      res.marks.push({ kind: "units", x0, x1, y0: base.y0, y1: base.y0 + df, z1: eaveF, n: nF });
      if (nR) res.marks.push({ kind: "units", x0, x1, y0: base.y1 - dr, y1: base.y1, z1: eaveR, n: nR });
      res.metrics_units = units;
    }
    check(res, "Building depth", `${round(Math.max(df, dr))} m`, `≤ ${depthMax} m`, Math.max(df, dr) <= depthMax + 0.01, D.depthMax.clause);
    check(res, "Building width", `${round(width)} m`, `≤ ${num(D.widthMax)} m`, width <= num(D.widthMax, Infinity) + 0.01, D.widthMax.clause);
    res.envelope.push({ label: "Front building envelope", levels: envelopeLevels({ x0, x1, y0: base.y0, y1: base.y0 + depthMax }, lot, [], hF) });
    if (courtyard) res.envelope.push({ label: "Rear building envelope", levels: envelopeLevels({ x0, x1, y0: Math.max(base.y0 + depthMax + sep, base.y1 - depthMax), y1: base.y1 }, lot, [], hR) });
    finish(res, P, ctx, { fsr, fsrClause: D.fsr.clause, height: hF, heightClause: D.hFront.clause, base });
    if (units) res.metrics.units = units;
    return res;
  };
  function unitsFor(ladder, lot) {
    if (!ladder || !ladder.length) return null;
    const a = lot.w * lot.d;
    let best = null;
    for (const step of ladder) {
      if (a + EPS >= (step.siteMin || 0) && lot.w + EPS >= (step.frontageMin || 0)
          && (step.siteMax == null || a <= step.siteMax + EPS) && (step.frontageMax == null || lot.w <= step.frontageMax + EPS)) {
        best = Math.max(best || 0, step.units);
      }
    }
    return best;
  }

  // ---------------------------------------------------------------- duplex + infill (RT-5)
  GEN.duplexInfill = function (P, ctx) {
    const res = newResult(P, ctx, "duplexInfill");
    const D = P.detail, lot = ctx.lot;
    const ftf = useAssumption(res, P, "ftf_residential", 3.0);
    const pitch = useAssumption(res, P, "roof_pitch", 7 / 12);
    const base = yardsBase(res, P, ctx, { front: len(D.front, lot), left: len(D.side, lot), right: len(D.side, lot), rear: len(D.rear, lot), silent: true });
    param(res, "Front yard", D.front); param(res, "Side yard", D.side, `${round(len(D.side, lot))} m`); param(res, "Rear yard", D.rear);
    const fsrSpec = ctx.discretionary && D.fsrDisc ? D.fsrDisc : D.fsr;
    const { cap, fsr } = gfaCapOf(res, P, ctx, fsrSpec);
    param(res, ctx.discretionary ? "FSR (Director's increase)" : "FSR", fsrSpec, fsr.toFixed(2));
    param(res, "Front building height", D.hFront); param(res, "Rear (infill) building height", D.hRear);
    param(res, "Max site coverage", D.coverage); param(res, "Max building depth", D.depthMax, `${round(len(D.depthMax, lot))} m`);
    const width = base.x1 - base.x0;
    const covCap = pctArea(D.coverage) * lot.w * lot.d;
    const dMax = len(D.depthMax, lot);
    const stF = D.hFront.storeys || 3, stR = D.hRear.storeys || 2;
    // front principal building: 2 full storeys under the eave + attic storey in a 7:12 roof
    const eaveF = useAssumption(res, P, "rt_front_eave_storeys", 2) * ftf;
    const atticShare = useAssumption(res, P, "attic_storey_share", 0.5);
    const infillDepth = useAssumption(res, P, "infill_depth", 7.3);
    const infillRear = useAssumption(res, P, "infill_rear_setback", 1.2);
    const dfByCap = cap / (width * (eaveF / ftf + (stF > eaveF / ftf ? atticShare : 0)) + 1e-9);
    // infill floor area first reserved, the rest goes to the front building
    const infillW = Math.min(width, useAssumption(res, P, "infill_width", width));
    const infillGfa = infillW * infillDepth * stR;
    let df = Math.min(dMax, (cap - infillGfa) / (width * (eaveF / ftf + atticShare)), covCap / width - infillDepth * infillW / width);
    let withInfill = df > 6;
    if (!withInfill) df = Math.min(dMax, dfByCap, covCap / width);
    const front = vol(res, { name: "principal-building", use: "res", x0: base.x0, x1: base.x1, y0: base.y0, y1: base.y0 + df,
      z0: 0, z1: eaveF, floors: [ftf], storey: 1, attic: stF > eaveF / ftf });
    gableRoof(front, eaveF, Math.min(num(D.hFront), eaveF + pitchRise(width, pitch)), "y");
    front.gfaFactor = (eaveF / ftf + atticShare) / (eaveF / ftf);
    if (withInfill) {
      const ry1 = lot.d - infillRear, ry0 = ry1 - infillDepth;
      const ix0 = base.x0 + (width - infillW) / 2;
      const eaveR = stR * ftf;
      const infill = vol(res, { name: "infill (rear building)", use: "res2", x0: ix0, x1: ix0 + infillW, y0: ry0, y1: ry1,
        z0: 0, z1: eaveR, floors: [ftf], storey: 1 });
      gableRoof(infill, Math.min(eaveR, num(D.hRear) - 1.0), Math.min(num(D.hRear), eaveR + pitchRise(infillW, pitch)), "y");
      res.notes.push("The infill sits in the rear yard: RT-5 §2.2.10 requires one principal building there when a site has two, and §5.1 lets the Director relax rear yard and location.");
      check(res, "Courtyard between buildings", `${round(ry0 - (base.y0 + df))} m`, "positive", ry0 - (base.y0 + df) > 3, null);
    }
    finish(res, P, ctx, { fsr, fsrClause: fsrSpec.clause, height: num(D.hFront), heightClause: D.hFront.clause,
      coverage: pctArea(D.coverage), coverageClause: D.coverage.clause });
    check(res, "Building depth (front)", `${round(df)} m`, `≤ ${round(dMax)} m`, df <= dMax + 0.01, D.depthMax.clause);
    res.envelope.push({ label: "Yard envelope (principal building)", levels: envelopeLevels(Object.assign({}, base, { y1: base.y0 + dMax }), lot, [], num(D.hFront)) });
    return res;
  };

  // ---------------------------------------------------------------- R3 low-rise apartment
  GEN.lowrise = function (P, ctx) {
    const res = newResult(P, ctx, "lowrise");
    const D = P.detail, lot = ctx.lot;
    const ftfG = useAssumption(res, P, "ftf_apartment_ground", 3.6), ftf = useAssumption(res, P, "ftf_apartment", 3.1);
    const corner = !!ctx.corner, tenure = ctx.tenure || "rental";
    const bonus = ctx.bonus === "toa20" || ctx.bonus === "social";
    const F = len(D.front, lot), S = len(D.side, lot), Sx = corner ? len(D.sideExterior, lot) : S, R = len(D.rear, lot);
    param(res, "Front yard", D.front); param(res, "Side yard", D.side);
    if (corner) param(res, "Exterior side yard", D.sideExterior);
    param(res, "Rear yard", D.rear);
    const base = { x0: S, x1: lot.w - Sx, y0: F, y1: lot.d - R };
    // FSR from the schedule table: tenure × site shape × minimum site area
    const shape = corner && lot.w >= 40.2 - EPS ? "corner" : lot.d <= 33.5 + EPS ? "shallow" : "other";
    const pick = pickTable(D.fsrTable, { tenure, shape, area: lot.w * lot.d });
    let fsrSpec = pick;
    if (bonus && D.fsrBonus) {
      const b = D.fsrBonus.find((o) => o.shape.includes(shape) && lot.w * lot.d >= o.minArea - EPS && (ctx.bonus === "social" || o.toa));
      if (b && (!pick || b.v > pick.v)) fsrSpec = b;
    }
    if (!fsrSpec) { res.notes.push("Lot is below the smallest site area in the FSR table."); return finish(res, P, ctx, {}); }
    param(res, "FSR (table cell)", fsrSpec, `${fsrSpec.v.toFixed(2)} · ${tenure}, ${shape} site, ≥ ${fsrSpec.minArea} m2`);
    const hSpec = bonus ? D.hBonus : D.h;
    const H = num(hSpec);
    param(res, "Height", hSpec, `${H} m`);
    const tops = storeyStack(H, null, ftfG, ftf);
    const cap = fsrSpec.v * lot.w * lot.d;
    // townhouse row at the rear when the lot is deep enough for apartment + separation + townhouse
    const thDepth = useAssumption(res, P, "townhouse_depth", 9.0), aptMinDepth = useAssumption(res, P, "apartment_min_depth", 12.0);
    const sep = num(D.sep, 7.3);
    const withTH = base.y1 - base.y0 >= aptMinDepth + sep + thDepth;
    let aptRect = Object.assign({}, base);
    let thGfa = 0;
    if (withTH) {
      const thTops = storeyStack(num(D.hTownhouse), 3, ftf, ftf);
      const th = vol(res, { name: "townhouse row", use: "townhouse", x0: base.x0, x1: base.x1, y0: base.y1 - thDepth, y1: base.y1,
        z0: 0, z1: thTops[thTops.length - 1], floors: thTops.slice(0, -1), storey: 1 });
      thGfa = (th.x1 - th.x0) * thDepth * thTops.length;
      aptRect.y1 = base.y1 - thDepth - sep;
      param(res, "Townhouse height", D.hTownhouse); param(res, "Separation, apartment to townhouse", D.sep);
      res.marks.push({ kind: "units", x0: th.x0, x1: th.x1, y0: th.y0, y1: th.y1, z1: th.z1, n: Math.max(2, Math.round((th.x1 - th.x0) / 5.5)) });
    }
    stackAndFit(res, { base: aptRect, lot, constraints: [], tops, gfaCap: cap - thGfa, use: "res", useOf: (i) => (ctx.mixed && i === 0 ? "retail" : "res"), minDepth: 8 });
    mergeVolumes(res);
    res.envelope.push({ label: "Apartment envelope", levels: envelopeLevels(base, lot, [], H) });
    return finish(res, P, ctx, { fsr: fsrSpec.v, fsrClause: fsrSpec.clause, height: H, heightClause: hSpec.clause, base });
  };
  function pickTable(table, q) {
    if (!table) return null;
    const rows = table.filter((r) => (r.tenure === q.tenure || r.tenure === "any") && r.shape === q.shape && q.area + EPS >= r.minArea);
    rows.sort((a, b) => b.minArea - a.minArea);
    return rows[0] || null;
  }

  // ---------------------------------------------------------------- RM-4 with north envelope
  GEN.rm4 = function (P, ctx) {
    const res = newResult(P, ctx, "rm4");
    const D = P.detail, lot = ctx.lot;
    const ftfG = useAssumption(res, P, "ftf_residential", 3.0), ftf = ftfG;
    const social = ctx.bonus === "social";
    const lane = ctx.lane !== false;
    const laneHalf = lane ? useAssumption(res, P, "lane_width", 6.1) / 2 : 0;
    const F = len(D.front, lot), S = len(D.side, lot), Rq = len(D.rear, lot);
    const R = Math.max(0, Rq - laneHalf);
    param(res, "Front yard", D.front); param(res, "Side yard", D.side);
    param(res, "Rear yard", D.rear, lane ? `${Rq} m less half the lane = ${round(R)} m` : `${Rq} m`);
    if (lane) param(res, "Rear yard reduced by lane", D.rearLane);
    const base = { x0: S, x1: lot.w - S, y0: F, y1: lot.d - R };
    const fsrSpec = social ? D.fsrSocial : D.fsr, hSpec = social ? D.hSocial : D.h;
    const H = num(hSpec), cap = fsrSpec.v * lot.w * lot.d;
    param(res, "FSR", fsrSpec, fsrSpec.v.toFixed(2)); param(res, "Height", hSpec, `${H} m`);
    // §3.1.2.8 envelope: 7.3 m vertical at the north property line, then a plane at 120° from vertical
    const north = ctx.north || "rear";
    const vertex = num(D.envVertex), angle = num(D.envAngle);
    const k = Math.abs(Math.tan((angle * Math.PI) / 180));
    param(res, `Height envelope on the north (${north}) property line`, D.envVertex, `${vertex} m vertical + ${angle}° plane`);
    const constraints = [{ line: north, kind: "plane", vertex, runPerRise: k, label: "north envelope" }];
    const tops = storeyStack(H, null, ftfG, ftf);
    stackAndFit(res, { base, lot, constraints, tops, gfaCap: cap, use: "res", minDepth: 6 });
    mergeVolumes(res);
    res.envelope.push({ label: "Yards + north height envelope", levels: envelopeLevels(base, lot, constraints, H) });
    return finish(res, P, ctx, { fsr: fsrSpec.v, fsrClause: fsrSpec.clause, height: H, heightClause: hSpec.clause, base, constraints, envelopeClause: D.envVertex.clause });
  };

  // ---------------------------------------------------------------- townhouses (RM-8 / RM-8A)
  GEN.townhouse = function (P, ctx) {
    const res = newResult(P, ctx, "townhouse");
    const D = P.detail, lot = ctx.lot;
    const ftf = useAssumption(res, P, "ftf_residential", 3.0);
    const F = len(D.front, lot), S = len(D.side, lot), R = len(D.rear, lot);
    param(res, "Front yard", D.front); param(res, "Side yard", D.side); param(res, "Rear yard", D.rear);
    const base = { x0: S, x1: lot.w - S, y0: F, y1: lot.d - R };
    const { cap, fsr } = gfaCapOf(res, P, ctx, D.fsr);
    param(res, "FSR", D.fsr, fsr.toFixed(2));
    const width = Math.min(base.x1 - base.x0, num(D.widthMax, Infinity));
    const x0 = base.x0 + (base.x1 - base.x0 - width) / 2, x1 = x0 + width;
    const dMax = len(D.depthMax, lot), sep = num(D.sep, 7.3), cov = pctArea(D.coverage);
    param(res, "Max building depth", D.depthMax, `${round(dMax)} m`); param(res, "Max building width", D.widthMax);
    param(res, "Max site coverage", D.coverage); param(res, "Separation, front row to rear row", D.sep);
    param(res, "Front row height", D.hFront); param(res, "Rear row height", D.hRear);
    const stF = D.hFront.storeys || 3, stR = D.hRear.storeys || 3;
    const avail = base.y1 - base.y0;
    const covCap = cov * lot.w * lot.d;
    // two rows of equal depth; depth limited by building depth, coverage, FSR and the separation
    let d = Math.min(dMax, (avail - sep) / 2, covCap / (2 * width), cap / (width * (stF + stR)));
    let twoRows = d >= useAssumption(res, P, "townhouse_min_depth", 7.0);
    if (!twoRows) d = Math.min(dMax, avail, covCap / width, cap / (width * stF));
    const rowF = vol(res, { name: "front row", use: "townhouse", x0, x1, y0: base.y0, y1: base.y0 + d, z0: 0, z1: stF * ftf,
      floors: Array.from({ length: stF - 1 }, (_, i) => (i + 1) * ftf), storey: 1 });
    const unitW = useAssumption(res, P, "townhouse_unit_width", 5.0);
    res.marks.push({ kind: "units", x0, x1, y0: rowF.y0, y1: rowF.y1, z1: rowF.z1, n: Math.max(1, Math.round(width / unitW)) });
    if (twoRows) {
      const rowR = vol(res, { name: "rear row", use: "townhouse2", x0, x1, y0: base.y1 - d, y1: base.y1, z0: 0, z1: Math.min(stR * ftf, num(D.hRear)),
        floors: Array.from({ length: stR - 1 }, (_, i) => (i + 1) * ftf), storey: 1 });
      res.marks.push({ kind: "units", x0, x1, y0: rowR.y0, y1: rowR.y1, z1: rowR.z1, n: Math.max(1, Math.round(width / unitW)) });
      check(res, "Row separation", `${round(rowR.y0 - rowF.y1)} m`, `≥ ${sep} m`, rowR.y0 - rowF.y1 >= sep - 0.01, D.sep.clause);
      res.marks.push({ kind: "court", x0, x1, y0: rowF.y1, y1: rowR.y0 });
    }
    finish(res, P, ctx, { fsr, fsrClause: D.fsr.clause, height: num(D.hFront), heightClause: D.hFront.clause, coverage: cov, coverageClause: D.coverage.clause, base });
    check(res, "Building depth", `${round(d)} m`, `≤ ${round(dMax)} m`, d <= dMax + 0.01, D.depthMax.clause);
    res.envelope.push({ label: "Yard envelope", levels: envelopeLevels(base, lot, [], num(D.hFront)) });
    return res;
  };

  // ---------------------------------------------------------------- tower on podium (R5)
  GEN.tower = function (P, ctx) {
    const res = newResult(P, ctx, "tower");
    const D = P.detail, lot = ctx.lot;
    const F = len(D.front, lot), S = len(D.side, lot), R = len(D.rear, lot);
    param(res, "Front yard", D.front); param(res, "Side yard", D.side); param(res, "Rear yard", D.rear);
    const base = { x0: S, x1: lot.w - S, y0: F, y1: lot.d - R };
    const fsrSpec = ctx.tenure === "strata" && D.fsrStrata ? D.fsrStrata : D.fsr;
    const cap = fsrSpec.v * lot.w * lot.d, H = num(D.h);
    param(res, "FSR", fsrSpec, fsrSpec.v.toFixed(2)); param(res, "Height", D.h, `${H} m`);
    param(res, "Minimum site area", D.minSite); param(res, "Minimum site frontage", D.minFrontage);
    res.notes.push("The R5 schedule sets no tower floor plate, separation or podium rule; those come from Council design guidelines. The podium and tower plate here are assumptions.");
    towerMass(res, P, ctx, base, H, cap);
    res.envelope.push({ label: "Yard / height envelope", levels: envelopeLevels(base, lot, [], H) });
    finish(res, P, ctx, { fsr: fsrSpec.v, fsrClause: fsrSpec.clause, height: H, heightClause: D.h.clause, base });
    check(res, "Minimum site area", `${round(lot.w * lot.d, 0)} m2`, `≥ ${num(D.minSite)} m2`, lot.w * lot.d >= num(D.minSite, 0) - 0.5, D.minSite && D.minSite.clause);
    check(res, "Minimum site frontage", `${round(lot.w, 2)} m`, `≥ ${num(D.minFrontage)} m`, lot.w >= num(D.minFrontage, 0) - 0.01, D.minFrontage && D.minFrontage.clause);
    return res;
  };

  // ---------------------------------------------------------------- C-1 small mixed-use
  GEN.c1 = function (P, ctx) {
    const res = newResult(P, ctx, "c1");
    const D = P.detail, lot = ctx.lot;
    const ftfG = useAssumption(res, P, "ftf_retail_ground", 4.5), ftf = useAssumption(res, P, "ftf_residential", 3.0);
    const adj = ctx.adjR || {};
    const F = adj.front ? len(D.frontAdjR, lot) : 0;
    const sideAdj = adj.side ? sideByWidth(D.sideAdjR, lot) : 0;
    const R = len(D.rear, lot);
    param(res, "Front yard", adj.front ? D.frontAdjR : D.front, adj.front ? `${F} m (front adjoins an R district front yard)` : "not required");
    param(res, "Side yard", adj.side ? sideAdj.spec : D.side, adj.side ? `${round(sideAdj.m)} m (adjoins an R district)` : "not required");
    param(res, "Rear yard", D.rear);
    const base = { x0: adj.side ? sideAdj.m : 0, x1: lot.w, y0: F, y1: lot.d - R };
    const hSpec = ctx.discretionary ? D.hDisc : D.h, H = num(hSpec);
    param(res, "Height", hSpec, `${H} m`);
    param(res, "FSR, all uses", D.fsr, D.fsr.v.toFixed(2)); param(res, "FSR, dwelling uses", D.fsrDwelling, D.fsrDwelling.v.toFixed(2));
    param(res, "Non-dwelling depth at grade", D.groundNonRes);
    const tops = storeyStack(H, null, ftfG, ftf);
    const capAll = D.fsr.v * lot.w * lot.d, capRes = D.fsrDwelling.v * lot.w * lot.d;
    // ground storey: commercial across the full buildable plate
    const g = rectAt(base, lot, [], tops[0]);
    const gArea = area(g);
    vol(res, { name: "retail ground storey", use: "retail", ...g, z0: 0, z1: tops[0], storey: 1 });
    const resCap = Math.min(capRes, capAll - Math.min(gArea, capAll));
    const upper = tops.slice(1);
    if (upper.length && resCap > 1) {
      const rs = { x0: g.x0, x1: g.x1, y0: g.y0, y1: g.y1 };
      stackAndFit(res, { base: rs, lot, constraints: [], tops: upper, gfaCap: resCap, use: "res", minDepth: 6, name: "dwelling storey" });
      // stackAndFit stacks from z=0; shift the dwelling storeys onto the retail storey
      res.volumes.filter((v) => v.name.startsWith("dwelling storey")).forEach((v, i) => { v.z0 = tops[i]; v.z1 = tops[i + 1]; v.storey = i + 2; });
    }
    mergeVolumes(res);
    res.envelope.push({ label: "Yard / height envelope", levels: envelopeLevels(base, lot, [], H) });
    finish(res, P, ctx, { fsr: D.fsr.v, fsrClause: D.fsr.clause, height: H, heightClause: hSpec.clause, base });
    const resGfa = res.volumes.filter((v) => v.use === "res").reduce((s, v) => s + area(v) * ((v.floors || []).length + 1), 0);
    check(res, "Dwelling-use FSR", (resGfa / (lot.w * lot.d)).toFixed(2), `≤ ${D.fsrDwelling.v.toFixed(2)}`, resGfa / (lot.w * lot.d) <= D.fsrDwelling.v + 0.005, D.fsrDwelling.clause);
    check(res, "Non-dwelling ground storey depth", `${round(g.y1 - g.y0)} m`, `≥ ${num(D.groundNonRes)} m from the front wall`, g.y1 - g.y0 >= num(D.groundNonRes, 0) - 0.01, D.groundNonRes.clause);
    return res;
  };
  function sideByWidth(options, lot) {
    // options: [{m|pct, maxWidth?}] in schedule order; first whose width condition holds
    for (const o of options || []) {
      if (o.maxWidth == null || lot.w <= o.maxWidth + EPS) return { m: len(o, lot), spec: o };
    }
    return { m: 0, spec: null };
  }

  // ---------------------------------------------------------------- C-2 secured-rental mixed use
  GEN.c2 = function (P, ctx) {
    const res = newResult(P, ctx, "c2");
    const D = P.detail, lot = ctx.lot;
    const tall = ctx.groundTall !== false;
    const hSpec = tall ? D.hTall : D.hShort, H = num(hSpec), st = hSpec.storeys || 6;
    const ftfG = tall ? num(D.groundFtfTall) : useAssumption(res, P, "ftf_retail_ground", 4.5);
    const ftf = round((H - ftfG) / (st - 1), 3);
    assume(res, "ftf_upper_c2", ftf, "Upper storeys share the height left after the ground storey");
    param(res, "Height", hSpec, `${H} m / ${st} storeys (first storey ${round(ftfG, 2)} m${tall ? " ≥ " + num(D.groundFtfTall) : ""})`);
    const corner = !!ctx.corner;
    const fsrSpec = corner ? D.fsrCorner : D.fsr, cap = fsrSpec.v * lot.w * lot.d;
    param(res, "FSR (secured rental)", fsrSpec, fsrSpec.v.toFixed(2));
    const F = len(D.front, lot);
    const adjL = !!(ctx.adjR && ctx.adjR.side);
    const sideLow = adjL ? len(D.sideAdjLow, lot) : 0, sideHigh = adjL ? len(D.sideAdjHigh, lot) : 0;
    param(res, "Front yard", D.front);
    param(res, "Side yard", adjL ? D.sideAdjLow : D.side, adjL ? `${sideLow} m below the 4th storey, ${sideHigh} m at and above it (left side adjoins an R district)` : "not required");
    const rearNonRes = len(D.rearNonResLow, lot), rearRes = len(D.rearRes, lot);
    param(res, "Rear yard, non-dwelling portions under 6.1 m", D.rearNonResLow); param(res, "Rear yard, dwelling portions", D.rearRes);
    param(res, "Rear height band", D.rearBand, `${num(D.rearBand)} m within ${num(D.rearBandDepth)} m of the rear property line`);
    const base = { x0: sideLow, x1: lot.w, y0: F, y1: lot.d - rearNonRes };
    const constraints = [
      { line: "rear", kind: "step", above: num(D.rearBand), minDist: num(D.rearBandDepth), label: "rear height band" },
      { line: "rear", kind: "step", above: 0, minDist: rearNonRes },
    ];
    if (!ctx.wideStreet) {
      const vtx = num(D.envVertex), ang = num(D.envAngle);
      constraints.push({ line: "front", kind: "plane", vertex: vtx, runPerRise: Math.abs(Math.tan((ang * Math.PI) / 180)), label: "front envelope" });
      param(res, "Front height envelope", D.envVertex, `${vtx} m vertical at the front property line + ${ang}° plane`);
    } else {
      res.notes.push("Wide-street exception: the front 135° envelope does not apply (§3.1.2.7(a)-(b)).");
    }
    const tops = Array.from({ length: st }, (_, i) => ftfG + i * ftf);
    if (adjL) {
      const z4 = tops[2];  // bottom of the 4th storey
      constraints.push({ line: "left", kind: "step", above: z4, minDist: sideHigh, label: "side setback at 4th storey" });
    }
    // ground storey (non-dwelling) uses the 1.5 m rear yard; dwelling storeys the 4.6 m one
    const resRearConstraint = { line: "rear", kind: "step", above: ftfG, minDist: rearRes };
    const all = constraints.concat([resRearConstraint]);
    // design choice, not a rule: dwelling storeys as a double-loaded bar from the street wall,
    // leaving the rear of the plate as a courtyard over the retail storey (as the C-2C1 generator does)
    const bar = useAssumption(res, P, "residential_bar_depth", 20.0);
    const barLimit = { line: "rear", kind: "step", above: ftfG, minDist: Math.max(0, lot.d - (F + bar)) };
    stackAndFit(res, { base, lot, constraints: all.concat([barLimit]), tops, gfaCap: cap, useOf: (i) => (i === 0 ? "retail" : "res"), minDepth: 8 });
    mergeVolumes(res);
    param(res, "Non-dwelling depth at grade", D.groundNonRes);
    res.envelope.push({ label: "Yards, rear band and front envelope", levels: envelopeLevels(base, lot, all, H) });
    return finish(res, P, ctx, { fsr: fsrSpec.v, fsrClause: fsrSpec.clause, height: H, heightClause: hSpec.clause, storeys: st, base, constraints: all, envelopeClause: D.envVertex.clause });
  };

  // ---------------------------------------------------------------- C-2A mixed use
  GEN.c2a = function (P, ctx) {
    const res = newResult(P, ctx, "c2a");
    const D = P.detail, lot = ctx.lot;
    const toa = ctx.bonus === "toa20" || ctx.bonus === "toa";
    const hSpec = toa ? D.hToa : D.h, H = num(hSpec);
    const st = useAssumption(res, P, toa ? "c2a_storeys_toa" : "c2a_storeys", toa ? 8 : 6);
    const ftfG = useAssumption(res, P, "ftf_retail_ground", 4.5);
    const ftf = Math.min(useAssumption(res, P, "ftf_residential_c2a", 3.1), (H - ftfG) / (st - 1));
    param(res, "Height", hSpec, `${H} m (${st} storeys per the schedule intent)`);
    const fsrSpec = ctx.corner && D.fsrCorner ? D.fsrCorner : ctx.tenure === "strata" ? D.fsrStrata : D.fsr;
    const cap = fsrSpec.v * lot.w * lot.d;
    param(res, "FSR", fsrSpec, fsrSpec.v.toFixed(2));
    const F = len(D.front, lot), R = len(D.rear, lot);
    const adj = !!(ctx.adjR && ctx.adjR.side), Sl = adj ? len(D.sideAdjR, lot) : 0;
    param(res, "Front yard", D.front); param(res, "Rear yard", D.rear);
    param(res, "Side yard", adj ? D.sideAdjR : D.side, adj ? `${Sl} m (left side adjoins an R district)` : "not required");
    param(res, "Non-dwelling depth at grade", D.groundNonRes);
    const base = { x0: Sl, x1: lot.w, y0: F, y1: lot.d - R };
    const tops = Array.from({ length: st }, (_, i) => ftfG + i * ftf).filter((z) => z <= H + EPS);
    // residential storeys: double-loaded bar from the front; ground storey covers the plate
    const barDepth = useAssumption(res, P, "residential_bar_depth", 20.0);
    const ground = rectAt(base, lot, [], tops[0]);
    vol(res, { name: "retail ground storey", use: "retail", ...ground, z0: 0, z1: tops[0], storey: 1 });
    const upBase = Object.assign({}, base, { y1: Math.min(base.y1, base.y0 + barDepth) });
    const capUp = cap - area(ground);
    stackAndFit(res, { base: upBase, lot, constraints: [], tops: tops.slice(1), gfaCap: capUp, use: "res", minDepth: 8, name: "dwelling storey" });
    res.volumes.filter((v) => v.name.startsWith("dwelling storey")).forEach((v, i) => { v.z0 = tops[i]; v.z1 = tops[i + 1]; v.storey = i + 2; });
    mergeVolumes(res);
    res.envelope.push({ label: "Yard / height envelope", levels: envelopeLevels(base, lot, [], H) });
    return finish(res, P, ctx, { fsr: fsrSpec.v, fsrClause: fsrSpec.clause, height: H, heightClause: hSpec.clause, base });
  };

  // ---------------------------------------------------------------- industrial (I-2)
  GEN.industrial = function (P, ctx) {
    const res = newResult(P, ctx, "industrial");
    const D = P.detail, lot = ctx.lot;
    const hSpec = ctx.discretionary ? D.hDisc : D.h, H = num(hSpec);
    const ftfG = num(D.ftfGround), ftf = num(D.ftfUpper);
    param(res, "Height", hSpec, `${H} m`); param(res, "Floor-to-floor: first storey / upper storeys", D.ftfGround, `≥ ${ftfG} m / ≥ ${ftf} m`);
    const cap = D.fsr.v * lot.w * lot.d;
    param(res, "FSR, all uses", D.fsr, D.fsr.v.toFixed(2)); param(res, "FSR, other uses (office, retail …)", D.fsrOther, D.fsrOther.v.toFixed(2));
    const lane = ctx.lane !== false, laneHalf = lane ? useAssumption(res, P, "lane_width", 6.1) / 2 : 0;
    const R = Math.max(0, len(D.rear, lot) - laneHalf);
    const adj = ctx.adjR && ctx.adjR.side ? (ctx.adjR.kind === "RM" ? len(D.sideAdjRM, lot) : len(D.sideAdjR1, lot)) : 0;
    param(res, "Rear yard", D.rear, lane ? `${num(D.rear)} m less half the lane = ${round(R)} m` : `${num(D.rear)} m`);
    param(res, "Side yard", adj ? (ctx.adjR.kind === "RM" ? D.sideAdjRM : D.sideAdjR1) : D.side, adj ? `${adj} m (left side adjoins an R district)` : "not required");
    res.notes.push("No front yard is set for areas other than sub-area B; the plate runs to the front property line.");
    const base = { x0: adj, x1: lot.w, y0: 0, y1: lot.d - R };
    const tops = storeyStack(H, null, ftfG, ftf);
    // loading recess at the rear of the ground storey (illustrative)
    const dock = useAssumption(res, P, "loading_bay_depth", 6.0);
    const useOf = (i) => (i === tops.length - 1 && tops.length > 2 ? "office" : "industrial");
    stackAndFit(res, { base, lot, constraints: [], tops, gfaCap: cap, useOf, minDepth: 10 });
    mergeVolumes(res);
    res.marks.push({ kind: "dock", x0: base.x0 + 2, x1: Math.min(base.x1 - 2, base.x0 + 2 + 3 * 4.2), y: base.y1, h: 4.3, depth: dock });
    res.envelope.push({ label: "Yard / height envelope", levels: envelopeLevels(base, lot, [], H) });
    finish(res, P, ctx, { fsr: D.fsr.v, fsrClause: D.fsr.clause, height: H, heightClause: hSpec.clause, base });
    const other = res.volumes.filter((v) => v.use === "office").reduce((s, v) => s + area(v) * ((v.floors || []).length + 1), 0) / (lot.w * lot.d);
    check(res, "Other-use FSR (office storey)", other.toFixed(2), `≤ ${D.fsrOther.v.toFixed(2)}`, other <= D.fsrOther.v + 0.005, D.fsrOther.clause);
    return res;
  };

  // ------------------------------------------------------------------ dispatch
  function run(P, ctxIn) {
    const ctx = Object.assign({ lane: true, adjR: {}, north: "rear", tenure: "rental" }, ctxIn || {});
    if (!ctx.lot) ctx.lot = { w: P.lot.w, d: P.lot.d };
    const g = P.generator && GEN[P.generator] && ctx.mode !== "basic" ? P.generator : "basic";
    let res;
    try {
      res = GEN[g](P, ctx);
    } catch (e) {
      res = GEN.basic(P, ctx);
      res.notes.unshift(`Detailed generator failed (${e.message}); basic massing shown.`);
    }
    res.generator = g;
    res.ctx = ctx;
    return res;
  }

  // Re-run finish()'s metrics and common checks (FSR, height, storeys, coverage, yards,
  // envelope) on res.volumes as they now stand, with the limits the generator set. For a host
  // that moves or resizes volumes (the Map Explorer); a generator's own extra checks are not
  // re-measured and are dropped from res.checks.
  function recheck(res, P) {
    res.checks = [];
    return finish(res, P, res.ctx, res.limits);
  }

  const API = { run, recheck, GEN, rectAt, envelopeLevels, storeyStack, unionArea, len };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else root.MASSING = API;
})(typeof window !== "undefined" ? window : this);
