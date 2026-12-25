/* Case studies: step through policy scenarios for one area on the map, as a playable, scrubbable comparison.
 *
 * Generic: everything shown comes from a bundle, data/casestudies/<id>.json (built by
 * research/analyses/broadway-extension/scripts/build_casestudy.py), listed in data/casestudies/index.json.
 * A new case study (another neighbourhood or city) is a new config and scenario run; this file does not change.
 *
 * On the map: every parcel coloured by the floor space (FSR band) its scenario allows; each step sweeps outward
 * from the study's focus point (e.g. a station). In the panel: play / pause, a timeline to scrub, step buttons,
 * a homes counter, the step's caption, the parcel under the pointer (hovering pauses playback), and a summary with
 * totals, a heritage-retention slider, real projects compared with the model, caveats and sources. Clicking a lot
 * pins its card, with a button that closes the comparison and opens the lot in parcel mode.
 * Keyboard while open: space plays or pauses, left / right arrows step, Esc closes.
 */
(function () {
  "use strict";
  const PAL = ["#e9ecf1", "#cdd3de", "#f2cd97", "#eba85c", "#e08a2b", "#d4524a", "#c2185b"];   // FSR bands, light map
  const HL_LEN = 1.1;                       // how long a step's highlight lasts (s)
  const sweepOf = (dur) => [0.1, Math.max(0.9, dur * 0.55)];   // the sweep fills the first half of a step; the rest is for reading
  const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fmt = (n) => (n == null ? "–" : Number(n).toLocaleString("en-CA"));
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const marked = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<mark class="cs-mark">$1</mark>');
  const seg = (t, a, b) => clamp01((t - a) / (b - a));
  const eio = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const mapOf = () => (window.__zl && window.__zl.map) || null;

  const CS = { pinned: false, b: null, starts: [], T: 0, t: 0, playing: false, raf: 0, last: 0, maxDist: 1000, hoverPause: true, shownStep: -2, herShare: 0 };
  window.CASESTUDY = CS;

  // ------------------------------------------------------------------ toolbar
  async function initButton() {
    if (window.PLANHUB) return;            // planhub.js lists case studies inside each plan's panel instead
    let list = [];
    try { const r = await fetch("/api/casestudies"); if (r.ok) list = (await r.json()).casestudies || []; } catch (_) { return; }
    if (!list.length) return;
    const bar = document.querySelector(".mapToggles");
    if (!bar || document.getElementById("csButton")) return;
    let el;
    if (list.length === 1) {
      el = document.createElement("button");
      el.id = "csButton"; el.className = "cs-btn"; el.type = "button";
      el.textContent = list[0].button_label;
      el.title = `${list[0].title}${list[0].city ? " · " + list[0].city : ""}: step through policy scenarios on the map`;
      el.onclick = () => open(list[0].id);
    } else {
      el = document.createElement("details");
      el.id = "csButton"; el.className = "protoMenu featMenu";
      el.innerHTML = `<summary>Case studies ▾</summary><div class="glass featList">${list.map((c) =>
        `<button type="button" class="cs-item" data-id="${esc(c.id)}">${esc(c.button_label)}<span class="dim"> · ${esc(c.title)}</span></button>`).join("")}</div>`;
      el.querySelectorAll(".cs-item").forEach((b) => (b.onclick = () => { el.open = false; open(b.dataset.id); }));
    }
    const after = document.getElementById("bwLayers") || document.getElementById("cityMenu");
    if (after) after.after(el); else bar.appendChild(el);
  }

  // ------------------------------------------------------------------ open / close
  async function open(id) {
    const map = mapOf();
    if (!map) return;
    if (CS.b) close();
    let b;
    try { const r = await fetch(`/api/casestudy/${encodeURIComponent(id)}`); b = await r.json(); if (!r.ok) throw new Error(b.error || r.status); }
    catch (err) { alert("Case study unavailable: " + err.message); return; }
    CS.b = b; CS.t = 0; CS.shownStep = -2; CS.herShare = 0;
    CS.starts = []; let acc = 0;
    for (const s of b.steps) { CS.starts.push(acc); acc += s.dur; }
    CS.T = acc + (b.end_dur != null ? b.end_dur : 6);
    CS.maxDist = Math.max(400, ...b.parcels.features.map((f) => f.properties.dist || 0)) + 30;
    // the counter follows the lots the sweep has actually reached: for each step, the homes each lot adds,
    // in order of distance from the focus, summed as the sweep passes (homes per lot = floor area / m2 per home)
    const per = b.conversion.gross_m2_per_home / b.conversion.efficiency;
    const lots = b.parcels.features.map((f) => f.properties).filter((p) => b.kind === "chapters" || String(p.res) === "true").sort((x, y) => x.dist - y.dist);
    CS.changed = b.steps.map((st, k) => !st.highlight_lots || !k ? [] : b.parcels.features.map((f, j) => {
      const a = +f.properties["g" + (k - 1)], c = +f.properties["g" + k];
      return Math.abs(c - a) > Math.max(50, 0.05 * a) ? j : -1; }).filter((j) => j >= 0));
    CS.hlStep = -2;
    CS.chapters = b.kind === "chapters";      // a "what shapes the plan" story: each chapter counts its own value from zero
    CS.reveal = b.steps.map((_, k) => {
      const dist = [], cum = []; let acc = 0;
      // weight by the size of each lot's change, up or down (the realistic step mostly goes down)
      for (const p of lots) {
        acc += CS.chapters ? Math.abs(+p["v" + k] || 0) : Math.abs(+p["g" + k] - (k ? +p["g" + (k - 1)] : 0)) / per;
        dist.push(p.dist); cum.push(acc);
      }
      return { dist, cum, total: acc };
    });
    window.__csOpen = true;
    buildPanel();
    addLayers(map);
    const c = b.camera || {};
    map.easeTo({ center: c.center, zoom: c.zoom, pitch: c.pitch || 0, bearing: c.bearing || 0, duration: 1200,
      padding: { top: 90, bottom: 20, left: 20, right: 420 } });   // frame the area beside the panel
    render(0);
    play(true);
  }

  function close() {
    const map = mapOf();
    pause();
    for (const [id, o] of Object.entries((CS.b && CS.b.overlays) || {})) {
      o.layers.forEach((_, j) => { if (map && map.getLayer(`cs-ov-${id}-${j}`)) map.removeLayer(`cs-ov-${id}-${j}`); });
      if (map && map.getSource("cs-ov-" + id)) map.removeSource("cs-ov-" + id);
    }
    for (const id of ["cs-proj", "cs-focus", "cs-her", "cs-hl", "cs-line", "cs-fill"]) if (map && map.getLayer(id)) map.removeLayer(id);
    for (const id of ["cs-parcels", "cs-focus-src", "cs-proj-src"]) if (map && map.getSource(id)) map.removeSource(id);
    const p = document.getElementById("cs-panel");
    if (p) p.remove();
    CS.b = null; CS.pinned = false; window.__csOpen = false;
    document.removeEventListener("keydown", onKey);
    if (typeof CS.onClose === "function") CS.onClose();
  }

  // ------------------------------------------------------------------ map layers
  const colorOf = (k) => ["match", ["get", "b" + k], 0, PAL[0], 1, PAL[1], 2, PAL[2], 3, PAL[3], 4, PAL[4], 5, PAL[5], 6, PAL[6], PAL[0]];

  function addLayers(map) {
    const b = CS.b;
    // Each lot's colour comes from its feature state "s" (the step it shows; -1 = not shown yet). The colour rule
    // itself never changes, so a frame only marks the lots whose step changed: changing a data-driven paint rule
    // every frame instead makes MapLibre rebuild the layer each time, and the map fell seconds behind the panel.
    map.addSource("cs-parcels", { type: "geojson", data: b.parcels, generateId: true });
    const byState = [-1, "rgba(0,0,0,0)"];
    const flagColour = (cb) => ["match", ["to-string", ["coalesce", ["get", cb.prop], ""]],
      ...Object.entries(cb.values).flat(), cb.else || "#eef0f4"];
    b.steps.forEach((st, k) => byState.push(k, st.colour_by ? flagColour(st.colour_by) : colorOf(k)));
    map.addLayer({ id: "cs-fill", type: "fill", source: "cs-parcels",
      paint: { "fill-color": ["match", ["coalesce", ["feature-state", "s"], -1], ...byState, "rgba(0,0,0,0)"], "fill-opacity": 0.92 } });
    CS.dist = b.parcels.features.map((f) => f.properties.dist || 0);
    CS.shown = new Int8Array(CS.dist.length).fill(-2);
    map.addLayer({ id: "cs-line", type: "line", source: "cs-parcels", paint: { "line-color": "#ffffff", "line-width": 0.6, "line-opacity": 0.8 } });
    map.addLayer({ id: "cs-hl", type: "line", source: "cs-parcels",
      paint: { "line-color": "#1d2433", "line-width": 2.6, "line-opacity": ["case", ["boolean", ["feature-state", "hl"], false], 1, 0] } });
    map.addLayer({ id: "cs-her", type: "line", source: "cs-parcels", filter: ["has", "her"], layout: { visibility: "none" },
      paint: { "line-color": ["match", ["get", "her"], "protected", "#5b2a86", "#8a5a00"], "line-width": 2.2 } });
    const fpts = b.focus_points || [b.focus];                       // where the sweeps start (one station, or every station)
    map.addSource("cs-focus-src", { type: "geojson", data: { type: "FeatureCollection", features: fpts.map((q) => ({
      type: "Feature", geometry: { type: "Point", coordinates: [q.lng, q.lat] }, properties: { label: q.label || "" } })) } });
    map.addLayer({ id: "cs-focus", type: "circle", source: "cs-focus-src",
      paint: { "circle-radius": 9, "circle-color": "#ffffff", "circle-stroke-color": "#1d2433", "circle-stroke-width": 3 } });
    for (const [id, o] of Object.entries(b.overlays || {})) {
      map.addSource("cs-ov-" + id, { type: "geojson", data: o.data });
      o.layers.forEach((l, j) => map.addLayer({ id: `cs-ov-${id}-${j}`, type: l.type, source: "cs-ov-" + id, layout: { visibility: "none" }, paint: l.paint }));
    }
    map.addSource("cs-proj-src", { type: "geojson", data: { type: "FeatureCollection", features: (b.projects || []).map((p, i) => ({
      type: "Feature", geometry: { type: "Point", coordinates: p.lnglat }, properties: { i } })) } });
    map.addLayer({ id: "cs-proj", type: "circle", source: "cs-proj-src",
      paint: { "circle-radius": 8, "circle-color": "#1d3557", "circle-stroke-color": "#ffffff", "circle-stroke-width": 2.5 } });
    map.on("mousemove", "cs-fill", onHover);
    map.on("mouseleave", "cs-fill", () => { const el = document.getElementById("cs-hover"); if (el && !CS.pinned) el.innerHTML = hoverIdle(); });
    map.on("click", "cs-fill", onPin);
    map.on("mousemove", "cs-proj", onProjHover);
    map.on("mouseleave", "cs-proj", () => { const el = document.getElementById("cs-hover"); if (el && !CS.pinned) el.innerHTML = hoverIdle(); });
  }

  // ------------------------------------------------------------------ timeline
  function stepAt(t) {
    const s = CS.starts;
    for (let i = s.length - 1; i >= 0; i--) if (t >= s[i]) return t >= s[i] + CS.b.steps[i].dur ? (i === s.length - 1 ? -1 : i) : i;
    return 0;
  }
  function showOverlays(ids) {
    const map = mapOf();
    for (const [id, o] of Object.entries(CS.b.overlays || {})) {
      const on = ids.includes(id);
      o.layers.forEach((_, j) => { try { map.setLayoutProperty(`cs-ov-${id}-${j}`, "visibility", on ? "visible" : "none"); } catch (_) { /* not yet */ } });
    }
  }
  function renderLegend(st) {                // a chapter's own legend, or the FSR bands
    const el = document.getElementById("cs-legend");
    if (!el) return;
    const b = CS.b;
    el.innerHTML = st && st.legend ? `<b>${esc(st.label)}</b>${st.legend.map(([l, c]) => `<span><i style="background:${c}"></i>${esc(l)}</span>`).join("")}`
      : `<b>${esc(b.metric.label)}</b>${b.metric.labels.map((l, i) => `<span><i style="background:${PAL[i]}"></i>${esc(l)}</span>`).join("")}`;
  }
  // share of a step's added homes on lots the sweep has reached (radius R, metres)
  function revealed(k, R) {
    const r = CS.reveal && CS.reveal[k];
    if (!r || !r.total) return R >= CS.maxDist ? 1 : 0;
    let lo = 0, hi = r.dist.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (r.dist[m] < R) lo = m + 1; else hi = m; }
    return lo ? r.cum[lo - 1] / r.total : 0;
  }
  function render(t) {
    const b = CS.b, map = mapOf();
    if (!b || !map || !map.getLayer("cs-fill")) return;
    CS.t = Math.max(0, Math.min(CS.T, t));
    const i = stepAt(CS.t), end = i === -1, k = end ? b.steps.length - 1 : i;
    const local = end ? 99 : CS.t - CS.starts[i];
    const sw = sweepOf(end ? 1 : b.steps[i].dur);
    const p = end ? 1 : eio(seg(local, sw[0], sw[1])), R = p * CS.maxDist;
    const hl = !end && local >= sw[1] && local < sw[1] + HL_LEN;     // the moment the step's number lands
    // lots inside the sweep show step k, the rest the step before (nothing before the first)
    const D = CS.dist, shown = CS.shown, before = k === 0 ? -1 : k - 1;
    for (let j = 0; j < D.length; j++) {
      const want = end || D[j] < R ? k : before;
      if (shown[j] !== want) { shown[j] = want; map.setFeatureState({ source: "cs-parcels", id: j }, { s: want }); }
    }
    map.setPaintProperty("cs-line", "line-opacity", k === 0 && !end ? 0.3 + 0.5 * p : 0.8);
    const from = k === 0 || CS.chapters ? 0 : b.totals[k - 1].homes;
    const homes = Math.round(from + (b.totals[k].homes - from) * (end ? 1 : revealed(k, R)));
    const pulse = 9 + 1.5 * Math.sin(CS.t * 2 * Math.PI / 3);
    map.setPaintProperty("cs-focus", "circle-radius", pulse);
    const q = (s) => document.getElementById(s);
    if (q("cs-count")) q("cs-count").textContent = fmt(homes);
    if (q("cs-time")) q("cs-time").value = CS.t.toFixed(2);
    // direct attention: the number pulses, the caption's key phrase is highlighted, changed lots are outlined
    const panel = q("cs-panel");
    if (panel) panel.classList.toggle("cs-hl-on", hl);
    const hlWant = hl ? i : -1;
    if (CS.hlStep !== hlWant) {
      for (const j of CS.changed[CS.hlStep] || []) map.setFeatureState({ source: "cs-parcels", id: j }, { hl: false });
      for (const j of CS.changed[hlWant] || []) map.setFeatureState({ source: "cs-parcels", id: j }, { hl: true });
      CS.hlStep = hlWant;
    }
    if (CS.shownStep !== i) {
      CS.shownStep = i;
      const st = end ? null : b.steps[i];
      q("cs-count-label").textContent = end ? b.steps[k].label : (st.metric_label || st.label);
      renderLegend(end ? null : st);
      showOverlays(end ? [] : (st.overlays || []));
      q("cs-caption").textContent = end ? (b.end && b.end.title) || "Summary" : st.caption;
      q("cs-sub").innerHTML = marked(end ? (b.end && b.end.text) || "" : st.sub);
      const badge = q("cs-badge"), bt = end ? "" : (st.badge || "");
      badge.textContent = bt; badge.className = "cs-badge" + (bt ? " on " + bt.toLowerCase().replace(/[^a-z]+/g, "-") : "");
      document.querySelectorAll(".cs-chip").forEach((c) => c.classList.toggle("on", +c.dataset.i === (end ? -1 : i)));
      q("cs-summary").hidden = !end;
    }
  }
  function frame(now) {
    if (!CS.playing) return;
    const dt = CS.last ? (now - CS.last) / 1000 : 0;
    CS.last = now;
    render(CS.t + dt);
    if (CS.t >= CS.T) { pause(); return; }
    CS.raf = requestAnimationFrame(frame);
  }
  function play(fromStart) {
    if (!CS.b) return;
    if (fromStart || CS.t >= CS.T) CS.t = 0;
    CS.playing = true; CS.last = 0;
    const btn = document.getElementById("cs-play"); if (btn) btn.textContent = "❚❚ Pause";
    cancelAnimationFrame(CS.raf); CS.raf = requestAnimationFrame(frame);
  }
  function pause() {
    CS.playing = false; cancelAnimationFrame(CS.raf);
    const btn = document.getElementById("cs-play"); if (btn) btn.textContent = "▶ Play";
  }
  function goStep(i) {               // a step's finished picture (i = -1: the summary)
    pause();
    const t = i === -1 ? CS.T : CS.starts[i] + CS.b.steps[i].dur - 0.01;
    render(t);
  }
  function onKey(e) {
    if (!CS.b || /INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || "")) return;
    if (e.key === " ") { e.preventDefault(); CS.playing ? pause() : play(false); }
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      const cur = stepAt(CS.t), n = CS.b.steps.length;
      const idx = cur === -1 ? n : cur, next = Math.max(0, Math.min(n, idx + (e.key === "ArrowRight" ? 1 : -1)));
      goStep(next === n ? -1 : next);
    } else if (e.key === "Escape") close();
  }

  // ------------------------------------------------------------------ hover
  const hoverIdle = () => `<span class="dim">Hover a lot for its numbers · click to pin it</span>`;
  function onHover(e) {
    const f = e.features && e.features[0];
    if (!f || !CS.b || CS.pinned) return;
    if (CS.hoverPause && CS.playing) pause();
    showLot(f.properties);
  }
  // which plan option gives a lot its capacity, with its conditions (tenure, transit distance, frontage, page)
  function optionLines(p, b) {
    const O = b.options || [];
    const line = (label, i) => (i != null && O[+i]) ? `<div class="cs-opt"><b>${label}</b> ${esc(O[+i])}</div>` : "";
    return line("Plan, lots combined:", p.po) + (p.lo !== p.po ? line("Each lot alone:", p.lo) : "") +
      (String(p.re) === "true" ? `<div class="cs-opt"><b>Rental relief:</b> may qualify for up to +0.5 FSR until Dec 15, 2027 (conditions in the summary).</div>` : "");
  }
  function lotFlags(p) {                    // for a chapters story: what each layer says about this lot
    const tier = { 1: "within 200 m", 2: "200–400 m", 3: "400–800 m" }[+p.t] || "beyond 800 m";
    const row = (k, v, cls) => `<tr${cls ? ` class="${cls}"` : ""}><td>${k}</td><td>${v}</td></tr>`;
    return `<table class="cs-mini cs-flags">` +
      row("Rapid transit", tier) +
      row("Homes allowed", `${fmt(Math.round(+p.cap || 0))} <span class="dim">(today ${fmt(Math.round(+p.today || 0))})</span>`) +
      (p.tl ? row("Tower limit", p.tl === "one_per_face" ? "1 per block face" : "2 per block") : "") +
      (+p.vc ? row("⚠ Protected view", esc(p.vcn || "yes"), "warn") : "") +
      (p.her ? row("Heritage", p.her) : "") +
      (+p.fp ? row("Floodplain", "build above the flood level") : "") +
      row("Realistic 30 years", +p.rp ? "likely to redevelop" : "likely to stay") + `</table>`;
  }
  function showLot(p, pinned) {
    const b = CS.b, cur = stepAt(CS.t), k = cur === -1 ? b.steps.length - 1 : cur;
    const per = b.conversion.gross_m2_per_home / b.conversion.efficiency;
    const rows = b.steps.map((s, i) => {
      const g = +p["g" + i], fsr = p.lot ? g / p.lot : 0, homes = String(p.res) === "true" ? g / per : 0;
      return `<tr class="${i === k ? "on" : ""}"><td><i style="background:${PAL[+p["b" + i]]}"></i>${esc(s.label)}</td><td>${fsr.toFixed(2)}</td><td>${fmt(Math.round(homes))}</td></tr>`;
    }).join("");
    document.getElementById("cs-hover").innerHTML =
      `<b>${esc(p.a || "parcel")}</b> <span class="dim">· ${esc(p.d)}${p.p ? " · " + esc(p.p) : ""}</span>` +
      `<div class="dim">lot ${fmt(p.lot)} m², ${p.w} m wide · ${fmt(p.dist)} m from ${esc(b.focus.label)}</div>` +
      (p.her ? `<div class="cs-her-${esc(p.her)}">Heritage register${p.hname ? ": " + esc(p.hname) : ""} · ${p.her === "protected" ? "protected: must be kept" : "listed: retention encouraged"}</div>` : "") +
      (b.kind === "chapters" ? lotFlags(p) : `<table class="cs-mini"><tr><th>Scenario</th><th>FSR</th><th>Homes</th></tr>${rows}</table>`) +
      optionLines(p, b) +
      (pinned ? `<div class="cs-pinbar"><button type="button" class="cs-play" id="cs-openlot">Open this lot in parcel mode</button>` +
        `<button type="button" class="cs-chip" id="cs-unpin">Unpin</button></div>` : `<div class="dim">Click the lot to pin this card.</div>`);
    if (pinned) {
      const c = typeof p.c === "string" ? JSON.parse(p.c) : p.c;
      document.getElementById("cs-unpin").onclick = () => { CS.pinned = false; document.getElementById("cs-hover").innerHTML = hoverIdle(); };
      document.getElementById("cs-openlot").onclick = () => {          // from the area story to the lot's full rules and massing
        close();
        if (c && window.__zl && window.__zl.selectSite) window.__zl.selectSite(c[0], c[1], true);
      };
    }
  }
  function onPin(e) {
    const f = e.features && e.features[0];
    if (!f || !CS.b) return;
    pause(); CS.pinned = true; showLot(f.properties, true);
  }
  function onProjHover(e) {
    const f = e.features && e.features[0];
    if (!f || !CS.b || CS.pinned) return;
    if (CS.hoverPause && CS.playing) pause();
    const pr = CS.b.projects[+f.properties.i];
    document.getElementById("cs-hover").innerHTML = `<b>${esc(pr.name)}</b> <span class="dim">· ${esc(pr.status)}</span>` +
      `<table class="cs-mini"><tr><th></th><th>FSR</th><th>Homes</th></tr>` +
      `<tr><td>Approved</td><td>${pr.fsr ?? "–"}</td><td>${fmt(pr.homes)}</td></tr><tr class="on"><td>Model (consolidated)</td><td>${pr.model_fsr}</td><td>${fmt(pr.model_homes)}</td></tr></table>` +
      `<div class="dim">${pr.lots} lots combined, ${fmt(pr.site_m2)} m² · ${pr.storeys} storeys · ${esc(pr.tenure || "")}</div>` +
      (pr.source ? `<a href="${esc(pr.source)}" target="_blank" rel="noopener">City report ↗</a>` : "");
  }

  // ------------------------------------------------------------------ panel
  // the panel starts below the app's toolbar, whatever its height (it wraps to two rows on narrower screens)
  function placeBelowToolbar(el) {
    let n = document.querySelector(".mapToggles"), bottom = 0;
    for (let i = 0; n && i < 4; i++, n = n.parentElement) {
      const r = n.getBoundingClientRect && n.getBoundingClientRect();
      if (r && r.bottom < window.innerHeight * 0.45) bottom = Math.max(bottom, r.bottom);
    }
    if (bottom) el.style.top = Math.max(96, Math.round(bottom + 10)) + "px";
  }
  window.placeBelowToolbar = placeBelowToolbar;
  function buildPanel() {
    const b = CS.b, last = b.totals[b.totals.length - 1], base = b.totals[0];
    const hasFsr = b.totals.some((t) => t.fsr != null);
    const capI = ["plan_limits", "plan_max"].map((k) => b.steps.findIndex((s) => s.scenario === k)).find((i) => i >= 0) ?? -1;   // the heritage bonus adds to the plan's upper bound
    const capStep = b.steps[capI >= 0 ? capI : b.steps.length - 1], capTot = b.totals[capI >= 0 ? capI : b.totals.length - 1];
    const her = b.heritage || {};
    const panel = document.createElement("div");
    panel.id = "cs-panel"; panel.className = "cs-panel";
    panel.innerHTML = `
      <div class="cs-head"><div><div class="cs-title">${esc(b.title)}</div><div class="dim">${esc(b.subtitle)}${b.city ? " · " + esc(b.city) : ""}</div></div>
        <button type="button" class="cs-x" id="cs-close" title="Close (Esc)">✕</button></div>
      <div class="cs-chips">${b.steps.map((s, i) => `<button type="button" class="cs-chip" data-i="${i}">${esc(s.label)}</button>`).join("")}
        <button type="button" class="cs-chip" data-i="-1">Summary</button></div>
      <div class="cs-transport"><button type="button" id="cs-play" class="cs-play">▶ Play</button>
        <input type="range" id="cs-time" min="0" max="${CS.T}" step="0.05" value="0" aria-label="Timeline">
        <label class="dim cs-hp"><input type="checkbox" id="cs-hoverpause" checked> pause on hover</label></div>
      <div class="cs-count-row"><div class="cs-count-label" id="cs-count-label"></div><span class="cs-badge" id="cs-badge"></span></div><div class="cs-count" id="cs-count">0</div>
      <div class="cs-caption" id="cs-caption"></div><div class="cs-sub" id="cs-sub"></div>
      <div class="cs-legend" id="cs-legend"></div>
      <div class="cs-hover" id="cs-hover">${hoverIdle()}</div>
      <div id="cs-summary" hidden>
        ${b.kind === "chapters" ? `<h4>What shapes the plan</h4><table class="cs-mini"><tr><th>Chapter</th><th>Homes</th></tr>${b.steps.map((s, i) =>
          `<tr><td>${esc(s.label)}${s.badge ? ` <span class="cs-badge on ${s.badge.toLowerCase().replace(/[^a-z]+/g, "-")}">${esc(s.badge)}</span>` : ""}<div class="dim">${esc(s.metric_label || "")}</div></td><td>${fmt(b.totals[i].homes)}</td></tr>`).join("")}</table>` : ""}
        <div ${b.kind === "chapters" ? "hidden" : ""}>
        <h4>All scenarios</h4>
        <table class="cs-mini"><tr><th></th><th>Homes</th><th>vs today</th>${hasFsr ? "<th>FSR</th>" : ""}</tr>${b.totals.map((t, i) =>
          `<tr><td>${esc(b.steps[i].label)}</td><td>${fmt(t.homes)}</td><td>${i ? (t.homes - base.homes >= 0 ? "+" : "") + fmt(t.homes - base.homes) : "–"}</td>${hasFsr ? `<td>${t.fsr ?? "–"}</td>` : ""}</tr>`).join("")}</table>
        ${last.car_parking ? `<div class="dim">${esc(b.steps[b.steps.length - 1].label)}: car parking ${fmt(last.car_parking[0])}–${fmt(last.car_parking[1])}, bike parking ${fmt(last.bike_parking[0])}–${fmt(last.bike_parking[1])}.</div>` : ""}
        ${b.growth && b.growth.rows.length ? `<h4>What the added homes mean</h4><table class="cs-mini cs-growth"><tr><th></th><th title="${esc(b.growth.sources.persons_per_home)}">People</th><th title="${esc(b.growth.sources.students_per_home)}">School students</th><th title="${esc(b.growth.sources.childcare_spaces_per_new_home)}">Childcare spaces</th><th title="${esc(b.growth.sources.trips)}">Trips a day</th></tr>${b.growth.rows.map((r) => {
          const st = b.steps.find((x) => x.scenario === r.scenario);
          return `<tr><td>${esc(st ? st.label : r.scenario)}</td><td>+${fmt(r.people)}</td><td>+${fmt(r.students[0])}–${fmt(r.students[1])}</td><td>+${fmt(r.childcare_spaces)}</td><td>+${fmt(r.trips_per_day)}</td></tr>`; }).join("")}</table>
          <div class="dim">Against today, from the added homes only (new jobs not included). Hover a heading for its rate and source.</div>` : ""}
        ${b.massing_check ? `<div class="dim cs-mcheck">Massing check: ${fmt(b.massing_check.options_tested - b.massing_check.options_short)} of ${fmt(b.massing_check.options_tested)} plan options fit their FSR as a simple building; held to what fits, lots combined would be ${fmt(b.massing_check.capacity_massing)} homes (${fmt(b.massing_check.capacity_massing - b.massing_check.capacity)}).</div>` : ""}
        </div>
        ${(b.waterfall || []).length ? `<h4>From capacity to a realistic 30 years</h4><table class="cs-mini cs-wf"><tr><th>Step</th><th>Homes</th><th>vs today</th></tr>${b.waterfall.map((w) =>
          `<tr class="${w.reference ? "ref" : ""}"><td>${esc(w.step)} <span class="cs-info" title="${esc(w.assumption)}" tabindex="0">ⓘ</span></td><td>${fmt(w.homes)}</td><td>${w.change == null ? "" : (w.change >= 0 ? "+" : "") + fmt(w.change)}</td></tr>`).join("")}</table>
          <div class="dim">Hover ⓘ for each step's assumption.${b.method_url ? ` <a href="${esc(b.method_url)}" target="_blank" rel="noopener">Method ↗</a>` : ""}</div>` : ""}
        ${her.parcels_listed != null ? `<h4>Heritage retention</h4>
          <div>${fmt(her.parcels_listed)} lots hold a listed building and ${fmt(her.parcels_protected)} a protected one.
            <label class="dim"><input type="checkbox" id="cs-her-show"> outline them</label></div>
          <input type="range" id="cs-her" min="0" max="100" step="5" value="0" aria-label="Share of register buildings retained with the bonus">
          <div id="cs-her-out"></div><div class="dim">${esc(her.rule)}. ${esc(her.protected_rule)}.</div>` : ""}
        ${(b.projects || []).length ? `<h4>Real projects vs the model</h4><table class="cs-mini"><tr><th>Project</th><th>Approved</th><th>Model</th></tr>${b.projects.map((p) =>
          `<tr><td>${esc(p.name)}<div class="dim">${p.lots} lots combined</div></td><td>${p.fsr ?? "–"} FSR<br>${fmt(p.homes)} homes</td><td>${p.model_fsr} FSR<br>${fmt(p.model_homes)} homes</td></tr>`).join("")}</table>
          <div class="dim">Every approved project here combines several lots: the consolidation the plan's capacity depends on.</div>` : ""}
        <h4>Caveats</h4><ul class="cs-list">${(b.caveats || []).map((c) => `<li>${esc(c)}</li>`).join("")}</ul>
        <h4>Sources</h4><ul class="cs-list">${(b.sources || []).map((s) => `<li>${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)} ↗</a>` : esc(s.label)}</li>`).join("")}</ul>
      </div>`;
    document.body.appendChild(panel);
    placeBelowToolbar(panel);
    const q = (s) => document.getElementById(s);
    q("cs-close").onclick = close;
    q("cs-play").onclick = () => (CS.playing ? pause() : play(false));
    q("cs-time").oninput = (e) => { pause(); render(+e.target.value); };
    q("cs-hoverpause").onchange = (e) => { CS.hoverPause = e.target.checked; };
    panel.querySelectorAll(".cs-chip").forEach((c) => (c.onclick = () => goStep(+c.dataset.i)));
    if (q("cs-her")) {
      const upd = () => {
        const s = +q("cs-her").value / 100, add = Math.round(s * her.bonus_homes_all);
        CS.herShare = s;
        q("cs-her-out").innerHTML = `Keeping <b>${Math.round(s * 100)}%</b> of register buildings with the ${Math.round(her.bonus_fsr_share * 100)}% FSR bonus adds about <b>${fmt(add)}</b> homes ` +
          `to the ${esc(capStep.label.toLowerCase())} total (${fmt(capTot.homes + add)}).`;
      };
      q("cs-her").oninput = upd; upd();
      q("cs-her-show").onchange = (e) => { const m = mapOf(); if (m && m.getLayer("cs-her")) m.setLayoutProperty("cs-her", "visibility", e.target.checked ? "visible" : "none"); };
    }
    document.addEventListener("keydown", onKey);
  }

  window.addEventListener("load", () => setTimeout(initButton, 300));
  if (document.readyState === "complete") setTimeout(initButton, 300);
  CS.open = open; CS.close = close; CS.render = render; CS.play = play; CS.pause = pause; CS.goStep = goStep;
})();
