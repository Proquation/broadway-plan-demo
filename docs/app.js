/* Decoding Urban Form frontend — site → scenarios (architectural faces) → map + isometric views → chat */

const S = {
  site: null, scenarios: null, selected: 0,
  merge: null,
  context: [], ctxFaces: [], chat: [],
  // existing buildings around the open site (fabric.js): prepared payload and
  // the identity of the site it was fetched for
  fabric: null, fabricKey: null,
  hoverBi: null, hoverPlanKey: null,  // building under the pointer (site mode bi / plan mode pid|bi)
  hoverCursor: "",                    // cursor the deck hover claims ("" = none; map layers may set theirs)
  // (use: the isometric drawing's use-colour version — axon.js USE)
  show: { context: false, trees: false, envelope: true, dims: true, zoning: true, iso: false, shadow: false, plan: false, use: false },
  shadowHour: 13,
  proj: null, c0: [0, 0],   // metric->ll projection constants; iso recenter origin
};

// zoning_category -> colour: the zoning fill and every rule massing share this table (palette.js)
const CAT_COLORS = PALETTE.CATEGORY;
const INK = [22, 33, 58];

// District engines, each an adapter over a vendored deterministic core:
// C-2C / C-2C1 / C-2B (c2c.js), C-2A (c2a.js), C-2 (c2.js), I-2 (i2.js),
// R1-1 and the RT/RM rulepacks (r11.js). Results of every engine that is not
// a reviewed core carry a status (unverified draft / under RA review /
// prototype, per districts/catalog.json) that the panel and plan tooltips show.
function deterministicEngine(code) {
  if (window.C2C && C2C.supports(code)) return { id: "c2c", api: C2C };
  if (window.C2A && C2A.supports(code)) return { id: "c2a", api: C2A };
  if (window.C2 && C2.supports(code)) return { id: "c2", api: C2 };
  if (window.I2 && I2.supports(code)) return { id: "i2", api: I2 };
  if (window.R11 && R11.supports(code)) return { id: "r11", api: R11 };
  return null;
}
// A district with no deterministic engine whose exact code is in the Massing
// Atlas (atlas.js) gets the Atlas massing instead of the WIP envelope — an
// unreviewed research prototype, labelled so. CD-1 and codes the Atlas does
// not have keep the WIP envelope; deterministicEngine itself is unchanged.
function districtEngine(code) {
  return deterministicEngine(code)
    || (window.ATLAS && ATLAS.supports(code) ? { id: "atlas", api: ATLAS } : null);
}
// A lot a district engine cannot read, or stops on with an error, takes the
// Atlas massing instead, when the Atlas has the code; so does a lot the C-2
// family or I-2 finds nothing eligible on or leaves without a massing that
// passes its own checks. The R1-1 / RT / RM rulepacks (r11) keep their own
// answer on every lot they read — "nothing eligible" or "nothing fits" is
// the rulepack's verdict, shown with its reasons beside the building that
// stands on the lot; the Atlas there is only for a lot they cannot read. The
// result is relabelled (ATLAS.asFallback) so the panel and the plan
// tooltips say whose massing it is. Returns the reason, or null.
function atlasFallbackReason(engineId, rr, district, seed) {
  if (engineId === "atlas" || !(window.ATLAS && ATLAS.supports(district))) return null;
  if (rr && rr.error) return `stopped with an error (${rr.error})`;
  if (!rr || !rr.classified) return "could not read this lot's boundary";
  if (engineId === "r11" || MODELS.defaultScenario(district, rr, seed)) return null;
  return rr.pathways.some((p) => p.status !== "fail") ? "produced no massing that passes its own checks on this lot"
    : "found no eligible pathway on this lot";
}
const DET_GENERIC = ["c2a", "c2", "i2", "atlas"];   // engines drawn by renderDetZone
// buildings the gizmo and the Adjust buttons can move: R1-1-engine and Atlas
// scenarios, and the C-2 family / I-2 ones through plate.js (sc.plate)
const placedOf = (sc) => (sc && sc.r11 ? sc.r11.res.placed : sc && sc.atlas ? sc.atlas.placed
  : sc && sc.plate ? sc.plate.placed : null);
const editable = (sc) => !!placedOf(sc);
function editScenario(sc, bi, kind, a, b) {
  if (sc && sc.r11) return R11.edit(sc, bi, kind, a, b);
  if (sc && sc.atlas) return ATLAS.edit(sc, bi, kind, a, b);
  if (sc && sc.plate) return PLATE.edit(sc, bi, kind, a, b);
  return sc;
}

// coordinate helpers (filled from server proj constants)
const m2ll = ([x, y, z = 0]) => [x / S.proj.mx + S.proj.lng0, y / S.proj.my + S.proj.lat0, z];
const ll2m = ([lng, lat]) => [(lng - S.proj.lng0) * S.proj.mx, (lat - S.proj.lat0) * S.proj.my];
const center0 = ([x, y, z = 0]) => [x - S.c0[0], y - S.c0[1], z];

// ------------------------------------------------------------------- map
// Without WebGL, `new maplibregl.Map` throws mid-script and every later const
// stays uninitialized — click handlers half-work with no console hint. Fail
// loudly and stop instead.
const map = (() => {
  try {
    return new maplibregl.Map({
      container: "map",
      style: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
      center: [-123.125, 49.262], zoom: 14.3, pitch: 56, bearing: -14, antialias: true,
    });
  } catch (err) {
    document.body.innerHTML = `<div style="display:grid;place-items:center;height:100vh;
      font:16px/1.6 system-ui;color:#334"><div><b>Decoding Urban Form needs WebGL</b><br>
      The map engine could not start (${err.message}).<br>
      Enable hardware acceleration / WebGL in this browser and reload.</div></div>`;
    throw err;
  }
})();
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
// One set of pointer controls for the map and the isometric drawing, in every
// mode (the legend is #mouseKey in index.html): a drag pans, a right-drag or
// Ctrl-drag turns the view, the wheel zooms; a click selects and Shift-click
// adds to a selection; a double-click opens what is under it (the open lot's
// building editor) or finishes a polygon, and never zooms; a gumball handle
// drags its building. So the map's double-click zoom and its Shift-drag box
// zoom are off (the drawing's camera: IsoController below).
map.doubleClickZoom.disable();
map.boxZoom.disable();
// one deck-level hover handler decides cursor, tooltip and highlight from the
// topmost picked object, instead of every layer fighting over the cursor
const overlay = new deck.MapboxOverlay({ interleaved: true, layers: [],
  pickingRadius: 3, onHover: (info) => onDeckHover(info),
  // deck's default getCursor writes grab/pointer onto the map canvas on every
  // pointer move; between two faces of one building it picks nothing and
  // flips to grab, so the cursor flickered against the pointer set by
  // applyHover. The hover handler owns the cursor: deck keeps whatever it set
  // (or whatever a map layer set when nothing is hovered).
  getCursor: () => S.hoverCursor || map.getCanvas().style.cursor });
map.addControl(overlay);

let ZONING = null; // fetched immediately — iso fabric & planner must not wait for map 'load'
const zoningReady = fetch("/data/zoning.geojson").then((r) => r.json())
  .then((z) => { ZONING = z; return z; });

map.on("load", async () => {
  const zoning = await zoningReady;
  // zoning + parks render BELOW the basemap water layer: the official polygons
  // extend over beaches and False Creek, and letting the basemap water paint on
  // top is what keeps the water looking like water (no shoreline data needed)
  const underWater = map.getLayer("water") ? "water" : undefined;
  // hide the basemap's OSM buildings: they are a different survey than the CoV
  // cadastre/footprints (metres of offset), and positron's "building-top" is
  // deliberately fill-translated for a pseudo-3D look — together they made our
  // CoV-anchored massing and parcel lines read as misaligned
  for (const id of ["building", "building-top"]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
  }
  map.addSource("zoning", { type: "geojson", data: zoning });
  map.addLayer({
    id: "zoning-fill", type: "fill", source: "zoning",
    paint: {
      "fill-color": ["match", ["get", "zoning_category"],
        ...Object.entries(CAT_COLORS).flat(), "#dedede"],
      "fill-opacity": 0.26,
    },
  }, underWater);
  map.addLayer({ id: "zoning-line", type: "line", source: "zoning",
    paint: { "line-color": "#fff", "line-width": 0.5, "line-opacity": 0.5 } }, underWater);
  // parks mask — Park Board land keeps its underlying residential zoning on the
  // official map (Stanley Park is literally R1-1), so the zoning fill alone
  // misleads; paint parks over it and label them as parks, not districts
  const parks = await fetch("/data/parks.geojson").then((r) => r.json());
  map.addSource("parks", { type: "geojson", data: parks });
  map.addLayer({ id: "parks-fill", type: "fill", source: "parks",
    paint: { "fill-color": "#7cae7a", "fill-opacity": 0.45 } }, underWater);
  // parcel boundaries — fetched per viewport from CoV open data once zoomed in
  // (the citywide cadastre is far too big to preload; ~600 parcels per screen)
  map.addSource("parcel-lines", { type: "geojson",
    data: { type: "FeatureCollection", features: [] } });
  map.addLayer({ id: "parcel-lines", type: "line", source: "parcel-lines",
    minzoom: PARCELS_MIN_ZOOM,
    paint: { "line-color": "#8a8f98", "line-width": 0.6, "line-opacity": 0.55 } },
    underWater);
  map.on("moveend", scheduleParcelRefresh);
  scheduleParcelRefresh();
  map.on("mousemove", "parks-fill", (e) => {
    const p = e.features?.[0]?.properties;
    map.getCanvas().title = p && p.park_name ? `${p.park_name} · park` : "park";
  });
  // search highlight (district search fills this; independent of the zoning toggle)
  map.addSource("search-hl", { type: "geojson",
    data: { type: "FeatureCollection", features: [] } });
  map.addLayer({ id: "search-hl-fill", type: "fill", source: "search-hl",
    paint: { "fill-color": "#1d3557", "fill-opacity": 0.15 } });
  map.addLayer({ id: "search-hl-line", type: "line", source: "search-hl",
    paint: { "line-color": "#1d3557", "line-width": 2.2, "line-opacity": 0.9 } });
  map.on("mousemove", "zoning-fill", (e) => {
    // a building or gizmo handle under the pointer (deck hover), a handle
    // drag, or plan pick mode owns the cursor — this layer's crosshair would
    // otherwise fight it on every move and flicker
    if (S.hoverCursor || GIZMO.isDragging()) return;
    // occluded polygons still hit-test — don't claim a district over open water
    if (map.queryRenderedFeatures(e.point, { layers: ["water"] }).length) {
      map.getCanvas().style.cursor = ""; map.getCanvas().title = ""; return;
    }
    map.getCanvas().style.cursor = "crosshair";
    const p = e.features?.[0]?.properties;
    map.getCanvas().title = p ? `${p.zoning_district} · ${p.zoning_classification}` : "";
  });
});

// ------------------------------------------- parcel boundaries (viewport fetch)
const PARCELS_MIN_ZOOM = 15;
let _parcelTimer = null, _parcelLastKey = "";
function scheduleParcelRefresh() {
  clearTimeout(_parcelTimer);
  _parcelTimer = setTimeout(refreshParcelLines, 300);
}
async function refreshParcelLines() {
  if (map.getZoom() < PARCELS_MIN_ZOOM || !map.getSource("parcel-lines")) return;
  const b = map.getBounds();
  const key = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()]
    .map((v) => v.toFixed(4)).join(",");
  if (key === _parcelLastKey) return;
  const where = `in_bbox(geom,${b.getSouth()},${b.getWest()},${b.getNorth()},${b.getEast()})`;
  const url = "https://opendata.vancouver.ca/api/explore/v2.1/catalog/datasets/" +
    `property-parcel-polygons/exports/geojson?where=${encodeURIComponent(where)}`;
  try {
    const gj = await fetch(url).then((r) => r.json());
    map.getSource("parcel-lines").setData(gj);
    _parcelLastKey = key;
  } catch (_) { /* offline / rate-limited — keep whatever is drawn */ }
}

function pointInRing(pt, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if (((a[1] > pt[1]) !== (b[1] > pt[1])) &&
        pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

function deselect() {
  S.site = null; S.scenarios = null; S.r11 = null; S.detEngine = null; S.bsel = null;
  S.merge = null;
  S.context = []; S.ctxFaces = []; S.selected = 0; S.drag = null;
  S.hoverBi = null; S.hoverPlanKey = null; hideTip(); GIZMO.clear();
  S.fabric = null; S.fabricKey = null;
  if (window.TREES) TREES.clearNearby();
  S.streets = null;
  document.getElementById("panel").classList.remove("r11mode", "shownotes");
  document.getElementById("panel").hidden = true;
  document.getElementById("resultSec").hidden = true;
  if (S.show.iso) setIso(false);
  document.getElementById("hintCard").classList.remove("mergeMode");
  hint(IDLE_HINT);
  drawMap();
}

const IDLE_HINT = 'Click any parcel in Vancouver.<br><span class="dim">An open site stays until you close it with <b>✕ close site</b> (top-right bar) or the panel’s ×; click a building on it to move or stretch it.</span>';

// a transient message while a site is open (its card is normally hidden then)
let flashHintT = null;
function flashHint(t) {
  hint(t);
  clearTimeout(flashHintT);
  flashHintT = setTimeout(() => { if (S.site) document.getElementById("hintCard").hidden = true; }, 4000);
}

// idle state after a click that hit nothing analyzable (street, water, quirk
// parcel) — per Xun 2026-07-15 these clicks show nothing at all; if a site is
// already selected its panel stays, otherwise the default prompt returns
function idleHint() {
  if (S.site) { document.getElementById("hintCard").hidden = true; return; }
  hint(IDLE_HINT);
}

async function selectSite(lng, lat, force, opts) {
  // an open site stays until it is closed (✕ close site in the top-right bar,
  // or the panel's ×): the map click handler routes clicks inside it to the
  // building gizmo and ignores clicks elsewhere, so a stray click never
  // recomputes or drops it. Only explicit actions (search) pass force.
  // opts.district: a plan's rezoned district for this lot (plan-lot inspector)
  if (S.site && S.mode === "site" && !force) return;
  hint("looking up site…");
  try {
    const q = opts && opts.district ? `&district=${encodeURIComponent(opts.district)}` : "";
    const r = await fetch(`/api/site?lng=${lng}&lat=${lat}${q}`);
    if (r.status === 404) { idleHint(); return; }        // outside zoning coverage
    if (!r.ok) { hint((await r.json()).error); return; }
    const site = await r.json();
    // parks are zoned on paper (Stanley Park = R1-1) but are not developable —
    // name the park; every other non-parcel status is ignored silently
    if (site.land_status === "park") {
      hint(`<b>${site.park_name}</b> — park land (Park Board)<br>` +
           `<span class="dim">not a developable parcel; no zoning analysis applies</span>`);
      return;
    }
    if (site.land_status === "reserve") {   // Broadway case study: reserve land, City zoning does not apply
      const v = site.reserve || {}, e = t => String(t ?? "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
      const first = t => (t || "").split(/(?<=\.)\s/)[0];
      hint(`<b>${e(v.name || v.reserve_name)}</b> — reserve land${v.nation ? ` · ${e(v.nation)}` : ""}<br>` +
           `<span class="dim">City zoning does not apply here${site.city_zoning_label ? ` (the City layer labels it ${e(site.city_zoning_label)})` : ""}. ` +
           `${e(first(v.land_use || v.jurisdiction))}${v.building_code ? " Building: " + e(first(v.building_code)) : ""}</span>`);
      return;
    }
    if (site.land_status) { idleHint(); return; }        // no_parcel / oversized_parcel
    S.merge = null;
    document.getElementById("hintCard").classList.remove("mergeMode");
    await applySite(site, lng, lat);
  } catch (err) { hint("error: " + err.message); }
}

async function applySite(site, lng, lat) {
  S.site = site;
  S.site.click = { lng, lat };
  S.declared = {};
  S.r11jit = null; S.wantExisting = false;
  // clear the previous lot's scenarios NOW — stale massing and estimate cards
  // must not linger (or flash) under the new panel while the engine recomputes
  S.scenarios = null; S.selected = 0; S.bsel = null; S.r11path = null;
  S.detEngine = districtEngine(S.site.district);
  S.r11 = S.detEngine ? { pending: true } : null;
  document.getElementById("scenarios").innerHTML = "";
  document.getElementById("resultSec").hidden = true;
  // effective_values = municipal values with any TOA provincial floor merged in
  // (max(municipal, provincial) per B.C. Reg. 265/2023 — server.py computes this;
  // rules.values stays the pure municipal figure for citation purposes, see
  // MASSING_FORENSICS_2026-07-10.md F4). Scenario generation must use the merged
  // figure, not silently default to the losing municipal value.
  S.params = { ...(S.site.rules.effective_values || S.site.rules.values), flip_front: false };
  S.context = []; S.ctxFaces = [];
  S.fabric = null; S.fabricKey = null;
  document.getElementById("hintCard").hidden = true;
  renderPanel();
  renderR11Zone();
  drawMap();
  await computeScenarios();
  if ((S.show.context || S.show.iso) && S.mode === "site") await loadContext(true);
  if (S.show.trees && S.mode === "site") loadTrees();
  if (S.show.iso) loadStreets();
  drawMap();
  // (a lot opened for inspection inside a plan leaves the plan's drawing and its camera alone)
  if (S.show.iso && S.mode === "site") { isoRefit(); drawIso(); updateIsoHeader(); }
}

const MERGE_HINT = "Merge mode: click an adjacent parcel (up to 3 lots total). Esc cancels.";

function mergeHint(message = MERGE_HINT) {
  document.getElementById("hintCard").classList.add("mergeMode");
  hint(message);
}

function beginMerge() {
  if (!S.site || S.site.merge?.count >= 3) return;
  const prior = S.site._mergePoints || [S.site.click];
  S.merge = { points: prior.map((point) => ({ ...point })), active: true,
    components: S.site.merge?.component_coords };
  renderMergeHeader();
  drawMap();
  mergeHint();
}

async function mergeSite(lng, lat) {
  const current = S.merge;
  if (!current?.active || current.busy) return;
  const points = [...current.points, { lng, lat }];
  current.busy = true;
  mergeHint("checking parcel adjacency…");
  try {
    const r = await fetch("/api/merge", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ points }),
    });
    const merged = await r.json();
    if (!r.ok || merged.land_status) {
      current.busy = false;
      const error = merged.error || "the merged parcel is too large for site analysis";
      mergeHint(`<b>${hesc(error)}</b><br><span class="dim">${MERGE_HINT}</span>`);
      return;
    }
    merged._mergePoints = points;
    const nextMerge = { points, active: points.length < 3,
      components: merged.merge.component_coords, busy: true };
    S.merge = nextMerge;
    await applySite(merged, merged.center.lng, merged.center.lat);
    nextMerge.busy = false;
    if (S.merge.active) mergeHint();
    else {
      const card = document.getElementById("hintCard");
      card.classList.remove("mergeMode");
      card.hidden = true;
    }
  } catch (err) {
    current.busy = false;
    if (S.merge) S.merge.busy = false;
    mergeHint(`<b>error: ${hesc(err.message)}</b><br><span class="dim">${MERGE_HINT}</span>`);
  }
}

map.on("click", (e) => {
  if (window.__csOpen) return;   // the case-study panel is open (casestudy.js): the map is for looking
  if (S.mode === "planner") {
    plannerClick(e.lngLat.lng, e.lngLat.lat, e.point, !!(e.originalEvent && e.originalEvent.shiftKey));
    return;
  }
  // basemap water test — the cadastre extends into marinas and the zoning map
  // covers False Creek (CD-1 297); the rendered basemap knows where the water is
  try {
    if (map.queryRenderedFeatures(e.point, { layers: ["water"] }).length) return;
  } catch (_) { /* style without a "water" layer — fall through */ }
  if (S.merge?.active) {
    if (S.site && pointInRing([e.lngLat.lng, e.lngLat.lat], S.site.parcel.coords)) deselect();
    else mergeSite(e.lngLat.lng, e.lngLat.lat);
    return;
  }
  if (S.site) {
    // the open site is locked: a click on it picks a building for the gizmo,
    // a click anywhere else is ignored until the site is closed from the toolbar
    if (pointInRing([e.lngLat.lng, e.lngLat.lat], S.site.parcel.coords)) pickBuilding(e.point);
    else flashHint('A site is open.<br><span class="dim">Close it with <b>✕ close site</b> (top-right bar) or the panel’s × to pick another parcel.</span>');
    return;
  }
  selectSite(e.lngLat.lng, e.lngLat.lat);
});
map.on("zoomend", () => drawMap());
// a double-click on the open site's lot opens its building in the editor
// (editor.js) — the building under the pointer, else the one in hand — and is
// not a zoom. Plan mode keeps its own double-click (closing a polygon).
map.on("dblclick", (e) => {
  if (S.mode !== "site" || !S.site || S.edit || (S.merge && S.merge.active) || !window.EDITOR) return;
  if (!pointInRing([e.lngLat.lng, e.lngLat.lat], S.site.parcel.coords)) return;
  e.preventDefault();
  const hit = overlay.pickObject({ x: e.point.x, y: e.point.y, radius: 4, layerIds: ["massing-faces", "massing-plan"] });
  EDITOR.open(hit && hit.object && hit.object.bi != null ? hit.object.bi : S.bsel);
});
// (the same on the site's isometric drawing; inside the editor a double-click
// on a wall, the roof or a grip pushes it to its limit — editor.js)
document.getElementById("isoCanvas").addEventListener("dblclick", (ev) => {
  if (S.mode === "site" && S.site && !S.edit && window.EDITOR) EDITOR.open(S.bsel);
  else if (S.edit && window.EDITOR) EDITOR.dbl(isoAt(ev));
});

document.addEventListener("keydown", (ev) => {
  if (ev.key !== "Escape" || !S.merge || S.mode !== "site") return;
  S.merge = null;
  const card = document.getElementById("hintCard");
  card.classList.remove("mergeMode");
  card.hidden = true;
  renderMergeHeader();
  drawMap();
  if (S.show.iso) drawIso();
});

// ------------------------------------------------------------- plan mode
// v2 Planning Mode lives in plan.js (window.PLAN): arbitrary-polygon study
// area -> per-parcel baseline under current regulations -> ledger of tracked
// operations. The v1 rect/preset planner is archived at tag v1-estimate-engine.
S.mode = "site";

function setMode(mode) {
  S.mode = mode;
  GIZMO.clear(); S.hoverBi = null; S.hoverPlanKey = null; hideTip();
  document.getElementById("mSite").classList.toggle("on", mode === "site");
  document.getElementById("mPlan").classList.toggle("on", mode === "planner");
  document.getElementById("plannerPanel").hidden = mode !== "planner";
  document.getElementById("panel").hidden = mode !== "site" || !S.site;
  document.getElementById("hintCard").hidden = mode === "planner" || !!S.site;
  // a lot inspected inside a plan becomes the ordinary open site in site mode
  document.getElementById("planLotBar").hidden = true;
  if (mode === "site" && S.site) renderMergeHeader();
  // each mode has its own isometric drawing (the open site; the study area):
  // a mode switch returns to the map, and the button opens the new mode's
  if (S.show.iso) setIso(false);
  document.getElementById("tgReport").hidden = mode !== "planner";
  if (window.PLAN) PLAN.onMode(mode === "planner");
  drawMap();
}
document.getElementById("mSite").onclick = () => setMode("site");
document.getElementById("mPlan").onclick = () => setMode("planner");

function plannerClick(lng, lat, point, shift) {
  if (window.PLAN) PLAN.mapClick(lng, lat, point, shift);
}

// ---- plan-lot inspector: the ordinary site panel (pathways, clause verdicts,
// Adjust) driven by the ordinary site pipeline, for a lot of the open plan.
// The plan keeps drawing the lot itself — plan.js adopts the inspected
// scenario as that lot's model — so what the panel verifies is exactly what
// the plan shows, and a pathway chosen here changes the plan's model.
async function inspectPlanLot(parcel, prefer) {
  const c = MODELS.ringCentroid(parcel.ring);
  S.r11path = (prefer && prefer.pathwayId) || null;
  S.preferScenarioId = (prefer && prefer.scenarioId) || null;
  showPlanLotPanel(parcel);
  // a lot the plan rezoned is judged against the plan's district (server
  // labels the payload as a plan premise); otherwise the zoning map's own
  const rezoned = parcel.district_base && parcel.district !== parcel.district_base;
  await selectSite(c[0], c[1], true, rezoned ? { district: parcel.district } : null);
  if (S.mode !== "planner") return;
  if (S.site) showPlanLotPanel(parcel);
  else if (window.PLAN) PLAN.closeInspector();   // park / no parcel: nothing to inspect
}
function showPlanLotPanel(parcel) {
  document.getElementById("planLotBar").hidden = false;
  const notes = [];
  if (parcel && parcel.district_base && parcel.district !== parcel.district_base)
    notes.push(`plan rezoning ${parcel.district_base} → ${parcel.district}`);
  if (parcel && parcel.tier === "custom")
    notes.push("plan value overrides are not reflected in these verdicts");
  document.getElementById("planLotMeta").textContent = notes.join(" · ");
  document.getElementById("mergeBtn").hidden = true;           // merging is a site-mode flow
  document.getElementById("plannerPanel").hidden = true;
  document.getElementById("panel").hidden = !S.site;
}
function leavePlanLot() {
  S.site = null; S.scenarios = null; S.r11 = null; S.detEngine = null; S.bsel = null; S.selected = 0;
  document.getElementById("planLotBar").hidden = true;
  document.getElementById("panel").hidden = true;
  document.getElementById("plannerPanel").hidden = S.mode !== "planner";
  hideTip();
  drawMap();
}
document.getElementById("planLotBack").onclick = () => {
  if (window.PLAN) PLAN.closeInspector(); else leavePlanLot();
};
document.getElementById("planLotPick").onclick = () => { if (window.PLAN) PLAN.pickInspected(); };

function plannerLayers() {
  return window.PLAN ? PLAN.layers() : [];
}

function hint(t) {
  if (S.mode === "planner") return;   // the plan panel carries its own guidance
  const el = document.getElementById("hintCard");
  el.hidden = false; el.innerHTML = t;
}

// ------------------------------- search: address → jump · district → highlight
const SEARCH = { active: null };
let searchMsgT = null;

function setSearchMsg(html, sticky) {
  const el = document.getElementById("searchMsg");
  el.innerHTML = html; el.hidden = false;
  clearTimeout(searchMsgT);
  if (!sticky) searchMsgT = setTimeout(() => { el.hidden = true; }, 6000);
}

function clearSearch() {
  SEARCH.active = null;
  clearTimeout(searchMsgT);
  document.getElementById("searchMsg").hidden = true;
  document.getElementById("searchClr").hidden = true;
  if (map.getSource("search-hl"))
    map.getSource("search-hl").setData({ type: "FeatureCollection", features: [] });
}

function districtFeatures(code) {
  return ((ZONING && ZONING.features) || []).filter((f) =>
    ((f.properties.zoning_district || "").split(" (")[0].trim()) === code);
}

function searchDistrict(raw) {
  let code = raw.toUpperCase().replace(/\s+/g, "");
  let hits = districtFeatures(code);
  if (!hits.length && /^[A-Z]+\d/.test(code)) {          // RT7 → RT-7, RM8A → RM-8A
    code = code.replace(/^([A-Z]+)(\d.*)$/, "$1-$2");
    hits = districtFeatures(code);
  }
  if (!hits.length) return false;
  map.getSource("search-hl").setData({ type: "FeatureCollection", features: hits });
  let bb = null;
  for (const f of hits) {
    const b = featBBox(f);
    bb = bb ? [Math.min(bb[0], b[0]), Math.min(bb[1], b[1]),
               Math.max(bb[2], b[2]), Math.max(bb[3], b[3])] : [...b];
  }
  // top-down for the district overview — fitBounds framing is only exact at pitch 0
  map.fitBounds([[bb[0], bb[1]], [bb[2], bb[3]]],
    { padding: 90, duration: 1100, maxZoom: 16, pitch: 0, bearing: 0 });
  SEARCH.active = { kind: "district", code, n: hits.length };
  document.getElementById("searchClr").hidden = false;
  setSearchMsg(`<b>${code}</b> highlighted — ${hits.length} area${hits.length > 1 ? "s" : ""} ·
    click any parcel inside`, true);
  return true;
}

const STREET_DIR = { WEST: "W", EAST: "E", NORTH: "N", SOUTH: "S" };
const STREET_SUFFIX = /\s(AVENUE|AVE|AV|STREET|ST|DRIVE|DR|ROAD|RD|BOULEVARD|BLVD|CRESCENT|CRES|CR|PLACE|PL|COURT|CT|LANE|WAY|HIGHWAY|HWY|MEWS|DIVERSION|WALK|GROVE|GREEN|CIRCLE)\.?$/;

async function searchAddress(q) {
  const m = q.match(/^(\d+)\s+(.+)$/);
  if (!m) return false;
  let street = m[2].toUpperCase().replace(/[.,#']/g, " ").replace(/\s+/g, " ").trim();
  street = street.split(" ").map((w) => STREET_DIR[w] || w).join(" ");
  const prefix = street.replace(STREET_SUFFIX, "").replace(/[^A-Z0-9 ]/g, "").trim();
  if (!prefix) return false;
  setSearchMsg("searching address…", true);
  // std_street suffixes are inconsistent upstream ("GLEN DRIVE" vs "W 11TH AV"):
  // match civic number + street prefix on open data, rank locally
  const url = "https://opendata.vancouver.ca/api/explore/v2.1/catalog/datasets/property-addresses/records?"
    + new URLSearchParams({ where: `civic_number="${m[1]}" and std_street like "${prefix}%"`, limit: "10" });
  let rows = [];
  try { rows = (await (await fetch(url)).json()).results || []; }
  catch (_) { setSearchMsg("address lookup unreachable (opendata.vancouver.ca)"); return true; }
  if (!rows.length) { setSearchMsg(`no address match for "${q}"`); return true; }
  rows.sort((a, b) => a.std_street.length - b.std_street.length);
  const best = rows.find((r) => r.std_street === street) || rows[0];
  const pt = best.geo_point_2d ? [best.geo_point_2d.lon, best.geo_point_2d.lat]
    : best.geom.geometry.coordinates;
  if (S.mode === "planner") setMode("site");
  map.flyTo({ center: pt, zoom: Math.max(map.getZoom(), 18.2),
    pitch: Math.max(map.getPitch(), 55), duration: 1500 });
  setSearchMsg(`→ ${best.civic_number} ${best.std_street}`
    + (rows.length > 1 ? ` <span class="dim">(closest of ${rows.length})</span>` : ""));
  if (!(S.site && pointInRing(pt, S.site.parcel.coords))) selectSite(pt[0], pt[1], true);   // explicit: bypasses the open-site lock
  return true;
}

async function runSearch(q) {
  q = (q || "").trim();
  if (!q) { clearSearch(); return; }
  if (!ZONING || !map.getSource("search-hl")) { setSearchMsg("map still loading…"); return; }
  if (!/^\d/.test(q) && searchDistrict(q)) return;
  if (await searchAddress(q)) return;
  setSearchMsg(`no district "${q.toUpperCase()}" — for an address, start with the civic number`);
}

{
  const inp = document.getElementById("searchIn");
  inp.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") runSearch(inp.value);
    if (ev.key === "Escape") { inp.value = ""; clearSearch(); inp.blur(); }
  });
  document.getElementById("searchClr").onclick = () => { inp.value = ""; clearSearch(); };
}

