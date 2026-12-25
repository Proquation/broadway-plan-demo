/* Plan hub: plan-specific tools live with the plan, not in the toolbar.
 *
 * Each plan in the registry (data/casestudies/index.json, "plans"; from casestudy/plans.json) has a boundary, its
 * comparisons (case studies), the ids of its toolbar controls and a stats endpoint. Hovering inside the boundary
 * draws it; resting there offers "Select this parcel" or the plan. The plan's panel has three tabs:
 *   Overview     headline numbers (today, current zoning, capacity, realistic) and a link to the method
 *   Comparisons  the whole plan and each neighbourhood, played on the map (casestudy.js)
 *   Layers       the plan's layers and toggles (moved out of the toolbar), each with a one-line stat; details on
 *                demand: a heritage-bonus slider, floodplain lots, and a warning layer for lots under protected views
 * For exploratory massing: PLANHUB_API.flagsAt(lng, lat) resolves every plan flag at a point (policy area, tower
 * limit, heritage, floodplain, protected views). Nothing here is specific to Broadway.
 */
(function () {
  "use strict";
  // "Scale it up" (from the building editor to the plan area) rides along with the hub
  if (!document.querySelector('script[src="/scaleup.js"]')) { const t = document.createElement("script"); t.src = "/scaleup.js"; document.head.appendChild(t); }
  window.PLANHUB = true;
  const DWELL_MS = 450, MOVE_PX = 36, CARD_W = 240;
  const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString("en-CA");
  const H = { own: {}, pvData: null, plans: [], studies: {}, stats: {}, inside: null, dwellT: 0, hideT: 0, anchor: null, popup: null,
    panel: null, tab: "overview", moved: {}, vcOn: false, vcData: null, vcPopup: null, herN: 0 };
  window.PLANHUB_STATE = H;
  const Z = () => window.__zl || {};
  const ready = () => Z().map && Z().S;

  // ------------------------------------------------------------------ geometry
  function inRing(pt, r) {
    let c = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const a = r[i], b = r[j];
      if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }
  function inGeom(pt, g) {
    const polys = g.type === "MultiPolygon" ? g.coordinates : g.type === "Polygon" ? [g.coordinates] : [];
    return polys.some((p) => inRing(pt, p[0]) && !p.slice(1).some((h) => inRing(pt, h)));
  }

  // ------------------------------------------------------------------ start
  async function init() {
    if (!ready()) { setTimeout(init, 300); return; }
    let idx = null;
    try { const r = await fetch("/api/casestudies"); idx = r.ok ? await r.json() : null; } catch (_) { /* no registry */ }
    if (!idx || !(idx.plans || []).length) { window.PLANHUB = false; return; }
    (idx.casestudies || []).forEach((c) => { H.studies[c.id] = c; });
    for (const p of idx.plans) {
      try {
        const r = await fetch(p.boundary);
        const gj = r.ok ? await r.json() : null;
        const f = gj && (gj.features ? gj.features[0] : gj);
        if (f && f.geometry) H.plans.push({ ...p, geom: f.geometry });
      } catch (_) { /* a plan whose boundary will not load is left out */ }
    }
    if (!H.plans.length) { window.PLANHUB = false; return; }
    linkExclusive();                              // before takeControls(): detached elements can't be found by id
    takeControls();
    const map = Z().map;
    ensureLayers();
    for (const ev of ["load", "styledata", "sourcedata", "idle"]) map.on(ev, ensureLayers);   // and after a style reload
    H.retry = setInterval(() => { if (ensureLayers()) clearInterval(H.retry); }, 400);         // early: until the style exists
    // Mouse moves are read from the canvas itself, not map.on("mousemove"): MapLibre stops calling the map's
    // mousemove listeners when one of them throws (main's massing editor, gizmo.js, does on every move with no site
    // open), and the hover would then never fire.
    const box = map.getCanvasContainer();
    box.addEventListener("mousemove", (ev) => {
      const r = box.getBoundingClientRect(), point = { x: ev.clientX - r.left, y: ev.clientY - r.top };
      try { onMove({ lngLat: map.unproject([point.x, point.y]), point, originalEvent: ev }); } catch (err) { console.warn("plan hub hover:", err); }
      try { geoTip({ point }); } catch (_) { /* no tooltip */ }
      try { layerHover(point); } catch (err) { console.warn("plan hub layer hover:", err); }
    });
    box.addEventListener("mousedown", () => { try { hideNow(); } catch (_) { /* nothing to hide */ } });
    map.getCanvas().addEventListener("mouseleave", () => { setInside(null); hideSoon(); geoTip(null); hideVc(); });
  }

  // The boundary layers are added as soon as the style itself exists. Not gated on map.isStyleLoaded(): that stays
  // false while any tiles are still loading, which in the app lasts the first seconds, so the first hover showed no
  // outline until the map went idle (e.g. after opening and closing a parcel).
  const styleReady = (map) => { try { return !!(map && map.getStyle && map.getStyle()); } catch (_) { return false; } };
  function ensureLayers() {
    const map = Z().map;
    if (!styleReady(map)) return false;
    for (const p of H.plans) {
      const id = "hub-" + p.id;
      try {
        if (!map.getSource(id)) map.addSource(id, { type: "geojson", data: { type: "Feature", geometry: p.geom, properties: {} } });
        if (!map.getLayer(id + "-fill")) map.addLayer({ id: id + "-fill", type: "fill", source: id, layout: { visibility: "none" },
          paint: { "fill-color": "#1d3557", "fill-opacity": 0.05 } });
        if (!map.getLayer(id + "-line")) map.addLayer({ id: id + "-line", type: "line", source: id, layout: { visibility: "none" },
          paint: { "line-color": "#1d3557", "line-width": 2.4, "line-dasharray": [3, 2] } });
      } catch (_) { return false; }                 // style mid-change: try again on the next event
    }
    H.layersReady = true;
    showBoundary();
    return true;
  }
  function setVis(id, on) {
    const map = Z().map;
    try { if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none"); } catch (_) { /* not yet */ }
  }
  function showBoundary() {                      // visible while hovering inside, or while the plan's panel is open
    for (const p of H.plans) {
      const on = !window.__csOpen && (H.inside === p || !!(H.panel && H.panel.dataset.plan === p.id));
      setVis("hub-" + p.id + "-line", on); setVis("hub-" + p.id + "-fill", on);
    }
  }

  // ------------------------------------------------------------------ the plan's toolbar controls move into its panel
  function takeControls() {
    for (const p of H.plans) {
      H.moved[p.id] = { layers: [], toggles: [] };
      for (const id of p.controls || []) {
        const el = document.getElementById(id);
        if (!el) continue;
        const node = el.tagName === "INPUT" ? (el.closest("label") || el) : el;
        if (node.tagName === "DETAILS") {             // a dropdown: keep its rows, drop the dropdown
          H.moved[p.id].layers.push(...node.querySelectorAll("label, .dim"));
          node.remove();
        } else {
          node.remove();
          H.moved[p.id].toggles.push(node);
        }
      }
    }
  }

  // toggles that must not be on together (registry "exclusive", e.g. exploratory massing and 3D terrain): turning one
  // on turns the other off, through its own change event so the app really switches it off
  function linkExclusive() {
    for (const p of H.plans) {
      for (const [a, b] of p.exclusive || []) {
        const ea = document.getElementById(a), eb = document.getElementById(b);
        if (!ea || !eb) continue;
        const off = (x) => { if (x.checked) { x.checked = false; x.dispatchEvent(new Event("change", { bubbles: true })); } };
        ea.addEventListener("change", () => { if (ea.checked) off(eb); });
        eb.addEventListener("change", () => { if (eb.checked) off(ea); });
      }
    }
  }

  // ------------------------------------------------------------------ hover
  // offer the plan whenever the parcel tool is idle: any mode except the Plan (planner) tool, with no site open.
  // (The app starts with no mode set; requiring "site" hid the boundary until a parcel had been opened and closed.)
  const canShow = () => { const S = Z().S; return !!(S && S.mode !== "planner" && !S.site && !window.__csOpen); };
  const canOffer = () => canShow() && !H.panel;
  function setInside(plan) {
    if (H.inside === plan) return;
    H.inside = plan;
    showBoundary();
    if (!plan) hideSoon();
  }
  function onMove(e) {
    const dragging = !!(e.originalEvent && e.originalEvent.buttons);
    const pt = [e.lngLat.lng, e.lngLat.lat];
    const map = Z().map;
    if (!H.plans.every((p) => map.getLayer && map.getLayer("hub-" + p.id + "-line"))) ensureLayers();   // a first hover adds them
    setInside(canShow() ? H.plans.find((p) => inGeom(pt, p.geom)) || null : null);
    clearTimeout(H.dwellT);
    if (dragging) { hideNow(); return; }
    if (!H.inside || !canOffer()) return;
    if (H.popup && H.anchor && Math.hypot(e.point.x - H.anchor.x, e.point.y - H.anchor.y) < MOVE_PX) return;
    if (H.popup) hideNow();
    const plan = H.inside;
    H.dwellT = setTimeout(() => offer(plan, e.lngLat, e.point), DWELL_MS);
  }
  function offer(plan, lngLat, point) {
    if (!canOffer()) return;
    hideNow();
    H.anchor = point;
    const w = Z().map.getCanvas().clientWidth || 1200;
    const anchor = point.x > w - CARD_W - 40 ? "right" : "left";        // open away from the screen edge
    H.popup = new maplibregl.Popup({ closeButton: false, closeOnClick: true, offset: 14, maxWidth: CARD_W + "px", anchor, className: "hub-pop" })
      .setLngLat(lngLat)
      .setHTML(`<div class="hub-name">${esc(plan.name)}</div><div class="hub-choices">` +
        `<button type="button" class="hub-choice" data-a="parcel">Select this parcel</button>` +
        `<button type="button" class="hub-choice hub-plan" data-a="plan">Open ${esc(plan.name)} ▸</button></div>`)
      .addTo(Z().map);
    const el = H.popup.getElement();
    el.addEventListener("mouseenter", () => clearTimeout(H.hideT));
    el.addEventListener("mouseleave", hideSoon);
    el.querySelector('[data-a="parcel"]').onclick = () => { hideNow(); Z().selectSite(lngLat.lng, lngLat.lat, true); };
    el.querySelector('[data-a="plan"]').onclick = () => { hideNow(); openPanel(plan); };
  }
  function hideSoon() { clearTimeout(H.hideT); H.hideT = setTimeout(hideNow, 350); }
  function hideNow() { clearTimeout(H.hideT); clearTimeout(H.dwellT); if (H.popup) { H.popup.remove(); H.popup = null; } H.anchor = null; }

  // ------------------------------------------------------------------ panel
  async function loadStats(plan) {
    if (!plan.stats) return null;
    if (H.stats[plan.id] !== undefined) return H.stats[plan.id];
    try { const r = await fetch(plan.stats); H.stats[plan.id] = r.ok ? await r.json() : null; }
    catch (_) { H.stats[plan.id] = null; }
    return H.stats[plan.id];
  }

  function openPanel(plan, tab) {
    closePanel();
    hideNow();
    const p = document.createElement("div");
    p.id = "hub-panel"; p.className = "cs-panel hub-panel"; p.dataset.plan = plan.id;
    p.innerHTML = `<div class="cs-head"><div><div class="cs-title">${esc(plan.name)}</div><div class="dim">${esc(plan.summary || "")}</div></div>
        <button type="button" class="cs-x" id="hub-close" title="Close">✕</button></div>
      <div class="hub-tabs" role="tablist">${["overview", "comparisons", "layers"].map((t) =>
        `<button type="button" role="tab" class="hub-tab" data-tab="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join("")}</div>
      <div class="hub-body" id="hub-body"></div>`;
    document.body.appendChild(p);
    if (window.placeBelowToolbar) window.placeBelowToolbar(p);
    H.panel = p;
    p.querySelector("#hub-close").onclick = closePanel;
    p.querySelectorAll(".hub-tab").forEach((b) => (b.onclick = () => showTab(plan, b.dataset.tab)));
    showBoundary();
    for (const g of plan.layer_groups || []) {
      const key = g.own === "geo" ? g.key : g.own;
      if (g.own === "geo" && g.on_open && H.own[key] === undefined) { H.own[key] = true; setGeo(g, true); }
    }
    return showTab(plan, tab || H.tab || "overview");
  }

  async function showTab(plan, tab) {
    const p = H.panel;
    if (!p) return;
    H.tab = tab;
    p.querySelectorAll(".hub-tab").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
    parkControls();
    const body = p.querySelector("#hub-body");
    body.innerHTML = `<div class="dim">Loading…</div>`;
    const st = await loadStats(plan);
    if (H.panel !== p || H.tab !== tab) return;
    body.innerHTML = "";
    if (tab === "overview") renderOverview(body, plan, st);
    else if (tab === "comparisons") renderComparisons(body, plan);
    else renderLayers(body, plan, st);
  }

  // Population over time: [{year, value (number or [low, high]), label, src, cls: "census"|"ours"|"plan"}]
  // growth (optional): {from: "2011", to: "2021", note}: a dotted line at the "from" level down to the "to" bar, labelled +x%
  function histHtml(H_, G) {
    if (!(H_ || []).length) return "";
    const hi = (v) => (Array.isArray(v) ? v[1] : v), top = Math.max(...H_.map((h) => hi(h.value))) || 1, pc = (v) => ((100 * v) / top).toFixed(1);
    const yi = (y) => H_.findIndex((h) => h.year === y), a = G ? yi(G.from) : -1, b = G ? yi(G.to) : -1;
    const ok = a >= 0 && b > a && !Array.isArray(H_[a].value) && !Array.isArray(H_[b].value);
    const base = ok ? H_[a].value : 0, gain = ok ? H_[b].value / base - 1 : 0;
    const pct = (x) => `${x >= 0 ? "+" : "−"}${Math.abs(100 * x).toFixed(0)}%`;
    const steps = ok ? H_.slice(a + 1, b + 1).map((h, k) => `${pct(h.value / H_[a + k].value - 1)} ${H_[a + k].year}–${h.year}`).join(", ") : "";
    return `<div class="hub-sub">People in the plan area</div><div class="hub-hist">${H_.map((h, i) => {
      const mark = ok && i >= a && i <= b ? `<i class="hub-hist-mark${i === a ? " first" : ""}${i === b ? " last" : ""}" style="left:${pc(base)}%"></i>` : "";
      const tag = ok && i === b ? ` <b class="hub-hist-gain">${pct(gain)} since ${esc(G.from)}</b>` : "";
      const r = Array.isArray(h.value), lo = r ? h.value[0] : h.value, cls = { census: "c", ours: "r", plan: "p" }[h.cls] || "c";
      const num = r ? `${fmt(h.value[0])}–${fmt(h.value[1])}` : fmt(h.value);
      return `<div class="hub-hist-row"><span class="hub-hist-y">${esc(h.year)}</span><div class="hub-hist-bar"><i class="${cls}" style="width:${pc(lo)}%"></i>${r ? `<i class="p2" style="width:${(pc(h.value[1]) - pc(lo)).toFixed(1)}%"></i>` : ""}${mark}</div>
        <span class="hub-hist-n">${h.src ? `<a href="${esc(h.src)}" target="_blank" rel="noopener">${num}</a>` : num}${tag} <span class="dim">${esc(h.label || "")}</span></span></div>`;
    }).join("")}</div>${ok ? `<div class="dim hub-note hub-hist-note"><b>${pct(gain)}</b> from ${esc(G.from)} to ${esc(G.to)} (${steps}). ${esc(G.note || "")}</div>` : ""}`;
  }
  function renderOverview(body, plan, st) {
    if (plan.overview && !(st && st.plan)) {           // a plan with no comparison yet: the registry's own figures
      const O = plan.overview;
      body.innerHTML = `<div class="hub-tiles">${(O.tiles || []).map((t) =>
          `<${t.href ? `a href="${esc(t.href)}" target="_blank" rel="noopener"` : "div"} class="hub-tile ${esc(t.cls || "")}"><b>${esc(t.value)}</b><span>${esc(t.label)}</span></${t.href ? "a" : "div"}>`).join("")}</div>
        ${histHtml(O.history, O.growth)}
        ${(O.notes || []).map((n) => `<div class="dim hub-note">${esc(n)}</div>`).join("")}
        <div class="hub-actions">${(O.links || []).map(([label, href]) => `<a class="hub-link" href="${esc(href)}" target="_blank" rel="noopener">${esc(label)} ↗</a>`).join("")}
        ${plan.method_url ? `<a class="hub-link" href="${esc(plan.method_url)}" target="_blank" rel="noopener">How the map was traced ↗</a>` : ""}</div>`;
      return;
    }
    const h = st && st.plan && st.plan.homes;
    const tile = (n, l, cls) => `<div class="hub-tile ${cls || ""}"><b>${fmt(n)}</b><span>${l}</span></div>`;
    body.innerHTML = `<div class="hub-tiles">
        ${st ? `<div class="hub-tile"><b>${st.plan.area_km2}</b><span>km² plan area</span></div>` : ""}
        ${h ? tile(h.existing, String(h.today_source || "").includes("census") ? "homes today (2021 census)" : "homes in 2009 (estimate)") +
              tile(h.current, "current zoning maximum") +
              tile(h.plan_limits != null ? h.plan_limits : h.plan_max, "plan maximum (lots combined)", "cap") +
              (h.realistic != null ? tile(h.realistic, "realistic, 30 years", "real") : "") : ""}
      </div>
      ${h ? `<div class="dim hub-note">The maximums are upper bounds: every lot rebuilt at once. Realistic is what plausibly gets built in 30 years.</div>`
          : `<div class="dim hub-note">Run the comparison to see homes here.</div>`}
      <div class="hub-actions">
        ${(plan.casestudies || []).some((id) => H.studies[id]) ? `<button type="button" class="hub-study hub-go">▶ Play the comparison</button>` : ""}
        ${plan.method_url ? `<a class="hub-link" href="${esc(plan.method_url)}" target="_blank" rel="noopener">How these numbers are made ↗</a>` : ""}
      </div>`;
    const go = body.querySelector(".hub-go");
    if (go) go.onclick = () => playStudy(plan, (plan.casestudies || []).find((id) => H.studies[id]));
  }

  function renderComparisons(body, plan) {
    const ids = (plan.casestudies || []).filter((id) => H.studies[id]);
    const isTool = (id) => ["custom", "chapters"].includes(H.studies[id].kind);
    const places = ids.filter((id) => !isTool(id)), tools = ids.filter(isTool);
    const [first, ...rest] = places;
    const TOOL_NOTE = { custom: "Pick the rules for each neighbourhood; homes, people and services follow.", chapters: "What drives the plan, one step at a time: the subway, tower limits, views, heritage, floodplain." };
    body.innerHTML = (ids.length ? (first ? `<button type="button" class="hub-study" data-id="${esc(first)}">▶ ${esc(H.studies[first].button_label)}<span class="dim">${esc(H.studies[first].title)}</span></button>` : "") + `
      ${rest.length ? `<div class="hub-sub">By neighbourhood or block</div><div class="hub-chips">${rest.map((id) =>
        `<button type="button" class="hub-chip" data-id="${esc(id)}">▶ ${esc(H.studies[id].button_label)}</button>`).join("")}</div>` : ""}
      ${places.length ? `<div class="dim hub-note">Today → current zoning → capacity → a realistic 30 years. Hover lots to pause.</div>` : ""}
      ${tools.length || plan.scaleup ? `<div class="hub-sub">Explore it yourself</div><div class="hub-tools">${tools.map((id) =>
        `<button type="button" class="hub-toolcard" data-id="${esc(id)}"><b>${esc(H.studies[id].button_label)}</b><span>${esc(TOOL_NOTE[H.studies[id].kind] || H.studies[id].subtitle || "")}</span></button>`).join("")}
        ${plan.scaleup ? `<div class="hub-toolcard wide"><b>From one building to the plan</b><span>${esc(plan.scaleup)}</span></div>` : ""}</div>` : ""}`
      : (plan.before_after || plan.story ? "" : `<div class="dim">No comparisons built yet.</div>`))
      + (plan.story ? `<button type="button" class="hub-study" id="hub-story">▶ ${esc(plan.story.title)}<span class="dim">${esc(plan.story.subtitle || "")}</span></button>` : "")
      + (plan.before_after ? beforeAfterHtml(plan.before_after) : "") + `
      ${plan.examples ? `<div class="hub-sub">Examples</div><button type="button" class="hub-chip" id="hub-examples">▶ ${esc(plan.examples.label)}</button>
        <div class="dim hub-note">${esc(plan.examples.note || "")}</div>` : ""}
      ${(plan.tools || []).length ? `<div class="hub-sub">Try it yourself</div>${plan.tools.map((t) =>
        `<a class="hub-tool" href="${esc(t.href)}" target="_blank" rel="noopener">${esc(t.label)} ↗</a>${t.note ? `<div class="dim hub-note">${esc(t.note)}</div>` : ""}`).join("")}` : ""}`;
    body.querySelectorAll("[data-id]").forEach((b) => (b.onclick = () => playStudy(plan, b.dataset.id)));
    const ex = body.querySelector("#hub-examples"); if (ex) ex.onclick = () => openExamples(plan);
    if (plan.before_after) wireFlipbook(body, plan.before_after.flipbook);
    const sb = body.querySelector("#hub-story"); if (sb) sb.onclick = () => openStory(body, plan, 0);
  }

  // ------------------------------------------------------------------ a stepped story over the plan's own layers (registry "story")
  // Each step switches on its layers (and off the plan's other GeoJSON layers) and shows a number with its caption.
  function openStory(body, plan, k) {
    const S = plan.story, st = S.steps[k], groups = (plan.layer_groups || []).filter((g) => g.own === "geo");
    for (const g of groups) {
      const on = st.layers.includes(g.key);
      if (!!H.own[g.key] !== on) { setGeo(g, on); H.own[g.key] = on; }
    }
    const missing = st.layers.filter((key) => !groups.some((g) => g.key === key));
    body.innerHTML = `<button type="button" class="hub-linkbtn" id="hub-story-back">← All comparisons</button>
      <div class="hub-story"><div class="hub-story-k">${esc(S.title)} · ${k + 1} of ${S.steps.length}</div>
        <div class="hub-story-dots">${S.steps.map((x, i) => `<button type="button" class="${i === k ? "on" : i < k ? "done" : ""}" data-k="${i}" title="${esc(x.title)}">${esc(x.title)}</button>`).join("")}</div>
        <h3>${esc(st.title)}</h3><div class="hub-story-v">${esc(st.value)}</div><div class="dim hub-story-m">${esc(st.metric)}</div>
        <p>${esc(st.text)}${st.src ? ` <a href="${esc(st.src)}" target="_blank" rel="noopener">source ↗</a>` : ""}</p>
        ${missing.length ? `<div class="dim hub-note">This step's map layer isn't built yet: run cambie_zoning.py.</div>` : ""}
        <div class="hub-story-nav"><button type="button" id="hub-story-prev"${k ? "" : " disabled"}>‹ Back</button>
          <button type="button" id="hub-story-next"${k < S.steps.length - 1 ? "" : " disabled"}>Next ›</button></div></div>`;
    const go = (i) => openStory(body, plan, Math.max(0, Math.min(S.steps.length - 1, i)));
    body.querySelector("#hub-story-back").onclick = () => showTab(plan, "comparisons");
    body.querySelector("#hub-story-prev").onclick = () => go(k - 1);
    body.querySelector("#hub-story-next").onclick = () => go(k + 1);
    body.querySelectorAll(".hub-story-dots button").forEach((b) => (b.onclick = () => go(+b.dataset.k)));
  }

  // ------------------------------------------------------------------ before and after (registry "before_after")
  function beforeAfterHtml(B) {
    const num = (v) => (Array.isArray(v) ? `${fmt(v[0])}–${fmt(v[1])}` : fmt(v));
    const rows = (B.rows || []).map((r) => {
      const b = r.before[0], a = Array.isArray(r.after[0]) ? r.after[0] : [r.after[0], r.after[0]], top = Math.max(b, a[1]) || 1;
      const pc = (v) => Math.max(1, (100 * v) / top).toFixed(1);
      return `<div class="hub-ba-row"><div class="hub-ba-l">${esc(r.label)}</div>
        <div class="hub-ba-line"><span class="hub-ba-k">Before</span><div class="hub-ba-bar"><i class="b" style="width:${pc(b)}%"></i></div>
          <span class="hub-ba-n"><a href="${esc(r.src)}" target="_blank" rel="noopener">${num(b)}</a> <span class="dim">${esc(r.before[1])}</span></span></div>
        <div class="hub-ba-line"><span class="hub-ba-k">Plan</span><div class="hub-ba-bar"><i class="a" style="width:${pc(a[0])}%"></i><i class="a2" style="width:${(pc(a[1]) - pc(a[0])).toFixed(1)}%"></i></div>
          <span class="hub-ba-n"><a href="${esc(r.src)}" target="_blank" rel="noopener">${num(r.after[0])}</a> <span class="dim">${esc(r.after[1])}</span></span></div>
        ${r.so_far ? `<div class="dim hub-ba-sofar">So far: ${r.so_far_src ? `<a href="${esc(r.so_far_src)}" target="_blank" rel="noopener">${esc(r.so_far)}</a>` : esc(r.so_far)}</div>` : ""}</div>`;
    }).join("");
    const L = B.land ? `<div class="hub-ba-row"><div class="hub-ba-l">Land</div><div class="hub-ba-land">
        <span class="k">Before</span><span>${esc(B.land.before)}</span><span class="k">So far</span><span>${esc(B.land.so_far || "")}</span>
        <span class="k">Plan</span><span>${esc(B.land.after)}</span></div></div>` : "";
    const F = B.flipbook ? `<div class="hub-sub">Before, today and the plan's vision <span class="dim" id="fb-n"></span></div>
      <div class="hub-flip"><div class="hub-flip-seg"></div>
        <img id="fb-img" alt="" title="Click to flip"><div class="hub-flip-cap" id="fb-cap"></div>
        <div class="hub-flip-nav"><button type="button" id="fb-prev" aria-label="Previous">‹</button><span id="fb-dots"></span><button type="button" id="fb-next" aria-label="Next">›</button>
          <span class="hub-flip-go"><button type="button" class="hub-linkbtn" id="fb-map">Show on map</button><a id="fb-sv" target="_blank" rel="noopener">Today (Street View) ↗</a></span></div>
        <div class="dim hub-note">${esc(B.flipbook.note || "")}</div></div>` : "";
    return `${F}<div class="hub-sub">${esc(B.title || "Before and after")}</div>${B.intro ? `<div class="dim hub-note">${esc(B.intro)}</div>` : ""}${rows}${L}`;   // pictures first
  }
  // Each page shows its states in order: Street View before and now at the illustration's viewpoint when they have been
  // captured (scripts/add_streetview.py), otherwise the Public Realm Plan photo; then the plan's illustration.
  function flipStates(p) {
    const st = [];
    if (p.sv_before) st.push({ k: "sv_before", label: p.sv_before.date ? `Before (${p.sv_before.date.slice(0, 4)})` : "Before", src: p.sv_before.src,
      cap: `Street View, ${p.sv_before.date_text || p.sv_before.date || "before the plan"}, at the illustration's viewpoint`, credit: "Imagery © Google" });
    if (p.sv_now) st.push({ k: "sv_now", label: p.sv_now.date ? `Today (${p.sv_now.date.slice(0, 4)})` : "Today", src: p.sv_now.src,
      cap: `Street View, ${p.sv_now.date_text || p.sv_now.date || "latest"}, same viewpoint`, credit: "Imagery © Google" });
    if (!st.length && p.then) st.push({ k: "then", label: "Then (2018)", src: p.then, cap: p.then_cap });
    st.push({ k: "vision", label: "Plan's vision", src: p.vision, cap: p.vision_cap, page: p.page });
    return st;
  }
  function wireFlipbook(body, FB) {
    if (!FB || !(FB.pages || []).length) return;
    H.fb = H.fb || { i: 0, s: null };
    const P = FB.pages, $ = (id) => body.querySelector("#" + id);
    P.forEach((p) => flipStates(p).forEach((x) => { const im = new Image(); im.src = x.src; }));   // flip without a wait
    const draw = () => {
      const p = P[H.fb.i], S = flipStates(p);
      let x = S.find((y) => y.k === H.fb.s) || S[0];
      H.fb.s = x.k;
      body.querySelector(".hub-flip-seg").innerHTML = S.map((y) => `<button type="button" data-s="${y.k}" class="${y.k === x.k ? "on" : ""}">${esc(y.label)}</button>`).join("");
      body.querySelectorAll(".hub-flip-seg button").forEach((b) => (b.onclick = () => { H.fb.s = b.dataset.s; draw(); }));
      $("fb-img").src = x.src; $("fb-img").alt = x.cap || "";
      $("fb-cap").innerHTML = `<b>${esc(p.name)}</b> · ${esc(x.cap || "")}` + (x.credit ? ` <span class="dim">${esc(x.credit)}</span>` : "") +
        (x.page ? ` <a href="https://guidelines.vancouver.ca/policy-plan-cambie-corridor.pdf#page=${x.page}" target="_blank" rel="noopener">plan p.${x.page} ↗</a>` : "");
      $("fb-n").textContent = `${H.fb.i + 1} / ${P.length}`;
      $("fb-dots").innerHTML = P.map((q, k) => `<i class="${k === H.fb.i ? "on" : ""}" data-k="${k}" title="${esc(q.name)}"></i>`).join("");
      $("fb-dots").querySelectorAll("i").forEach((d) => (d.onclick = () => { H.fb.i = +d.dataset.k; draw(); }));
      $("fb-sv").href = svUrl(p);
      if (H.fbShown) showViewpoint(p);
    };
    $("fb-img").onclick = () => { const S = flipStates(P[H.fb.i]), k = S.findIndex((y) => y.k === H.fb.s); H.fb.s = S[(k + 1) % S.length].k; draw(); };
    $("fb-prev").onclick = () => { H.fb.i = (H.fb.i + P.length - 1) % P.length; draw(); };
    $("fb-next").onclick = () => { H.fb.i = (H.fb.i + 1) % P.length; draw(); };
    $("fb-map").onclick = () => { H.fbShown = true; showViewpoint(P[H.fb.i]); };
    draw();
  }
  const svUrl = (p) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${p.at[0]},${p.at[1]}&heading=${p.heading || 0}&pitch=${p.pitch || 0}&fov=${p.fov || 80}`;
  // Fly to where an illustration was drawn from, facing its direction, with a dot on the spot.
  function showViewpoint(p) {
    const map = Z().map, pt = { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [p.at[1], p.at[0]] } }] };
    try {
      if (map.getSource("hub-fb-pt")) map.getSource("hub-fb-pt").setData(pt);
      else {
        map.addSource("hub-fb-pt", { type: "geojson", data: pt });
        map.addLayer({ id: "hub-fb-pt", type: "circle", source: "hub-fb-pt", paint: { "circle-radius": 8, "circle-color": "#e8175d", "circle-stroke-color": "#fff", "circle-stroke-width": 3 } });
      }
      setVis("hub-fb-pt", true);
      const panel = document.getElementById("hub-panel"), right = panel ? panel.offsetWidth + 40 : 0;
      map.flyTo({ center: [p.at[1], p.at[0]], zoom: 16.8, bearing: p.heading || 0, pitch: 55, padding: { right, left: 0, top: 0, bottom: 0 }, duration: 1600 });
    } catch (err) { console.warn("plan hub viewpoint:", err); }
  }

  function playStudy(plan, id) {
    closePanel();
    if (id && (H.studies[id] || {}).kind === "custom") { openCustom(plan, id); return; }
    if (!window.CASESTUDY || !id) return;
    window.CASESTUDY.onClose = () => { window.CASESTUDY.onClose = null; openPanel(plan, "comparisons"); };
    window.CASESTUDY.open(id);
  }

  // Examples (examples.js, drawing with custom.js): loaded the first time they are opened
  function loadScripts(names, done) {
    const next = (i) => {
      if (i >= names.length) return done();
      const [file, global] = names[i];
      if (window[global]) return next(i + 1);
      const s = document.createElement("script"); s.src = "/" + file; s.onload = () => next(i + 1); s.onerror = () => next(i + 1);
      document.head.appendChild(s);
    };
    next(0);
  }
  function openExamples(plan) {
    closePanel();
    loadScripts([["typology_massing.js", "DUF_TYPOLOGY"], ["custom.js", "DUF_CUSTOM"], ["examples.js", "DUF_EXAMPLES"]], () => {
      if (!window.DUF_EXAMPLES) return openPanel(plan, "comparisons");
      window.DUF_EXAMPLES.state.onClose = () => openPanel(plan, "comparisons");
      window.DUF_EXAMPLES.open(plan.examples.bundle).catch(() => openPanel(plan, "comparisons"));
    });
  }

  // "Build your own plan" (custom.js): loaded the first time it is opened
  function openCustom(plan, id) {
    const go = () => {
      window.DUF_CUSTOM.state.onClose = () => openPanel(plan, "comparisons");
      window.DUF_CUSTOM.open(id).catch(() => openPanel(plan, "comparisons"));
    };
    if (window.DUF_CUSTOM) return go();
    const s = document.createElement("script");
    s.src = "/custom.js"; s.onload = go; s.onerror = () => openPanel(plan, "comparisons");
    document.head.appendChild(s);
  }

  // Layers: one row per group in the registry ("layer_groups", ordered by how directly the layer affects density).
  // A row's checkbox drives the app's own checkboxes (kept, parked, so the map layers work as before); a tag says how
  // the layer affects the plan, and a one-line note explains it while the layer is on. Groups of several layers get a
  // mini legend from the layers' own swatches. Anything the registry doesn't mention is still shown, at the end.
  const EFFECT = { density: "Affects density", height: "Affects height", design: "Affects design", outside: "Outside City zoning", context: "Context" };
  function renderLayers(body, plan, st) {
    const L = (st && st.layers) || {};
    const moved = H.moved[plan.id] || { layers: [], toggles: [] };
    const byKey = {}, notes = [];
    for (const n of moved.layers) {
      const inp = n.querySelector && n.querySelector("input[data-bw]");
      if (inp) byKey[inp.dataset.bw] = { node: n, inp }; else notes.push(n);
    }
    for (const n of moved.toggles) {
      const inp = n.querySelector && n.querySelector("input");
      if (inp) byKey[inp.id] = { node: n, inp };
    }
    const sec = (title) => { const h = document.createElement("div"); h.className = "hub-sub"; h.textContent = title; body.appendChild(h); };
    const used = new Set();
    sec("Layers");
    for (const g of plan.layer_groups || []) {
      g.ids.forEach((id) => used.add(id));
      const parts = g.ids.map((id) => byKey[id]).filter(Boolean);
      if (g.hidden || (!parts.length && !g.own)) continue;
      body.appendChild(layerRow(g, parts, L));
    }
    for (const [id, part] of Object.entries(byKey)) {      // not in the registry: shown as it is, at the end
      if (used.has(id) || moved.toggles.includes(part.node)) continue;
      body.appendChild(part.node);
      if (L[id] && L[id].text) { const d = document.createElement("div"); d.className = "hub-stat"; d.textContent = L[id].text; body.appendChild(d); }
    }
    const rest = moved.toggles.filter((n) => { const i = n.querySelector && n.querySelector("input"); return !(i && used.has(i.id)); });
    if (rest.length) { sec("Views and massing"); rest.forEach((n) => body.appendChild(n)); }
    notes.forEach((n) => { n.classList.add("hub-ack"); body.appendChild(n); });
  }

  function swatchOf(node) {                       // the colour square the app draws in a layer's label
    for (const el of node.querySelectorAll("*")) {
      const c = el.style && (el.style.background || el.style.backgroundColor);
      if (c && el.tagName !== "INPUT") return c;
    }
    return null;
  }
  function layerRow(g, parts, L) {
    const row = document.createElement("div");
    row.className = "hub-layer";
    row.dataset.group = g.key;
    const sw = parts.length === 1 ? swatchOf(parts[0].node) : null;
    row.innerHTML = `<label class="hub-lrow"><input type="checkbox" class="hub-master">` +
      (sw ? `<i class="hub-sw" style="background:${esc(sw)}"></i>` : "") +
      `<span class="hub-lname">${esc(g.label)}</span>${g.effect ? `<span class="hub-effect ${esc(g.effect)}">${EFFECT[g.effect] || ""}</span>` : ""}</label>` +
      (parts.length > 1 ? `<div class="hub-mini">${parts.map((p) => {
        const c = swatchOf(p.node), name = (p.node.textContent || "").replace(/\(.*?\)/g, "").trim();
        return `<span>${c ? `<i class="hub-sw" style="background:${esc(c)}"></i>` : ""}${esc(name)}</span>`; }).join("")}</div>` : "") +
      (g.stat && L[g.stat] && L[g.stat].text ? `<div class="hub-stat">${esc(L[g.stat].text)}</div>` : "") +
      (g.note ? `<div class="hub-why" hidden>${esc(g.note)}</div>` : "");
    const master = row.querySelector(".hub-master"), why = row.querySelector(".hub-why");
    if (g.own) {                                   // a layer the hub draws itself (e.g. only the views crossing the plan)
      const OWN = { "plan-views": setPlanViews, geo: (on) => setGeo(g, on) };
      const set = OWN[g.own], key = g.own === "geo" ? g.key : g.own;
      master.checked = !!H.own[key];
      if (why) why.hidden = !master.checked;
      master.onchange = () => { if (set) set(master.checked); H.own[key] = master.checked; if (why) why.hidden = !master.checked; };
      if ((g.legend || []).length) {
        const lg = document.createElement("div"); lg.className = "hub-mini hub-legend";
        lg.innerHTML = g.legend.map(([name, c]) => `<span><i class="hub-sw" style="background:${esc(c)}"></i>${esc(name)}</span>`).join("");
        row.appendChild(lg);
      }
      if (g.stat === "view-cones" && L["view-cones"] && L["view-cones"].lots != null) row.appendChild(viewDetail(L["view-cones"]));
      return row;
    }
    let driving = false;                           // while the row switches its layers, their events don't re-sync it
    const sync = () => { if (driving) return; master.checked = parts.some((p) => p.inp.checked); if (why) why.hidden = !master.checked; };
    master.onchange = () => {
      const on = master.checked;
      driving = true;
      for (const p of parts) {
        if (p.inp.checked !== on) { p.inp.checked = on; p.inp.dispatchEvent(new Event("change", { bubbles: true })); }
      }
      driving = false;
      master.checked = on;
      if (why) why.hidden = !on;
    };
    parts.forEach((p) => p.inp.addEventListener("change", sync));   // e.g. another control switched it
    sync();
    if (g.stat === "heritage" && L.heritage && L.heritage.bonus) row.appendChild(heritageDetail(L.heritage.bonus));
    if (g.stat === "floodplain" && L.floodplain && L.floodplain.lots != null) row.appendChild(floodDetail(L.floodplain));
    if (g.stat === "view-cones" && L["view-cones"] && L["view-cones"].lots != null) row.appendChild(viewDetail(L["view-cones"]));
    return row;
  }

  // details on demand: a <details> per layer keeps the panel short
  function detail(summary, html) {
    const d = document.createElement("details");
    d.className = "hub-detail";
    d.innerHTML = `<summary>${summary}</summary><div class="hub-detail-body">${html}</div>`;
    return d;
  }
  function heritageDetail(b) {
    const d = detail("Heritage bonus: what could it add?",
      `<input type="range" class="hub-range" min="0" max="${b.lots}" step="1" value="${Math.min(H.herN || 0, b.lots)}" aria-label="Heritage lots using the bonus">
       <div class="hub-out"></div>
       <div class="dim">${esc(b.rule)}: up to ${Math.round(b.share * 100)}% more floor space for keeping a heritage building.</div>`);
    const r = d.querySelector(".hub-range"), out = d.querySelector(".hub-out");
    const upd = () => {
      H.herN = +r.value;
      const add = b.lots ? Math.round(b.homes_all * H.herN / b.lots) : 0;
      out.innerHTML = `<b>${fmt(H.herN)}</b> of ${fmt(b.lots)} heritage lots (<b>${b.lots ? Math.round(100 * H.herN / b.lots) : 0}%</b>) use the bonus → <b>+${fmt(add)}</b> homes` +
        `<div class="dim">${fmt(b.listed)} listed · ${fmt(b.protected)} protected</div>`;
    };
    r.oninput = upd; upd();
    return d;
  }
  function floodDetail(f) {
    return detail("Floodplain: lots and homes",
      `<div class="hub-chips static"><span class="hub-pill">${fmt(f.lots)} lots</span><span class="hub-pill">${fmt(f.capacity_homes)} homes of capacity</span></div>
       <div class="dim">New homes here must meet the flood construction level. <a href="https://vancouver.ca/green-vancouver/flood-proofing-buildings.aspx" target="_blank" rel="noopener">City guidance ↗</a></div>`);
  }
  function viewDetail(v) {
    const wrap = document.createElement("div");
    wrap.innerHTML = `<label class="hub-toggle hub-vc-top"><input type="checkbox" class="hub-vc"${H.vcOn ? " checked" : ""}>
      <span><span class="hub-warn">⚠</span> Mark the <b>${fmt(v.lots)} lots</b> under protected views</span></label>`;
    wrap.appendChild(detail(`Lots under protected views: details`,
      `<div class="hub-chips static"><span class="hub-pill warn">${fmt(v.lots)} lots</span><span class="hub-pill warn">${fmt(v.capacity_homes)} homes of capacity</span></div>
       ${(v.areas || []).length ? `<div class="dim">Most affected: ${v.areas.map(esc).join(" · ")}</div>` : ""}
       <div class="dim">Towers here must stay below the view; the City has not published view heights, so check before massing.</div>`));
    wrap.querySelector(".hub-vc").onchange = (e) => setViewWarnings(e.target.checked);
    return wrap;
  }

  // ------------------------------------------------------------------ a plan layer from a GeoJSON file (registry: own "geo")
  // Each feature carries its own colour ("colour") and a label; hovering shows the label and the feature's rule line.
  async function setGeo(g, on) {
    const map = Z().map, id = "hub-geo-" + g.key;
    H.geo = H.geo || {};
    if (on && !H.geo[g.key]) {
      try { const r = await fetch(g.url); H.geo[g.key] = r.ok ? await r.json() : null; } catch (_) { H.geo[g.key] = null; }
      if (!H.geo[g.key]) return;
    }
    try {
      if (on && !map.getSource(id)) {
        map.addSource(id, { type: "geojson", data: H.geo[g.key] });
        map.addLayer({ id: id + "-fill", type: "fill", source: id, paint: { "fill-color": ["coalesce", ["get", "colour"], "#888"], "fill-opacity": 0.62 } });
        map.addLayer({ id: id + "-line", type: "line", source: id, paint: { "line-color": "#fff", "line-width": 0.6, "line-opacity": 0.8 } });
      }
      setVis(id + "-fill", on); setVis(id + "-line", on);
    } catch (_) { /* style mid-change */ }
    H.geoOn = H.geoOn || {}; H.geoOn[g.key] = on ? g : null;
    if (!on) geoTip(null);
    geoLegend();
  }
  // A legend in the bottom-left corner while any plan layer from GeoJSON is on (folds to its title).
  function geoLegend() {
    const on = Object.values(H.geoOn || {}).filter((g) => g && (g.legend || []).length);
    let el = document.getElementById("hub-geo-legend");
    if (!on.length) { if (el) el.hidden = true; return; }
    if (!el) { el = document.createElement("div"); el.id = "hub-geo-legend"; el.className = "hub-geo-legend"; document.body.appendChild(el); }
    const open = !H.legendClosed;
    el.innerHTML = `<button type="button" class="hub-gl-h" title="${open ? "Fold" : "Show"} the legend">${esc([...new Set(on.map((g) => g.legend_title || g.label))].join(" · "))}<span>${open ? "▾" : "▸"}</span></button>` +
      (open ? `<div class="hub-gl-b">${[...new Map(on.flatMap((g) => g.legend).map(([n, c]) => [n, c])).entries()].map(([n, c]) => `<span><i class="hub-sw" style="background:${esc(c)}"></i>${esc(n)}</span>`).join("")}</div>` : "");
    el.querySelector(".hub-gl-h").onclick = () => { H.legendClosed = open; geoLegend(); };
    el.hidden = false;
  }
  function geoTip(e) {
    const on = Object.values(H.geoOn || {}).filter(Boolean);
    let tip = document.getElementById("hub-geo-tip");
    if (!e || !on.length) { if (tip) tip.hidden = true; return; }
    const map = Z().map;
    let f = null;
    try { f = map.queryRenderedFeatures([e.point.x, e.point.y], { layers: on.map((g) => "hub-geo-" + g.key + "-fill").filter((l) => map.getLayer(l)) })[0]; } catch (_) { f = null; }
    if (!f) { if (tip) tip.hidden = true; return; }
    if (!tip) { tip = document.createElement("div"); tip.id = "hub-geo-tip"; tip.className = "hub-geo-tip"; document.body.appendChild(tip); }
    const p = f.properties || {};
    tip.innerHTML = `<b>${esc(p.label || "")}</b>` +
      (p.storeys && p.storeys !== "null" ? `<div>Up to ${esc(p.storeys)} storeys${p.fsr_text ? ` · ${esc(p.fsr_text)} FSR` : ""}</div>` : (p.fsr_text ? `<div>${esc(p.fsr_text)}</div>` : "")) +
      (p.note ? `<div class="dim">${esc(p.note)}</div>` : "") + (p.pages ? `<div class="dim">Plan PDF p. ${esc(p.pages)}</div>` : "");
    const r = map.getCanvasContainer().getBoundingClientRect();
    tip.style.left = Math.min(r.left + e.point.x + 14, window.innerWidth - 300) + "px";
    tip.style.top = (r.top + e.point.y + 14) + "px";
    tip.hidden = false;
  }

  // ------------------------------------------------------------------ the plan's protected views (only those crossing it)
  async function setPlanViews(on) {
    const map = Z().map;
    if (on && !H.pvData) {
      try { const r = await fetch("/api/broadway/plan-views"); H.pvData = r.ok ? await r.json() : null; } catch (_) { H.pvData = null; }
    }
    if (on && H.pvData) {
      try {
        if (!map.getSource("hub-pv-cones")) {
          map.addSource("hub-pv-cones", { type: "geojson", data: H.pvData.cones });
          map.addSource("hub-pv-apex", { type: "geojson", data: H.pvData.apex });
          map.addLayer({ id: "hub-pv-fill", type: "fill", source: "hub-pv-cones", paint: { "fill-color": "#6a3d9a", "fill-opacity": 0.1 } });
          map.addLayer({ id: "hub-pv-line", type: "line", source: "hub-pv-cones", paint: { "line-color": "#6a3d9a", "line-width": 1, "line-opacity": 0.6 } });
          map.addLayer({ id: "hub-pv-apex", type: "circle", source: "hub-pv-apex",
            paint: { "circle-radius": ["+", 4, ["coalesce", ["get", "n"], 1]], "circle-color": "#4a1d7a", "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 } });
        }
      } catch (_) { /* style mid-change */ }
    }
    for (const id of ["hub-pv-fill", "hub-pv-line", "hub-pv-apex"]) setVis(id, on);
  }
  function onPvHover(e) {
    const f = e.features && e.features[0];
    if (!f) return;
    // the same rich popup as the citywide layer (photos, every view from this viewpoint) when the app provides it
    if (typeof vcViewHtml === "function" && typeof vcShow === "function") { vcShow(e.lngLat, vcViewHtml(f.properties)); return; }
    let views = [];
    try { views = JSON.parse(f.properties.views || "[]"); } catch (_) { views = []; }
    const html = `<div class="hub-name">${views.length > 1 ? views.length + " protected views" : "Protected view " + esc(f.properties.view_number)}</div>` +
      `<ul class="hub-views">${(views.length ? views : [f.properties]).map((v) => `<li>View ${esc(v.view_number)} · ${esc(v.view_cone_name)}</li>`).join("")}</ul>`;
    if (!H.pvPopup) H.pvPopup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10, maxWidth: "280px", className: "hub-pop" }).setLngLat(e.lngLat).addTo(Z().map);
    H.pvPopup.setLngLat(e.lngLat).setHTML(html);
  }

  // One hover for the hub's view layers, called from the canvas listener: viewpoint dots first, then lots under a
  // view, then the cones themselves (every view crossing the point under the mouse).
  function layerHover(point) {
    const map = Z().map, want = ["hub-pv-apex", "hub-vc-fill", "hub-pv-fill"];
    const on = want.filter((l) => { try { return map.getLayer(l) && map.getLayoutProperty(l, "visibility") !== "none"; } catch (_) { return false; } });
    const fs = on.length ? map.queryRenderedFeatures([point.x, point.y], { layers: on }) : [];
    const lngLat = map.unproject([point.x, point.y]);
    const pick = (l) => fs.filter((f) => f.layer && f.layer.id === l);
    const apex = pick("hub-pv-apex"), lots = pick("hub-vc-fill"), cones = pick("hub-pv-fill");
    if (apex.length) { H.pvOver = true; onPvHover({ features: apex, lngLat }); hideVc(); return; }
    if (H.pvOver) { H.pvOver = false; if (typeof vcHideSoon === "function") vcHideSoon(); }
    if (lots.length) { onVcHover({ features: lots, lngLat }); return; }
    if (cones.length) { onConeHover(cones, lngLat); return; }
    hideVc();
    if (H.pvPopup && !H.pvOver) { H.pvPopup.remove(); H.pvPopup = null; }
  }
  function hideVc() { if (H.vcPopup) { H.vcPopup.remove(); H.vcPopup = null; } }
  function onConeHover(cones, lngLat) {
    const seen = new Set(), rows = [];
    for (const f of cones) {
      const p = f.properties || {}, name = p.view_cone_name || p.name || "", num = p.view_number || p.number || "";
      const k = num + name; if (seen.has(k)) continue; seen.add(k);
      rows.push(`<li>${num ? `View ${esc(num)} · ` : ""}${esc(name || "protected view")}</li>`);
    }
    const html = `<div class="hub-name">${rows.length > 1 ? rows.length + " protected views cross here" : "A protected view crosses here"}</div>` +
      `<ul class="hub-views">${rows.slice(0, 5).join("")}${rows.length > 5 ? `<li>+${rows.length - 5} more</li>` : ""}</ul><div class="dim">Buildings here must stay below the view.</div>`;
    if (!H.vcPopup) H.vcPopup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10, maxWidth: "260px", className: "hub-pop" }).setLngLat(lngLat).addTo(Z().map);
    H.vcPopup.setLngLat(lngLat).setHTML(html);
  }

  // ------------------------------------------------------------------ warning layer: lots under protected views
  async function setViewWarnings(on) {
    H.vcOn = on;
    const map = Z().map;
    if (on && !H.vcData) {
      try { const r = await fetch("/api/broadway/viewcone-lots"); H.vcData = r.ok ? await r.json() : null; } catch (_) { H.vcData = null; }
    }
    if (on && H.vcData) {
      try {
        if (!map.getSource("hub-vc")) map.addSource("hub-vc", { type: "geojson", data: H.vcData });
        if (!map.getLayer("hub-vc-fill")) {
          map.addLayer({ id: "hub-vc-fill", type: "fill", source: "hub-vc", paint: { "fill-color": "#f59e0b", "fill-opacity": 0.28 } });
          map.addLayer({ id: "hub-vc-line", type: "line", source: "hub-vc", paint: { "line-color": "#b45309", "line-width": 1.2, "line-dasharray": [2, 1.5] } });
        }
      } catch (_) { /* style mid-change */ }
    }
    setVis("hub-vc-fill", on); setVis("hub-vc-line", on);
  }
  function onVcHover(e) {
    const f = e.features && e.features[0];
    if (!f) return;
    const views = String(f.properties.views || "").split("; ").filter(Boolean);
    const html = `<div class="hub-name"><span class="hub-warn">⚠</span> Under a protected view</div>` +
      `<div class="dim">${esc(f.properties.a || "")}${f.properties.p ? " · " + esc(f.properties.p) : ""}</div>` +
      `<ul class="hub-views">${views.slice(0, 3).map((v) => `<li>${esc(v)}</li>`).join("")}${views.length > 3 ? `<li>+${views.length - 3} more</li>` : ""}</ul>` +
      `<div class="dim">Heights may be capped by the view.</div>`;
    if (!H.vcPopup) H.vcPopup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10, maxWidth: "260px", className: "hub-pop" }).setLngLat(e.lngLat).addTo(Z().map);
    H.vcPopup.setLngLat(e.lngLat).setHTML(html);
  }

  // ------------------------------------------------------------------ closing: keep the moved controls alive
  function parkControls() {
    if (!H.parking) { H.parking = document.createElement("div"); H.parking.hidden = true; document.body.appendChild(H.parking); }
    for (const g of Object.values(H.moved)) [...g.layers, ...g.toggles].forEach((n) => H.parking.appendChild(n));
  }
  function closePanel() {
    if (!H.panel) return;
    const was = (H.plans || []).find((x) => x.id === H.panel.dataset.plan);
    for (const g of (was && was.layer_groups) || []) {          // a plan's layers go with its panel
      if (g.own === "geo" && H.own[g.key]) { setGeo(g, false); H.own[g.key] = undefined; }
      if (g.own === "plan-views" && H.own["plan-views"]) { setPlanViews(false); H.own["plan-views"] = false; }
    }
    if (H.vcOn) setViewWarnings(false);
    hideVc(); if (H.pvPopup) { H.pvPopup.remove(); H.pvPopup = null; }
    for (const id of (was && was.controls) || []) {               // and the app's own toggles it took over (layers, terrain, massing)
      const el = document.getElementById(id); if (!el) continue;
      const boxes = el.matches("input") ? [el] : [...el.querySelectorAll('input[type="checkbox"]')];
      for (const b of boxes) if (b.checked) { b.checked = false; b.dispatchEvent(new Event("change", { bubbles: true })); }
    }
    parkControls();
    H.panel.remove(); H.panel = null;
    if (H.fbShown) { H.fbShown = false; setVis("hub-fb-pt", false); }
    showBoundary();
  }

  // for exploratory massing and the parcel panel: every plan flag at a point
  async function flagsAt(lng, lat) {
    try { const r = await fetch(`/api/broadway/lot-flags?lng=${lng}&lat=${lat}`); return r.ok ? await r.json() : null; } catch (_) { return null; }
  }

  window.addEventListener("load", () => setTimeout(init, 200));
  if (document.readyState === "complete") setTimeout(init, 200);
  Object.assign(H, { openPanel, closePanel, offer, flagsAt, showTab, setViewWarnings });
  window.PLANHUB_API = { flagsAt, openPanel: (id) => { const p = H.plans.find((x) => x.id === id); if (p) return openPanel(p); } };
})();
