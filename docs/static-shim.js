/* Static (GitHub Pages) build of the Map Explorer: loaded before everything else by export_static.py.
 *
 * 1. The app asks for root paths ("/api/casestudy/x", "/planhub.js"); on Pages the site sits under /<repo>/, so every
 *    local request is moved under the site's own folder.
 * 2. Answers that never change were saved as files by the export: api/... -> api/....json.
 * 3. Viewpoint photos come from the saved cache. Anything that needs the live server (parcel analysis, the building
 *    editor, the zoning assistant, plans you draw) gets a short note instead of an error.
 */
(function () {
  "use strict";
  const BASE = new URL(".", document.baseURI).pathname;               // e.g. "/decoding-urban-form-vancouver/"
  const SAVED = /^(api\/(casestudies|casestudy\/[a-z0-9-]+|broadway\/(layer\/[a-z-]+|layer-stats|viewcone-lots|plan-views)|viewcones|massing\/rates|toa|current|plans|plan-districts|prototypes|chat\/status|fabric\/grid))$/;
  const local = (u) => typeof u === "string" && u.startsWith("/") && !u.startsWith("//");
  const fix = (u) => (local(u) && !u.startsWith(BASE) ? BASE + u.slice(1) : u);

  // ---- scripts, images, styles created by the app with root paths
  for (const [Cls, prop] of [[HTMLScriptElement, "src"], [HTMLImageElement, "src"], [HTMLLinkElement, "href"], [HTMLSourceElement, "src"]]) {
    const d = Object.getOwnPropertyDescriptor(Cls.prototype, prop);
    if (!d || !d.set) continue;
    Object.defineProperty(Cls.prototype, prop, { configurable: true, enumerable: d.enumerable, get: d.get, set(v) { d.set.call(this, fix(v)); } });
  }
  const setAttr = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (k, v) { return setAttr.call(this, k, (k === "src" || k === "href") ? fix(v) : v); };

  // ---- the note shown once when something needs the full app
  let noted = false;
  function note() {
    if (noted) return; noted = true;
    const el = document.createElement("div");
    el.className = "static-note";
    el.innerHTML = 'This public version shows the plans: Broadway and Cambie, their comparisons, Build your own plan and the examples. ' +
      'Parcel analysis, the building editor and the zoning assistant need the full app (run it locally, see the README). <button type="button">OK</button>';
    el.querySelector("button").onclick = () => el.remove();
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 12000);
  }
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });

  let photos = null;
  async function photo(u) {
    if (!photos) { try { photos = await (await origFetch(BASE + "api/view-photo-cache.json")).json(); } catch (_) { photos = {}; } }
    return json(photos[u] || {});
  }

  const origFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const url = typeof input === "string" ? input : (input && input.url) || String(input);
    const method = ((init && init.method) || (input && input.method) || "GET").toUpperCase();
    const abs = new URL(url, location.href);
    if (abs.origin !== location.origin) return origFetch(input, init);
    let path = abs.pathname.startsWith(BASE) ? abs.pathname.slice(BASE.length) : abs.pathname.replace(/^\//, "");
    if (path === "api/view-photo") return photo(abs.searchParams.get("url") || "");
    if (path === "api/broadway/lot-flags") return json({});
    if (path === "api/chat/status") return json({ ready: false, byok: false, static: true });
    if (path.startsWith("api/") || path.startsWith("sources/")) {
      if (method !== "GET" || !SAVED.test(path)) { note(); return json({ error: "Not available in the public version: run the full app locally.", static: true }, 503); }
      return origFetch(BASE + path + ".json", init && { ...init, method: "GET" });
    }
    return origFetch(BASE + path + abs.search, init);
  };
})();