// ------------------------------------------------------------------ panel
const SLIDERS = [
  ["front", "Front yard (m)", 0, 15, 0.1],
  ["side", "Side yard (m)", 0, 8, 0.1],
  ["rear", "Rear yard (m)", 0, 25, 0.1],
  ["height_m", "Height (m)", 3, 130, 0.5],
  ["fsr", "FSR cap", 0.1, 12, 0.05],
  ["coverage", "Site coverage", 0.1, 1, 0.01],
];

function sourceLine(key) {
  const src = S.site.rules.sources?.[key];
  if (!src) return "";
  if (src.provenance === "estimate" || !src.provision) {
    return `<span class="src est" title="${(src.notes || "").replace(/"/g, "'")}">estimate — verify</span>`;
  }
  const cond = src.conditional_max != null ? ` <span class="cond">· conditional up to ${src.conditional_max}</span>` : "";
  const page = src.page ? ` p.${src.page}` : "";
  const doc = src.doc_version ? ` · ${src.doc_version.split("(")[0].trim()}` : "";
  return `<span class="src"><a href="${src.url}" target="_blank"
    title="${(src.notes || "").replace(/"/g, "'")}">[${src.provision}${page}]${doc} ↗</a>${cond}</span>`;
}

function renderMergeHeader(site = S.site) {
  const button = document.getElementById("mergeBtn");
  const premise = document.getElementById("mergePremise");
  // merging is a site-mode flow; a plan lot under inspection offers none
  if (!site || S.mode === "planner") { button.hidden = true; premise.hidden = true; return; }
  button.hidden = false;
  const count = site.merge?.count || 1;
  if (count >= 3) {
    button.textContent = `Merged (${count} lots)`;
    button.disabled = true;
  } else if (S.merge?.active) {
    button.textContent = `Merge mode (${S.merge.points.length}/3)`;
    button.disabled = true;
  } else {
    button.textContent = "Merge adjacent lot";
    button.disabled = false;
  }
  if (!site.merge) { premise.hidden = true; premise.innerHTML = ""; return; }
  const addresses = site.merge.addresses.join(" · ");
  premise.title = `${site.merge.premise} Components: ${addresses}`;
  premise.innerHTML = `<span class="r11st advisory">MERGED SITE - ${count} LOTS</span>
    <span class="mergePremiseText dim">${hesc(site.merge.premise)}</span>`;
  premise.hidden = false;
}

function renderPanel() {
  const s = S.site;
  document.getElementById("panel").hidden = false;
  const badge = document.getElementById("districtBadge");
  badge.textContent = s.district_full || s.district;
  badge.style.background = CAT_COLORS[s.category] ? shade(CAT_COLORS[s.category]) : "#1d3557";
  document.getElementById("address").textContent = s.parcel.address || "—";
  renderMergeHeader(s);
  document.getElementById("lotMeta").textContent =
    `${s.classification || ""} · ${s.lot_width_m} × ${s.lot_depth_m} m · ${s.lot_area_m2.toLocaleString()} m²`;
  // WIP districts (no reviewed rulepack) get the stripped-down panel: basic
  // volume + basic numbers only — no sliders, no long notes, no layer banners
  // (per Xun 2026-07-15: everything unreviewed reads as WIP, nothing more)
  const wip = !deterministicEngine(s.district);
  const ex = S.existingMassing;             // computeScenarios: the lot's own building stands in
  document.getElementById("ctrlSec").hidden = wip;
  // a single basic volume needs no picker; with the lot's building, or with the
  // Broadway exploratory massing on, there is more than one card
  document.getElementById("scnSec").hidden = wip && !ex && !S.show.exploratory;
  if (wip) {
    document.getElementById("ruleNote").textContent = "";
    document.getElementById("toaRow").innerHTML = ex
      ? `<div class="note" style="background:rgba(233,196,106,.35);color:#4a3b12">
        <b>EXISTING BUILDING · NO RULE MASSING</b> — ${hesc(ex.why)}, so the lot opens on the
        building standing on it (${hesc(FABRIC.NOTE)}), not what the rules permit. The basic
        envelope volume from the values below is the other card under Scenarios.</div>`
      : `<div class="note" style="background:rgba(233,196,106,.35);color:#4a3b12">
        <b>WIP · UNDER DEVELOPMENT</b> — this district has not been reviewed yet.
        Showing a basic envelope volume and headline values only.</div>`;
    const vals = S.params, rows = [["FSR", vals.fsr], ["height", vals.height_m + " m"],
      ["front", vals.front + " m"], ["side", vals.side + " m"], ["rear", vals.rear + " m"],
      ["coverage", Math.round(vals.coverage * 100) + "%"]];
    document.getElementById("sliders").innerHTML = "";
    document.getElementById("toaRow").innerHTML +=
      `<div class="stats">${rows.map(([k, v]) =>
         `<div><span class="dim">${k}</span><br><b>${v}</b></div>`).join("")}</div>
       <div class="dim small" style="margin:4px 0 2px">source: ${s.rules.source || "parameter table"} — unverified for this district</div>`;
    if (s.site_gate) {  // Broadway case study: R4/R5 site-size gate
      const g = s.site_gate, e = t => String(t ?? "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
      const col = {outright: "#2a7a3b", discretionary: "#8a5a00", fallback: "#9b2c2c"}[g.status] || "#444";
      document.getElementById("toaRow").innerHTML +=
        `<div class="note" style="border-left:3px solid ${col};margin-top:6px">
          <b style="color:${col}">Site gate · ${e(g.status)}</b> — ${e(g.note)}
          <div class="dim small" style="margin-top:3px">${e(g.frontage_method)} · ${e(g.corner)} · ${e(g.basis)}</div></div>`;
    }
    if (s.view_cones && s.view_cones.length) {  // Broadway case study: protected view cones (panel)
      const ev = t => String(t ?? "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
      document.getElementById("toaRow").innerHTML +=
        `<div class="note" style="border-left:3px solid #6a3d9a;margin-top:6px">
          <b style="color:#6a3d9a">Protected view cone</b> — ${s.view_cones.map(c => `${ev(c.label)} (${Math.round(c.parcel_share * 100)}% of the lot)`).join("; ")}.
          <div class="dim small" style="margin-top:3px">Height is capped by the view plane inside the cone. The cap is not computed yet: the City data is 2D.</div></div>`;
    }
    return;
  }
  document.getElementById("ruleNote").textContent = s.rules.note || "";

  const toaRow = document.getElementById("toaRow");
  let toaHtml = "";
  // Hard warnings — visually distinct from the soft .note styling above, per
  // MASSING_FORENSICS_2026-07-10.md fixes #4 and #6: a fabricated lot shape or a
  // flattened CD-1 placeholder must never look as trustworthy as real data.
  if (s.parcel.synthetic) {
    toaHtml += `<div class="warn-banner">⚠ SYNTHETIC LOT — no real parcel found within
      40 m of this point. This is a generic 10 × 37 m placeholder shape, not the
      actual lot geometry. Every downstream number (GFA, units, footprint) is computed
      against this fabricated shape.</div>`;
  }
  if (s.rules.source === "site_specific_bylaw_placeholder") {
    toaHtml += `<div class="warn-banner">⚠ CD-1 site-specific bylaw — values are
      PLACEHOLDERS, not the real bylaw text${s.rules.cd1_number ? ` (see By-law No. ${s.rules.cd1_number})` : ""}.
      Every CD-1 site is individually council-approved; real limits range from
      ~2-storey daycares to 60-storey towers. Do not cite these numbers.</div>`;
  }
  if (s.toa) {
    toaHtml += `<div class="note" style="background:rgba(203,222,246,.6);color:#1e3a5f">
      🚈 TOA Tier ${s.toa.tier} — ${s.toa.station} (${s.toa.distance_m} m):
      provincial floor <b>${s.toa.min_storeys} storeys / ${s.toa.min_fsr} FSR</b>
      <span class="dim">[${s.toa.source}]</span></div>`;
  }
  for (const c of s.conflicts || []) {
    toaHtml += `<div class="note" style="background:rgba(233,196,246,.55);color:#5b1e6e"
      title="${c.note}">⚡ stack conflict — <b>${c.param}</b>: municipal max ${c.municipal}
      vs provincial minimum ${c.provincial_min}. No statute resolves this; both shown.</div>`;
  }
  for (const fl of s.flood || []) {
    toaHtml += `<div class="note" style="background:rgba(191,219,254,.55);color:#1e3a8a"
      title="${fl.description} — ${fl.source}">🌊 ${fl.name} — Flood Construction Level
      requirements apply to habitable space</div>`;
  }
  toaRow.innerHTML = toaHtml;

  const box = document.getElementById("sliders");
  box.innerHTML = "";
  for (const [key, label, min, max, step] of SLIDERS) {
    const v = S.params[key] ?? min;
    const el = document.createElement("div");
    el.className = "sl";
    el.innerHTML = `
      <label>${label} <b id="v_${key}">${fmt(v)}</b></label>
      <input type="range" min="${min}" max="${max}" step="${step}" value="${v}" data-k="${key}">
      ${sourceLine(key)}`;
    box.appendChild(el);
  }
  box.querySelectorAll("input[type=range]").forEach((inp) =>
    inp.addEventListener("input", (ev) => {
      const k = ev.target.dataset.k;
      S.params[k] = parseFloat(ev.target.value);
      document.getElementById("v_" + k).textContent = fmt(S.params[k]);
      debounced();
    }));
  document.getElementById("flipFront").onchange = (ev) => {
    S.params.flip_front = ev.target.checked; computeScenarios();
  };
}

const fmt = (v) => (Math.round(v * 100) / 100).toString();
const shade = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (x) => Math.max(0, Math.round(x * 0.55));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
};
let t0; const debounced = () => { clearTimeout(t0); t0 = setTimeout(computeScenarios, 200); };

document.getElementById("closePanel").onclick = () => {
  if (S.mode === "planner" && window.PLAN) { PLAN.closeInspector(); return; }
  // the panel's × closes the open site as well, like ✕ close site
  if (S.site) { deselect(); return; }
  document.getElementById("panel").hidden = true;
};
document.getElementById("mergeBtn").onclick = beginMerge;
document.querySelector("h3.acc").onclick = () =>
  document.getElementById("controls").classList.toggle("hide");

// -------------------------------------------------------------- scenarios
// The buildings standing on the open site (fabric.py on_lots), as a scenario
// (FABRIC.siteScenario) or null: fetched once per site, in parallel with the
// estimate, and kept across re-computes (a declaration, a slider).
function existingFor(site) {
  const key = JSON.stringify([site.parcel.coords, site.click]);
  if (!S.existingCache || S.existingCache.key !== key) {
    const promise = fetch("/api/fabric/lot", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ lng: site.click.lng, lat: site.click.lat, rings: [site.parcel.coords] }) })
      .then((r) => (r.ok ? r.json() : null))
      .then((out) => (out ? FABRIC.siteScenario(out, out.proj, site.lot_area_m2) : null))
      .catch(() => null);
    S.existingCache = { key, promise };
  }
  return S.existingCache.promise;
}

let scnToken = 0;   // guards against a slow older request clobbering a newer site
async function computeScenarios() {
  if (!S.site) return;
  const token = ++scnToken;
  const existingP = existingFor(S.site);
  const r = await fetch("/api/scenarios", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({
      parcel: S.site.parcel.coords, params: S.params,
      typologies: S.site.rules.typologies, district: S.site.district,
      // districts without a reviewed rulepack get ONE basic volume (WIP mode);
      // the v1 multi-typology estimates are retired from site mode entirely
      wip: !deterministicEngine(S.site.district),
      exploratory: !deterministicEngine(S.site.district) && !!S.show.exploratory,  // Broadway case study: exploratory massing
    }),
  });
  const out = await r.json();
  if (token !== scnToken) return;
  // The estimate refusing a lot (setbacks consume it, no typology fits) used to
  // stop here, leaving a district engine "reading the parcel fabric" forever.
  // The refusal carries the lot frame; the engine (or the lot's existing
  // building) still stands on the lot itself.
  if (!r.ok && !out.proj) {
    document.getElementById("scenarios").innerHTML =
      `<div class="dim" style="grid-column:1/-1">${out.error}</div>`;
    return;
  }
  if (!r.ok) out.scenarios = [];
  S.proj = out.proj;
  // iso recenter origin = lot centroid (metric)
  const xs = out.lot_ring_m.map((p) => p[0]), ys = out.lot_ring_m.map((p) => p[1]);
  S.c0 = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  const finish = () => {   // precompute ll rings for map mode, then render
    // a massing designed in the building editor before wears its design again (editor.js)
    if (window.EDITOR) EDITOR.restore(out.scenarios);
    out.scenarios.forEach((sc) => { if (!sc.faces_ll) mapLL(sc); });
    S.scenarios = out;
    S.selected = Math.min(S.selected, out.scenarios.length - 1);
    renderScenarioCards();
    renderSelected();
    renderR11Zone();
  };
  // WIP districts render their single basic volume immediately. Compiled
  // districts (r11/c2c rulepacks) hold that frame back for the deterministic
  // result and never fall back to the v1 estimate massing (per Xun
  // 2026-07-15, to end the v1/v2 confusion). Since 2026-10-27 (asked for in
  // the session that wired the Atlas) a lot the engine cannot read, or leaves
  // without a passing massing, shows the Massing Atlas massing instead,
  // labelled "Atlas fallback · unreviewed" (atlasFallbackReason,
  // ATLAS.asFallback); with no Atlas massing either, the engine's own answer
  // stands.
  // A lot no rule massing reaches — CD-1, whose site-specific by-law is not
  // modelled, or a Massing Atlas district lot the Atlas cannot fit — shows the
  // building standing on it as its massing (FABRIC.siteScenario), labelled so,
  // in place of the WIP volume, which stays only on a vacant lot.
  // Every lot's own building is one more choice: the first row of its
  // pathway list, or a card beside the WIP volume. It is fetched alongside
  // the scenarios (existingFor), so the panel opens on its final choice and
  // never swaps one massing for another under the user. A lot no rule massing
  // reaches opens on it; the WIP volume stays the other card, and the only
  // massing of a vacant lot.
  S.existingMassing = null;
  const withExisting = async (why) => {
    const ex = await existingP;
    if (token !== scnToken) return;
    if (ex) { out.scenarios = [ex, ...out.scenarios]; S.selected = 0; S.existingMassing = { why }; }
    renderPanel(); finish();
  };
  // an engine lot: the building joins the list after every engine scenario,
  // so the pathways' scenario indices stay valid
  // (S.wantExisting: the user picked it, which a re-compute keeps)
  const addExisting = () => existingP.then((ex) => {
    if (!ex || token !== scnToken || S.scenarios !== out || out.scenarios.includes(ex)) return;
    if (!ex.faces_ll) mapLL(ex);
    const nothingDrawn = !out.scenarios[S.selected];          // e.g. the rulepack found nothing eligible
    out.scenarios = [...out.scenarios, ex];
    if (S.wantExisting || nothingDrawn) { S.selected = out.scenarios.length - 1; S.bsel = null; renderSelected(); }
    renderR11Zone();
  });
  S.detEngine = districtEngine(S.site.district);
  S.r11 = S.detEngine ? { pending: true } : null;
  if (!S.r11) {
    withExisting(S.site.district === "CD-1" ? "CD-1's site-specific by-law is not modelled"
      : `${S.site.district} has no rulepack and no Massing Atlas massing`);
    return;
  }
  const wipScenarios = out.scenarios;
  const atlasFallback = () => {
    S.detEngine = null; S.r11 = null; out.scenarios = wipScenarios;
    withExisting("the Massing Atlas has no massing for this lot");
  };
  if (!S.scenarios) renderR11Zone();   // fresh site: show the reading strip meanwhile
  try {
    let rr;
    try {
      rr = await S.detEngine.api.enhance(S.site, out.proj, S.declared || {});
    } catch (err) {
      rr = { error: err.message };
    }
    if (token !== scnToken) return;         // user has moved to another site
    if (S.detEngine.id === "atlas" && (!rr.classified || !rr.scenarios.length)) { atlasFallback(); return; }
    // a lot the engine cannot read, or leaves without a passing massing,
    // takes the Atlas massing, labelled as a fallback
    const reason = atlasFallbackReason(S.detEngine.id, rr, S.site.district, S.site.parcel.address);
    if (reason) {
      const ar = await ATLAS.enhance(S.site, out.proj, S.declared || {}).catch(() => null);
      if (token !== scnToken) return;
      if (ar && ar.classified && ar.scenarios.length) {
        rr = ATLAS.asFallback(ar, S.detEngine.id, reason, rr);
        S.detEngine = { id: "atlas", api: ATLAS, fallbackOf: S.detEngine.id };
      }
    }
    if (rr.error) throw new Error(rr.error);
    S.r11 = rr;
    if (!rr.classified) out.scenarios = []; // reviewed district: no fallback massing
    if (rr.classified) {
      out.scenarios = rr.scenarios;         // may be empty: honest "nothing buildable"
      // a pathway the user already chose sticks across sites; otherwise the
      // default is drawn per lot the way plan mode draws it
      // (MODELS.defaultScenario: seeded, R1-1 mostly laneway-house pathways).
      // Either way the drawn scenario passes its engine's checks; when none
      // does, the pathway list stays and nothing is drawn until one is picked.
      const kept = rr.pathways.find((p) => p.id === S.r11path && MODELS.usable(rr, p).length);
      const pick = kept ? null : MODELS.defaultScenario(S.site.district, rr, S.site.parcel.address);
      const def = kept || (pick && pick.pathway)
        || (S.detEngine.id === "c2c" ? rr.pathways[0] : rr.pathways.find((p) => p.scenIdx.length));
      S.r11path = def ? def.id : null;
      S.selected = pick ? rr.scenarios.indexOf(pick.sc) : kept ? MODELS.usable(rr, kept)[0] : -1;
      // a plan lot opened for inspection shows the scenario the plan already draws
      if (S.preferScenarioId != null) {
        if (S.preferScenarioId === "existing") S.wantExisting = true;   // picked once it arrives (addExisting)
        const i = rr.scenarios.findIndex((s) => s.id === S.preferScenarioId);
        if (i >= 0) {
          S.selected = i;
          const pw = rr.pathways.find((p) => p.scenIdx && p.scenIdx.includes(i));
          if (pw) S.r11path = pw.id;
        }
        S.preferScenarioId = null;
      }
      S.bsel = null;
      if (S.mode === "site" && S.r11framed !== S.site.parcel.address) {   // frame the lot once so the model reads
        S.r11framed = S.site.parcel.address;
        map.easeTo({ center: [S.site.click.lng, S.site.click.lat],
          zoom: Math.max(map.getZoom(), 18.2),
          pitch: S.show.plan ? 0 : Math.max(map.getPitch(), 55), duration: 700 });
      }
    }
    finish();
    addExisting();
  } catch (err) {
    if (token !== scnToken) return;
    if (S.detEngine && S.detEngine.id === "atlas" && !S.detEngine.fallbackOf) { atlasFallback(); return; }
    S.r11 = { error: err.message };
    out.scenarios = [];   // reviewed district: engine error means NO massing, not v1
    finish();
    addExisting();
  }
}

function mapLL(sc) {   // (re)compute lon/lat rings for the map layers
  sc.faces_ll = sc.faces.map((f) => ({ ring: f.ring.map(m2ll), color: f.color, bi: f.bi }));
  sc.lines_ll = sc.floor_lines.map((l) => ({ path: l.path.map(m2ll), color: l.color }));
  if (sc.det_geometry) {
    sc.det_region_ll = sc.det_geometry.region.map((p) => m2ll([p[0], p[1], 0.04]));
    sc.det_envelopes_ll = sc.det_geometry.envelopes.map((band) => ({ ...band,
      ring: band.ring.map((p) => m2ll([p[0], p[1], 0])) }));
  }
}

const visibleDimensions = (dimensions) => (dimensions || [])
  .filter((dimension) => dimension.scope !== "envelope" || S.show.envelope);

// ------------------------------------------- R1-1: the workbench flow, on the map
// Pathway list (what can be built) -> pathway detail (+ contextual declarations)
// -> scenario chips (unit counts) -> model on the map -> params/checks/editor.
// All Decoding Urban Form banners and estimate sliders are hidden in this mode; the notices
// stay reachable behind a small toggle.
const DECLARABLE = {
  lot_pre_oct2023_or_subdiv: ["Lot pre Oct 17 2023 (or subdivided)", "2.2.7(a)"],
  in_flood_plain: ["In flood plain", "2.2.7(c)"],
  has_character_house: ["Character house present", "1.1/2.2.6"],
  in_srp_transition_area: ["In SRP transition area", "SRP guide"],
};
const activeDeclarables = () =>
  (window.R11 && S.site && R11.declarables(S.site.district)) || DECLARABLE;
function declBtns(keys) {
  const DEC = activeDeclarables();
  const btn = (k, val, txt) => {
    const cur = (S.declared || {})[k] ?? "unknown";
    return `<button class="r11b${String(cur) === String(val) ? " on" : ""}"
      onclick="r11Declare('${k}',${typeof val === "string" ? `'${val}'` : val})">${txt}</button>`;
  };
  return keys.filter((k) => DEC[k]).map((k) => {
    if (DEC[k][2] === "number") {          // numeric declaration (e.g. adjacent front-yard average)
      const cur = (S.declared || {})[k];
      return `<div class="r11drow">
        <span class="r11dl" title="§${DEC[k][1]}">${DEC[k][0]}</span>
        <input class="r11num" id="r11n_${k}" type="number" step="0.1" min="0" max="30"
          value="${typeof cur === "number" ? cur : ""}" placeholder="m">
        <button class="r11b${typeof cur === "number" ? " on" : ""}" onclick="r11DeclareNum('${k}')">set</button>
        <button class="r11b" onclick="r11Declare('${k}','unknown')">clear</button></div>`;
    }
    return `<div class="r11drow">
      <span class="r11dl" title="§${DEC[k][1]}">${DEC[k][0]}</span>
      ${btn(k, true, "yes")}${btn(k, false, "no")}${btn(k, "unknown", "auto")}</div>`;
  }).join("");
}
window.r11Declare = (k, v) => {
  S.declared = S.declared || {};
  S.declared[k] = v;
  computeScenarios();
};
window.r11DeclareNum = (k) => {
  const el = document.getElementById("r11n_" + k);
  const v = parseFloat(el && el.value);
  if (!isFinite(v) || v < 0) return;
  S.declared = S.declared || {};
  S.declared[k] = v;
  computeScenarios();
};
window.r11Jit = async () => {
  if (!S.site || S.r11jit === "busy") return;
  S.r11jit = "busy"; renderR11Zone();
  try {
    await R11.jit(S.site, S.proj);
    S.r11jit = null;
    computeScenarios();                 // re-run: enhance now adopts the interpretation
  } catch (e) {
    S.r11jit = { error: String(e.message || e).replace(/</g, "&lt;") };
    renderR11Zone();
  }
};
window.r11SelectPath = (id) => {
  S.r11path = id; S.bsel = null; S.wantExisting = false;
  const p = S.r11.pathways.find((x) => x.id === id);
  // the pathway's first scenario that passes its checks; a failing one only
  // when the pathway has nothing else (its rows then say what fails)
  if (p && p.scenIdx.length) S.selected = MODELS.usable(S.r11, p)[0] ?? p.scenIdx[0];
  renderR11Zone(); renderSelected(); drawMap();
  // A Data-needed pathway is only actionable through its declaration toggles,
  // and those sit below the full pathway list — on a district with 54 routes
  // that is well off-screen. Bring them to the user instead. Only when a
  // control actually rendered (see r11declNow), and "nearest" so the panel
  // scrolls the minimum distance rather than snapping the row out of view.
  const decl = document.getElementById("r11declNow");
  if (decl) {
    decl.scrollIntoView({ block: "nearest", behavior: "smooth" });
    decl.classList.add("r11declFlash");
    setTimeout(() => decl.classList.remove("r11declFlash"), 1200);
  }
};
window.r11SelectScen = (idx) => {
  S.selected = idx; S.bsel = null;
  S.wantExisting = !!S.scenarios?.scenarios?.[idx]?.existing;
  renderR11Zone(); renderSelected(); drawMap();
};

// the lot's own building, first in every pathway list once fetched
// (computeScenarios addExisting): a click swaps the massing for it and back
function existingRow() {
  const i = (S.scenarios?.scenarios || []).findIndex((sc) => sc.existing);
  if (i < 0) return "";
  return `<button class="r11prow ${i === S.selected ? "on" : ""}" onclick="r11SelectScen(${i})">
    <span class="r11st na">as built</span><span class="r11pn">Existing building on this lot</span>
    <span class="dim">2015 outline · 2009 LiDAR — estimate</span></button>`;
}
const existingSelected = () => !!S.scenarios?.scenarios?.[S.selected]?.existing;

const hesc = (value) => String(value ?? "").replace(/&/g, "&amp;")
  .replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const shownFact = (value) => value === true ? "yes" : value === false ? "no"
  : value === "unknown" || value == null || value === "" ? "unknown" : String(value);

let R11_CLAUSE_INDEX = null;
const R11_CLAUSE_INDEX_READY = fetch("/districts/r1-1.clauses.json")
  .then((response) => {
    if (!response.ok) throw new Error(`R1-1 clause index HTTP ${response.status}`);
    return response.json();
  })
  .then((index) => {
    R11_CLAUSE_INDEX = index;
    if (S.site?.district === "R1-1" && S.r11 && !S.r11.pending) {
      renderR11Zone();
      if (S.scenarios) renderSelected();
    }
    return index;
  })
  .catch((error) => {
    console.warn("R1-1 clause citations remain plain text:", error);
    return null;
  });

// hosted deployments may lack the locked PDF (City CDN can block the build
// host); when it's absent, citations fall back to the official City URL
let R11_PDF_LOCAL = true;
fetch("/sources/r1-1.pdf", { method: "HEAD" })
  .then((response) => { R11_PDF_LOCAL = response.ok; })
  .catch(() => { R11_PDF_LOCAL = false; });

function r11OfficialUrl() {
  return R11_CLAUSE_INDEX?.source?.official_url
    || "https://bylaws.vancouver.ca/zoning/zoning-by-law-district-schedule-r1-1.pdf";
}

function r11ViewerUrl(page = 1, search = "") {
  if (!R11_PDF_LOCAL) return `${r11OfficialUrl()}#page=${page}`;
  const file = encodeURIComponent("/sources/r1-1.pdf");
  const query = search ? `&search=${encodeURIComponent(search)}` : "";
  return `/static/vendor/pdfjs/web/viewer.html?file=${file}#page=${page}${query}`;
}

// Clause -> PDF page sidecars for every schedule an engine cites
// (static/districts/<schedule>.clauses.json): R1-1's read from its locked PDF
// (scripts/build_clause_page_index.py), the others from their locked texts
// (scripts/build_district_clause_pages.py). R1-1 opens the locked local copy
// when the server has it; the others open the official City PDF at the page.
const CLAUSE_SCHEDULE = { "R1-1": "r1-1", "RT-7": "rt-7", "RT-9": "rt-9", "RM-8": "rm-8-8a", "RM-8A": "rm-8-8a",
  "C-2": "c-2", "C-2A": "c-2a", "C-2B": "c-2b", "C-2C": "c-2c", "C-2C1": "c-2c1", "I-2": "i-2" };
const CLAUSE_INDEX = {};       // schedule -> index, null (none), or a pending promise
function clauseIndexOf(district) {
  const name = CLAUSE_SCHEDULE[district];
  if (!name) return null;
  if (name === "r1-1") return R11_CLAUSE_INDEX;
  if (!(name in CLAUSE_INDEX)) {
    CLAUSE_INDEX[name] = fetch(`/districts/${name}.clauses.json`)
      .then((response) => (response.ok ? response.json() : null)).catch(() => null)
      .then((index) => {
        CLAUSE_INDEX[name] = index;
        if (index && CLAUSE_SCHEDULE[S.site?.district] === name && S.r11 && !S.r11.pending) {
          renderR11Zone();
          if (S.scenarios) renderSelected();
        }
        return index;
      });
  }
  const index = CLAUSE_INDEX[name];
  return index && index.pages ? index : null;
}

function r11ClauseTarget(reference) {
  const district = S.site?.district, index = clauseIndexOf(district);
  if (!index?.pages) return null;
  const raw = String(reference ?? "").replace(/^§\s*/, "").trim();
  const at = (page, search) => ({ page, search, index, district });
  const exactPage = index.pages[raw];
  if (Number.isInteger(exactPage)) return at(exactPage, raw);
  // the first full clause, then its parents (3.2.2.7 -> 3.2.2 -> 3.2)
  let first = raw.match(/\d+(?:\.\d+){1,3}/)?.[0];
  while (first) {
    if (Number.isInteger(index.pages[first])) return at(index.pages[first], first);
    first = first.includes(".") && first.split(".").length > 2 ? first.slice(0, first.lastIndexOf(".")) : null;
  }
  return null;
}

// a clause-check row whose clause resolves to a page opens it on a click
// anywhere in the row, not only on its § link
function clauseRowAttrs(reference) {
  if (!reference || !(r11ClauseTarget(reference) || atlasSchedule())) return "";
  return ` style="cursor:pointer" onclick="openClauseRow(event, this)"`;
}
window.openClauseRow = (event, row) => {
  if (event.target.closest("a")) return;
  const link = row.querySelector("a.r11citation");
  if (link) window.open(link.href, "_blank", "noopener");
};
// a Massing Atlas district has no page index: its clauses open the schedule itself
const atlasSchedule = () => (window.ATLAS && ATLAS.scheduleUrl ? ATLAS.scheduleUrl(S.site?.district) : null);

