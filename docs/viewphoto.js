/* Viewpoint popups: the City page's first photo as a clickable preview at the top of the popup.
 * Watches for map popups that link to a vancouver.ca public-view page, asks the server for that page's first photo
 * (GET /api/view-photo?url=..., cached), and puts it at the top as a link to the page. A photo the popup already
 * shows is made clickable the same way. */
(function () {
  "use strict";
  const cache = {};
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  async function photo(url) {
    if (!cache[url]) cache[url] = fetch("/api/view-photo?url=" + encodeURIComponent(url)).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    return cache[url];
  }
  function linkify(img, url) {                       // an image already in the popup becomes a link to the page
    if (img.closest("a")) return;
    const a = document.createElement("a");
    a.href = url; a.target = "_blank"; a.rel = "noopener"; a.title = "Open the City's page";
    img.parentNode.insertBefore(a, img); a.appendChild(img);
  }
  async function enhance(content) {
    const link = content.querySelector('a[href*="vancouver.ca"][href*="view"]');
    if (!link || content.dataset.vp) return;
    content.dataset.vp = "1";
    const url = link.href, first = content.querySelector("img");
    if (first) { linkify(first, url); return; }
    const p = await photo(url);
    if (!p || !p.img || !content.isConnected) return;
    const box = document.createElement("a");
    box.href = url; box.target = "_blank"; box.rel = "noopener"; box.className = "vp-prev"; box.title = "Open the City's page";
    box.innerHTML = `<img src="${esc(p.img)}" alt="${esc(p.caption || "Protected view")}" loading="lazy" referrerpolicy="no-referrer">` +
      `<span>${esc(p.caption || "City of Vancouver photo")} ↗</span>`;
    box.querySelector("img").onerror = () => box.remove();
    content.insertBefore(box, content.firstChild);
  }
  new MutationObserver((muts) => {
    for (const m of muts) for (const n of m.addedNodes) {
      if (!(n instanceof Element)) continue;
      const c = n.matches(".maplibregl-popup-content") ? n : n.querySelector && n.querySelector(".maplibregl-popup-content");
      if (c) enhance(c);
      const host = n.closest && n.closest(".maplibregl-popup-content");
      if (host) { delete host.dataset.vp; enhance(host); }   // the popup's content was replaced (another viewpoint)
    }
  }).observe(document.body, { childList: true, subtree: true });
  const st = document.createElement("style");
  st.textContent = `.vp-prev{display:block;margin:-2px 0 8px;border-radius:6px;overflow:hidden;text-decoration:none;color:#475467;font-size:11px}
    .vp-prev img{display:block;width:100%;height:auto;max-height:170px;object-fit:cover}.vp-prev span{display:block;padding:3px 0}
    .vp-prev:hover img{opacity:.9}`;
  document.head.appendChild(st);
  window.DUF_VIEWPHOTO = { enhance, photo };
})();
