/* Planning Mode v2 (window.PLAN) — arbitrary-polygon study area -> per-parcel
   baseline under current regulations -> ledger of tracked operations.

   Contract with app.js: setMode calls PLAN.onMode, map clicks in plan mode
   route to PLAN.mapClick, drawMap composes PLAN.layers(). Everything else
   (panel DOM, keyboard, fetches) is owned here. Classic-script top-level
   bindings from app.js (map, S, deck, CAT_COLORS, hesc, pointInRing, drawMap)
   are in the shared global lexical scope and used directly.

   Honesty contract: capacity numbers are regulatory envelopes (capacity
   diagrams). What is DRAWN on a parcel is the district rulepack's default
   pathway, built by the same deterministic engine as site mode (r11.js /
   c2c.js) from the parcel's own edge classification — R1-1 shows its laneway-
   house pathway; a district with no compiled rulepack, or a lot the engine
   cannot classify or fit, shows its translucent envelope tagged "processing".
   Provenance tier is per-parcel (verified / estimate / placeholder) and
   estimate/placeholder parcels are visually hatched down. The model only
   PROPOSES ops; the user applies; the server computes deterministically. */

window.PLAN = (() => {
  const P = {
    active: false,
    drawing: false, draft: [],
    subDrawing: false, sub: null, subDraft: [],
    plan: null,          // computed payload from the server
    showBase: false,
    picked: new Set(),   // pids toggled by clicking parcels (manual op scope)
    picking: false,      // pick mode: plain clicks toggle lots instead of inspecting them
    proposals: null,     // last interpret result
    busy: false,
    gen: 0,              // plan-identity generation — stale async responses are dropped
    models: new Map(),   // `${pid}|${district}` -> engine result (see buildModels)
    context: null,       // engine map context for the open plan (fetched once)
    modelsBusy: false, modelsDone: 0, modelsTotal: 0, modelsFailed: null,
    sel: null,           // { pid, district, bi } — the building wearing the gizmo
    inspect: null,       // { pid, district } — the lot open in the site panel (app.js inspector)
    modelsRev: 0,        // bumped when a model is edited in place (draw caches key on it)
    fabric: null,        // existing buildings in and around the area (fabric.js), split by lot
    fabricFor: null,     // plan id the fabric was fetched for (or is being fetched for)
  };

  const $ = (id) => document.getElementById(id);
  const fmtK = (v) => Math.abs(v) >= 10000 ? (v / 1000).toFixed(1) + "k" : Math.round(v).toLocaleString();
  const SLATE = [178, 186, 198];
  const TIER_ALPHA = { verified: 235, custom: 220, estimate: 165, placeholder: 120 };

  function catColor(district) {
    const cat = (district || "").split("-")[0].replace(/\d+$/, "");
    const hex = CAT_COLORS[cat] || CAT_COLORS[(district || "").split("-")[0]] || "#b0b8c4";
    return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
  }

  // ------------------------------------------------------------- default buildings
  // Every parcel in a district with a compiled rulepack is drawn as that
  // rulepack's default pathway (R1-1: its laneway-house pathway), built by the
  // same deterministic engine as site mode — the engine plumbing is shared with
  // parcel mode's neighbouring-lots view in models.js (window.MODELS). A
  // district with no rulepack, or a lot the engine cannot classify or fit,
  // stays a translucent envelope tagged "processing". Capacity numbers stay
  // the envelope's: the model is the reviewed form, not a capacity claim.
  const modelKey = MODELS.modelKey;
  const activeDistrict = (p) => (P.showBase ? p.district_base : p.district);
  const modelOf = (p) => P.models.get(modelKey(p, activeDistrict(p)));

  // ------------------------------------------------------------- building selection (gizmo)
  // Click a lot's model to select one of its buildings: the gumball from
  // gizmo.js appears on that lot only, and every move goes through the engine's
  // own edit, as in site mode. Clicking another lot's building moves the gumball
  // there; an edited placement stays with the model while the plan is open.
  // for app.js's deck-level hover: cursor, tooltip and highlight key of a plan2
  // object. The tip is one short line — lot, district, what is drawn on it;
  // the numbers and verdicts live in the inspector a click away.
  function hoverInfo(obj, layerId) {
    if (layerId.startsWith("plan2-fabric-standing") && obj.b) {
      const p = P.plan.parcels.find((x) => x.pid === obj.b.pid);   // the lot holding its centre
      if (p) return { cursor: "", tip: hesc(`${p.address} · ${activeDistrict(p)} · existing building as massing — ` +
        `${standingWhy(p)} · ${FABRIC.describe(obj.b)}`) };
    }
    if (layerId.startsWith("plan2-fabric")) return obj.b ? { cursor: "", tip: hesc(FABRIC.describe(obj.b)) } : null;
    const p = obj && (obj.p || obj);
    if (!p || !p.pid) return null;
    const m = modelOf(p);
    const movable = layerId === "plan2-models" && m && m.status === "built" && editable(m.sc);
    const district = P.showBase ? p.district_base
      : p.district + (p.district !== p.district_base ? ` (was ${p.district_base})` : "");
    const drawn = m && m.status === "built"
      ? m.pathway.name + (m.engineStatus ? ` (${m.engineStatus.label})` : "")
        + (m.relaxation ? ` (needs the Director's relaxation, ${m.relaxation.map((x) => "§" + x.clause).join(", ")})` : "")
      : "processing";
    return { cursor: movable ? "pointer" : "",
      tip: hesc(`${p.address} · ${district} · ${drawn}`),
      planKey: layerId === "plan2-models" && obj.bi != null ? `${p.pid}|${obj.bi}` : null };
  }
  // why a lot shows its existing building instead of a rule massing
  function standingWhy(p) {
    const m = modelOf(p), d = activeDistrict(p);
    if (!m) return "no rule massing yet";
    if (/no compiled rulepack/.test(m.reason)) return d === "CD-1" ? "the CD-1 site-specific by-law is not modelled"
      : `${d} has no rulepack or Atlas massing`;
    const reason = m.reason.slice(0, 110) + (m.reason.length > 110 ? "…" : "");
    // the engine read the lot and answered (nothing eligible / nothing fits): its verdict, not a failure
    if (/^no pathway /.test(m.reason)) return `${d} rules: ${reason}`;
    return "no rule massing fits (" + reason + ")";
  }
  function selectBuilding(p, bi) {
    const m = modelOf(p);
    if (!m || m.status !== "built" || !editable(m.sc)) return false;
    const next = { pid: p.pid, district: activeDistrict(p), bi };
    if (P.sel && P.sel.pid === next.pid && P.sel.bi === next.bi && P.sel.district === next.district) return true;
    P.sel = next;
    syncPlanGizmo();
    drawMap();
    return true;
  }
  function syncPlanGizmo() {
    const m = P.sel && P.models.get(modelKey({ pid: P.sel.pid }, P.sel.district));
    if (!P.active || !P.plan || !m || m.status !== "built" || !editable(m.sc)) { P.sel = null; GIZMO.clear(); return; }
    const refresh = () => {
      MODELS.refreshModel(m, S.proj); P.modelsRev++;
      // the inspected lot's dimension annotations follow the moved building
      if (P.inspect && S.scenarios && S.scenarios.scenarios[S.selected] === m.sc) mapLL(m.sc);
      drawMap();
    };
    GIZMO.setTarget({ sc: m.sc, bi: P.sel.bi, onChange: refresh,
      onEnd: () => {
        map.getCanvas().style.cursor = "grab"; refresh();
        // the inspected lot's panel (stats, clause verdicts) follows the edit
        if (P.inspect && P.inspect.pid === P.sel?.pid && S.scenarios && S.scenarios.scenarios[S.selected] === m.sc) renderSelected();
      } });
  }

  // ------------------------------------------------------------- lot inspector
  // A plain click on a lot opens it in the ordinary site panel (app.js
  // inspectPlanLot runs the ordinary site pipeline for it): pathways with
  // eligibility, clause verdicts, Adjust. The lot stays part of the plan — the
  // plan keeps drawing it, and adoptScenario makes the panel's selected
  // scenario THE model the plan draws, so a pathway picked in the panel or a
  // gizmo move is what the plan shows and what the verdicts judge.
  function inspectLot(parcel, bi) {
    const m = modelOf(parcel);
    const district = activeDistrict(parcel);
    const same = P.inspect && P.inspect.pid === parcel.pid && P.inspect.district === district;
    if (bi != null && m && m.status === "built" && editable(m.sc)) P.sel = { pid: parcel.pid, district, bi };
    else if (!same || bi == null) P.sel = null;
    syncPlanGizmo(); drawMap();
    if (same) return;
    P.inspect = { pid: parcel.pid, district };
    inspectPlanLot(parcel, m && m.status === "built"
      ? { pathwayId: m.pathway && m.pathway.id, scenarioId: m.sc.id } : null);
  }
  function closeInspector() {
    if (!P.inspect) return;
    P.inspect = null;
    leavePlanLot();
  }
  const inspected = () => P.inspect;
  // called by app.js renderSelected: the panel's selected scenario becomes the
  // inspected lot's model (a gizmo edit made before inspection is carried over)
  function adoptScenario(sc) {
    if (!P.inspect || !P.plan || !sc || !(sc.r11 || sc.c2c || sc.det || sc.atlas || sc.existing)) return;
    const key = modelKey({ pid: P.inspect.pid }, P.inspect.district);
    let m = P.models.get(key);
    if (m && m.status === "built" && m.sc === sc) return;
    // a C-2 family / I-2 model moved on the map before the lot was inspected:
    // the panel takes that edited scenario instead of its fresh one
    if (m && m.status === "built" && m.sc.id === sc.id && m.sc.plate && m.sc.plate.edited
        && !(sc.plate && sc.plate.edited) && S.scenarios && S.scenarios.scenarios[S.selected] === sc) {
      S.scenarios.scenarios[S.selected] = m.sc;
      mapLL(m.sc); renderSelected();
      return;
    }
    const pathway = sc.existing ? { id: "existing", name: "Existing building" }
      : ((S.r11 && S.r11.pathways) || []).find((pw) => pw.id === S.r11path)
      || (m && m.pathway) || { id: S.r11path, name: sc.label };
    if (m && m.status === "built" && m.sc.r11 && sc.r11 && m.sc.id === sc.id
        && m.sc.r11.edited && !sc.r11.edited) {
      sc.r11.res = m.sc.r11.res; sc.r11.edited = true; R11.refresh(sc);
    }
    if (m && m.status === "built" && ATLAS.adoptEdits(sc, m.sc)) mapLL(sc);
    if (!m || m.status !== "built") m = { status: "built" };
    m.engine = sc.existing ? "existing" : sc.c2c ? "c2c" : sc.det ? sc.det.engine : "r11";
    m.pathway = pathway; m.sc = sc; m.relaxation = sc.relaxation || null;
    m.engineStatus = sc.existing ? { level: "existing", label: "as built — estimate", district: P.inspect.district }
      : S.r11 && S.r11.status && S.r11.status.level !== "reviewed" ? S.r11.status : null;
    MODELS.refreshModel(m, S.proj);
    P.models.set(key, m);
    P.modelsRev++;
    if (P.sel && P.sel.pid === P.inspect.pid && !(placedOf(sc) && placedOf(sc)[P.sel.bi])) P.sel = null;
    syncPlanGizmo(); renderTiers(); drawMap();
  }

  async function ensureContext(plan) {
    if (P.context && P.context.planId === plan.id) return P.context;
    const r = await fetch(`/api/plan/${plan.id}/context`, { method: "POST" });
    const out = await r.json();
    if (!r.ok) throw new Error(out.error || "context fetch failed");
    P.context = { planId: plan.id, ...MODELS.prepareContext(out.context, S.proj) };
    // with the neighbouring parcels known, the outline no longer takes in a lot the plan left out
    if (out.outline && P.plan && P.plan.id === plan.id) { P.plan.outline = out.outline; drawMap(); }
    return P.context;
  }

  // Existing buildings within fabric.py's margin of the study area, fetched once
  // per plan and only when something draws them: "surrounding buildings"
  // (outside the plan's lots), "view existing fabric" (on them), or a lot no
  // rule massing reaches, which shows its own building (standingLayers).
  const hasPending = () => P.plan.parcels.some((p) => { const m = modelOf(p); return m && m.status !== "built"; });
  // the study area's centre and a radius covering it plus the fabric margin (the nearby trees)
  function extent() {
    if (!P.plan || !P.plan.polygon || P.plan.polygon.length < 3) return null;
    const ring = P.plan.polygon, xs = ring.map((q) => q[0]), ys = ring.map((q) => q[1]);
    const lng = (Math.min(...xs) + Math.max(...xs)) / 2, lat = (Math.min(...ys) + Math.max(...ys)) / 2;
    const dx = (Math.max(...xs) - Math.min(...xs)) * 111320 * Math.cos(lat * Math.PI / 180);
    const dy = (Math.max(...ys) - Math.min(...ys)) * 110540;
    return { lng, lat, radius: Math.min(650, Math.hypot(dx, dy) / 2 + 150), key: "plan|" + P.plan.id };
  }
  async function ensureFabric() {
    const plan = P.plan;
    if (plan && S.show.trees && typeof loadTrees === "function") loadTrees();
    if (!plan || P.fabricFor === plan.id || !(S.show.context || P.showExisting || hasPending())) return;
    P.fabricFor = plan.id; P.fabric = null;
    try {
      const r = await fetch(`/api/plan/${plan.id}/fabric`, { method: "POST" });
      const out = await r.json();
      if (!r.ok) throw new Error(out.error || "building fetch failed");
      if (P.plan?.id !== plan.id) return;
      if (!S.proj) S.proj = out.proj;
      const f = FABRIC.prepare(out, S.proj);
      f.outside = f.facesLL.filter((d) => !d.b.pid);
      f.inside = f.facesLL.filter((d) => d.b.pid);
      f.outsideEdges = f.edgesLL.filter((d) => !d.b.pid);
      f.insideEdges = f.edgesLL.filter((d) => d.b.pid);
      P.fabric = f;
      renderTiers(); drawMap();
    } catch (err) {
      if (P.plan?.id !== plan.id) return;
      P.fabricFor = null;
      status(`<b>existing buildings: ${hesc(err.message)}</b>`);
    }
  }

  // Builds the missing models for the open plan, a few parcels per frame so the
  // map keeps responding. Re-entrant and idempotent; abandoned when the plan
  // changes underneath it, and not retried after a context failure until the
  // plan changes.
  async function buildModels() {
    if (!P.plan || P.modelsBusy || P.modelsFailed === P.plan.id) return;
    const plan = P.plan, gen = P.gen;
    if (!S.proj) S.proj = plan.proj;   // metric frame constants, same in every server response
    const items = [];
    for (const p of plan.parcels)
      for (const district of new Set([p.district_base, p.district]))
        if (!P.models.has(modelKey(p, district))) items.push({ p, district });
    if (!items.length) return;
    P.modelsBusy = true; P.modelsDone = 0; P.modelsTotal = items.length;
    renderTiers();
    try {
      const ctx = await ensureContext(plan);
      await MODELS.buildAll(items, ctx, S.proj, P.models, {
        cancelled: () => gen !== P.gen || !P.plan || P.plan.id !== plan.id,
        onProgress: (done) => { P.modelsDone = done; renderTiers(); drawMap(); },
      });
    } catch (err) {
      P.modelsFailed = plan.id;
      if (gen === P.gen) status(`<b>default buildings: ${hesc(err.message)}</b>`);
    } finally {
      P.modelsBusy = false;
      if (gen === P.gen && P.plan) { renderTiers(); drawMap(); ensureFabric(); setTimeout(buildModels, 0); }
    }
  }

  // ------------------------------------------------------------- mode + hints
  function onMode(on) {
    P.active = on;
    // (shift-click picks lots for a manual op's scope: the map's shift+drag
    // box zoom, which would swallow that click, is off in every mode — app.js)
    if (!on) {
      P.subDrawing = false; P.subDraft = []; P.sel = null; GIZMO.clear(); P.inspect = null;
      P.picking = false;
      setDrawing(false);
      return;
    }
    refreshPlanList();
    // restore the last open plan across reloads — continuity is the point
    const last = localStorage.getItem("zl_last_plan");
    if (!P.plan && last && !P._restoreTried) {
      P._restoreTried = true;
      loadPlan(last).then(() => { if (!P.plan) beginDraw(); });
      return;
    }
    if (!P.plan) beginDraw();
    else renderPanel();
  }

  function beginDraw() {
    P.draft = []; setDrawing(true);
    status("Click the map to place the first corner of your study area.");
    drawMap();
  }

  function setDrawing(onOff) {
    P.drawing = onOff;        // (a double-click closes the polygon; the map never zooms on one — app.js)
  }

  function status(html) { $("planMeta").innerHTML = html; }

  // ------------------------------------------------------------- map input
  function mapClick(lng, lat, point, shift) {
    if (P.subDrawing) { P.subDraft.push([lng, lat]); renderSubState(); drawMap(); return; }
    if (P.drawing) {
      P.draft.push([lng, lat]);
      status(P.draft.length < 3
        ? `${P.draft.length} corner${P.draft.length > 1 ? "s" : ""} — keep clicking.`
        : `${P.draft.length} corners — <b>double-click / Enter</b> to close.`);
      drawMap();
      return;
    }
    if (!P.plan) return;
    // in pick mode (manual op's "pick parcels" button), or with shift held, a
    // click toggles the lot for the op's scope; otherwise a plain click on a
    // lot opens it in the site panel (and, on a building, puts the gumball on
    // it); a click on a gizmo handle (a drag that did not move) keeps the lot
    // under inspection; a click outside every lot closes the inspector
    if (P.picking || shift) { togglePick(lng, lat); return; }
    if (point && P.sel && overlay.pickObject({ x: point.x, y: point.y, radius: 8, layerIds: ["gizmo-handles"] })) {
      // a handle click that did not drag still opens (or keeps) the selected
      // building's lot in the inspector — the move square sits on the building
      const selP = P.plan.parcels.find((p) => p.pid === P.sel.pid);
      if (selP) inspectLot(selP, P.sel.bi);
      return;
    }
    const hit = point && overlay.pickObject({ x: point.x, y: point.y, radius: 3, layerIds: ["plan2-models"] });
    const hitP = hit && hit.object && hit.object.p && hit.object.p.pid ? hit.object.p : null;
    const parcel = hitP || P.plan.parcels.find((p) => pointInRing([lng, lat], p.ring));
    if (!parcel) { closeInspector(); return; }
    inspectLot(parcel, hitP && hit.object.bi != null ? hit.object.bi : null);
  }

  function togglePick(lng, lat) {
    for (const p of P.plan.parcels) {
      if (pointInRing([lng, lat], p.ring)) {
        if (P.picked.has(p.pid)) P.picked.delete(p.pid); else P.picked.add(p.pid);
        refreshPickUI();
        drawMap();
        return;
      }
    }
  }
  // pick mode: the manual operation's own way of choosing an exact set of lots
  // on the map (plain clicks toggle them; the inspector stays closed meanwhile)
  function setPicking(on) {
    P.picking = !!on && !!P.plan;
    if (P.picking) { closeInspector(); $("planManual").hidden = false; }
    map.getCanvas().style.cursor = P.picking ? "crosshair" : "";
    refreshPickUI();
  }
  // the manual block's "where" options and pick row follow the picked set
  // without re-rendering the block, so values typed into the action survive
  function refreshPickUI() {
    const man = $("planManual");
    const sel = man.querySelector("#mSel");
    if (!sel) { if (P.plan) renderManual(); return; }
    const cur = sel.value;
    let opt = sel.querySelector('option[value="parcels"]');
    if (P.picked.size) {
      if (!opt) { opt = document.createElement("option"); opt.value = "parcels"; sel.appendChild(opt); }
      opt.textContent = `${P.picked.size} picked parcels`;
      sel.value = (cur === "parcels" || P.picking) ? "parcels" : cur;
    } else if (opt) {
      opt.remove();
      if (cur === "parcels") sel.value = "region";
    }
    const btn = man.querySelector("#mPickBtn"), st = man.querySelector("#mPickState");
    if (btn) { btn.textContent = P.picking ? "✓ done picking" : "⌖ pick parcels"; btn.classList.toggle("on", P.picking); }
    if (st) st.textContent = P.picking
      ? `click lots on the map to add or remove them · ${P.picked.size} picked · Esc ends`
      : (P.picked.size ? `${P.picked.size} picked` : "or shift-click lots on the map");
  }
  // from the inspector's bar: this lot joins the picked set and the manual
  // operation opens on it, so an op can be written for the lot just inspected
  function pickInspected() {
    if (!P.inspect) return;
    P.picked.add(P.inspect.pid);
    closeInspector();
    $("planManual").hidden = false;
    refreshPickUI();
    const sel = $("planManual").querySelector("#mSel");
    if (sel) sel.value = "parcels";
    drawMap();
    $("planManual").scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function closePolygon() {
    if (P.subDrawing) {
      if (P.subDraft.length >= 3) { P.sub = [...P.subDraft]; }
      P.subDrawing = false; P.subDraft = [];
      setDrawing(P.drawing);
      renderSubState(); renderManual(); drawMap();
      return;
    }
    if (P.drawing && P.draft.length >= 3) createPlan([...P.draft]);
  }

  function cancelDraw() {
    if (P.subDrawing) { P.subDrawing = false; P.subDraft = []; setDrawing(P.drawing); renderSubState(); drawMap(); return; }
    if (P.drawing) beginDraw();
  }

  document.addEventListener("keydown", (ev) => {
    if (!P.active) return;
    if (ev.key === "Enter" && (P.drawing || P.subDrawing) &&
        ev.target.tagName !== "TEXTAREA" && ev.target.tagName !== "INPUT") {
      ev.preventDefault(); closePolygon();
    }
    if (ev.key === "Escape") {
      if (P.inspect) closeInspector(); else if (P.picking) setPicking(false); else cancelDraw();
    }
  });
  // registered once here (plan.js loads after app.js so `map` exists)
  map.on("dblclick", (e) => {
    if (!P.active || (!P.drawing && !P.subDrawing)) return;
    e.preventDefault();
    closePolygon();
  });

  // ------------------------------------------------------------- server io
  async function createPlan(polygon) {
    setDrawing(false);
    status("loading parcels + baseline under current regulations…");
    const gen = ++P.gen;
    try {
      const r = await fetch("/api/plan", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ polygon }),
      });
      const out = await r.json();
      if (gen !== P.gen) return;   // user moved on while we were loading
      if (!r.ok) { status(`<b>${hesc(out.error || "plan failed")}</b> — Esc to redraw`); setDrawing(true); return; }
      adopt(out); P.picked.clear(); P.picking = false; P.proposals = null; P.showBase = false;
      P.models.clear(); P.context = null; P.modelsFailed = null; P.sel = null; GIZMO.clear();
      P.fabric = null; P.fabricFor = null;
      closeInspector();
      $("planShowBase").checked = false;
      localStorage.setItem("zl_last_plan", out.id);
      renderPanel(); drawMap();
      buildModels(); ensureFabric();
    } catch (err) {
      if (gen !== P.gen) return;
      status(`<b>error: ${hesc(err.message)}</b> — Esc to redraw`); setDrawing(true);
    }
  }

  // The plan as the server sent it, its ledger kept aside. The panel's edits
  // change P.plan.ops before the server has seen them; a write it refuses goes
  // back to this ledger. Left in P.plan.ops, a refused op is sent again with
  // every later write and refuses them all ("op 1: …" whatever is added next).
  let _ledger = "[]", _refusals = 0;
  function adopt(out) { P.plan = out; _ledger = JSON.stringify(out.ops || []); }

  // ledger writes are serialized: rapid toggles queue behind the in-flight PUT
  // (each write sends the CURRENT ops array, so the last state always wins in
  // order), and a response for a plan we've since left is dropped
  let _opsChain = Promise.resolve();
  function pushOps() {
    const planId = P.plan?.id, gen = P.gen, refusals = _refusals;
    if (!planId) return;
    _opsChain = _opsChain.then(async () => {
      // (an edit queued behind a refused write went back with it)
      if (gen !== P.gen || P.plan?.id !== planId || refusals !== _refusals) return;
      status("recomputing scenario…");
      const refused = (html) => {
        _refusals++;
        P.plan.ops = JSON.parse(_ledger);
        renderLedger();
        status(`<b>${html}</b>`);
      };
      try {
        const r = await fetch(`/api/plan/${planId}/ops`, {
          method: "PUT", headers: { "content-type": "application/json" },
          body: JSON.stringify({ ops: P.plan.ops }),
        });
        const out = await r.json();
        if (gen !== P.gen || P.plan?.id !== planId) return;
        if (!r.ok) { refused(hesc(out.error || "op rejected")); return; }
        adopt(out);
        renderPanel(); drawMap();
        buildModels();   // rezoned parcels need the new district's model
      } catch (err) {
        if (gen === P.gen && P.plan?.id === planId) refused(`error: ${hesc(err.message)}`);
      }
    });
    return _opsChain;
  }

  async function loadPlan(id) {
    status("loading plan…");
    const gen = ++P.gen;
    try {
      const r = await fetch(`/api/plan/${id}`);
      const out = await r.json();
      if (gen !== P.gen) return;
      if (!r.ok) { status(hesc(out.error || "not found")); return; }
      adopt(out); P.picked.clear(); P.picking = false; P.proposals = null; P.showBase = false;
      P.models.clear(); P.context = null; P.modelsFailed = null; P.sel = null; GIZMO.clear();
      P.fabric = null; P.fabricFor = null;
      closeInspector();
      P.draft = []; setDrawing(false);     // a plan opened from the list ends any draw in progress
      $("planShowBase").checked = false;
      localStorage.setItem("zl_last_plan", out.id);
      renderPanel(); drawMap();
      buildModels(); ensureFabric();
      const xs = out.polygon.map((p) => p[0]), ys = out.polygon.map((p) => p[1]);
      map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]],
        { padding: { top: 90, left: 380, right: 40, bottom: 40 }, pitch: 45, duration: 900 });
    } catch (err) { if (gen === P.gen) status(`<b>error: ${hesc(err.message)}</b>`); }
  }

  async function refreshPlanList() {
    const el = $("planList");
    try {
      const out = await (await fetch("/api/plans")).json();
      if (!out.plans.length) { el.innerHTML = "none yet — draw an area above"; return; }
      el.innerHTML = out.plans.map((p) =>
        `<div class="planRow"><a href="#" data-load="${p.id}">${hesc(p.name)}</a>
         <span class="dim">${p.lots} lots · ${p.ops} ops</span>
         <button class="planDel" data-del="${p.id}" title="delete plan">×</button></div>`).join("");
    } catch (_) { el.textContent = "plan list unavailable"; }
  }
  $("planList").addEventListener("click", async (ev) => {
    const load = ev.target.closest("[data-load]");
    if (load) { ev.preventDefault(); loadPlan(load.dataset.load); return; }
    const del = ev.target.closest("[data-del]");
    if (del) {
      await fetch(`/api/plan/${del.dataset.del}`, { method: "DELETE" });
      if (P.plan?.id === del.dataset.del) closePlan();
      refreshPlanList();
    }
  });

  function closePlan() {
    localStorage.removeItem("zl_last_plan");
    P.gen++;
    if (S.show.iso) setIso(false);       // the isometric drew this plan: back to the map to draw another
    closeInspector();
    P.plan = null; P.proposals = null; P.picked.clear(); P.picking = false; P.sub = null;
    P.models.clear(); P.context = null; P.modelsFailed = null;
    P.fabric = null; P.fabricFor = null;
    P.sel = null; GIZMO.clear();
    renderPanel();
    beginDraw();
    refreshPlanList();
  }
  $("planClose").onclick = closePlan;

  // CSV export — per-parcel table for the spreadsheet-minded planner
  function exportCsv() {
    if (!P.plan) return;
    const head = "address,street,district_baseline,district_scenario,values_tier,lot_m2," +
      "baseline_gfa_m2,scenario_gfa_m2,existing_gfa_m2_est,changed_by_ops,default_pathway";
    const rows = P.plan.parcels.map((p) => {
      const scen = p.scen || p.base;
      const m = P.models.get(modelKey(p, p.district));
      return [p.address, p.street, p.district_base, p.district, p.tier, p.lot_m2,
        p.base.gfa, scen.gfa, p.existing_gfa ?? "", (p.changed_by || []).join(" "),
        m && m.status === "built" ? m.pathway.name + (m.engineStatus ? ` (${m.engineStatus.label})` : "")
          + (m.relaxation ? ` (needs the Director's relaxation ${m.relaxation.map((x) => "§" + x.clause).join(" ")}; not as of right)` : "")
          : "processing"]
        .map((v) => `"${String(v).replace(/"/g, "'")}"`).join(",");
    });
    download(`urban_form_plan_${P.plan.id}.csv`, [head, ...rows].join("\n"), "text/csv");
  }

  $("planCsv").onclick = exportCsv;

  // click the title to rename (persisted with the next ops write)
  $("planTitle").onclick = async () => {
    if (!P.plan) return;
    const name = prompt("Plan name", P.plan.name);
    if (!name || !name.trim() || name.trim() === P.plan.name) return;
    const r = await fetch(`/api/plan/${P.plan.id}/ops`, {
      method: "PUT", headers: { "content-type": "application/json" },
      body: JSON.stringify({ ops: P.plan.ops, name: name.trim() }),
    });
    if (r.ok) { adopt(await r.json()); renderPanel(); }
  };
  $("planTitle").style.cursor = "pointer";
  $("planTitle").title = "click to rename";

  // ------------------------------------------------------------- panel render
  function renderPanel() {
    const has = !!P.plan;
    $("planIntro").hidden = has;
    $("planBaseSec").hidden = !has;
    $("planIntentSec").hidden = !has;
    $("planLedgerSec").hidden = !has || !P.plan.ops.length;
    $("planListSec").hidden = has;
    $("planClose").hidden = !has;
    if (!has) { $("planTitle").textContent = "Planning mode"; status("draw a study area to begin"); return; }
    const a = P.plan.aggregate;
    $("planTitle").textContent = P.plan.name;
    status(`${a.lots} lots · ${(a.land_m2 / 10000).toFixed(2)} ha · ` +
      Object.entries(a.districts).sort((x, y) => y[1] - x[1]).slice(0, 3)
        .map(([d, n]) => `${d}&thinsp;×${n}`).join(" · "));
    const hasOps = P.plan.ops.some((o) => o.enabled !== false);
    const d = a.delta_gfa;
    $("planStats").innerHTML = `
      <div>Baseline GFA <b>${fmtK(a.baseline_gfa)} m²</b></div>
      <div>Baseline units <b>~${a.baseline_units_est.toLocaleString()}</b> <span class="dim">est.</span></div>
      ${hasOps ? `
      <div>Scenario GFA <b>${fmtK(a.scenario_gfa)} m²</b></div>
      <div>Scenario units <b>~${a.scenario_units_est.toLocaleString()}</b> <span class="dim">est.</span></div>
      <div>Δ capacity <b style="color:${d > 0 ? "#15803d" : d < 0 ? "#b91c1c" : "inherit"}">
        ${d > 0 ? "+" : ""}${fmtK(d)} m²</b></div>
      <div>Changed lots <b>${a.changed_lots}</b> / ${a.lots}</div>` : ""}
      ${a.existing_gfa != null ? `
      <div>Existing GFA <b>${fmtK(a.existing_gfa)} m²</b> <span class="dim">est.</span></div>
      <div>Unrealized uplift <b style="color:${a.uplift_gfa > 0 ? "#15803d" : "#b91c1c"}">
        ${a.uplift_gfa > 0 ? "+" : ""}${fmtK(a.uplift_gfa)} m²</b></div>` : ""}`;
    renderTiers();
    $("planShowBaseWrap").hidden = !hasOps;
    renderLedger();
    renderProposals();
    renderManual();
    renderSubState();
  }

  // provenance chips + default-building progress (also refreshed mid-build,
  // without re-rendering the manual-op form the user may be typing in)
  function renderTiers() {
    if (!P.plan) return;
    const a = P.plan.aggregate;
    const t = P.showBase
      ? P.plan.parcels.reduce((m, p) => (m[p.tier_base] = (m[p.tier_base] || 0) + 1, m), {})
      : (a.tiers || {});
    let pending = 0, noPack = 0, standing = 0, relaxed = 0;
    const drafts = {};      // lots drawn by a non-reviewed engine, by status label
    const stand = standingGeometry(P.plan.parcels.filter((p) => { const m = modelOf(p); return !m || m.status !== "built"; })).pids;
    for (const p of P.plan.parcels) {
      const m = modelOf(p);
      if ((!m || m.status !== "built") && stand.has(p.pid)) standing++;
      else if (!m || m.status !== "built") {
        pending++;
        if (m && /no compiled rulepack/.test(m.reason)) noPack++;
      } else {
        if (m.relaxation) relaxed++;
        if (m.engineStatus) {
          const k = `${m.engineStatus.district} ${m.engineStatus.label}`;
          drafts[k] = (drafts[k] || 0) + 1;
        }
      }
    }
    $("planTiers").innerHTML = [
      t.verified ? `<span class="chip ok" title="values transcribed from reviewed schedule PDFs">${t.verified} lots verified values</span>` : "",
      t.estimate ? `<span class="chip cond" title="citywide table estimates — verify against the schedule">${t.estimate} estimate</span>` : "",
      t.custom ? `<span class="chip info" title="user-set scenario values — not derived from any schedule">${t.custom} custom values</span>` : "",
      t.placeholder ? `<span class="chip bad" title="CD-1 site-specific bylaws — placeholder values, do not cite">${t.placeholder} CD-1 placeholder</span>` : "",
      P.modelsBusy ? `<span class="chip info" title="running the district rulepack engine on each parcel">default buildings ${P.modelsDone}/${P.modelsTotal}…</span>` : "",
      standing ? `<span class="chip cond" title="no rule massing reaches these lots (CD-1 by-laws are not modelled; nothing else fits) — each shows the building standing on it (2015 outline · 2009 LiDAR — estimate), not what the rules permit">${standing} existing building as massing</span>` : "",
      pending ? `<span class="chip cond" title="${noPack} in districts without a compiled rulepack; the rest the engine could not classify or fit — hover a lot for the reason">${pending} processing</span>` : "",
      relaxed ? `<span class="chip cond" title="nothing is eligible as of right on these lots; each shows the district rulepack's own form assuming the Director's relaxation (e.g. R1-1 §3.2.2.9) — advisory, not an entitlement">${relaxed} need relaxation</span>` : "",
      ...Object.entries(drafts).map(([k, n]) => `<span class="chip cond" title="drawn by a district engine that is not a reviewed core (districts/catalog.json) — not a verified result">${n} ${hesc(k)}</span>`),
    ].join("");
  }

  function opSummary(op) {
    const sel = op.selection, act = op.action;
    const where = { region: "whole area", polygon: "drawn sub-area",
      district: sel.district, street: sel.street,
      parcels: `${(sel.pids || []).length} picked parcels` }[sel.type];
    let what = "";
    if (act.type === "rezone") what = `→ ${act.to}`;
    else if (act.type === "street_setback") what = `front +${act.extra_m} m on ${act.street}`;
    else what = Object.entries(act.values).map(([k, v]) => `${k}=${v}`).join(" ");
    return { where, what };
  }

  function renderLedger() {
    const box = $("planOps");
    const notes = Object.fromEntries((P.plan.op_notes || []).map((n) => [n.op, n]));
    box.innerHTML = P.plan.ops.map((op, i) => {
      const { where, what } = opSummary(op);
      const n = notes[op.id];
      return `<div class="opCard ${op.enabled === false ? "off" : ""}">
        <label class="opOn"><input type="checkbox" data-op-toggle="${i}"
          ${op.enabled === false ? "" : "checked"}></label>
        <div class="opBody">
          <div class="opLabel">${hesc(op.label)}</div>
          <div class="dim">${hesc(where)} · ${hesc(what)}
            ${op.hold?.length ? ` · hold: ${op.hold.join(", ")}` : ""}</div>
          ${n ? `<div class="${n.parcels_changed ? "dim" : "opNoop"}">${n.parcels_changed} parcels changed${n.held_params ? ` · ${n.held_params} held` : ""}${n.parcels_changed ? "" : " — this op has no effect"}</div>` : ""}
          ${op.intent ? `<div class="opIntent">“${hesc(op.intent)}”</div>` : ""}
        </div>
        <span class="opMove">
          ${i > 0 ? `<button data-op-up="${i}" title="apply earlier">▲</button>` : ""}
          ${i < P.plan.ops.length - 1 ? `<button data-op-down="${i}" title="apply later">▼</button>` : ""}
        </span>
        <button class="opDel" data-op-del="${i}" title="delete op">×</button>
      </div>`;
    }).join("");
    $("planLedgerSec").hidden = !P.plan.ops.length;
  }
  $("planOps").addEventListener("click", (ev) => {
    const del = ev.target.closest("[data-op-del]");
    if (del) { P.plan.ops.splice(+del.dataset.opDel, 1); pushOps(); return; }
    const up = ev.target.closest("[data-op-up]");
    const down = ev.target.closest("[data-op-down]");
    if (up || down) {
      const i = +(up || down).dataset[up ? "opUp" : "opDown"];
      const j = up ? i - 1 : i + 1;
      [P.plan.ops[i], P.plan.ops[j]] = [P.plan.ops[j], P.plan.ops[i]];
      pushOps();
    }
  });
  $("planOps").addEventListener("change", (ev) => {
    const tg = ev.target.closest("[data-op-toggle]");
    if (tg) { P.plan.ops[+tg.dataset.opToggle].enabled = tg.checked; pushOps(); }
  });

  $("planShowBase").addEventListener("change", (ev) => {
    P.showBase = ev.target.checked; P.sel = null; GIZMO.clear(); renderPanel(); drawMap();
  });

  $("planShowExisting").addEventListener("change", async (ev) => {
    P.showExisting = ev.target.checked;
    if (P.showExisting) ensureFabric();
    if (P.showExisting && P.plan && P.plan.aggregate.existing_gfa == null) {
      status("fetching existing buildings…");
      try {
        const r = await fetch(`/api/plan/${P.plan.id}/existing`, { method: "POST" });
        const out = await r.json();
        if (!r.ok) {
          status(`<b>${hesc(out.error || "building fetch failed")}</b>`);
          P.showExisting = false; ev.target.checked = false;
          return;
        }
        adopt(out);
        renderPanel();
      } catch (err) {
        status(`<b>error: ${hesc(err.message)}</b>`);
        P.showExisting = false; ev.target.checked = false;
        return;
      }
    }
    drawMap();
  });

  // ------------------------------------------------------------- NL intent
  $("planIntentForm").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (!P.plan || P.busy) return;
    const text = $("planIntent").value.trim();
    if (!text) return;
    P.busy = true;
    const btn = $("planIntentGo");
    const planId = P.plan.id, gen = P.gen;
    btn.disabled = true; btn.textContent = "interpreting…";
    P.proposals = null; renderProposals();
    try {
      const r = await fetch(`/api/plan/${planId}/interpret`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, sub_polygon: P.sub || undefined,
                               picked_pids: P.picked.size ? [...P.picked] : undefined,
                               provider_cfg: window.__zlProviderCfg?.() }),
      });
      const out = await r.json();
      if (gen !== P.gen || P.plan?.id !== planId) return;  // plan changed mid-flight
      P.proposals = r.ok ? { ...out, planId } : { error: out.error || "interpret failed" };
    } catch (err) {
      if (gen !== P.gen || P.plan?.id !== planId) return;
      P.proposals = { error: err.message };
    } finally {
      P.busy = false;
      btn.disabled = false; btn.textContent = "Propose operations";
    }
    renderProposals();
  });

  function renderProposals() {
    const box = $("planProposals");
    const pr = P.proposals;
    if (!pr) { box.innerHTML = ""; return; }
    if (pr.error) { box.innerHTML = `<div class="propErr">${hesc(pr.error)}</div>`; return; }
    const cards = (pr.ops || []).map((op, i) => {
      const { where, what } = opSummary(op);
      return `<div class="propCard">
        <div class="opLabel">${hesc(op.label)}</div>
        <div class="dim">${hesc(where)} · ${hesc(what)}
          ${op.hold?.length ? ` · hold: ${op.hold.join(", ")}` : ""}</div>
        <div class="propRow">
          <button data-prop-apply="${i}">Apply</button>
          <button data-prop-skip="${i}" class="ghost">Discard</button>
        </div></div>`;
    }).join("");
    box.innerHTML = `
      ${pr.rationale ? `<div class="propRationale">${hesc(pr.rationale)}</div>` : ""}
      ${cards || `<div class="dim">no operations proposed</div>`}
      ${(pr.unsupported || []).map((u) =>
        `<div class="propUnsup">not supported yet — ${hesc(u)}</div>`).join("")}
      ${(pr.rejected || []).map((rj) =>
        `<div class="propErr">rejected: ${hesc(rj.reason)}</div>`).join("")}
      ${pr.parse_error ? `<div class="propErr">${hesc(pr.parse_error)}</div>` : ""}`;
  }
  $("planProposals").addEventListener("click", (ev) => {
    const ap = ev.target.closest("[data-prop-apply]");
    if (ap) {
      if (P.proposals.planId && P.proposals.planId !== P.plan?.id) { P.proposals = null; renderProposals(); return; }
      const op = P.proposals.ops.splice(+ap.dataset.propApply, 1)[0];
      if (!P.proposals.ops.length && !(P.proposals.unsupported || []).length) P.proposals = null;
      P.plan.ops.push(op);
      $("planIntent").value = "";
      pushOps();
      return;
    }
    const sk = ev.target.closest("[data-prop-skip]");
    if (sk) {
      P.proposals.ops.splice(+sk.dataset.propSkip, 1);
      if (!P.proposals.ops.length && !(P.proposals.unsupported || []).length) P.proposals = null;
      renderProposals();
    }
  });

  // ------------------------------------------------------------- sub-area
  $("planSubBtn").onclick = () => {
    if (P.sub) { P.sub = null; renderSubState(); renderManual(); drawMap(); return; }
    P.subDrawing = true; P.subDraft = [];
    setDrawing(P.drawing);
    renderSubState();
  };
  function renderSubState() {
    const btn = $("planSubBtn"), st = $("planSubState");
    if (P.subDrawing) {
      btn.textContent = "… drawing";
      st.textContent = `${P.subDraft.length} corners — double-click / Enter closes, Esc cancels`;
    } else if (P.sub) {
      btn.textContent = "✕ clear sub-area";
      st.textContent = "sub-area active — intents & manual ops scope to it";
    } else { btn.textContent = "✏ draw sub-area"; st.textContent = ""; }
  }

  // ------------------------------------------------------------- manual op
  function renderManual() {
    if (!P.plan) return;
    const districts = [...new Set(P.plan.parcels.map((p) => p.district_base))].sort();
    const streets = [...new Set(P.plan.parcels.map((p) => p.street).filter(Boolean))].sort();
    $("planManual").innerHTML = `
      <div class="mRow"><label>where</label>
        <select id="mSel">
          <option value="region">whole area</option>
          ${districts.map((d) => `<option value="district:${d}">district ${d}</option>`).join("")}
          ${streets.map((s) => `<option value="street:${s}">street ${s}</option>`).join("")}
          ${P.sub ? `<option value="polygon" selected>drawn sub-area</option>` : ""}
          ${P.picked.size ? `<option value="parcels">${P.picked.size} picked parcels</option>` : ""}
        </select></div>
      <div class="mRow"><label></label>
        <button id="mPickBtn" type="button" class="mPick"></button>
        <span id="mPickState" class="dim"></span></div>
      <div class="mRow"><label>action</label>
        <select id="mAct">
          <option value="rezone">rezone to…</option>
          <option value="override">set parameters…</option>
          <option value="street_setback">widen street…</option>
        </select></div>
      <div id="mFields"></div>
      <div class="mRow"><label>hold</label>
        <span class="mHolds">${["front", "side", "rear", "height_m", "fsr", "coverage"].map((k) =>
          `<label><input type="checkbox" data-hold="${k}">${k}</label>`).join("")}</span></div>
      <button id="mAdd">Add to ledger</button>`;
    renderManualFields();
    $("planManual").querySelector("#mAct").onchange = renderManualFields;
    $("planManual").querySelector("#mAdd").onclick = addManualOp;
    $("planManual").querySelector("#mPickBtn").onclick = () => setPicking(!P.picking);
    refreshPickUI();
  }

  function renderManualFields() {
    const act = $("planManual").querySelector("#mAct").value;
    const streets = [...new Set(P.plan.parcels.map((p) => p.street).filter(Boolean))].sort();
    const el = $("planManual").querySelector("#mFields");
    if (act === "rezone") {
      el.innerHTML = `<div class="mRow"><label>district</label>
        <input id="mTo" list="mDistricts" placeholder="e.g. RM-8A">
        <datalist id="mDistricts"></datalist></div>`;
      const dl = el.querySelector("#mDistricts");
      dl.innerHTML = (window.__planDistricts || []).map((d) => `<option value="${d}">`).join("");
      if (!window.__planDistricts) {
        // one fetch per session: the districts the server accepts as a rezone
        // target (planning.rezone_targets — the op validator's own list)
        fetch("/api/plan-districts").then((r) => r.json()).then((z) => {
          const codes = z.districts.map((d) => d.code);
          window.__planDistricts = codes;
          dl.innerHTML = codes.map((d) => `<option value="${d}">`).join("");
        }).catch(() => {});
      }
    } else if (act === "override") {
      el.innerHTML = `<div class="mGrid">${[
        ["front", "front m"], ["side", "side m"], ["rear", "rear m"],
        ["height_m", "height m"], ["fsr", "FSR"], ["coverage", "coverage 0-1"],
      ].map(([k, ph]) => `<input data-ov="${k}" type="number" step="0.1" placeholder="${ph}">`).join("")}</div>
      <div class="dim">blank = unchanged</div>`;
    } else {
      el.innerHTML = `<div class="mRow"><label>street</label>
        <select id="mStreet">${streets.map((s) => `<option>${s}</option>`).join("")}</select></div>
        <div class="mRow"><label>extra m</label>
        <input id="mExtra" type="number" step="0.5" value="3" style="width:70px"></div>`;
    }
  }

  function addManualOp() {
    const man = $("planManual");
    const selRaw = man.querySelector("#mSel").value;
    let selection;
    if (selRaw === "region") selection = { type: "region" };
    else if (selRaw === "polygon") selection = { type: "polygon", polygon: P.sub };
    else if (selRaw === "parcels") selection = { type: "parcels", pids: [...P.picked] };
    else {
      const [t, v] = [selRaw.slice(0, selRaw.indexOf(":")), selRaw.slice(selRaw.indexOf(":") + 1)];
      selection = { type: t, [t]: v };
    }
    const actT = man.querySelector("#mAct").value;
    let action;
    if (actT === "rezone") {
      const to = (man.querySelector("#mTo").value || "").trim().toUpperCase();
      if (!to) return;
      action = { type: "rezone", to };
    } else if (actT === "override") {
      const values = {};
      man.querySelectorAll("[data-ov]").forEach((inp) => {
        if (inp.value !== "") values[inp.dataset.ov] = +inp.value;
      });
      if (!Object.keys(values).length) return;
      action = { type: "override", values };
    } else {
      action = { type: "street_setback", street: man.querySelector("#mStreet").value,
                 extra_m: +man.querySelector("#mExtra").value || 3 };
    }
    const hold = [...man.querySelectorAll("[data-hold]:checked")].map((c) => c.dataset.hold);
    P.plan.ops.push({ selection, action, hold, enabled: true });
    pushOps();
  }
  $("planManualToggle").onclick = () => {
    $("planManual").hidden = !$("planManual").hidden;
  };

  // ------------------------------------------------------------- deck layers
  // Flattened face/line arrays for the parcels' active models, memoised: a
  // rulepack model carries windows, doors and roofs (dozens of faces each),
  // and drawMap runs on every map move.
  let _geomCache = null;
  function modelGeometry(built) {
    const key = [P.plan.id, P.showBase, P.models.size, P.modelsDone, P.modelsRev,
      P.plan.ops.length, P.plan.aggregate.scenario_gfa].join("|");
    if (_geomCache && _geomCache.key === key) return _geomCache;
    _geomCache = { key, ...MODELS.geometry(built, modelOf,
      (p) => TIER_ALPHA[P.showBase ? p.tier_base : p.tier] ?? 165) };
    return _geomCache;
  }

  // the existing buildings on lots no rule massing reaches (CD-1, a lot no
  // engine or Atlas massing fits), a step deeper than the context fabric
  // (FABRIC.siteTone) — those lots' massing in the plan; a vacant one keeps
  // its envelope
  let _standCache = null;
  function standingGeometry(pending) {
    if (!P.fabric || !pending.length) return { pids: new Set(), faces: [], edges: [], key: "" };
    const want = new Set(pending.map((p) => p.pid));
    // lots whose model is their existing building, adopted in the inspector
    const adopted = new Set(P.plan.parcels.filter((p) => modelOf(p)?.engine === "existing").map((p) => p.pid));
    const key = P.fabricFor + "|" + [...want].join(",") + "|" + [...adopted].join(",");
    if (_standCache && _standCache.key === key) return _standCache;
    const faces = P.fabric.inside.filter((d) => want.has(d.b.pid)).map((d) => ({ ...d, color: FABRIC.siteTone(d) }));
    const edges = P.fabric.insideEdges.filter((d) => want.has(d.b.pid));
    // a building over several pending lots (one site, several parcels) stands
    // on each of them (fabric.py stands_on): none of them keeps an envelope —
    // also when its own lot adopted it as its model in the inspector
    const covered = new Set(P.fabric.inside.filter((d) => want.has(d.b.pid) || adopted.has(d.b.pid))
      .flatMap((d) => d.b.pids || [d.b.pid]).filter((pid) => want.has(pid)));
    _standCache = { pids: covered, faces, edges, key };
    return _standCache;
  }

  function layers() {
    const out = [];
    const ring3 = (ring, z) => ring.map(([lng, lat]) => [lng, lat, z]);
    if (P.plan) {
      const parcels = P.plan.parcels;
      const useScen = !P.showBase;
      const env = (p) => (useScen && p.scen) ? p.scen : p.base;
      out.push(new deck.PathLayer({
        id: "plan2-lots", data: parcels, getPath: (d) => ring3(d.ring, 0.04),
        getColor: (d) => P.picked.has(d.pid) ? [29, 53, 87, 240] : [120, 128, 140, 130],
        getWidth: (d) => P.picked.has(d.pid) ? 1.6 : 0.5, widthUnits: "pixels",
        updateTriggers: { getColor: [P.picked.size], getWidth: [P.picked.size] },
      }));
      // the lot open in the site panel, outlined the way site mode outlines its lot
      const inspected = P.inspect && parcels.find((p) => p.pid === P.inspect.pid);
      if (inspected) out.push(new deck.PolygonLayer({
        id: "plan2-inspect", data: [inspected], getPolygon: (d) => ring3(d.ring, 0.06),
        filled: true, stroked: true, getFillColor: [29, 53, 87, 15],
        getLineColor: [29, 53, 87, 230], getLineWidth: 0.35, lineWidthUnits: "meters",
      }));
      // existing buildings (fabric.js): outside the plan's lots while
      // "surrounding buildings" is on; on its lots in place of their models
      // while "view existing fabric" is on. With the top bar's whole-area
      // layer on, app.js draws them all (masked by fabricMask) instead.
      // Tooltips come from app.js's deck-level hover.
      const dragging = GIZMO.isDragging(), all = FABRIC.allOn();
      // translucent, so pushed after the plan's own models (below)
      const surroundings = P.fabric && S.show.context && !all ? FABRIC.layers({ id: "plan2-fabric-out",
        faces: P.fabric.outside, edges: P.fabric.outsideEdges, plan2D: S.show.plan,
        hover: dragging ? null : () => {}, trig: [P.fabricFor], alpha: FABRIC.CONTEXT_ALPHA }) : [];
      if (P.showExisting) {
        if (P.fabric && !all) out.push(...FABRIC.layers({ id: "plan2-fabric-in", faces: P.fabric.inside,
          edges: P.fabric.insideEdges, plan2D: S.show.plan, hover: () => {}, trig: [P.fabricFor] }));
      } else {
        // every lot's model, even one whose estimate envelope came out empty
        const geo = modelGeometry(parcels), { faces, lines } = geo;
        const trig = [P.showBase, P.plan.ops.length, P.plan.aggregate.scenario_gfa,
          S.show.plan, P.models.size, P.modelsDone, P.modelsRev, S.hoverPlanKey, dragging];
        // a lot no rule massing reaches shows the building standing on it;
        // only a vacant one keeps the envelope
        const standing = standingGeometry(geo.pending);
        const pending = geo.pending.filter((p) => !standing.pids.has(p.pid) && env(p).footprint);
        if (standing.faces.length) out.push(...FABRIC.layers({ id: "plan2-fabric-standing", faces: standing.faces,
          edges: standing.edges, plan2D: S.show.plan, hover: dragging ? null : () => {}, trig: [standing.key] }));
        // rulepack models as their own faces (the hovered building lightened —
        // tooltips come from app.js's deck-level hover); pending lots as
        // translucent envelopes tagged "processing" (models.js draws both)
        out.push(...MODELS.layers({ prefix: "plan2", faces, lines, pending, envOf: env,
          hover: dragging ? null : () => {}, trig, plan2D: S.show.plan, showEnvelope: S.show.envelope,
          tint: (d) => (S.hoverPlanKey && S.hoverPlanKey === `${d.p.pid}|${d.bi}`
            ? d.color.map((c) => Math.min(255, Math.round(c * 1.12 + 10))) : d.color),
          pendingColor: (d) => (!P.showBase && d.scen) ? catColor(d.district) : SLATE }));
        syncPlanGizmo();                       // follows P.sel wherever it changed
        out.push(...GIZMO.layers(S.show.plan));
      }
      out.push(...surroundings);
      out.push(new deck.PathLayer({
        id: "plan2-boundary", data: [{ p: ring3([...P.plan.polygon, P.plan.polygon[0]], 0.1) }],
        getPath: (d) => d.p, getColor: [42, 93, 143, 235], getWidth: 2.2, widthUnits: "pixels",
      }));
    }
    if (P.drawing && P.draft.length) {
      out.push(new deck.PathLayer({
        id: "plan2-draft", data: [{ p: ring3(P.draft, 0.1) }], getPath: (d) => d.p,
        getColor: [42, 93, 143, 220], getWidth: 2, widthUnits: "pixels",
      }));
      out.push(new deck.ScatterplotLayer({
        id: "plan2-draft-pts", data: P.draft.map(([lng, lat]) => ({ p: [lng, lat] })),
        getPosition: (d) => d.p, getRadius: 4, radiusUnits: "pixels",
        getFillColor: [42, 93, 143, 255],
      }));
    }
    const subRing = P.subDrawing ? P.subDraft : P.sub;
    if (subRing && subRing.length) {
      out.push(new deck.PathLayer({
        id: "plan2-sub", data: [{ p: ring3(P.sub ? [...subRing, subRing[0]] : subRing, 0.12) }],
        getPath: (d) => d.p, getColor: [180, 83, 9, 235], getWidth: 2, widthUnits: "pixels",
        getDashArray: [5, 3], dashJustified: true,
        extensions: [new deck.PathStyleExtension({ dash: true })],
      }));
    }
    return out;
  }

  // lots whose existing buildings the whole-area layer must hide: the plan's
  // own lots while it draws their models (none while "view existing fabric" is on)
  function fabricMask() {
    if (!P.active || !P.plan || P.showExisting) return null;
    return { key: P.plan.id, rings: P.plan.parcels.map((p) => p.ring) };
  }

  // ------------------------------------------------------------- isometric
  // What the isometric drawing (app.js drawPlanIso) needs of the open plan, in
  // the server's metric frame, kept until the plan, its models or what it
  // shows change: the lots; everything standing on them as the plan draws it
  // (rule models; the standing building where no rule massing reaches; the
  // lots as they stand while "view existing fabric" is on) — the drawing's
  // subject; the vacant pending lots' envelopes; the buildings around the area.
  let _iso = null;
  function isoScene() {
    const plan = P.plan, proj = S.proj || (plan && plan.proj);
    if (!plan || !proj || !plan.polygon || plan.polygon.length < 3) return null;
    // The boundary the drawing shows runs along the parcels' edges (the server's
    // outline: planning.py outline_for); the polygon that picked the lots, which
    // cuts across them, only stands in until a server that sends the outline.
    const rings = plan.outline && plan.outline.length ? plan.outline : [{ ring: plan.polygon, holes: [] }];
    const key = [plan.id, P.showBase, !!P.showExisting, P.models.size, P.modelsDone, P.modelsRev, plan.ops.length,
      plan.aggregate.scenario_gfa, plan.aggregate.changed_lots, P.fabric ? P.fabricFor : "-",
      rings.map((part) => part.ring.length + "." + part.holes.length).join(",") + (plan.outline ? "" : "*")].join("|");
    if (_iso && _iso.key === key) return _iso;
    const toM = ([lng, lat]) => [(lng - proj.lng0) * proj.mx, (lat - proj.lat0) * proj.my];
    const open = (ring) => { const r = ring.map(toM), n = r.length - 1; return n > 0 && r[0][0] === r[n][0] && r[0][1] === r[n][1] ? r.slice(0, n) : r; };
    const outline = rings.map((part) => ({ ring: open(part.ring), holes: (part.holes || []).map(open) }));
    // inside the outline: within one of its parts and none of that part's holes
    const within = (ring, x, y) => {
      let c = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
      }
      return c;
    };
    const inside = (x, y) => outline.some((part) => within(part.ring, x, y) && !part.holes.some((h) => within(h, x, y)));
    const boundary = plan.polygon.map(toM);
    const xs = boundary.map((q) => q[0]), ys = boundary.map((q) => q[1]);
    const origin = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
    const radius = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2;
    const envOf = (p) => ((!P.showBase && p.scen) ? p.scen : p.base);
    const subject = [], floors = [], pendingLots = [];
    const building = (f) => P.fabric.byId.get(f.b);
    const stand = (f) => subject.push({ ring: f.ring, bi: "x" + f.b, pid: building(f).pid });
    let pending = [];
    if (P.showExisting) {
      if (P.fabric) for (const f of P.fabric.faces) if (building(f) && building(f).pid) stand(f);
    } else {
      for (const p of plan.parcels) {
        const m = modelOf(p);
        if (!m || m.status !== "built") { pendingLots.push(p); continue; }
        // (part: a lot's massing designed in the building editor keeps its openings;
        // use: its engine's word for the face, for the drawing's use colours)
        for (const f of m.facesM) subject.push({ ring: f.ring, bi: p.pid + ":" + (f.bi == null ? 0 : f.bi), pid: p.pid, part: f.part, use: f.use });
        for (const l of m.linesM) floors.push({ path: l.path });
      }
      // a lot no rule massing reaches shows the building standing on it; only a vacant one keeps its envelope
      const standing = standingGeometry(pendingLots), want = new Set(pendingLots.map((p) => p.pid));
      if (P.fabric) for (const f of P.fabric.faces) if (building(f) && want.has(building(f).pid)) stand(f);
      pending = pendingLots.filter((p) => !standing.pids.has(p.pid) && envOf(p).footprint)
        .map((p) => ({ pid: p.pid, ring: envOf(p).footprint.map(toM), height: envOf(p).height_m }));
    }
    _iso = { key, id: plan.id, origin, radius, outline, inside,
      lots: plan.parcels.map((p) => ({ pid: p.pid, ring: p.ring.map(toM), lot_m2: p.lot_m2, changed: !P.showBase && !!p.scen })),
      subject, floors, pending,
      context: P.fabric ? P.fabric.faces.filter((f) => building(f) && !building(f).pid) : [] };
    return _iso;
  }
  // what the drawing marks on top of the scene, read at every draw
  const isoMarks = () => ({ picked: P.picked, inspected: P.inspect ? P.inspect.pid : null });
  // the isometric header: the plan, and which state of it is drawn
  function isoHeader() {
    if (!P.plan) return null;
    const a = P.plan.aggregate, ops = P.plan.ops.filter((o) => o.enabled !== false).length;
    const mix = {};
    for (const p of P.plan.parcels) mix[activeDistrict(p)] = (mix[activeDistrict(p)] || 0) + 1;
    return { title: P.plan.name,
      sub: `${a.lots} lots · ${(a.land_m2 / 10000).toFixed(2)} ha · ` +
        Object.entries(mix).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([d, n]) => `${d} ×${n}`).join(" · "),
      state: P.showExisting ? "EXISTING FABRIC · 2015 OUTLINES · 2009 LIDAR (ESTIMATE)"
        : P.showBase || !ops ? "BASELINE · CURRENT REGULATIONS"
        : `SCENARIO · ${ops} OPERATION${ops > 1 ? "S" : ""} · ${a.changed_lots} LOT${a.changed_lots === 1 ? "" : "S"} CHANGED` };
  }
  // a click in the isometric drawing: on a lot or a building of it (pid), or off the plan (null)
  function isoClick(pid, shift) {
    if (!P.plan || P.drawing || P.subDrawing) return;
    const parcel = pid ? P.plan.parcels.find((p) => p.pid === pid) : null;
    if (P.picking || shift) {
      if (!parcel) return;
      if (P.picked.has(parcel.pid)) P.picked.delete(parcel.pid); else P.picked.add(parcel.pid);
      refreshPickUI(); drawMap();
      return;
    }
    if (!parcel) { closeInspector(); return; }
    inspectLot(parcel, null);
  }
  // which state of the plan is drawn — the baseline or the scenario, the rule
  // models or the lots as they stand — set as the panel's two checkboxes set
  // it; the report switches it for its before and after views and puts it back
  function setView({ base, existing }) {
    P.showBase = !!base; P.showExisting = !!existing; P.sel = null; GIZMO.clear();
    $("planShowBase").checked = P.showBase; $("planShowExisting").checked = P.showExisting;
    renderPanel(); drawMap();
  }
  // the open plan as the report reads it (report.js): the server payload, which
  // state of it is drawn, and whether the models are still being built
  const report = () => (P.plan ? { plan: P.plan, base: P.showBase, existing: !!P.showExisting, building: P.modelsBusy, opSummary } : null);

  return { onMode, mapClick, layers, hoverInfo, closeInspector, adoptScenario, pickInspected, inspected,
    ensureFabric, fabricMask, extent, isoScene, isoMarks, isoHeader, isoClick, setView, report, note: status };
})();