function r11ClauseAnchor(reference, label) {
  const target = r11ClauseTarget(reference);
  if (!target) {
    const url = atlasSchedule();
    return url ? `<a class="r11citation" href="${hesc(url)}" target="_blank" rel="noopener"
      onclick="event.stopPropagation()" title="${hesc(`${S.site.district} District Schedule — no page index for this district; opens the schedule`)}">${hesc(label)}</a>`
      : hesc(label);
  }
  const src = target.index.source || {};
  const estimated = src.page_method === "estimated";
  const href = target.district === "R1-1" ? r11ViewerUrl(target.page, target.search)
    : `${src.official_url}#page=${target.page}`;
  const title = target.district === "R1-1" ? `R1-1 District Schedule, June 2026 (locked edition) - p.${target.page}`
    : `${target.district} District Schedule, ${src.edition || "locked edition"} - ${estimated ? "≈ " : ""}p.${target.page}`
      + (estimated ? " (page estimated: the locked text of this schedule has no page breaks)" : "")
      + " · opens the official City PDF";
  return `<a class="r11citation" href="${hesc(href)}"
    target="_blank" rel="noopener" onclick="event.stopPropagation()"
    title="${hesc(title)}">${hesc(label)}</a>`;
}

function r11ClauseCitation(reference) {
  const raw = String(reference ?? "").replace(/^§\s*/, "").trim();
  const parts = raw.split("/");
  if (parts.length === 1) return r11ClauseAnchor(raw, `§${raw}`);
  const first = parts[0].match(/\d+(?:\.\d+){1,3}/)?.[0];
  const prefix = first?.includes(".") ? first.slice(0, first.lastIndexOf(".")) : "";
  return parts.map((part, index) => {
    const hadSection = /^\s*§/.test(part);
    const cleaned = part.replace(/^\s*§\s*/, "").trim();
    const target = !hadSection && /^\d+$/.test(cleaned) && prefix ? `${prefix}.${cleaned}` : cleaned;
    const label = `${index === 0 || hadSection ? "§" : ""}${cleaned}`;
    return r11ClauseAnchor(target, label);
  }).join("/");
}

function linkifyR11Clauses(text) {
  const source = String(text ?? "");
  const pattern = /§(\d+(?:\.\d+){1,3}(?:\([a-z0-9]+\))?(?:(?:-|\/)\d+(?:\.\d+){0,3}(?:\([a-z0-9]+\))?)*)/gi;
  let html = "", offset = 0;
  for (const match of source.matchAll(pattern)) {
    html += hesc(source.slice(offset, match.index)) + r11ClauseCitation(match[1]);
    offset = match.index + match[0].length;
  }
  return html + hesc(source.slice(offset));
}

function r11ScheduleLinks(label = "R1-1 · June 2026 schedule") {
  const official = R11_CLAUSE_INDEX?.source?.official_url
    || "https://bylaws.vancouver.ca/zoning/zoning-by-law-district-schedule-r1-1.pdf";
  return `<span class="dim r11sources"><a class="r11source" href="${hesc(r11ViewerUrl(1))}"
      target="_blank" rel="noopener"
      title="Locked, hash-verified edition used to compile this analysis">${hesc(label)}</a>
    <a class="r11official" href="${hesc(official)}" target="_blank" rel="noopener"
      title="Live official source; it may differ from the locked analysis edition">official</a></span>`;
}

function relaxationChip(path, compact) {
  // Engine contract: relaxAvailable is RelaxRef[] (docs/02_schemas.md) — one
  // chip per distinct relaxable clause; advisory register, never PASS/FAIL.
  // compact: pathway rows get "relaxation §x" with the label in the tooltip;
  // detail cards get the full label.
  const refs = path && Array.isArray(path.relaxAvailable) ? path.relaxAvailable : [];
  return refs.map((ref) => {
    const label = ref.label || "relaxation";
    const clause = ref.clause ? r11ClauseCitation(ref.clause) : "";
    const tip = `Advisory only; never PASS/FAIL — ${label}`;
    const text = compact ? `relaxation ${clause}`.trim()
      : `${hesc(label)} ${clause} available`.trim();
    return `<span class="r11st advisory" title="${hesc(tip)}">${text}</span>`;
  }).join("");
}

window.c2cDeclare = (path, raw, type) => {
  S.declared = S.declared || {};
  if (raw === "auto") delete S.declared[path];
  else if (type === "number") {
    const value = Number(raw);
    S.declared[path] = raw === "" || !isFinite(value) ? "unknown" : value;
  } else S.declared[path] = raw === "true" ? true : raw === "false" ? false : raw;
  computeScenarios();
};

function c2cSource(state) {
  if (!state) return `<span class="c2csrc unknown">unknown</span>`;
  const label = { "derived-from-map": "map-derived", declared: "declared",
    "declaration-required": "declaration required", unknown: "unknown",
    "deterministic-derived": "deterministic derived" }[state.source] || state.source;
  const auto = state.source === "declared" && state.autoValue !== undefined
    ? ` · auto was ${shownFact(state.autoValue)}` : "";
  return `<span class="c2csrc ${hesc(state.source)}" title="${hesc(state.detail)}">${hesc(label)}${hesc(auto)}</span>`;
}

function c2cControl(field, edge) {
  const path = edge ? `edge.${edge}.${field.key}` : field.fact;
  const state = S.r11.factStates[path] || { value: "unknown", source: "unknown", autoValue: "unknown" };
  const declared = Object.prototype.hasOwnProperty.call(S.declared || {}, path);
  let control;
  if (field.type === "number") {
    const value = declared && typeof S.declared[path] === "number" ? S.declared[path] : "";
    control = `<input class="r11num c2cnum" type="number" step="any" value="${hesc(value)}"
      placeholder="${declared ? "unknown" : "declare"}"
      onchange="c2cDeclare('${path}',this.value,'number')">
      <button class="r11b${declared ? "" : " on"}" onclick="c2cDeclare('${path}','auto','select')">auto</button>`;
  } else {
    const options = [`<option value="auto" ${declared ? "" : "selected"}>auto · ${hesc(shownFact(state.autoValue))}</option>`]
      .concat((field.options || []).map((option) => {
        const selected = declared && String(S.declared[path]) === option.value ? "selected" : "";
        return `<option value="${hesc(option.value)}" ${selected}>${hesc(option.label)}</option>`;
      })).join("");
    control = `<select class="c2cselect" onchange="c2cDeclare('${path}',this.value,'select')">${options}</select>`;
  }
  return `<div class="c2cfield"><div><span class="r11dl">${hesc(field.label)}</span>${c2cSource(state)}</div>
    <div class="c2cctl">${control}</div></div>`;
}

function c2cGroup(group, open) {
  return `<details class="c2cgroup" ${open ? "open" : ""}><summary>${hesc(group.label)}</summary>
    <div class="c2cgrid">${group.fields.map((field) => c2cControl(field)).join("")}</div></details>`;
}

function c2cEdgeGroup(ui) {
  return `<details class="c2cgroup"><summary>Per-edge neighbour context</summary>
    <div class="dim small c2cnote">Zoning comes from server-side polygon samples; lane, role and neighbour-yard facts come from the map parcel flow. Every value can be overridden.</div>
    ${ui.edge_names.map((edge) => `<div class="c2cedge"><b>${hesc(edge)} edge</b>
      ${ui.edge_fields.map((field) => c2cControl(field, edge)).join("")}</div>`).join("")}</details>`;
}

function c2cAdvisories(r, cur) {
  if (!cur) return "";
  const form = r.ir.pathways.find((path) => path.id === cur.id)?.form || "r32";
  const items = r.advisories.filter((item) => item.clause === "1.1" || item.clause === "2.1"
    || item.clause === "2.2.4" || item.clause === "5.1"
    || item.clause.startsWith(form === "r31" ? "3.1" : "3.2"));
  return `<details class="c2cgroup"><summary>Advisory register (${items.length})</summary>
    ${items.map((item) => `<div class="c2cadvice"><span class="c2cadvtag">ADVISORY</span>
      <b>§${hesc(item.clause)} · ${hesc(item.scope)}</b><div>${hesc(item.handling)} This item never produces PASS or FAIL.</div></div>`).join("")}</details>`;
}

function renderC2CZone(z, panel, r) {
  panel.classList.add("r11mode");
  const cur = r.pathways.find((path) => path.id === S.r11path) || r.pathways[0];
  S.r11path = cur ? cur.id : null;
  const stamp = (path) => path.status === "unknown"
    ? ['<span class="r11st cond">route data</span>', "", ""]
    : path.status === "fail" ? ['<span class="r11st bad">ineligible</span>', "off", ""]
    : [`<span class="r11st ok">${path.channel}</span>`, "",
      path.nofit && !path.scenIdx.length ? '<span class="r11st bad">no fit</span>'
        : path.dataNeeded ? '<span class="r11st cond">check data</span>' : '<span class="r11st ok">fit ✓</span>'];
  const row = (path) => {
    const [status, cls, geometry] = stamp(path);
    return `<button class="r11prow ${cls} ${path.id === S.r11path ? "on" : ""}"
      onclick="r11SelectPath('${path.id}')">${status}${geometry}${relaxationChip(path, true)}<span class="r11pn">${hesc(path.name)}</span></button>`;
  };
  const rental = r.pathways.filter((path) => r.ir.pathways.find((item) => item.id === path.id)?.form === "r31");
  const other = r.pathways.filter((path) => r.ir.pathways.find((item) => item.id === path.id)?.form === "r32");
  const otherOpen = other.some((path) => path.id === S.r11path);
  const otherGroups = other.reduce((groups, path) => {
    (groups[path.cat] = groups[path.cat] || []).push(path);
    return groups;
  }, {});
  const rows = `<div class="c2cregime"><div class="c2creghead">§3.1 rental mixed-use</div>${rental.map(row).join("")}</div>
    <details class="c2cuses" ${otherOpen ? "open" : ""}><summary>§3.2 use classes (${other.length})</summary>
      <div class="c2cpathscroll">${Object.entries(otherGroups).map(([category, paths]) =>
        `<div class="c2ccat">${hesc(category)} · ${paths.length}</div>${paths.map(row).join("")}`).join("")}</div></details>`;

  let detail = "";
  if (cur) {
    let body = "";
    if (cur.status === "unknown" && cur.unknowns.length)
      body += `<div class="r11why c2cneed">Route facts needed: ${cur.unknowns.map((item) => `${hesc(item.label)} (§${hesc(item.clause)})`).join(" · ")}</div>`;
    if (cur.fails.length) body += cur.fails.map((reason) => `<div class="r11why">${hesc(reason)}</div>`).join("");
    if (cur.nofit) body += cur.nofit.map((reason) => `<div class="r11why">${hesc(reason)}</div>`).join("");
    const appGroup = r.contextUi.groups.find((group) => group.label === "Application declarations");
    const subareaField = r.contextUi.groups.flatMap((group) => group.fields)
      .find((field) => field.fact === "in_subarea_a");
    const isRentalRoute = r.ir.pathways.find((path) => path.id === cur.id)?.form === "r31";
    if (appGroup) body += `<details class="c2cproposal" ${cur.status === "unknown" ? "open" : ""}>
      <summary>${isRentalRoute ? "Section 3.1 qualification and proposal declarations" : "Proposal declarations"}</summary>
      <div class="c2cgrid">${isRentalRoute && subareaField ? c2cControl(subareaField) : ""}
      ${appGroup.fields.map((field) => c2cControl(field)).join("")}</div></details>`;
    if (cur.scenIdx.length) {
      body += `<div class="r11scRow">${cur.scenIdx.map((index) => {
        const scenario = S.scenarios.scenarios[index];
        return `<button class="r11sc ${index === S.selected ? "on" : ""}" onclick="r11SelectScen(${index})">
          <b>${hesc(scenario.label)}</b><span>${hesc(scenario.tagline)}${failTag(scenario)}</span></button>`;
      }).join("")}</div>`;
    }
    detail = `<div class="r11detailCard"><b>${hesc(cur.name)}</b> ${relaxationChip(cur)}
      <span class="dim">${r11ClauseCitation(cur.clauses)} · ${hesc(cur.regime)}</span>${body}</div>`;
  }

  const factsOpen = !!(S.r11ui && S.r11ui.facts);
  const counts = {};
  r.atlas.forEach((item) => { counts[item.text] = (counts[item.text] || 0) + 1; });
  const qualification = r.factStates.qualifies_for_section_3_1;
  z.innerHTML = `${engineStatusBanner(r)}${mapNotesStrip(r)}<h3 class="r11h">What can be built here
      <span class="dim">${r.pathways.length} clause-cited pathways</span></h3>
    <div class="r11rows">${existingRow()}${rows}</div>${existingSelected() ? "" : detail}
    <div class="r11foot">
      <button class="r11link" onclick="document.getElementById('panel').classList.toggle('shownotes')">notices</button>
      <button class="r11link" id="c2cFactsBtn">context & advisory</button>
      <span class="dim">${hesc(r.schedLabel)}</span>
    </div>
    <div id="c2cFacts" ${factsOpen ? "" : "hidden"}>
      <div class="c2cqual"><b>§${hesc(r.ir.context_contract.derived_context_fields.qualifies_for_section_3_1.clause)} qualification:</b>
        ${hesc(shownFact(qualification.value))} ${c2cSource(qualification)}</div>
      <div class="c2csignal ok">Edge roles from the map fabric: ${Object.entries(r.edgeRoles).map(([role, index]) => `${hesc(role)} = edge ${index}`).join(" · ")}. Context facts based on those roles remain independently overridable below.</div>
      ${r.signals.map((signal) => `<div class="c2csignal ${hesc(signal.level)}">${hesc(signal.text)}</div>`).join("")}
      ${r.contextUi.groups.filter((group) => group.label !== "Application declarations").map((group, index) => c2cGroup(group, index === 0)).join("")}
      ${c2cEdgeGroup(r.contextUi)}
      ${c2cAdvisories(r, cur)}
      <div class="r11acc" id="c2cAtlasBtn">Pathway atlas (${r.atlas.length}) ▾
        <span>${Object.entries(counts).map(([text, count]) => `${count} ${hesc(text)}`).join(" · ")}</span></div>
      <div id="r11atlas" class="hide">${r.atlas.map((item) => `<div class="r11arow">
        <span class="chip ${item.cls}">${hesc(item.text)}</span><span class="r11an">${hesc(item.name)}</span>
        <span class="dim">§${hesc(item.clauses)}</span></div>`).join("")}</div>
    </div>`;
  document.getElementById("c2cFactsBtn").onclick = () => {
    const facts = document.getElementById("c2cFacts");
    facts.hidden = !facts.hidden;
    S.r11ui = { ...(S.r11ui || {}), facts: !facts.hidden };
  };
  document.getElementById("c2cAtlasBtn").onclick = () =>
    document.getElementById("r11atlas").classList.toggle("hide");
}

// how the map read this lot where the strict path refused it (lotframe.js):
// a looser boundary simplification, an edge taken as a street across a wide
// right-of-way — shown above every engine's pathways
// a scenario chip says when the scenario fails one of its engine's checks
const failTag = (sc) => { const n = MODELS.failsOf(sc); return n ? ` · fails ${n} check${n > 1 ? "s" : ""}` : ""; };

// an Atlas fallback over the R1-1/RT/RM rulepacks keeps their boundary
// interpretation: once it validates, the rulepack runs instead of the Atlas
function fallbackJit(r) {
  if (r.fallbackOf !== "r11" || !r.canJit) return "";
  if (S.r11jit === "busy") return `<div class="r11fallbackAction"><span class="r11spin"></span> model interpreting the boundary…</div>`;
  return `${S.r11jit && S.r11jit.error ? `<div class="r11fallbackError">Interpretation rejected: ${S.r11jit.error}</div>` : ""}
    <div class="r11fallbackAction"><button class="r11link" onclick="r11Jit()">ask the model to interpret this boundary</button>
    <span class="dim">then the ${hesc(r.status.district)} rulepack replaces the Atlas massing</span></div>`;
}

function mapNotesStrip(r) {
  const notes = (r && r.mapNotes) || [];
  return notes.length ? `<div class="r11strip warn">lot read with ${notes.length} relaxation${notes.length > 1 ? "s" : ""} ·
    ${notes.map(hesc).join(" · ")}</div>` : "";
}

// the engine's review status (districts/catalog.json), on every district whose
// core is not a reviewed one, so a draft result never reads as a verified one
function engineStatusBanner(r) {
  const st = r && r.status;
  if (!st || st.level === "reviewed") return "";
  return `<div class="engineStatus ${hesc(st.level)}"><b>${hesc(st.district)} · ${hesc(st.label)}</b>
    <span>${hesc(st.detail)}</span></div>`;
}

// ---- C-2A / C-2 / I-2: pathways grouped by category, the selected one's
// facts and scenarios, the adapter's declarations, signals and advisories
function detDeclControl(d) {
  const cur = d.value;
  const lit = (v) => typeof v === "string" ? `'${v}'` : v;
  const btn = (v, text) => `<button class="r11b${cur === v ? " on" : ""}" onclick="r11Declare('${d.key}',${lit(v)})">${hesc(text)}</button>`;
  const label = `<span class="r11dl" title="${d.clause ? "§" + hesc(d.clause) : ""}">${hesc(d.label)}</span>`;
  if (d.kind === "bool") return `<div class="r11drow">${label}${btn(true, "yes")}${btn(false, "no")}${btn("unknown", "unknown")}</div>`;
  if (d.kind === "enum") return `<div class="r11drow">${label}${d.options.map(([v, t]) => btn(v, t)).join("")}${btn("unknown", "unknown")}</div>`;
  return `<div class="r11drow">${label}
    <input class="r11num" id="r11n_${hesc(d.key)}" type="number" step="0.1" min="0" value="${typeof cur === "number" ? cur : ""}">
    <button class="r11b${typeof cur === "number" ? " on" : ""}" onclick="r11DeclareNum('${d.key}')">set</button>
    <button class="r11b" onclick="r11Declare('${d.key}','unknown')">clear</button></div>`;
}
function renderDetZone(z, panel, r) {
  panel.classList.add("r11mode");
  const cur = r.pathways.find((p) => p.id === S.r11path)
    || r.pathways.find((p) => p.scenIdx.length) || r.pathways[0];
  S.r11path = cur ? cur.id : null;
  const CHANNEL = { legislative: "rezoning only", rezoning: "rezoning only", delegated: "R1-1 form" };
  const stamp = (p) => {
    if (p.status === "fail") return ['<span class="r11st bad">ineligible</span>', "off", ""];
    if (CHANNEL[p.status]) return [`<span class="r11st na">${CHANNEL[p.status]}</span>`, "", ""];
    const eligible = p.status === "unknown" ? '<span class="r11st cond">data needed</span>'
      : `<span class="r11st ok">${hesc(p.channel || p.status)}</span>`;
    const geo = p.scenIdx.length ? (p.dataNeeded ? '<span class="r11st cond">check data</span>' : '<span class="r11st ok">fit ✓</span>')
      : p.nofit ? '<span class="r11st bad">no model</span>' : "";
    return [eligible, "", geo];
  };
  const row = (p) => {
    const [status, cls, geo] = stamp(p);
    return `<button class="r11prow ${cls} ${p.id === S.r11path ? "on" : ""}"
      onclick="r11SelectPath('${p.id}')">${status}${geo}<span class="r11pn">${hesc(p.name)}</span></button>`;
  };
  const groups = r.pathways.reduce((g, p) => { (g[p.cat] = g[p.cat] || []).push(p); return g; }, {});
  const rows = Object.entries(groups).map(([cat, ps]) => {
    const modelled = ps.filter((p) => p.scenIdx.length).length;
    return `<details class="c2cuses" ${ps.includes(cur) ? "open" : ""}><summary>${hesc(cat)} (${ps.length}${modelled ? ` · ${modelled} modelled` : ""})</summary>
      <div class="c2cpathscroll">${ps.map(row).join("")}</div></details>`;
  }).join("");
  let detail = "";
  if (cur) {
    let body = "";
    if (cur.status === "unknown" && cur.unknowns.length)
      body += `<div class="r11why c2cneed">Route facts needed: ${cur.unknowns.map((u) => `${hesc(u.label)} (§${hesc(u.clause)})`).join(" · ")}</div>`;
    body += cur.fails.map((f) => `<div class="r11why">${hesc(f)}</div>`).join("");
    if (cur.nofit) body += cur.nofit.map((n) => `<div class="r11why">${hesc(n)}</div>`).join("");
    if (r.declarations && r.declarations.length) body += `<details class="c2cproposal" ${cur.status === "unknown" ? "open" : ""}>
      <summary>Context declarations</summary><div class="c2cgrid">${r.declarations.map(detDeclControl).join("")}</div></details>`;
    if (cur.scenIdx.length) body += `<div class="r11scRow">${cur.scenIdx.map((idx) => {
      const sc = S.scenarios.scenarios[idx];
      return `<button class="r11sc ${idx === S.selected ? "on" : ""}" onclick="r11SelectScen(${idx})">
        <b>${hesc(sc.label)}</b><span>${hesc(sc.tagline)}${failTag(sc)}</span></button>`; }).join("")}</div>`;
    detail = `<div class="r11detailCard"><b>${hesc(cur.name)}</b>
      <span class="dim">${cur.clauses ? r11ClauseCitation(cur.clauses) : ""}${cur.regime ? " · " + hesc(cur.regime) : ""}</span>${body}</div>`;
  }
  const factsOpen = !!(S.r11ui && S.r11ui.facts);
  const modelled = r.pathways.filter((p) => p.scenIdx.length).length;
  z.innerHTML = `${engineStatusBanner(r)}${fallbackJit(r)}${mapNotesStrip(r)}<h3 class="r11h">What can be built here
      <span class="dim">${r.pathways.length} clause-cited pathways · ${modelled} modelled</span></h3>
    <div class="r11rows">${existingRow()}${rows}</div>${existingSelected() ? "" : detail}
    <div class="r11foot">
      <button class="r11link" onclick="document.getElementById('panel').classList.toggle('shownotes')">notices</button>
      <button class="r11link" id="detFactsBtn">context & advisory</button>
      <span class="dim">${hesc(r.schedLabel)}</span>
    </div>
    <div id="detFacts" ${factsOpen ? "" : "hidden"}>
      ${r.edgeClasses ? `<div class="c2csignal ok">Edge classes from the map fabric: ${r.edgeClasses.map((c, i) => `edge ${i + 1} = ${hesc(c)}`).join(" · ")}. Context facts on those edges stay overridable in the declarations.</div>`
        : `<div class="c2csignal warn">Edges not classified: the lot is read by a fallback frame (see the note above). Context facts stay overridable in the declarations.</div>`}
      ${(r.signals || []).map((s) => `<div class="c2csignal ${s.level === "ok" ? "ok" : "warn"}">${hesc(s.text)}</div>`).join("")}
      ${(r.notes || []).length ? `<div class="c2csignal warn">Interpretation surfaces (${r.notes.length}): ${r.notes.map(hesc).join(" · ")}</div>` : ""}
      <details class="c2cgroup"><summary>${hesc(r.registerTitle || "Advisory register")} (${(r.advisories || []).length})</summary>
        ${(r.advisories || []).map((a) => `<div class="c2cadvice"><span class="c2cadvtag">${hesc(a.tag || "ADVISORY")}</span>
          ${a.clause ? `<b>§${hesc(a.clause)}</b> ` : ""}${hesc(a.text)}</div>`).join("")}</details>
    </div>`;
  document.getElementById("detFactsBtn").onclick = () => {
    const f = document.getElementById("detFacts");
    f.hidden = !f.hidden;
    S.r11ui = { ...(S.r11ui || {}), facts: !f.hidden };
  };
}

