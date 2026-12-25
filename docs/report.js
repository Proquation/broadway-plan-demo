/* Plan report (window.REPORT) — plan mode's "export report": one short page
   that shows what the plan's operations change. Two isometric views from one
   camera, before and after, then three bullet lists: the operations, the
   whole study area before → after, and the changed lots (lots that change the
   same way share a bullet, and only the limits that change are listed).

   Before = the baseline (current regulations on every lot); after = the
   scenario (the baseline with the ledger's enabled operations applied).
   Every figure is read from the plan the server computed (planning.py); the
   report adds no value of its own, and one closing line keeps the plan's
   cautions (capacity is a regulatory envelope, units are an estimate).

   summarize() and html() are pure (tests/map-explorer/test_plan_report.js);
   open() is the browser part: it captures the views and shows the page in an
   overlay, from which it downloads as one .html file or prints to PDF.
   Classic script; open() relies on the app.js / plan.js globals. */

window.REPORT = (() => {
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const ok = (v) => v != null && isFinite(v);
  const num = (v, d = 0) => (ok(v) ? Number(v).toLocaleString("en-CA", { minimumFractionDigits: d, maximumFractionDigits: d }) : "—");
  // a signed change with a true minus; "0" when it rounds away
  const signed = (v, d = 0) => (!ok(v) ? "—" : Math.abs(v) < 0.5 * Math.pow(10, -d) ? "0" : (v > 0 ? "+" : "−") + num(Math.abs(v), d));
  const plural = (n, word) => `${num(n)} ${word}${n === 1 ? "" : "s"}`;

  // the limits a lot carries, as the report words them: [key, label, decimals, unit, scale]
  const LIMITS = [["fsr", "FSR limit", 2, "", 1], ["height_m", "Height limit", 1, " m", 1], ["front", "Front yard", 1, " m", 1],
    ["side", "Side yard", 1, " m", 1], ["rear", "Rear yard", 1, " m", 1], ["coverage", "Site coverage", 0, "%", 100]];

  // ------------------------------------------------------------- the numbers
  // plan: the server payload (planning.py compute_plan); opSummary(op):
  // plan.js's { where, what } wording of an operation.
  function summarize(plan, opSummary = null) {
    const parcels = plan.parcels, a = plan.aggregate;
    const land = parcels.reduce((t, p) => t + p.lot_m2, 0);
    const gfa = [parcels.reduce((t, p) => t + p.base.gfa, 0), parcels.reduce((t, p) => t + (p.scen || p.base).gfa, 0)];
    const tally = (districtOf) => parcels.reduce((m, p) => (m[districtOf(p)] = (m[districtOf(p)] || 0) + 1, m), {});
    const mixB = tally((p) => p.district_base), mixA = tally((p) => p.district);
    const districts = [...new Set([...Object.keys(mixB), ...Object.keys(mixA)])]
      .map((code) => ({ code, lots: [mixB[code] || 0, mixA[code] || 0] }))
      .sort((x, y) => y.lots[1] - x.lots[1] || y.lots[0] - x.lots[0] || x.code.localeCompare(y.code));
    // A changed lot carries its values from before the ops (values_base). A
    // server started before that field existed sends only the after values:
    // the report then lists the limits as they are after and says so, rather
    // than pass the after value off as the before.
    const stale = parcels.some((p) => p.scen && !p.values_base);
    // the changed lots, grouped: lots going from the same district and limits
    // to the same district and limits are one bullet
    const groups = new Map();
    for (const p of parcels) {
      if (!p.scen) continue;
      const before = p.values_base || null, after = p.values;
      const sig = JSON.stringify([p.district_base, p.district, before && LIMITS.map(([k]) => before[k]), LIMITS.map(([k]) => after[k])]);
      let g = groups.get(sig);
      if (!g) groups.set(sig, g = { lots: 0, land: 0, district: [p.district_base, p.district], values: [before, after], gfa: [0, 0], streets: new Set() });
      g.lots++; g.land += p.lot_m2; g.gfa[0] += p.base.gfa; g.gfa[1] += p.scen.gfa;
      if (p.street) g.streets.add(p.street);
    }
    const changed = [...groups.values()].map(({ streets, ...g }) => ({ ...g, street: streets.size === 1 ? [...streets][0] : null }))
      .sort((x, y) => y.lots - x.lots || y.land - x.land);
    const notes = Object.fromEntries((plan.op_notes || []).map((n) => [n.op, n]));
    const ops = (plan.ops || []).filter((op) => op.enabled !== false).map((op) => {
      const s = opSummary ? opSummary(op) : { where: op.selection.type, what: op.action.type };
      return { label: op.label || `${s.where} ${s.what}`, where: s.where, what: s.what, changed: notes[op.id] ? notes[op.id].parcels_changed : null };
    });
    return { id: plan.id, name: plan.name, lots: parcels.length, land, ha: land / 10000, stale, ops,
      changedLots: changed.reduce((t, g) => t + g.lots, 0), changedLand: changed.reduce((t, g) => t + g.land, 0),
      gfa, units: [a.baseline_units_est, a.scenario_units_est], fsr: [gfa[0] / land, gfa[1] / land],
      districts, changed };
  }

  // ------------------------------------------------------------- the page
  const CSS = `
:root { --ink:#16213a; --ink2:#4d5568; --muted:#868c99; --line:#e3e5ea; --paper:#ffffff; --card:#ffffff; --accent:#2a5d8f; }
* { box-sizing: border-box; }
html { background: var(--paper); }
body { margin: 0 auto; max-width: 1240px; padding: 32px 32px 44px; color: var(--ink); background: var(--paper);
  font: 15px/1.55 Inter, "Segoe UI", system-ui, -apple-system, sans-serif; -webkit-font-smoothing: antialiased; }
h1, h2, .brand { font-family: "Space Grotesk", Inter, "Segoe UI", system-ui, sans-serif; }
.brand { font-size: 12px; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; color: var(--ink2); }
h1 { font-size: 30px; line-height: 1.15; margin: 6px 0 2px; letter-spacing: -.01em; text-wrap: balance; }
.meta { color: var(--ink2); font-size: 13px; margin-bottom: 20px; }
.views { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.views.one, .views.wide { grid-template-columns: 1fr; }
figure { margin: 0; background: var(--card); border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
figure img { display: block; width: 100%; height: auto; cursor: zoom-in; background: #fff; }
.views.wide figure img { cursor: zoom-out; }
figcaption { padding: 8px 14px 10px; font-size: 13px; color: var(--ink2); border-top: 1px solid var(--line); }
figcaption b { color: var(--ink); letter-spacing: .08em; text-transform: uppercase; margin-right: 8px; }
.key { display: flex; flex-wrap: wrap; gap: 4px 18px; margin: 10px 2px 0; font-size: 13px; color: var(--ink2); }
.key b { color: var(--ink); letter-spacing: .08em; text-transform: uppercase; }
.key i { display: inline-block; width: 11px; height: 11px; margin-right: 6px; vertical-align: -1px; border: 1px solid rgba(48, 48, 48, .55);
  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 8px 40px; margin-top: 8px; }
h2 { font-size: 13px; letter-spacing: .1em; text-transform: uppercase; color: var(--ink2); margin: 22px 0 6px; }
ul { margin: 0; padding-left: 20px; }
li { margin: 5px 0; }
li ul { margin-top: 2px; padding-left: 18px; color: var(--ink2); font-size: 14px; }
li ul li { margin: 2px 0; }
.was { color: var(--muted); }
.arrow { color: var(--muted); padding: 0 5px; }
.now { color: var(--ink); font-weight: 600; }
.chg { color: var(--ink2); font-size: 13px; margin-left: 6px; }
.note { margin-top: 26px; padding-top: 12px; border-top: 1px solid var(--line); color: var(--muted); font-size: 12px; max-width: 110ch; }
@media (max-width: 760px) { body { padding: 20px 16px 32px; } .views { grid-template-columns: 1fr; } h1 { font-size: 25px; } }
@media print {
  body { max-width: none; padding: 0; font-size: 12px; }
  figure, li { break-inside: avoid; } h2 { break-after: avoid; }
  @page { margin: 14mm; }
}`;

  // "before → after", the after value carrying the unit; one value when nothing moves
  const fromTo = (before, after, unit = "") => (before === after || before == null ? `<span class="now">${esc(after)}${esc(unit)}</span>`
    : `<span class="was">${esc(before)}</span><span class="arrow">→</span><span class="now">${esc(after)}${esc(unit)}</span>`);
  const line = (label, body) => `<li><b>${esc(label)}</b>&ensp;${body}</li>`;

  // data: { summary, views: [{ label, src, caption }], generated: Date, context, trees, uses }
  // (context / trees: whether the views show the surrounding buildings / the public trees;
  // uses: [{ name, color: [r, g, b] }] when the views were taken in the drawing's
  // use-colour version — their key goes under them)
  function html({ summary: s, views = [], generated = new Date(), context = false, trees = false, uses = [] }) {
    const changedAny = s.changedLots > 0;
    const when = generated.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
    const pct = (b, a) => (ok(b) && ok(a) && b ? `<span class="chg">${signed((a - b) / b * 100, 1)}%</span>` : "");
    const figures = views.map((v) => `<figure><img src="${v.src}" alt="${esc(v.label)}: isometric view of the study area">
      <figcaption><b>${esc(v.label)}</b>${esc(v.caption)}</figcaption></figure>`).join("");
    const key = views.length && uses.length ? `<div class="key"><b>Use</b>${uses.map((u) =>
      `<span><i style="background:rgb(${u.color.map((v) => Math.round(+v) || 0).join(",")})"></i>${esc(u.name)}</span>`).join("")}</div>` : "";

    const opsList = s.ops.map((o) => `<li><b>${esc(o.label)}</b>${ok(o.changed) ? `<span class="chg">${plural(o.changed, "lot")} changed</span>` : ""}</li>`).join("");
    const mixMoved = s.districts.filter((d) => d.lots[0] !== d.lots[1]);
    const area = changedAny ? [
      line("Lots changed", `<span class="now">${num(s.changedLots)} of ${num(s.lots)}</span><span class="chg">${num(s.land ? s.changedLand / s.land * 100 : 0)}% of the land</span>`),
      line("Capacity floor area", fromTo(num(s.gfa[0]), num(s.gfa[1]), " m²") + pct(s.gfa[0], s.gfa[1])),
      line("Dwelling units (estimate)", fromTo(num(s.units[0]), num(s.units[1])) + (s.units[0] !== s.units[1] ? `<span class="chg">${signed(s.units[1] - s.units[0])}</span>` : "")),
      line("Gross FSR", fromTo(num(s.fsr[0], 2), num(s.fsr[1], 2))),
      ...(mixMoved.length ? [line("Zoning", mixMoved.map((d) => `${esc(d.code)} ${fromTo(num(d.lots[0]), num(d.lots[1]), d.lots[1] === 1 ? " lot" : " lots")}`).join(" &middot; "))] : []),
    ] : [
      line("Capacity floor area", `<span class="now">${num(s.gfa[0])} m²</span>`),
      line("Dwelling units (estimate)", `<span class="now">${num(s.units[0])}</span>`),
      line("Gross FSR", `<span class="now">${num(s.fsr[0], 2)}</span>`),
      line("Zoning", s.districts.map((d) => `${esc(d.code)} <span class="now">${plural(d.lots[1], "lot")}</span>`).join(" &middot; ")),
    ];
    const MAX_GROUPS = 8, shown = s.changed.slice(0, MAX_GROUPS), rest = s.changed.slice(MAX_GROUPS);
    const groupList = shown.map((g) => {
      const [before, after] = g.values, show = ([k, , d, , scale], o) => (ok(o[k]) ? num(o[k] * scale, d) : "—");
      const limits = LIMITS.filter((L) => !before || show(L, before) !== show(L, after))
        .map((L) => `<li>${esc(L[1])}&ensp;${fromTo(before ? show(L, before) : null, show(L, after), L[3])}</li>`);
      return `<li><b>${plural(g.lots, "lot")}${g.street ? " on " + esc(g.street) : ""}</b><ul>
        ${g.district[0] !== g.district[1] ? `<li>Zoning&ensp;${fromTo(g.district[0], g.district[1])}</li>` : ""}
        ${limits.join("")}
        <li>Capacity&ensp;${fromTo(num(g.gfa[0]), num(g.gfa[1]), " m²")}${pct(g.gfa[0], g.gfa[1])}</li></ul></li>`;
    }).join("") + (rest.length ? `<li>${plural(rest.reduce((t, g) => t + g.lots, 0), "more lot")} in ${plural(rest.length, "smaller group")} (the plan's CSV export lists every lot)</li>` : "");
    const around = [context ? "existing buildings (2015 outlines, 2009 LiDAR heights)" : "", trees ? "public trees (City open data)" : ""].filter(Boolean).join(" and ");

    return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<title>${esc(s.name)} — plan report</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;700&display=swap" rel="stylesheet">
<style>${CSS}</style></head>
<body>
<header>
  <div class="brand">Decoding Urban Form · Vancouver · Plan report</div>
  <h1>${esc(s.name)}</h1>
  <div class="meta">${esc(when)} · ${plural(s.lots, "lot")} · ${num(s.ha, 2)} ha</div>
</header>

${views.length ? `<div class="views${views.length > 1 ? "" : " one"}" id="views">${figures}</div>` : ""}
${key}

<div class="cols">
<section>
  ${changedAny ? `<h2>Operations</h2><ul>${opsList}</ul>` : ""}
  <h2>${changedAny ? "Whole study area, before → after" : "Baseline — no operation changes this study area yet"}</h2>
  <ul>${area.join("")}</ul>
</section>
${changedAny ? `<section>
  <h2>Changed lots, before → after</h2>
  <ul>${groupList}</ul>
  ${s.stale ? `<ul><li class="was">Limits are shown as they are after the change only: restart the map explorer's server and export again to see each one before.</li></ul>` : ""}
</section>` : ""}
</div>

<p class="note">Before is the baseline (current regulations); after is the scenario (the plan's operations applied). Capacity is a regulatory envelope and units are an estimate, not a building design; the buildings drawn inside the boundary are each district's default form${around ? `, the ones around it ${esc(around)}` : ""}. Not legal advice. Plan ${esc(s.id)}.</p>
<script>
  // a click on either view sets both to the full width (and back)
  (function () { var v = document.getElementById("views"); if (v) v.addEventListener("click", function (e) { if (e.target.tagName === "IMG") v.classList.toggle("wide"); }); })();
</script>
</body></html>`;
  }

  // ------------------------------------------------------------- capture + overlay
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (id) => document.getElementById(id);
  const MAX_PX = 1800;      // an exported view's long side

  // the isometric deck started, sized and drawn (its device, its size, the
  // fonts and the tree atlas arrive over its first frames; a tab in the
  // background draws no frames, so there is nothing to capture there)
  async function settle() {
    drawIso();
    for (let i = 0; i < 80 && !(isoDeck && isoDeck.layerManager && isoDeck.width > 0); i++) await sleep(100);
    if (!(isoDeck && isoDeck.layerManager && isoDeck.width > 0))
      throw new Error("the isometric view did not start — keep this tab in front and export again");
    for (let i = 0; i < 3; i++) { drawIso(); await sleep(160); }
  }
  // the drawing as it stands, rendered now: the canvas keeps no buffer, so it
  // is copied in the same task. crop: [x, y, w, h] in CSS pixels, or the whole view
  function snap(crop) {
    drawIso();
    isoDeck.layerManager.updateLayers();
    isoDeck.redraw("plan report");
    const src = isoDeck.canvas || $("isoCanvas"), k = src.width / Math.max(1, src.clientWidth);
    const [x, y, w, h] = (crop || [0, 0, src.clientWidth, src.clientHeight]).map((v) => Math.round(v * k));
    const scale = Math.min(1, MAX_PX / Math.max(w, h)), c = document.createElement("canvas");
    c.width = Math.round(w * scale); c.height = Math.round(h * scale);
    const g = c.getContext("2d");
    g.fillStyle = "#ffffff"; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(src, x, y, w, h, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.9);
  }
  // the study area on screen, with room around it: its lots at the ground and at roof height
  function planFrame() {
    const scene = PLAN.isoScene(), vp = isoViewport(), src = isoDeck.canvas || $("isoCanvas");
    if (!scene || !vp) return null;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const lot of scene.lots) for (const p of lot.ring) for (const z of [0, 14]) {
      const [x, y] = vp.project([p[0] - scene.origin[0], p[1] - scene.origin[1], z]);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    const pad = Math.max(60, 0.16 * Math.max(x1 - x0, y1 - y0)), W = src.clientWidth, H = src.clientHeight;
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(W, x1 + pad); y1 = Math.min(H, y1 + pad);
    return x1 - x0 > 80 && y1 - y0 > 80 ? [x0, y0, x1 - x0, y1 - y0] : null;
  }

  let _busy = false, _html = "", _name = "";
  function show(state, html) {
    $("reportView").hidden = false;
    $("reportState").textContent = state || "";
    if (html != null) $("reportFrame").srcdoc = html;
    for (const id of ["reportDownload", "reportPrint"]) $(id).disabled = !_html;
  }
  function close() { $("reportView").hidden = true; $("reportFrame").srcdoc = ""; }

  async function open() {
    if (_busy) return;
    let data = window.PLAN && PLAN.report();
    if (!data) { if (window.PLAN) PLAN.note("draw or open a study area first, then export its report"); return; }
    _busy = true; _html = "";
    show("preparing the report — building the before and after views…", "");
    const was = { iso: S.show.iso, base: data.base, existing: data.existing };
    try {
      // every lot's model, under both its baseline and its scenario district
      for (let i = 0; i < 300 && PLAN.report().building; i++) await sleep(200);
      if (!was.iso) {                      // the drawing is opened for the capture and closed again
        setIso(true);
        await Promise.all([PLAN.ensureFabric(), S.show.trees ? loadTrees() : null, loadStreets()]);
        isoRefit();
      }
      await settle();
      data = PLAN.report();
      const summary = summarize(data.plan, data.opSummary);
      const crop = planFrame();            // the study area and some room around it, from the camera as it stands
      const views = [], used = new Set();
      const take = async (base, label, caption) => {
        PLAN.setView({ base, existing: false });
        await sleep(60);
        views.push({ label, src: snap(crop), caption });
        // (the drawing's use-colour version: the uses either view shows, for the key under them)
        if (S.show.use) for (const u of AXON.usesOf(PLAN.isoScene().subject)) used.add(u);
      };
      if (summary.changedLots) {
        await take(true, "Before", "baseline · current regulations");
        await take(false, "After", `scenario · ${summary.ops.length} operation${summary.ops.length === 1 ? "" : "s"} · changed lots outlined in blue`);
      } else {
        await take(true, "Baseline", "current regulations");
      }
      _name = `urban_form_plan_report_${summary.id}.html`;
      const uses = Object.keys(AXON.USE).filter((u) => used.has(u)).map((u) => ({ name: AXON.USE[u].name, color: AXON.useSwatch(u) }));
      _html = html({ summary, views, generated: new Date(), context: S.show.context, trees: S.show.trees, uses });
      show(`${summary.name} · ${summary.changedLots} of ${summary.lots} lots changed`, _html);
    } catch (err) {
      show("the report could not be prepared: " + err.message, "");
    } finally {
      PLAN.setView({ base: was.base, existing: was.existing });
      if (!was.iso && S.show.iso) setIso(false);
      _busy = false;
    }
  }

  if (typeof document !== "undefined" && $("tgReport")) {
    $("tgReport").onclick = open;
    $("reportClose").onclick = close;
    $("reportDownload").onclick = () => { if (_html) download(_name, _html, "text/html"); };
    $("reportPrint").onclick = () => { const w = $("reportFrame").contentWindow; if (_html && w) { w.focus(); w.print(); } };
    document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && !$("reportView").hidden) { ev.stopPropagation(); close(); } }, true);
  }

  return { summarize, html, open, close };
})();

if (typeof module !== "undefined") module.exports = window.REPORT;
