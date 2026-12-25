/* District colour families (window.PALETTE): one colour per building, by the
   zoning family of its district.

   The map paints every zoning district by its City open-data category
   (zoning_category: R1, RT, RM, C, CD, I, ...). A rule massing on a lot takes
   that same category colour as its ONE base colour, so a building reads as
   its family at a glance — the residential families in yellows (R1-1 pale,
   RT golden, RM amber), the commercial family in corals, industrial in
   slate blues, CD-1 in lilac, downtown in grey — and its faces differ only
   by the baked lighting every engine already applies (wallFactor / wallK:
   walls shaded by orientation, tops a step lighter). Sibling districts
   inside a family (RT-7 / RT-9, C-2 / C-2A / C-2B / C-2C / C-2C1) step a
   little lighter or darker so they still tell apart side by side.

   Nothing here is a rule value: this is presentation only. The engines keep
   their own colours when PALETTE is not loaded (the node tests), so the
   workbench-parity gates are untouched.

   Classic script, loaded before the engine adapters. */

window.PALETTE = (() => {
  // zoning_category -> map fill and building base colour
  const CATEGORY = {
    R1: "#f4e285", RS: "#f4e285", RT: "#e9c46a", RM: "#f0b054", FM: "#f0b054",
    RR: "#eca24c", R3: "#f2cf62", R4: "#efbd55", R5: "#ebab48",
    C: "#e76f51", CD: "#b8a1d9", CWD: "#9d8fc4", DD: "#8d99ae", DEOD: "#8d99ae",
    HA: "#c9ada7", M: "#a8b8c8", I: "#a8b8c8", IC: "#a8b8c8", MC: "#98aebe",
    FC: "#90b4ce", FCCDD: "#90b4ce", BCPED: "#cccccc", RA: "#d9ed92", LA: "#d9ed92", FSD: "#94d2bd",
  };
  const FAMILY_NAME = {
    R1: "one-family residential", RS: "one-family residential", RT: "two-family residential",
    RM: "multiple dwelling", FM: "multiple dwelling", RR: "residential rental", R3: "residential",
    R4: "residential", R5: "residential", C: "commercial", CD: "comprehensive development",
    CWD: "central waterfront", DD: "downtown", DEOD: "downtown eastside", HA: "historic area",
    M: "industrial", I: "industrial", IC: "industrial", MC: "industrial", FC: "False Creek",
    FCCDD: "False Creek", BCPED: "BC Place", RA: "agricultural", LA: "agricultural", FSD: "First Shaughnessy",
  };
  // engine districts: a hand-set step inside their family (lightness, -2..2)
  const VARIANT = { "R1-1": 0, "RT-7": 0, "RT-9": -1, "RM-8": 0, "RM-8A": -1,
    "C-2": 0, "C-2A": 1, "C-2B": -1, "C-2C": 2, "C-2C1": -2, "I-2": 0 };
  const STEP = 0.04;                                    // lightness per variant step
  const FALLBACK = "#b0b8c4";

  const rgb = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
  const shade = (c, f) => c.map((v) => Math.max(0, Math.min(255, Math.round(v * f))));

  // "CD-1 (123)" -> CD, "RM-8A" -> RM, "R1-1" -> R1, "FCCDD" -> FCCDD
  function categoryOf(code) {
    const head = String(code || "").toUpperCase().trim().split(/[\s(]/)[0];
    const stem = head.split("-")[0];
    if (CATEGORY[stem]) return stem;
    const letters = stem.replace(/\d.*$/, "");
    return CATEGORY[letters] ? letters : null;
  }

  // rgb <-> hsl, for lightness steps that keep the family hue
  function toHsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const hi = Math.max(r, g, b), lo = Math.min(r, g, b), l = (hi + lo) / 2;
    if (hi === lo) return [0, 0, l];
    const d = hi - lo, s = l > 0.5 ? d / (2 - hi - lo) : d / (hi + lo);
    let h = hi === r ? (g - b) / d + (g < b ? 6 : 0) : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h / 6, s, l];
  }
  function fromHsl([h, s, l]) {
    if (!s) return [l, l, l].map((v) => Math.round(v * 255));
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
    return [hue(p, q, h + 1 / 3), hue(p, q, h), hue(p, q, h - 1 / 3)].map((v) => Math.round(v * 255));
  }
  const lighten = (c, dl) => { const [h, s, l] = toHsl(c); return fromHsl([h, s, Math.max(0, Math.min(1, l + dl))]); };

  // a district with no hand-set step: a small deterministic step from its
  // suffix, so RM-3 and RM-3A, C-5 and C-5A differ a little
  function variantOf(code) {
    if (code in VARIANT) return VARIANT[code];
    const suffix = String(code || "").split("-").slice(1).join("-");
    if (!suffix) return 0;
    let h = 0;
    for (const ch of suffix) h = (h * 31 + ch.charCodeAt(0)) % 1000003;
    return (h % 5) - 2;
  }

  const hexOf = (code) => CATEGORY[categoryOf(code)] || FALLBACK;
  // the ONE base colour of every building in a district
  const base = (code) => lighten(rgb(hexOf(code)), variantOf(code) * STEP);
  const family = (code) => FAMILY_NAME[categoryOf(code)] || "other";

  return { CATEGORY, categoryOf, family, hexOf, base, rgb, shade, lighten, variantOf };
})();

if (typeof module !== "undefined") module.exports = window.PALETTE;