function renderR11Zone() {
  const z = document.getElementById("r11zone");
  const panel = document.getElementById("panel");
  if (!z) return;
  const labelFallbackControls = (on) => {
    const heading = document.querySelector("#ctrlSec h3");
    if (heading) heading.innerHTML = on
      ? 'Estimate controls <span class="dim">— clause-cited where available</span><span class="chev">▾</span>'
      : 'Design controls <span class="chev">▾</span>';
  };
  const off = () => {
    panel.classList.remove("r11mode", "r11fallback", "shownotes");
    labelFallbackControls(false);
  };
  if (!S.site || !S.detEngine || !S.r11) { z.innerHTML = ""; z.hidden = true; off(); return; }
  z.hidden = false;
  const r = S.r11;
  if (r.pending) {
    // keep the estimate sliders/cards hidden during the read — they'd flash in
    // and out; if classification fails the fallback branches below restore them
    panel.classList.add("r11mode"); panel.classList.remove("r11fallback", "shownotes");
    labelFallbackControls(false);
    z.innerHTML = `<div class="r11strip"><span class="r11spin"></span>
      reading the parcel fabric…</div>`;
    return;
  }
  if (r.error) { off();
    z.innerHTML = `<div class="r11strip bad">deterministic engine unavailable
      (${r.error}) — no massing shown for this reviewed district.
      <button class="r11link" onclick="computeScenarios()">retry</button></div>`;
    return;
  }
  if (!r.classified) {
    panel.classList.remove("r11mode", "shownotes");
    panel.classList.add("r11fallback");
    labelFallbackControls(true);
    const signals = (r.novelty || []).map((s) => s.t || s);
    const noticeCount = (document.getElementById("ruleNote").textContent.trim() ? 1 : 0)
      + document.getElementById("toaRow").children.length;
    const jitUI = S.r11jit === "busy"
      ? `<div class="r11fallbackAction"><span class="r11spin"></span> model interpreting the boundary…
         <span class="dim">validated and executed locally before use</span></div>`
      : `${S.r11jit && S.r11jit.error ? `<div class="r11fallbackError">Interpretation rejected: ${S.r11jit.error}</div>` : ""}
         ${r.canJit ? `<div class="r11fallbackAction"><button class="r11link" onclick="r11Jit()">ask the model to interpret this boundary</button>
         <span class="dim">schema-checked, sandbox-executed and range-checked locally · result remains pending review</span></div>` : ""}`;
    z.innerHTML = `<h3 class="r11h">What can be built here
        <span class="dim">fallback pathway · same parcel facts</span></h3>
      <div class="r11rows"><div class="r11prow on r11fallbackRow">
        <span class="r11st advisory">estimate grade</span>
        ${r.canJit ? '<span class="r11st cond">JIT available</span>' : ""}
        <span class="r11pn">Boundary interpretation required</span></div></div>
      <div class="r11detailCard r11fallbackCard"><b>Estimate / JIT fallback</b>
        <span class="dim">No deterministic edge roles · no deterministic massing shown</span>
        <div class="r11fallbackCopy">The estimate controls and their clause citations remain available below.
          A reviewed scenario waits until frontage and setback orientation resolve.</div>
        <div class="r11rowsHead">Boundary register — advisory only, never PASS/FAIL</div>
        <div class="r11crow need"><span class="r11cl">GEOMETRY</span>
          <span class="r11nm">Frontage and edge roles</span><span class="r11bd">Data needed</span>
          <div class="r11ms">Compiled classification stopped before zoning verdicts were evaluated.</div></div>
        <details class="r11fallbackCaveat"><summary>Why deterministic classification stopped (${signals.length})</summary>
          ${signals.map((signal) => `<div>${hesc(signal)}</div>`).join("")}</details>
        ${jitUI}</div>
      <h3 class="r11h r11fallbackSelectedHead">Selected scenario
        <span class="r11st advisory">estimate grade</span></h3>
      <div class="r11detailCard r11fallbackSelected"><b>Awaiting boundary interpretation</b>
        <span class="dim">Adjusting an estimate control never promotes this parcel to deterministic PASS/FAIL.</span></div>
      <div class="r11foot"><button class="r11link"
        onclick="document.getElementById('panel').classList.toggle('shownotes')">notices (${noticeCount})</button>
        ${r11ScheduleLinks()}</div>`;
    return;
  }
  panel.classList.add("r11mode"); panel.classList.remove("r11fallback");
  labelFallbackControls(false);
  if (S.detEngine.id === "c2c") { renderC2CZone(z, panel, r); return; }
  if (DET_GENERIC.includes(S.detEngine.id)) { renderDetZone(z, panel, r); return; }
  const cur = r.pathways.find((p) => p.id === S.r11path) || r.pathways.find((p) => p.scenIdx.length) || r.pathways[0];
  S.r11path = cur ? cur.id : null;

  // 1 · what can be built
  // A pathway counts as built only when one of its forms passes the
  // rulepack's own checks (MODELS.usable; a form the user has edited is
  // judged on its verdict before the edit, r11.js fails0, so an edit keeps
  // its pathway's stamp but never earns one). A pathway modelled on a
  // Director's relaxation (r11.js): ineligible as of right, every failed gate
  // relaxable — its massing is the relaxation option.
  const formOk = (p) => p.scenIdx.some((i) => {
    const sc = r.scenarios[i];
    return sc && !(sc.r11 && sc.r11.edited ? sc.r11.fails0 ?? MODELS.failsOf(sc) : MODELS.failsOf(sc));
  });
  const stamp = (p) => formOk(p) && p.status === "fail"
      ? ['<span class="r11st cond">needs relaxation</span>', ""]
    : formOk(p)
      ? ['<span class="r11st ok">' + (p.channel === "outright" ? "outright" : "conditional") + " ✓</span>", ""]
    : p.scenIdx.length ? ['<span class="r11st bad">modelled · fails its checks</span>', ""]
    : p.status === "unknown" ? ['<span class="r11st cond">data needed</span>', ""]
    : p.nofit ? ['<span class="r11st bad">does not fit</span>', ""]
    : p.status === "fail" ? ['<span class="r11st bad">ineligible</span>', "off"]
    : ['<span class="r11st cond">eligible · form not modelled</span>', ""];
  const rows = r.pathways.map((p) => {
    const [st, cls] = stamp(p);
    return `<button class="r11prow ${cls} ${p.id === S.r11path ? "on" : ""}"
      onclick="r11SelectPath('${p.id}')">${st}${relaxationChip(p, true)}<span class="r11pn">${hesc(p.name)}</span>
      <span class="dim">${linkifyR11Clauses(p.regime.split("·")[0].trim())}</span></button>`;
  }).join("");

  // 2 · current pathway detail: reasons, contextual declarations, unit chips
  let detail = "";
  if (cur) {
    let body = "";
    // A Data-needed pathway has no scenarios, so gating detail on scenIdx hid
    // the one line that explains WHICH declaration would unblock it.
    if (cur.detail && (cur.scenIdx.length || cur.status === "unknown"))
      body += `<div class="dim small">${linkifyR11Clauses(cur.detail)}</div>`;
    if (cur.status === "unknown" && cur.unknowns.length) {
      // Only claim a declaration is available if one actually renders. An
      // unknown whose inputs are all map-derived produces no buttons, and
      // promising a control that isn't there is worse than saying nothing.
      const btns = declBtns(cur.unknowns.map((u) => u.attr));
      if (btns) {
        body += `<div class="dim small" style="margin-top:4px">Needs a declaration
          (not derivable from open data — provenance “declared”):</div>
          <div class="r11decl" id="r11declNow">${btns}</div>`;
      }
    }
    if (cur.fails && cur.fails.length)
      body += cur.fails.map((f) => `<div class="r11why">${linkifyR11Clauses(f)}</div>`).join("");
    if (cur.nofit)
      body += cur.nofit.map((f) => `<div class="r11why">${linkifyR11Clauses(f)}</div>`).join("");
    // the scenario chips carry each form's failing checks (failTag)
    if (cur.scenIdx.length > 1 || (cur.id === "mplx" && cur.scenIdx.length) || (cur.scenIdx.length && !formOk(cur))) {
      const chips = cur.scenIdx.map((idx) => {
        const sc = S.scenarios.scenarios[idx];
        return `<button class="r11sc ${idx === S.selected ? "on" : ""}"
          onclick="r11SelectScen(${idx})"><b>${sc.label}</b><span>${sc.tagline}${failTag(sc)}</span></button>`;
      }).join("");
      body += `<div class="r11scRow">${chips}</div>`;
    }
    detail = `<div class="r11detailCard"><b>${hesc(cur.name)}</b> ${relaxationChip(cur)}
      <span class="dim">${r11ClauseCitation(cur.clauses)} · ${linkifyR11Clauses(cur.regime)}</span>${body}</div>`;
  }

  // as of right: a form that passes its checks, outright or conditionally; a
  // pathway modelled on a Director's relaxation is counted apart
  const buildable = r.pathways.filter((p) => formOk(p) && p.status !== "fail").length;
  const relaxN = r.pathways.filter((p) => formOk(p) && p.status === "fail").length;
  const nothing = !buildable;
  const failingForm = r.pathways.some((p) => p.scenIdx.length && !formOk(p));
  const relaxClauses = [...new Set(r.pathways.flatMap((p) =>
    (p.relaxAvailable || []).map((ref) => ref.clause)))];
  const relaxNote = relaxClauses.length
    ? ` Director-relaxable minima apply to the pathways marked above (${relaxClauses.map(r11ClauseCitation).join(", ")}) —
    a relaxation application is a real option, advisory-tier, not an entitlement.` : "";
  // say what the drawn massing is: the relaxation form only while it is the one drawn
  const shownSc = S.scenarios?.scenarios?.[S.selected];
  const relaxShown = !!(shownSc && !shownSc.existing && shownSc.relaxation);
  const relaxSay = relaxShown
    ? ` The massing shown is the ${hesc(S.site.district)} rulepack's own form for a pathway marked “needs relaxation”: it assumes that relaxation is granted.`
    : relaxN ? ` The pathways marked “needs relaxation” have a modelled form that assumes the relaxation is granted; it is not the massing shown now.` : "";
  const nothingMsg = nothing ? `<div class="r11why" style="margin-top:6px">
    Nothing is buildable outright or conditionally on this lot under the current schedule —
    see the reasons above per pathway.${failingForm ? " A form marked “modelled · fails its checks” was placed but does not pass the schedule's own checks here." : ""}${relaxNote}${relaxSay}
    Rezoning channels (SRP / TOA / CD-1) remain.</div>` : "";

  // notices + site facts, tucked away
  const nNotices = (document.getElementById("ruleNote").textContent.trim() ? 1 : 0)
    + document.getElementById("toaRow").children.length;
  const counts = {};
  r.atlas.forEach((a) => { counts[a.text] = (counts[a.text] || 0) + 1; });
  const factsOpen = !!(S.r11ui && S.r11ui.facts);

  const jitStrip = r.jit ? `<div class="r11strip warn">edge interpretation by the JIT layer
    (“${r.jit.method}” → frontage ${r.jit.frontage} m) · <b>pending review</b> — verdicts using it carry the JIT chip</div>` : "";
  z.innerHTML = `${jitStrip}${mapNotesStrip(r)}
    <h3 class="r11h">What can be built here
      <span class="dim">${buildable}/${r.pathways.length} pathways${relaxN ? ` · ${relaxN} more only on a Director's relaxation` : ""} · deterministic, clause-cited</span></h3>
    <div class="r11rows">${existingRow()}${rows}</div>
    ${existingSelected() && !nothing ? "" : detail}${nothingMsg}
    <div class="r11foot">
      <button class="r11link" onclick="document.getElementById('panel').classList.toggle('shownotes')">
        notices (${nNotices})</button>
      <button class="r11link" id="r11factsBtn">site facts & atlas</button>
      ${r11ScheduleLinks(r.schedLabel || "R1-1 · June 2026 schedule")}
    </div>
    <div id="r11facts" ${factsOpen ? "" : "hidden"}>
      <div class="r11decl">${declBtns(Object.keys(activeDeclarables()))}
        <div class="dim small">Flood defaults to the flood-layer intersection; “auto” restores derived values.</div></div>
      ${(r.docket && r.docket.length) ? `<div class="r11acc">Interpretation docket (${r.docket.length})</div>
        ${r.docket.map((dk) => `<div class="r11arow" style="display:block">
          <span class="chip cond">${dk.status}</span> <b>${dk.no}</b> ${dk.title}
          <span class="dim">· confidence ${dk.conf}</span>
          <div class="dim small">${dk.rationale} <span title="${(dk.fn || "").replace(/"/g, "'")}">[code]</span></div></div>`).join("")}` : ""}
      <div class="r11acc" id="r11accBtn">Pathway atlas (${r.atlas.length}) ▾
        <span>${Object.entries(counts).map(([t, c]) => `${c} ${t}`).join(" · ")}</span></div>
      <div id="r11atlas" class="hide">
        ${r.atlas.map((a) => `<div class="r11arow"><span class="chip ${a.cls === "dim" ? "" : a.cls}">${a.text}</span>
          <span class="r11an">${a.name}</span><span class="dim">${r11ClauseCitation(a.clauses)}</span></div>`).join("")}</div>
    </div>`;
  document.getElementById("r11factsBtn").onclick = () => {
    const d = document.getElementById("r11facts");
    d.hidden = !d.hidden;
    S.r11ui = { ...(S.r11ui || {}), facts: !d.hidden };
  };
  const acc = document.getElementById("r11accBtn");
  if (acc) acc.onclick = () => document.getElementById("r11atlas").classList.toggle("hide");
}

// manual adjustment (workbench editor): pick a building, move / floors / walls,
// every change re-places and re-runs the clause checks locally
function renderR11Editor() {
  const box = document.getElementById("r11editor");
  if (!box) return;
  const sc = S.scenarios?.scenarios?.[S.selected];
  let stack = "";
  if (sc?.c2c) {
    const build = sc.c2c.build, options = C2C.editorOptions(sc);
    stack = `<div class="r11ed"><div class="r11edh"><b>Adjust storey stack</b>
      ${sc.c2c.edited ? '<span class="r11st cond">edited</span>' : ""}
      <button class="r11b" onclick="c2cEdit('reset')">reset</button></div>
      <div class="r11grp"><span>Dwelling</span>
        <button class="r11eb" onclick="c2cEdit('res',1)">+1 storey</button>
        <button class="r11eb" onclick="c2cEdit('res',-1)">−1 storey</button></div>
      ${options ? `<div class="r11grp"><span>Ground</span>
        <button class="r11eb" onclick="c2cEdit('ground','high')">${options.highGround} m branch</button>
        <button class="r11eb" onclick="c2cEdit('ground','low')">${options.lowGround} m branch</button>
        <span class="dim">§${hesc(options.clause)}</span></div>` : ""}
      ${sc.c2c.editError ? `<div class="r11why">${hesc(sc.c2c.editError)}</div>` : ""}
      <div class="dim small">Illegal edits remain visible when the core can place them; all clause checks re-run.
        A storey edit rebuilds the stack and starts its placement afresh.</div></div>`;
  }
  if (!S.r11 || !S.r11.classified || !editable(sc)) { box.innerHTML = stack; return; }
  const placed = placedOf(sc), edited = sc.r11 ? sc.r11.edited : sc.atlas ? sc.atlas.edited : sc.plate.edited;
  const floors = !sc.plate || sc.plate.floors;          // the C-2 / C-2C / I-2 cores keep their storey stack
  const confined = sc.plate && !sc.plate.floors;        // plate.js bands: inside the generated plate
  const bi = (S.bsel != null && placed[S.bsel]) ? S.bsel : null;
  const bchips = placed.map((p, i) =>
    `<button class="r11b ${bi === i ? "on" : ""}" onclick="r11PickB(${i})">${p.name}</button>`).join("");
  const grp = bi == null
    ? `<div class="dim small">Pick a building (a chip here, or click it on the map) to move it,
       ${floors ? "add or remove storeys, " : ""}or push-pull its walls — on the map, drag its gizmo: centre and
       arrows move, blue wall handles push-pull, and a step is refused only when it would leave
       the buildable region${confined ? " — here the plate the engine placed at its yards: push a wall in first to make room to move" : ""}.
       Every change re-runs the clause checks; the verdicts below show the consequence.</div>`
    : `<div class="r11grp"><span>Move</span>
        <button class="r11eb" onclick="r11Edit(${bi},'mv',0,-0.3)">street</button>
        <button class="r11eb" onclick="r11Edit(${bi},'mv',0,0.3)">rear</button>
        <button class="r11eb" onclick="r11Edit(${bi},'mv',-0.3,0)">left</button>
        <button class="r11eb" onclick="r11Edit(${bi},'mv',0.3,0)">right</button></div>
      ${floors ? `<div class="r11grp"><span>Floors</span>
        <button class="r11eb" onclick="r11Edit(${bi},'fl',1)">+1 storey</button>
        <button class="r11eb" onclick="r11Edit(${bi},'fl',-1)">−1 storey</button></div>` : ""}
      <div class="r11grp"><span>Walls</span>
        <button class="r11eb" onclick="r11Edit(${bi},'wl','F',0.3)">street +</button>
        <button class="r11eb" onclick="r11Edit(${bi},'wl','F',-0.3)">−</button>
        <button class="r11eb" onclick="r11Edit(${bi},'wl','B',0.3)">rear +</button>
        <button class="r11eb" onclick="r11Edit(${bi},'wl','B',-0.3)">−</button>
        <button class="r11eb" onclick="r11Edit(${bi},'wl','L',0.3)">left +</button>
        <button class="r11eb" onclick="r11Edit(${bi},'wl','L',-0.3)">−</button>
        <button class="r11eb" onclick="r11Edit(${bi},'wl','R',0.3)">right +</button>
        <button class="r11eb" onclick="r11Edit(${bi},'wl','R',-0.3)">−</button></div>`;
  box.innerHTML = stack + `<div class="r11ed"><div class="r11edh"><b>Adjust</b> ${bchips}
      ${edited ? `<span class="r11st cond">edited</span>
        <button class="r11b" onclick="r11Edit(0,'reset')">reset</button>` : ""}</div>${grp}</div>`;
}
window.r11PickB = (i) => { S.bsel = S.bsel === i ? null : i; syncSiteGizmo(); renderR11Editor(); drawMap(); };
window.r11Edit = (bi, kind, a, b) => {
  const sc = S.scenarios?.scenarios?.[S.selected];
  if (!editable(sc)) return;
  // (the C-2 family and I-2: a step stays inside the plate the core generated, as the map's gumball
  // keeps it — plate.js leaves that to its callers; the building editor is where a plate may leave it)
  if (sc.plate && (kind === "mv" || kind === "wl") && !GIZMO.allows(sc, bi, kind, a, b)) return;
  editScenario(sc, bi, kind, a, b);
  mapLL(sc);
  renderSelected();
  drawMap();
};
window.c2cEdit = (kind, value) => {
  const sc = S.scenarios?.scenarios?.[S.selected];
  if (!sc?.c2c) return;
  C2C.edit(sc, kind, value);
  mapLL(sc);
  renderSelected();
  renderScenarioCards();
};

// ------------------------------------------------- building gizmo (on the map)
// The gumball itself lives in gizmo.js (shared with plan mode). Site mode
// hands it the open lot's scenario + picked building and forwards the map's
// pointer events; everything it draws is appended by drawMap.
function siteGizmoTarget() {
  const sc = S.scenarios?.scenarios?.[S.selected];
  if (S.mode !== "site" || !S.site || !editable(sc) || S.bsel == null) return null;
  return { sc, bi: S.bsel,
    onChange: () => { mapLL(sc); drawMap(); if (S.show.iso) drawIso(); },
    onEnd: () => { map.getCanvas().style.cursor = "grab"; renderSelected(); renderR11Editor(); drawMap(); } };
}
// (while the building editor is open the gumball is its own: editor.js)
function syncSiteGizmo() { if (S.mode === "site" && !S.edit) GIZMO.setTarget(siteGizmoTarget()); }

map.on("mousedown", (e) => {
  if (S.show.iso || !GIZMO.mousedown(e)) return;
  map.getCanvas().style.cursor = "grabbing";
  hideTip();
  drawMap();                                // handle lights up, the fabric stops picking
});
map.on("mousemove", (e) => { GIZMO.mousemove(e); });
map.on("mouseup", () => GIZMO.end());
map.getCanvas().addEventListener("mouseleave", () => GIZMO.end());

// hovered building: lighten its faces a touch (the selected one keeps its
// true colours and wears the gizmo box instead)
function massingTint(face) {
  return face.bi != null && face.bi === S.hoverBi && face.bi !== S.bsel
    ? face.color.map((c) => Math.min(255, Math.round(c * 1.12 + 10))) : face.color;
}

// ---- tooltip: a small card that follows the pointer (the native title
// tooltip is delayed, unstyled and vanishes on any movement)
function showTip(x, y, html) {
  let el = document.getElementById("mapTip");
  if (!el) {
    el = document.createElement("div");
    el.id = "mapTip"; el.className = "mapTip";
    document.getElementById("map").appendChild(el);
  }
  el.innerHTML = html; el.hidden = false;
  const box = document.getElementById("map").getBoundingClientRect();
  const left = Math.min(x + 14, box.width - el.offsetWidth - 8);
  const top = Math.min(y + 16, box.height - el.offsetHeight - 8);
  el.style.transform = `translate(${Math.max(0, left)}px, ${Math.max(0, top)}px)`;
}
function hideTip() {
  const el = document.getElementById("mapTip");
  if (el) el.hidden = true;
}

// ---- deck-level hover: cursor, tooltip and highlight from the topmost picked
// object. deck reports "nothing" for a moment whenever the pointer crosses a
// seam between faces or a layer is rebuilt, so a miss only takes effect after
// a short grace period — otherwise cursor and highlight flicker.
let hoverClearT = null;
function onDeckHover(info) {
  if (GIZMO.isDragging()) return;
  const h = resolveHover(info);
  clearTimeout(hoverClearT);
  if (h) applyHover(h);
  else hoverClearT = setTimeout(() => applyHover({}), 180);
}

function resolveHover(info) {
  const id = (info.layer && info.layer.id) || "", obj = info.object;
  if (!obj) return null;
  const at = { x: info.x, y: info.y };
  if (id === "all-fabric") return obj.b ? { ...at, cursor: "", tip: hesc(FABRIC.describe(obj.b)) } : null;
  if (id === "all-trees" || id === "near-trees") return { ...at, cursor: "", tip: hesc(TREES.describe(obj)) };
  if (id === "gizmo-handles") return { ...at, cursor: "grab", handle: obj.key, tip: GIZMO.tip(obj) };
  if (S.mode === "site") {
    if ((id === "massing-faces" || id === "massing-plan") && obj.bi != null) {
      const tip = buildingTip(obj.bi);
      return tip ? { ...at, cursor: "pointer", bi: obj.bi, tip } : null;
    }
    if (id === "ctx-fabric") {
      return obj.b ? { ...at, cursor: "", tip: hesc(FABRIC.describe(obj.b)) } : null;
    }
    return null;
  }
  if (S.mode === "planner" && window.PLAN && id.startsWith("plan2-")) {
    const r = PLAN.hoverInfo(obj, id);
    return r ? { ...at, ...r } : null;
  }
  return null;
}

// a building of the open site's massing under the pointer (the map and the drawing say the same)
function buildingTip(bi) {
  const sc = S.scenarios?.scenarios?.[S.selected];
  const pl = placedOf(sc) && placedOf(sc)[bi];
  if (!pl) return null;
  return `<b>${hesc(pl.name)}</b> · ${pl.storeys} st · ${CORE.R(pl.top, 1)} m · ${CORE.R(pl.rect.w, 1)} × ${CORE.R(pl.rect.d, 1)} m` +
    (S.bsel === bi ? '<br><span class="dim">double-click to edit</span>' : '<br><span class="dim">click to adjust · double-click to edit</span>');
}

function applyHover(h) {
  S.hoverCursor = h.cursor || "";
  map.getCanvas().style.cursor = S.hoverCursor;
  if (h.tip) showTip(h.x, h.y, h.tip); else hideTip();
  const g = GIZMO.setHover(h.handle ? { object: { key: h.handle }, layer: { id: "gizmo-handles" } } : null);
  const bi = h.bi == null ? null : h.bi, pk = h.planKey || null;
  const changed = bi !== S.hoverBi || pk !== S.hoverPlanKey || g.changed;
  S.hoverBi = bi; S.hoverPlanKey = pk;
  if (changed) drawMap();
}

// click inside the open site: pick the building under the pointer; a click on
// empty lot area drops the selection; a click on a gizmo handle (a drag that
// did not move) changes nothing
function pickBuilding(point) {
  if (S.bsel != null && overlay.pickObject({ x: point.x, y: point.y, radius: 8, layerIds: ["gizmo-handles"] })) return;
  const info = overlay.pickObject({ x: point.x, y: point.y, radius: 4,
    layerIds: ["massing-faces", "massing-plan"] });
  selectBuilding(info && info.object && info.object.bi != null ? info.object.bi : null);
}
// the building in hand (it wears the gumball) — from a click on the map or on
// the isometric drawing; null lets it go
function selectBuilding(bi) {
  const sc = S.scenarios?.scenarios?.[S.selected];
  if (!sc) return;
  if (!editable(sc)) {
    flashHint('<span class="dim">This district’s engine has no movable buildings — use the Adjust panel.</span>');
    return;
  }
  if (bi === S.bsel) return;
  S.bsel = bi;
  syncSiteGizmo();
  renderR11Editor(); drawMap();
  if (S.show.iso) drawIso();
}

function complianceFlag(c) {
  if (!c || !c.results) return null;
  const st = Object.values(c.results).map((r) => r.status);
  if (st.includes("exceeds")) return ["bad", "exceeds a limit"];
  if (st.includes("requires_conditional")) return ["cond", "conditional path"];
  if (st.every((x) => x === "complies_outright")) return ["ok", "outright ✓"];
  return null;
}

function renderScenarioCards() {
  const row = document.getElementById("scenarios");
  row.innerHTML = "";
  S.scenarios.scenarios.forEach((sc, i) => {
    const fam = sc.c2c || sc.det;
    const flag = fam
      ? (fam.fails ? ["bad", fam.fails + " clause FAIL"]
        : fam.dataNeeded ? ["cond", fam.dataNeeded + " Data needed"]
        : ["ok", "all measured clauses ✓"])
      : sc.r11
      ? (sc.r11.err ? null
        : sc.r11.fails ? ["bad", sc.r11.fails + " clause FAIL"] : ["ok", "all clauses ✓ (deterministic)"])
      : complianceFlag(sc.compliance);
    // FSR trim loop failed to converge (MASSING_FORENSICS_2026-07-10.md F2) — must
    // never look like a normal, successfully-trimmed scenario.
    const infeasible = sc.stats.fsr_infeasible;
    const d = document.createElement("div");
    d.className = "scn" + (i === S.selected ? " on" : "") + (infeasible ? " infeasible" : "");
    d.innerHTML = `
      <div class="nm">${sc.label}</div>
      <div class="tg">${sc.tagline}</div>
      <div class="kpi"><span>FSR <b>${sc.stats.fsr_achieved}</b></span>
        <span><b>${sc.stats.height_m}</b> m</span>
        ${sc.stats.units_est ? `<span><b>~${sc.stats.units_est}</b> units</span>` : ""}
        ${sc.stats.jobs_est ? `<span><b>~${sc.stats.jobs_est}</b> jobs</span>` : ""}</div>
      ${infeasible ? `<div class="flag bad" title="${(sc.stats.infeasible_reason || "").replace(/"/g, "'")}">
        ⚠ FSR target not reached — exceeds cap</div>` : ""}
      ${flag ? `<div class="flag ${flag[0]}">${flag[1]}</div>` : ""}
      ${sc.exploratory ? `<div class="flag cond" title="${(sc.basis || "").replace(/"/g, "'")}">exploratory · unreviewed</div>` : ""}`;
    d.onclick = () => { S.selected = i; renderScenarioCards(); renderSelected(); };
    row.appendChild(d);
  });
}

function renderSelected() {
  const sc = S.scenarios?.scenarios?.[S.selected];
  // a plan lot under inspection draws whatever the panel has selected
  if (S.mode === "planner" && window.PLAN) PLAN.adoptScenario(sc || null);
  if (!sc) {
    document.getElementById("resultSec").hidden = true;
    if (typeof renderR11Editor === "function") renderR11Editor();
    return;
  }
  document.getElementById("resultSec").hidden = false;
  if (sc.c2c) {
    document.getElementById("stack").innerHTML = sc.c2c.build.vols.map((volume) => {
      const color = volume.use === "non-dwelling-only" ? [205, 181, 137] : [151, 177, 211];
      const label = volume.use === "non-dwelling-only" ? "non-dwelling" : "dwelling";
      return `<div class="fl" style="background:rgb(${color.join(",")});height:${14 + volume.top - volume.bottom}px">
        ${label} · storeys ${volume.k0}–${volume.k1} · ${volume.w} × ${volume.d} m</div>`;
    }).join("");
  } else if (sc.det) {
    document.getElementById("stack").innerHTML = sc.det.stack.map((part) =>
      `<div class="fl" style="background:rgb(${part.color.join(",")});height:${14 + part.height}px">${hesc(part.label)}</div>`).join("");
  } else if (sc.r11) {
    // building list with placed dimensions instead of the use-stack
    const res = sc.r11.res;
    document.getElementById("stack").innerHTML = res.placed.map((pl, i) => {
      const col = sc.volumes[i] ? sc.volumes[i].color : [200, 200, 200];
      return `<div class="fl" style="background:rgb(${col.join(",")});height:${14 + pl.top}px">
        ${pl.name} · ${(Math.round(pl.rect.w * 10) / 10)} × ${pl.rect.d} m · ${pl.storeys} st · ${pl.roofName}</div>`;
    }).join("");
  } else {
    const byUse = {};
    sc.volumes.forEach((v) => {
      byUse[v.use] = byUse[v.use] || { color: v.color, hmax: 0 };
      byUse[v.use].hmax = Math.max(byUse[v.use].hmax, v.height);
    });
    document.getElementById("stack").innerHTML = Object.entries(byUse).map(([use, u]) =>
      `<div class="fl" style="background:rgb(${u.color.join(",")});height:${14 + u.hmax}px">
         ${use} · up to ${u.hmax} m</div>`).join("");
  }
  const st = sc.stats;
  const wu = sc.r11 && sc.r11.res.scen.front ? sc.r11.res.scen.front.w_u : null;
  const deterministic = !!(sc.r11 || sc.c2c || sc.det);
  document.getElementById("stats").innerHTML = `
    <div>GFA <b>${st.gfa_m2.toLocaleString()} m²</b></div>
    <div>FSR <b>${st.fsr_achieved}</b>${st.fsr_trimmed ? " (trimmed)" : ""}</div>
    <div>Height <b>${st.height_m} m</b></div>
    <div>Coverage <b>${Math.round(st.coverage_used * 100)}%</b></div>
    ${st.units_est != null ? `<div>Units <b>${deterministic ? "" : "~"}${st.units_est}</b></div>` : ""}
    ${wu != null ? `<div>Unit width <b>${wu} m</b> <span class="dim">(effective)</span></div>` : ""}
    ${st.jobs_est != null ? `<div>Jobs <b>~${st.jobs_est}</b></div>` : ""}
    ${st.fsr_infeasible ? `<div class="warn-banner" style="grid-column:1/-1">⚠ ${st.infeasible_reason}</div>` : ""}`;
  if (typeof renderR11Editor === "function") renderR11Editor();
  const chips = document.getElementById("compliance");
  chips.innerHTML = "";
  const familyRows = (sc.c2c || sc.det)?.rows;
  if (sc.existing) {
    chips.innerHTML = `<span class="chip cond">EXISTING BUILDING — an estimate of what stands on the lot, not a rule massing; no clause checks</span>`;
  } else if (familyRows && familyRows.length) {
    const status = { pass: "PASS", fail: "FAIL", "data-needed": "Data needed", na: "N/A" };
    const st = S.r11 && S.r11.status, district = (S.site && S.site.district) || "";
    chips.innerHTML = (st && st.level !== "reviewed"
      ? `<div class="r11rowsHead">Clause checks — ${st.source ? `${hesc(st.source)} checks for ${hesc(district)}` : `deterministic verdicts from the ${hesc(district)} core`} · <b>${hesc(st.label)}</b>, not a verified result</div>`
      : `<div class="r11rowsHead">Clause checks — deterministic verdicts from the reviewed ${hesc(district || "C-2C")} core</div>`)
      + familyRows.map((row) => `<div class="r11crow ${row.status === "fail" ? "fail" : row.status === "data-needed" ? "need" : row.status === "na" ? "na" : ""}"${clauseRowAttrs(row.clause)}>
        <span class="r11cl">${row.clause ? r11ClauseCitation(row.clause) : "—"}</span><span class="r11nm">${hesc(row.name)}</span>
        <span class="r11bd">${status[row.status] || hesc(row.status)}</span>
        <div class="r11ms">${linkifyR11Clauses(row.measured)}</div><div class="c2cbranch">${linkifyR11Clauses(row.branch)}</div></div>`).join("");
  } else if (sc.r11 && sc.r11.rows && sc.r11.rows.length) {
    const rowVerdict = (row) => row.na ? ["na", "N/A"]
      : row.relaxed ? ["need", "Needs relaxation"]                 // r11.js markRelaxed
      : row.status === "data_needed" || row.dep ? ["need", "Data needed"]
      : row.pass ? ["", "PASS"] : ["fail", "FAIL"];
    chips.innerHTML = `<div class="r11rowsHead">Clause checks — deterministic verdicts,
      measured from placed geometry${sc.relaxation ? ` · <b>assumes the Director's relaxation of
      ${sc.relaxation.map((x) => r11ClauseCitation(x.clause)).join(", ")}</b> (${hesc(sc.relaxation[0].label || "")}) — advisory, not an entitlement` : ""}</div>` +
      sc.r11.rows.map((r) => `<div class="r11crow ${rowVerdict(r)[0]}"${clauseRowAttrs(r.cl)}>
        <span class="r11cl">${r11ClauseCitation(r.cl)}</span><span class="r11nm">${linkifyR11Clauses(r.name)}</span>
        <span class="r11bd">${rowVerdict(r)[1]}</span>
        <div class="r11ms">${linkifyR11Clauses(r.measured)}</div></div>`).join("");
  } else if (sc.compliance?.results) {
    for (const [param, r] of Object.entries(sc.compliance.results)) {
      const cls = r.status === "complies_outright" ? "ok"
        : r.status === "requires_conditional" ? "cond"
        : r.status === "exceeds" ? "bad" : "cond";
      const label = { complies_outright: "outright ✓", requires_conditional: "conditional",
                      exceeds: "exceeds", unknown: "?" }[r.status] || r.status;
      const chip = document.createElement("span");
      chip.className = `chip ${cls}`;
      chip.textContent = `${param}: ${label}`;
      chip.title = (r.provisions || []).filter(Boolean).join(", ") +
        (r.conditions?.length ? " — " + r.conditions.join(" · ") : "");
      chips.appendChild(chip);
    }
  } else if (S.site && !S.detEngine) {
    // WIP = no reviewed rulepack for this district, regardless of how good the
    // parameter table is — reviewed means Xun signed off on the scenario logic
    chips.innerHTML = `<span class="chip cond">UNDER DEVELOPMENT — district not yet reviewed; basic volume only</span>`;
  }
  drawMap();
  if (S.show.iso) drawIso();
  updateIsoHeader();
}

// ------------------------------------------------------------------ shadow
// Equinox (solar declination ≈ 0°) sun for Vancouver lat 49.26 — matching the
// Solar Access Guidelines test window (Sept 22 equinox, 10:00–16:00, no
// net-new shadow on protected open spaces). Solar-time approximation.
const SUN_LAT = 49.26 * Math.PI / 180;

function sunVector(solarHour) {
  const H = (solarHour - 12) * 15 * Math.PI / 180;        // hour angle
  const alt = Math.asin(Math.cos(SUN_LAT) * Math.cos(H)); // declination = 0
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(SUN_LAT)); // from south, +west
  // metric frame: x = east, y = north, z = up; vector points TO the sun
  return [-Math.cos(alt) * Math.sin(az), -Math.cos(alt) * Math.cos(az), Math.sin(alt)];
}

function projectShadow(facesMetric, sun) {
  const [sx, sy, sz] = sun;
  if (sz <= 0.02) return [];
  const out = [];
  for (const f of facesMetric) {
    let hasHeight = false;
    const ring = f.ring.map(([x, y, z]) => {
      if (z > 0.1) hasHeight = true;
      return [x - z * sx / sz, y - z * sy / sz];
    });
    if (hasHeight) out.push({ ring });
  }
  return out;
}

function shadowFlat(light) {
  if (!(S.show.shadow || light) || !S.scenarios) return [];
  const sun = light || sunVector(S.shadowHour);
  const sc = S.scenarios.scenarios[S.selected];
  const src = [...(sc ? sc.faces : []), ...(S.show.context ? S.ctxFaces : [])];
  return projectShadow(src, sun);
}

// One flat shadow. Every face (walls, roofs, windows, doors — hundreds per
// rulepack building) projects to its own ground polygon and they overlap
// heavily; alpha-blending each one used to stack into a stepped, "graded"
// shadow wherever polygons piled up. Here the layer blends with the MIN
// operation instead: each pixel under a shadow becomes min(ground, SHADOW_TONE)
// per channel, which is the same whether one polygon or fifty cover it — the
// union of the faces as one flat tone, with no depth tricks (coplanar depth
// writes z-fight and hid things). The layer is drawn before every other deck
// layer (and under them in the map's stack via beforeId), writing no depth, so
// buildings, envelopes and labels always paint over it.
const SHADOW_TONE = [206, 210, 220, 255];

function shadowLayers(iso, beforeId, light, tone) {
  const flat = shadowFlat(light);
  if (!flat.length) return [];
  const data = flat.map((s) => ({
    ring: iso ? s.ring.map(([x, y]) => center0([x, y, 0.06]))
              : s.ring.map(([x, y]) => { const [lng, lat] = m2ll([x, y]); return [lng, lat, 0.06]; }),
  }));
  return [new deck.SolidPolygonLayer({
    id: "shadow" + (iso ? "-iso" : ""), data,
    getPolygon: (d) => d.ring, getFillColor: tone || SHADOW_TONE,
    material: false, filled: true,
    ...(iso ? { coordinateSystem: deck.COORDINATE_SYSTEM.CARTESIAN } : (beforeId ? { beforeId } : {})),
    parameters: {
      depthWriteEnabled: false, depthCompare: "less-equal",
      blend: true, blendColorOperation: "min", blendColorSrcFactor: "one", blendColorDstFactor: "one",
      blendAlphaOperation: "add", blendAlphaSrcFactor: "zero", blendAlphaDstFactor: "one",
    },
    updateTriggers: { getPolygon: [S.shadowHour, S.selected, S.show.context, S.fabricKey, light ? light.join() : ""] },
  })];
}

// ---------------------------------------------------------- map-mode layers
function drawMap() {
  const closeBtn = document.getElementById("tgCloseSite");
  if (closeBtn) closeBtn.hidden = !(S.site && S.mode === "site");
  if (S.mode === "planner") {
    const lot = inspectedLotLayers();
    overlay.setProps({ layers: [...toaLayers(), ...lot.under, ...plannerLayers(), ...lot.over,
      ...allFabricLayers(window.PLAN ? PLAN.fabricMask() : null), ...treeLayers()] });
    // the plan's isometric drawing follows whatever the plan just changed
    // (an op, a model, the baseline switch, a picked or inspected lot)
    if (S.show.iso) scheduleLabelRefresh(true, true);
    return;
  }
  // the shadow goes first, and under whichever deck layer already sits lowest
  // in the map's stack (interleaved layers keep their insertion order, so a
  // shadow toggled on later would otherwise land on top)
  const DECK_IDS = ["parcel", "merge-components", "det-buildable-region", "massing-plan", "massing-faces", "floor-lines",
    "map-label-0", "map-label-ticks", "det-height-envelope", "envelope",
    "all-fabric-depth", "all-fabric", "all-fabric-edges", "ctx-fabric-depth", "ctx-fabric", "ctx-fabric-edges"];
  const underId = DECK_IDS.find((id) => map.getLayer(id));
  const layers = [...shadowLayers(false, underId), ...toaLayers()];
  // the surroundings are translucent volumes, drawn after the site's own
  // layers so they blend over them (and never hide the massing)
  const surroundings = [];
  if (FABRIC.allOn()) {
    // the whole-area layer replaces the site's own surroundings on the map
    // (S.ctxFaces still feed the shadow pass and the isometric view)
    const rings = S.site ? [S.site.parcel.coords, ...(S.site.merge?.component_coords || [])] : [];
    surroundings.push(...allFabricLayers(rings.length ? { key: JSON.stringify(S.site.click), rings } : null));
  } else if (S.show.context && S.fabric) {
    // every other lot as it stands (fabric.js): real outlines, 2009 LiDAR
    // heights, simple roofs. Tooltips come from onDeckHover; the layer only
    // needs to stay pickable — except during a gizmo drag, when hover picking
    // over thousands of faces would only cost frames.
    const dragging = GIZMO.isDragging();
    surroundings.push(...FABRIC.layers({ id: "ctx-fabric", faces: S.fabric.facesLL, edges: S.fabric.edgesLL,
      plan2D: S.show.plan, hover: dragging ? null : () => {}, trig: [S.fabricKey], alpha: FABRIC.CONTEXT_ALPHA }));
  }
  if (S.site) {
    layers.push(new deck.PolygonLayer({
      id: "parcel", data: [{ p: S.site.parcel.coords }], getPolygon: (d) => d.p,
      filled: true, stroked: true, getFillColor: [29, 53, 87, 15],
      getLineColor: [29, 53, 87, 230], getLineWidth: 0.35, lineWidthUnits: "meters",
    }));
  }
  const mergeComponents = S.site?.merge?.component_coords || S.merge?.components || [];
  if (mergeComponents.length) {
    const components = mergeComponents.map((ring) => ({
      p: ring.map(([lng, lat]) => [lng, lat, 0.08]),
    }));
    layers.push(new deck.PathLayer({
      id: "merge-components", data: components, getPath: (d) => d.p,
      getColor: [29, 53, 87, 135], getWidth: 0.8, widthUnits: "pixels",
      getDashArray: [4, 3], dashJustified: true,
      extensions: [new deck.PathStyleExtension({ dash: true })],
      parameters: { depthWriteEnabled: false, depthCompare: "always" },
    }));
  }
  const sc = S.scenarios?.scenarios?.[S.selected];
  if (sc) {
    layers.push(...envelopeUnderLayers(sc));
    if (S.show.plan) {
      // true 2D roof plan: flatten every face to the ground — vertical walls
      // collapse to zero area and vanish (XY earcut), horizontal roof/floor
      // planes survive as the building footprint silhouette
      // faces carry bi: hovering lightens the whole building, a click picks it
      layers.push(new deck.SolidPolygonLayer({
        id: "massing-plan", data: sc.faces_ll,
        getPolygon: (d) => d.ring.map(([x, y]) => [x, y, 0.05]),
        filled: true, material: false,
        getFillColor: (d) => [...massingTint(d), 255],
        pickable: editable(sc),
        updateTriggers: { getPolygon: [S.selected], getFillColor: [S.selected, S.hoverBi, S.bsel] },
      }));
    } else {
      layers.push(new deck.SolidPolygonLayer({
        id: "massing-faces", data: sc.faces_ll, getPolygon: (d) => d.ring,
        filled: true, material: false, _full3d: true,
        getFillColor: (d) => [...massingTint(d), 255],
        pickable: editable(sc),
        updateTriggers: { getPolygon: [S.selected], getFillColor: [S.selected, S.hoverBi, S.bsel] },
      }));
      layers.push(new deck.PathLayer({
        id: "floor-lines", data: sc.lines_ll, getPath: (d) => d.path,
        getColor: (d) => [...d.color, 210], getWidth: 0.12, widthUnits: "meters",
        updateTriggers: { getPath: [S.selected] },
      }));
    }
    if (S.show.dims) {
      layers.push(...dimLayers(visibleDimensions(sc.dimensions), false));
    }
    syncSiteGizmo();                       // follows S.bsel / S.selected wherever they changed
    layers.push(...GIZMO.layers(S.show.plan));
    layers.push(...envelopeOverLayers(sc));
  }
  layers.push(...surroundings, ...treeLayers());
  overlay.setProps({ layers });
}

// ---- public trees (trees.js): the nearby set around the open site or the
// study area, or the citywide tiles; silhouettes, so only from an oblique view
function treePlace() {
  if (S.mode === "planner") return window.PLAN ? PLAN.extent() : null;
  if (!S.site) return null;
  return { lng: S.site.click.lng, lat: S.site.click.lat, radius: 200, key: "site|" + S.site.click.lng + "," + S.site.click.lat };
}
async function loadTrees() {
  const place = treePlace();
  if (!place || !window.TREES) return;
  try {
    await TREES.ensureNearby(place, () => { drawMap(); if (S.show.iso) drawIso(); });
  } catch (err) { flashHint("public trees unavailable: " + hesc(err.message)); }
}
function treeLayers() {
  if (!window.TREES || !TREES.visibleOnMap(map, S.show.plan)) return [];
  const hover = GIZMO.isDragging() ? null : () => {}, at = (t) => [t.lng, t.lat, 0];
  // the map's scale at its centre (CSS px per metre): the sprites are drawn at
  // the size the trees have on screen, so they stay sharp when zoomed out
  const ppm = Math.pow(2, map.getZoom()) * 512 / (40075016.686 * Math.cos(map.getCenter().lat * Math.PI / 180));
  if (TREES.allOn()) return TREES.layer({ id: "all-trees", trees: TREES.allTrees(), at, hover, trig: [TREES.allRev()], style: "map", ppm });
  if (!S.show.trees) return [];
  const place = treePlace();
  if (!place || TREES.nearbyKey() !== place.key) { if (place) loadTrees(); return []; }
  return TREES.layer({ id: "near-trees", trees: TREES.nearby(), at, hover, trig: [place.key], style: "map", ppm });
}
let _treesShown = null;
map.on("moveend", () => {
  // a pitch change can bring the silhouettes in or out
  if (!window.TREES || !(S.show.trees || TREES.allOn())) return;
  const vis = TREES.visibleOnMap(map, S.show.plan);
  if (vis !== _treesShown) { _treesShown = vis; drawMap(); }
});

// ---- the whole-area existing-buildings layer (top bar button), in either
// mode: every loaded tile minus the buildings on lots the mode draws itself
function allFabricLayers(mask) {
  if (!FABRIC.allOn()) return [];
  const { key, faces, edges } = FABRIC.allGeometry(mask);
  const dragging = GIZMO.isDragging();
  return FABRIC.layers({ id: "all-fabric", faces, edges, plan2D: S.show.plan,
    hover: dragging ? null : () => {}, trig: [key], alpha: FABRIC.CONTEXT_ALPHA });
}
// the feature menus: each lit while anything in it is on; the citywide rows
// say when the view is too far out or tiles are still loading
function syncFeatureMenus() {
  const near = document.getElementById("nearMenu"), city = document.getElementById("cityMenu");
  if (near) near.classList.toggle("on", !!(S.show.context || S.show.trees));
  const fb = FABRIC.allState(), tr = window.TREES ? TREES.allState() : { on: false };
  if (city) city.classList.toggle("on", !!(fb.on || tr.on));
  const say = (id, st, idle) => {
    const el = document.getElementById(id);
    if (el) el.textContent = !st.on ? idle : st.tooFar ? "zoom in" : st.loading ? `loading ${st.loading}` : `${st.tiles} tiles`;
  };
  say("allBuildingsState", fb, "2015 outlines · 2009 LiDAR");
  say("allTreesState", tr, "public trees · open data");
}
document.getElementById("tgAllExisting").onchange = (e) => {
  FABRIC.setAll(e.target.checked);
  syncFeatureMenus();
  FABRIC.refreshAll(map, () => { syncFeatureMenus(); drawMap(); });
  drawMap();
};
document.getElementById("tgAllTrees").onchange = (e) => {
  TREES.setAll(e.target.checked);
  syncFeatureMenus();
  TREES.refreshAll(map, () => { syncFeatureMenus(); drawMap(); });
  drawMap();
};
map.on("moveend", () => {
  if (FABRIC.allOn()) FABRIC.refreshAll(map, () => { syncFeatureMenus(); drawMap(); });
  if (window.TREES && TREES.allOn()) TREES.refreshAll(map, () => { syncFeatureMenus(); drawMap(); });
});
document.addEventListener("click", (ev) => {
  for (const m of document.querySelectorAll("details.protoMenu"))
    if (m.open && !m.contains(ev.target)) m.open = false;
});

// ---- the selected scenario's envelope, in two parts around the massing: the
// buildable region (a ground fill, drawn under the building) and the height
// bands or estimate box (wireframes, drawn over it). Site mode draws them for
// the open site; plan mode for the lot under inspection, so the lot reads the
// way it does in parcel mode while the plan keeps drawing its model.
function deterministicEnvelopeOf(sc) {
  return S.show.envelope && sc.det_geometry && sc.det_region_ll?.length > 2;
}
// the envelope around the selected massing: its own, or — while the lot's
// existing building is shown — the envelope of the pathway it stands in for
// (a WIP lot keeps the estimate envelope, envelopeOverLayers)
function envelopeSourceOf(sc) {
  if (!sc || !sc.existing || !S.r11 || !S.r11.classified) return sc;
  const pw = S.r11.pathways.find((p) => p.id === S.r11path && p.scenIdx.length)
    || S.r11.pathways.find((p) => MODELS.usable(S.r11, p).length);
  const idx = pw ? (MODELS.usable(S.r11, pw)[0] ?? pw.scenIdx[0]) : null;
  return idx != null && S.scenarios.scenarios[idx] ? S.scenarios.scenarios[idx] : sc;
}
function envelopeUnderLayers(sc) {
  sc = envelopeSourceOf(sc);
  if (!deterministicEnvelopeOf(sc)) return [];
  return [new deck.PolygonLayer({
    id: "det-buildable-region", data: [{ p: sc.det_region_ll }], getPolygon: (d) => d.p,
    filled: true, stroked: true, getFillColor: [44, 78, 158, 30],
    getLineColor: [44, 78, 158, 135], getLineWidth: 0.18, lineWidthUnits: "meters",
    material: false, parameters: { depthWriteEnabled: false },
    updateTriggers: { getPolygon: [S.selected] },
  })];
}
function envelopeOverLayers(sc) {
  sc = envelopeSourceOf(sc);
  if (deterministicEnvelopeOf(sc) && sc.det_envelopes_ll?.length) {
    return [new deck.PolygonLayer({
      id: "det-height-envelope", data: sc.det_envelopes_ll, getPolygon: (d) => d.ring,
      extruded: !S.show.plan, getElevation: (d) => d.height,
      filled: false, wireframe: !S.show.plan, stroked: S.show.plan,
      getLineColor: (d) => [...d.color, 155],
      ...(S.show.plan ? { getLineWidth: 0.25, lineWidthUnits: "meters" } : {}),
      updateTriggers: { getPolygon: [S.selected], getElevation: [S.selected] },
    })];
  }
  // The estimate envelope is built in the server heuristic frame. It remains
  // valid only for estimate-only districts; deterministic adapters provide
  // their own buildScenario-frame region and height layers above. A WIP lot
  // keeps it around its existing building too.
  if (S.show.envelope && !sc.c2c && !(S.r11 && S.r11.classified) && S.scenarios?.envelope) {
    return [new deck.PolygonLayer({
      id: "envelope", data: [{ p: S.scenarios.envelope.polygon }], getPolygon: (d) => d.p,
      extruded: !S.show.plan, getElevation: S.scenarios.envelope.height_m,
      filled: false, wireframe: !S.show.plan,
      ...(S.show.plan ? { stroked: true, getLineWidth: 0.25, lineWidthUnits: "meters" } : {}),
      getLineColor: [29, 78, 216, 150],
    })];
  }
  return [];
}
// plan mode: the inspected lot's envelope and dimensions, around the plan's
// own drawing of the lot (its model comes from the same scenario)
function inspectedLotLayers() {
  const sc = S.scenarios?.scenarios?.[S.selected];
  if (!sc || !S.site || !window.PLAN || !PLAN.inspected()) return { under: [], over: [] };
  // the plan draws the lot's model only for what adoptScenario takes; on a
  // lot it leaves pending (a WIP basic volume) nothing stands once the
  // envelope is off, so its height post goes too
  const drawn = sc.r11 || sc.c2c || sc.det || sc.atlas || sc.existing;
  const post = (d) => Math.abs((d.path[d.path.length - 1][2] || 0) - (d.path[0][2] || 0)) > 0.5;
  const dims = visibleDimensions(sc.dimensions).filter((d) => drawn || S.show.envelope || !post(d));
  const over = S.show.dims ? dimLayers(dims, false) : [];
  return { under: envelopeUnderLayers(sc), over: [...over, ...envelopeOverLayers(sc)] };
}

// ---- dimension labels: decals lying on the faces they measure (labels.js),
// at a fixed size in metres. Their reading direction follows the camera, so
// a map move or an orbit redraws them when it would change
// (scheduleLabelRefresh compares the placement signature first).
const LABEL_MIN_ZOOM = 17.2;
const _lblSig = { map: "", iso: "" };
let _lblRaf = null;
// The orbit camera as the view state has it now. Deck's own viewports exist
// only once it has started and drawn a frame — asking it earlier (a redraw
// landing while the deck was still starting: the streets or the trees
// arriving) threw "deck.gl: assertion failed" — and they follow the view
// state a frame behind; the view builds the same viewport directly.
function isoViewport() {
  const canvas = document.getElementById("isoCanvas");
  if (!S.isoView || !canvas) return null;
  return isoOrbitView(S.isoView.zoom).makeViewport({ width: Math.max(1, canvas.clientWidth),
    height: Math.max(1, canvas.clientHeight), viewState: S.isoView });
}
function labelCamera(iso) {
  if (iso) {
    const vp = isoViewport();
    return vp ? LABELS.viewportCamera(vp) : LABELS.mapCamera(45, 54.7);
  }
  return S.show.plan ? LABELS.mapCamera(0, 0) : LABELS.mapCamera(map.getBearing(), map.getPitch());
}
function labelOpts(dims, iso) {
  return { dims, cam: labelCamera(iso), toCoord: iso ? center0 : m2ll,
    plan2D: !iso && S.show.plan, iso, prefix: iso ? "iso" : "map",
    ...(iso ? { tick: { color: [120, 120, 118, 170], depth: true } } : {}) };
}
function dimLayers(dims, iso) {
  if (!window.LABELS || !dims || !dims.length || (!iso && map.getZoom() < LABEL_MIN_ZOOM)) {
    _lblSig[iso ? "iso" : "map"] = "";
    return [];
  }
  const opts = labelOpts(dims, iso);
  _lblSig[iso ? "iso" : "map"] = LABELS.signature(opts);
  return LABELS.layers(opts);
}
// the dimensions the view currently shows (site mode; plan mode's inspected lot)
function currentDims() {
  const sc = S.scenarios?.scenarios?.[S.selected];
  if (!sc || !S.show.dims || !sc.dimensions) return [];
  if (S.mode === "planner" && !(window.PLAN && PLAN.inspected())) return [];
  return visibleDimensions(sc.dimensions);
}
let _isoTreesShown = null;
function scheduleLabelRefresh(iso, force) {
  if (_lblRaf) return;
  _lblRaf = requestAnimationFrame(() => {
    _lblRaf = null;
    if (force) { if (iso) drawIso(); else drawMap(); return; }
    const dims = currentDims(), key = iso ? "iso" : "map";
    if (!dims.length || !window.LABELS) return;
    const sig = (!iso && map.getZoom() < LABEL_MIN_ZOOM) ? "" : LABELS.signature(labelOpts(dims, iso));
    if (sig === _lblSig[key]) return;
    if (iso) drawIso(); else drawMap();
  });
}
map.on("move", () => { if (!S.show.iso) scheduleLabelRefresh(false); });
if (window.LABELS) LABELS.onReady(() => { drawMap(); if (S.show.iso) drawIso(); });   // Inter arrived: re-raster

// ---------------------------------------------------------------- iso mode
// the drawing's ground on white paper (axon.js): the surrounding blocks the
// faint grey they had before the paper went white (247 — a step darker read
// as too grey), without the old trace of the district colour (a pale yellow
// over R1 land); the roads and lanes cut out of it in white, a street
// textured by its dashed centre line; and the cast shadow. The open lot and a
// plan's lots stay white, so the grey sets them off.
const ISO_BLOCK = [247, 247, 247], ISO_ROAD = [255, 255, 255, 255], ISO_LANE = [255, 255, 255, 255];
const ISO_ROAD_MARK = [142, 142, 142, 200], ISO_SHADOW = [216, 216, 216, 255];
// a street's texture: the dashed centre line on its white ribbon (lanes stay plain)
function isoRoadMarks(streets, trigger) {
  return new deck.PathLayer({ id: "iso-road-marks", data: streets, coordinateSystem: deck.COORDINATE_SYSTEM.CARTESIAN, billboard: false,
    getPath: (d) => d.path.map((p) => [p[0], p[1], 0.011]), getColor: ISO_ROAD_MARK,
    getWidth: 0.3, widthUnits: "meters", widthMinPixels: 0.6, widthMaxPixels: 1.5,
    getDashArray: [11, 9], dashJustified: false, extensions: [new deck.PathStyleExtension({ dash: true })],
    parameters: { depthWriteEnabled: false }, updateTriggers: { getPath: [trigger] } });
}
let isoDeck = null;
let isoZoom = 3;
// The drawing's camera answers the pointer as the map does: a plain drag pans,
// the right button or Ctrl / ⌘ turns it. (deck's orbit default is the reverse
// and counts Shift as a turn; Shift-click is a selection here.) No
// double-click zoom: a double-click opens the building editor.
class IsoController extends deck.OrbitController {
  isFunctionKeyPressed(event) { const e = (event && event.srcEvent) || {}; return !!(e.ctrlKey || e.metaKey); }
}
const ISO_CONTROLLER = { type: IsoController, dragMode: "pan", doubleClickZoom: false };

// deck's orbit camera keeps its near and far planes at 0.1 and 1000 in a
// space it scales by 2^zoom / height, so zoomed out the depth buffer spans
// hundreds of kilometres: at zoom 1.7 on a 900 px canvas it resolved ~1.7 cm,
// coarser than the 3 cm a line sits off its face (axon.js LIFT), and the
// hidden edges behind a corner leaked out as short dark stubs that faded as
// the view zoomed in. The planes are fitted to the drawing instead,
// +-ISO_REACH_M about the target (the paper ground reaches 900 m), which keeps
// the depth resolution under a millimetre at every zoom; an orthographic near
// plane may sit behind the eye, so nothing in front of the target is clipped.
const ISO_REACH_M = 1500, ISO_FOVY = 50;   // deck's default fovy; its focal distance is 0.5 / tan(fovy / 2)
// (a large study area's paper reaches further than a site's: the planes follow it)
const isoReachM = () => Math.max(ISO_REACH_M, S.mode === "planner" ? planIsoGround() * 1.45 : 0);
// (the building editor's panel covers the canvas's left: its view is the part beside it,
// so the building sits in the middle of what can be seen and turns about itself)
const ISO_EDIT_INSET = 376;
function isoOrbitView(zoom) {
  const height = Math.max(1, isoDeck?.canvas?.clientHeight || document.getElementById("isoCanvas")?.clientHeight || innerHeight);
  const reach = isoReachM() * Math.pow(2, zoom) / height, focal = 0.5 / Math.tan(ISO_FOVY / 2 * Math.PI / 180);
  const width = isoDeck?.canvas?.clientWidth || document.getElementById("isoCanvas")?.clientWidth || innerWidth;
  const beside = S.edit && width > 900 ? { x: ISO_EDIT_INSET, width: width - ISO_EDIT_INSET } : {};   // (pixels: this deck reads no calc())
  return new deck.OrbitView({ orthographic: true, near: focal - reach, far: focal + reach, ...beside });
}

function featBBox(f) {
  if (f._bbox) return f._bbox;
  let x0 = 180, x1 = -180, y0 = 90, y1 = -90;
  const scan = (ring) => ring.forEach(([x, y]) => {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  });
  const polys = f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : [f.geometry.coordinates];
  polys.forEach((rings) => scan(rings[0]));
  f._bbox = [x0, y0, x1, y1];
  return f._bbox;
}

// (around the open site, ~650 x 650 m; a plan passes its own centre, reach and origin)
function isoFabric(at = S.site && S.site.click, [RX, RY] = [0.009, 0.006], center0 = ([x, y, z = 0]) => [x - S.c0[0], y - S.c0[1], z]) {
  // the district polygons as paper (they answer a click on the ground)
  if (!ZONING || !at) return [];
  const { lng, lat } = at;
  const out = [];
  for (const f of ZONING.features) {
    const [x0, y0, x1, y1] = featBBox(f);
    if (x1 < lng - RX || x0 > lng + RX || y1 < lat - RY || y0 > lat + RY) continue;
    const polys = f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : [f.geometry.coordinates];
    // (one neutral grey for every block: a trace of the category colour read as a pale yellow wash over R1 land)
    const tint = ISO_BLOCK;
    for (const rings of polys) {
      out.push({ ring: rings[0].map((pt) => { const m = ll2m(pt); return center0([m[0], m[1], -0.1]); }),
                 color: tint });
    }
  }
  return out;
}

function isoAccessFabric() {
  let pts = S.r11?.parcel?.pts, classes = S.r11?.parcel?.cached?.classes;
  if (!(pts?.length && classes?.length === pts.length) && S.r11?.edgeRoles) {
    pts = S.scenarios?.lot_ring_m || [];
    if (pts.length > 1 && Math.hypot(pts[0][0] - pts[pts.length - 1][0],
      pts[0][1] - pts[pts.length - 1][1]) < 0.01) pts = pts.slice(0, -1);
    classes = Array(pts.length).fill(null);
    const roles = S.r11.edgeRoles;
    if (roles.front < pts.length) classes[roles.front] = "front_street";
    if (S.r11.context?.edges?.rear?.lane_intervenes === true && roles.rear < pts.length)
      classes[roles.rear] = "rear_lane";
    const flank = S.r11.context?.exterior_side_edge;
    if (S.r11.context?.is_corner && roles[flank] < pts.length)
      classes[roles[flank]] = "side_flanking";
  }
  if (!(pts?.length && classes?.length === pts.length)) return [];
  const streetName = (S.site?.parcel?.address || "").replace(/^\s*\d+(?:-\d+)?\s+/, "");
  const bands = [];
  classes.forEach((klass, i) => {
    if (!["front_street", "side_flanking", "rear_lane"].includes(klass)) return;
    if (klass === "rear_lane" && S.r11?.parcel?.attrs?.has_rear_lane === false) return;
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy);
    if (!length) return;
    const tx = dx / length, ty = dy / length;
    const ox = ty, oy = -tx; // classified parcel rings are CCW: exterior is right
    const lane = klass === "rear_lane", width = lane ? 4 : 10, extend = lane ? 2 : 5;
    const p0 = [a[0] - tx * extend, a[1] - ty * extend];
    const p1 = [b[0] + tx * extend, b[1] + ty * extend];
    const z = 0.04;
    bands.push({
      ring: [p0, p1, [p1[0] + ox * width, p1[1] + oy * width],
        [p0[0] + ox * width, p0[1] + oy * width]].map(([x, y]) => center0([x, y, z])),
      mid: center0([(a[0] + b[0]) / 2 + ox * width / 2,
        (a[1] + b[1]) / 2 + oy * width / 2, z + 0.03]),
      kind: lane ? "lane" : "street", klass, length,
      label: klass === "front_street" ? (streetName || "STREET") : lane ? "LANE" : "STREET",
    });
  });
  for (const kind of ["street", "lane"]) {
    const same = bands.filter((band) => band.kind === kind);
    const labeled = (kind === "street" && same.find((band) => band.klass === "front_street"))
      || same.sort((a, b) => b.length - a.length)[0];
    same.forEach((band) => { if (band !== labeled) band.label = ""; });
  }
  return bands;
}

// what the isometric trees can run into (trees.js obstacles): the drawn
// massing and, when shown, the surroundings; rebuilt only when either changes
const NO_FACES = [];
let _isoObs = null;
function isoObstacles(subject, context) {
  if (_isoObs && _isoObs.subject === subject && _isoObs.context === context) return _isoObs.obs;
  const faces = [...subject.map((f) => ({ ring: f.ring, k: "s" + (f.bi == null ? 0 : f.bi) })),
    ...context.map((f) => ({ ring: f.ring, k: "c" + f.b }))];
  _isoObs = { subject, context, obs: TREES.obstacles(faces, (f) => f.k) };
  return _isoObs.obs;
}

// The isometric view is an architectural drawing (axon.js): paper ground, the
// lot stippled, the massing in flat greys stepped by one light with outlines
// and a material hatch, the surroundings as outlined white volumes, the
// public trees as line silhouettes, one shadow from the same light.
function drawIso() {
  if (S.edit && window.EDITOR) { EDITOR.draw(); return; }  // the building editor's page (editor.js)
  if (S.mode === "planner") { drawPlanIso(); return; }     // the study area's drawing (below)
  const sc = S.scenarios?.scenarios?.[S.selected];
  if (!sc) { isoUseKey(null); return; }                    // (no massing drawn: no key of its uses either)
  const AX = window.AXON;
  // the drawing's light follows the camera (high on the viewer's left); its
  // hatch opens up as the view zooms out
  // with the shadow toggle on, the equinox sun of the chosen hour lights the
  // drawing and casts its shadow (the map's solar test); otherwise the
  // drawing's own light, high on the viewer's left, and no cast shadow
  const cam = labelCamera(true), light = S.show.shadow ? sunVector(S.shadowHour) : AX.lightFor(cam), ppm = Math.pow(2, isoZoom);
  // (tint: the use-colour version — each face in its use's pale tone, the key in the title block)
  const drawing = AX.build(sc.faces, { light, ppm, tint: S.show.use });
  isoUseKey(sc.faces);
  const faces = drawing.fills.map((f) => ({ ring: f.ring.map(center0), color: f.color, bi: f.src.bi }));
  const outlines = drawing.lines.map((l) => ({ path: l.path.map(center0) }));
  // the profile (the edges where the surface turns away from the camera):
  // heavier, over a paper-coloured halo that stops any line of a building
  // behind just short of it, so the subject reads in front of its neighbours
  const profile = AX.silhouette(drawing.lines, cam.toCam).map((l) => ({ path: l.path.map(center0) }));
  const hatch = drawing.hatch.map((l) => ({ path: l.path.map(center0) }));
  const openings = drawing.fine.map((l) => ({ path: l.path.map(center0) }));     // (a designed building's windows and door: hairlines)
  const lines = sc.floor_lines.map((l) => ({ path: l.path.map(center0) }));
  const dims = visibleDimensions(sc.dimensions);
  const lotRing = S.scenarios.lot_ring_m.map((p) => center0([p[0], p[1], 0.02]));
  const lotLine = S.scenarios.lot_ring_m.map((p) => center0([p[0], p[1], 0.35]));
  const dots = AX.stipple(S.scenarios.lot_ring_m, 0.8).map(([x, y]) => ({ p: center0([x, y, 0.03]) }));
  const mergeComponents = S.site?.merge?.component_coords || S.merge?.components || [];
  const mergeLines = mergeComponents.map((ring) => ({ path: ring.map((point) => {
    const [x, y] = ll2m(point); return center0([x, y, 0.4]);
  }) }));
  // (no estimate envelope when the estimate refused the lot)
  const env = (S.scenarios.envelope?.ring_m || []).map((p) => center0([p[0], p[1], 0]));
  // (under the sun the surroundings take its light too; otherwise flat white)
  const ctxDrawing = S.show.context ? AX.build(S.ctxFaces, { context: true, light, shade: S.show.shadow }) : { fills: [], lines: [] };
  const ctx = ctxDrawing.fills.map((f) => ({ ring: f.ring.map(center0), color: f.color }));
  const ctxLines = ctxDrawing.lines.map((l) => ({ path: l.path.map(center0) }));
  const esc = envelopeSourceOf(sc);              // the existing building keeps the pathway's envelope
  const detRegion = esc.det_geometry?.region.map((p) => center0([p[0], p[1], 0.04])) || [];
  const detEnvelopes = esc.det_geometry?.envelopes.map((band) => ({ ...band,
    ring: band.ring.map((p) => center0([p[0], p[1], 0])) })) || [];
  const deterministicEnvelope = S.show.envelope && detRegion.length > 2;
  // ROUND: round joins (a miter spikes at a roof triangle's acute corner) and
  // widths in screen space (a path extruded in the ground plane has no width
  // when it runs straight up: vertical edges and the wall hatch vanished)
  const CART = { coordinateSystem: deck.COORDINATE_SYSTEM.CARTESIAN }, ROUND = { jointRounded: true, capRounded: true, billboard: true };
  const access = isoAccessFabric();
  const roads = S.streets && S.streets.key === streetsKey() ? S.streets.data : null;
  const trees = window.TREES && S.show.trees && TREES.visibleInIso(S.isoView) ? TREES.nearby() : [];
  _isoTreesShown = !!(window.TREES && S.show.trees && TREES.visibleInIso(S.isoView));
  // a tree whose crown reaches a building is cleared of it in depth, so it is never cut by the wall
  const standing = trees.length ? TREES.stand(cam, trees, isoObstacles(sc.faces, S.show.context ? S.ctxFaces : NO_FACES)) : null;

  const layers = [
    new deck.PolygonLayer({ id: "iso-ground", data: [{}], ...CART, pickable: true,
      getPolygon: () => [[-900, -900, -0.35], [900, -900, -0.35], [900, 900, -0.35], [-900, 900, -0.35]],
      getFillColor: [...AX.PAPER, 255], material: false, stroked: false }),
    new deck.PolygonLayer({ id: "iso-fabric", data: isoFabric(), ...CART, pickable: true,
      getPolygon: (d) => d.ring, getFillColor: (d) => [...d.color, 255],
      material: false, stroked: true, getLineColor: [...ISO_BLOCK, 255],
      getLineWidth: 1, lineWidthUnits: "pixels",
      updateTriggers: { getPolygon: [S.site?.click?.lng, S.site?.click?.lat] } }),
    // the parcel lines, the roads and lanes as ribbons of a nominal width by
    // street class (streets.py); the access bands only until the roads arrive
    ...(roads ? [
      new deck.PathLayer({ id: "iso-parcels", data: roads.parcels.map((r) => ({ path: [...r, r[0]].map((p) => center0([p[0], p[1], 0.005])) })), ...CART, ...ROUND, billboard: false,
        getPath: (d) => d.path, getColor: [150, 150, 148, 130], getWidth: 0.7, widthUnits: "pixels", updateTriggers: { getPath: [S.streets.key] } }),
      new deck.PathLayer({ id: "iso-roads", data: roads.streets.map((r) => ({ path: r.path.map((p) => center0([p[0], p[1], 0.008])), w: r.width_m })), ...CART, ...ROUND, billboard: false,
        getPath: (d) => d.path, getWidth: (d) => d.w, widthUnits: "meters", getColor: ISO_ROAD, updateTriggers: { getPath: [S.streets.key] } }),
      new deck.PathLayer({ id: "iso-lanes", data: roads.lanes.map((r) => ({ path: r.path.map((p) => center0([p[0], p[1], 0.008])), w: r.width_m })), ...CART, ...ROUND, billboard: false,
        getPath: (d) => d.path, getWidth: (d) => d.w, widthUnits: "meters", getColor: ISO_LANE, updateTriggers: { getPath: [S.streets.key] } }),
      isoRoadMarks(roads.streets.map((r) => ({ path: r.path.map(center0) })), S.streets.key),
    ] : [new deck.PolygonLayer({ id: "iso-access", data: access, ...CART,
      getPolygon: (d) => d.ring, getFillColor: (d) => d.kind === "lane"
        ? ISO_LANE : ISO_ROAD,
      filled: true, stroked: true, getLineColor: [150, 150, 148, 200],
      getLineWidth: 1, lineWidthUnits: "pixels", material: false })]),
    new deck.PolygonLayer({ id: "iso-lot", data: [{ p: lotRing }], ...CART,
      getPolygon: (d) => d.p, getFillColor: [255, 255, 255, 255],
      stroked: false, filled: true, material: false }),
    new deck.ScatterplotLayer({ id: "iso-lot-stipple", data: dots, ...CART,
      getPosition: (d) => d.p, getRadius: 0.045, radiusUnits: "meters", radiusMinPixels: 0.4,
      getFillColor: [120, 120, 118, 150], stroked: false,
      updateTriggers: { getPosition: [S.site?.parcel?.address] } }),
    new deck.SolidPolygonLayer({ id: "iso-massing", data: faces, ...CART, pickable: true,   // (a click takes a building in hand)
      getPolygon: (d) => d.ring, getFillColor: (d) => [...d.color, 255],
      material: false, filled: true, _full3d: true,
      updateTriggers: { getPolygon: [S.selected], getFillColor: [S.selected] } }),
    // (round joins: a miter join spikes at the acute corners of a roof triangle)
    new deck.PathLayer({ id: "iso-hatch", data: hatch, ...CART, ...ROUND,
      getPath: (d) => d.path, getColor: AX.HATCH, getWidth: 0.7, widthUnits: "pixels",
      updateTriggers: { getPath: [S.selected, isoZoom] } }),
    new deck.PathLayer({ id: "iso-floors", data: lines, ...CART, ...ROUND,
      getPath: (d) => d.path, getColor: AX.FLOOR, getWidth: 0.7, widthUnits: "pixels",
      updateTriggers: { getPath: [S.selected] } }),
    new deck.PathLayer({ id: "iso-outlines", data: outlines, ...CART, ...ROUND,
      getPath: (d) => d.path, getColor: AX.LINE, getWidth: 1.1, widthUnits: "pixels",
      updateTriggers: { getPath: [S.selected] } }),
    new deck.PathLayer({ id: "iso-profile-halo", data: profile, ...CART, ...ROUND,
      getPath: (d) => d.path, getColor: [...AX.PAPER, 255], getWidth: 3.6, widthUnits: "pixels",
      updateTriggers: { getPath: [S.selected, isoZoom] } }),
    new deck.PathLayer({ id: "iso-profile", data: profile, ...CART, ...ROUND,
      getPath: (d) => d.path, getColor: AX.LINE, getWidth: 1.7, widthUnits: "pixels",
      updateTriggers: { getPath: [S.selected, isoZoom] } }),
    new deck.PathLayer({ id: "iso-openings", data: openings, ...CART, ...ROUND,
      getPath: (d) => d.path, getColor: AX.OPENING_LINE, getWidth: 0.6, widthUnits: "pixels",
      updateTriggers: { getPath: [S.selected] } }),
    // the surroundings as outlined white volumes, after the solids so they blend over them
    new deck.SolidPolygonLayer({ id: "iso-ctx", data: ctx, ...CART, pickable: true,
      getPolygon: (d) => d.ring, getFillColor: (d) => d.color,
      material: false, filled: true, _full3d: true }),
    new deck.PathLayer({ id: "iso-ctx-lines", data: ctxLines, ...CART, ...ROUND,
      getPath: (d) => d.path, getColor: AX.CONTEXT_LINE, getWidth: 0.7, widthUnits: "pixels" }),
    ...(window.TREES ? TREES.layer({ id: "iso-trees", trees, at: (t) => center0([t.x, t.y, 0]), iso: true, ppm,
      trig: [TREES.nearbyKey()], standing, exact: _isoZoomRest }) : []),
  ];
  if (deterministicEnvelope) {
    layers.splice(layers.findIndex((l) => l.id === "iso-lot-stipple") + 1, 0, new deck.PolygonLayer({
      id: "iso-det-buildable-region", data: [{ p: detRegion }], ...CART,
      getPolygon: (d) => d.p, filled: true, stroked: true,
      getFillColor: [120, 120, 118, 22], getLineColor: [110, 110, 108, 150],
      getLineWidth: 1, lineWidthUnits: "pixels", material: false,
      parameters: { depthWriteEnabled: false },
    }));
    // the envelope: faint glass faces, and its frame as a dashed reference
    // line drawn over everything so the box is never broken by the massing
    if (detEnvelopes.length) layers.push(new deck.PolygonLayer({
      id: "iso-det-height-envelope", data: detEnvelopes, ...CART,
      getPolygon: (d) => d.ring, extruded: true, getElevation: (d) => d.height,
      filled: true, getFillColor: [120, 132, 160, 12], wireframe: false,
      material: false, parameters: { depthWriteEnabled: false },
      updateTriggers: { getPolygon: [S.selected], getElevation: [S.selected] },
    }), new deck.PathLayer({
      id: "iso-det-envelope-frame", data: envelopeFrame(detEnvelopes), ...CART, ...ROUND,
      getPath: (d) => d.path, getColor: [84, 96, 128, 200], getWidth: 0.9, widthUnits: "pixels",
      getDashArray: [5, 3], dashJustified: true, extensions: [new deck.PathStyleExtension({ dash: true })],
      parameters: { depthWriteEnabled: false, depthCompare: "always" },
      updateTriggers: { getPath: [S.selected] },
    }));
  } else if (S.show.envelope && !sc.c2c && !(S.r11 && S.r11.classified) && env.length) {
    layers.push(new deck.PolygonLayer({ id: "iso-env", data: [{ p: env }], ...CART,
      getPolygon: (d) => d.p, extruded: true, getElevation: S.scenarios.envelope.height_m,
      filled: false, wireframe: true, getLineColor: [29, 78, 216, 130] }));
  }
  // the cast shadow sits above every ground fill (the roads, the lot, its
  // stipple, the buildable region) and under every solid, so a shadow that
  // falls inside the parcel is not painted over by the lot
  if (S.show.shadow) layers.splice(layers.findIndex((l) => l.id === "iso-massing"), 0, ...shadowLayers(true, undefined, light, ISO_SHADOW));
  // street names: one per name, on its longest segment (the access band's
  // label until the roads arrive)
  const names = roads ? roadNames(roads) : access.filter((band) => band.label).map((band) => ({ mid: band.mid, label: band.label }));
  if (names.length) layers.push(new deck.TextLayer({
    id: "iso-access-labels", data: names, ...CART,
    getPosition: (d) => d.mid, getText: (d) => d.label, getSize: 10, billboard: true,
    getColor: [110, 110, 108, 230], fontFamily: "Inter, sans-serif", characterSet: "auto",
    parameters: { depthWriteEnabled: false, depthCompare: "always" },
  }));
  if (mergeLines.length) layers.push(new deck.PathLayer({
    id: "iso-merge-components", data: mergeLines, ...CART, getPath: (d) => d.path,
    getColor: [29, 53, 87, 125], getWidth: 0.8, widthUnits: "pixels",
    getDashArray: [4, 3], dashJustified: true,
    extensions: [new deck.PathStyleExtension({ dash: true })],
  }));
  layers.push(new deck.PathLayer({
    id: "iso-lot-line", data: [{ p: [...lotLine, lotLine[0]] }], ...CART, ...ROUND, billboard: false,
    getPath: (d) => d.p, getColor: [...INK, 230], getWidth: 1.6, widthUnits: "pixels",
  }));
  if (S.show.dims) layers.push(...dimLayers(dims, true));
  // the building in hand wears the same gumball as on the map
  if (S.mode === "site") layers.push(...GIZMO.layers(false, { at: center0 }));
  isoShow(layers);
}

// The trees' sprites are drawn at exactly their size on screen (trees.js), so
// their outlines stay hairlines: while the zoom moves they are stretched from
// a quarter-step atlas, and once it rests the drawing is redrawn with them exact.
let _isoZoomRest = true, _isoZoomT = null;
function isoZooming() {
  _isoZoomRest = false;
  clearTimeout(_isoZoomT);
  _isoZoomT = setTimeout(() => { _isoZoomRest = true; if (S.show.iso) drawIso(); }, 180);
}

// the isometric canvas: one deck for the site's drawing and the plan's
function isoShow(layers) {
  if (!isoDeck) {
    if (!S.isoView) S.isoView = isoViewState();      // (whoever opens the view first has usually fitted it already)
    isoZoom = S.isoView.zoom;
    isoDeck = new deck.Deck({
      canvas: "isoCanvas",
      views: isoOrbitView(S.isoView.zoom),
      viewState: S.isoView,
      controller: ISO_CONTROLLER,
      layers,
      parameters: { clearColor: [1, 1, 1, 1] },
      // the hover handler owns the cursor, as on the map: the hand that pans by default
      getCursor: ({ isDragging }) => S.isoCursor || (isDragging ? "grabbing" : "grab"),
      onHover: (info) => onIsoHover(info),
      onViewStateChange: ({ viewState }) => {
        if (viewState.zoom !== isoZoom) isoZooming();
        isoZoom = viewState.zoom;
        S.isoView = viewState;
        isoDeck.setProps({ viewState, views: isoOrbitView(viewState.zoom) });
        scheduleLabelRefresh(true, true);     // the light, the hatch and the labels follow the orbit
      },
      onClick: (info, ev) => {
        // the building editor: a click on a building takes it in hand
        if (S.edit) { if (window.EDITOR) EDITOR.pick(info.object); return; }
        // a plan: a click on a lot, or a building on it, opens it in the panel
        // (shift, or pick mode, toggles it for an operation); off the plan closes the panel
        if (S.mode === "planner") {
          if (window.PLAN) PLAN.isoClick(info.object && info.object.pid, !!(ev && ev.srcEvent && ev.srcEvent.shiftKey));
          return;
        }
        if (!info.coordinate) return;
        const [x, y] = info.coordinate, at = [x + S.c0[0], y + S.c0[1]];
        if (S.site) {
          // the open site is locked, as on the map: a click on one of its buildings takes it in hand (the
          // gumball), a click elsewhere on the lot lets it go, a click off the lot only says how to close it
          if (S.merge && S.merge.active) return;
          const own = info.layer && info.layer.id === "iso-massing" && info.object && info.object.bi != null;
          if (own) selectBuilding(info.object.bi);
          else if (GEO.pip(at, S.scenarios.lot_ring_m)) selectBuilding(null);
          else flashHint('A site is open.<br><span class="dim">Close it with <b>✕ close site</b> (top-right bar) or the panel’s × to pick another parcel.</span>');
          return;
        }
        const [lng, lat] = m2ll(at);
        selectSite(lng, lat);
      },
    });
  } else {
    isoDeck.setProps({ layers, viewState: S.isoView });
  }
}

// ---- the pointer on the drawing, as on the map
// hover: the grab hand over a gumball handle, a pointer over what a click
// selects, the building's tooltip
function onIsoHover(info) {
  if (GIZMO.isDragging()) return;
  const id = (info.layer && info.layer.id) || "", obj = info.object;
  let cursor = "", tip = null;
  // (the building editor: a wall or the roof of the building in hand is a handle itself — gizmo.js faceHandle)
  let grip = id === "gizmo-handles" || id === "grip-handles" ? info : null;
  if ((id === "gizmo-handles" || id === "grip-handles") && obj) { cursor = "grab"; tip = GIZMO.tip(obj); }
  else if (S.edit) {
    const mine = id === "iso-massing" && obj && obj.bi != null && window.EDITOR && obj.bi === EDITOR.building();
    // (a window that can be moved, or the door, is a handle of its own: it lights up instead of its wall)
    const face = !mine ? null : obj.win ? { kind: "window", win: obj.win.key, door: obj.part === "door" } : GIZMO.faceHandle(obj);
    if (face) { cursor = "grab"; grip = { object: face, layer: { id: "grip-handles" } }; if (face.kind === "window") tip = GIZMO.tip(face); }
    else if (id === "iso-massing" && obj && obj.bi != null && !mine) cursor = "pointer";
    else if (id === "ed-dims" && obj) { cursor = "text"; tip = "click to type this yard"; }
  }
  else if (S.mode === "site") {
    if (S.site && id === "iso-massing" && obj && obj.bi != null) { cursor = "pointer"; tip = buildingTip(obj.bi); }
    else if (!S.site && info.coordinate) cursor = "pointer";               // a click opens the lot under it
  } else if (S.mode === "planner" && obj && obj.pid != null) cursor = "pointer";
  S.isoCursor = cursor;
  if (tip) showTip(info.x, info.y, tip); else hideTip();
  if (GIZMO.setHover(grip).changed) drawIso();
}
// the gumball (gizmo.js) on the drawing — the open site's building in hand, or
// the building editor's: a handle under the pointer takes the drag before the
// camera does, and is fed the pointer's point on the handles' plane
const isoAt = (ev) => { const b = document.getElementById("isoCanvas").getBoundingClientRect(); return { x: ev.clientX - b.left, y: ev.clientY - b.top }; };
// canvas pixels -> metres on the plane z (the view is parallel: pixels are an affine image of the plane)
function isoGround(p, z = 0.3) {
  const vp = isoViewport();
  if (!vp) return null;
  const o0 = vp.project(S.isoView.target), mid = [vp.x + vp.width / 2, vp.y + vp.height / 2];
  const px = (w) => { const q = vp.project(w); return [q[0] - o0[0] + mid[0], q[1] - o0[1] + mid[1]]; };
  const o = px([0, 0, z]), ex = px([1, 0, z]), ey = px([0, 1, z]);
  const a = ex[0] - o[0], b = ey[0] - o[0], c = ex[1] - o[1], d = ey[1] - o[1], det = a * d - b * c;
  if (Math.abs(det) < 1e-9) return null;
  const sx = p.x - o[0], sy = p.y - o[1];
  return [(sx * d - b * sy) / det + S.c0[0], (a * sy - sx * c) / det + S.c0[1]];
}
// a point of the drawing (its own metres) on the canvas, in CSS pixels
function isoScreen(w) {
  const vp = isoViewport();
  if (!vp) return null;
  const o0 = vp.project(S.isoView.target), q = vp.project(w);
  return [q[0] - o0[0] + vp.x + vp.width / 2, q[1] - o0[1] + vp.y + vp.height / 2];
}
const isoGizmoLive = () => S.show.iso && isoDeck && (S.edit || S.mode === "site") && !!GIZMO.building();
document.getElementById("iso").addEventListener("pointerdown", (ev) => {
  if (ev.button !== 0 || !isoGizmoLive() || (ev.target && ev.target.closest && ev.target.closest("input, button"))) return;
  const p = isoAt(ev);
  let hit = isoDeck.pickObject({ x: p.x, y: p.y, radius: 8, layerIds: ["gizmo-handles", "grip-handles"] });
  // the building editor: a wall or the roof of the building in hand is its own handle
  if (!(hit && hit.object) && S.edit && window.EDITOR) hit = EDITOR.faceAt(p);
  const g = hit && hit.object ? isoGround(p) : null;
  GIZMO.pointer(p, ev);
  if (!g || !GIZMO.grab(hit.object, g)) return;
  ev.stopPropagation(); ev.preventDefault();               // the camera stays still while the handle is dragged
  S.isoCursor = "grabbing";
  hideTip();
  drawIso();                                               // the handle lights up
}, true);
addEventListener("pointermove", (ev) => {
  if (!S.show.iso || !GIZMO.isDragging()) return;
  GIZMO.pointer(isoAt(ev), ev);                            // (a vertical drag, and Alt / Shift, are read off the pointer)
  const g = isoGround(isoAt(ev));
  if (g) GIZMO.dragTo(g);
});
addEventListener("pointerup", () => {
  if (!S.show.iso || !GIZMO.isDragging()) return;
  S.isoCursor = "";
  GIZMO.end();
});

// ---- plan mode's isometric: the study area as the same drawing. The plan's
// own lots are the subject — every rule model (and the standing building
// where no rule massing reaches a lot) takes the stepped greys, the outline,
// the profile and the material hatch of the parcel view's massing — while the
// buildings around the area stay off-white outlined volumes and the public trees
// line silhouettes. What it shows is the plan's current state (the scenario,
// or the baseline with "view baseline only"), so an op applied in the panel
// redraws it. The drawing of a scene is kept (planIsoDrawing): an orbit only
// re-steps the greys under the turning light and re-picks the profile.
const planIsoGround = () => {       // half the side of the plan's paper (m)
  const scene = window.PLAN && PLAN.isoScene();
  return Math.min(2600, Math.max(900, (scene ? scene.radius : 0) + 400));
};
// The selected area stands out: its boundary is a chain line along the
// parcels' edges (PLAN.isoScene's outline — the polygon that picked the lots
// cuts across them), and everything outside it recedes — the blocks are grey
// around the plan's white lots and their parcel lines sit under a veil of that
// grey, the surrounding buildings' lines and the trees at part strength (0-255).
const PLAN_ISO_FADE = { ground: 140, line: 74, tree: 135 };
let _planIso = null, _planIsoProfile = null, _planIsoShadow = null, _planIsoBase = null, _planIsoChain = null;
function planIsoDrawing(scene, ppm) {
  const AX = window.AXON;
  const step = Math.pow(2, Math.round(Math.log2(ppm) * 2) / 2);     // the hatch re-spaces every half zoom step
  const key = [scene.key, step, S.show.context, S.show.use].join("|");
  if (_planIso && _planIso.key === key) return _planIso;
  const o = scene.origin, to0 = ([x, y, z = 0]) => [x - o[0], y - o[1], z];
  const at = (z) => (p) => to0([p[0], p[1], z]);
  const G = planIsoGround(), VEIL_Z = 0.012;          // over the roads (0.008), under the lots (0.02)
  // (tint: the use-colour version draws the line where two uses meet on one wall; the tones are set at each draw)
  const d = AX.build(scene.subject, { ppm: step, tint: S.show.use });
  const context = S.show.context ? scene.context : NO_FACES;
  const ctx = AX.build(context, { context: true });
  // the lots' stipple thins out as the area grows, so a district draws as fast as a block
  const area = scene.lots.reduce((t, l) => t + l.lot_m2, 0), spacing = Math.max(0.8, Math.sqrt(area / 30000));
  _planIso = { key, to0,
    faces: d.fills.map((f) => ({ ring: f.ring.map(to0), n: f.n, kind: f.kind, pid: f.src.pid, part: f.src.part, use: f.src.use })),
    lines: d.lines.map((l) => ({ path: l.path.map(to0), normals: l.normals })),
    hatch: d.hatch.map((l) => ({ path: l.path.map(to0) })),
    openings: d.fine.map((l) => ({ path: l.path.map(to0) })),
    floors: scene.floors.map((l) => ({ path: l.path.map(to0) })),
    ctxFaces: ctx.fills.map((f) => ({ ring: f.ring.map(to0), n: f.n, kind: f.kind })),
    ctxLines: ctx.lines.map((l) => ({ path: l.path.map(to0) })),
    lots: scene.lots.map((l) => ({ pid: l.pid, changed: l.changed, ring: l.ring.map(at(0.02)), line: l.ring.map(at(0.3)) })),
    dots: scene.lots.flatMap((l, i) => AX.stipple(l.ring, spacing, 7 + i)).map(([x, y]) => ({ p: to0([x, y, 0.03]) })),
    // the outline's rings (metres), for the chain line; the veil: the paper's
    // square with the outline's parts cut out, and each hole in a part filled back in
    outline: scene.outline.flatMap((part) => [part.ring, ...part.holes]),
    veil: [{ polygon: [[[-G, -G, VEIL_Z], [G, -G, VEIL_Z], [G, G, VEIL_Z], [-G, G, VEIL_Z]], ...scene.outline.map((part) => part.ring.map(at(VEIL_Z)))] },
      ...scene.outline.flatMap((part) => part.holes.map((hole) => ({ polygon: [hole.map(at(VEIL_Z))] })))],
    fades: new WeakMap(),                               // per tree list: each tree's strength (inside the outline, or faded)
    pending: scene.pending.map((e) => ({ pid: e.pid, ring: e.ring.map(at(0)), height: e.height })),
    obstacles: TREES.obstacles([...scene.subject.map((f) => ({ ring: f.ring, k: "s" + f.bi })),
      ...context.map((f) => ({ ring: f.ring, k: "c" + f.b }))], (f) => f.k),
    shadowSrc: [...scene.subject, ...context] };
  return _planIso;
}
function drawPlanIso() {
  const scene = window.PLAN && PLAN.isoScene();
  if (!scene) return;
  const AX = window.AXON, cam = labelCamera(true), ppm = Math.pow(2, isoZoom);
  // the drawing's own light, high on the viewer's left; under the shadow toggle the equinox sun (as the site's drawing)
  const light = S.show.shadow ? sunVector(S.shadowHour) : AX.lightFor(cam);
  const D = planIsoDrawing(scene, ppm), marks = PLAN.isoMarks(), to0 = D.to0;
  // the use-colour version: every model's faces in their use's pale tone (a
  // standing building, whose use no survey records, stays white), the key in the title block
  const tint = S.show.use;
  isoUseKey(scene.subject);
  const lightKey = light.map((v) => v.toFixed(2)).join(), camKey = cam.toCam.map((v) => v.toFixed(2)).join();
  if (!_planIsoProfile || _planIsoProfile.of !== D || _planIsoProfile.cam !== camKey)
    _planIsoProfile = { of: D, cam: camKey, lines: AX.silhouette(D.lines, cam.toCam) };
  const profile = _planIsoProfile.lines;
  const CART = { coordinateSystem: deck.COORDINATE_SYSTEM.CARTESIAN }, ROUND = { jointRounded: true, capRounded: true, billboard: true };
  const G = planIsoGround(), place = PLAN.extent();
  const roads = S.streets && S.streets.key === streetsKey() ? S.streets.data : null;
  const deg = [(scene.radius + 320) / (111320 * Math.cos((place ? place.lat : 49.26) * Math.PI / 180)), (scene.radius + 320) / 110540];
  // the ground under the plan (district tints, parcel lines, roads, lanes, street names), kept per plan
  const baseKey = [scene.id, !!ZONING, roads ? S.streets.key : "-"].join("|");
  if (!_planIsoBase || _planIsoBase.key !== baseKey) _planIsoBase = { key: baseKey,
    fabric: place ? isoFabric(place, deg, to0) : [],
    parcels: roads ? roads.parcels.map((r) => ({ path: [...r, r[0]].map((p) => to0([p[0], p[1], 0.005])) })) : [],
    streets: roads ? roads.streets.map((r) => ({ path: r.path.map((p) => to0([p[0], p[1], 0.008])), w: r.width_m })) : [],
    lanes: roads ? roads.lanes.map((r) => ({ path: r.path.map((p) => to0([p[0], p[1], 0.008])), w: r.width_m })) : [],
    names: roads ? roadNames(roads, to0) : [] };
  const B = _planIsoBase;
  const treesOn = !!(window.TREES && S.show.trees && TREES.visibleInIso(S.isoView));
  const trees = treesOn && place && TREES.nearbyKey() === place.key ? TREES.nearby() : [];
  _isoTreesShown = treesOn;
  const standing = trees.length ? TREES.stand(cam, trees, D.obstacles) : null;
  // a tree outside the outline is drawn at part strength
  let fade = D.fades.get(trees);
  if (!fade && trees.length) {
    fade = Uint8Array.from(trees, (t) => (scene.inside(t.x, t.y) ? 255 : PLAN_ISO_FADE.tree));
    D.fades.set(trees, fade);
  }
  // the boundary's chain line, laid out for this view (its dashes are sized on screen)
  const vp = isoViewport(), viewKey = vp ? [S.isoView.rotationOrbit, S.isoView.rotationX, isoZoom].map((v) => v.toFixed(2)).join() : "";
  if (vp && (!_planIsoChain || _planIsoChain.of !== D || _planIsoChain.view !== viewKey)) _planIsoChain = { of: D, view: viewKey,
    ...AX.chainLine(D.outline, (p) => vp.project(to0([p[0], p[1], 0.35])), (p) => to0([p[0], p[1], 0.35])) };
  const chain = _planIsoChain && _planIsoChain.of === D ? _planIsoChain : { dashes: [], dots: [] };
  const ACCENT = [42, 93, 143];
  // lots an op changed, a lot picked for an op, the lot open in the panel
  const marked = D.lots.filter((l) => l.changed || marks.picked.has(l.pid) || l.pid === marks.inspected);
  const markKey = [marks.inspected, ...marks.picked].join(",");

  const layers = [
    new deck.PolygonLayer({ id: "iso-ground", data: [{}], ...CART, pickable: true,
      getPolygon: () => [[-G, -G, -0.35], [G, -G, -0.35], [G, G, -0.35], [-G, G, -0.35]],
      getFillColor: [...AX.PAPER, 255], material: false, stroked: false, updateTriggers: { getPolygon: [G] } }),
    new deck.PolygonLayer({ id: "iso-fabric", data: B.fabric, ...CART, pickable: true,
      getPolygon: (d) => d.ring, getFillColor: (d) => [...d.color, 255],
      material: false, stroked: true, getLineColor: [...ISO_BLOCK, 255],
      getLineWidth: 1, lineWidthUnits: "pixels" }),
    ...(roads ? [new deck.PathLayer({ id: "iso-parcels", data: B.parcels, ...CART, ...ROUND, billboard: false,
      getPath: (d) => d.path, getColor: [150, 150, 148, 130], getWidth: 0.7, widthUnits: "pixels" })] : []),
    // outside the selected area the parcel lines recede under a veil of the
    // blocks' grey; the roads are drawn after it, so they stay white throughout
    new deck.PolygonLayer({ id: "plan-iso-veil", data: D.veil, ...CART, getPolygon: (d) => d.polygon,
      getFillColor: [...ISO_BLOCK, PLAN_ISO_FADE.ground], stroked: false, filled: true, material: false,
      parameters: { depthWriteEnabled: false } }),
    ...(roads ? [
      new deck.PathLayer({ id: "iso-roads", data: B.streets, ...CART, ...ROUND, billboard: false,
        getPath: (d) => d.path, getWidth: (d) => d.w, widthUnits: "meters", getColor: ISO_ROAD }),
      new deck.PathLayer({ id: "iso-lanes", data: B.lanes, ...CART, ...ROUND, billboard: false,
        getPath: (d) => d.path, getWidth: (d) => d.w, widthUnits: "meters", getColor: ISO_LANE }),
      isoRoadMarks(B.streets, B.key),
    ] : []),
    // the plan's lots: white, stippled, a fine line each (as the open site's lot)
    new deck.PolygonLayer({ id: "plan-iso-lots", data: D.lots, ...CART, pickable: true,
      getPolygon: (d) => d.ring, getFillColor: [255, 255, 255, 255], stroked: false, filled: true, material: false }),
    new deck.ScatterplotLayer({ id: "plan-iso-stipple", data: D.dots, ...CART,
      getPosition: (d) => d.p, getRadius: 0.045, radiusUnits: "meters", radiusMinPixels: 0.4,
      getFillColor: [120, 120, 118, 150], stroked: false }),
    new deck.PathLayer({ id: "plan-iso-lot-lines", data: D.lots, ...CART, ...ROUND, billboard: false,
      getPath: (d) => d.line, getColor: [96, 96, 94, 170], getWidth: 0.7, widthUnits: "pixels" }),
    // every model on the plan's lots, drawn as the parcel view draws its massing
    new deck.SolidPolygonLayer({ id: "plan-iso-massing", data: D.faces, ...CART, pickable: true,
      getPolygon: (d) => d.ring, getFillColor: (d) => [...AX.shadeOf(d.n, d.kind, light, d.part, tint ? d.use : null), 255],
      material: false, filled: true, _full3d: true, updateTriggers: { getFillColor: [lightKey, tint] } }),
    new deck.PathLayer({ id: "plan-iso-hatch", data: D.hatch, ...CART, ...ROUND,
      getPath: (d) => d.path, getColor: AX.HATCH, getWidth: 0.7, widthUnits: "pixels" }),
    new deck.PathLayer({ id: "plan-iso-floors", data: D.floors, ...CART, ...ROUND,
      getPath: (d) => d.path, getColor: AX.FLOOR, getWidth: 0.7, widthUnits: "pixels" }),
    new deck.PathLayer({ id: "plan-iso-outlines", data: D.lines, ...CART, ...ROUND,
      getPath: (d) => d.path, getColor: AX.LINE, getWidth: 1.1, widthUnits: "pixels" }),
    new deck.PathLayer({ id: "plan-iso-profile-halo", data: profile, ...CART, ...ROUND,
      getPath: (d) => d.path, getColor: [...AX.PAPER, 255], getWidth: 3.6, widthUnits: "pixels" }),
    new deck.PathLayer({ id: "plan-iso-profile", data: profile, ...CART, ...ROUND,
      getPath: (d) => d.path, getColor: AX.LINE, getWidth: 1.7, widthUnits: "pixels" }),
    new deck.PathLayer({ id: "plan-iso-openings", data: D.openings, ...CART, ...ROUND,
      getPath: (d) => d.path, getColor: AX.OPENING_LINE, getWidth: 0.6, widthUnits: "pixels" }),
    // a vacant lot no model reaches: its regulatory envelope, a wire box (the envelope toggle)
    ...(S.show.envelope && D.pending.length ? [new deck.PolygonLayer({ id: "plan-iso-pending", data: D.pending, ...CART,
      getPolygon: (d) => d.ring, extruded: true, getElevation: (d) => d.height,
      filled: false, wireframe: true, getLineColor: [84, 96, 128, 170] })] : []),
    // the surroundings as outlined white volumes, after the solids so they blend over them
    new deck.SolidPolygonLayer({ id: "iso-ctx", data: D.ctxFaces, ...CART,
      getPolygon: (d) => d.ring, getFillColor: (d) => (S.show.shadow ? AX.contextShadeOf(d.n, d.kind, light) : AX.CONTEXT_FILL),
      material: false, filled: true, _full3d: true, updateTriggers: { getFillColor: [S.show.shadow, lightKey] } }),
    // (their lines at part strength: the surroundings recede behind the selected area)
    new deck.PathLayer({ id: "iso-ctx-lines", data: D.ctxLines, ...CART, ...ROUND,
      getPath: (d) => d.path, getColor: [...AX.CONTEXT_LINE.slice(0, 3), PLAN_ISO_FADE.line], getWidth: 0.7, widthUnits: "pixels" }),
    ...(window.TREES ? TREES.layer({ id: "iso-trees", trees, at: (t) => to0([t.x, t.y, 0]), iso: true, ppm,
      trig: [TREES.nearbyKey(), scene.id], standing, exact: _isoZoomRest, alpha: fade, alphaKey: D.key }) : []),
  ];
  if (S.show.shadow) {
    const hourKey = D.key + "|" + S.shadowHour;
    if (!_planIsoShadow || _planIsoShadow.key !== hourKey)
      _planIsoShadow = { key: hourKey, data: projectShadow(D.shadowSrc, light).map((s) => ({ ring: s.ring.map(([x, y]) => to0([x, y, 0.06])) })) };
    layers.splice(layers.findIndex((l) => l.id === "plan-iso-massing"), 0, new deck.SolidPolygonLayer({
      id: "plan-iso-shadow", data: _planIsoShadow.data, ...CART, getPolygon: (d) => d.ring,
      getFillColor: ISO_SHADOW, material: false, filled: true,
      parameters: { depthWriteEnabled: false, depthCompare: "less-equal",
        blend: true, blendColorOperation: "min", blendColorSrcFactor: "one", blendColorDstFactor: "one",
        blendAlphaOperation: "add", blendAlphaSrcFactor: "zero", blendAlphaDstFactor: "one" } }));
  }
  if (B.names.length) layers.push(new deck.TextLayer({
    id: "iso-access-labels", data: B.names, ...CART,
    getPosition: (d) => d.mid, getText: (d) => d.label, getSize: 10, billboard: true,
    getColor: [110, 110, 108, 230], fontFamily: "Inter, sans-serif", characterSet: "auto",
    parameters: { depthWriteEnabled: false, depthCompare: "always" },
  }));
  layers.push(
    new deck.PathLayer({ id: "plan-iso-marks", data: marked, ...CART, ...ROUND, billboard: false,
      getPath: (d) => d.line, widthUnits: "pixels",
      getColor: (d) => (d.pid === marks.inspected || marks.picked.has(d.pid) ? [...INK, 235] : [...ACCENT, 220]),
      getWidth: (d) => (d.pid === marks.inspected || marks.picked.has(d.pid) ? 1.8 : 1.3),
      updateTriggers: { getColor: [markKey], getWidth: [markKey] } }),
    // the selected area's boundary: a chain line along the parcels' edges
    new deck.PathLayer({ id: "plan-iso-boundary", data: chain.dashes, ...CART, ...ROUND,
      getPath: (d) => d.path, getColor: [...INK, 240], getWidth: 1.6, widthUnits: "pixels" }),
    new deck.ScatterplotLayer({ id: "plan-iso-boundary-dots", data: chain.dots, ...CART, billboard: true,
      getPosition: (d) => d.p, getRadius: 1.2, radiusUnits: "pixels", getFillColor: [...INK, 240], stroked: false }));
  isoShow(layers);
  updateIsoHeader();
}

// ---- streets, lanes and parcels around the site for the isometric drawing
// (streets.py), fetched once per site when the view opens
// (a plan: around the study area's centre, out to its margin)
function streetsPlace() {
  if (S.mode === "planner") {
    const e = window.PLAN ? PLAN.extent() : null;
    return e ? { lng: e.lng, lat: e.lat, radius: Math.min(700, e.radius + 100), key: e.key } : null;
  }
  return S.site ? { lng: S.site.click.lng, lat: S.site.click.lat, radius: 450,
    key: "site|" + S.site.click.lng + "," + S.site.click.lat } : null;
}
const streetsKey = () => { const place = streetsPlace(); return place ? place.key : null; };
async function loadStreets() {
  const place = streetsPlace(), key = place && place.key;
  if (!key || (S.streets && S.streets.key === key)) return;
  S.streets = { key, data: null };
  try {
    const r = await fetch(`/api/streets?lng=${place.lng}&lat=${place.lat}&radius=${Math.round(place.radius)}`);
    const out = await r.json();
    if (!r.ok) throw new Error(out.error || ("HTTP " + r.status));
    if (!S.streets || S.streets.key !== key) return;
    S.streets.data = out;
    if (S.show.iso) drawIso();
  } catch (err) {
    S.streets = null;
    flashHint("streets unavailable: " + hesc(err.message));
  }
}
// one label per street name, at the middle of its longest segment
function roadNames(roads, to0 = center0) {
  const best = new Map();
  for (const r of [...roads.streets, ...roads.lanes.map((l) => ({ ...l, name: "" }))]) {
    if (!r.name) continue;
    let len = 0, mid = null;
    for (let i = 1; i < r.path.length; i++) {
      const a = r.path[i - 1], b = r.path[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L > len) { len = L; mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }
    }
    if (mid && !(best.has(r.name) && best.get(r.name).len >= len)) best.set(r.name, { len, mid });
  }
  return [...best.entries()].map(([label, v]) => ({ label, mid: to0([v.mid[0], v.mid[1], 0.3]) }));
}

// the twelve edges of each envelope band (ring at the ground, ring at its height, the verticals)
function envelopeFrame(bands) {
  const out = [];
  for (const b of bands) {
    const n = b.ring.length, top = b.ring.map((p) => [p[0], p[1], b.height]);
    out.push({ path: [...b.ring, b.ring[0]] }, { path: [...top, top[0]] });
    for (let i = 0; i < n; i++) out.push({ path: [b.ring[i], top[i]] });
  }
  return out;
}

function isoViewState() {
  const px = Math.min(innerWidth, innerHeight);
  if (S.mode === "planner") {          // the whole study area in view
    const scene = window.PLAN && PLAN.isoScene();
    return { target: [0, 0, 6], rotationX: 35.264, rotationOrbit: -45,
      zoom: Math.log2(px / Math.max((scene ? scene.radius : 40) * 2.3, 90)), minZoom: -3, maxZoom: 8 };
  }
  const d = S.site ? Math.max(S.site.lot_depth_m * 2.8, 70) : 90;
  return {
    target: [0, 0, (S.params?.height_m || 12) / 3],
    rotationX: 35.264, rotationOrbit: -45,
    zoom: Math.log2(px / d),
    minZoom: 0, maxZoom: 8,
  };
}

function isoRefit() {
  S.isoView = isoViewState();
  isoZoom = S.isoView.zoom;
  if (isoDeck) isoDeck.setProps({ viewState: S.isoView, views: isoOrbitView(S.isoView.zoom) });
}
// (the planes follow the canvas height too)
addEventListener("resize", () => { if (isoDeck && S.show.iso) isoDeck.setProps({ views: isoOrbitView(isoZoom) }); });

function updateIsoHeader() {
  if (S.edit) return;                  // the building editor writes its own
  if (S.mode === "planner") {          // the plan, and which state of it is drawn
    const h = window.PLAN && PLAN.isoHeader();
    if (!h) return;
    document.getElementById("ihAddress").textContent = h.title.toUpperCase();
    document.getElementById("ihDistrict").textContent = h.sub;
    document.getElementById("ihScenario").textContent = h.state;
    return;
  }
  if (!S.site) return;
  document.getElementById("ihAddress").textContent = (S.site.parcel.address || "site").toUpperCase();
  document.getElementById("ihDistrict").textContent =
    `${S.site.district_full} · ${S.site.classification || ""}`;
  const sc = S.scenarios?.scenarios?.[S.selected];
  document.getElementById("ihScenario").textContent =
    sc ? `SCENARIO ${S.selected + 1}: ${sc.label}${sc.relaxation ? " · NEEDS RELAXATION" : ""}` : "—";
}

// a massing modelled on a Director's relaxation (r11.js) says so wherever it
// leaves the panel: exports, Rhino, the assistant's context
const scenarioBasis = (sc) => (sc && sc.relaxation ? { relaxation: sc.relaxation, basis: sc.tagline } : {});

// plan view — a true 2D drawing, not a tilted camera: the camera locks to
// top-down north-up AND every 3D body is flattened to its footprint (massing →
// roof plan, context → outlines, envelope → boundary), so nothing has height
// left to show perspective
let _planPrev = null;
document.getElementById("tgPlan").onclick = (e) => {
  S.show.plan = !S.show.plan;
  e.target.classList.toggle("on", S.show.plan);
  if (S.show.plan) {
    _planPrev = { pitch: map.getPitch(), bearing: map.getBearing() };
    map.easeTo({ pitch: 0, bearing: 0, duration: 500 });
    map.dragRotate.disable();
    map.touchZoomRotate.disableRotation();
  } else {
    map.easeTo({ ...(_planPrev || { pitch: 56, bearing: -14 }), duration: 500 });
    _planPrev = null;
    map.dragRotate.enable();
    map.touchZoomRotate.enableRotation();
  }
  drawMap();
};

function setIso(on) {
  S.show.iso = !!on;
  document.getElementById("tgIso").classList.toggle("on", S.show.iso);
  document.getElementById("iso").hidden = !S.show.iso;
  document.body.classList.toggle("isoOn", S.show.iso);      // (the top bar shows the drawing's own options: style.css)
  isoUseKey(null);                                         // (the next draw writes the use-colour key)
}
// the drawing's title block starts under the top bar, which takes two rows at narrower windows
const fitIsoHead = () => {
  const bar = document.querySelector(".brand");
  if (bar) document.documentElement.style.setProperty("--bar-bottom", Math.round(bar.getBoundingClientRect().bottom + 6) + "px");
};
if (typeof ResizeObserver === "function") new ResizeObserver(fitIsoHead).observe(document.querySelector(".brand"));
fitIsoHead();

// ---- the drawing's second version: use colours (axon.js USE). "use colours",
// in the top bar while the drawing is open, gives every face of the subject —
// the open site's massing, a study area's models, the building in the editor —
// the pale colour of its use, where the white version has white and its greys;
// everything else in the drawing stays as it is. Which use a face has is its
// engine's word (each adapter tags its faces from the storey band they belong
// to); a massing whose model names none (the building standing on a lot, a
// basic envelope volume) stays white. The key under the drawing's title lists
// the uses the drawing shows, each beside the mid tone of its colour.
let _useKeyOf = null;
function isoUseKey(faces) {
  const el = document.getElementById("ihKey");
  if (!el) return;
  if (!faces || !S.show.use || !S.show.iso) { el.hidden = true; _useKeyOf = null; return; }
  if (_useKeyOf === faces) return;                         // the same massing as the last draw
  const AX = window.AXON, uses = AX.usesOf(faces);
  el.innerHTML = uses.length
    ? uses.map((u) => `<span><i style="background:rgb(${AX.useSwatch(u).join(",")})"></i>${AX.USE[u].name}</span>`).join("")
    : '<span class="dim">use not modelled for this massing</span>';
  el.hidden = false;
  _useKeyOf = faces;
}
document.getElementById("tgUse").onchange = (e) => {
  S.show.use = e.target.checked;
  if (S.show.iso) drawIso();
};
document.getElementById("tgIso").onclick = async () => {
  // plan mode: the study area as the drawing (drawPlanIso); parcel mode: the open site
  if (S.mode === "planner") {
    if (!(window.PLAN && PLAN.isoScene())) { if (window.PLAN) PLAN.note("draw or open a study area first, then switch to isometric"); return; }
    setIso(!S.show.iso);
    if (!S.show.iso) return;
    PLAN.ensureFabric();                 // the surroundings, when "buildings" is on (and the trees)
    if (S.show.trees) loadTrees();
    loadStreets();
    isoRefit();
    drawIso(); updateIsoHeader();
    return;
  }
  if (!S.scenarios) { hint("pick a site first, then switch to isometric"); return; }
  setIso(!S.show.iso);
  if (S.show.iso) {
    if (!S.ctxFaces.length) await loadContext(true);
    if (S.show.trees) loadTrees();
    loadStreets();
    isoRefit();
    drawIso(); updateIsoHeader();
  }
};

// ------------------------------------------------------------------ context
// Every other lot as it stands (fabric.js / fabric.py): the server returns the
// existing buildings within 200 m of the site with baked faces, minus the
// buildings on the site's own lot(s) — every component lot of a merged site.
// S.ctxFaces (metric) feeds the isometric view and the shadow pass.
async function loadContext(quiet) {
  if (!S.site) return;
  const key = (S.site.parcel.address || "") + "|" + JSON.stringify(S.site.click);
  if (S.fabricKey === key && S.fabric) { if (!quiet) drawMap(); return; }
  S.fabricKey = key; S.fabric = null;
  S.context = []; S.ctxFaces = [];
  let out;
  try {
    const r = await fetch("/api/context", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ lng: S.site.click.lng, lat: S.site.click.lat,
        exclude: [S.site.parcel.coords, ...(S.site.merge?.component_coords || [])] }),
    });
    out = await r.json();
    if (!r.ok) throw new Error(out.error || ("HTTP " + r.status));
  } catch (err) {
    if (S.fabricKey === key) { S.fabricKey = null; flashHint("existing buildings unavailable: " + hesc(err.message)); }
    return;
  }
  if (S.fabricKey !== key) return;       // the user moved to another lot meanwhile
  if (!S.proj) S.proj = out.proj;
  S.fabric = FABRIC.prepare(out, S.proj);
  S.ctxFaces = out.faces;
  drawMap(); if (S.show.iso) drawIso();
}

document.getElementById("tgCloseSite").onclick = () => deselect();
document.getElementById("tgContext").onchange = async (e) => {
  S.show.context = e.target.checked;
  syncFeatureMenus();
  if (S.mode === "planner" && window.PLAN) { await PLAN.ensureFabric(); drawMap(); return; }
  if (S.show.context && !S.fabric) await loadContext(); else drawMap();
  if (S.show.iso) drawIso();
};
document.getElementById("tgTrees").onchange = async (e) => {
  S.show.trees = e.target.checked;
  syncFeatureMenus();
  if (S.show.trees) await loadTrees();
  drawMap(); if (S.show.iso) drawIso();
};
document.getElementById("tgEnvelope").onchange = (e) => {
  S.show.envelope = e.target.checked; drawMap(); if (S.show.iso) drawIso();
};
document.getElementById("tgDims").onchange = (e) => {
  S.show.dims = e.target.checked; drawMap(); if (S.show.iso) drawIso();
};
document.getElementById("tgShadow").onchange = (e) => {
  S.show.shadow = e.target.checked;
  document.getElementById("shadowHour").hidden = !S.show.shadow;
  document.getElementById("shadowLbl").hidden = !S.show.shadow;
  drawMap(); if (S.show.iso) drawIso();
};
document.getElementById("shadowHour").oninput = (e) => {
  S.shadowHour = parseFloat(e.target.value);
  const h = Math.floor(S.shadowHour), m = S.shadowHour % 1 ? "30" : "00";
  document.getElementById("shadowLbl").textContent = `${h}:${m}`;
  drawMap(); if (S.show.iso) drawIso();
};
document.getElementById("tgZoning").onchange = (e) => {
  const vis = e.target.checked ? "visible" : "none";
  map.setLayoutProperty("zoning-fill", "visibility", vis);
  map.setLayoutProperty("zoning-line", "visibility", vis);
};

// Broadway case study: view cones v8 — faded cones, one popup per viewpoint listing all its views (with the City's photos), sightlines to the mountains
// each view frames (peaks.geojson, scripts/fetch_peaks.py) and an optional 3D terrain view
let VC_LOADED = false, vcHideT = null, VC_PEAKS = null, VC_ON = false, TERRAIN_ON = false;
const VC_IDS = ["vc-fade", "vc-lines", "vc-sight", "vc-apex"];
const vcEsc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const vcPopup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, maxWidth: "320px", offset: 10 });
function vcGroupHtml(p, views) {           // a viewpoint with several protected views (e.g. Queen Elizabeth Park: four)
  const origin = p.origin || (views[0] && views[0].view_cone_name) || "this viewpoint";
  return `<div style="font-size:12.5px;line-height:1.4">` +
    (p.context_photo ? `<img src="${vcEsc(p.context_photo)}" alt="${vcEsc(p.context_caption || origin)}" loading="lazy" referrerpolicy="no-referrer" ` +
      `style="display:block;width:100%;height:auto;border-radius:6px;margin:0 0 3px" onerror="this.style.display='none'">` : "") +
    `<b>${views.length} protected views from ${vcEsc(origin)}</b>` +
    views.map((v) => `<div style="display:flex;gap:7px;align-items:flex-start;margin-top:6px">` +
      (v.photo ? `<img src="${vcEsc(v.photo)}" alt="" loading="lazy" referrerpolicy="no-referrer" style="width:64px;height:44px;object-fit:cover;border-radius:4px;flex:none" onerror="this.style.display='none'">` : "") +
      `<div><b>View ${vcEsc(v.view_number)}</b> · ${vcEsc(v.view_cone_name)}<br><span class="dim">${vcEsc(v.official_subject || v.subject || v.description)}</span></div></div>`).join("") +
    `<div style="margin-top:6px">No part of a building may enter a cone; minor rooftop elements up to 2 m (Public Views Guidelines §3.1.1, §3.1.5).</div>` +
    (p.context_photo || views.some((v) => v.photo) ? `<div class="dim" style="font-size:11px">Photos: City of Vancouver</div>` : "") +
    (p.url ? `<a href="${vcEsc(p.url)}" target="_blank" rel="noopener">City page for these views ↗</a>` : "") + `</div>`;
}
function vcViewHtml(p) {
  let views = [];
  try { views = JSON.parse(p.views || "[]"); } catch (_) { views = []; }
  if (views.length > 1) return vcGroupHtml(p, views);
  let peaks = [];
  try { peaks = JSON.parse(p.peaks || "[]"); } catch (_) { peaks = []; }
  return `<div style="font-size:12.5px;line-height:1.4">` +
    (p.photo ? `<img src="${vcEsc(p.photo)}" alt="${vcEsc(p.photo_caption || "Protected view " + p.view_number)}" loading="lazy" referrerpolicy="no-referrer" ` +
      `style="display:block;width:100%;height:auto;border-radius:6px;margin:0 0 3px" onerror="this.style.display='none';this.nextElementSibling.style.display='none'">` +
      `<div class="dim" style="font-size:11px;margin-bottom:6px">${vcEsc(p.photo_caption || "")}${p.photo_caption ? " · " : ""}Photo: City of Vancouver</div>` : "") +
    `<b>View ${vcEsc(p.view_number)} · ${vcEsc(p.view_cone_name)}</b>` +
    `<br>${vcEsc(p.description)}` +
    (p.origin ? `<div class="dim" style="margin-top:3px">From: ${vcEsc(p.origin)}<br>Subject: ${vcEsc(p.official_subject)} · protected ${vcEsc(p.approved)}</div>` : "") +
    (peaks.length ? `<div style="margin-top:5px">${peaks.map((k) => `▲ <b>${vcEsc(k.name)}</b>` +
      `${k.ele != null ? ` · ${Number(k.ele).toLocaleString()} m` : ""} · ${vcEsc(k.km)} km away`).join("<br>")}</div>` : "") +
    `<div style="margin-top:5px">No part of a building may enter the cone; minor rooftop elements up to 2 m (Public Views Guidelines §3.1.1, §3.1.5).</div>` +
    `<div class="dim">The cone's height limit is not published in the guidelines or Open Data, so it is not computed here.</div>` +
    (p.url ? `<a href="${vcEsc(p.url)}" target="_blank" rel="noopener">City page for this view ↗</a>` : "") + `</div>`;
}
function vcShow(lngLat, html) {
  clearTimeout(vcHideT);
  vcPopup.setLngLat(lngLat).setHTML(html).addTo(map);
  const el = vcPopup.getElement();
  if (el && !el._vcHooked) {            // the popup stays while the pointer is on it, so its link can be clicked
    el._vcHooked = true;
    el.addEventListener("mouseenter", () => clearTimeout(vcHideT));
    el.addEventListener("mouseleave", () => vcPopup.remove());
  }
}
const vcHideSoon = () => { clearTimeout(vcHideT); vcHideT = setTimeout(() => vcPopup.remove(), 350); };
const VC_EMPTY = { type: "FeatureCollection", features: [] };
function vcAddLayers(vc) {
  VC_PEAKS = vc.peaks || null;
  map.addSource("vc-fade", { type: "geojson", data: vc.fade });
  map.addSource("vc-cones", { type: "geojson", data: vc.cones });
  map.addSource("vc-apex", { type: "geojson", data: vc.apex });
  map.addSource("vc-sight", { type: "geojson", data: vc.sightlines || VC_EMPTY });
  map.addLayer({ id: "vc-fade", type: "fill", source: "vc-fade", paint: { "fill-color": "#6a3d9a", "fill-opacity": 0.06 } });
  map.addLayer({ id: "vc-lines", type: "line", source: "vc-cones",
    paint: { "line-color": "#6a3d9a", "line-width": 0.8, "line-opacity": 0.4 } });
  map.addLayer({ id: "vc-sight", type: "line", source: "vc-sight",
    paint: { "line-color": "#0f8a83", "line-width": 1.3, "line-opacity": 0.75, "line-dasharray": [3, 2] } });
  map.addLayer({ id: "vc-apex", type: "circle", source: "vc-apex",
    paint: { "circle-radius": ["+", 4, ["coalesce", ["get", "n"], 1]], "circle-color": "#4a1d7a", "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 } });
  map.on("mouseenter", "vc-apex", (ev) => {
    const f = ev.features && ev.features[0];
    if (!f) return;
    map.getCanvas().style.cursor = "pointer";
    vcShow(f.geometry.coordinates, vcViewHtml(f.properties || {}));
  });
  map.on("mouseleave", "vc-apex", () => { map.getCanvas().style.cursor = ""; vcHideSoon(); });
}
(function addViewConeToggle() {
  const toa = document.getElementById("tgToa");
  if (!toa || document.getElementById("tgViewCones")) return;
  const lab = document.createElement("label");
  const host = toa.closest ? toa.closest("label") : null;
  lab.className = host ? host.className : "";
  lab.innerHTML = '<input type="checkbox" id="tgViewCones"> view cones';
  if (host) host.after(lab);
  else (toa.nextSibling && toa.nextSibling.nodeType === 3 ? toa.nextSibling : toa).after(lab);
  document.getElementById("tgViewCones").onchange = async (e) => {
    if (e.target.checked && !VC_LOADED) {
      try {
        const r = await fetch("/api/viewcones");
        const vc = await r.json();
        if (!r.ok) throw new Error(vc.error || r.status);
        vcAddLayers(vc);
        VC_LOADED = true;
      } catch (err) {
        e.target.checked = false;
        alert("View cones unavailable: " + err.message);
        return;
      }
    }
    VC_ON = e.target.checked;
    const vis = VC_ON ? "visible" : "none";
    for (const id of VC_IDS) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", vis);
    if (!VC_ON) vcPopup.remove();
    vcSyncPeaks();
  };
  // 3D terrain: public Terrain Tiles on AWS (terrarium) with hillshading, contour lines (maplibre-contour,
  // generated in the browser from the same tiles) and labelled peaks. The massing is not drawn on the terrain.
  const tl = document.createElement("label");
  tl.className = lab.className;
  tl.title = "Shows the land and the North Shore mountains in 3D, with shading, contours and named peaks. The massing is not drawn on the terrain: turn this off when working on a site.";
  tl.innerHTML = '<input type="checkbox" id="tgTerrain"> 3D terrain';
  lab.after(tl);
  document.getElementById("tgTerrain").onchange = async (e) => {
    if (e.target.checked) {
      try { await vcTerrainOn(); }
      catch (err) { e.target.checked = false; alert("3D terrain unavailable: " + err.message); }
    } else vcTerrainOff();
  };
})();

const VC_DEM_TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
const VC_CONTOUR_JS = "https://cdn.jsdelivr.net/npm/maplibre-contour@0.1.1/dist/index.min.js";   // pinned
const VC_TERRAIN_IDS = ["vc-hillshade", "vc-contours", "vc-contour-labels"];
let vcPeakMarkers = [];
const vcLoadScript = (src) => new Promise((ok, fail) => {
  if (window.mlcontour) return ok();
  const s = document.createElement("script");
  s.src = src; s.onload = ok; s.onerror = () => fail(new Error("could not load " + src));
  document.head.appendChild(s);
});
// a font the basemap already serves, for the contour labels (text needs glyphs the style provides)
function vcStyleFont() {
  for (const l of map.getStyle().layers || []) {
    const f = l.layout && l.layout["text-font"];
    if (Array.isArray(f) && typeof f[0] === "string") return f;
  }
  return null;
}
async function vcTerrainOn() {
  let contourError = null, dem = null;
  try { await vcLoadScript(VC_CONTOUR_JS); }
  catch (err) { contourError = err.message; }
  if (!map.getSource("vc-dem")) {
    let tiles = [VC_DEM_TILES];
    if (!contourError) {
      try {
        dem = new mlcontour.DemSource({ url: VC_DEM_TILES, encoding: "terrarium", maxzoom: 13, worker: true });
        dem.setupMaplibre(maplibregl);
        tiles = [dem.sharedDemProtocolUrl];       // contours and terrain share one tile cache
      } catch (err) { contourError = err.message; dem = null; }
    }
    const demSrc = { type: "raster-dem", encoding: "terrarium", tileSize: 256, maxzoom: 13, tiles,
      attribution: "Terrain Tiles on AWS (Mapzen; USGS, NRCan and others)" };
    map.addSource("vc-dem", demSrc);                 // terrain
    map.addSource("vc-dem-hs", { ...demSrc });       // hillshade (a separate source, as MapLibre advises)
    const under = map.getLayer("zoning-fill") ? "zoning-fill" : undefined;
    map.addLayer({ id: "vc-hillshade", type: "hillshade", source: "vc-dem-hs",
      paint: { "hillshade-exaggeration": 0.6, "hillshade-shadow-color": "#4f5462", "hillshade-highlight-color": "#ffffff" } }, under);
    if (dem) {
      try {
        map.addSource("vc-contour-src", { type: "vector", maxzoom: 15, tiles: [dem.contourProtocolUrl({
          thresholds: { 9: [500, 1000], 11: [100, 500], 13: [50, 250], 15: [20, 100] },
          contourLayer: "contours", elevationKey: "ele", levelKey: "level", extent: 4096, buffer: 1 })] });
        const over = map.getLayer("vc-fade") ? "vc-fade" : undefined;
        map.addLayer({ id: "vc-contours", type: "line", source: "vc-contour-src", "source-layer": "contours",
          paint: { "line-color": "#7a5c3e", "line-opacity": ["match", ["get", "level"], 1, 0.8, 0.45],
                   "line-width": ["match", ["get", "level"], 1, 1.2, 0.6] } }, over);
        const font = vcStyleFont();
        if (font) map.addLayer({ id: "vc-contour-labels", type: "symbol", source: "vc-contour-src", "source-layer": "contours",
          filter: [">", ["get", "level"], 0],
          layout: { "symbol-placement": "line", "text-size": 10, "text-font": font,
                    "text-field": ["concat", ["number-format", ["get", "ele"], {}], " m"] },
          paint: { "text-color": "#6b4f33", "text-halo-color": "#ffffff", "text-halo-width": 1.2 } }, over);
      } catch (err) { contourError = err.message; }
    }
    if (contourError) console.warn("view cones: contour lines unavailable:", contourError);
    vcTerrainOn.error = contourError;
  }
  for (const id of VC_TERRAIN_IDS) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "visible");
  map.setTerrain({ source: "vc-dem", exaggeration: 1.5 });
  TERRAIN_ON = true;
  await vcSyncPeaks();
  map.easeTo({ center: [-123.105, 49.315], zoom: 11.2, pitch: 72, bearing: 0, duration: 1200 });
  flashHint(vcTerrainOn.error
    ? `3D terrain on with shading, but contour lines could not load (${vcEsc(vcTerrainOn.error)}). See the browser console.`
    : "3D terrain on: shading, contour lines and named peaks. The massing is not drawn on the terrain, so turn it off when working on a site.");
}
function vcTerrainOff() {
  map.setTerrain(null);
  TERRAIN_ON = false;
  for (const id of VC_TERRAIN_IDS) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
  vcSyncPeaks();
}
// peak labels stay on the map while view cones or 3D terrain is on. They are a MapLibre symbol layer, so the
// map's label engine keeps them from overlapping: each label tries several positions around its peak and is
// left out where none is free (higher peaks win); every peak keeps its dot.
const VC_PEAK_IDS = ["vc-peak-dot", "vc-peak-label"];
let VC_PEAK_DOM = false;
function vcPeakData(peaks) {
  return { type: "FeatureCollection", features: ((peaks && peaks.features) || [])
    .filter((f) => /Mount|Peak|Lion|Mountain/.test((f.properties && f.properties.name) || ""))   // not City Hall
    .map((f) => {
      const p = f.properties || {}, [lng, lat] = f.geometry.coordinates, ele = p.ele == null || p.ele === "null" ? null : Number(p.ele);
      return { type: "Feature", geometry: f.geometry, properties: { name: p.name, ele: ele == null ? 0 : ele,
        title: `${p.name}${ele == null ? "" : ` · ${ele.toLocaleString()} m`}`,
        sub: `\n${lat.toFixed(4)}° N, ${Math.abs(lng).toFixed(4)}° W` } };
    }) };
}
async function vcEnsurePeakLayers() {
  if (map.getSource("vc-peaklbl")) return;
  let peaks = VC_PEAKS;
  if (!peaks) {
    const r = await fetch("/api/viewcones");
    if (!r.ok) return;
    peaks = VC_PEAKS = (await r.json()).peaks || null;
  }
  map.addSource("vc-peaklbl", { type: "geojson", data: vcPeakData(peaks) });
  map.addLayer({ id: "vc-peak-dot", type: "circle", source: "vc-peaklbl",
    paint: { "circle-radius": 4, "circle-color": "#ffffff", "circle-stroke-color": "#0f8a83", "circle-stroke-width": 2 } });
  const font = vcStyleFont();
  if (!font) { VC_PEAK_DOM = true; return; }        // no basemap font: fall back to the DOM labels
  map.addLayer({ id: "vc-peak-label", type: "symbol", source: "vc-peaklbl",
    layout: {
      "text-field": ["format", ["get", "title"], { "font-scale": 1.0 }, ["get", "sub"], { "font-scale": 0.78 }],
      "text-font": font, "text-size": 12.5, "text-line-height": 1.15, "text-max-width": 30,
      "text-variable-anchor": ["bottom", "top", "left", "right", "bottom-left", "bottom-right", "top-left", "top-right"],
      "text-radial-offset": 0.7, "text-justify": "auto",
      "symbol-sort-key": ["-", 0, ["get", "ele"]],          // higher peaks are placed first
      "text-allow-overlap": false, "text-ignore-placement": false, "text-padding": 4 },
    paint: { "text-color": "#24183a", "text-halo-color": "rgba(255,255,255,0.95)", "text-halo-width": 1.8 } });
}
async function vcSyncPeaks() {
  const on = VC_ON || TERRAIN_ON;
  if (on) await vcEnsurePeakLayers();
  for (const id of VC_PEAK_IDS) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
  if (VC_PEAK_DOM) {
    if (on) { if (!vcPeakMarkers.length) await vcShowPeaks(); }
    else { vcPeakMarkers.forEach((m) => m.remove()); vcPeakMarkers = []; }
  }
}
// peak labels as map markers: they stand on the terrain and need no basemap font
async function vcShowPeaks() {
  vcPeakMarkers.forEach((m) => m.remove());
  vcPeakMarkers = [];
  let peaks = VC_PEAKS;
  if (!peaks) {                                    // view cones not loaded: fetch just for the peaks
    const r = await fetch("/api/viewcones");
    if (!r.ok) return;
    peaks = VC_PEAKS = (await r.json()).peaks || null;
  }
  for (const f of (peaks && peaks.features) || []) {
    const p = f.properties || {}, [lng, lat] = f.geometry.coordinates;
    if (!/Mount|Peak|Lion|Mountain/.test(p.name || "")) continue;     // mountains only (not City Hall)
    const el = document.createElement("div");
    el.style.cssText = "background:rgba(255,255,255,.92);border:1px solid #4a1d7a;border-radius:4px;padding:2px 6px;" +
      "font:11px/1.25 Inter,system-ui,sans-serif;color:#2b1a40;white-space:nowrap;pointer-events:none;box-shadow:0 1px 3px rgba(0,0,0,.25)";
    el.innerHTML = `▲ <b>${vcEsc(p.name)}</b>${p.ele != null ? ` · ${Number(p.ele).toLocaleString()} m` : ""}` +
      `<br><span style="color:#6b6478">${lat.toFixed(4)}° N, ${Math.abs(lng).toFixed(4)}° W</span>`;
    vcPeakMarkers.push(new maplibregl.Marker({ element: el, anchor: "bottom", offset: [0, -4] }).setLngLat([lng, lat]).addTo(map));
  }
}

// Broadway case study: exploratory massing toggle. OFF by default, so unreviewed districts still read as WIP
// (one basic volume) unless the user opts in. Options are DDG-based and NOT rule-checked.
(function addExploratoryToggle() {
  const after = document.getElementById("tgViewCones") || document.getElementById("tgToa");
  if (!after || document.getElementById("tgExplore")) return;
  const host = after.closest ? after.closest("label") : null;
  const lab = document.createElement("label");
  lab.className = host ? host.className : "";
  lab.title = "Adds exploratory podium + tower, mid-rise and low-rise massing for unreviewed districts. Not rule-checked.";
  lab.innerHTML = '<input type="checkbox" id="tgExplore"> exploratory massing';
  if (host) host.after(lab); else after.after(lab);
  document.getElementById("tgExplore").onchange = (e) => {
    S.show.exploratory = e.target.checked;
    if (S.site && !deterministicEngine(S.site.district)) { renderPanel(); computeScenarios(); }
  };
})();

// Broadway case study: display-only overlay layers, lazy-loaded from /api/broadway/layer/<id>.
// Mirrors research/analyses/broadway-extension/scripts/build_view.py, plus Indigenous lands.
const BW_ESC = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const BW_LAYERS = [
  { id: "plan-area", label: "Broadway Plan area", swatch: "#1d3557",
    layers: [{ type: "line", paint: { "line-color": "#1d3557", "line-width": 2, "line-dasharray": [3, 2] } }],
    hover: (p) => `<b>${BW_ESC(p.name || "Broadway Plan area")}</b>` },
  { id: "stations", label: "Stations (incl. extension)", swatch: "#e07a00",
    layers: [{ type: "circle", paint: {
      "circle-radius": 6, "circle-stroke-width": 2, "circle-stroke-color": "#111",
      "circle-color": ["match", ["get", "status"], "existing", "#ffffff", "#e07a00"] } }],
    hover: (p) => `<b>${BW_ESC(p.name)}</b><br>${BW_ESC(p.line)} · ${BW_ESC(p.status)}` +
      (p.note && p.note !== "null" ? `<br><span class="dim">${BW_ESC(p.note)}</span>` : "") +
      `<br><span class="dim">approximate position (model/stations.json)</span>` },
  { id: "subway-line", label: "Broadway Subway route (schematic)", swatch: "#e07a00",
    layers: [{ type: "line", filter: ["==", ["get", "status"], "existing"],
               paint: { "line-color": "#2563eb", "line-width": 3, "line-opacity": 0.8 } },
             { type: "line", filter: ["==", ["get", "status"], "extension"],
               paint: { "line-color": "#e07a00", "line-width": 3.5, "line-dasharray": [2, 1] } }],
    hover: (p) => `<b>${BW_ESC(p.name)}</b><br><span class="dim">${BW_ESC(p.stops)}<br>schematic: straight lines between approximate station positions, not the tunnel alignment</span>` },
  { id: "transit-lines", label: "Rapid transit lines", swatch: "#2563eb",
    layers: [{ type: "line", paint: { "line-color": "#2563eb", "line-width": 2.5, "line-opacity": 0.7 } }],
    hover: (p) => `<b>${BW_ESC(p.line || "Rapid transit")}</b>` },
  { id: "floodplain", label: "Designated floodplain", swatch: "#2b6cb0",
    layers: [{ type: "fill", paint: { "fill-color": "#2b6cb0", "fill-opacity": 0.22 } },
             { type: "line", paint: { "line-color": "#2b6cb0", "line-width": 1 } }],
    hover: (p) => `<b>Floodplain</b><br>${BW_ESC(p.name || "")}` },
  { id: "heritage", label: "Heritage register", swatch: "#b8860b",
    layers: [{ type: "circle", paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 13, 2, 17, 5],
      "circle-color": "#b8860b", "circle-stroke-color": "#fff", "circle-stroke-width": 0.8 } }],
    hover: (p) => {
      // most register entries have no building name: the City data says "N/A", so the address leads
      const blank = (v) => v == null || /^\s*(n\/?a|none|unknown|-)?\s*$/i.test(String(v));
      const yes = (v) => /^y/i.test(String(v ?? ""));
      const addr = [p.streetnumber, p.streetname].filter((v) => !blank(v)).join(" ");
      const name = blank(p.buildingnamespecifics) ? "" : String(p.buildingnamespecifics);
      const group = blank(p.evaluationgroup) ? "" : `evaluation group ${BW_ESC(p.evaluationgroup)} · `;
      const legal = [[p.municipaldesignationm, "designation by-law"], [p.heritagerevitalizationagreementh, "heritage revitalization agreement"],
        [p.heritageconservationcovenanthc, "conservation covenant"], [p.provincialdesignationp, "provincial designation"],
        [p.federaldesignationf, "federal designation"]].filter(([v]) => yes(v)).map(([, t]) => t);
      const status = legal.length
        ? `<b>Protected</b> (${legal.join(", ")}): must be kept; no demolition or façade-only retention (Broadway Plan §18.2.3). A project that conserves it can be considered for up to 10% extra FSR (§18.2.4).`
        : `<b>Listed, not protected</b>: retention is encouraged, not required. Keeping it, upgrading it and protecting it can earn up to 10% extra FSR (Broadway Plan §18.2.4).`;
      return `<b>${BW_ESC(name || addr || "Heritage register site")}</b>` +
        (name && addr ? `<br>${BW_ESC(addr)}` : "") +
        `<br><span class="dim">${group}Vancouver Heritage Register${yes(p.heritageconservationareaca) ? " · in a heritage conservation area" : ""}</span>` +
        `<br><span style="font-size:11.5px">${status}</span>`;
    } },
  { id: "heritage-areas", label: "Heritage areas (estimated)", swatch: "#8a5a00",
    // the 18 heritage context areas of the Broadway Plan (June 2025), outlined from the street names in
    // each description (scripts/build_heritage_areas.py) — estimates, not the City's boundaries
    layers: [{ type: "fill", paint: { "fill-color": "#b8860b", "fill-opacity": 0.12 } },
             { type: "line", paint: { "line-color": "#8a5a00", "line-width": 1.4, "line-dasharray": [3, 1.5] } }],
    hover: (p) => `<b>${BW_ESC(p.number)}. ${BW_ESC(p.name)}</b>` +
      `<br><span style="font-size:11.5px">A heritage context area adds no density by itself. It marks a concentration of heritage ` +
      `where keeping heritage sites is a priority (Broadway Plan §18.3), and its statement describes the character new ` +
      `buildings sit in. The up-to-10% FSR bonus (§18.2.4) belongs to individual register-listed buildings that are kept, ` +
      `upgraded and protected, inside or outside these areas: turn on "Heritage register" to see them.</span>` +
      `<br><span class="dim">outline estimated from street names (${BW_ESC(p.method)})${p.note ? " · " + BW_ESC(p.note) : ""} · ` +
      `Heritage Context Statements (June 2025), pp.${BW_ESC(p.pdf_pages)}</span>` },
  { id: "reserves", label: "First Nations reserves", swatch: "#8b3a1a",
    layers: [{ type: "fill", paint: { "fill-color": "#c0622f", "fill-opacity": 0.25 } },
             { type: "line", paint: { "line-color": "#8b3a1a", "line-width": 1.6 } }],
    hover: (p) => `<b>${BW_ESC(p.name)}</b> · ${BW_ESC(p.type)}<br>${BW_ESC(p.nation)}` +
      `<br><span class="dim">boundary accuracy: ${BW_ESC(p.accuracy)} · NRCan CLSS</span>` },
  { id: "territories", label: "Traditional territories", swatch: "#6b8e23",
    // very light fill: the 3 host-Nation territories all overlap Broadway, so 0.04 each stacks to ~11%
    layers: [{ type: "fill", paint: { "fill-color": "#7fb04a", "fill-opacity": 0.04 } },
             { type: "line", paint: { "line-color": "#556b2f", "line-width": 1.4, "line-dasharray": [2, 2] } }],
    // host Nations (the City's government-to-government partners) first, then the rest
    sort: (p) => (/Musqueam|Squamish|Tsleil-Waututh/.test(p.name) ? 0 : 1),
    hover: (p) => `<b>${BW_ESC(p.name)}</b>` +
      (p.recognized_by ? `<br><span class="dim">recognized by ${BW_ESC(p.recognized_by)}</span>` : ""),
    head: (n) => `<div class="dim" style="margin-bottom:3px">${n} overlapping territories here</div>`,
    foot: `<div class="dim" style="margin-top:4px">Native Land Digital outlines; only Nations named by the City of Vancouver or
      New Westminster are shown. Not official or legal boundaries.</div>` },
];
const BW_LOADED = new Set();
const bwPopup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, maxWidth: "260px" });

