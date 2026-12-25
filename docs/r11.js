/* Deterministic engine adapter — bridges the decoding-urban-form-vancouver
   reference core (vendor/core6.js CORE+DATA, vendor/geo7.js GEO) into the
   Decoding Urban Form app, reproducing the workbench flow on real map parcels:
   pathway -> scenario -> placed model with clause verdicts -> manual edits.

   Districts: R1-1 ships embedded in vendor/core6.js; other compiled rulepacks
   (RT-7, RT-9, …) are fetched from static/districts/*.json and run through the
   same engine via CORE.setDistrict. Verdict stratification is preserved: every
   number comes from the deterministic core with a clause id; nothing here
   invents rule values. Deterministic scenarios ignore the estimate sliders by
   design. */

window.R11 = (() => {
  let PR = null;                       // app metric frame constants ({lng0,lat0,mx,my})
  const ll2m = ([lng, lat]) => [(lng - PR.lng0) * PR.mx, (lat - PR.lat0) * PR.my];

  const UNIT_COLORS = [[159,198,232],[195,177,221],[241,188,201],[169,211,197],[217,184,208],[184,203,160]];
  const REAR_COLORS = [[242,223,160],[228,169,135]];
  const LANE_COLOR = [201,210,169];
  const PLINTH = [153,162,174];
  const DECK = [216,210,194];

  const shade = (c, k) => c.map((x) => Math.max(0, Math.min(255, Math.round(x * k))));
  const wallK = (p1, p2) => {         // baked directional shading, same idea as scenarios.py
    const dx = p2[0] - p1[0], dy = p2[1] - p1[1], L = Math.hypot(dx, dy) || 1;
    return 0.78 + 0.2 * (0.5 + 0.5 * ((dy / L) * 0.35 + (-dx / L) * -0.94));
  };

  // step-1 pathway menu (workbench form pathways with a compiled typology)
  const PATHWAY_IDS = ["mplx", "duplex", "duplex-suite", "sdh", "sdh-suite",
                       "sdh-lane", "sdh-suite-lane"];

  // ---------------------------------------------- compiled district rulepacks
  // R1-1 is embedded in vendor/core6.js; the rest are vendored JSON rulepacks
  // compiled by the scenario-platform Card A pipeline (source of truth there).
  const RULEPACK_URL = { "RT-7": "districts/rt-7.json", "RT-9": "districts/rt-9.json",
                         "RM-8": "districts/rm-8.json", "RM-8A": "districts/rm-8a.json" };
  const R11_DECLARABLE = {
    lot_pre_oct2023_or_subdiv: ["Lot pre Oct 17 2023 (or subdivided)", "2.2.7(a)"],
    in_flood_plain: ["In flood plain", "2.2.7(c)"],
    has_character_house: ["Character house present", "1.1/2.2.6"],
    in_srp_transition_area: ["In SRP transition area", "SRP guide"],
  };
  const packs = { "R1-1": { data: DATA, menu: PATHWAY_IDS,
    schedLabel: "R1-1 · June 2026 schedule", declarables: R11_DECLARABLE } };
  async function loadPack(code) {
    if (packs[code]) return packs[code];
    if (!RULEPACK_URL[code]) return null;
    const r = await fetch(RULEPACK_URL[code], { signal: AbortSignal.timeout(9000) });
    if (!r.ok) throw new Error(code + " rulepack HTTP " + r.status);
    const data = await r.json();
    packs[code] = { data, menu: data.menu || [],
      schedLabel: code + " · " + ((data.source && data.source.edition) || "") + " schedule",
      declarables: data.declarables || {} };
    return packs[code];
  }
  const supports = (code) => !!packs[code] || !!RULEPACK_URL[code];
  // A fact the pack DERIVES must not also be offered as a toggle: deriveContext
  // recomputes it on every run, so the control would appear to do nothing. RM's
  // map_1_2_site became derived once the Map 1/2 sites were read off the schedule
  // graphic, and it is still declarable in the workbench, whose synthetic presets
  // have no civic address to derive from — so the filter is applied here, at the
  // adapter, rather than by deleting the declarable from shared rule data.
  const declarables = (code) => {
    const pack = packs[code] || {};
    const dec = pack.declarables || R11_DECLARABLE;
    const derived = new Set(Object.values((pack.data || {}).context_bundle || {})
      .map((r) => r.derived_attr).filter(Boolean));
    if (!derived.size) return dec;
    return Object.fromEntries(Object.entries(dec).filter(([k]) => !derived.has(k)));
  };
  // The engine reads one active bundle; every synchronous engine block is
  // wrapped so concurrent async flows can never see the wrong district.
  // CORE exposes setDistrict but no getter, and setDistrict(null) resets to the
  // embedded R1-1 bundle rather than to whatever was active. So the restore has
  // to be tracked here: a cross-schedule delegation (RM 2.2.12 -> R1-1) runs a
  // second pack INSIDE an outer one, and an unconditional reset to null would
  // hand the rest of the outer district's work the wrong rulepack.
  let ACTIVE_PACK = null;
  function withD(pack, fn) {
    const previous = ACTIVE_PACK;
    ACTIVE_PACK = pack;
    CORE.setDistrict(pack.data === DATA ? null : pack.data);
    try { return fn(pack.data); } finally {
      ACTIVE_PACK = previous;
      CORE.setDistrict(previous && previous.data !== DATA ? previous.data : null);
    }
  }

  const unknownFact = (value) => value == null || value === "unknown";
  const finiteNumber = (value) => typeof value === "number" && isFinite(value);
  const predResult = (pred, attrs) => {
    const value = attrs[pred.attr];
    if (unknownFact(value)) return null;
    const ops = {
      "==": (a, b) => a === b, "!=": (a, b) => a !== b,
      ">": (a, b) => a > b, ">=": (a, b) => a >= b,
      "<": (a, b) => a < b, "<=": (a, b) => a <= b,
      // Membership of an enumerated set. Added for RM §2.2.8(a), whose Map 1/2 site
      // list is data the rulepack carries rather than a threshold. No other pack uses
      // it, so the operator is inert everywhere else.
      "in": (a, b) => Array.isArray(b) && b.includes(a),
    };
    return ops[pred.op] ? ops[pred.op](value, pred.value) : null;
  };

  // Context derivations are driven entirely by the rulepack contract. The map
  // supplies geometry facts; regulatory thresholds and OR structure stay in IR.
  function deriveContext(D, parcel, attrs, it) {
    const out = { ...attrs };
    const rules = Object.values(D.context_bundle || {});
    const needsDepth = rules.some((rule) => (rule.any_of || []).some((p) => p.attr === "depth"));
    if (needsDepth && unknownFact(out.depth) && it && it.classes) {
      const frame = CORE.localFrame(parcel.pts, it.theta);
      out.depth = CORE.R(frame.maxy - frame.miny, 1);
    }
    for (const rule of rules) {
      if (!rule.derived_attr || !Array.isArray(rule.any_of)) continue;
      const results = rule.any_of.map((pred) => predResult(pred, out));
      out[rule.derived_attr] = results.includes(true) ? true
        : results.includes(null) ? "unknown" : false;
    }
    // §2.2.8(a) asks two things: does this DISTRICT have Map 1/2 sites at all, and is
    // THIS site one of them. The first is answered by the pack's own site list — RM-8
    // carries six, RM-8A carries none because both map legends read "in RM-8 district".
    // Reading it off the data keeps the district split out of the code; the workbench
    // answers the same question with `district === "RM-8"`. Untouched where no pack
    // defines map_1_2_sites.
    if (D.map_1_2_sites) out.district_map_eligible = (D.map_1_2_sites.sites || []).length > 0;
    return out;
  }

  // A DERIVED context attribute can never be declared: deriveContext recomputes
  // it from its inputs on every run, so an override is overwritten immediately.
  // Reporting one as the unknown gives the user a "Data needed" with no control
  // that resolves it — RM's §2.2.2(a) gate did exactly that, leaving both
  // two-principal pathways permanently blocked. Walk the derived attribute back
  // to the any_of limbs and offer whichever are themselves declarable and still
  // unknown. Districts with no context_bundle are returned untouched.
  function expandDerivedUnknowns(D, attrs, unknowns) {
    const bundle = Object.values(D.context_bundle || {});
    const decl = D.declarables || {};
    const out = [], seen = new Set();
    const push = (u) => { if (!seen.has(u.attr)) { seen.add(u.attr); out.push(u); } };
    for (const u of unknowns) {
      const rule = bundle.find((r) => r.derived_attr === u.attr);
      if (!rule || !Array.isArray(rule.any_of)) { push(u); continue; }
      const open = rule.any_of.filter((p) => decl[p.attr] && unknownFact(attrs[p.attr]));
      // Nothing declarable in the OR — keep the derived attribute so the gap is
      // still reported rather than silently dropped.
      if (!open.length) { push(u); continue; }
      open.forEach((p) => push({
        attr: p.attr,
        label: (D.attr_label && D.attr_label[p.attr]) || p.attr,
        clause: (decl[p.attr] && decl[p.attr][1]) || rule.clauses || rule.clause || u.clause,
      }));
    }
    return out;
  }

  // Explains an unresolved OR gate in the pathway detail: which limbs exist,
  // what each currently reads, and therefore which one the user can act on.
  // Built entirely from rulepack data — no clause values are written here.
  function derivedGateDetail(D, attrs, unknowns) {
    const bundle = Object.values(D.context_bundle || {});
    for (const u of unknowns) {
      const rule = bundle.find((r) => r.derived_attr === u.attr);
      if (!rule || !Array.isArray(rule.any_of)) continue;
      const limbs = rule.any_of.map((p) => {
        const label = (D.attr_label && D.attr_label[p.attr]) || p.attr;
        const v = attrs[p.attr];
        const reads = unknownFact(v) ? "not declared" : "currently " + v;
        return label + " " + p.op + " " + p.value + " (" + reads + ")";
      });
      return "§" + (rule.clauses || rule.clause || u.clause)
        + " is satisfied if any one of: " + limbs.join("; ") + ".";
    }
    return "";
  }

  // The June RT schedules distinguish legal site width from frontage. Feed the
  // core the declared measurement only for regimes whose IR names that input.
  function regimeInputGap(D, reg, attrs) {
    const rule = reg && reg.sideRule;
    const attr = rule && rule.declaredAttr;
    if (!attr || finiteNumber(attrs[attr])) return null;
    return { err: ((D.attr_label && D.attr_label[attr]) || attr) + " is needed to resolve the side yard ("
      + (rule.clause || "") + ").", needAttr: attr, clause: rule.clause || "" };
  }
  function interpForRegime(it, reg, attrs) {
    const attr = reg && reg.sideRule && reg.sideRule.declaredAttr;
    return attr && finiteNumber(attrs[attr]) ? { ...it, frontage: attrs[attr] } : it;
  }
  function buildFor(D, parcel, it, scen, reg, pwOrForm) {
    // 5th engine arg must be the PATHWAY OBJECT where one exists: the growth
    // entitlement check reads pathway-level fsrCap (e.g. duplex 0.70) and only
    // falls back to the regime base FSR (e.g. r32 0.60) when given a string.
    const gap = regimeInputGap(D, reg, parcel.attrs);
    return gap || CORE.buildScenario(parcel, interpForRegime(it, reg, parcel.attrs), scen, reg, pwOrForm);
  }

  // The shared core predates rearLift.accessAttr. Delegate all other checks,
  // then replace only rear-height rows using the rulepack's explicit branches.
  function checksFor(parcel, it, scen, placed, reg, pathway) {
    const liftRule = reg && reg.rearLift;
    const engineIt = interpForRegime(it, reg, parcel.attrs);
    if (!liftRule || !liftRule.accessAttr)
      return CORE.checks(parcel, engineIt, scen, placed, reg, pathway);
    const delegated = { ...reg, rearLift: { ...liftRule, orNoSecondaryAccess: false } };
    const rows = CORE.checks(parcel, engineIt, scen, placed, delegated, pathway);
    if (parcel.attrs.area < liftRule.areaLt) return rows;

    const access = parcel.attrs[liftRule.accessAttr];
    const branchKey = access === true ? "true" : access === false ? "false" : "unknown";
    const branch = (liftRule.accessBranches || {})[branchKey] || liftRule.unknown;
    if (branch === "base") return rows;
    const rearByName = new Map(placed.filter((building) => building.role === "rear")
      .map((building) => [building.name + " height / storeys", building]));
    return rows.map((row) => {
      const building = rearByName.get(row.name);
      if (!building) return row;
      if (branch === "lift") return {
        cl: liftRule.clause, name: row.name,
        measured: building.top + " m / " + building.storeys + " st (" + building.roofName
          + ") · rear limit lifted to " + liftRule.h + " m",
        pass: building.top <= liftRule.h && building.storeys <= liftRule.st,
        dep: false, na: false,
      };
      return {
        cl: liftRule.clause, name: row.name,
        measured: building.top + " m / " + building.storeys + " st (" + building.roofName
          + ") · " + liftRule.accessAttr + " is unknown; lane presence is not a proxy",
        pass: null, dep: true, na: false, status: "data_needed",
      };
    });
  }

  // ------------------------------------------------ context (Open Data, CORS-open)
  const ODS = "https://opendata.vancouver.ca/api/explore/v2.1/catalog/datasets";
  async function ods(ds, params) {
    const r = await fetch(ODS + "/" + ds + "/records?" + new URLSearchParams(params),
      { signal: AbortSignal.timeout(9000) });   // a slow portal must never stall the panel
    if (!r.ok) throw new Error(ds + " HTTP " + r.status);
    const j = await r.json();
    if (j.error_key) throw new Error(ds + ": " + j.message);
    return j.results || [];
  }
  const near = (lng, lat, rad) =>
    `within_distance(geo_point_2d, geom'POINT(${lng} ${lat})', ${rad}m)`;
  // nearest first: /records stops at `limit` rows, and unordered it could drop the lot's own neighbours
  const nearest = (lng, lat) => `distance(geo_point_2d, geom'POINT(${lng} ${lat})')`;
  // shared lot reading in the page (lotframe.js): a looser simplification retry
  // and wide-right-of-way streets, each only where the strict path failed and
  // each reported in `notes`. Absent (Node tests) -> the strict path alone.
  const lotReading = () => (typeof window !== "undefined" && window.LOTFRAME) || null;

  // ------------------------------------------------ parcel preparation (Card G)
  let cache = null;                    // {key, parcel, novelty}
  const siteKey = (site) => (site.parcel.address || "") + "|" + JSON.stringify(site.click);

  // Plan mode hands the adapter a study-area-wide context (parcel rings and
  // lane/street centrelines the server fetched once) instead of three Open
  // Data calls per lot. Shaped like the /records rows the live path reads, so
  // everything after this point is the same code for both.
  const contextRows = (ctx) => [
    (ctx.parcels || []).map((ring) => ({ geom: { geometry: { type: "Polygon", coordinates: [ring] } } })),
    (ctx.lanes || []).map((geometry) => ({ geom: { geometry } })),
    (ctx.streets || []).map((geometry) => ({ geom: { geometry } })),
  ];

  async function prepare(site, proj, ctx) {
    PR = proj;
    const { lng, lat } = site.click;
    const [parcels, lanes, streets] = ctx ? contextRows(ctx) : await Promise.all([
      ods("property-parcel-polygons", { where: near(lng, lat, 140), limit: 100, order_by: nearest(lng, lat) }),
      ods("lanes", { where: near(lng, lat, 220), limit: 60, order_by: nearest(lng, lat) }),
      ods("public-streets", { where: near(lng, lat, 260), limit: 90, order_by: nearest(lng, lat) }),
    ]);
    const LF = lotReading();
    const raw = GEO.ensureCCW(GEO.dropClosing(site.parcel.coords.map(ll2m)));
    const simplification = LF ? LF.simplify(raw) : GEO.simplifyRingDetailed(raw);
    let pts = GEO.ensureCCW(simplification.pts);
    const neighbours = parcels
      .filter((p) => p.geom && p.geom.geometry && p.geom.geometry.type === "Polygon")
      .map((p) => GEO.dropClosing(p.geom.geometry.coordinates[0]).map(ll2m))
      .filter((r) => !GEO.pip(GEO.centroid(r), pts));      // drop the subject parcel itself
    const laneLines = lanes.flatMap((l) => GEO.lineCoords(l.geom && l.geom.geometry))
      .map((c) => c.map(ll2m));
    const streetLines = streets.flatMap((s) => GEO.lineCoords(s.geom && s.geom.geometry))
      .map((c) => c.map(ll2m));
    let adj = GEO.edgeAdjacency(pts, neighbours, laneLines, streetLines);
    const wide = LF ? LF.resolveWideStreets(pts, adj, neighbours, streetLines) : { adj, notes: [] };
    const ends = LF ? LF.resolveLaneEndFronts(pts, wide.adj, neighbours, streetLines, laneLines) : { adj: wide.adj, notes: [] };
    const unmapped = LF ? LF.resolveUnmappedLanes(pts, ends.adj, neighbours, streetLines) : { adj: ends.adj, notes: [] };
    adj = unmapped.adj;
    const cls = GEO.classifyEdges(pts, adj, simplification);
    let theta = 0;
    if (cls.classes) {                 // rotate so the front edge sits at the low-y side
      const fi = cls.front, a = pts[fi], b = pts[(fi + 1) % pts.length];
      theta = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
      const ce = GEO.centroid(pts);
      const rot = CORE.rotPts([[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], ce], -theta, ce);
      if (rot[0][1] > rot[1][1]) theta += 180;
    }
    const street = (site.parcel.address || "").replace(/^\d+\s+/, "");
    const attrs = GEO.attrsFrom(pts, adj, cls.classes, street);
    // a boundary straightened past the strict guard (LOTFRAME.simplify): the
    // area gates and FSR read the parcel's own area, not the straightened one
    if (simplification.siteArea != null) attrs.area = CORE.R(simplification.siteArea, 1);
    // flood plain: the server already intersects the flood layers for this site
    attrs.in_flood_plain = !!(site.flood && site.flood.length);
    // The civic address is a FACT about the parcel, not a label, once a rulepack
    // identifies sites by name — RM §2.2.8(a)'s Map 1/2 list does. Normalised so a
    // stray double space or lower case cannot silently miss a listed site.
    attrs.address = (site.parcel.address || "").toUpperCase().replace(/\s+/g, " ").trim() || null;
    const parcel = { label: site.parcel.address || "site", pts, adj, attrs,
      cached: cls.classes ? { classes: cls.classes, theta: CORE.R(theta, 2) } : null };
    return { parcel, novelty: cls.novelty, simplification,
      notes: [simplification.note, ...wide.notes, ...ends.notes, ...unmapped.notes].filter(Boolean) };
  }

  const interpOf = (parcel) => parcel.cached
    ? { classes: parcel.cached.classes, theta: parcel.cached.theta,
        frontage: parcel.cached.frontage != null ? parcel.cached.frontage : parcel.attrs.frontage,
        prov: parcel.cached.prov || "cache" }
    : { classes: null, theta: null, frontage: null, prov: null };

  // ------------------------------------------------ JIT interpretation (novel boundaries)
  // The model proposes interpretation-as-code; THIS layer validates the schema,
  // sandbox-executes the measurement function, range-checks the result, and only
  // then adopts it — flagged "JIT · pending review" everywhere it is used.
  async function jit(site, proj) {
    const pack = await loadPack(site.district);
    if (!pack) throw new Error("no compiled rulepack for " + site.district);
    const key = site.district + "|" + siteKey(site);
    if (!cache || cache.key !== key) { cache = await prepare(site, proj); cache.key = key; }
    const p = cache.parcel;
    if (p.cached) return { already: true };
    const edges = CORE.edgeInfo(p).map((e) => ({ index: e.i, from: e.a.map((v) => CORE.R(v)),
      to: e.b.map((v) => CORE.R(v)), length_m: e.len, adjacent: e.adj }));
    const prompt = `You formalize zoning rules. A Vancouver ${site.district} lot has a boundary the compiled rule set refused to classify. Novelty signals: ${(cache.novelty || []).map((s) => s.t || s).join(" ")}
The schedule needs edge classes (which edges form the front lot line, sides, rear), a frontage measurement, and the orientation basis for setback template placement; none are defined for this boundary shape.
Lot vertices are counter-clockwise, coordinates in metres. Edge data: ${JSON.stringify(edges)}
Give your interpretation, formalized as code. Output ONLY JSON, no markdown fences, schema:
{"edge_classes":[one of "front_street"|"side_flanking"|"side_interior"|"rear_lane" for each of the ${p.pts.length} edges],
"frontage_method":"short label, e.g. chord or polyline",
"frontage_js_body":"JS function body, signature (pts, frontIdx); pts is the vertex array [[x,y]..], frontIdx the indices of front edges; return frontage in metres",
"orientation_deg":number (direction the template long axis should parallel; x axis = 0),
"rationale":"2-3 sentences",
"confidence":0 to 1,
"citations":["concepts or clauses relied on"]}
Hint: the adjacent field says what each edge abuts ("street", "lane", "neighbour"); orientation may follow the overall chord of the front polyline.`;
    const r = await fetch("/api/jit", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt, provider_cfg: window.__zlProviderCfg?.() }),
      signal: AbortSignal.timeout(60000) });
    const out = await r.json();
    if (!r.ok || out.error) throw new Error(out.error || ("HTTP " + r.status));
    const raw = String(out.text).replace(/```json|```/g, "");
    const s0 = raw.indexOf("{"), e0 = raw.lastIndexOf("}");
    if (s0 < 0 || e0 <= s0) throw new Error("no JSON object in the model reply");
    const j = JSON.parse(raw.slice(s0, e0 + 1));
    if (!Array.isArray(j.edge_classes) || j.edge_classes.length !== p.pts.length)
      throw new Error("edge_classes length mismatch (" + (j.edge_classes || []).length + " vs " + p.pts.length + " edges)");
    const okv = ["front_street", "side_interior", "side_flanking", "rear_lane"];
    if (!j.edge_classes.every((c) => okv.includes(c))) throw new Error("illegal edge_classes value");
    if (!j.edge_classes.includes("front_street")) throw new Error("no front_street edge in the proposal");
    const frontIdx = j.edge_classes.map((c, i) => (c === "front_street" ? i : -1)).filter((i) => i >= 0);
    const fn = new Function("pts", "frontIdx", j.frontage_js_body);
    const fval = fn(p.pts.map((q) => q.slice()), frontIdx);
    // principled range: any frontage measurement is bounded above by the arc
    // length of the proposed front edges (chord ≤ polyline), plus 5% slack
    const arc = frontIdx.reduce((s, i) => {
      const q1 = p.pts[i], q2 = p.pts[(i + 1) % p.pts.length];
      return s + Math.hypot(q2[0] - q1[0], q2[1] - q1[1]);
    }, 0);
    if (typeof fval !== "number" || !isFinite(fval) || !(fval > 3 && fval <= arc * 1.05))
      throw new Error("frontage function returned " + fval
        + " (accepted range 3 m to the front-polyline arc " + CORE.R(arc, 1) + " m)");
    const theta = Number(j.orientation_deg) || 0;
    cache.jit = { classes: j.edge_classes, theta: CORE.R(theta, 2),
      frontage: CORE.R(fval), method: j.frontage_method || "" };
    cache.docket = (cache.docket || []).concat([{
      no: "#" + String((cache.docket || []).length + 1).padStart(3, "0"),
      title: "Frontage measured as “" + (j.frontage_method || "?") + "” · orientation " + CORE.R(theta, 1) + "°",
      status: "Pending review", prov: "JIT live interpretation · " + (out.model || ""),
      rationale: j.rationale || "", conf: j.confidence != null ? j.confidence : "",
      fn: "function frontage(pts, frontIdx){\n" + j.frontage_js_body + "\n}",
      citations: j.citations || [] }]);
    return { ok: true, method: cache.jit.method, frontage: cache.jit.frontage, confidence: j.confidence };
  }

  // ------------------------------------------------ placed buildings -> app faces
  // This is the R1-1 workbench drawScenario/windowAt/doorAt/stoop/gableSeg/
  // hipRoof shell, translated from Three boxes into app polygon faces. The RT
  // workbench has no massing renderer; the RM workbench deliberately shows only
  // coarse bounding masses. Their form differences already arrive through the
  // shared engine's placed rect/cfg/mk fields, so the same detailed shell is
  // applied to rowhouse, courtyard, two-principal and rear-building forms.
  // Workbench sprites and EdgesGeometry are not ported: labels are UI overlays,
  // and the app face schema has no line primitive ownership/picking equivalent.
  function tone(color, delta) {        // THREE.Color.offsetHSL(0, 0, delta)
    let [r, g, b] = color.map((v) => v / 255);
    const hi = Math.max(r, g, b), lo = Math.min(r, g, b);
    let h = 0, s = 0, l = (hi + lo) / 2;
    if (hi !== lo) {
      const d = hi - lo;
      s = l > 0.5 ? d / (2 - hi - lo) : d / (hi + lo);
      if (hi === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (hi === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    l = Math.max(0, Math.min(1, l + delta));
    if (!s) r = g = b = l;
    else {
      const hue = (p, q, t0) => {
        let t = t0;
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
      };
      const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
      r = hue(p, q, h + 1 / 3); g = hue(p, q, h); b = hue(p, q, h - 1 / 3);
    }
    return [r, g, b].map((v) => Math.round(v * 255));
  }

  function faceWriter(faces, bi, th, o) {
    const world = (ring) => {
      const xy = CORE.rotPts(ring.map((p) => [p[0], p[1]]), th, o);
      return xy.map((p, i) => [p[0], p[1], ring[i][2]]);
    };
    const face = (ring, color) => faces.push({ ring: world(ring), color, bi });
    const box = (xa0, xb0, ya0, yb0, za0, zb0, color) => {
      const xa = Math.min(xa0, xb0), xb = Math.max(xa0, xb0);
      const ya = Math.min(ya0, yb0), yb = Math.max(ya0, yb0);
      const za = Math.min(za0, zb0), zb = Math.max(za0, zb0);
      const A = [xa, ya, za], B = [xb, ya, za], C = [xb, yb, za], D = [xa, yb, za];
      const E = [xa, ya, zb], F = [xb, ya, zb], G = [xb, yb, zb], H = [xa, yb, zb];
      // BoxGeometry's six planes, kept as quads instead of its twelve triangles.
      [[A, B, F, E], [B, C, G, F], [C, D, H, G], [D, A, E, H]].forEach((ring) => {
        const w = world(ring), k = wallK(w[0], w[1]);
        faces.push({ ring: w, color: shade(color, k), bi });
      });
      face([E, F, G, H], shade(color, 1.06));
      face([D, C, B, A], shade(color, 0.72));
    };
    return { face, box };
  }

  function gableSeg(draw, xa, xb, yFront, yRear, eave, ridge, color) {
    const ym = (yFront + yRear) / 2;
    const A = [xa, yFront, eave], B = [xb, yFront, eave];
    const C = [xb, yRear, eave], D = [xa, yRear, eave];
    const R1 = [xa, ym, ridge], R2 = [xb, ym, ridge];
    [[A, B, R2], [A, R2, R1]].forEach((ring) => draw.face(ring, shade(color, 0.98)));
    [[C, D, R1], [C, R1, R2]].forEach((ring) => draw.face(ring, shade(color, 0.90)));
    draw.face([D, A, R1], shade(color, 0.86));
    draw.face([B, C, R2], shade(color, 0.86));
  }

  function hipRoof(draw, x0, x1, yFront, yRear, eave, ridge, color) {
    const ym = (yFront + yRear) / 2, inset = Math.min(x1 - x0, yRear - yFront) / 2 * 0.98;
    const r1 = [x0 + inset, ym, ridge], r2 = [x1 - inset, ym, ridge];
    const A = [x0, yFront, eave], B = [x1, yFront, eave];
    const C = [x1, yRear, eave], D = [x0, yRear, eave];
    draw.face([A, B, r2], shade(color, 0.98)); draw.face([A, r2, r1], shade(color, 0.98));
    draw.face([C, D, r1], shade(color, 0.90)); draw.face([C, r1, r2], shade(color, 0.90));
    draw.face([D, A, r1], shade(color, 0.86)); draw.face([B, C, r2], shade(color, 0.86));
  }

  function windowAt(draw, x, z, plane, axis, unitColor, dir) {
    const fw = 1.0, fh = 1.35, frame = tone(unitColor, -0.22), glass = [65, 80, 107];
    if (axis === "y") {
      const frameDepth = dir < 0 ? [0, -0.04] : [0.04, 0.08];
      const glassDepth = dir < 0 ? [-0.03, -0.07] : [0.01, 0.05];
      const mullionDepth = dir < 0 ? [-0.07, -0.09] : [-0.01, 0.01];
      draw.box(x - fw / 2 - 0.07, x + fw / 2 + 0.07,
        plane + frameDepth[0], plane + frameDepth[1], z - 0.07, z + fh + 0.07, frame);
      draw.box(x - fw / 2, x + fw / 2,
        plane + glassDepth[0], plane + glassDepth[1], z, z + fh, glass);
      draw.box(x - 0.02, x + 0.02,
        plane + mullionDepth[0], plane + mullionDepth[1], z, z + fh, frame);
    } else {
      const frameDepth = dir < 0 ? [-0.04, -0.08] : [0, 0.04];
      const glassDepth = dir < 0 ? [-0.01, -0.05] : [0.03, 0.07];
      const mullionDepth = dir < 0 ? [-0.01, 0.01] : [0.07, 0.09];
      draw.box(plane + frameDepth[0], plane + frameDepth[1],
        x - fw / 2 - 0.07, x + fw / 2 + 0.07, z - 0.07, z + fh + 0.07, frame);
      draw.box(plane + glassDepth[0], plane + glassDepth[1],
        x - fw / 2, x + fw / 2, z, z + fh, glass);
      draw.box(plane + mullionDepth[0], plane + mullionDepth[1],
        x - 0.02, x + 0.02, z, z + fh, frame);
    }
  }

  function doorAt(draw, x, base, yFace, unitColor, dir) {
    draw.box(x - 0.55, x + 0.55, yFace, yFace + dir * 0.04,
      base - 0.06, base + 2.15, tone(unitColor, -0.22));
    draw.box(x - 0.46, x + 0.46, yFace + dir * 0.03, yFace + dir * 0.07,
      base, base + 2.05, tone(unitColor, -0.34));
  }

  function stoop(draw, x, base, yFace, dir) {
    for (let i = 0; i < 3; i++)
      draw.box(x - 0.7, x + 0.7,
        yFace + dir * (0.72 - i * 0.24), yFace + dir * (0.48 - i * 0.24),
        0, base * (i + 1) / 3, [207, 204, 192]);
    draw.box(x - 0.95, x + 0.95, yFace + dir * 0.62, yFace - dir * 0.05,
      base + 2.3, base + 2.42, [239, 235, 221]);
  }

  function buildingFaces(pl, bi, faces, floor_lines) {
    const th = pl.rect.theta, o = pl.rect.origin, draw = faceWriter(faces, bi, th, o);
    const x0 = pl.rect.x0, x1 = x0 + pl.rect.w;
    const y0 = pl.rect.y0, y1 = y0 + pl.rect.d;
    draw.box(x0, x1, y0, y1, 0, pl.base, PLINTH);
    const cols = pl.role === "rear" ? REAR_COLORS : pl.role === "lane" ? [LANE_COLOR] : UNIT_COLORS;
    const slices = pl.role === "front" ? pl.cfg.slices : (pl.cfg.units || 1);
    const wu = pl.rect.w / slices, stF = pl.fullSt;
    const stacked = pl.role !== "rear" && pl.role !== "lane" && pl.cfg.stacked && stF > 1;
    let unitColorIndex = 0; const units = [];
    for (let i = 0; i < slices; i++) {
      const xa = x0 + i * wu, xb = xa + wu;
      const bands = stacked ? [[0, 1], [1, stF]] : [[0, stF]];
      for (const band of bands) {
        const color = cols[unitColorIndex % cols.length];
        units.push({ color, band, xa, xb });
        draw.box(xa, xb, y0, y1,
          pl.base + band[0] * pl.fh, pl.base + band[1] * pl.fh, color);
        for (let floor = band[0]; floor < band[1]; floor++) {
          const wz = pl.base + floor * pl.fh + 0.8, cx = (xa + xb) / 2;
          windowAt(draw, cx, wz, y0, "y", color, -1);
          windowAt(draw, cx, wz, y1, "y", color, 1);
        }
        unitColorIndex++;
      }
    }
    for (let floor = 0; floor < stF; floor++) {
      const wz = pl.base + floor * pl.fh + 0.8;
      windowAt(draw, (y0 + y1) / 2, wz, x0, "x",
        stacked && floor > 0 ? units[1].color : units[0].color, -1);
      windowAt(draw, (y0 + y1) / 2, wz, x1, "x",
        stacked && floor > 0 ? units[units.length - 1].color
          : units[units.length - (stacked ? 2 : 1)].color, 1);
    }
    const topColor = units[units.length - 1].color;
    let roofFront = y0;
    if (pl.p3) {
      roofFront = y1 - pl.p3.d;
      draw.box(x0, x1, roofFront, y1, pl.wall, pl.capY, tone(topColor, 0.04));
      const windowZ = pl.wall + 0.75;
      windowAt(draw, (x0 + x1) / 2, windowZ, roofFront, "y", topColor, -1);
      windowAt(draw, (x0 + x1) / 2, windowZ, y1, "y", topColor, 1);
      draw.box(x0 + 0.06, x1 - 0.06, y0 - 0.06, roofFront - 0.02,
        pl.wall - 0.03, pl.wall + 0.05, DECK);
    }
    if (pl.roof === "gable") {
      if (pl.p3) {
        gableSeg(draw, x0 - 0.16, x1 + 0.16, roofFront - 0.12, y1 + 0.16,
          pl.capY, pl.top, tone(topColor, -0.14));
      } else {
        for (let i = 0; i < slices; i++) {
          const xa = x0 + i * wu, xb = xa + wu;
          const topUnit = units.find((u) => Math.abs(u.xa - xa) < 1e-6 && u.band[1] === stF);
          gableSeg(draw, xa - 0.16, xb + 0.16, y0 - 0.16, y1 + 0.16,
            pl.capY, pl.top, tone(topUnit ? topUnit.color : [183, 169, 138], -0.14));
        }
      }
    } else if (pl.roof === "hip") {
      hipRoof(draw, x0 - 0.16, x1 + 0.16, pl.p3 ? roofFront - 0.12 : y0 - 0.16, y1 + 0.16,
        pl.capY, pl.top, tone([183, 169, 138], -0.05));
    } else {
      draw.box(x0 + 0.08, x1 - 0.08, roofFront + 0.08, y1 - 0.08,
        pl.capY - 0.03, pl.capY + 0.03, DECK);
      draw.box(x0, x1, roofFront, roofFront + 0.12, pl.capY, pl.capY + 0.35, [140, 132, 116]);
      draw.box(x0, x1, y1 - 0.12, y1, pl.capY, pl.capY + 0.35, [140, 132, 116]);
      draw.box(x0, x0 + 0.12, roofFront, y1, pl.capY, pl.capY + 0.35, [140, 132, 116]);
      draw.box(x1 - 0.12, x1, roofFront, y1, pl.capY, pl.capY + 0.35, [140, 132, 116]);
      draw.box(x0 + 0.4, Math.min(x1, x0 + 2.0), y1 - 1.8, y1 - 0.4,
        pl.capY, pl.capY + 1.15, [180, 172, 152]);
    }
    for (const unit of units) {
      if (unit.band[0] !== 0) continue;
      const dx = (unit.xa + unit.xb) / 2;
      const dir = pl.role === "lane" ? 1 : -1, yFace = pl.role === "lane" ? y1 : y0;
      doorAt(draw, dx, pl.base, yFace, unit.color, dir);
      stoop(draw, dx, pl.base, yFace, dir);
    }
    const full = CORE.rotPts(CORE.rectPts(x0, y0, pl.rect.w, pl.rect.d), th, o);
    for (let floor = 1; floor < stF; floor++)
      floor_lines.push({ path: [...full, full[0]].map((p) => [p[0], p[1], pl.base + floor * pl.fh]),
        color: shade(units[0].color, 0.55) });
  }

  /* ===================== RM form vocabulary =========================
     buildingFaces above is the R1-1 workbench shell. The RM workbench has since
     grown a form vocabulary of its own — a blue unit palette, a per-unit partial
     top storey, the §4.7.2 duplex (ridge front-to-back with the gable end to the
     street, trim, a raised basement carrying secondary suites) and the §3.6
     stepped wings with their porch and lane garage. Rather than branch the
     shared shell, RM draws through rmBuildingFaces below and every other
     district keeps byte-identical geometry (the R1-1 parity gate asserts it).

     Coordinate note: the workbench is three.js — x width, y UP, z depth running
     NEGATIVE toward the rear, so its `z0 + a` moves toward the street. The app
     face schema is x width, y DEPTH increasing rearward, z UP. Every port below
     maps `z0 + a` -> `y0 - a` and `z1 - a` -> `y1 + a`. Heights are unchanged
     except for the duplex lift, which is applied through H().

     Nothing here is a compliance claim: the footer disclaims windows, doors,
     trim and stoops as illustrative, and none of it touches foot, gfa or a
     check row — those come from the engine's placed model, untouched. */
  const RM_UNIT_COLORS = [[159, 192, 232], [94, 124, 176], [184, 207, 234],
    [72, 107, 158], [138, 166, 210]];
  const RM_REAR_COLORS = [[143, 192, 178], [86, 138, 124], [169, 211, 197], [67, 112, 99]];
  const RM_PLINTH = [140, 134, 124];
  const TRIM_COL = [239, 235, 221];
  const TRANSOM = [65, 80, 107];
  const STOOP_COL = [207, 204, 192];
  const ROOF_NEUTRAL = [183, 169, 138];
  /* Balcony rail: dark enough to read against the wall behind it. A flat renderer has no shadow, so
     a rail drawn near the wall tone disappears — the same trap that hid the end bays. */
  const RAIL_COL = [110, 106, 97];
  const rmProfile = (dk) => (dk === "RM-8" || dk === "RM-8A");

  // A single slope rising from the front eave to the rear, the wall under its
  // high edge and under each end closed in the wall colour. Not a form any
  // rulepack draws: the building editor's (arch.js roofFor).
  function shedRoof(draw, xa, xb, yF, yR, eave, high, color, wall) {
    const A = [xa, yF, eave], B = [xb, yF, eave], C = [xb, yR, eave], D = [xa, yR, eave];
    const C2 = [xb, yR, high], D2 = [xa, yR, high];
    draw.face([A, B, C2, D2], shade(color, 0.98));
    draw.face([C, D, D2, C2], shade(wall, 0.9));
    draw.face([B, C, C2], shade(wall, 0.86));
    draw.face([D, A, D2], shade(wall, 0.86));
  }

  // A gable whose ridge runs FRONT-TO-BACK, so the triangular end addresses the
  // street. gableSeg puts the ridge along x; this is the other orientation, and
  // it is the one the duplex reference uses — one ridge over the party wall.
  function gableRidgeY(draw, xa, xb, yF, yR, eave, ridge, color) {
    const xm = (xa + xb) / 2;
    const A = [xa, yF, eave], B = [xb, yF, eave], C = [xb, yR, eave], D = [xa, yR, eave];
    const R1 = [xm, yF, ridge], R2 = [xm, yR, ridge];
    draw.face([D, A, R1], shade(color, 0.86)); draw.face([D, R1, R2], shade(color, 0.86));
    draw.face([B, C, R2], shade(color, 0.98)); draw.face([B, R2, R1], shade(color, 0.98));
    draw.face([A, B, R1], shade(color, 1.04));   // gable end to the street
    draw.face([C, D, R2], shade(color, 0.90));   // gable end to the rear
  }

  /* Trim vocabulary, from `Duplex Reference.3dm`: the reference carries 162 trim
     solids and 195 window-frame solids, and they are what stop it reading as a
     box. Sections are DIMENSIONAL — a casing is 100 mm because that is what a
     board is, not a share of the wall. */
  function beltCourse(draw, x0, x1, yF, yR, z, t, p, color) {
    draw.box(x0 - p, x1 + p, yF - p, yF, z, z + t, color);        // street face
    draw.box(x0 - p, x1 + p, yR, yR + p, z, z + t, color);        // rear face
    draw.box(x0 - p, x0, yF - p, yR + p, z, z + t, color);        // left flank
    draw.box(x1, x1 + p, yF - p, yR + p, z, z + t, color);        // right flank
  }
  function cornerBoards(draw, x0, x1, yF, yR, z0, z1, w, color) {
    for (const [x, y] of [[x0, yF], [x1, yF], [x0, yR], [x1, yR]]) {
      const sx = x === x0 ? 1 : -1, sy = y === yF ? 1 : -1;
      draw.box(x - sx * 0.03, x + sx * w, y + sy * 0.03, y - sy * w, z0, z1, color);
    }
  }
  function windowCasing(draw, x, z, plane, axis, fw, fh, dir, color) {
    const t = 0.10, pr = 0.06;
    if (axis === "y") {
      const at = (a, b) => [plane + dir * a, plane + dir * b];
      const [o1, o2] = at(pr, 0.01);
      draw.box(x - fw / 2 - t, x - fw / 2, o1, o2, z - t, z + fh + t, color);
      draw.box(x + fw / 2, x + fw / 2 + t, o1, o2, z - t, z + fh + t, color);
      draw.box(x - fw / 2 - t, x + fw / 2 + t, o1, o2, z + fh, z + fh + t, color);
      const [s1, s2] = at(pr + 0.04, 0.01);
      draw.box(x - fw / 2 - t - 0.03, x + fw / 2 + t + 0.03, s1, s2, z - t - 0.05, z - t, color);
      const [b1, b2] = at(0.05, 0.01);
      draw.box(x - fw / 2, x + fw / 2, b1, b2, z + fh + t + 0.04, z + fh + t + 0.28, TRANSOM);
      draw.box(x - fw / 2 - t, x + fw / 2 + t, o1, o2, z + fh + t + 0.28, z + fh + t + 0.38, color);
    } else {
      const at = (a, b) => [plane + dir * a, plane + dir * b];
      const [o1, o2] = at(pr, 0.01);
      draw.box(o1, o2, x - fw / 2 - t, x - fw / 2, z - t, z + fh + t, color);
      draw.box(o1, o2, x + fw / 2, x + fw / 2 + t, z - t, z + fh + t, color);
      draw.box(o1, o2, x - fw / 2 - t, x + fw / 2 + t, z + fh, z + fh + t, color);
      const [s1, s2] = at(pr + 0.04, 0.01);
      draw.box(s1, s2, x - fw / 2 - t - 0.03, x + fw / 2 + t + 0.03, z - t - 0.05, z - t, color);
      const [b1, b2] = at(0.05, 0.01);
      draw.box(b1, b2, x - fw / 2, x + fw / 2, z + fh + t + 0.04, z + fh + t + 0.28, TRANSOM);
      draw.box(o1, o2, x - fw / 2 - t, x + fw / 2 + t, z + fh + t + 0.28, z + fh + t + 0.38, color);
    }
  }
  // windowAt with the RM workbench's optional opening size and casing.
  function rmWindowAt(draw, x, z, plane, axis, unitColor, dir, trim, ow, oh) {
    /* Contrast has to adapt to the wall, which it does not have to in the
       workbench. There the scene carries an ambient + directional light, so a
       frame darker than its wall still separates from it; here every face is
       flat-shaded at bake time and a dark frame on a dark wall reads as no
       opening at all. The RM palette's second entry (0x5E7CB0) is dark enough
       that the whole right-hand unit of a duplex lost its windows. So darken
       against a light wall and LIGHTEN against a dark one, and lift the glass
       the same way. Threshold is perceived luminance, not mean channel. */
    const fw = ow || 1.0, fh = oh || 1.35;
    const lum = (0.2126 * unitColor[0] + 0.7152 * unitColor[1] + 0.0722 * unitColor[2]) / 255;
    const dark = lum < 0.52;
    const frame = tone(unitColor, dark ? 0.28 : -0.22);
    const glass = dark ? tone(TRANSOM, 0.16) : TRANSOM;
    if (trim) windowCasing(draw, x, z, plane, axis, fw, fh, dir, TRIM_COL);
    const at = (a, b) => [plane + dir * a, plane + dir * b];
    if (axis === "y") {
      const [f1, f2] = at(0.02, -0.02), [g1, g2] = at(0.05, 0.01), [m1, m2] = at(0.07, 0.05);
      draw.box(x - fw / 2 - 0.07, x + fw / 2 + 0.07, f1, f2, z - 0.07, z + fh + 0.07, frame);
      draw.box(x - fw / 2, x + fw / 2, g1, g2, z, z + fh, glass);
      draw.box(x - 0.02, x + 0.02, m1, m2, z, z + fh, frame);
    } else {
      const [f1, f2] = at(0.02, -0.02), [g1, g2] = at(0.05, 0.01), [m1, m2] = at(0.07, 0.05);
      draw.box(f1, f2, x - fw / 2 - 0.07, x + fw / 2 + 0.07, z - 0.07, z + fh + 0.07, frame);
      draw.box(g1, g2, x - fw / 2, x + fw / 2, z, z + fh, glass);
      draw.box(m1, m2, x - 0.02, x + 0.02, z, z + fh, frame);
    }
  }
  // Entrance on a side (x-facing) elevation — §4.7.2(b) turns one duplex main
  // entrance to the flanking street on a corner site.
  function doorAtX(draw, y, base, xFace, unitColor, dir) {
    draw.box(xFace + dir * 0.02, xFace - dir * 0.02, y - 0.55, y + 0.55,
      base - 0.06, base + 2.15, tone(unitColor, -0.22));
    draw.box(xFace + dir * 0.05, xFace + dir * 0.01, y - 0.46, y + 0.46,
      base, base + 2.05, tone(unitColor, -0.34));
  }
  function stoopX(draw, y, base, xFace, dir) {
    for (let i = 0; i < 3; i++)
      draw.box(xFace + dir * (0.72 - i * 0.24), xFace + dir * (0.48 - i * 0.24),
        y - 0.7, y + 0.7, 0, base * (i + 1) / 3, STOOP_COL);
    draw.box(xFace + dir * 0.62, xFace - dir * 0.05, y - 0.95, y + 0.95,
      base + 2.3, base + 2.42, TRIM_COL);
  }
  // exterior stair + landing giving a unit its own entrance
  function extStair(draw, x, yFace, dir, zBase, zTop, color) {
    const rise = zTop - zBase, n = Math.max(5, Math.round(rise / 0.19));
    const run = Math.max(1.6, rise * 1.35), tread = run / n;
    for (let i = 1; i <= n; i++) {
      const z = zBase + rise * i / n;
      draw.box(x - 0.6, x + 0.6, yFace + dir * (run - (i - 1) * tread),
        yFace + dir * (run - i * tread), z - 0.16, z, [184, 178, 164]);
    }
    draw.box(x - 0.85, x + 0.85, yFace + dir * 0.6, yFace - dir * 0.05,
      zTop - 0.16, zTop, [198, 192, 178]);
    for (const sx of [0.62, -0.70])
      draw.box(x + sx, x + sx + 0.08, yFace + dir * 0.6, yFace + dir * 0.52,
        zTop, zTop + 1.02, tone(color, -0.30));
  }

  function rmBuildingFaces(pl, bi, faces, floor_lines, ctx) {
    const th = pl.rect.theta, o = pl.rect.origin, draw = faceWriter(faces, bi, th, o);
    const x0 = pl.rect.x0, x1 = x0 + pl.rect.w;
    const y0 = pl.rect.y0, y1 = y0 + pl.rect.d;   // y0 = street side, y1 = rear
    const reg = ctx.reg || {};
    // Trim is drawn for §4.7.2 duplex forms only, matching the workbench's
    // TRIM_ON flag, so no other RM form changes.
    /* §3.5 "Duplex + rear house" puts a duplex at the front, so its FRONT building borrows the §3.4
       duplex's vocabulary via the regime's `frontFormFrom`. The REAR building is a different form and
       keeps its own — the donor is resolved for pl.role === "front" only.
       ⚠️ Drawing choice, not compliance: §4.7.2 binds a duplex "on a site with 1 principal building",
       and §3.5 has two, so its roof/entry/dormer rules do not govern this pathway. The form is
       permitted there, simply not required. */
    const ACT = (CORE.activeDistrict && CORE.activeDistrict()) || {};
    const donorReg = (reg.frontFormFrom && ACT.regimes) ? ACT.regimes[reg.frontFormFrom] : null;
    const donorForm = (pl.role === "front" && donorReg && donorReg.massingForm) || null;
    const trim = ctx.form === "dx" || !!donorForm;
    const hasSuite = !!ctx.hasSuite && pl.role !== "rear";
    const formNow = trim ? (reg.massingForm || donorForm || null) : null;
    /* Where the form places the suite WITHIN the storeys there is no garden level, so no lift.
       The older garden-level form raised the principal floor to 2.0 m — the maximum a level may sit
       above grade and still be a BASEMENT under Z&D §2 — which kept a three-storey form inside
       §3.4.2.2. V2 is TWO storeys on a 0.35 m plinth and has no basement: §2's test would leave at
       most 1.55 m of headroom below the ground floor, and digging past it makes a cellar that cannot
       meet §4.7.4's suite glazing. Dropping the lift is also what makes the roof fit — with it the
       eave rises to 7.70 m and a legal 7:12 hip clears only 12 of 24 sampled lots; without it, 24. */
    const suiteInStoreys = !!(formNow && formNow.suitePlacement
      && formNow.suitePlacement.mode === "within_storeys");
    const lift = (hasSuite && !suiteInStoreys) ? CORE.R(2.0 - pl.base, 2) : 0;
    const H = (v) => v + lift;

    /* ── mixed-use: retail base + residential above ───────────────────────
       Guidelines 3.3. Drawn from pl.stack, which the engine already sized: a
       commercial storey filling the buildable footprint, residential storeys
       inset above it, a cornice band between them and a stepped parapet.

       This branch exists as much to STOP the townhouse vocabulary as to draw
       this one. The generic path below slices the frontage into cfg.slices
       dwellings, gives each an entrance, and — for a stacked form — adds an
       exterior walk-up to the upper units. On a mixed-use building that read as
       six townhouses with a staircase: the ground floor here is retail, and the
       dwellings above are reached from an internal lobby, which is the narrow
       glazed bay the reference puts at the far end of the storefront. */
    if (pl.stack && pl.stack.bands && pl.stack.bands.length) {
      const S = pl.stack, mf = pl.form || {}, W = pl.rect.w;
      const sf = mf.storefront || {}, cw = mf.canopy || {}, wn = mf.window || {};
      const retail = S.bands[0], res = S.bands[1] || S.bands[0];
      const baseCol = [172, 176, 182], resCol = RM_UNIT_COLORS[0];
      const glass = [64, 78, 104], mull = tone(baseCol, -0.34);
      const capCol = tone(ROOF_NEUTRAL, 0.10);

      // retail base: the full buildable footprint
      draw.box(x0, x1, y0, y1, 0, retail.z1, baseCol);
      /* cornice band between base and residential. ngs_corner_store sets this to
         zero deliberately — its upper block starts flush and a signage fascia
         does the separating instead, which is the visible difference between
         the two mixed-use types. */
      const ov = mf.corniceOversailM || 0;
      if ((mf.corniceBandM || 0) > 0)
        draw.box(x0 - ov, x1 + ov, y0 - ov, y1 + ov, retail.z1, res.z0, capCol);

      /* Zone spans are needed BEFORE the ground floor is drawn, because a form
         may scope its shopfront to one zone (the NGS shop block) rather than
         run it the whole frontage (the Map 1/2 retail base). */
      const zoneDefs = Array.isArray(mf.zones) && mf.zones.length ? mf.zones
        : [{ kind: "solid", widthFrac: 1, step: 0 }];
      const insetX0 = x0 + res.inset, insetX1 = x1 - res.inset;
      const zw0 = insetX1 - insetX0;
      let zcur = insetX0;
      const zoneSpan = zoneDefs.map((z) => {
        const a = zcur, b = zcur + zw0 * (z.widthFrac || 0);
        zcur = b;
        return { z, a, b };
      });
      const spanOf = (name) => {
        const hit = zoneSpan.find((s) => s.z.kind === name);
        return hit ? [hit.a, hit.b] : [x0, x1];
      };

      /* storefront: the reference's SIX bays, not an even split.
         Entrance bays and piers are dimensional — a door and a structural pier
         do not stretch — so they are reserved first and the display bays share
         what is left, in the reference's 3.4 : 6.0 : 6.0 : 6.0 ratio. At the
         reference's 34 m that reproduces it exactly; at §3.1.2.10's 27 m the
         display bays come back to about 2.3 / 4.0 / 4.0 / 4.0. */
      const bp = sf.basePanelM != null ? sf.basePanelM : 0.55;
      const head = Math.min(sf.headM != null ? sf.headM : 3.95, retail.z1 - 0.2);
      const em = sf.endMarginM || [1, 1];
      const piers = (sf.piersM || []).slice();
      let bays = (Array.isArray(sf.bays) && sf.bays.length ? sf.bays : [{ kind: "display", refM: 1 }])
        .map((b) => ({ ...b }));
      const minB = sf.minDisplayBayM != null ? sf.minDisplayBayM : 1.5;
      const fixedOf = () => bays.filter((b) => b.kind !== "display").reduce((n, b) => n + b.refM, 0)
        + piers.slice(0, Math.max(0, bays.length - 1)).reduce((n, p) => n + p, 0) + em[0] + em[1];
      const refOf = () => bays.filter((b) => b.kind === "display").reduce((n, b) => n + b.refM, 0);
      /* Which span the shopfront occupies. mixed_retail_base runs it the whole
         frontage; ngs_corner_store scopes it to the shop block, because the
         lobby block beside it carries the residential entrance instead. */
      const [sfA, sfB] = sf.onZone ? spanOf(sf.onZone) : [x0, x1];
      const SW = sfB - sfA;
      /* A frontage too narrow for the whole rhythm loses display bays rather
         than drawing every bay as a slot — the entrances are what the building
         cannot do without. */
      for (let guard = 0; guard < 8; guard++) {
        const avail = SW - fixedOf(), ref = refOf();
        if (ref <= 0 || avail / ref * Math.min(...bays.filter((b) => b.kind === "display")
          .map((b) => b.refM)) >= minB) break;
        const idx = bays.reduce((m, b, k) => (b.kind === "display"
          && (m < 0 || b.refM < bays[m].refM) ? k : m), -1);
        if (idx < 0 || bays.filter((b) => b.kind === "display").length <= 1) break;
        bays.splice(idx, 1);
        if (piers.length) piers.pop();
      }
      const scale = refOf() > 0 ? Math.max(0, (SW - fixedOf())) / refOf() : 0;
      let bx = sfA + em[0], retailBay = null;
      bays.forEach((b, k) => {
        const bw = b.kind === "display" ? b.refM * scale : b.refM;
        const z0b = b.toGrade ? 0 : bp;
        if (!b.toGrade) draw.box(bx, bx + bw, y0 - 0.07, y0 - 0.03, 0, bp, tone(baseCol, -0.16));
        draw.box(bx, bx + bw, y0 - 0.06, y0 - 0.02, z0b, head,
          b.kind === "entry_retail" ? tone(glass, 0.16)
            : b.kind === "entry_residential" ? tone(glass, -0.10) : glass);
        // lights within the bay, on the reference's 1.5 m module
        const lights = Math.max(2, Math.round(bw / (sf.lightModuleM || 1.5)));
        for (let m = 1; m < lights; m++) {
          const mx = bx + bw * m / lights;
          draw.box(mx - 0.05, mx + 0.05, y0 - 0.08, y0 - 0.01, z0b, head, mull);
        }
        draw.box(bx - 0.05, bx + 0.05, y0 - 0.08, y0 - 0.01, 0, head, mull);
        draw.box(bx + bw - 0.05, bx + bw + 0.05, y0 - 0.08, y0 - 0.01, 0, head, mull);
        if (b.kind === "entry_retail") retailBay = [bx, bx + bw];
        bx += bw + (k < bays.length - 1 ? (piers[k] != null ? piers[k] : 0.9) : 0);
      });
      // canopy over the retail entrance bay only, sized off the bay it shelters
      if (retailBay && cw.projectionM) {
        const ovr = cw.widthOverBayM || 0.4, cz = cw.aboveBaseM || 3.18;
        draw.box(retailBay[0] - ovr, retailBay[1] + ovr, y0 - (cw.projectionM || 1.3), y0,
          cz, cz + (cw.thicknessM || 0.25), capCol);
      }
      /* Signage fascia across the shop block. This is what separates shop from
         housing where there is no cornice band — the NGS building's version of
         the move, sized off the reference's 3.20–4.05 m band. */
      if (Array.isArray(sf.fasciaM) && sf.fasciaM.length === 2) {
        draw.box(sfA - 0.04, sfB + 0.04, y0 - 0.10, y0 - 0.01,
          sf.fasciaM[0], sf.fasciaM[1], tone(baseCol, -0.42));
        draw.box(sfA - 0.06, sfB + 0.06, y0 - 0.12, y0 - 0.01,
          sf.fasciaM[1], sf.fasciaM[1] + 0.14, capCol);
      }
      /* Residential lobby, dimensional: a door, a stair and a mailbox wall do
         not scale with the lot, so it holds its width and the shop absorbs the
         compression. */
      const lb = mf.lobby;
      if (lb && lb.onZone) {
        const [la, lbEnd] = spanOf(lb.onZone);
        const lm = lb.endMarginM || [0.4, 0.6];
        const lw = Math.min(lb.widthM || 3.4, Math.max(0.9, (lbEnd - la) - lm[0] - lm[1]));
        const lx = la + lm[0], lh = Math.min(lb.headM || 3.35, retail.z1 - 0.2);
        draw.box(lx, lx + lw, y0 - 0.06, y0 - 0.02, 0, lh, tone(glass, -0.10));
        draw.box(lx - 0.05, lx + 0.05, y0 - 0.08, y0 - 0.01, 0, lh, mull);
        draw.box(lx + lw - 0.05, lx + lw + 0.05, y0 - 0.08, y0 - 0.01, 0, lh, mull);
        draw.box(lx + lw * 0.62, lx + lw * 0.66, y0 - 0.08, y0 - 0.01, 0, lh, mull);
      }

      /* residential mass, inset — and the inset is REAL: the engine charged the
         smaller plate, so drawing the bounding box here would show floor area
         that FSR never paid for (register item 23, in reverse). */
      const ix0 = x0 + res.inset, ix1 = x1 - res.inset;
      const iy0 = y0 + res.inset, iy1 = y1 - res.inset;
      /* The body starts behind the DEEPEST zone setback, so a zone that steps
         back from the street is not filled in again from behind. Zero for
         mixed_retail_base, where no zone sets back, so that form is unchanged. */
      const maxSb = zoneDefs.reduce((m, z) => Math.max(m, z.frontSetbackM || 0), 0);
      draw.box(ix0, ix1, iy0 + maxSb, iy1, res.z0, res.z1, resCol);

      /* Zones. mixed_retail_base alternates solid blocks with recessed balcony
         bays and steps its parapet across them; ngs_corner_store has two blocks,
         a shop block and a lobby block set back 0.25 m, and one parapet height —
         its articulation is the plan break, not the roofline. Both run through
         here; a zone kind this does not know draws as a plain block. */
      const rec = mf.balconyRecessM || 1.2;
      let si = 0;
      zoneSpan.forEach(({ z, a: za, b: zb }, zi) => {
        const zw = zb - za;
        if (zw <= 0.05) return;
        if (z.kind === "balcony") {
          draw.box(za, zb, iy0, iy0 + rec, res.z0, res.z1, tone(resCol, -0.34));
          for (let s2 = 0; s2 < res.storeys; s2++) {
            const zf = res.z0 + s2 * res.fh;
            draw.box(za, zb, iy0, iy0 + rec, zf, zf + 0.15, tone(resCol, 0.10));
            draw.box(za, zb, iy0 - 0.04, iy0 + 0.04, zf + 0.15, zf + 1.05, tone(resCol, -0.46));
          }
          draw.box(za, zb, iy0 + rec - 0.1, iy0 + rec, res.z1,
            res.z1 + S.balconyParapetM, tone(resCol, 0.04));
          return;
        }
        // a block: its own front face, which a zone may set back from the street
        const sb = z.frontSetbackM || 0;
        const fy = iy0 + sb;
        draw.box(za, zb, fy, iy1, res.z0, res.z1, tone(resCol, sb > 0 ? -0.04 : 0.02));
        const ph = S.stepM[Math.min(si, S.stepM.length - 1)];
        si += 1;
        draw.box(za, zb, fy, iy1, res.z1, res.z1 + ph, tone(resCol, 0.05));
        draw.box(za - 0.05, zb + 0.05, fy - 0.05, iy1 + 0.05,
          res.z1 + ph, res.z1 + ph + 0.12, capCol);
        // corbel course, where the form puts one, on its named zone only
        const cb = mf.corbelCourse;
        if (cb && cb.onZone === z.kind) {
          const cz = res.z1 + ph - (cb.belowParapetM || 0.35);
          draw.box(za - (cb.projectionM || 0.09), zb + (cb.projectionM || 0.09),
            fy - (cb.projectionM || 0.09), iy1, cz, cz + (cb.heightM || 0.2), capCol);
        }
        /* Window count: perZone where the form composes against its blocks,
           else perSolidZone, else a sensible default. */
        const per = (Array.isArray(wn.perZone) ? wn.perZone[zi]
          : (wn.perSolidZone || [])[si - 1]) || 2;
        for (let s2 = 0; s2 < res.storeys; s2++) {
          const fz = res.z0 + s2 * res.fh + (wn.sillAboveFloorM || 0.9);
          for (let k = 0; k < per; k++)
            windowAt(draw, za + zw * (k + 0.5) / per, fz, fy, "y", resCol, -1);
        }
      });

      /* Flanks and rear. The reference runs the SAME sill and head on every
         elevation — both bands are 5.75–7.35 and 8.75–10.35, i.e. 0.90 m and
         2.50 m above each residential floor — so these match the front by
         construction. Only the rhythm differs: the front is composed against
         the solid blocks, these run a plain ~5 m module with a 2.5 m end
         margin, which reproduces the reference's 4 per flank and 6 across the
         rear. `floor` rather than `round` because the reference's rear carries
         an 8 m gap for a service core that this does not model; rounding up
         would put a window where that gap is.
         The retail base stays solid here — storefront glazing is front-only in
         the reference, all six bays on the street face. */
      const sp = wn.sideWindowSpacingM || 5, mg = wn.sideWindowMarginM || 2.5;
      const runWindows = (len, place) => {
        const n = Math.max(1, Math.floor(Math.max(0, len - 2 * mg) / sp) + 1);
        const span = len - 2 * mg;
        for (let s = 0; s < res.storeys; s++) {
          const fz = res.z0 + s * res.fh + (wn.sillAboveFloorM || 0.9);
          for (let k = 0; k < n; k++) place(mg + (n === 1 ? span / 2 : span * k / (n - 1)), fz);
        }
      };
      runWindows(iy1 - iy0, (t, z) => windowAt(draw, iy0 + t, z, ix0, "x", resCol, -1));
      runWindows(iy1 - iy0, (t, z) => windowAt(draw, iy0 + t, z, ix1, "x", resCol, 1));
      runWindows(ix1 - ix0, (t, z) => windowAt(draw, ix0 + t, z, iy1, "y", resCol, 1));

      /* Floor lines are world-space rings, not {bi,z} — mapLL does l.path.map,
         so the wrong shape takes the whole scenario down with an undefined map.
         Traced from the inset residential plate, which is the plate that exists
         at these levels. */
      const ring = CORE.rotPts(CORE.rectPts(ix0, iy0, ix1 - ix0, iy1 - iy0), th, o);
      for (let s = 1; s < res.storeys; s++)
        floor_lines.push({ path: [...ring, ring[0]].map((p) => [p[0], p[1], res.z0 + s * res.fh]),
          color: shade(resCol, 0.55) });
      return;
    }

    /* ── §3.6 stepped wings ──────────────────────────────────────────────
       Three gabled wings across the frontage, ridges running FRONT-TO-BACK so
       the gable ends address the street, stepping down with the tallest
       projecting and a porch filling the recess. Proportions come from
       reg.massingForm; every dimension is taken from the placed rectangle the
       solver already sized against the §3.6 caps. */
    if (pl.wings && pl.wings.length) {
      const riseBase = Math.max(0.8, pl.top - pl.wall);
      const hCap = reg.hFront || pl.top;
      const mf = pl.form || {};
      const entryFrac = mf.entryAtFrac != null ? mf.entryAtFrac : 0.5;
      const roofCol = tone(ROOF_NEUTRAL, -0.05);
      // ONE colour for the whole house: the wings are parts of a single
      // dwelling, not separate units. Separation reads from the recess, the
      // stepped ridges and the floor lines instead.
      const houseCol = RM_UNIT_COLORS[0];
      const drop = mf.windowDropM != null ? mf.windowDropM : 0;
      let firstRecess = null;
      pl.wings.forEach((w, wi) => {
        const wxa = x0 + w.x0, wxb = wxa + w.w;
        const wyF = y0 + w.dy, wyR = y1;
        const wall = CORE.R(pl.base + w.storeys * pl.fh, 2);
        const ridge = CORE.R(Math.min(hCap, wall + riseBase * w.ridgeFrac), 2);
        draw.box(wxa, wxb, wyF, wyR, 0, pl.base, RM_PLINTH);
        draw.box(wxa, wxb, wyF, wyR, pl.base, wall, tone(houseCol, 0.02));
        gableRidgeY(draw, wxa - 0.14, wxb + 0.14, wyF - 0.14, wyR + 0.14, wall, ridge, roofCol);
        for (let s = 0; s < w.storeys; s++) {
          const wz = pl.base + s * pl.fh + pl.fh * 0.55 - drop;
          if (w.w >= 2.2) {
            rmWindowAt(draw, (wxa + wxb) / 2 - w.w * 0.22, wz, wyF - 0.02, "y", houseCol, -1, false);
            rmWindowAt(draw, (wxa + wxb) / 2 + w.w * 0.22, wz, wyF - 0.02, "y", houseCol, -1, false);
          } else rmWindowAt(draw, (wxa + wxb) / 2, wz, wyF - 0.02, "y", houseCol, -1, false);
        }
        // Side elevations. The wings run 14–19 m back on deeper lots, so an
        // unbroken flank was the most conspicuous thing left in the form. Only
        // the OUTER faces are exposed; spacing derives from the wing's own
        // length so a short wing is not crowded and a long one not sparse.
        const isFirst = wi === 0, isLast = wi === pl.wings.length - 1;
        if ((isFirst || isLast) && w.d > 2.6) {
          const spacing = mf.sideWindowSpacingM != null ? mf.sideWindowSpacingM : 6.0;
          const maxN = mf.sideWindowMaxPerStorey != null ? mf.sideWindowMaxPerStorey : 3;
          const n = Math.max(1, Math.min(maxN, Math.round(w.d / spacing)));
          const inset = 0.9, span = Math.max(0.1, w.d - inset * 2);
          for (let s = 0; s < w.storeys; s++) {
            const wz = pl.base + s * pl.fh + pl.fh * 0.55 - drop;
            for (let k = 0; k < n; k++) {
              const yp = wyF + inset + span * ((k + 0.5) / n);
              if (isFirst) rmWindowAt(draw, yp, wz, wxa, "x", houseCol, -1, false);
              if (isLast) rmWindowAt(draw, yp, wz, wxb, "x", houseCol, 1, false);
            }
          }
        }
        if (w.dy > 0.05 && firstRecess === null) firstRecess = { wxa, wyF };
      });
      // Porch across the recess, entrance at the reference's off-centre
      // position. Drawn but NOT added to site coverage — recorded in the pack.
      if (firstRecess) {
        const px0 = firstRecess.wxa, px1 = x1, py = firstRecess.wyF;
        draw.box(px0, px1, py, y0 - 0.35, pl.base - 0.12, pl.base, STOOP_COL);
        const cz = pl.base + ((mf.porch && mf.porch.canopyAboveBaseM != null)
          ? mf.porch.canopyAboveBaseM : 2.3);
        draw.box(px0, px1, py, y0 - 0.35, cz, cz + 0.18, roofCol);
        for (const cx of [px0 + 0.35, (px0 + px1) / 2, px1 - 0.35])
          draw.box(cx - 0.11, cx + 0.11, y0 - 0.12, y0 - 0.34, pl.base, cz, TRIM_COL);
        for (let i = 0; i < 3; i++)
          draw.box(px0 + 0.6, px0 + 2.4, y0 - 0.35 - (0.7 - i * 0.23),
            y0 - 0.35 - (0.47 - i * 0.23), 0, pl.base * (i + 1) / 3, STOOP_COL);
        doorAt(draw, x0 + pl.rect.w * entryFrac, pl.base, py - 0.02, houseCol, -1);
      }
      const wingRing = CORE.rotPts(CORE.rectPts(x0, y0, pl.rect.w, pl.rect.d), th, o);
      for (let f = 1; f < pl.fullSt; f++)
        floor_lines.push({ path: [...wingRing, wingRing[0]].map((p) => [p[0], p[1], pl.base + f * pl.fh]),
          color: shade(houseCol, 0.55) });
      return;
    }

    const cols = pl.role === "rear" ? RM_REAR_COLORS : RM_UNIT_COLORS;
    // When the rear building gets its lane composition (garage left, window
    // beside it, two above), the generic centred rear windows stand down or the
    // wall ends up with five openings fighting.
    const rearGarageCfg = pl.role === "rear" ? reg.rearGarage : null;
    const laneComposed = !!(rearGarageCfg
      && (!rearGarageCfg.requiresLane || ctx.hasRearLane === true));
    const slices = pl.role === "front" ? pl.cfg.slices : (pl.cfg.units || pl.cfg.slices || 1);
    const wu = pl.rect.w / slices;
    const stF = pl.fullSt, stk = pl.role !== "rear" && pl.cfg.stacked && stF > 1;
    const mfm = formNow;
    let uc = 0; const unitList = [];
    // When lifted, the 2.0 m basement is drawn per unit below instead, so the
    // space reads as belonging to the dwellings rather than as a grey block.
    if (!lift) draw.box(x0, x1, y0, y1, 0, pl.base, RM_PLINTH);
    for (let s = 0; s < slices; s++) {
      const xa = x0 + s * wu, xb = xa + wu;
      (stk ? [[0, 1], [1, stF]] : [[0, stF]]).forEach((bd) => {
        const col = cols[uc % cols.length];
        unitList.push({ col, bd, xa, xb });
        draw.box(xa, xb, y0, y1, H(pl.base + bd[0] * pl.fh), H(pl.base + bd[1] * pl.fh), col);
        for (let f = bd[0]; f < bd[1]; f++) {
          const wz = H(pl.base + f * pl.fh + 0.8), cx = (xa + xb) / 2;
          /* The reference's front elevation has ONE organising rule: every
             window aligns vertically over a door. Wide lights at the suite-door
             fractions, a narrow pair at the principal-door fractions. Positions
             are PROPORTIONAL; opening sizes are DIMENSIONAL, clamped to the
             unit's own width. */
          /* V2 (`Duplex Reference (V2).3dm`) organises the street elevation on TWO axes, and the
             renderer now takes them from `massingForm.elevation` rather than reusing the door
             fractions: OUTER carries a wide ground-floor light with the balcony French door directly
             above it, INNER carries the front door with a narrow light above. The previous rule —
             ground floor carries the door alone, no window — was the OLD reference's and is
             superseded; it is why the ground storey read blank. Sizes are dimensional and clamped to
             the unit width so a narrow lot cannot overlap two openings. */
          const elev = mfm && mfm.elevation;
          if (elev && elev.axes && slices === 2) {
            /* `side` is the SLICE INDEX, not a coordinate test. Comparing `xa < (x0+x1)/2` looks
               equivalent but is not: for the second slice `xa` is computed as x0 + s*(w/slices)
               while the midpoint is (x0+x1)/2, and the two land one ULP apart. On a corner parcel
               the comparison fell the wrong way, both slices resolved to side 0, and the right
               unit's openings (outer 0.863, innerUpper 0.601) were never drawn at all — the left
               unit's were simply drawn twice, in the same place. */
            const bw = x1 - x0, side = s, uw = xb - xa;
            const storey = f + 1;
            (elev.openings || []).forEach((op) => {
              if (op.storey !== storey) return;
              if (op.kind === "door") return;            // the entrance is drawn by the entry block
              const ax = (elev.axes[op.axis] || [])[side];
              if (ax == null) return;
              /* Sill and height are fractions of THIS engine's storey height, not the reference's
                 absolute metres — V2 is drawn at 3.10 m floor-to-floor and this builds 2.85 m, so
                 carrying the absolutes across ran the openings into the ceiling and put the top-floor
                 windows through the roof. Width stays dimensional, clamped to the unit. */
              /* rmWindowAt takes z as the SILL and draws upward to z + height — NOT as the centre.
                 Passing sill + height/2 lifted every opening by half its own height, which is why the
                 tall French door read worse than the short window. */
              const ow = Math.min(op.wM, uw * 0.62), oh = (op.heightFrac || 0) * pl.fh;
              const zAt = H(pl.base + f * pl.fh + (op.sillFrac || 0) * pl.fh);
              /* The OUTER axis falls inside the end bay, which is a 0.5 m projection drawn after this
                 loop — so an opening left on the wall plane is buried behind it. In V2 these openings
                 are ON the bay face. Push them out by the bay depth so they read. */
              const pr2 = (mfm && mfm.proportional) || {}, dm2 = (mfm && mfm.dimensional) || {};
              const bayHalf = bw * (pr2.endBayWidthFrac || 0);
              const onBay = bayHalf > 0.6 && (bw * ax < bayHalf || bw * ax > bw - bayHalf);
              const plane = y0 - (onBay ? (dm2.endBayDepthM || 0) : 0) - 0.02;
              rmWindowAt(draw, x0 + bw * ax, zAt, plane, "y", col, -1, trim, ow, oh);
            });
          } else if (f !== 0) rmWindowAt(draw, cx, wz, y0 - 0.02, "y", col, -1, trim);
          if (!laneComposed) rmWindowAt(draw, cx, wz, y1, "y", col, 1, trim);
        }
        uc++;
      });
    }
    for (let f = 0; f < stF; f++) {
      const wz = H(pl.base + f * pl.fh + 0.8);
      rmWindowAt(draw, (y0 + y1) / 2, wz, x0, "x",
        stk && f > 0 ? unitList[1].col : unitList[0].col, -1, trim);
      rmWindowAt(draw, (y0 + y1) / 2, wz, x1, "x",
        stk && f > 0 ? unitList[unitList.length - 1].col
          : unitList[unitList.length - (stk ? 2 : 1)].col, 1, trim);
    }
    /* A STACKED form's partial top storey is a SEPARATE DWELLING — a triplex is
       3 principal dwelling units in one building (Z&D §2) and the third lives on
       that partial storey. A non-stacked form's partial storey belongs to the
       unit beneath it, so only the stacked case gets its own unit entry. */
    const p3Unit = (stk && pl.p3)
      ? { col: cols[uc % cols.length], bd: [stF, stF + 1], xa: x0, xb: x1, p3: true } : null;
    if (p3Unit) { unitList.push(p3Unit); uc++; }
    const topCol = unitList[unitList.length - 1].col;
    const topColFor = (xa) => {
      if (p3Unit) return p3Unit.col;
      const u = unitList.filter((v) => Math.abs(v.xa - xa) < 1e-6 && v.bd[1] === stF)[0];
      return u ? u.col : topCol;
    };
    /* The partial top storey (§3.1.2.12 townhouse 60%, §3.2.2.12 rowhouse 50%
       and the 50% equivalents in §3.3–§3.6) is drawn PER UNIT rather than as one
       block spanning the terrace: each dwelling builds its own, so it carries
       that unit's colour, seam and window. The ratio the check measures is
       unchanged. */
    let yr0 = y0;
    if (pl.p3) {
      yr0 = y1 - pl.p3.d;
      const wz3 = H(pl.wall + 0.75);
      for (let s = 0; s < slices; s++) {
        const xa = x0 + s * wu, xb = xa + wu, uCol = topColFor(xa), cx = (xa + xb) / 2;
        draw.box(xa, xb, yr0, y1, H(pl.wall), H(pl.capY), tone(uCol, 0.04));
        rmWindowAt(draw, cx, wz3, yr0 - 0.02, "y", uCol, -1, trim);
        if (!laneComposed) rmWindowAt(draw, cx, wz3, y1, "y", uCol, 1, trim);
      }
      draw.box(x0 + 0.06, x1 - 0.06, y0 + 0.06, yr0 - 0.02,
        H(pl.wall - 0.03), H(pl.wall + 0.05), DECK);
    }
    /* FORM: the reference's corner boards run the full wall height and its belt
       courses wrap the building at the water table, each floor line and the
       eave. Drawn after the volumes and before the roof so the bands sit proud
       of the wall faces. Where the principal floor is lifted the boards run down
       over the garden level too, as they do on the reference. */
    if (trim) {
      const fhS = (pl.wall - pl.base) / Math.max(1, pl.fullSt);
      const zBot = lift ? 0 : pl.base;
      cornerBoards(draw, x0, x1, y0, y1, zBot, H(pl.capY), 0.14, TRIM_COL);
      beltCourse(draw, x0, x1, y0, y1, H(pl.base + 0.10), 0.24, 0.05, TRIM_COL);
      for (let s = 1; s < pl.fullSt; s++)
        beltCourse(draw, x0, x1, y0, y1, H(pl.base + s * fhS - 0.12), 0.24, 0.05, TRIM_COL);
      beltCourse(draw, x0, x1, y0, y1, H(pl.capY - 0.26), 0.26, 0.07, TRIM_COL);
    }
    /* §4.7.2(d): a duplex roof must be hip or gable at 7:12–12:12. Rendered to
       8:12 — a GABLE with the ridge running front-to-back over the party wall so
       the gable end addresses the street, measured off the reference's roof face
       normals. The run to the ridge is therefore half the building WIDTH. The
       rise is capped so the ridge stays under the height limit, taken against
       the LIFTED wall; height legality wins and the slope consequence is
       reported on the §4.7.2(d) check row. */
    let rise = Math.max(1.0, pl.top - pl.capY), roofKind = pl.roof;
    const rf = tone(ROOF_NEUTRAL, -0.05);
    if (trim && pl.role !== "rear") {
      const run = pl.rect.w / 2 + 0.16, hLim = reg.hFront || pl.top;
      rise = CORE.R(Math.min((8 / 12) * run,
        Math.max(1.4, hLim - (pl.capY + lift) - 0.15)), 2);
      roofKind = "gableY";
    }
    const roofFrontY = pl.p3 ? yr0 - 0.12 : y0 - 0.16;
    if (roofKind === "gableY") {
      gableRidgeY(draw, x0 - 0.16, x1 + 0.16, roofFrontY, y1 + 0.16,
        H(pl.capY), H(pl.capY + rise), rf);
    } else if (roofKind === "gable") {
      for (let s = 0; s < slices; s++) {
        const xa = x0 + s * wu, xb = xa + wu;
        const topU = unitList.filter((u) => Math.abs(u.xa - xa) < 1e-6 && u.bd[1] === stF)[0];
        gableSeg(draw, xa - 0.16, xb + 0.16, roofFrontY, y1 + 0.16,
          H(pl.capY), H(pl.capY + rise),
          tone(pl.p3 ? topColFor(xa) : (topU ? topU.col : ROOF_NEUTRAL), -0.14));
      }
    } else if (roofKind === "hip") {
      hipRoof(draw, x0 - 0.16, x1 + 0.16, roofFrontY, y1 + 0.16,
        H(pl.capY), H(pl.capY + rise), rf);
    } else {
      draw.box(x0 + 0.08, x1 - 0.08, yr0 + 0.08, y1 - 0.08,
        H(pl.capY - 0.03), H(pl.capY + 0.03), DECK);
      draw.box(x0, x1, yr0, yr0 + 0.12, H(pl.capY), H(pl.capY + 0.35), [140, 132, 116]);
      draw.box(x0, x1, y1 - 0.12, y1, H(pl.capY), H(pl.capY + 0.35), [140, 132, 116]);
      draw.box(x0, x0 + 0.12, yr0, y1, H(pl.capY), H(pl.capY + 0.35), [140, 132, 116]);
      draw.box(x1 - 0.12, x1, yr0, y1, H(pl.capY), H(pl.capY + 0.35), [140, 132, 116]);
      draw.box(x0 + 0.4, Math.min(x0 + 2.0, x1 - 0.2), y1 - 1.8, y1 - 0.4,
        H(pl.capY), H(pl.capY + 1.15), [180, 172, 152]);
    }
    /* §4.7.2(b): on a corner site one main entrance must face the front street
       and one the flanking street, for a duplex on one principal building. The
       flanking edge is the site's +x side, so the last ground-floor unit turns
       to face it. */
    const groundUnits = unitList.filter((u) => u.bd[0] === 0);
    const flankUnit = (trim && ctx.cornerSite && pl.role !== "rear" && groundUnits.length > 1)
      ? groundUnits[groundUnits.length - 1] : null;
    unitList.forEach((u) => {
      if (u.bd[0] !== 0) return;
      const dx = (u.xa + u.xb) / 2;
      if (u === flankUnit) {
        /* §4.7.2(b): on a corner site one main entrance faces the front street and one the flanking
           street, so THIS unit's entry moves in full — door, portico and steps — to the flanking
           elevation, set toward the front (§4.7.1 wants it visible from the street). The other unit
           keeps its front entry. Where this door stood, the front elevation takes a large window on
           the same axis so the composition keeps its rhythm instead of going blank. */
        const prF = (mfm && mfm.proportional) || {}, dmF = (mfm && mfm.dimensional) || {};
        const flk = (mfm && mfm.flanking) || {};
        const rrF = (mfm && mfm.roofRule) || {}, msF = rrF.minSlope || [7, 12];
        const pitF = msF[0] / msF[1];
        const depth = Math.abs(y1 - y0);
        const yEnt = y0 + depth * (flk.entryFromFrontFrac || 0.28);
        /* §4.7.2(c) wants 1.8 m of covered DEPTH, but the flanking side has only §3.4.2.4's 1.2 m
           side yard to give — there is no widened flanking yard for a §3.4 duplex (§3.1.2.13's 2.4 m
           belongs to §3.1 townhouses and is conditional on their front doors facing the flanking
           street). Projecting the full 1.8 m put the porch 0.6 m over the lot line. So the porch is
           SPLIT: it projects only as far as the side yard allows, less a margin, and takes the rest
           of its depth as a recess into the body. Total covered depth still meets (c), with nothing
           outside the parcel. */
        const pDepReq = dmF.porchDepthM || 1.8, pSofF = dmF.porchSoffitAboveDeckM || 2.63;
        const sideYard = (reg.sb && reg.sb.side_flanking != null) ? reg.sb.side_flanking : 1.2;
        const pDepF = Math.max(0.3, Math.min(pDepReq, sideYard - 0.2));
        const pRec = Math.max(0, pDepReq - pDepF);
        const pw2 = Math.max(1.8, Math.min(dmF.porticoWidthM || 3.21, depth * 0.5));
        const deckF = H(pl.base), soffF = H(pl.base + pSofF);
        const plinthF = dmF.plinthM || 0.35, gradeF = deckF - plinthF;
        const ya = yEnt - pw2 / 2, yb = yEnt + pw2 / 2, xF = x1 + pDepF;
        const xR = x1 - pRec;                     // recessed face: the door sits back inside the body
        doorAtX(draw, yEnt, deckF, xR, u.col, 1);
        /* The recess itself — a notch in the flanking wall, so the covered depth is real. */
        if (pRec > 0.05) draw.box(xR, x1, ya, yb, deckF, soffF, tone(u.col, -0.26));
        // porch deck, columns, entablature and pediment — the front portico, turned 90°
        draw.box(xR, xF + 0.10, ya - 0.10, yb + 0.10, deckF - 0.06, deckF, STOOP_COL);
        for (const [ca, cb] of [[ya + 0.06, ya + 0.44], [yb - 0.44, yb - 0.06]])
          draw.box(xF - 0.42, xF - 0.04, ca, cb, deckF, soffF, STOOP_COL);
        draw.box(xR, xF + 0.06, ya - 0.06, yb + 0.06, soffF, soffF + 0.45, tone(ROOF_NEUTRAL, 0.04));
        const zBF = soffF + 0.45, riseF = pitF * (pw2 / 2), zTF = zBF + riseF;
        const roofColF = tone(ROOF_NEUTRAL, -0.05);
        draw.face([[xF, ya, zBF], [xF, yb, zBF], [xF, yEnt, zTF]], tone(ROOF_NEUTRAL, 0.10));
        draw.face([[xR, yb, zBF], [xR, ya, zBF], [xR, yEnt, zTF]], tone(ROOF_NEUTRAL, -0.14));
        draw.face([[xF, ya, zBF], [xF, yEnt, zTF], [xR, yEnt, zTF], [xR, ya, zBF]], roofColF);
        draw.face([[xF, yEnt, zTF], [xF, yb, zBF], [xR, yb, zBF], [xR, yEnt, zTF]], roofColF);
        // steps down to grade, off the flanking elevation
        const treadsF = 3, riserF = plinthF / treadsF, runF = 0.30;
        for (let s = 0; s < treadsF; s++)
          draw.box(xF + 0.10 + s * runF, xF + 0.10 + (s + 1) * runF, ya + 0.28, yb - 0.28,
            gradeF, deckF - s * riserF, tone(STOOP_COL, s % 2 ? -0.04 : 0.02));
        /* The front elevation keeps an opening on this unit's door axis — a large window, taken from
           the storey-1 outer opening's own proportions rather than invented. */
        const rep = flk.replacementWindowFrom || { storey: 1, axis: "outer" };
        const src = ((mfm && mfm.elevation && mfm.elevation.openings) || [])
          .find((o) => o.storey === rep.storey && o.axis === rep.axis);
        /* `gi` is declared further down for the non-flanking path, so it is in the temporal dead
           zone here — take the index locally. */
        const gidx = groundUnits.indexOf(u);
        const dfr = (prF.principalDoorFracs || [0.381, 0.619])[gidx];
        if (src && dfr != null) {
          const ow2 = Math.min(src.wM, (u.xb - u.xa) * 0.62), oh2 = (src.heightFrac || 0) * pl.fh;
          rmWindowAt(draw, x0 + (x1 - x0) * dfr, H(pl.base + (src.sillFrac || 0) * pl.fh),
            y0 - 0.02, "y", u.col, -1, trim, ow2, oh2);
        }
        return;
      }
      /* ── §4.7.2 duplex front elevation, from `Duplex Reference (V2).3dm` ──────────────────────
         This block OWNS the front elevation and takes every position from `massingForm`. The
         previous reference's vocabulary — a shared canopy over both doors, a generic stoop, windows
         at each unit's own centre — is deliberately NOT mixed in: running both at once put a window
         and a door on the same axis, which is the collision that showed up in review. Doors sit on
         the plinth and are reached by steps; V2 never puts a front door at grade. */
      const pfr = (mfm && mfm.proportional && mfm.proportional.principalDoorFracs) || null;
      const gi = groundUnits.indexOf(u);
      const dEnt = (pfr && gi >= 0 && gi < pfr.length && groundUnits.length === pfr.length)
        ? x0 + (x1 - x0) * pfr[gi] : dx;
      doorAt(draw, dEnt, H(pl.base), y0 - 0.02, u.col, -1);
      if (trim && gi === 0) {
        const pr = (mfm && mfm.proportional) || {}, dm = (mfm && mfm.dimensional) || {};
        const W = x1 - x0;
        const pDep = dm.porchDepthM || 1.8, pSof = dm.porchSoffitAboveDeckM || 2.63;
        /* V2 replaces the single shared canopy with a PORTICO PER DOOR: columns carrying an
           entablature and a pediment at the main roof's own pitch. The porch sits in the setback the
           solver held the body back by (regime `frontPorch`), so it occupies the required front yard
           rather than projecting past it. §4.7.2(c)'s 1.8 m is the depth floor. */
        const rr = (mfm && mfm.roofRule) || {}, ms = rr.minSlope || [7, 12], pit = ms[0] / ms[1];
        /* Portico width is DIMENSIONAL, not a share of the frontage. A covered entry is sized by the
           body and by §4.7.2(c)'s 1.8 m floor; scaling it with the lot gave a 5 m canopy per door on a
           20 m frontage. Measured 3.21 m on the reference. The only clamp is the door spacing, so the
           two porticos cannot collide on a narrow lot — the doors themselves are proportional, so on a
           wide lot the pair simply separates instead of growing. */
        const fr = pr.principalDoorFracs || [0.381, 0.619];
        const spacing = W * Math.abs((fr[1] != null ? fr[1] : 0.619) - fr[0]);
        const pwid = Math.max(1.8, Math.min(dm.porticoWidthM || 3.21, spacing - 0.04));
        const deck = H(pl.base), soff = H(pl.base + pSof);
        /* V2 stands the whole building on a PLINTH and reaches the doors by steps — the front door is
           never at grade. The plinth oversails the wall slightly and the porch platform steps down from
           it to the path. Plinth height is dimensional. */
        const plinth = dm.plinthM || 0.35, gradeZ = deck - plinth;
        draw.box(x0 - 0.14, x1 + 0.14, y0 - 0.14, y1 + 0.14, gradeZ, deck, tone(STOOP_COL, -0.10));
        /* On a corner site the flanking unit's entry — and therefore its portico and steps — has
           already been drawn on the flanking elevation, so it must not also appear here. */
        const flankIdx = flankUnit ? groundUnits.indexOf(flankUnit) : -1;
        fr.forEach((f, fi) => {
          if (fi === flankIdx) return;
          const c = x0 + W * f, a = c - pwid / 2, b = c + pwid / 2;
          draw.box(a - 0.10, b + 0.10, y0 - pDep - 0.10, y0, deck - 0.06, deck, STOOP_COL);
          /* A proper flight down to grade in front of each portico: each tread is a full box from
             grade up to its own nosing, so the run reads as steps from any angle rather than as one
             sloping lip. Tread depth and riser are dimensional. */
          const treads = 3, riser = plinth / treads, run = 0.30;
          const sa = a + 0.28, sb = b - 0.28, yToe = y0 - pDep - 0.10;
          for (let s = 0; s < treads; s++)
            draw.box(sa, sb, yToe - (s + 1) * run, yToe - s * run,
              gradeZ, deck - s * riser, tone(STOOP_COL, s % 2 ? -0.04 : 0.02));
          for (const [ca, cb] of [[a + 0.06, a + 0.44], [b - 0.44, b - 0.06]])
            draw.box(ca, cb, y0 - pDep + 0.04, y0 - pDep + 0.42, deck, soff, STOOP_COL);
          draw.box(a - 0.06, b + 0.06, y0 - pDep - 0.06, y0, soff, soff + 0.45, tone(ROOF_NEUTRAL, 0.04));
          /* Pediment: a real gable whose TRIANGLE addresses the street, ridge running front-to-back at
             the main roof's pitch. Built from faces, not stacked boxes — an earlier revision stepped
             five boxes up the slope and the result read as a flight of stairs sitting on the porch. */
          const zB = soff + 0.45, rise = pit * (pwid / 2);
          const yF = y0 - pDep, yR = y0, zT = zB + rise, roofCol = tone(ROOF_NEUTRAL, -0.05);
          draw.face([[a, yF, zB], [b, yF, zB], [c, yF, zT]], tone(ROOF_NEUTRAL, 0.10));   // street tympanum
          draw.face([[b, yR, zB], [a, yR, zB], [c, yR, zT]], tone(ROOF_NEUTRAL, -0.14));  // rear face
          draw.face([[a, yF, zB], [c, yF, zT], [c, yR, zT], [a, yR, zB]], roofCol);       // left slope
          draw.face([[c, yF, zT], [b, yF, zB], [b, yR, zB], [c, yR, zT]], roofCol);       // right slope
        });
        /* End bays: a 0.5 m plane break at each end of the frontage, full wall height. */
        const bayW = W * (pr.endBayWidthFrac || 0), bayD = dm.endBayDepthM || 0;
        /* Each end bay is part of the unit behind it, so it takes THAT unit's colour — the left bay
           the left unit's, the right bay the right unit's. The unit colour lives on `u.col` here
           (`u.color` is undefined and silently fell back to the palette's first entry, which painted
           both bays the same and detached them from their units). */
        if (bayW > 0.6 && bayD > 0)
          [[x0, x0 + bayW, 0], [x1 - bayW, x1, groundUnits.length - 1]].forEach(([a, b, ui]) => {
            const gu = groundUnits[ui] || u;
            draw.box(a, b, y0 - bayD, y0, H(pl.base), H(pl.wall),
              tone(gu.col || u.col || RM_UNIT_COLORS[0], 0.10));
          });
        /* Balconies on the OUTER axis, directly under the French doors the window loop draws there. */
        const balW = W * (pr.balconyWidthFrac || 0), balD = dm.balconyDepthM || 0;
        const cf = (pr.balconyCentreFracs) || [];
        if (balW > 0.8 && balD > 0 && pl.fullSt > 1) {
          const zB = H(pl.base + pl.fh), slab = dm.balconySlabM || 0.16, rh = dm.railHeightM || 1.06;
          cf.forEach((f) => {
            const c = x0 + W * f, a = c - balW / 2, b = c + balW / 2;
            draw.box(a, b, y0 - balD, y0, zB, zB + slab, STOOP_COL);
            for (const rz of [zB + slab + rh - 0.05, zB + slab + rh * 0.55])
              draw.box(a, b, y0 - balD, y0 - balD + 0.06, rz, rz + 0.05, RAIL_COL);
            for (const [ra, rb] of [[a, a + 0.06], [b - 0.06, b]])
              draw.box(ra, rb, y0 - balD, y0, zB + slab, zB + slab + rh, RAIL_COL);
          });
        }
      }
      /* SUPERSEDED by V2: the previous reference carried the door alone on the ground floor with no
         window, so this port drew none. V2 puts a wide light on the OUTER axis at ground level with
         the balcony French door directly above it, and the window loop above draws both from
         `massingForm.elevation`. Nothing is drawn here. */
      /* Z&D §2: a secondary suite is "a smaller dwelling unit within a larger …
         Duplex, which must have separate external access". It sits AT GRADE
         within the raised basement while the principal entrance is lifted to
         2.0 m and reached by an external stair — §4.7.1 expressly allows a main
         entrance "connected to grade by stairs or a ramp".
         The suite is drawn to a regulated area: Z&D §11.3.1.2(a) sets 37 m² as
         the minimum floor area of a dwelling unit and §2 requires the suite to
         be smaller than its principal unit, so 37 m² is the drawn footprint,
         clamped to the depth available. */
      if (hasSuite && suiteInStoreys) {
        /* V2 has no garden level, so there is nothing to draw below the ground floor. The suite sits
           WITHIN the two storeys and takes its Z&D §2 "separate external access" from a door on the
           unit's OUTER side elevation, set toward the rear. It need not face a street: §4.7.1's
           street-facing "main entrance" exists to serve §4.7.2(a), which governs PRINCIPAL dwelling
           units, and a secondary suite is not one. Keeping it off the front also leaves V2's
           composed pair of porticos intact, which the old flank doors at 0.182/0.818 did not. */
        const sp = (mfm && mfm.suitePlacement) || {};
        const bc2 = (x0 + x1) / 2, outer = dx < bc2 ? x0 : x1, sdir = dx < bc2 ? -1 : 1;
        const yDoor = y0 + Math.abs(y1 - y0) * (sp.sideDoorFromFrontFrac || 0.62);
        doorAtX(draw, yDoor, H(pl.base), outer, u.col, sdir);
        if (typeof stoopX === "function") stoopX(draw, yDoor, pl.base, outer, sdir);
        /* A light beside the door so the suite reads as habitable — §4.7.4 requires real glazing
           (10% in kitchen/living/dining, 5% elsewhere), which a side elevation can give it. */
        rmWindowAt(draw, yDoor - 1.7, H(pl.base + 0.9), outer, "x", u.col, sdir, trim, 1.2, 1.1);
      } else if (hasSuite) {
        const sliceW = u.xb - u.xa, bc = (x0 + x1) / 2, dir = dx < bc ? -1 : 1;
        draw.box(u.xa, u.xb, y0, y1, 0, H(pl.base), tone(u.col, -0.30));
        const ws = Math.max(1.8, Math.min(2.8, sliceW / 2 - 0.5));
        const dAvail = Math.abs(y1 - y0) - 0.4, ds = Math.min(37 / ws, dAvail);
        const sa = dir < 0 ? u.xa + 0.12 : u.xb - 0.12 - ws;
        draw.box(sa, sa + ws, y0 - 0.08, y0 + ds, 0.05, H(pl.base) - 0.05, tone(u.col, 0.18));
        /* FORM: the reference puts the suite doors right out at the FLANKS of
           the elevation, so the suites read as separate addresses either side of
           the shared principal porch. Proportional again. */
        const sfr = (mfm && mfm.proportional && mfm.proportional.suiteDoorFracs) || null;
        const sEnt = (sfr && gi >= 0 && gi < sfr.length && groundUnits.length === sfr.length)
          ? x0 + (x1 - x0) * sfr[gi] : sa + ws / 2;
        draw.box(sEnt - 0.37, sEnt + 0.37, y0 - 0.11, y0 - 0.05, 0.02, 1.92, tone(u.col, -0.42));
        const lp = (mfm && mfm.dimensional && mfm.dimensional.suiteLandingM) || [1.8, 1.05];
        draw.box(sEnt - lp[0] / 2, sEnt + lp[0] / 2, y0 - 0.11 - lp[1], y0 - 0.11,
          0, 0.12, STOOP_COL);
        extStair(draw, dEnt, y0, -1, 0.02, H(pl.base), u.col);
      }
    });
    /* Stacked forms stand whole dwellings on upper levels. Z&D §2 does not
       require a triplex's units each to have an exterior entrance, but drawing
       three stacked dwellings reachable only through one ground-floor door reads
       as incoherent. Give the upper units the ordinary walk-up arrangement. */
    /* NOT for a duplex with a secondary suite. Its seed carries stacked:true from
       when the suite was drawn as the UPPER band; the suite now sits at grade in
       the garden level with its own door there, and the principal entrance has
       its own stair. Running this block as well produced a second walk-up in
       front of the facade — the older arrangement drawn over the newer one. */
    if (stk && !hasSuite) {
      const ups = unitList.filter((u) => u.bd[0] !== 0);
      if (ups.length) {
        const zL = H(pl.base + pl.fh), xR = x1 - 1.05;
        /* The stair foot takes the lift too. The workbench raises the WHOLE
           building group (`g.position.y = lift`), so its local 0 is already the
           lifted datum; baking the lift per-coordinate here, this has to be H(0)
           and not 0. Left as 0 the run is derived from a 4.85 m rise instead of
           3.45 m, and max(1.6, rise * 1.35) pushed the stair 6.55 m out from the
           facade instead of 4.66 m — which is what read as a second, wrong
           structure in front of the duplex with secondary suite. */
        extStair(draw, xR, y0, -1, H(0), zL, ups[0].col);
        ups.forEach((u, k) => {
          const dxu = xR - k * 1.45;
          if (dxu - 0.9 <= x0) return;
          if (k) draw.box(dxu - 0.85, dxu + 0.85, y0 - 0.6, y0 + 0.05, zL - 0.16, zL, [198, 192, 178]);
          doorAt(draw, dxu, zL, y0 - 0.02, u.col, -1);
        });
      }
    }
    /* Garage on the lane elevation of the rear principal building. Drawn only
       where the rulepack asks for it AND the parcel declares a developed rear
       lane — without a lane there is no rear vehicle access and the door would
       be fiction. §2.2.18 sends accessory parking to §2.2.16(b). Stall counts
       and dimensions are the Parking By-law's, so nothing here is a
       parking-provision claim. */
    if (laneComposed) {
      const rg = rearGarageCfg;
      const gw = Math.min(rg.widthM || 3.0, pl.rect.w - 1.2);
      const gh = Math.min(rg.heightM || 2.3, pl.wall - pl.base - 0.2);
      if (gw > 1.2 && gh > 1.2) {
        // Door sits to the LEFT of the lane wall, not centred — it leaves the
        // rest of the elevation for habitable rooms.
        const gcx = x0 + 0.7 + gw / 2, gz = H(pl.base);
        draw.box(gcx - gw / 2 - 0.12, gcx + gw / 2 + 0.12, y1 - 0.03, y1 + 0.03,
          gz - 0.06, gz + gh + 0.12, tone(cols[0], -0.30));
        draw.box(gcx - gw / 2, gcx + gw / 2, y1 + 0.02, y1 + 0.06, gz, gz + gh,
          tone(cols[0], -0.16));
        for (let k = 1; k < 4; k++)
          draw.box(gcx - gw / 2, gcx + gw / 2, y1 + 0.06, y1 + 0.08,
            gz + gh * k / 4 - 0.02, gz + gh * k / 4 + 0.02, tone(cols[0], -0.34));
        const rightOfDoor = gcx + gw / 2 + 1.05;
        if (rightOfDoor + 0.5 < x1 - 0.3)
          rmWindowAt(draw, rightOfDoor, gz + 0.55, y1, "y", cols[0], 1, false);
        const upperZ = pl.p3 ? H(pl.wall + 0.6)
          : (pl.fullSt > 1 ? H(pl.base + pl.fh + 0.6) : null);
        if (upperZ != null && upperZ + 1.35 < H(pl.p3 ? pl.capY : pl.wall) + 0.05) {
          rmWindowAt(draw, x0 + pl.rect.w * 0.30, upperZ, y1, "y", cols[0], 1, false);
          rmWindowAt(draw, x0 + pl.rect.w * 0.70, upperZ, y1, "y", cols[0], 1, false);
        }
      }
    }
    const full = CORE.rotPts(CORE.rectPts(x0, y0, pl.rect.w, pl.rect.d), th, o);
    for (let f = 1; f < stF; f++)
      floor_lines.push({ path: [...full, full[0]].map((p) => [p[0], p[1], H(pl.base + f * pl.fh)]),
        color: shade(unitList[0].col, 0.55) });
  }

  function prism(draw, x, y, radius, z0, z1, sides, color) {
    const ring = Array.from({ length: sides }, (_, i) => {
      const angle = i * Math.PI * 2 / sides;
      return [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius];
    });
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      draw.face([[a[0], a[1], z0], [b[0], b[1], z0],
        [b[0], b[1], z1], [a[0], a[1], z1]], shade(color, 0.92));
    }
    draw.face(ring.map((p) => [p[0], p[1], z1]), color);
  }

  function canopy(draw, x, y, z, radius, color) {
    const ring = Array.from({ length: 8 }, (_, i) => {
      const angle = i * Math.PI / 4;
      return [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, z];
    });
    const top = [x, y, z + radius], bottom = [x, y, z - radius];
    for (let i = 0; i < ring.length; i++) {
      const next = ring[(i + 1) % ring.length];
      draw.face([ring[i], next, top], shade(color, 1.03));
      draw.face([next, ring[i], bottom], shade(color, 0.82));
    }
  }

  // Card E site fidelity from the R1-1 workbench: the courtyard is a measured
  // inset rectangle and the tree is the same numeric low-poly assembly used by
  // treeAt (0.09/0.12 m trunk, three dimensioned canopies). No decorative
  // geometry without a defined size is introduced.
  function courtyardDetails(res, faces) {
    const front = res.placed.find((pl) => pl.role === "front");
    const rear = res.placed.find((pl) => pl.role === "rear");
    if (!front || !rear) return null;
    const x0 = front.rect.x0 + 0.5, x1 = front.rect.x0 + front.rect.w - 0.5;
    const y0 = front.rect.y0 + front.rect.d + 0.5, y1 = rear.rect.y0 - 0.5;
    if (!(x1 > x0 && y1 > y0)) return null;
    const draw = faceWriter(faces, null, front.rect.theta, front.rect.origin);
    draw.box(x0, x1, y0, y1, 0.006, 0.024, [227, 223, 210]);
    const tree = { x: front.rect.x0 + 2, y: front.rect.y0 + front.rect.d + 3,
      height: 2.7, canopyDiameter: 1.8 };
    prism(draw, tree.x, tree.y, 0.12, 0, 1, 6, [138, 111, 82]);
    [[0, 0, 1.6, 0.9], [0.35, 0.2, 2.1, 0.6], [-0.3, -0.15, 2.2, 0.5]]
      .forEach(([dx, dy, z, radius]) => canopy(draw, tree.x + dx, tree.y + dy, z, radius, [165, 192, 150]));
    return { theta: front.rect.theta, origin: front.rect.origin,
      paving: { x0, x1, y0, y1, width: CORE.R(x1 - x0, 2), depth: CORE.R(y1 - y0, 2) },
      separation: CORE.R(rear.rect.y0 - (front.rect.y0 + front.rect.d), 2),
      separationLine: { x: front.rect.x0 + front.rect.w / 2,
        y0: front.rect.y0 + front.rect.d, y1: rear.rect.y0 }, tree };
  }

  function rearHeightLimit(parcel, reg) {
    const lift = reg.rearLift;
    if (!lift) return reg.hRear;
    if (parcel.attrs.area < lift.areaLt) return lift.h;
    if (lift.accessAttr) {
      const access = parcel.attrs[lift.accessAttr];
      const branch = access === true ? "true" : access === false ? "false" : "unknown";
      if ((lift.accessBranches || {})[branch] === "lift") return lift.h;
    } else if (lift.orNoSecondaryAccess && parcel.attrs.has_rear_lane === false) return lift.h;
    return reg.hRear;
  }

  // Engine-frame reference geometry. res.reg is the exact buildable polygon
  // returned by buildScenario. Where the regime defines a distinct rear band,
  // reproduce the workbench's overlapping rear/front height volumes from the
  // rulepack setbacks and height branches. Laneway §11 is explicitly uncompiled
  // by the engine, so there is no defensible separate laneway regulatory volume;
  // the principal buildable region/envelope remains the honest deterministic layer.
  function referenceGeometry(parcel, res, reg) {
    const region = Array.isArray(res.reg) ? res.reg.map((p) => p.slice()) : [];
    const envelopes = [];
    const engineIt = interpForRegime(interpOf(parcel), reg, parcel.attrs);
    const build = (base) => {
      const rs = CORE.resolveSb(reg, parcel.attrs, engineIt.frontage, base);
      return rs.err ? [] : CORE.buildable(parcel.pts, parcel.cached.classes, rs.sb);
    };
    const standard = build(reg.sb);
    const rearBand = reg.sbCy ? build(reg.sbCy) : [];
    const distinctBand = standard.length > 2 && rearBand.length > 2
      && Math.abs(CORE.area(rearBand) - CORE.area(standard)) > 0.05;
    if (distinctBand && finiteNumber(reg.hFront) && finiteNumber(reg.hRear)) {
      envelopes.push({ ring: rearBand, height: rearHeightLimit(parcel, reg),
        color: [78, 127, 118], band: "rear" });
      envelopes.push({ ring: standard, height: reg.hFront,
        color: [44, 78, 158], band: "principal" });
    } else if (region.length > 2 && finiteNumber(reg.hFront)) {
      envelopes.push({ ring: region, height: reg.hFront,
        color: [44, 78, 158], band: "principal" });
    }
    return { region, envelopes, source: "CORE.buildScenario.reg + active regime height/setback branches" };
  }

  // ---- dimension records (labels.js draws them as decals on the faces they
  // measure): the frontage in the street along the front lot line; each
  // building's width, depth and height on its own faces (the roof the labels
  // lie on is the same roof massingFaces / buildingFaces draws: roofSpec);
  // the buildable depth and every setback in their yards beside the tick
  // that measures them (interior side yards are too narrow: outside the lot
  // line instead); every envelope band on its top face along its front edge.
  // `label` keeps the long form with the clause id (the panel and tests read
  // it); `text` is what the map shows. Nothing here is a rule value: every
  // number is the engine's.
  const unit2 = (d) => { const L = Math.hypot(d[0], d[1]) || 1; return [d[0] / L, d[1] / L]; };
  // a building's height as it is lettered on the drawing: the engine's own — or,
  // under a roof the building editor designed (arch.js roofFor), that roof's
  // ridge over grade, which is what the drawing shows. (The scenario's figures
  // and its check rows stay the engine's: the editor checks a designed roof
  // against the height limit in a row of its own.)
  const topOf = (pl, spec) => (spec && spec.designed ? spec.ridge - (spec.lift || 0) : pl.top);
  const buildingDims = (B, meta) => (window.LABELS ? LABELS.buildingDims(B, meta) : [
    { label: `${meta.name} · ${meta.width} m width`, scope: "massing" },
    { label: `${meta.name} · ${meta.depth} m depth`, scope: "massing" },
    { label: `${meta.name} · ${meta.height} m height`, scope: "massing" }]);
  function dimsFor(parcel, res, reg, reference, details, roofOf, formOf) {
    const cls = parcel.cached.classes, pts = parcel.pts;
    const fi = cls.indexOf("front_street");
    if (fi < 0) return [];
    const a = pts[fi], b = pts[(fi + 1) % pts.length];
    const ce = GEO.centroid(pts);
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const out = unit2([m[0] - ce[0], m[1] - ce[1]]);                 // away from the lot, into the street
    const z3 = (p, z = 0) => [p[0], p[1], z];
    const segs = [{ path: [z3(a), z3(b)], mid: z3(m),
      label: parcel.attrs.frontage + " m frontage" + (reg.clUnits ? " · §" + reg.clUnits : ""),
      text: `${parcel.attrs.frontage} M FRONTAGE`, scope: "massing", tone: "site",
      place: { kind: "edge", a, b, side: out, z: 0, gap: 0.45, room: 3 } }];
    const dirOf = (theta, v) => CORE.rotPts([v], theta, [0, 0])[0];   // a local direction, in world
    res.placed.forEach((pl, bi) => {
      const spec = roofOf ? roofOf(pl) : { type: pl.roof === "gable" ? "gable" : pl.roof === "hip" ? "hip" : "flat",
        axis: "x", lift: 0, eave: pl.capY, ridge: pl.top };
      const x0 = pl.rect.x0, x1 = x0 + pl.rect.w, y0 = pl.rect.y0, y1 = y0 + pl.rect.d;
      const ringOf = (xa, xb, ya, yb) => CORE.rotPts([[xa, ya], [xb, ya], [xb, yb], [xa, yb]], pl.rect.theta, pl.rect.origin);
      const form = formOf ? formOf(bi) : null;
      let B;
      if (form) {                                                    // a carved building: its sizes lie on its top band — on
        // that band's roof where it has one, on its flat top otherwise (the sizes themselves stay the whole building's)
        const c = carvedTop(pl, spec, form), xs = c.top.plate.xs, ys = c.top.plate.ys;
        const [u0, v0, u1, v1] = c.top.rect || [xs[0], ys[0], xs[xs.length - 1], ys[ys.length - 1]];
        B = { ring: ringOf(x0 + u0, x0 + u1, y0 + v0, y0 + v1), z0: 0, z1: c.eave, roof: c.ridge == null ? { type: "flat" }
          : spec.type === "shed" ? { type: "shed", ridge: c.ridge } : { type: spec.type === "hip" ? "hip" : "gable", axis: spec.axis, ridge: c.ridge } };
      } else if (pl.p3) {                                            // partial top storey at the rear: width and height on the
        // front deck (its top face at the wall top), the depth on the full side wall under it
        B = { ring: ringOf(x0, x1, y0, y1), z0: 0, z1: pl.wall + spec.lift, roof: { type: "flat" }, sides: "wall" };
      } else if (spec.wings) {                                       // RM §3.6 wings: gable ends to the street
        const w = spec.wings[spec.wings.length - 1];
        B = { ring: ringOf(x0, x1, y0, y1), z0: 0, z1: w.wall, roof: { type: "gable", axis: "y", ridge: w.ridge } };
      } else if (pl.stack && pl.stack.bands && pl.stack.bands.length > 1) {   // RM mixed use: the inset residential block
        const r = pl.stack.bands[1], inset = r.inset || 0;
        B = { ring: ringOf(x0 + inset, x1 - inset, y0, y1), z0: 0, z1: r.z1 != null ? r.z1 : pl.top, roof: { type: "flat" } };
      } else {
        B = { ring: ringOf(x0, x1, y0, y1), z0: 0, z1: spec.eave, roof: spec.type === "flat" ? { type: "flat" }
          : spec.type === "shed" ? { type: "shed", ridge: spec.ridge }
          : { type: spec.type === "hip" ? "hip" : "gable", axis: spec.axis, ridge: spec.ridge } };
      }
      const heightLimit = pl.role === "rear" ? rearHeightLimit(parcel, reg) : reg.hFront;
      segs.push(...buildingDims(B, { name: pl.name, width: CORE.R(pl.rect.w, 1), depth: CORE.R(pl.rect.d, 1),
        height: CORE.R(topOf(pl, spec), 1), limit: finiteNumber(heightLimit) ? heightLimit : null, clause: reg.clDims }));
    });

    const region = reference && reference.region;
    if (region && region.length > 2) {
      const theta = parcel.cached.theta, frame = CORE.localFrame(region, theta);
      const line = CORE.rotPts([[frame.maxx, frame.miny], [frame.maxx, frame.maxy]], theta, frame.o);
      // in the side yard beside the region: the strip stops at the lot line
      const lm = [(line[0][0] + line[1][0]) / 2, (line[0][1] + line[1][1]) / 2];
      const yard = Math.min(...pts.map((p, i) => CORE.distPtSegP(lm, p, pts[(i + 1) % pts.length])[0]));
      segs.push({ path: line.map((p) => z3(p, 0.1)), mid: z3(lm, 0.1),
        label: CORE.R(frame.maxy - frame.miny, 1) + " m buildable depth", text: `${CORE.R(frame.maxy - frame.miny, 1)} M BUILDABLE DEPTH`,
        scope: "envelope", place: { kind: "edge", a: line[0], b: line[1], side: dirOf(theta, [1, 0]), z: 0, gap: 0.15,
          room: Math.max(0.5, yard - 0.1) } });
      const samples = [];
      for (let i = 0; i < region.length; i++) {
        const p = region[i], q = region[(i + 1) % region.length];
        samples.push(p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
      }
      const calls = {
        front_street: ["front setback", reg.clFront], side_interior: ["side setback", reg.clSide],
        side_flanking: ["flanking setback", reg.clSide], rear_lane: ["rear setback", reg.clRear],
      };
      // the interior side setback is read on the left side (the buildable
      // depth lies along the right), so the two labels never share a yard
      const localX = (p) => CORE.rotPts([p], -theta, frame.o)[0][0], midX = (frame.minx + frame.maxx) / 2;
      const edgesOf = (klass) => {
        const all = pts.map((_, i) => i).filter((i) => cls[i] === klass);
        if (klass !== "side_interior" || all.length < 2) return all;
        const left = all.filter((i) => localX([(pts[i][0] + pts[(i + 1) % pts.length][0]) / 2, (pts[i][1] + pts[(i + 1) % pts.length][1]) / 2]) < midX);
        return left.length ? left : all;
      };
      Object.entries(calls).forEach(([klass, meta]) => {
        let best = null;
        for (const i of edgesOf(klass)) {
          for (const point of samples) {
            const [distance, onEdge] = CORE.distPtSegP(point, pts[i], pts[(i + 1) % pts.length]);
            if (!best || distance < best.distance) best = { distance, point, onEdge, i };
          }
        }
        if (!best || best.distance >= 20) return;
        const p0 = pts[best.i], p1 = pts[(best.i + 1) % pts.length], e = unit2([p1[0] - p0[0], p1[1] - p0[1]]);
        const inward = unit2([best.point[0] - best.onEdge[0], best.point[1] - best.onEdge[1]]);
        // only the front yard is clear enough to carry its label; the side
        // yards are narrow and the rear yard holds the lane house, so those
        // labels lie just outside the lot line (the strip stops short of the
        // next lot)
        const inside = klass === "front_street";
        const at = ((best.onEdge[0] - p0[0]) * e[0] + (best.onEdge[1] - p0[1]) * e[1]) / (Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1);
        segs.push({ path: [z3(best.onEdge, 0.1), z3(best.point, 0.1)],
          mid: z3([(best.onEdge[0] + best.point[0]) / 2, (best.onEdge[1] + best.point[1]) / 2], 0.1),
          label: CORE.R(best.distance, 1) + " m " + meta[0] + (meta[1] ? " · §" + meta[1] : ""),
          text: `${CORE.R(best.distance, 1)} M ${meta[0].toUpperCase()}`, scope: "envelope", tick: true,
          place: { kind: "edge", a: p0, b: p1, side: inside ? inward : [-inward[0], -inward[1]], z: 0, gap: 0.2,
            room: inside ? Math.max(0.6, best.distance - 0.1) : 2.2, at, beside: true } });
      });
    }
    (reference?.envelopes || []).forEach((band) => {
      const ring = band.ring, n = ring.length;
      let fe = 0, bd = Infinity;                                      // the band's edge nearest the front lot edge
      ring.forEach((p, i) => {
        const q = ring[(i + 1) % n], d = Math.hypot((p[0] + q[0]) / 2 - m[0], (p[1] + q[1]) / 2 - m[1]);
        if (d < bd) { bd = d; fe = i; }
      });
      const p0 = ring[fe], p1 = ring[(fe + 1) % n], rc = GEO.centroid(ring);
      const inward = unit2([rc[0] - (p0[0] + p1[0]) / 2, rc[1] - (p0[1] + p1[1]) / 2]);
      const room = Math.max(0.5, ...ring.map((p) => (p[0] - p0[0]) * inward[0] + (p[1] - p0[1]) * inward[1]));
      segs.push({ path: [z3(p0, band.height), z3(p1, band.height)], mid: z3([(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2], band.height),
        label: band.height + " m " + band.band + " envelope" + (reg.clHeight ? " · §" + reg.clHeight : ""),
        text: `${band.height} M ${String(band.band).toUpperCase()} ENVELOPE`, scope: "envelope",
        place: { kind: "edge", a: p0, b: p1, side: inward, z: band.height, gap: 0.3, room } });
    });
    if (details) {
      const p = details.paving, th = details.theta, o = details.origin;
      const W = (q) => CORE.rotPts([q], th, o)[0];
      const sep = details.separationLine;
      const tree = W([details.tree.x, details.tree.y]);
      const xDir = dirOf(th, [1, 0]), yDir = dirOf(th, [0, 1]);
      segs.push({ path: [z3(W([p.x0, p.y0]), 0.08), z3(W([p.x1, p.y0]), 0.08)], mid: z3(W([(p.x0 + p.x1) / 2, p.y0]), 0.08),
        label: p.width + " m courtyard paving width", text: `PAVING ${p.width} M WIDE`, scope: "massing", tone: "site",
        place: { kind: "edge", a: W([p.x0, p.y0]), b: W([p.x1, p.y0]), side: yDir, z: 0.08, gap: 0.15 } });
      segs.push({ path: [z3(W([p.x1, p.y0]), 0.08), z3(W([p.x1, p.y1]), 0.08)], mid: z3(W([p.x1, (p.y0 + p.y1) / 2]), 0.08),
        label: p.depth + " m courtyard paving depth", text: `PAVING ${p.depth} M DEEP`, scope: "massing", tone: "site",
        place: { kind: "edge", a: W([p.x1, p.y0]), b: W([p.x1, p.y1]), side: [-xDir[0], -xDir[1]], z: 0.08, gap: 0.15 } });
      segs.push({ path: [z3(W([sep.x, sep.y0]), 0.14), z3(W([sep.x, sep.y1]), 0.14)], mid: z3(W([sep.x, (sep.y0 + sep.y1) / 2]), 0.14),
        label: details.separation + " m building separation" + (reg.clSep ? " · §" + reg.clSep : ""),
        text: `${details.separation} M BUILDING SEPARATION`, scope: "massing", tone: "site", tick: true,
        place: { kind: "edge", a: W([sep.x, sep.y0]), b: W([sep.x, sep.y1]), side: xDir, z: 0.12, gap: 0.12 } });
      segs.push({ path: [z3(tree, 0), z3(tree, details.tree.height)], mid: z3(tree, details.tree.height / 2),
        label: details.tree.height + " m tree · canopy Ø" + details.tree.canopyDiameter + " m",
        text: `${details.tree.height} M TREE · Ø${details.tree.canopyDiameter} M CANOPY`, scope: "massing", tone: "site",
        place: { kind: "edge", a: [tree[0] - xDir[0] * 2, tree[1] - xDir[1] * 2], b: [tree[0] + xDir[0] * 2, tree[1] + xDir[1] * 2],
          side: yDir, z: 0.1, gap: details.tree.canopyDiameter / 2 + 0.2 } });
    }
    return segs;
  }

  // ---- the roof massingFaces draws and the labels lie on: for the R1-1
  // shell the placed building's own roof (gable with the ridge across the
  // frontage, hip, or flat); for the RM vocabulary the same choices
  // rmBuildingFaces makes — the §4.7.2 duplex ridge front-to-back with its
  // 8:12 rise capped under the height limit, the suite form's 2.0 m lift,
  // the §3.6 wings' own walls and ridges. Same inputs, same arithmetic.
  function roofSpec(pl, rm, ctx, reg) {
    const kind = pl.roof === "gable" ? "gable" : pl.roof === "hip" ? "hip" : "flat";
    if (!rm) return { type: kind, axis: "x", lift: 0, eave: pl.capY, ridge: kind === "flat" ? pl.capY : pl.top };
    const ACT = (CORE.activeDistrict && CORE.activeDistrict()) || {};
    const donorReg = (reg.frontFormFrom && ACT.regimes) ? ACT.regimes[reg.frontFormFrom] : null;
    const donorForm = (pl.role === "front" && donorReg && donorReg.massingForm) || null;
    const trim = ctx.form === "dx" || !!donorForm;
    const hasSuite = !!ctx.hasSuite && pl.role !== "rear";
    const formNow = trim ? (reg.massingForm || donorForm || null) : null;
    const suiteInStoreys = !!(formNow && formNow.suitePlacement && formNow.suitePlacement.mode === "within_storeys");
    const lift = (hasSuite && !suiteInStoreys) ? CORE.R(2.0 - pl.base, 2) : 0;
    let rise = Math.max(1.0, pl.top - pl.capY), type = kind;
    if (trim && pl.role !== "rear") {
      const run = pl.rect.w / 2 + 0.16, hLim = reg.hFront || pl.top;
      rise = CORE.R(Math.min((8 / 12) * run, Math.max(1.4, hLim - (pl.capY + lift) - 0.15)), 2);
      type = "gableY";
    }
    let wings = null;
    if (pl.wings && pl.wings.length) {
      const riseBase = Math.max(0.8, pl.top - pl.wall), hCap = reg.hFront || pl.top;
      wings = pl.wings.map((w) => {
        const wall = CORE.R(pl.base + w.storeys * pl.fh, 2);
        return { wall, ridge: CORE.R(Math.min(hCap, wall + riseBase * w.ridgeFrac), 2) };
      });
    }
    return { type, axis: type === "gableY" ? "y" : "x", lift, eave: pl.capY + lift,
      ridge: type === "flat" ? pl.capY + lift : pl.capY + lift + rise, wings };
  }

  // ---- basic massing (the map's style with palette.js loaded): the placed
  // building as its volumes alone — plinth, walls, the partial top storey,
  // the roof of roofSpec, the floor lines — in ONE colour, the district
  // family's, lit by orientation (faceWriter). No windows, doors, trim,
  // stoops, balconies or dormers: the workbench vocabulary stays in
  // buildingFaces / rmBuildingFaces for the parity gates. Every extent is
  // the placed rect's: nothing here changes foot, gfa or a check row.
  function massingFaces(pl, bi, faces, floor_lines, spec, base) {
    const th = pl.rect.theta, o = pl.rect.origin, draw = faceWriter(faces, bi, th, o);
    const x0 = pl.rect.x0, x1 = x0 + pl.rect.w, y0 = pl.rect.y0, y1 = y0 + pl.rect.d;
    const H = (v) => v + spec.lift;
    const roofCol = tone(base, -0.06), plinth = shade(base, 0.84), deck = tone(base, 0.08);
    const ring = CORE.rotPts(CORE.rectPts(x0, y0, pl.rect.w, pl.rect.d), th, o);
    // every face written from here on is this building's: a dwelling, but for
    // the retail base of an RM mixed-use stack (use: for the isometric
    // drawing's use colours, axon.js USE). used() tags what was written since `from`.
    let from = faces.length;
    const used = (use) => { for (; from < faces.length; from++) faces[from].use = use; };
    const floorsOver = () => {
      used("dwelling");
      for (let f = 1; f < pl.fullSt; f++)
        floor_lines.push({ path: [...ring, ring[0]].map((p) => [p[0], p[1], H(pl.base + f * pl.fh)]), color: shade(base, 0.55) });
    };
    if (spec.wings) {                                   // RM §3.6: three gabled wings, ridges front-to-back
      pl.wings.forEach((w, i) => {
        const wxa = x0 + w.x0, wxb = wxa + w.w, wyF = y0 + w.dy, ws = spec.wings[i];
        draw.box(wxa, wxb, wyF, y1, 0, pl.base, plinth);
        draw.box(wxa, wxb, wyF, y1, pl.base, ws.wall, base);
        gableRidgeY(draw, wxa, wxb, wyF, y1, ws.wall, ws.ridge, roofCol);
      });
      floorsOver(); return;
    }
    if (pl.stack && pl.stack.bands && pl.stack.bands.length) {   // RM mixed use: retail base, residential block inset above
      const retail = pl.stack.bands[0], res = pl.stack.bands[1];
      draw.box(x0, x1, y0, y1, 0, retail.z1, shade(base, 0.95));
      used("nondwelling");
      if (res) draw.box(x0 + (res.inset || 0), x1 - (res.inset || 0), y0, y1, res.z0, res.z1 != null ? res.z1 : pl.top, base);
      floorsOver(); return;
    }
    draw.box(x0, x1, y0, y1, 0, H(pl.base), plinth);
    draw.box(x0, x1, y0, y1, H(pl.base), H(pl.wall), base);
    let yr0 = y0;
    if (pl.p3) {                                        // partial top storey at the rear, a deck in front of it
      yr0 = y1 - pl.p3.d;
      draw.box(x0, x1, yr0, y1, H(pl.wall), H(pl.capY), tone(base, 0.04));
      draw.box(x0 + 0.06, x1 - 0.06, y0 + 0.06, yr0 - 0.02, H(pl.wall) - 0.03, H(pl.wall) + 0.05, deck);
    }
    // the roof flush with the walls (the workbench shell's 16 cm overhang is
    // detail: in a line drawing its small edges read as stray lines)
    const yF = yr0, eave = spec.eave, ridge = spec.ridge;
    if (spec.type === "gableY") gableRidgeY(draw, x0, x1, yF, y1, eave, ridge, roofCol);
    else if (spec.type === "gable") gableSeg(draw, x0, x1, yF, y1, eave, ridge, roofCol);
    else if (spec.type === "hip") hipRoof(draw, x0, x1, yF, y1, eave, ridge, roofCol);
    else if (spec.type === "shed") shedRoof(draw, x0, x1, yF, y1, eave, ridge, roofCol, base);   // a building editor's form (arch.js)
    else {                                              // flat: a deck inside a low parapet
      draw.box(x0 + 0.08, x1 - 0.08, yr0 + 0.08, y1 - 0.08, eave - 0.03, eave + 0.03, deck);
      for (const [xa, xb, ya, yb] of [[x0, x1, yr0, yr0 + 0.12], [x0, x1, y1 - 0.12, y1], [x0, x0 + 0.12, yr0, y1], [x1 - 0.12, x1, yr0, y1]])
        draw.box(xa, xb, ya, yb, eave, eave + 0.35, shade(base, 0.8));
    }
    floorsOver();
  }

  // ---- a carved building (carve.js): the same volume, cut back by the form the
  // building editor gave it — a storey stepped back from a wall, a wall split
  // and a part pushed in. Each band of storeys that share a plate is a prism on
  // that plate; what a band leaves open under the one above is a terrace; the
  // top band takes the roof of roofSpec where its plate is still a rectangle
  // (the rise in proportion to the span it now covers) and a flat one
  // otherwise. Walls and terraces carry their outward normal (n): a plan with
  // a notch has walls that face its own middle, which the drawing (axon.js)
  // and the openings (arch.js) could not tell from the faces alone.
  const carvable = (pl) => !pl.wings && !(pl.stack && pl.stack.bands && pl.stack.bands.length);
  // a building's storeys as carve.js reads them: each one's ceiling height, and
  // the inset the engine itself gives a storey (a partial top storey stands at the rear)
  function storeysOf(pl, spec) {
    const tops = [], bases = [];
    for (let k = 0; k < pl.fullSt; k++) { tops.push(CORE.R(pl.base + (k + 1) * pl.fh + spec.lift, 3)); bases.push(null); }
    if (pl.p3) { tops.push(CORE.R(pl.capY + spec.lift, 3)); bases.push({ F: CORE.R(pl.rect.d - pl.p3.d) }); }
    return { tops, bases };
  }
  // the carved building's bands and its top: { bands, top, eave, ridge } (ridge: the roof's, null under a flat one)
  function carvedTop(pl, spec, form) {
    const w = pl.rect.w, d = pl.rect.d, st = storeysOf(pl, spec), bands = CARVE.bands(form, w, d, st.tops, st.bases);
    const top = bands[bands.length - 1], eave = top.z1;
    if (!top.rect || spec.type === "flat") return { bands, top, eave, ridge: null };
    const [u0, v0, u1, v1] = top.rect, roofed = pl.p3 ? pl.p3.d : d;
    const was = spec.type === "gableY" ? w : spec.type === "hip" ? Math.min(w, roofed) : roofed;
    const now = spec.type === "gableY" ? u1 - u0 : spec.type === "hip" ? Math.min(u1 - u0, v1 - v0) : v1 - v0;
    return { bands, top, eave, ridge: CORE.R(eave + (spec.ridge - spec.eave) * (was > 0 ? Math.min(1, now / was) : 1), 2) };
  }
  function carvedFaces(pl, bi, faces, floor_lines, spec, base, form) {
    const th = pl.rect.theta, o = pl.rect.origin, draw = faceWriter(faces, bi, th, o);
    const x0 = pl.rect.x0, y0 = pl.rect.y0;
    const roofCol = tone(base, -0.06), plinth = shade(base, 0.84), deck = tone(base, 0.08);
    const { bands, top, eave, ridge } = carvedTop(pl, spec, form);
    const W = (u, v) => CORE.rotPts([[x0 + u, y0 + v]], th, o)[0];
    const dir = (n) => { const p = CORE.rotPts([[o[0] + n[0], o[1] + n[1]]], th, o)[0]; return [p[0] - o[0], p[1] - o[1], 0]; };
    const from = faces.length, zPlinth = spec.lift + pl.base;
    const put = (ring, color, n) => faces.push({ ring, color, bi, n });      // (ring in the drawing's metres already)
    const flat = (cells, z) => { for (const [u0, v0, u1, v1] of cells) put([W(u0, v0), W(u1, v0), W(u1, v1), W(u0, v1)].map((p) => [p[0], p[1], z]), shade(deck, 1.06), [0, 0, 1]); };
    bands.forEach((b, i) => {
      for (const wl of b.walls) {
        // (a -> b with the outside on its right, as wallK reads a wall)
        const turn = wl.n[1] > 0.5 || wl.n[0] < -0.5, A = turn ? W(...wl.b) : W(...wl.a), B = turn ? W(...wl.a) : W(...wl.b), k = wallK(A, B), n = dir(wl.n);
        // the ground band stands on the plinth, a tone darker; a partial top storey is a tone lighter
        const spans = i === 0 && zPlinth > 0.05 && zPlinth < b.z1 - 0.05 ? [[0, zPlinth, plinth], [zPlinth, b.z1, base]]
          : [[b.z0, b.z1, pl.p3 && b.k0 === pl.fullSt ? tone(base, 0.04) : base]];
        for (const [za, zb, col] of spans) put([[A[0], A[1], za], [B[0], B[1], za], [B[0], B[1], zb], [A[0], A[1], zb]], shade(col, k), n);
        // the floor lines of the storeys inside the band, along its own walls
        for (const z of b.levels) floor_lines.push({ path: [[A[0], A[1], z], [B[0], B[1], z]], color: shade(base, 0.55) });
      }
      if (i < bands.length - 1) flat(b.open, b.z1);          // what the band above leaves open: a terrace
    });
    if (ridge != null) {
      const [u0, v0, u1, v1] = top.rect, xa = x0 + u0, xb = x0 + u1, yF = y0 + v0, yR = y0 + v1;
      if (spec.type === "gableY") gableRidgeY(draw, xa, xb, yF, yR, eave, ridge, roofCol);
      else if (spec.type === "gable") gableSeg(draw, xa, xb, yF, yR, eave, ridge, roofCol);
      else if (spec.type === "hip") hipRoof(draw, xa, xb, yF, yR, eave, ridge, roofCol);
      else shedRoof(draw, xa, xb, yF, yR, eave, ridge, roofCol, base);
    } else flat(top.open, eave);
    for (let i = from; i < faces.length; i++) faces[i].use = "dwelling";
  }

  // rebuild derived geometry/stats/rows of a scenario from its res (after edits too)
  function refresh(sc) {
    const { res, parcel, regKey, pwId, dk, formHost } = sc.r11;
    const pack = packs[dk || "R1-1"];
    // The regime and pathway are needed BEFORE drawing: the RM vocabulary reads
    // massingForm, rearGarage and the height cap off the regime.
    const bundle = withD(pack, (D) => ({
      pw: D.pathways.find((p) => p.id === pwId), reg: D.regimes[regKey] }));
    const faces = [], floor_lines = [];
    // Draw with the donated district's vocabulary where one was donated; the
    // rules that CHECK the scenario still come from `pack`/`dk` above.
    const rm = rmProfile(formHost || dk);
    const ctx = rm ? { reg: bundle.reg, form: (bundle.pw && bundle.pw.form) || regKey,
      hasSuite: pwId === "duplex-suite",
      cornerSite: !!(parcel.cached && parcel.cached.classes
        && parcel.cached.classes.includes("side_flanking")),
      hasRearLane: parcel.attrs.has_rear_lane } : null;
    // the map's style (palette.js loaded): basic massing in the district
    // family's colour; otherwise the workbench vocabulary and its palettes
    const style = window.PALETTE ? { base: PALETTE.base(dk || "R1-1") } : null;
    // The roof each building draws: the rulepack's own, or — where the building
    // editor has given the building a form (sc.design, arch.js) — that form over
    // the same eave. The labels lie on whichever it is (dimsFor).
    const modelRoof = (pl) => roofSpec(pl, rm, ctx, bundle.reg);
    const roofOf = (pl) => {
      const design = style && window.ARCH && sc.design ? sc.design[res.placed.indexOf(pl)] : null;
      return design ? ARCH.roofFor(modelRoof(pl), pl, design.roof) : modelRoof(pl);
    };
    // The form the building editor gave a building (sc.form[bi], carve.js),
    // fitted to the building as it now stands. Its areas go where the engine's
    // checks read them — the footprint is the ground storey's plate, the floor
    // area every storey's own — so FSR and coverage follow the cut; yards,
    // depth, width and height stay the rectangle's, which a form only ever
    // cuts into. pl.own keeps the engine's two figures for a form taken away.
    const formOf = (pl, bi) => {
      if (pl.own) { pl.gfa = pl.own.gfa; pl.foot = pl.own.foot; }
      if (!(style && window.CARVE && sc.form && sc.form[bi] && carvable(pl))) return null;
      // (fit: a building that shrank under its form — a wall moved in — never loses a storey's plate to it)
      const st = storeysOf(pl, roofOf(pl)), form = CARVE.fit(sc.form[bi], pl.rect.w, pl.rect.d, st.tops.length, st.bases);
      sc.form[bi] = form;
      // (a wall only split, or an inset no deeper than the engine's own: nothing is cut — the engine's building)
      if (!CARVE.cuts(form, pl.rect.w, pl.rect.d, st.tops.length, st.bases)) return null;
      const a = CARVE.areas(form, pl.rect.w, pl.rect.d, st.tops.length, st.bases);
      pl.own = pl.own || { gfa: pl.gfa, foot: pl.foot };
      pl.gfa = CORE.R(a.floor, 1); pl.foot = CORE.R(a.foot, 1);
      return form;
    };
    const forms = res.placed.map(formOf);
    res.placed.forEach((pl, bi) => (style && forms[bi] ? carvedFaces(pl, bi, faces, floor_lines, roofOf(pl), style.base, forms[bi])
      : style ? massingFaces(pl, bi, faces, floor_lines, roofOf(pl), style.base)
      : rm ? rmBuildingFaces(pl, bi, faces, floor_lines, ctx)
      : buildingFaces(pl, bi, faces, floor_lines)));
    // each building's frame, floor levels and roof, for the building editor:
    // where its storeys start (the windows), what the roof is and what the
    // rulepack's was, and the height the checks ran on
    sc.bodies = res.placed.map((pl) => {
      const spec = roofOf(pl), own = modelRoof(pl), levels = [];
      for (let f = 0; f < pl.fullSt; f++) levels.push(CORE.R(pl.base + spec.lift + f * pl.fh, 2));
      if (pl.capY - pl.wall > 1.8) levels.push(CORE.R(pl.wall + spec.lift, 2));      // the partial top storey
      const depth = pl.p3 ? pl.p3.d : pl.rect.d;
      // the height limit the checks hold this building to (the front regime's, or the rear building's own)
      const limit = pl.role === "rear" ? rearHeightLimit(parcel, bundle.reg) : bundle.reg.hFront;
      return { name: pl.name, role: pl.role, theta: pl.rect.theta, w: pl.rect.w, d: pl.rect.d, storeys: pl.storeys, fh: pl.fh, levels,
        roof: spec.type, eave: spec.eave, ridge: spec.ridge, modelRoof: own.type, modelRidge: own.ridge, lift: spec.lift,
        limit: finiteNumber(limit) ? limit : null,
        checked: CORE.R(pl.top + spec.lift, 2), span: { w: pl.rect.w, d: depth },
        roofEditable: !!style && !own.wings && !(pl.stack && pl.stack.bands && pl.stack.bands.length),
        // the building editor may cut into it (carve.js): its storeys' ceilings, and the engine's own insets
        carvable: !!style && !!window.CARVE && carvable(pl), ...storeysOf(pl, spec) };
    });
    const siteDetails = courtyardDetails(res, faces);
    let gfa = 0, foot = 0;
    // pl.foot is the ACTUAL covered area. A stepped-wing form (RM §3.6) recesses
    // its secondary wings, so the building no longer fills its bounding rectangle
    // and pl.foot is less than rect.w * rect.d. The engine sums footprint this
    // way everywhere it adjudicates coverage; reading the bounding rect here made
    // the panel's coverage read higher than the compliance row computed from the
    // same model. Districts whose forms have no wings are unaffected — mkBuilding
    // sets pl.foot to rect.w * rect.d for them.
    res.placed.forEach((pl) => {
      foot += pl.foot != null ? pl.foot : pl.rect.w * pl.rect.d;
      if (!pl.fsrExempt) gfa += pl.gfa;
    });
    sc.faces = faces; sc.floor_lines = floor_lines;
    sc.faces_ll = null;   // host app recomputes lazily
    const volUnit = rm ? RM_UNIT_COLORS : UNIT_COLORS;
    const volRear = rm ? RM_REAR_COLORS : REAR_COLORS;
    sc.volumes = res.placed.map((pl, i) => ({
      use: pl.name.toLowerCase(),
      color: style ? style.base : pl.role === "rear" ? volRear[0] : pl.role === "lane" ? LANE_COLOR
        : volUnit[i % volUnit.length],
      height: CORE.R(pl.top, 1) }));
    sc.stats = { gfa_m2: CORE.R(gfa, 1), fsr_achieved: CORE.R(gfa / parcel.attrs.area, 3),
      height_m: CORE.R(Math.max(...res.placed.map((p) => p.top)), 1),
      coverage_used: CORE.R(foot / parcel.attrs.area, 3), units_est: res.scen.units };
    withD(pack, (D) => {
      const pw = D.pathways.find((p) => p.id === pwId);
      const reg = D.regimes[regKey];
      sc.det_geometry = referenceGeometry(parcel, res, reg);
      sc.dimensions = dimsFor(parcel, res, reg, sc.det_geometry, siteDetails, roofOf, (i) => forms[i]);
      res.rows = checksFor(parcel, interpOf(parcel), res.scen, res.placed,
        reg, pw);
    });
    sc.site_details = siteDetails;
    sc.r11.rows = res.rows;
    markRelaxed(sc);
    return sc;
  }

  // A scenario modelled on a Director's relaxation (scenarioList) still fails
  // the gate that relaxation covers (§3.2.2.1 site minimum on a small lot).
  // That row stays unmet but is marked relaxed, not counted as a failure, so
  // the massing is judged on its form rules; any other failure still counts.
  // A row's clause may be a range ("3.2.2.1-2": site area AND frontage), so a
  // lot short only on frontage (gate 3.2.2.2) still matches the site-minimum row.
  const clauseHead = (c) => String(c || "").split(/[-/( ]/)[0];
  const clauseHeads = (c) => String(c || "").split("/").flatMap((part) => {
    const m = part.trim().match(/^((?:\d+\.)*)(\d+)-(\d+)\b/);
    if (!m || +m[3] < +m[2] || +m[3] - +m[2] > 20) return [clauseHead(part.trim())];
    return Array.from({ length: +m[3] - +m[2] + 1 }, (_, k) => m[1] + (+m[2] + k));
  });
  function markRelaxed(sc) {
    const gates = new Set((sc.relaxedGates || []).map(clauseHead));
    sc.r11.rows.forEach((x) => {
      x.relaxed = x.pass === false && !x.na && clauseHeads(x.cl).some((h) => gates.has(h));
    });
    sc.r11.fails = sc.r11.rows.filter((x) => x.pass === false && !x.na && !x.relaxed).length;
    // the form's own verdict before any edit: an edit keeps its pathway's
    // stamp in the panel (app.js formOk), never earns one
    if (!sc.r11.edited) sc.r11.fails0 = sc.r11.fails;
  }

  // manual adjustment (workbench editor semantics): mutate, rebuild, re-verify
  function edit(sc, bi, kind, a, b) {
    const res = sc.r11.res;
    const pack = packs[sc.r11.dk || "R1-1"];
    if (kind === "reset") {
      const src = sc.r11.srcScen;
      const fresh = withD(pack, (D) => buildFor(D, sc.r11.parcel, interpOf(sc.r11.parcel),
        JSON.parse(JSON.stringify(src)), D.regimes[sc.r11.regKey],
        (D.pathways || []).find((p) => p.id === sc.r11.pwId) || sc.r11.regKey));
      if (fresh.err) return sc;
      sc.r11.res = fresh; sc.r11.edited = false;
      sc.form = undefined;                 // (the engine's own massing: nothing cut from it)
      return refresh(sc);
    }
    const pl = res.placed[bi];
    if (!pl) return sc;
    const r = pl.rect, w0 = r.w, d0 = r.d;
    if (kind === "mv") { r.x0 = CORE.R(r.x0 + a); r.y0 = CORE.R(r.y0 + b); }
    if (kind === "fl") pl.cfg.storeys = Math.max(1, Math.min(4, pl.fullSt + a));
    if (kind === "wl") {
      if (a === "F" && r.d + b >= 4.2) { r.y0 = CORE.R(r.y0 - b); r.d = CORE.R(r.d + b); }
      if (a === "B" && r.d + b >= 4.2) r.d = CORE.R(r.d + b);
      if (a === "L" && r.w + b >= 3.4) { r.x0 = CORE.R(r.x0 - b); r.w = CORE.R(r.w + b); }
      if (a === "R" && r.w + b >= 3.4) r.w = CORE.R(r.w + b);
      // a carved building keeps the splits of its side walls where they stand when its street wall moves, and
      // those of its street and rear walls when its left wall does (they are measured from that end: carve.js)
      const grew = a === "F" ? r.d - d0 : a === "L" ? r.w - w0 : 0;
      if (grew && window.CARVE && sc.form && sc.form[bi]) sc.form[bi] = CARVE.shift(sc.form[bi], a, grew);
    }
    /* The 5th argument is the massing form. Dropping it rebuilt every building
       WITHOUT its wings, so a §3.6 house reverted to its bounding rectangle and
       foot/gfa grew to match — a no-op nudge added 14–17% of floor area and, on
       the delegated house, pushed FSR past R1-1's 0.60 cap so a compliant design
       started failing a check without changing shape. mk() stores the form it
       actually applied (null when appliesToRole excluded it), so handing that
       value straight back is exact. */
    res.placed = res.placed.map((p) => CORE.mkBuilding(p.name, p.role, p.rect, p.cfg, p.form));
    let units = 0;
    res.placed.forEach((p) => {
      if (p.role === "front") units += p.cfg.slices * ((p.cfg.stacked && p.fullSt > 1) ? 2 : 1);
      else if (p.role === "rear") units += p.cfg.units;
      else units += 1;
      if (p.role === "front") { res.scen.front.d = p.rect.d; res.scen.front.w_u = CORE.R(p.rect.w / p.cfg.slices, 2); }
      if (p.role === "rear" && res.scen.rear) { res.scen.rear.d = p.rect.d; res.scen.rear.w_u = CORE.R(p.rect.w / p.cfg.units, 2); }
    });
    res.scen.units = units;
    sc.r11.edited = true;
    return refresh(sc);
  }

  // the building editor gives a building a form (carve.js; null takes it away): kept on the scenario, counted
  // as an edit of the massing, and read by refresh — which fits it, counts its areas and draws it
  function reform(sc, bi, form) {
    sc.form = sc.form || {};
    if (form && window.CARVE && !CARVE.isBlank(form)) { sc.form[bi] = form; sc.r11.edited = true; }
    else delete sc.form[bi];
    if (!Object.keys(sc.form).length) sc.form = undefined;
    return refresh(sc);
  }

  // formHost: the district whose massing vocabulary should DRAW this scenario,
  // when that differs from the district whose rules CHECK it. Set only for a
  // delegated pathway that borrowed a form (RM 2.2.12 -> R1-1 numbers, RM 3.6
  // shape). Everything else leaves it undefined and draws with its own dk.
  function toAppScenario(id, label, tagline, res, parcel, regKey, pwId, srcScen, dk, formHost) {
    const sc = { id, label, tagline, compliance: null,
      r11: { res, parcel, regKey, pwId, dk: dk || "R1-1", formHost: formHost || null,
        srcScen: JSON.parse(JSON.stringify(srcScen)), edited: false } };
    return refresh(sc);
  }

  // ------------------------------------------------ corner / flanking seed gate
  // Mirrors the RM workbench's scenarioFits gate. Both limbs are driven off
  // rulepack keys (regime cornerL + depthExemptRule, seed comp /
  // requiresFlankingDeclaration), so a district that defines none of them —
  // R1-1, RT-7, RT-9 — can never enter either branch.
  const cornerDeclaredFor = (reg, attrs) => !!(reg && reg.cornerL && reg.depthExemptRule
    && attrs.is_corner === true
    && attrs[reg.depthExemptRule.declaredAttr] === true);

  // Returns the reason a seed is withheld, or null when it may be offered.
  function seedGate(s, reg, attrs) {
    if (!reg || !reg.cornerL) return null;
    const declared = cornerDeclaredFor(reg, attrs);
    // A courtyard scheme is a frontage row plus a REAR row; it cannot be turned
    // to carry the declared orientation without setting the rear building beside
    // the front one. Left ungated it collected the flanking side yard and the
    // depth exemption while drawing doors on the front street — the consequences
    // of a rule whose condition it does not meet.
    if (declared && s.comp !== "single")
      return "Front doors are declared on the flanking street. The Guidelines' corner form is a row along "
        + "each street with a " + reg.cornerL.breakM + " m break at the corner (" + reg.cornerL.clause
        + "); a courtyard scheme is a frontage row plus a rear row and cannot carry that orientation.";
    // The mirror. A seed carrying requiresFlankingDeclaration is authored FOR the
    // L: its unit count assumes the solver splits it across two legs. Laid out
    // untuned as one row across the site frontage those units fall well under the
    // Guidelines' unit-width floor, so the scheme is withheld without the
    // declaration that actually produces the L.
    if (s.requiresFlankingDeclaration && !declared)
      return "This is the Guidelines' corner L (" + reg.cornerL.clause + "), offered only when the front "
        + "doors are declared on the flanking street. Without that declaration these units would be laid "
        + "out as a single row across the site frontage, well under " + reg.cornerL.minUnitWidthM
        + " m each.";
    return null;
  }

  /* Builds one pathway entry under a DELEGATE schedule. The host district
     supplies the use and its channel; the delegate supplies every number, so
     eligibility, geometry and all clause citations come from the delegate and
     are labelled with it. The scenario is tagged with the delegate's district
     key, so refresh() re-verifies it against the delegate's rulepack too —
     a delegated house is checked as the house it legally is.
     Returns null if the delegate has no matching pathway, so the caller falls
     back to the ordinary host-district treatment rather than losing the row. */
  function delegatedEntry(pw, delegate, parcel, attrs, flat, hostKey, hostD) {
    const to = delegate.data === DATA ? "R1-1" : delegate.data.district;
    /* The host may donate an illustrative FORM while the delegate keeps every
       number. RM's lone single detached house is drawn to the §3.6 front
       building — the stepped gabled wings with the porch in the recess — so a
       house reads the same across the district whichever schedule sizes it.
       Only massingForm crosses; every setback, height, FSR and clause stays the
       delegate's. massingForm carries appliesToRole:"front", so it lands on the
       principal building and nothing else.
       NOTE this is not purely cosmetic: wings are a real subdivision, so foot
       and gfa describe the wings rather than the bounding rectangle. That
       under-claims the delegate's entitlement rather than over-claiming it, and
       is recorded in the change-log. */
    const donor = pw.form_from && hostD && hostD.regimes && hostD.regimes[pw.form_from];
    const donorForm = donor && donor.massingForm ? donor.massingForm : null;
    return withD(delegate, (DD) => {
      const dpw = (DD.pathways || []).find((p) => p.id === pw.id);
      if (!dpw) return null;
      const it = interpOf(parcel);
      const ev = CORE.evalPathway(dpw, attrs);
      const entry = { id: pw.id, name: pw.name, regime: pw.regime, clauses: pw.clauses,
        channel: pw.channel, status: ev.status,
        delegatedTo: to, delegateClauses: dpw.clauses,
        detail: (pw.note ? pw.note + " " : "")
          + "Evaluated under the " + to + " District Schedule §" + dpw.clauses + ".",
        relaxAvailable: Array.isArray(ev.relaxAvailable)
          ? JSON.parse(JSON.stringify(ev.relaxAvailable)) : [],
        unknowns: expandDerivedUnknowns(DD, attrs,
          ev.unknowns.map((u) => ({ attr: u.attr, label: u.label, clause: u.clause }))),
        fails: ev.fails.map((f) =>
          `${f.label || f.attr} is ${f.value} — needs ${f.req} (${to} §${f.clause})`),
        scenIdx: [] };
      if (!["outright", "conditional"].includes(ev.status)) return entry;
      let ty = (DD.typo || {})[dpw.id];
      const regKey = (dpw.form && DD.regimes[dpw.form]) ? dpw.form : "r32";
      if (!ty || !DD.regimes[regKey]) {
        entry.nofit = ["The " + to + " schedule models no massing for this use."];
        return entry;
      }
      let reg = DD.regimes[regKey];
      if (donorForm) {
        reg = { ...reg, massingForm: donorForm };
        /* The donated form stretches to the delegate's envelope on its own, and
           the delegate's seed is used AS AUTHORED — nothing is overridden here.
           The form's proportional values (wings[].widthFrac, ridgeFrac,
           entryAtFrac) divide whatever extent they are given, so the plan
           scales; the storey count stays the delegate's (2, the same as its own
           house); and the partial third storey the delegate carries lifts capY,
           which the wings' ridges then rise from — so the composition reaches
           the delegate's full height with the half-storey inside the roof,
           which is how the §3.6 reference carries a floor anyway.
           mk() charges that partial storey against the wings' floor area (see
           core.js), so the drawing and the numbers agree. */
      }
      const r = buildFor(DD, parcel, it, ty, reg, dpw);
      if (r.err) { entry.nofit = [r.err]; return entry; }
      entry.scenIdx.push(flat.length);
      flat.push(toAppScenario(pw.id, pw.name,
        to + " §" + dpw.clauses + " · delegated from " + hostKey + " §" + pw.clauses,
        r, parcel, regKey, dpw.id, ty, to, donorForm ? hostKey : null));
      return entry;
    });
  }

  // ------------------------------------------------ pathway -> scenarios
  // Runs inside withD(pack, …): CORE reads the pack's bundle, D is pack.data.
  function scenarioList(parcel, attrs, pack, D) {
    const it = interpOf(parcel);
    const dk = D === DATA ? "R1-1" : D.district;
    const flat = [];
    const paths = [];
    const ur = CORE.unitRange(attrs.area, it.frontage);
    for (const pwid of pack.menu) {
      const pw = D.pathways.find((p) => p.id === pwid);
      if (!pw) continue;
      /* CROSS-SCHEDULE DELEGATION. RM 2.2.12 permits a single detached house
         (with or without a secondary suite) as the ONLY principal building, but
         hands the density, form and placement rules to the R1-1 District
         Schedule; 2.2.5 does the same for a laneway house. The RM pathway
         therefore carries a channel and no form, and nothing could be drawn.
         Where the rulepack names a delegate, the whole evaluation runs under
         that schedule instead — which is what "governs entirely" means, and is
         NOT a violation of the keep-districts-separate rule: the by-law itself
         points here, rather than RM borrowing a neighbour's numbers. */
      const delegate = pw.delegates_to && packs[pw.delegates_to];
      if (delegate) {
        const entry = delegatedEntry(pw, delegate, parcel, attrs, flat, dk, D);
        if (entry) { paths.push(entry); continue; }
      }
      const ev = CORE.evalPathway(pw, attrs);
      const entry = { id: pwid, name: pw.name, regime: pw.regime, clauses: pw.clauses,
        channel: pw.channel, status: ev.status,
        detail: ev.detail || derivedGateDetail(D, attrs, ev.unknowns),
        // engine contract (docs/02_schemas.md): relaxAvailable is RelaxRef[] —
        // non-empty only when every failed gate carries a relaxRef.
        relaxAvailable: Array.isArray(ev.relaxAvailable)
          ? JSON.parse(JSON.stringify(ev.relaxAvailable)) : [],
        unknowns: expandDerivedUnknowns(D, attrs,
          ev.unknowns.map((u) => ({ attr: u.attr, label: u.label, clause: u.clause }))),
        fails: ev.fails.map((f) => `${f.label || f.attr} is ${f.value} — needs ${f.req} (§${f.clause})`),
        scenIdx: [] };
      const routeAttr = pw.routing && pw.routing.unit_count_attr;
      if (routeAttr && unknownFact(attrs[routeAttr])) {
        entry.status = "unknown";
        entry.unknowns.push({ attr: routeAttr,
          label: (D.attr_label && D.attr_label[routeAttr]) || routeAttr,
          clause: (D.declarables && D.declarables[routeAttr] && D.declarables[routeAttr][1]) || pw.clauses });
        entry.detail = "The rulepack needs " + routeAttr + " to select the applicable form regime.";
      }
      // a geometry-tier data gap (e.g. contextual front yard) is Data needed,
      // never "does not fit" — route it into the declaration flow
      const needData = (r) => {
        if (!r.needAttr) return false;
        entry.status = "unknown";
        if (!entry.unknowns.some((u) => u.attr === r.needAttr))
          entry.unknowns.push({ attr: r.needAttr,
            label: (D.attr_label && D.attr_label[r.needAttr]) || r.needAttr, clause: r.clause || "" });
        if (!entry.detail) entry.detail = r.err;
        return true;
      };
      // A pathway whose every failed gate the Director of Planning may relax
      // (relaxAvailable: R1-1 §3.2.2.9 reduces the minimum site area and
      // frontage for a dwelling use) is modelled too, with the same form
      // rules, so a small or narrow lot shows the rulepack's own massing; it
      // stays "fail" (ineligible as of right) and its scenarios say they need
      // that relaxation. MODELS.defaultScenario draws one only when nothing is
      // eligible outright or conditionally.
      const relaxable = ev.status === "fail" && entry.relaxAvailable.length > 0;
      if (["outright", "conditional"].includes(ev.status) || relaxable) {
        if (entry.status === "unknown") { paths.push(entry); continue; }
        const scenarioSet = (D.scenarios || []).filter((s) => s.id !== "ai"
          && (s.pathway ? s.pathway === pwid : pw.special === "UNITRANGE" || pw.geometry_model === true));
        if (pw.special === "UNITRANGE" || scenarioSet.length) {
          const regKey = pw.form || "r31";
          const regU = D.regimes[regKey];
          // unit machinery is regime-scoped (ladder / units-per-ha / fixed cap)
          const urp = CORE.unitRangeFor ? CORE.unitRangeFor(regU, attrs.area, it.frontage) : ur;
          for (const s of scenarioSet) {
            const rng = s.rental ? urp.rental : urp.strata;
            if (!(rng && s.units >= rng[0] && s.units <= rng[1])) continue;
            const gate = seedGate(s, regU, attrs);
            if (gate) { entry.nofit = (entry.nofit || []).concat(s.title + ": " + gate); continue; }
            const r = buildFor(D, parcel, it, s, regU, pw);
            if (r.err) { if (!needData(r)) entry.nofit = (entry.nofit || []).concat(s.title + ": " + r.err); continue; }
            entry.scenIdx.push(flat.length);
            flat.push(toAppScenario(pwid + "-" + s.id, s.title,
              (regU.label || ("§" + pw.clauses)).split("·")[0].trim() + " · " + (s.rental ? "all-rental" : "strata"),
              r, parcel, regKey, pwid, s, dk));
          }
          if (!entry.scenIdx.length && ev.status !== "unknown" && !urp.strata && !urp.rental)
            entry.fails.push("No unit count satisfies the site bands (§"
              + ((regU && regU.clUnits) || "3.1.2.1-3") + ").");
        } else {
          const ty = D.typo[pwid];
          if (ty) {
            // regime is pathway-scoped: RT/R1-1 route to r32; RM regimes are per-use
            const regKey2 = (pw.form && D.regimes[pw.form]) ? pw.form : "r32";
            // parity with the workbench, which gates its typo seeds too; inert
            // for every regime that defines no cornerL
            const gate2 = seedGate(ty, D.regimes[regKey2], attrs);
            if (gate2) entry.nofit = (entry.nofit || []).concat(gate2);
            else {
              const r = buildFor(D, parcel, it, ty, D.regimes[regKey2], pw);
              if (r.err) { if (!needData(r)) entry.nofit = [r.err]; }
              else {
                entry.scenIdx.push(flat.length);
                flat.push(toAppScenario(pwid, pw.name, "§" + pw.clauses + " · " + ev.status,
                  r, parcel, regKey2, pwid, ty, dk));
              }
            }
          }
        }
        if (relaxable) {
          const refs = entry.relaxAvailable.map((ref) => "§" + ref.clause).join(", ");
          for (const idx of entry.scenIdx) {
            flat[idx].relaxation = entry.relaxAvailable;
            flat[idx].relaxedGates = ev.fails.map((f) => f.clause);
            flat[idx].tagline = flat[idx].tagline.replace(/ · fail$/, "") + ` · needs the Director's relaxation (${refs})`;
            markRelaxed(flat[idx]);
          }
        }
      }
      paths.push(entry);
    }
    return { flat, paths, unitRange: ur };
  }

  function combinedStatus(ev, g) {
    if (ev.status === "fail") return ["Ineligible", "bad"];
    if (ev.status === "unknown") return ["Data needed", "cond"];
    if (ev.status === "legislative") return ["Legislative", "dim"];
    if (ev.status === "rezoning") return ["Rezoning channel", "cond"];
    if (g.status === "nofit") return ["Passes on paper · fails in geometry", "bad"];
    if (g.status === "fit") return ["Both screens pass", "ok"];
    if (g.status === "locked") return ["Awaiting interpretation", "cond"];
    return ["Eligible · form not modelled", "dim"];
  }

  function atlas(parcel, attrs, D) {
    const it = interpOf(parcel);
    return D.pathways.map((pw) => {
      const ev = CORE.evalPathway(pw, attrs);
      const g = CORE.geoScreen(parcel, it, pw.id);
      const [text, cls] = combinedStatus(ev, g);
      return { name: pw.name, cat: pw.cat, common: pw.common, clauses: pw.clauses, text, cls };
    });
  }

  // ------------------------------------------------ public entry
  // ctx (optional): plan mode's pre-fetched map context — see contextRows. With
  // it the call is self-contained: no per-site cache, no JIT docket.
  async function enhance(site, proj, declared, ctx) {
    const pack = await loadPack(site.district);
    if (!pack) return { classified: false, novelty: ["district " + site.district + " has no compiled rulepack"] };
    let prepared;
    if (ctx) prepared = await prepare(site, proj, ctx);
    else {
      const key = site.district + "|" + siteKey(site);
      if (!cache || cache.key !== key) { cache = await prepare(site, proj); cache.key = key; }
      prepared = cache;
    }
    let base = prepared.parcel;
    if (!base.cached && prepared.jit)      // adopt the validated JIT interpretation
      base = { ...base,
        attrs: { ...base.attrs, frontage: prepared.jit.frontage },
        cached: { classes: prepared.jit.classes, theta: prepared.jit.theta,
                  prov: "jit", frontage: prepared.jit.frontage } };
    if (!base.cached)
      return { classified: false, novelty: prepared.novelty, canJit: !ctx,
        simplification: prepared.simplification, mapNotes: prepared.notes || [] };
    const overrides = Object.fromEntries(
      Object.entries(declared || {}).filter(([, v]) => v !== "unknown"));
    return withD(pack, (D) => {
      const attrs = deriveContext(D, base, { ...base.attrs, ...overrides }, interpOf(base));
      const parcel = { ...base, attrs };
      const r = scenarioList(parcel, attrs, pack, D);
      return { classified: true, parcel, attrs, novelty: [],
        scenarios: r.flat, pathways: r.paths, unitRange: r.unitRange,
        atlas: atlas(parcel, attrs, D), schedLabel: pack.schedLabel,
        simplification: prepared.simplification, mapNotes: prepared.notes || [],
        jit: prepared.jit ? { method: prepared.jit.method, frontage: prepared.jit.frontage } : null,
        docket: prepared.docket || [] };
    });
  }

  return { enhance, edit, refresh, reform, supports, declarables, jit };
})();

if (typeof module !== "undefined") module.exports = window.R11;
