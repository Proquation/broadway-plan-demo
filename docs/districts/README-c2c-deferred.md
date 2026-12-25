# C-2C live-map integration: declared deferrals

- RT/RM rulepacks re-vendored 2026-07-14 to post-review current-law editions.
- The reviewed C-2C core models each storey plate in a front-edge chord frame. It does not clip those plates to irregular or concave survey boundaries. Decoding Urban Form therefore runs it only after the existing deterministic edge classifier resolves a front, rear, left and right edge; novel boundaries fall back to the app's visibly estimate-grade flow rather than receiving a permissive C-2C result.
- The storey stack shows the effect of the reviewed front and north height-envelope resolvers, but Decoding Urban Form does not yet draw a separate sloped envelope-plane mesh. The generic estimate envelope is suppressed for C-2C so it cannot contradict the deterministic stack.
- Adjacent-site yard type is derived only when the neighbouring parcel can itself be deterministically edge-classified. Ambiguous neighbours remain `unknown` and the affected core rows report `Data needed`.
- The Sub-Area A map, official building-line map, official building grades, and property-line/building-line street widths are not available in the live data bundle. They remain explicit, source-labelled declarations as required by the reviewed IR.