async function bwToggle(def, on, box) {
  const ids = def.layers.map((_, i) => `bw-${def.id}-${i}`);
  if (on && !BW_LOADED.has(def.id)) {
    try {
      const r = await fetch(`/api/broadway/layer/${def.id}`);
      const gj = await r.json();
      if (!r.ok) throw new Error(gj.error || r.status);
      map.addSource(`bw-${def.id}`, { type: "geojson", data: gj });
      def.layers.forEach((l, i) => map.addLayer({ id: ids[i], source: `bw-${def.id}`, ...l }));
      // overlapping territories: list every feature under the cursor, not just the top one
      map.on("mousemove", ids[0], (e) => {
        const seen = new Set(), html = [];
        const feats = (e.features || []).map((f) => f.properties || {});
        if (def.sort) feats.sort((a, b) => def.sort(a) - def.sort(b));
        for (const p of feats) {
          const h = def.hover(p);
          if (!seen.has(h)) { seen.add(h); html.push(h); }
        }
        const body = def.foot  // compact list (territories): every name, one shared note
          ? (def.head ? def.head(html.length) : "") + html.join("<br>") + def.foot
          : html.slice(0, 4).join("<hr style='margin:4px 0;border:0;border-top:1px solid #ddd'>");
        bwPopup.setLngLat(e.lngLat).setHTML(body).addTo(map);
      });
      map.on("mouseleave", ids[0], () => bwPopup.remove());
      BW_LOADED.add(def.id);
    } catch (err) {
      box.checked = false;
      alert(`${def.label} unavailable: ${err.message}`);
      return;
    }
  }
  for (const id of ids) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
  if (!on) bwPopup.remove();
}

(function addBroadwayLayerMenu() {
  const bar = document.querySelector(".mapToggles");
  if (!bar || document.getElementById("bwLayers")) return;
  const d = document.createElement("details");
  d.id = "bwLayers";
  d.className = "protoMenu featMenu";   // same dropdown as Nearby / Citywide features
  d.innerHTML = `<summary title="Broadway case study overlays (display only, not rule-checked)">Broadway layers ▾</summary>
    <div class="glass featList">
      ${BW_LAYERS.map((l) => `<label><input type="checkbox" data-bw="${l.id}">
        <span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${l.swatch};margin:0 4px -1px 0"></span>${l.label}</label>`).join("")}
      <div class="dim small" style="max-width:240px;white-space:normal;margin-top:4px">Display only. Vancouver lies on the unceded
        territories of the xʷməθkʷəy̓əm (Musqueam), Sḵwx̱wú7mesh (Squamish) and səlilwətaɬ (Tsleil-Waututh) Nations.</div>
    </div>`;
  const city = document.getElementById("cityMenu");
  if (city) city.after(d); else bar.insertBefore(d, document.getElementById("tgPlan"));
  d.querySelectorAll("input[data-bw]").forEach((box) => {
    const def = BW_LAYERS.find((l) => l.id === box.dataset.bw);
    box.onchange = () => bwToggle(def, box.checked, box);
  });
})();

// Case studies (casestudy.js, casestudy.css): a button per bundle in data/casestudies/, e.g. "Broadway Plan comparisons"
(function loadCaseStudies() {
  if (document.getElementById("cs-script")) return;
  const css = document.createElement("link");
  css.rel = "stylesheet"; css.href = "/casestudy.css";
  document.head.appendChild(css);
  const s = document.createElement("script");
  s.id = "cs-script"; s.src = "/casestudy.js"; s.defer = true;
  document.head.appendChild(s);
})();

// Plan hub (planhub.js): plan tools (Broadway layers, view cones, comparisons) move from the toolbar into each plan's panel
(function loadPlanHub() {
  if (document.getElementById("hub-script")) return;
  const s = document.createElement("script");
  s.id = "hub-script"; s.src = "/planhub.js"; s.defer = true;
  document.head.appendChild(s);
})();

// Massing numbers (massing_panel.js): units, people, jobs, students, childcare, trips and parking for a massing
(function loadMassingNumbers() {
  ["massing_metrics.js", "typology_massing.js", "massing_panel.js"].forEach((f) => {
    if (document.querySelector(`script[data-duf="${f}"]`)) return;
    const s = document.createElement("script");
    s.src = "/" + f; s.async = false; s.dataset.duf = f;
    document.head.appendChild(s);
  });
})();

// Viewpoint photos (viewphoto.js): the City page's first photo, clickable, at the top of each viewpoint popup
(function () { if (document.querySelector('script[src="/viewphoto.js"]')) return; const s = document.createElement("script"); s.src = "/viewphoto.js"; document.head.appendChild(s); })();

// TOA rings overlay
let TOA_DATA = null;
document.getElementById("tgToa").onchange = async (e) => {
  S.show.toa = e.target.checked;
  if (S.show.toa && !TOA_DATA) TOA_DATA = await (await fetch("/api/toa")).json();
  drawMap();
};

function toaLayers() {
  if (!S.show.toa || !TOA_DATA) return [];
  const pts = [];
  for (const kind of ["rail", "bus"]) {
    for (const st of TOA_DATA[kind]) {
      for (const t of TOA_DATA.tiers[kind]) {
        pts.push({ pos: [st.lng, st.lat], r: t.max_dist_m, kind, name: st.name });
      }
    }
  }
  return [
    new deck.ScatterplotLayer({
      id: "toa-rings", data: pts, getPosition: (d) => d.pos, getRadius: (d) => d.r,
      radiusUnits: "meters", stroked: true, filled: false,
      getLineColor: (d) => d.kind === "rail" ? [37, 99, 235, 130] : [147, 51, 234, 130],
      getLineWidth: 1.6, lineWidthUnits: "pixels",
    }),
    new deck.ScatterplotLayer({
      id: "toa-stations", data: pts.filter((p) => p.r === 200),
      getPosition: (d) => d.pos, getRadius: 22, radiusUnits: "meters",
      getFillColor: (d) => d.kind === "rail" ? [37, 99, 235, 220] : [147, 51, 234, 220],
    }),
  ];
}

// ------------------------------------------------------------ export / Rhino
function buildOBJ(sc) {
  // metric, z-up, metres; each face fan-triangulated
  let v = 0;
  const lines = ["# Decoding Urban Form scenario export", `# ${S.site?.parcel?.address || ""} · ${S.site?.district_full || ""}`,
                 `# scenario: ${sc.label} · GFA ${sc.stats.gfa_m2} m2 · FSR ${sc.stats.fsr_achieved}`,
                 "# units: metres, z-up (Rhino: import as metres)", "o massing"];
  if (sc.relaxation) lines.splice(3, 0, `# basis: ${sc.tagline} — not as of right`);
  if (S.site?.merge) lines.splice(2, 0,
    `# premise: ${S.site.merge.premise} Components: ${S.site.merge.addresses.join(" | ")}`);
  for (const f of sc.faces) {
    const ring = f.ring.map(center0);
    ring.forEach((p) => lines.push(`v ${p[0].toFixed(3)} ${p[1].toFixed(3)} ${p[2].toFixed(3)}`));
    for (let i = 2; i < ring.length; i++) lines.push(`f ${v + 1} ${v + i} ${v + i + 1}`);
    v += ring.length;
  }
  return lines.join("\n");
}

function download(name, text, mime = "text/plain") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name;
  a.click();
}

document.getElementById("btnObj").onclick = () => {
  const sc = S.scenarios?.scenarios?.[S.selected];
  if (!sc) return;
  const base = `urban_form_${S.site.district}_${sc.id}`;
  download(base + ".obj", buildOBJ(sc));
  download(base + ".json", JSON.stringify({
    site: { address: S.site.parcel.address, district: S.site.district_full,
            lot_m: [S.site.lot_width_m, S.site.lot_depth_m], parcel_lnglat: S.site.parcel.coords },
    params: S.params, rules_source: S.site.rules.source,
    provisions: S.site.rules.provisions, scenario: { id: sc.id, label: sc.label, stats: sc.stats, ...scenarioBasis(sc) },
  }, null, 1), "application/json");
};

document.getElementById("btnRhino").onclick = async (e) => {
  const sc = S.scenarios?.scenarios?.[S.selected];
  if (!sc) return;
  await fetch("/api/publish", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({
      site: { address: S.site.parcel.address, district: S.site.district_full,
              parcel_lnglat: S.site.parcel.coords, click: S.site.click },
      params: S.params, provisions: S.site.rules.provisions,
      scenario: { id: sc.id, label: sc.label, stats: sc.stats, ...scenarioBasis(sc),
                  faces_metric: sc.faces, origin_offset: S.c0 },
    }),
  });
  e.target.textContent = "✓ published — GH polls /api/current";
  setTimeout(() => { e.target.textContent = "→ Send to Rhino"; }, 2500);
};

// --------------------------------------------------------------------- chat
const msgs = document.getElementById("msgs");
document.getElementById("chatToggle").onclick = () =>
  document.getElementById("chat").classList.toggle("collapsed");

function addMsg(text, who) {
  const d = document.createElement("div");
  d.className = "msg " + who;
  d.innerHTML = text.replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/\[([A-Z0-9][A-Z0-9\-]*\s*§[^\]]+)\]/g, '<span class="cite">[$1]</span>')
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
  msgs.appendChild(d);
  msgs.scrollTop = msgs.scrollHeight;
  return d;
}
addMsg("Hi — click a site, then ask about its zoning. I cite provisions and flag what's conditional vs outright.", "bot");

const PROVIDERS = {
  anthropic: { label: "Anthropic (Claude)", model: "claude-sonnet-5", needsKey: true, baseUrl: null },
  deepseek: { label: "DeepSeek (~20× cheaper)", model: "deepseek-chat", needsKey: true, baseUrl: "https://api.deepseek.com/v1" },
  ollama: { label: "Ollama (local, free, private)", model: "qwen2.5:7b", needsKey: false, baseUrl: "http://127.0.0.1:11434/v1" },
  openai_compat: { label: "Custom (OpenAI-compatible)", model: "", needsKey: true, baseUrl: "" },
};

// BYOK (public deployment): the key lives only in this browser's localStorage and is
// resent with each model request; the server validates, relays, and never stores it.
const CHAT_CFG_STORE = "zl_chat_cfg";
let CHAT_BYOK = false;
let CHAT_CFG = null; // {provider, model, base_url, api_key} — session copy in BYOK mode

function chatProviderCfg() {
  return CHAT_BYOK && CHAT_CFG ? CHAT_CFG : undefined;
}
window.__zlProviderCfg = chatProviderCfg; // r11.js and plan.js attach this to model calls

function chatHeadline(provider, model) {
  document.querySelector(".chatHead span").textContent =
    `Zoning assistant · ${provider}${model ? " / " + model : ""}`;
}

async function checkChatReady() {
  try {
    const st = await (await fetch("/api/chat/status")).json();
    CHAT_BYOK = !!st.byok;
    if (CHAT_BYOK) {
      try { CHAT_CFG = JSON.parse(localStorage.getItem(CHAT_CFG_STORE)); } catch (_) { CHAT_CFG = null; }
      if (CHAT_CFG?.api_key || CHAT_CFG?.base_url) chatHeadline(CHAT_CFG.provider, CHAT_CFG.model);
      else showProviderCard();
      return;
    }
    if (!st.ready) showProviderCard();
    else chatHeadline(st.provider, st.model);
  } catch (_) {}
}

function showProviderCard() {
  const card = document.createElement("div");
  card.className = "keyCard";
  // Ollama points at the visitor's localhost, which a hosted server cannot reach
  const providers = Object.entries(PROVIDERS).filter(([k]) => !(CHAT_BYOK && k === "ollama"));
  const kcText = CHAT_BYOK
    ? `Pick a model provider and paste your own API key. <b>Your key stays in this
      browser</b> (localStorage) — it is sent only with your own requests, relayed
      straight to the provider, and never stored on the server.`
    : `Pick a model provider. Keys stay on this machine and go only to the
      provider you choose. <b>Ollama runs fully local</b> — free and private
      (install from ollama.com, then <code>ollama pull qwen2.5:7b</code>).`;
  card.innerHTML = `
    <div class="kcTitle">Connect the assistant</div>
    <div class="kcText">${kcText}</div>
    <select id="provSel">${providers.map(([k, p]) =>
      `<option value="${k}">${p.label}</option>`).join("")}</select>
    <input type="text" id="modelIn" placeholder="model" autocomplete="off">
    <input type="text" id="baseIn" placeholder="base URL (…/v1)" autocomplete="off" hidden>
    <input type="password" id="keyIn" placeholder="API key" autocomplete="off">
    <label class="kcRemember"><input type="checkbox" id="keyRemember" checked>
      ${CHAT_BYOK ? "remember in this browser" : "remember on this machine"}</label>
    <button id="keyGo">Connect</button>
    <div id="keyErr" class="kcErr"></div>`;
  msgs.appendChild(card);
  msgs.scrollTop = msgs.scrollHeight;
  const sel = card.querySelector("#provSel");
  const sync = () => {
    const p = PROVIDERS[sel.value];
    card.querySelector("#modelIn").value = p.model;
    card.querySelector("#keyIn").hidden = !p.needsKey;
    card.querySelector("#baseIn").hidden = sel.value !== "openai_compat";
    if (p.baseUrl != null) card.querySelector("#baseIn").value = p.baseUrl;
  };
  sel.onchange = sync; sync();
  card.querySelector("#keyGo").onclick = async () => {
    const err = card.querySelector("#keyErr");
    err.textContent = "connecting…";
    try {
      const r = await fetch("/api/chat/config", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({
          provider: sel.value,
          model: card.querySelector("#modelIn").value.trim(),
          base_url: card.querySelector("#baseIn").value.trim(),
          key: card.querySelector("#keyIn").value.trim(),
          remember: card.querySelector("#keyRemember").checked,
        }),
      });
      const out = await r.json();
      if (out.ok) {
        if (CHAT_BYOK) {
          CHAT_CFG = {
            provider: sel.value,
            model: out.model || card.querySelector("#modelIn").value.trim() || null,
            base_url: card.querySelector("#baseIn").value.trim() || null,
            api_key: card.querySelector("#keyIn").value.trim() || null,
          };
          if (card.querySelector("#keyRemember").checked)
            localStorage.setItem(CHAT_CFG_STORE, JSON.stringify(CHAT_CFG));
        }
        card.remove();
        addMsg(`Connected ✓ ${out.provider} / ${out.model}${out.remembered ? " (remembered)" : ""}${CHAT_BYOK ? " (key stays in this browser)" : ""} — ask away.`, "bot");
        chatHeadline(out.provider, out.model);
        document.getElementById("chat").classList.remove("collapsed");
      } else { err.textContent = out.error || "failed"; }
    } catch (e) { err.textContent = "network error"; }
  };
}
checkChatReady();

document.getElementById("chatForm").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const inp = document.getElementById("chatIn");
  const q = inp.value.trim(); if (!q) return;
  inp.value = "";
  addMsg(q, "user");
  S.chat.push({ role: "user", content: q });
  const sc = S.scenarios?.scenarios?.[S.selected];
  const context = S.site ? {
    district: S.site.district, classification: S.site.classification,
    lot: `${S.site.lot_width_m}x${S.site.lot_depth_m}m`,
    rules: { source: S.site.rules.source, values: S.site.rules.values,
             provisions: S.site.rules.provisions, note: S.site.rules.note },
    current_params: S.params,
    selected_scenario: sc ? { label: sc.label, stats: sc.stats, ...scenarioBasis(sc) } : null,
  } : { note: "no site selected yet" };
  const holder = addMsg("…", "bot");
  try {
    const r = await fetch("/api/chat", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: S.chat, context, provider_cfg: chatProviderCfg() }),
    });
    const out = await r.json();
    holder.remove();
    addMsg(out.reply, "bot");
    S.chat.push({ role: "assistant", content: out.reply });
  } catch (err) { holder.remove(); addMsg("(network error)", "bot"); }
});

// engines menu — every district engine's standalone workbench (registered in
// districts/catalog.json, listed by /api/prototypes), opened in a new tab
fetch("/api/prototypes").then((r) => r.json()).then((list) => {
  document.getElementById("protoList").innerHTML = list.map((p) =>
    `<a href="${p.url}" target="_blank" rel="noopener">${hesc(p.label)}
      <span class="dim">${p.draft ? "draft" : p.status.includes("under-review") ? "under review" : "prototype"}</span></a>`).join("");
}).catch(() => { document.getElementById("engineMenu").hidden = true; });
// dev/QA handle — lets headless QA (gstack browse) drive the app; not a public API
window.__zl = { map, S, selectSite, mergeSite, beginMerge, setMode, drawMap, drawIso, iso: () => isoDeck };
