/* VENDORED from decoding-urban-form-vancouver packages/district-engine/core.js (2026-08-13).
   Source of truth lives there; do not edit here — re-copy to update.
   This revision: the placement scan no longer rounds a coordinate AFTER validating containment.
   R() was applied to the fitted x/y once the rectangle had passed polyInPoly, so the rounded value
   named an unvalidated rectangle that could sit ~5 mm outside the region. Rounding is now kept only
   when the rounded rectangle still passes. Not gated on any rulepack key — it applies to every
   district, and moves 57 of 1011 audited placements by at most 4.8 mm in x, with no change to any
   width, depth, GFA, or placement count. See districts/rm-family/reference/change-log.md. */
/* ===== Deterministic core: geometry, taxonomy evaluation, templates, placement, checks. No DOM. ===== */
const DATA={"meta": {"interface_version": "1", "source": "R1-1 District Schedule (June 2026); SRP transition-area rezoning guide; TOA rezoning policy", "commonality": "Approximate share of R1-1 applications: multiplex ~50%, duplex ~30%, SDH ~20% (second-hand memo figures)", "disclaimer": "Covers all §2.1 uses and main rezoning channels. Laneway Section 11, design guidelines and Parking By-law are not compiled. Layer attributes (SRP/TOA) honestly degrade to Data needed. Envelope volume is a simplified two-band extrusion. Research demo, not a permitting basis."}, "source": {"title": "R1-1 District Schedule", "edition": "June 2026", "url": "https://bylaws.vancouver.ca/zoning/zoning-by-law-district-schedule-r1-1.pdf", "authority": "City of Vancouver", "pages": 17, "sha256": "2526db0b7a7df787222348a43011ad64d1c52d4699c218f287aaa346cc38d514"}, "rules": [{"id": "r32-site-area-minimum", "clause": "3.2.2.1", "kind": "measured", "compiled": "yes", "applies_to": ["duplex, duplex with secondary suite, single detached house, and single detached house with secondary suite", "community care or assisted living facility - class A through section 2.2.11"], "effect": {"attr": "area", "op": ">=", "value": 306, "unit": "m²"}, "numbers_units": ["306 m²"], "source_locator": {"url": "https://bylaws.vancouver.ca/zoning/zoning-by-law-district-schedule-r1-1.pdf", "page": 12, "snippet": "Minimum site area for duplex, duplex with secondary suite, single detached house, and single detached house with secondary suite 306 m²", "edition": "June 2026"}}, {"id": "r32-site-frontage-minimum", "clause": "3.2.2.2", "kind": "measured", "compiled": "yes", "applies_to": ["duplex, duplex with secondary suite, single detached house, and single detached house with secondary suite", "community care or assisted living facility - class A through section 2.2.11"], "effect": {"attr": "frontage", "op": ">=", "value": 7.3, "unit": "m"}, "numbers_units": ["7.3 m"], "source_locator": {"url": "https://bylaws.vancouver.ca/zoning/zoning-by-law-district-schedule-r1-1.pdf", "page": 12, "snippet": "Minimum site frontage for duplex, duplex with secondary suite, single detached house, and single detached house with secondary suite 7.3 m", "edition": "June 2026"}}, {"id": "r32-site-minimum-relaxation", "clause": "3.2.2.9", "kind": "discretionary", "compiled": "advisory", "applies_to": ["a building containing a dwelling use within section 3.2.2", "community care or assisted living facility - class A through section 2.2.11"], "does_not_apply_to": ["section 3.1 multiple-dwelling unit-ladder minima"], "effect": {"relaxes_rule_ids": ["r32-site-area-minimum", "r32-site-frontage-minimum"], "condition": "Director of Planning is satisfied with the liveability of the dwelling units"}, "relaxRef": {"clause": "3.2.2.9", "label": "Director may reduce minimum site area/frontage (liveability)", "register": "relaxation"}, "numbers_units": [], "source_locator": {"url": "https://bylaws.vancouver.ca/zoning/zoning-by-law-district-schedule-r1-1.pdf", "page": 13, "snippet": "The Director of Planning may reduce the minimum site area and minimum site frontage for a building containing a dwelling use if the Director of Planning is satisfied with the liveability of the dwelling units.", "edition": "June 2026"}}, {"id": "r32-existing-narrow-lot-sdh", "clause": "3.2.2.12", "kind": "declared", "compiled": "yes", "applies_to": ["single detached house on an existing lot less than 7.3 m wide that was on record in the Land Title Office as of June 24, 2014, if the use was previously approved under issued development or building permits"], "effect": {"conditional_pathway_id": "sdh-existing-narrow-lot", "side_yard_reduction": "as required to permit construction; no reduced width is stated", "conditions": [{"attr": "frontage", "op": "<", "value": 7.3, "unit": "m"}, {"attr": "lot_on_record_2014_06_24", "op": "==", "value": true}, {"attr": "sdh_use_previously_approved_under_issued_permit", "op": "==", "value": true}]}, "numbers_units": ["7.3 m", "June 24, 2014"], "source_locator": {"url": "https://bylaws.vancouver.ca/zoning/zoning-by-law-district-schedule-r1-1.pdf", "page": 13, "snippet": "For sites less than 7.3 m in width, the minimum side yard width will be reduced to permit the construction of a single detached house on an existing lot that was on record in the Land Title Office as of June 24, 2014, if the use was previously approved under issued development or building permits.", "edition": "June 2026"}}], "advisory_register": [{"id": "r32-site-minimum-relaxation", "clause": "3.2.2.9", "kind": "discretionary", "status": "advisory-only", "hard_verdict": false, "relaxRef": {"clause": "3.2.2.9", "label": "Director may reduce minimum site area/frontage (liveability)", "register": "relaxation"}, "source_locator": {"url": "https://bylaws.vancouver.ca/zoning/zoning-by-law-district-schedule-r1-1.pdf", "page": 13, "snippet": "The Director of Planning may reduce the minimum site area and minimum site frontage for a building containing a dwelling use if the Director of Planning is satisfied with the liveability of the dwelling units.", "edition": "June 2026"}}], "attr_label": {"area": "Site area (m²)", "frontage": "Frontage (m)", "has_rear_lane": "Rear open lane", "is_corner": "Corner lot", "west_of_ontario": "West of Ontario St", "in_flood_plain": "In flood plain", "lot_pre_oct2023_or_subdiv": "Lot pre Oct 17 2023 (or subdivided)", "has_character_house": "Character house present", "lot_on_record_2014_06_24": "Lot on record in the Land Title Office by June 24, 2014", "sdh_use_previously_approved_under_issued_permit": "SDH use previously approved under an issued development or building permit", "shape_regular": "Regular shape", "in_srp_transition_area": "In SRP transition area (layer)", "toa_tier": "TOA tier (layer)", "unit_range": "Unit eligibility range"}, "parcels": {"p1": {"label": "Corner lot (skew lane)", "pts": [[0, 0], [16.8, 0], [16.8, 31], [5.5, 42], [0, 39]], "attrs": {"area": 635.2, "frontage": 16.8, "has_rear_lane": true, "is_corner": true, "west_of_ontario": false, "in_flood_plain": false, "lot_pre_oct2023_or_subdiv": true, "has_character_house": false, "shape_regular": false, "in_srp_transition_area": "unknown", "toa_tier": "unknown"}, "adj": ["street", "street", "lane", "lane", "neighbour"], "cached": {"classes": ["front_street", "side_flanking", "rear_lane", "rear_lane", "side_interior"], "theta": 0}}, "p2": {"label": "33-ft midblock (character house)", "pts": [[0, 0], [10.06, 0], [10.06, 37.2], [0, 37.2]], "attrs": {"area": 374.2, "frontage": 10.06, "has_rear_lane": true, "is_corner": false, "west_of_ontario": false, "in_flood_plain": false, "lot_pre_oct2023_or_subdiv": true, "has_character_house": true, "shape_regular": true, "in_srp_transition_area": false, "toa_tier": "none"}, "adj": ["street", "neighbour", "lane", "neighbour"], "cached": {"classes": ["front_street", "side_interior", "rear_lane", "side_interior"], "theta": 0}}, "p3": {"label": "Arterial SRP transition", "pts": [[0, 0], [15.24, 0], [15.24, 36.6], [0, 36.6]], "attrs": {"area": 557.8, "frontage": 15.24, "has_rear_lane": true, "is_corner": false, "west_of_ontario": false, "in_flood_plain": false, "lot_pre_oct2023_or_subdiv": true, "has_character_house": false, "shape_regular": true, "in_srp_transition_area": true, "toa_tier": "none"}, "adj": ["street", "neighbour", "lane", "neighbour"], "cached": {"classes": ["front_street", "side_interior", "rear_lane", "side_interior"], "theta": 0}}, "p4": {"label": "Shallow remnant (road widening)", "pts": [[0, 0], [19.0, 0], [17.5, 17.5], [1.5, 19.0]], "attrs": {"area": 319.4, "frontage": 19.0, "has_rear_lane": true, "is_corner": false, "west_of_ontario": false, "in_flood_plain": false, "lot_pre_oct2023_or_subdiv": true, "has_character_house": false, "shape_regular": true, "in_srp_transition_area": false, "toa_tier": "none"}, "adj": ["street", "neighbour", "lane", "neighbour"], "cached": {"classes": ["front_street", "side_interior", "rear_lane", "side_interior"], "theta": 0}}, "p5": {"label": "Cul-de-sac fan lot", "pts": [[8.197, 0.848], [13.349, 0.524], [17.327, 3.814], [17.845, 34.58], [-8.618, 27.033]], "attrs": {"area": 558.7, "frontage": null, "has_rear_lane": true, "is_corner": false, "west_of_ontario": false, "in_flood_plain": false, "lot_pre_oct2023_or_subdiv": true, "has_character_house": false, "shape_regular": false, "in_srp_transition_area": false, "toa_tier": "none"}, "adj": ["street", "street", "neighbour", "lane", "neighbour"], "cached": null}, "ash3427": {"label": "3427 Ash-style small-site fixture", "pts": [[0, 0], [12.31, 0], [12.242541, 20.78], [0.067459, 20.78]], "attrs": {"area": 254.4, "frontage": 12.31, "has_rear_lane": true, "is_corner": false, "west_of_ontario": false, "in_flood_plain": false, "lot_pre_oct2023_or_subdiv": true, "has_character_house": false, "shape_regular": true, "in_srp_transition_area": false, "toa_tier": "none"}, "adj": ["street", "neighbour", "lane", "neighbour"], "cached": {"classes": ["front_street", "side_interior", "rear_lane", "side_interior"], "theta": 0}}}, "pathways": [{"id": "sdh", "cat": "Residential · within current zoning", "sub": "SDH family", "name": "Single Detached House", "channel": "outright", "common": "Low", "regime": "FSR 0.60 · 11.5 m / 3 st (3rd ≤50%)", "clauses": "2.1/3.2", "note": "§3.2 coverage 50% and impermeability 75% apply", "special": "", "form": "r32", "fsrCap": 0.6, "preds": [{"attr": "area", "op": ">=", "value": 306, "clause": "3.2.2.1", "label": "", "ruleRef": "r32-site-area-minimum", "relaxRef": {"clause": "3.2.2.9", "label": "Director may reduce minimum site area/frontage (liveability)", "register": "relaxation"}}, {"attr": "frontage", "op": ">=", "value": 7.3, "clause": "3.2.2.2", "label": "", "ruleRef": "r32-site-frontage-minimum", "relaxRef": {"clause": "3.2.2.9", "label": "Director may reduce minimum site area/frontage (liveability)", "register": "relaxation"}}]}, {"id": "sdh-existing-narrow-lot", "cat": "Residential · within current zoning", "sub": "SDH family", "name": "SDH on Existing Narrow Lot", "channel": "conditional", "common": "Rare", "regime": "§3.2 · grandfathered side-yard reduction; frontage relaxation remains separate", "clauses": "3.2.2.9/3.2.2.12", "note": "The schedule states that the side yard will be reduced but does not state a replacement width; geometry remains advisory.", "special": "", "form": null, "fsrCap": 0.6, "applies_to": ["single detached house on an existing lot less than 7.3 m wide that was on record in the Land Title Office as of June 24, 2014, if the use was previously approved under issued development or building permits"], "ruleRefs": ["r32-site-area-minimum", "r32-site-frontage-minimum", "r32-site-minimum-relaxation", "r32-existing-narrow-lot-sdh"], "form_model": {"status": "advisory", "handling": "No reduced side-yard dimension is stated in section 3.2.2.12."}, "preds": [{"attr": "area", "op": ">=", "value": 306, "clause": "3.2.2.1", "label": "", "ruleRef": "r32-site-area-minimum", "relaxRef": {"clause": "3.2.2.9", "label": "Director may reduce minimum site area/frontage (liveability)", "register": "relaxation"}}, {"attr": "frontage", "op": ">=", "value": 7.3, "clause": "3.2.2.2", "label": "minimum frontage remains a measured gate", "ruleRef": "r32-site-frontage-minimum", "relaxRef": {"clause": "3.2.2.9", "label": "Director may reduce minimum site area/frontage (liveability)", "register": "relaxation"}}, {"attr": "frontage", "op": "<", "value": 7.3, "clause": "3.2.2.12", "label": "site must be less than 7.3 m wide", "ruleRef": "r32-existing-narrow-lot-sdh"}, {"attr": "lot_on_record_2014_06_24", "op": "==", "value": true, "clause": "3.2.2.12", "label": "existing lot was on record in the Land Title Office as of June 24, 2014", "ruleRef": "r32-existing-narrow-lot-sdh"}, {"attr": "sdh_use_previously_approved_under_issued_permit", "op": "==", "value": true, "clause": "3.2.2.12", "label": "SDH use was previously approved under issued development or building permits", "ruleRef": "r32-existing-narrow-lot-sdh"}]}, {"id": "sdh-suite", "cat": "Residential · within current zoning", "sub": "SDH family", "name": "SDH + Secondary Suite", "channel": "conditional", "common": "Low", "regime": "FSR 0.60 · 2 dwelling units", "clauses": "2.1/2.2.1-2/3.2", "note": "", "special": "", "form": "r32", "fsrCap": 0.6, "preds": [{"attr": "area", "op": ">=", "value": 306, "clause": "3.2.2.1", "label": "", "ruleRef": "r32-site-area-minimum", "relaxRef": {"clause": "3.2.2.9", "label": "Director may reduce minimum site area/frontage (liveability)", "register": "relaxation"}}, {"attr": "frontage", "op": ">=", "value": 7.3, "clause": "3.2.2.2", "label": "", "ruleRef": "r32-site-frontage-minimum", "relaxRef": {"clause": "3.2.2.9", "label": "Director may reduce minimum site area/frontage (liveability)", "register": "relaxation"}}]}, {"id": "sdh-lane", "cat": "Residential · within current zoning", "sub": "SDH family", "name": "SDH + Laneway House", "channel": "conditional", "common": "Med", "regime": "Main FSR 0.60 · laneway GFA exempt (4.1.2(a))", "clauses": "2.2.4/§11", "note": "Section 11 not compiled; eligibility approximated by lane adjacency", "special": "", "form": "lane", "fsrCap": 0.6, "preds": [{"attr": "area", "op": ">=", "value": 306, "clause": "3.2.2.1", "label": "", "ruleRef": "r32-site-area-minimum", "relaxRef": {"clause": "3.2.2.9", "label": "Director may reduce minimum site area/frontage (liveability)", "register": "relaxation"}}, {"attr": "frontage", "op": ">=", "value": 7.3, "clause": "3.2.2.2", "label": "", "ruleRef": "r32-site-frontage-minimum", "relaxRef": {"clause": "3.2.2.9", "label": "Director may reduce minimum site area/frontage (liveability)", "register": "relaxation"}}, {"attr": "has_rear_lane", "op": "==", "value": true, "clause": "Section 11", "label": "laneway requires rear lane (approx.)"}]}, {"id": "sdh-suite-lane", "cat": "Residential · within current zoning", "sub": "SDH family", "name": "SDH + Suite + Laneway (3 units)", "channel": "conditional", "common": "Med", "regime": "House + suite + laneway · 3 units", "clauses": "2.2.1-2/2.2.4/§11", "note": "", "special": "", "form": "lane", "fsrCap": 0.6, "preds": [{"attr": "area", "op": ">=", "value": 306, "clause": "3.2.2.1", "label": "", "ruleRef": "r32-site-area-minimum", "relaxRef": {"clause": "3.2.2.9", "label": "Director may reduce minimum site area/frontage (liveability)", "register": "relaxation"}}, {"attr": "frontage", "op": ">=", "value": 7.3, "clause": "3.2.2.2", "label": "", "ruleRef": "r32-site-frontage-minimum", "relaxRef": {"clause": "3.2.2.9", "label": "Director may reduce minimum site area/frontage (liveability)", "register": "relaxation"}}, {"attr": "has_rear_lane", "op": "==", "value": true, "clause": "Section 11", "label": "laneway requires rear lane (approx.)"}]}, {"id": "duplex", "cat": "Residential · within current zoning", "sub": "Duplex family", "name": "Duplex", "channel": "outright", "common": "Med", "regime": "FSR 0.70 · 11.5 m / 3 st", "clauses": "2.1/3.2.1.1", "note": "~30% of application volume", "special": "", "form": "r32", "fsrCap": 0.7, "preds": [{"attr": "area", "op": ">=", "value": 306, "clause": "3.2.2.1", "label": "", "ruleRef": "r32-site-area-minimum", "relaxRef": {"clause": "3.2.2.9", "label": "Director may reduce minimum site area/frontage (liveability)", "register": "relaxation"}}, {"attr": "frontage", "op": ">=", "value": 7.3, "clause": "3.2.2.2", "label": "", "ruleRef": "r32-site-frontage-minimum", "relaxRef": {"clause": "3.2.2.9", "label": "Director may reduce minimum site area/frontage (liveability)", "register": "relaxation"}}]}, {"id": "duplex-suite", "cat": "Residential · within current zoning", "sub": "Duplex family", "name": "Duplex + Secondary Suites", "channel": "conditional", "common": "Med", "regime": "FSR 0.70 · up to 4 units (1 suite per unit)", "clauses": "2.2.3/3.2", "note": "", "special": "", "form": "r32", "fsrCap": 0.7, "preds": [{"attr": "area", "op": ">=", "value": 306, "clause": "3.2.2.1", "label": "", "ruleRef": "r32-site-area-minimum", "relaxRef": {"clause": "3.2.2.9", "label": "Director may reduce minimum site area/frontage (liveability)", "register": "relaxation"}}, {"attr": "frontage", "op": ">=", "value": 7.3, "clause": "3.2.2.2", "label": "", "ruleRef": "r32-site-frontage-minimum", "relaxRef": {"clause": "3.2.2.9", "label": "Director may reduce minimum site area/frontage (liveability)", "register": "relaxation"}}]}, {"id": "duplex-lock", "cat": "Residential · within current zoning", "sub": "Duplex family", "name": "Duplex + Lock-off", "channel": "conditional", "common": "Low", "regime": "FSR 0.70 · lock-off in non-suite unit", "clauses": "2.2.10", "note": "", "special": "", "form": "r32", "fsrCap": 0.7, "preds": [{"attr": "area", "op": ">=", "value": 306, "clause": "3.2.2.1", "label": "", "ruleRef": "r32-site-area-minimum", "relaxRef": {"clause": "3.2.2.9", "label": "Director may reduce minimum site area/frontage (liveability)", "register": "relaxation"}}, {"attr": "frontage", "op": ">=", "value": 7.3, "clause": "3.2.2.2", "label": "", "ruleRef": "r32-site-frontage-minimum", "relaxRef": {"clause": "3.2.2.9", "label": "Director may reduce minimum site area/frontage (liveability)", "register": "relaxation"}}]}, {"id": "mplx", "cat": "Residential · within current zoning", "sub": "Multiplex", "name": "Multiple Dwelling (3-8 units)", "channel": "conditional", "common": "High", "regime": "FSR 1.00 · front 11.5 m/3 st · rear 8.5 m/2 st", "clauses": "3.1 (all)", "note": "~50% of applications; unit range derived per parcel (3.1.2.1-3)", "special": "UNITRANGE", "form": "r31", "fsrCap": 1.0, "preds": [{"attr": "has_rear_lane", "op": "==", "value": true, "clause": "2.2.7(b)", "label": ""}, {"attr": "in_flood_plain", "op": "==", "value": false, "clause": "2.2.7(c)", "label": ""}, {"attr": "lot_pre_oct2023_or_subdiv", "op": "==", "value": true, "clause": "2.2.7(a)", "label": ""}]}, {"id": "mixed", "cat": "Residential · within current zoning", "sub": "Other residential", "name": "Mixed-Use Residential (grocery only)", "channel": "conditional", "common": "Rare", "regime": "Non-res limited to neighbourhood grocery", "clauses": "2.2.5", "note": "", "special": "", "form": "r32", "fsrCap": 0.6, "preds": []}, {"id": "seniors", "cat": "Residential · within current zoning", "sub": "Other residential", "name": "Seniors Supportive / Independent Living", "channel": "conditional", "common": "Rare", "regime": "§3.2 regime", "clauses": "2.1", "note": "", "special": "", "form": "r32", "fsrCap": 0.6, "preds": []}, {"id": "mcd", "cat": "Residential · character retention", "sub": "Retention conversion", "name": "Multiple Conversion Dwelling", "channel": "relax", "common": "Low", "regime": "FSR relaxable to 0.75 (§5.1(b))", "clauses": "2.2.6/5.1(b)", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": [{"attr": "has_character_house", "op": "==", "value": true, "clause": "1.1/2.2.6", "label": "requires retaining the character house"}]}, {"id": "infill", "cat": "Residential · character retention", "sub": "Retention infill", "name": "Infill with Character Retention", "channel": "relax", "common": "Low", "regime": "FSR relaxable to 0.85 (§5.1(c))", "clauses": "2.2.1-2/5.1(c)", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": [{"attr": "has_character_house", "op": "==", "value": true, "clause": "1.1/2.2.6", "label": "requires retaining the character house"}]}, {"id": "char-add", "cat": "Residential · character retention", "sub": "Retention infill", "name": "Character House Addition", "channel": "relax", "common": "Low", "regime": "FSR relaxable to 0.65 (§5.1(a))", "clauses": "5.1(a)", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": [{"attr": "has_character_house", "op": "==", "value": true, "clause": "1.1/2.2.6", "label": "requires retaining the character house"}]}, {"id": "ex-infill", "cat": "Residential · existing-form continuation", "sub": "Existing continuation", "name": "Infill (existing pre-2023)", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": [{"attr": "lot_pre_oct2023_or_subdiv", "op": "==", "value": true, "clause": "2.1", "label": "approximated by registration status"}]}, {"id": "ex-mcd", "cat": "Residential · existing-form continuation", "sub": "Existing continuation", "name": "MCD (existing)", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": [{"attr": "lot_pre_oct2023_or_subdiv", "op": "==", "value": true, "clause": "2.1", "label": "approximated by registration status"}]}, {"id": "ex-2sdh", "cat": "Residential · existing-form continuation", "sub": "Existing continuation", "name": "Two SDH on one lot (existing)", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": [{"attr": "lot_pre_oct2023_or_subdiv", "op": "==", "value": true, "clause": "2.1", "label": "approximated by registration status"}]}, {"id": "nr-inst-0", "cat": "Non-residential · within current zoning", "sub": "Institutional", "name": "Church", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-inst-1", "cat": "Non-residential · within current zoning", "sub": "Institutional", "name": "School (elem./secondary)", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-inst-2", "cat": "Non-residential · within current zoning", "sub": "Institutional", "name": "Child Day Care", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-inst-3", "cat": "Non-residential · within current zoning", "sub": "Institutional", "name": "CDCF Conversion (2.2.15)", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-inst-4", "cat": "Non-residential · within current zoning", "sub": "Institutional", "name": "Hospital", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-inst-5", "cat": "Non-residential · within current zoning", "sub": "Institutional", "name": "Ambulance Station", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-inst-6", "cat": "Non-residential · within current zoning", "sub": "Institutional", "name": "Group Residence", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-inst-7", "cat": "Non-residential · within current zoning", "sub": "Institutional", "name": "Social Service Centre", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-inst-8", "cat": "Non-residential · within current zoning", "sub": "Institutional", "name": "Community Care Class B", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-inst-9", "cat": "Non-residential · within current zoning", "sub": "Institutional", "name": "Public Authority Use (essential)", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-cul-0", "cat": "Non-residential · within current zoning", "sub": "Culture & recreation", "name": "Community Centre/Neighbourhood House", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-cul-1", "cat": "Non-residential · within current zoning", "sub": "Culture & recreation", "name": "Library (with community centre)", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-cul-2", "cat": "Non-residential · within current zoning", "sub": "Culture & recreation", "name": "Park / Playground", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-cul-3", "cat": "Non-residential · within current zoning", "sub": "Culture & recreation", "name": "Golf Course / Driving Range", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-cul-4", "cat": "Non-residential · within current zoning", "sub": "Culture & recreation", "name": "Marina", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-cul-5", "cat": "Non-residential · within current zoning", "sub": "Culture & recreation", "name": "Stadium / Arena", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-cul-6", "cat": "Non-residential · within current zoning", "sub": "Culture & recreation", "name": "Zoo / Botanical Garden", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-ret-0", "cat": "Non-residential · within current zoning", "sub": "Retail / service", "name": "Neighbourhood Grocery Store", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-ret-1", "cat": "Non-residential · within current zoning", "sub": "Retail / service", "name": "Farmers' Market (2.2.12)", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-ret-2", "cat": "Non-residential · within current zoning", "sub": "Retail / service", "name": "Public Bike Share", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-ret-3", "cat": "Non-residential · within current zoning", "sub": "Retail / service", "name": "Shared E-Scooter", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-ret-4", "cat": "Non-residential · within current zoning", "sub": "Retail / service", "name": "Bed & Breakfast", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-ret-5", "cat": "Non-residential · within current zoning", "sub": "Retail / service", "name": "Short Term Rental", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-oth-0", "cat": "Non-residential · within current zoning", "sub": "Other", "name": "Urban Farm Class A", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-oth-1", "cat": "Non-residential · within current zoning", "sub": "Other", "name": "Temporary Sales Office", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-oth-2", "cat": "Non-residential · within current zoning", "sub": "Other", "name": "Parking Area (accessory)", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-oth-3", "cat": "Non-residential · within current zoning", "sub": "Other", "name": "Public Utility", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "nr-oth-4", "cat": "Non-residential · within current zoning", "sub": "Other", "name": "Deposition / Extraction of Material", "channel": "conditional", "common": "Rare", "regime": "§3.2 form regime; approval is discretionary", "clauses": "2.1/3.2", "note": "", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "care-a", "cat": "Non-residential · within current zoning", "sub": "Institutional", "name": "Community Care / Assisted Living Class A", "channel": "outright", "common": "Rare", "regime": "Regulated as a one-family dwelling (2.2.11)", "clauses": "2.2.11", "note": "The only outright non-residential use", "special": "", "form": "r32", "fsrCap": 0.6, "preds": [{"attr": "area", "op": ">=", "value": 306, "clause": "3.2.2.1", "label": "", "ruleRef": "r32-site-area-minimum", "relaxRef": {"clause": "3.2.2.9", "label": "Director may reduce minimum site area/frontage (liveability)", "register": "relaxation"}}, {"attr": "frontage", "op": ">=", "value": 7.3, "clause": "3.2.2.2", "label": "", "ruleRef": "r32-site-frontage-minimum", "relaxRef": {"clause": "3.2.2.9", "label": "Director may reduce minimum site area/frontage (liveability)", "register": "relaxation"}}]}, {"id": "srp", "cat": "Rezoning · beyond current schedule", "sub": "SRP transition area", "name": "SRP rezoning to RR districts (100% rental)", "channel": "rezoning", "common": "Med", "regime": "RR-1/2A/2B/2C/3A/3B · up to 6 st arterial social", "clauses": "SRP 2.4", "note": "Simplified district-swap process; irregular / no-lane / double-fronting lots route to CD-1", "special": "", "form": null, "fsrCap": 1.0, "preds": [{"attr": "in_srp_transition_area", "op": "==", "value": true, "clause": "SRP guide", "label": "transition-area layer"}, {"attr": "has_rear_lane", "op": "==", "value": true, "clause": "SRP guide", "label": ""}, {"attr": "shape_regular", "op": "==", "value": true, "clause": "SRP guide", "label": "irregular lots route to CD-1"}]}, {"id": "toa", "cat": "Rezoning · beyond current schedule", "sub": "TOA", "name": "TOA tiered rezoning", "channel": "rezoning", "common": "Med", "regime": "Tier 1 ~5.5 FSR · low tiers ~3.0 FSR / 6 st", "clauses": "TOA Rezoning Policy", "note": "Lots inside a TOA do not use SRP", "special": "", "form": null, "fsrCap": 1.0, "preds": [{"attr": "toa_tier", "op": "!=", "value": "none", "clause": "TOA policy", "label": "tier layer"}]}, {"id": "social", "cat": "Rezoning · beyond current schedule", "sub": "Social housing", "name": "100% social housing rezoning", "channel": "rezoning", "common": "Low", "regime": "Case-by-case beyond mapped areas", "clauses": "SRP social housing provisions", "note": "No hard geographic predicate; policy case-by-case", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "cd1", "cat": "Rezoning · beyond current schedule", "sub": "CD-1", "name": "Site-specific CD-1", "channel": "rezoning", "common": "Low", "regime": "Density/height/use table replaceable · CAC negotiation", "clauses": "Z&D By-law", "note": "Acceptance is a council policy decision", "special": "", "form": null, "fsrCap": 1.0, "preds": []}, {"id": "text", "cat": "Rezoning · beyond current schedule", "sub": "Legislative", "name": "City-wide text amendment", "channel": "legislative", "common": "Rare", "regime": "Changes the city-wide rule, not one lot", "clauses": "—", "note": "e.g. FSR clause simplified from bonus structure to flat 1.00 between 2025 and 2026", "special": "", "form": null, "fsrCap": 1.0, "preds": []}], "templates": {"sdh": {"cands": [[7.5, 9.0], [6.5, 10.5]], "h": 8.8}, "sdh-suite": "sdh", "duplex": {"cands": [[9.0, 10.0], [7.5, 12.0]], "h": 9.6}, "duplex-suite": "duplex", "duplex-lock": "duplex", "mixed": "duplex", "seniors": {"cands": [[10.0, 11.0]], "h": 9.4}, "sdh-lane": {"main": {"cands": [[7.5, 9.0], [6.5, 10.5]], "h": 8.8}, "lane": {"cands": [[6.0, 7.2], [7.2, 6.0]], "h": 6.2}}, "sdh-suite-lane": "sdh-lane", "mplx": {"dynamic": true, "h": 9.4}}, "scenarios": [{"id": "u3_row", "title": "3 units · rowhouse", "units": 3, "rental": false, "comp": "single", "front": {"slices": 3, "w_u": 4.7, "d": 11.0, "stacked": false, "roof": "gable"}}, {"id": "u4_stack", "title": "4 units · stacked", "units": 4, "rental": false, "comp": "single", "front": {"slices": 2, "w_u": 6.0, "d": 11.5, "stacked": true, "roof": "gable"}}, {"id": "u4_court", "title": "4 units · courtyard", "units": 4, "rental": false, "comp": "courtyard", "front": {"slices": 2, "w_u": 5.2, "d": 9.5, "stacked": false, "roof": "hip"}, "rear": {"units": 2, "w_u": 4.8, "d": 6.0, "roof": "flat_deck"}}, {"id": "u5_court", "title": "5 units · courtyard", "units": 5, "rental": false, "comp": "courtyard", "front": {"slices": 3, "w_u": 4.6, "d": 10.0, "stacked": false, "roof": "gable"}, "rear": {"units": 2, "w_u": 4.8, "d": 6.0, "roof": "flat_deck"}}, {"id": "u6_stack", "title": "6 units · stacked", "units": 6, "rental": false, "comp": "single", "front": {"slices": 3, "w_u": 4.7, "d": 12.0, "stacked": true, "roof": "gable"}}, {"id": "u6_court", "title": "6 units · courtyard", "units": 6, "rental": false, "comp": "courtyard", "front": {"slices": 2, "w_u": 6.6, "d": 11.0, "stacked": true, "roof": "gable"}, "rear": {"units": 2, "w_u": 5.0, "d": 7.0, "roof": "flat_deck"}}, {"id": "u8_court", "title": "8 units · courtyard (rental)", "units": 8, "rental": true, "comp": "courtyard", "front": {"slices": 3, "w_u": 4.7, "d": 11.0, "stacked": true, "roof": "gable"}, "rear": {"units": 2, "w_u": 5.0, "d": 7.0, "roof": "flat_deck"}}], "regimes": {"r31": {"label": "§3.1 Multiple dwelling", "fsr": 1.0, "sb": {"front_street": 4.9, "side_flanking": 1.2, "side_interior": 1.2, "rear_lane": 10.7}, "sbCy": {"front_street": 4.9, "side_flanking": 1.2, "side_interior": 1.2, "rear_lane": 0.9}, "hFront": 11.5, "stFront": 3, "hRear": 8.5, "stRear": 2, "sep": 6.1, "depthMax": 19.8, "widthMax": 17.4, "coverage": null, "clHeight": "3.1.2.5", "clYards": "3.1.2.6-8", "clFsr": "3.1.1.2", "unitLadder": [{"unitsMin": 3, "unitsMax": 3, "siteMin": 306, "siteMax": 463, "frontageMin": 10.0, "frontageMax": 13.3, "rentalOnly": false, "clauses": ["3.1.2.1-3"]}, {"unitsMin": 4, "unitsMax": 4, "siteMin": 306, "siteMax": null, "frontageMin": 10.0, "frontageMax": null, "rentalOnly": false, "clauses": ["3.1.2.1-3"]}, {"unitsMin": 5, "unitsMax": 5, "siteMin": 464, "siteMax": null, "frontageMin": 13.4, "frontageMax": null, "rentalOnly": false, "clauses": ["3.1.2.1-3"]}, {"unitsMin": 6, "unitsMax": 8, "siteMin": 557, "siteMax": null, "frontageMin": 15.1, "frontageMax": null, "rentalOnly": false, "clauses": ["3.1.2.1-3"]}], "strataMax": 6, "rentalMax": 8, "clUnits": "3.1.2.1-3", "clUnitsCap": "3.1.1.3", "clFront": "3.1.2.6", "clSide": "3.1.2.7", "clRear": "3.1.2.8", "clDims": "3.1.2.9-10", "clSep": "3.1.2.11(c)"}, "r32": {"label": "§3.2 Other uses", "fsr": 0.6, "sb": {"front_street": 4.9, "side_flanking": 1.2, "side_interior": 1.2, "rear_lane": 10.7}, "sbCy": null, "hFront": 11.5, "stFront": 3, "partial3": 0.5, "coverage": 0.5, "imperm": 0.75, "clHeight": "3.2.2.3/10", "clYards": "3.2.2.4-6", "clFsr": "3.2.1.1", "clCov": "3.2.2.7", "clFront": "3.2.2.4", "clSide": "3.2.2.5", "clRear": "3.2.2.6", "clPartial3": "3.2.2.10", "siteMin": {"areaMin": 306, "frontageMin": 7.3, "clause": "3.2.2.1-2", "ruleRefs": ["r32-site-area-minimum", "r32-site-frontage-minimum"], "relaxRef": {"clause": "3.2.2.9", "label": "Director may reduce minimum site area/frontage (liveability)", "register": "relaxation"}, "source_locators": [{"url": "https://bylaws.vancouver.ca/zoning/zoning-by-law-district-schedule-r1-1.pdf", "page": 12, "snippet": "Minimum site area for duplex, duplex with secondary suite, single detached house, and single detached house with secondary suite 306 m²", "edition": "June 2026"}, {"url": "https://bylaws.vancouver.ca/zoning/zoning-by-law-district-schedule-r1-1.pdf", "page": 12, "snippet": "Minimum site frontage for duplex, duplex with secondary suite, single detached house, and single detached house with secondary suite 7.3 m", "edition": "June 2026"}], "paths": ["sdh", "sdh-existing-narrow-lot", "sdh-suite", "duplex", "duplex-suite", "duplex-lock", "sdh-lane", "sdh-suite-lane", "care-a"]}}}, "typo": {"sdh": {"units": 1, "comp": "single", "front": {"slices": 1, "w_u": 8.6, "d": 11.0, "stacked": false, "roof": "gable", "storeys": 2, "partial3": true}}, "sdh-suite": {"units": 2, "comp": "single", "front": {"slices": 1, "w_u": 8.6, "d": 11.0, "stacked": true, "roof": "gable", "storeys": 2, "partial3": true}}, "care-a": {"units": 1, "comp": "single", "front": {"slices": 1, "w_u": 8.6, "d": 11.0, "stacked": false, "roof": "gable", "storeys": 2, "partial3": true}}, "duplex": {"units": 2, "comp": "single", "front": {"slices": 2, "w_u": 5.6, "d": 11.5, "stacked": false, "roof": "gable", "storeys": 2, "partial3": true}}, "duplex-suite": {"units": 4, "comp": "single", "front": {"slices": 2, "w_u": 5.6, "d": 11.5, "stacked": true, "roof": "gable", "storeys": 2, "partial3": true}}, "duplex-lock": {"units": 2, "comp": "single", "front": {"slices": 2, "w_u": 5.6, "d": 11.5, "stacked": false, "roof": "gable", "storeys": 2, "partial3": true}}, "mixed": {"units": 2, "comp": "single", "front": {"slices": 2, "w_u": 5.6, "d": 11.5, "stacked": false, "roof": "hip", "storeys": 2, "partial3": true}}, "seniors": {"units": 2, "comp": "single", "front": {"slices": 2, "w_u": 5.6, "d": 11.5, "stacked": false, "roof": "hip", "storeys": 2, "partial3": true}}, "sdh-lane": {"units": 2, "comp": "laneway", "front": {"slices": 1, "w_u": 8.6, "d": 10.5, "stacked": false, "roof": "gable", "storeys": 2, "partial3": true}, "lane": {"w": 6.0, "d": 7.2, "roof": "gable", "storeys": 1}}, "sdh-suite-lane": {"units": 3, "comp": "laneway", "front": {"slices": 1, "w_u": 8.6, "d": 10.5, "stacked": true, "roof": "gable", "storeys": 2, "partial3": true}, "lane": {"w": 6.0, "d": 7.2, "roof": "gable", "storeys": 1}}}};
const CORE=(()=>{
const R=(v,n=2)=>Math.round(v*10**n)/10**n;
/* Solver mechanics, not district rules. A rulepack or regime may override these
   through massingGrowth when a future IR needs a different search resolution. */
const MASSING_GROWTH_DEFAULTS=Object.freeze({enabled:true,minUnitWidthM:3.4,
 widthStepM:0.1,depthStepM:0.3,entitlementEpsilon:1e-4,
 requireCanonicalSeedWidth:true});
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]], dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const len=a=>Math.hypot(a[0],a[1]);
function area(pts){let s=0;for(let i=0;i<pts.length;i++){const a=pts[i],b=pts[(i+1)%pts.length];s+=a[0]*b[1]-b[0]*a[1];}return Math.abs(s)/2;}
function centroid(pts){let x=0,y=0;pts.forEach(p=>{x+=p[0];y+=p[1];});return[x/pts.length,y/pts.length];}
function rotPts(pts,deg,o){const t=deg*Math.PI/180,c=Math.cos(t),s=Math.sin(t);
 return pts.map(p=>[o[0]+(p[0]-o[0])*c-(p[1]-o[1])*s,o[1]+(p[0]-o[0])*s+(p[1]-o[1])*c]);}
function clipHalf(poly,a,b,off,inPt){
 const d=sub(b,a),L=len(d);let n=[-d[1]/L,d[0]/L];
 if(dot(n,sub(inPt,a))<0)n=[-n[0],-n[1]];
 const s=p=>dot(n,sub(p,a))-off;const out=[];
 for(let i=0;i<poly.length;i++){
  const P=poly[i],Q=poly[(i+1)%poly.length],sp=s(P),sq=s(Q);
  if(sp>=0)out.push(P);
  if((sp>=0)!==(sq>=0)){const t=sp/(sp-sq);out.push([P[0]+t*(Q[0]-P[0]),P[1]+t*(Q[1]-P[1])]);}}
 return out;}
function pip(pt,poly){let c=false;
 for(let i=0,j=poly.length-1;i<poly.length;j=i++){
  const a=poly[i],b=poly[j];
  if(((a[1]>pt[1])!==(b[1]>pt[1]))&&pt[0]<(b[0]-a[0])*(pt[1]-a[1])/(b[1]-a[1])+a[0])c=!c;}
 return c;}
function segInt(p1,p2,p3,p4){
 const d=(p2[0]-p1[0])*(p4[1]-p3[1])-(p2[1]-p1[1])*(p4[0]-p3[0]);
 if(Math.abs(d)<1e-12)return false;
 const t=((p3[0]-p1[0])*(p4[1]-p3[1])-(p3[1]-p1[1])*(p4[0]-p3[0]))/d;
 const u=((p3[0]-p1[0])*(p2[1]-p1[1])-(p3[1]-p1[1])*(p2[0]-p1[0]))/d;
 return t>1e-9&&t<1-1e-9&&u>1e-9&&u<1-1e-9;}
/* Containment tolerance. `pip` is a strict ray-cast: a point exactly ON the boundary tests as outside,
   so a rectangle whose edge lies on the buildable-region boundary was always rejected — a building could
   never sit on the very setback line the region is defined by. The placement scan starts at that line, so
   the first candidate row always failed and placement fell to the next step (0.3 m), giving every building
   a systematic 0.3 m surplus front yard. Under §4.5.1 (depth measured from the REQUIRED minimum front
   yard) that surplus counts as building depth, pushing forms that grow to the 40% cap over it.
   Fix: test containment against points pulled 1 µm toward the rectangle's own centroid, so touching the
   boundary counts as inside. At 1e-6 m this cannot legalise any placement that is meaningfully outside.
   Edge crossings are still tested on the ORIGINAL geometry; collinear edges never register in segInt
   (its determinant is ~0), so an on-boundary edge is not a crossing. */
const BOUNDARY_EPS=1e-6;
/* Which datum a district measures "maximum building depth" from. RM-8/RM-8A §4.5.1 measures from the
   REQUIRED MINIMUM FRONT YARD to the rear of the building, so a front setback beyond the minimum still
   counts toward the cap. Other district schedules may measure the physical building instead, so this is
   opt-in per rulepack (`"depthDatum": "required_front_yard"`) rather than assumed. Rear buildings always
   keep physical depth — they do not front the yard the datum is defined from. */
const depthFromRequiredFrontYard=()=>!!(ACTIVE&&ACTIVE.depthDatum==="required_front_yard");
const depth451=(pl,reg)=>{
 /* The datum is the REQUIRED FRONT-YARD LINE, carried on the rect as `frontY` by buildScenario.
    ⚠️ It cannot be derived from the setback figure. An earlier revision computed
    `(rect.y0 + rect.d) - reg.sb.front_street`, which silently assumed rect.y0 was the building's offset
    from the front lot line. It is not: localFrame returns ABSOLUTE ROTATED COORDINATES, so y0 is
    whatever the projection makes it. That formula is right only where the lot sits at the frame origin
    — true of the synthetic presets the sweeps ran on, and of no real parcel. Translating one identical
    lot showed 18.1 m at the origin, 118.1 m at +100 m (a phantom FAIL) and -5471.9 m at -5490 m (which
    satisfies any cap, so the check could never fail). Vancouver's projection origin is lat 49.26, so
    everything south of ~16th Avenue read negative and the maximum-depth check was inert there.
    A building turned to face the flanking street (§3.1.2.13/§3.1.2.14) measures its local y from THAT
    street's yard, and §3.1.2.14 removes the maximum depth for exactly that case, so it keeps the
    physical dimension. Rear buildings likewise: they do not front the yard the datum is defined from. */
 const fy=pl.rect&&pl.rect.frontY;
 return(!depthFromRequiredFrontYard()||pl.role==="rear"||pl.faceFlank||fy==null)
  ?pl.rect.d:R((pl.rect.y0+pl.rect.d)-fy,2);};
function polyInPoly(inner,outer,eps){
 const e=eps==null?BOUNDARY_EPS:eps;
 let pts=inner;
 if(e>0){const c=centroid(inner);
  pts=inner.map(p=>{const dx=c[0]-p[0],dy=c[1]-p[1],L=Math.hypot(dx,dy);
   return L<=e?[c[0],c[1]]:[p[0]+dx/L*e,p[1]+dy/L*e];});}
 for(const p of pts)if(!pip(p,outer))return false;
 for(let i=0;i<pts.length;i++){const m=[(pts[i][0]+pts[(i+1)%pts.length][0])/2,(pts[i][1]+pts[(i+1)%pts.length][1])/2];
  if(!pip(m,outer))return false;}
 for(let i=0;i<inner.length;i++)for(let j=0;j<outer.length;j++)
  if(segInt(inner[i],inner[(i+1)%inner.length],outer[j],outer[(j+1)%outer.length]))return false;
 return true;}
function distPtSeg(p,a,b){
 const ab=sub(b,a),t=Math.max(0,Math.min(1,dot(sub(p,a),ab)/dot(ab,ab)));
 return len(sub(p,[a[0]+ab[0]*t,a[1]+ab[1]*t]));}
function distPtSegP(p,a,b){
 const ab=sub(b,a),t=Math.max(0,Math.min(1,dot(sub(p,a),ab)/dot(ab,ab)));
 const q=[a[0]+ab[0]*t,a[1]+ab[1]*t];
 return[len(sub(p,q)),q];}
/* Active district bundle. Default is the embedded DATA (R1-1); call CORE.setDistrict(D)
   to run another compiled district through the same engine. Engine code must read ACTIVE,
   never district-specific constants (docs/03 Card D rule). */
let ACTIVE=DATA;
function setDistrict(d){ACTIVE=d||DATA;}
function buildable(pts,classes,sb){
 const ip=centroid(pts);let poly=pts.slice();
 for(let i=0;i<pts.length;i++){
  poly=clipHalf(poly,pts[i],pts[(i+1)%pts.length],sb[classes[i]],ip);
  if(poly.length<3)return[];}
 return poly;}
/* Unit eligibility from the regime's IR machinery. Three modes:
   unitLadder (R1-1/RT site-area bands), unitsPerHa (RM density caps, 4.2.1
   rounds down; the FSR-conditioned pivot is enforced precisely at check time,
   so the range here uses the high ceiling), unitCap (fixed principal-unit cap).
   Falls back to the R1-1 constants only when a bundle predates these fields. */
function unitRangeFor(reg,a,f){
 reg=reg||{};
 if(reg.unitsPerHa){
  const cap=Math.floor(a/10000*reg.unitsPerHa.high);
  return cap>=2?{strata:[2,cap],rental:[2,cap]}:{strata:null,rental:null};}
 if(reg.unitCap){
  return{strata:[1,reg.unitCap.max],rental:[1,reg.unitCap.max]};}
 const smax=reg.strataMax!=null?reg.strataMax:6, rmax=reg.rentalMax!=null?reg.rentalMax:8;
 const ok=[],okS=[];
 for(let u=3;u<=rmax;u++){
  let el=false,rentalOnly=false;
  if(reg.unitLadder){
   const b=reg.unitLadder.find(b=>u>=b.unitsMin&&u<=b.unitsMax);
   if(b){el=(b.siteMin==null||a>=b.siteMin)&&(b.siteMax==null||a<=b.siteMax)
    &&(b.frontageMin==null||(f!=null&&f>=b.frontageMin))
    &&(b.frontageMax==null||(f!=null&&f<=b.frontageMax));
    rentalOnly=!!b.rentalOnly;}}
  else{
   const[ma,mf,xa,xf]=u>=6?[557,15.1,null,null]:u===5?[464,13.4,null,null]:u===3?[306,10,463,13.3]:[306,10,null,null];
   el=a>=ma&&f>=mf&&(xa===null||a<=xa)&&(xf===null||f<=xf);}
  if(el){ok.push(u);if(u<=smax&&!rentalOnly)okS.push(u);}}
 return{strata:okS.length?[okS[0],okS[okS.length-1]]:null,rental:ok.length?[ok[0],ok[ok.length-1]]:null};}
function unitRange(a,f){return unitRangeFor(ACTIVE.regimes&&ACTIVE.regimes.r31,a,f);}
function ladderNeedsFrontage(reg){
 reg=reg||(ACTIVE.regimes&&ACTIVE.regimes.r31)||{};
 if(reg.unitsPerHa||reg.unitCap)return false;
 return reg.unitLadder?reg.unitLadder.some(b=>b.frontageMin!=null||b.frontageMax!=null):true;}
/* Explain an empty unit ladder with the closest rung's measured gates. The
   ladder values and clause ids stay in IR; this helper only ranks and formats
   them, so other districts get the same diagnostic without name checks. */
function unitLadderBindings(reg,a,f){
 if(!reg.unitLadder)return[];
 const labels=ACTIVE.attr_label||{},candidates=[];
 for(const band of reg.unitLadder){
  const clause=(band.clauses&&band.clauses.length?band.clauses:[reg.clUnits||"unit ladder"]).join("/");
  const items=[];
  const add=(attr,value,op,limit)=>items.push({attr,label:labels[attr]||attr,clause,
   note:"unit ladder binding gate",value,req:op+" "+limit,
   text:(attr==="area"?"site area ":"frontage ")+R(value,2)+" "+(op===">="?"<":">")+" "+limit,
   distance:Math.abs(value-limit)/(Math.abs(limit)||1)});
  if(band.siteMin!=null&&a<band.siteMin)add("area",a,">=",band.siteMin);
  if(band.siteMax!=null&&a>band.siteMax)add("area",a,"<=",band.siteMax);
  if(band.frontageMin!=null&&f<band.frontageMin)add("frontage",f,">=",band.frontageMin);
  if(band.frontageMax!=null&&f>band.frontageMax)add("frontage",f,"<=",band.frontageMax);
  if(items.length)candidates.push({items,score:items.reduce((sum,item)=>sum+item.distance,0)});}
 candidates.sort((a,b)=>a.items.length-b.items.length||a.score-b.score);
 return candidates.length?candidates[0].items.map(({distance,...item})=>item):[];}
function predicatePass(op,value,required){
 if(op===">=")return value>=required;
 if(op==="<=")return value<=required;
 if(op===">")return value>required;
 if(op==="<")return value<required;
 if(op==="==")return value===required;
 if(op==="!=")return value!==required;
 return false;}
function rectPts(x0,y0,w,d){return[[x0,y0],[x0+w,y0],[x0+w,y0+d],[x0,y0+d]];}
function localFrame(reg,theta){
 const o=centroid(reg),loc=rotPts(reg,-theta,o);
 const xs=loc.map(p=>p[0]),ys=loc.map(p=>p[1]);
 return{o,loc,minx:Math.min(...xs),maxx:Math.max(...xs),miny:Math.min(...ys),maxy:Math.max(...ys)};}
/* R() rounds to 2 dp, but the placement scan rounds AFTER the containment test — so the rounded
   coordinate names a rectangle that was never validated, and against a slanted boundary it can sit up
   to half a rounding step (~5 mm) OUTSIDE the region it was fitted into. scanFit's flexible branch
   already guards this by keeping the unrounded value when the rounded one fails; these paths did not.
   It stayed invisible because the growth loop re-places flexibly and overwrites the hit — but growth
   is skipped whenever requireCanonicalSeedWidth blocks it, which is every non-canonical seed, and then
   the unvalidated coordinate is what ships. Round only when the rounded rectangle still passes. */
const snapIn=(v,fits)=>{const r=R(v);return fits(r)?r:v;};
function scanRow(loc,minx,maxx,y,w,d,prefX){
 let best=null;
 for(let x=minx;x+w<=maxx+1e-9;x+=0.3)
  if(polyInPoly(rectPts(x,y,w,d),loc)){
   const sc=Math.abs(x+w/2-prefX);
   if(!best||sc<best.sc)best={sc,x:snapIn(x,rx=>polyInPoly(rectPts(rx,y,w,d),loc))};}
 return best?best.x:null;}
function fitOriented(reg,cands,theta){
 if(reg.length<3)return null;
 const F=localFrame(reg,theta),cx=(F.minx+F.maxx)/2;
 for(const[w,d]of cands)
  for(let y=F.miny;y+d<=F.maxy+1e-9;y+=0.3){
   const x=scanRow(F.loc,F.minx,F.maxx,y,w,d,cx);
   if(x!==null)return{x0:x,y0:snapIn(y,ry=>polyInPoly(rectPts(x,ry,w,d),F.loc)),w,d,theta,origin:F.o};}
 return null;}
function toWorld(rect){return rotPts(rectPts(rect.x0,rect.y0,rect.w,rect.d),rect.theta,rect.origin);}
/* ---- pathway evaluation (declarative predicates) ---- */
function evalPathway(pw,attrs){
 const fails=[],unknowns=[];
 for(const pr of pw.preds){
  const v=attrs[pr.attr];
  const item={attr:pr.attr,label:(ACTIVE.attr_label||{})[pr.attr]||pr.attr,clause:pr.clause,
   note:pr.label||"",value:v===null||v===undefined||v==="unknown"?"unknown":v,req:pr.op+" "+pr.value,
   ...(pr.ruleRef?{ruleRef:pr.ruleRef}:{}),...(pr.relaxRef?{relaxRef:pr.relaxRef}:{})};
  if(v===null||v===undefined||v==="unknown"){unknowns.push(item);continue;}
  const ok=predicatePass(pr.op,v,pr.value);
  if(!ok)fails.push(item);}
 let status,detail="";
 if(pw.channel==="legislative")status="legislative";
 else if(fails.length)status="fail";
 else if(unknowns.length)status="unknown";
 else if(pw.channel==="rezoning")status="rezoning";
 else status=pw.channel;
 if(pw.special==="UNITRANGE"){
  const reg=(ACTIVE.regimes&&ACTIVE.regimes[pw.form||"r31"])||{},clU=reg.clUnits||"3.1.2.1-3";
  if((attrs.frontage===null||attrs.frontage===undefined)&&ladderNeedsFrontage(reg)){
   status="unknown";
   unknowns.push({attr:"frontage",label:ACTIVE.attr_label.frontage,clause:clU,
    note:"interpretation required",value:"unknown",req:"defined"});
   detail="Frontage undefined on this lot; unit range awaits interpretation.";}
  else{
   const ur=unitRangeFor(reg,attrs.area,attrs.frontage);
   if(!ur.strata&&!ur.rental){
    status="fail";
    const bindings=unitLadderBindings(reg,attrs.area,attrs.frontage);
    if(bindings.length){
     fails.push(...bindings);
     detail="No unit count satisfies the ladder: "+bindings.map(item=>item.text+" (§"+item.clause+")").join("; ")+".";}
    else{
     fails.push({attr:"unit_range",label:(ACTIVE.attr_label||{}).unit_range||"Unit eligibility range",clause:clU,
      note:"",value:"empty set",req:"non-empty"});
     detail="No unit count satisfies the site bands.";}}
   else if(reg.unitsPerHa)
    detail="Feasible units: up to "+ur.rental[1]
     +(reg.unitsPerHa.high>reg.unitsPerHa.low
       ?" ("+reg.unitsPerHa.low+"/ha at FSR ≤ "+reg.unitsPerHa.fsrPivot.toFixed(2)+", "+reg.unitsPerHa.high+"/ha above)"
       :" ("+reg.unitsPerHa.low+" units per ha)");
   else detail="Feasible units: strata "+(ur.strata?ur.strata[0]+"-"+ur.strata[1]:"none")
    +" · all-rental "+(ur.rental?ur.rental[0]+"-"+ur.rental[1]:"none");}}
 const relaxAvailable=status==="fail"&&unknowns.length===0&&fails.length>0&&fails.every(item=>item.relaxRef)
  ?[...new Map(fails.map(item=>[item.relaxRef.clause+"|"+item.relaxRef.register,item.relaxRef])).values()]:[];
 return{status,fails,unknowns,detail,relaxAvailable};}
/* ---- geometry screen (minimal viable templates) ---- */
function resolveTpl(id){const T=ACTIVE.templates||{};const t=T[id];return typeof t==="string"?T[t]:t;}
/* Resolve a regime's setbacks against parcel attrs: contextual front yards (sbFrontRule)
   come from the declared attribute; proportional side yards (sideRule) from frontage.
   Missing inputs return an honest error, never a guessed number. */
function resolveSb(reg,attrs,frontage,base){
 const sb={...(base||reg.sb)};
 if(reg.sbFrontRule&&sb.front_street==null){
  const v=attrs?attrs[reg.sbFrontRule.declaredAttr]:undefined;
  if(typeof v==="number"&&isFinite(v))sb.front_street=v;
  else return{err:"Front yard here is the average of the 2 adjacent front yards ("
   +reg.sbFrontRule.clause+") — data needed. Declare '"+reg.sbFrontRule.declaredAttr
   +"' to place massing.",needAttr:reg.sbFrontRule.declaredAttr,clause:reg.sbFrontRule.clause};}
 if(reg.sideRule){
  if(frontage==null)return{err:"Side yard is proportional to site width ("
   +reg.sideRule.clause+") and the frontage is undefined on this lot."};
  const s=frontage<=reg.sideRule.widthThreshold?R(frontage*reg.sideRule.pctIfLe):reg.sideRule.fixedIfOver;
  sb.side_interior=s;sb.side_flanking=s;}
 /* §3.1.2.13 (RM §3.1 only): where a side yard is located on a flanking street AND the front doors of the
    building face that flanking street, the minimum side yard is 2.4 m rather than the §3.1.2.5 figure.
    Two limbs, two different kinds of fact: corner-ness is parcel geometry (an edge classified
    side_flanking), door orientation is a declared PROPOSAL fact. Absent the declaration the base figure
    stands — the clause only ever RAISES the yard, so not applying it is the compliant reading for a
    building whose doors face the front street, not a guess. Runs after sideRule so it wins. */
 if(reg.sbFlankRule&&attrs){
  const fr=reg.sbFlankRule;
  if((!fr.requiresCorner||attrs.is_corner===true)&&attrs[fr.declaredAttr]===true)sb.side_flanking=fr.m;}
 if(sb.front_street==null)return{err:"Front setback is not defined for this regime."};
 if(sb.side_interior==null)sb.side_interior=0;
 if(sb.side_flanking==null)sb.side_flanking=0;
 if(sb.rear_lane==null)sb.rear_lane=0;
 return{sb};}
/* §3.1.2.14 (RM §3.1 only): on a corner site where the front doors face the flanking street, "a maximum
   building depth is not required" — the §3.1.2.9 percentage cap simply does not bind. Withholding it was
   under-permissive. FSR, coverage and the rear yard still bind, so the solver stays compliance-first;
   they just become the governing constraints instead of the depth cap. */
function depthExempt(reg,attrs){
 const r=reg&&reg.depthExemptRule;
 if(!r||!attrs)return false;
 if(r.requiresCorner&&attrs.is_corner!==true)return false;
 return attrs[r.declaredAttr]===true;}
/* §3.1.2.16 (RM §3.1 only): where an entrance at or above 1.5 m of grade, or more than 0.6 m below grade,
   is connected to grade by stairs projecting into a courtyard, separation must be at least 9.1 m —
   overriding the §3.1.2.11(c) 7.3 m. More restrictive, so it must bind the SOLVER (the chain spacing),
   not just the check row, or we would place a building the by-law forbids. */
function sepRequired(reg,attrs,scen){
 let s=reg.sepPairs?reg.sepPairs.cross:(reg.sep!=null?reg.sep:6.1);
 const r=reg.sepStairRule;
 if(r&&attrs&&scen&&(!r.comp||scen.comp===r.comp)&&attrs[r.declaredAttr]===true&&r.m>s)s=r.m;
 return s;}
function geoScreen(P,interp,pwid){
 const spec=resolveTpl(pwid);
 if(!spec)return{status:"na",boxes:[],note:"No form model for this pathway (non-res / existing / rezoning / legislative)."};
 if(!interp||!interp.classes)return{status:"locked",boxes:[],note:"Awaiting interpretation of edge classes."};
 const th=interp.theta;
 if(spec.main){
  const rs32=resolveSb(ACTIVE.regimes.r32,P.attrs,interp.frontage);
  if(rs32.err)return{status:"locked",boxes:[],note:rs32.err};
  const std=buildable(P.pts,interp.classes,rs32.sb),cy=buildable(P.pts,interp.classes,{...rs32.sb,rear_lane:0.9});
  const band=cy.length>2?cy:[];
  const m=fitOriented(std,spec.main.cands,th);
  let l=null;
  if(band.length>2){
   const F=localFrame(band,th);
   for(const[w,d]of spec.lane.cands){let done=false;
    for(let y=F.maxy-d;y>=F.miny-1e-9&&!done;y-=0.3){
     const x=scanRow(F.loc,F.minx,F.maxx,y,w,d,(F.minx+F.maxx)/2);
     if(x!==null){l={x0:x,y0:snapIn(y,ry=>polyInPoly(rectPts(x,ry,w,d),F.loc)),w,d,theta:th,origin:F.o};done=true;}}
    if(l)break;}}
  if(m&&l)return{status:"fit",boxes:[{rect:m,h:spec.main.h,role:"front"},{rect:l,h:spec.lane.h,role:"rear"}],note:""};
  const why=[];if(!m)why.push("main house does not fit the standard region");
  if(!l)why.push("laneway does not fit the rear band");
  return{status:"nofit",boxes:[],note:why.join("; ")+"."};}
 let cands=spec.cands;
 if(spec.dynamic){
  const ur=unitRange(P.attrs.area,interp.frontage);
  const rng=ur.strata||ur.rental;
  if(!rng)return{status:"na",boxes:[],note:"Unit range empty at predicate tier."};
  cands=rng[0]<=4?[[7.2,11.0],[10.0,9.5],[11.0,10.0]]:[[13.2,10.0],[10.5,12.0]];}
 const reg=buildable(P.pts,interp.classes,ACTIVE.regimes.r31.sb);
 const f=fitOriented(reg,cands,th);
 if(f)return{status:"fit",boxes:[{rect:f,h:spec.h,role:"front"}],note:""};
 const F=reg.length>2?localFrame(reg,th):null;
 const need=Math.min(...cands.map(c=>c[1]));
 return{status:"nofit",boxes:[],
  note:"Smallest template needs ≥"+need+" m depth; buildable extent is about "
   +(F?R(F.maxx-F.minx,1)+" × "+R(F.maxy-F.miny,1):"0 × 0")+" m."};}
/* ---- scenario placement (adaptive width, constraint-driven growth) ---- */
function buildScenario(P,interp,scenIn,reg,pathwayOrForm){
 const scen=JSON.parse(JSON.stringify(scenIn));
 const pw=pathwayOrForm&&typeof pathwayOrForm==="object"?pathwayOrForm:null;
 const growth={...MASSING_GROWTH_DEFAULTS,...(ACTIVE.massingGrowth||{}),...(reg.massingGrowth||{})};
 /* §3.1.2.13/§3.1.2.14 do not describe a narrower building — they describe a building TURNED to face
    the flanking street. That is the whole reason §3.1.2.14 removes the maximum building depth: once the
    doors are on the flanking street the row runs BACK ALONG THE SITE, so its depth measured from the
    front-street datum (§4.5.1) becomes the long dimension and any depth cap would forbid the form
    outright. Modelling only the 2.4 m yard would impose the rule's cost without producing the shape the
    rule exists for.

    Rotating the building's local frame by +90° expresses exactly that: localFrame maps world to local by
    rotating -theta, so at +90° the world +x direction (the flanking edge) becomes local -y — the face the
    solver treats as the front and the renderer puts doors on — while world +y (the site's depth) becomes
    local +x, the axis the unit row is laid out along. buildable() is edge-class driven and so is
    unaffected; every yard keeps its own figure.

    Courtyard schemes are excluded: their chain is front-of-site building, separation, rear building
    (§3.1.2.11(c)), and under rotation the "rear" building would sit BESIDE the front one rather than
    behind it, which is not what that clause dimensions. Those keep the base orientation. */
 const reorient=!!(reg.depthExemptRule&&reg.depthExemptRule.reorient
  &&depthExempt(reg,P.attrs)&&scen.comp!=="courtyard");
 const th=interp.theta+(reorient?90:0);
 const rs=resolveSb(reg,P.attrs,interp.frontage,(scen.comp==="courtyard"&&reg.sbCy)?reg.sbCy:reg.sb);
 if(rs.err)return{err:rs.err,needAttr:rs.needAttr,clause:rs.clause};
 const sb=rs.sb;
 const sepReq=R(sepRequired(reg,P.attrs,scen)+0.05);
 /* §4.7.2(c) covered entry, where the regime declares one (`frontPorch`): the porch is a structure
    PROJECTING in front of the wall, and this schedule gives a duplex no projection allowance — §4.3.1
    lists townhouses, mixed-use buildings, triplexes and freehold rowhouses only, and even there it
    permits the basement area BELOW a porch to project, not the porch. So the BODY is held back by the
    porch depth and the porch itself occupies the required front-yard line. Only the RM `dx` regime
    defines frontPorch, so every other district and regime is untouched by construction. */
 const porchM=((reg.massingForm&&reg.massingForm.frontPorch)||{}).projectionM||0;
 const sbBody=porchM?{...sb,front_street:(sb.front_street||0)+porchM}:sb;
 const regn=buildable(P.pts,interp.classes,sbBody);
 if(regn.length<3)return{err:"Buildable region is empty."};
 const F=localFrame(regn,th),cx=(F.minx+F.maxx)/2;
 /* §4.5.1's datum must stay the TRUE required front-yard line, not the held-back body line, or the
    porch would be silently exempt from the depth cap. Express the unadjusted region in THIS frame —
    a second localFrame() would rotate about a different centroid and the two minys would not be
    comparable (the same trap the rear-band code documents). */
 const frontDatumY=porchM
  ?Math.min(...rotPts(buildable(P.pts,interp.classes,sb),-th,F.o).map(p=>p[1]))
  :F.miny;
 const siteF=reg.depthRule?localFrame(P.pts,th):null;
 const depthCap=depthExempt(reg,P.attrs)?Infinity
  :(reg.depthRule?R((siteF.maxy-siteF.miny)*reg.depthRule.pctSiteDepth,1)
  :(reg.depthMax!=null?reg.depthMax:Infinity));
 const widthCapRaw=reg.widthMax!=null?reg.widthMax:Infinity;
 /* Turning the building swaps which local axis each cap governs. §3.1.2.14 frees the dimension running
    back from the front street; §3.1.2.10's maximum building WIDTH must therefore be the other one, the
    dimension parallel to the front street — which after rotation is local y (the unit depth), not the
    row length. Applying the 27 m cap to the row length instead would re-impose a depth limit through the
    width rule, undoing the exemption. INTERPRETATION: the schedule defines building depth measurement
    (§4.5) but not width, so this reading is inferred from §3.1.2.14's purpose rather than stated.
    It does not bind on any compiled seed either way. */
 const widthCap=reorient?Infinity:widthCapRaw;
 const acrossCap=reorient?widthCapRaw:Infinity;
 /* ── §3.1 corner "L": a row along each street, with a break at the corner ─────────────────────────
    The RM-8/8A Guidelines are explicit about the corner form, and it is NOT a building turned wholly to
    the flanking street. A row perpendicular to the street may be considered only on a corner site where
    an "L" configuration is possible (§4.2(d)); a corner site should carry a row of units along EACH
    street with a break at the corner of at least 4.6 m (§4.2(e)); and fronts and entrances should
    address both streets, with both street elevations fully designed (§2.3(c) Orientation — corrected
    2026-08-06 from a cited §4.11.1(c), which does not exist: §4.11.1 is "Separation between infill and
    other dwellings" and carries only an (a)).

    Leg A keeps the base orientation and fronts the front street. Leg B is rotated +90° and fronts the
    flanking street. localFrame rotates the region ABOUT ITS CENTROID and returns absolute rotated
    coordinates, so converting between the two frames carries that origin offset — with o = centroid,
    a base-frame point (px,py) is (ox + py - oy, oy - px + ox) in the +90° frame. Dropping the offset
    puts leg B outside the region entirely.

    §3.1.2.10's 27 m maximum width is applied to each leg along its OWN street: Guidelines §4.10.2 ties
    the limit to compatibility with the existing streetscape, which is a per-frontage judgement, not a
    measurement across the corner. §3.1.2.11(a) (3.1 m between buildings on a site frontage) is the
    binding legal separation; the 4.6 m break is the Guidelines' larger figure and governs here. */
 const cornerL=reorient&&reg.cornerL&&scen.comp==="single"&&!scen.rear?(()=>{
  const bm=reg.cornerL.breakM,U=scen.units,F0=localFrame(regn,interp.theta);
  const availB=F0.maxy-F0.miny,minW=growth.minUnitWidthM;
  const ox=F0.o[0],oy=F0.o[1];
  /* base frame -> +90° frame, about the shared centroid */
  const toF9=(x1,x2,y1,y2)=>({x0:ox+(y1-oy),y0:oy-(x2-ox),w:R(y2-y1,2),d:R(x2-x1,2)});
  /* §3.1.2.14 exempts a building whose front doors face the flanking street. Leg A's doors face the
     FRONT street, so the exemption does not reach it and its depth stays under the §3.1.2.9 cap. Both
     legs share a depth here, so applying leg A's cap to the pair is the conservative reading. */
  const siteF0=reg.depthRule?localFrame(P.pts,interp.theta):null;
  const legDepthCap=reg.depthRule?R((siteF0.maxy-siteF0.miny)*reg.depthRule.pctSiteDepth,1)
   :(reg.depthMax!=null?reg.depthMax:Infinity);
  let widest=0;
  /* Which condition actually stopped the search. The decline used to assert the
     width reason unconditionally, which was wrong whenever the widths passed and
     something else bound — and it read as authoritative because it quotes the
     Guidelines. Record the furthest stage any combination reached instead. */
  let sawWidthCap=false,sawLegBLong=false,sawLegANarrow=false,
      sawLegAFail=false,sawLegBFail=false,sawBreakFail=false,narrowestGap=null,longestB=null;
  /* ── Liveability floors: this form DECLINES rather than degrades ──────────────────────────────
     The search used to walk both depth and width down to the engine's 3.0 m packing floor, which on a
     20 m corner produced 3.0 x 5.7 m units at 7% site coverage — legal against every numeric cap, and
     not a dwelling anyone would build. Two floors, both carried in the rulepack with their source:

       width  >= cornerL.minUnitWidthM (3.9 m gross = the Guidelines' 3.6 m clear + the 0.3 m party
              wall the liveability advisory already assumes). The Guidelines expressly allow narrower
              units "if improved liveability is provided", so this is the floor for an AUTO-GENERATED
              form, not a legal minimum — a designer may still go under it deliberately.

       depth  is not searched at all. It is the typology seed's authored depth, clamped only by the
              §3.1.2.9 cap. Nothing in the schedule or the Guidelines sanctions a shallower unit;
              depth shrinking was solver convenience that happened to be the main driver of the
              unlivable result. Width may narrow to pack a row; depth may not.

     Each leg must also hold at least cornerL.minUnitsPerLeg units — §4.2(e) asks for a "row of units
     along each street", and a single unit is not a row. */
  const liveW=reg.cornerL.minUnitWidthM!=null?reg.cornerL.minUnitWidthM:minW;
  const perLeg=reg.cornerL.minUnitsPerLeg!=null?reg.cornerL.minUnitsPerLeg:1;
  const legD=R(Math.min(scen.front.d,legDepthCap),1);
  /* Split first, width second. "A row of units along each street" (§4.2(e)) means the balance of the
     split matters more than the last 10 cm of unit width — searching width first returned a 1+3 split
     with one leg reduced to a single unit, which is not a row. */
  /* WHERE THE §4.2(e) BREAK IS TAKEN. The clause asks for "a row of units along each street with a
     'break' at the corner of a minimum of 4.6 m" and does not say along which axis it is measured.
     Two arrangements satisfy it:
       front_run — the front-street row runs the FULL frontage and the flanking row is set BACK behind
                   it, so the break is taken along the depth. Both rows keep their full length.
       corner    — both rows start at the front street and the break is taken across the frontage, so
                   the flanking row's DEPTH is subtracted from the front row's available width.
     Only `corner` existed, and it truncates the front row for no reason the Guidelines give: on a
     30 x 58 m corner it yielded 3 + 6 = 9 units where front_run yields 6 + 6 = 12 at the same unit
     width, coverage 33% against a 55% cap. front_run is tried first for that reason; `corner` still
     wins on sites too shallow to set the flanking row back. */
  const MODES=["front_run","corner"];
  for(let a=Math.floor(U/2);a>=perLeg;a--){
   const b=U-a;if(b<perLeg)continue;
   for(const mode of MODES){const d=legD;
    const front=mode==="front_run";
    // front_run: the front row spans the frontage; the flanking row gives up depth for the break.
    // corner:    the flanking row keeps the full depth; the front row gives up width for the break.
    const legAmax=front?(F0.maxx-F0.minx):((F0.maxx-d-bm)-F0.minx);
    const legBmax=front?(availB-d-bm):availB;
    const yB0=front?F0.miny+d+bm:F0.miny;
    if(legAmax>widest)widest=legAmax;
    if(legAmax<liveW||legBmax<liveW)continue;
    for(let w=scen.front.w_u;w>=liveW-1e-9;w=R(w-growth.widthStepM,1)){
     const WA=R(a*w,2),LB=R(b*w,2);
     /* Four distinct reasons hide in this one test; keep them apart or the decline
        below names the wrong one. */
     if(WA>legAmax+1e-9||LB>legBmax+1e-9||WA>widthCapRaw+1e-9||LB>widthCapRaw+1e-9){
      if(WA>widthCapRaw+1e-9||LB>widthCapRaw+1e-9)sawWidthCap=true;
      if(LB>legBmax+1e-9){sawLegBLong=true;
       if(longestB===null||legBmax>longestB)longestB=legBmax;}
      if(WA>legAmax+1e-9)sawLegANarrow=true;
      continue;}
     /* Both legs are SCANNED, not pinned. Each was previously fixed to a corner of
        the buildable region's BOUNDING BOX — leg A at (minx,miny), leg B hard against
        maxx — so on any lot whose region is not an exact rectangle (i.e. every real
        survey) the pair was rejected while the room for it existed. Measured on
        1508 W 57th: leg A needed 9.0 m against 9.42 m available and leg B 23.4 m
        against a 26.5 m longest fit, yet the L was declined at every split and width.
        The two candidate sets are built independently and paired on the §4.2(e) break,
        which is the only coupling between them; the pair disturbing the canonical
        corner least wins, so a rectangular region still returns exactly the old
        answer at zero offset. */
     const NUD=1.5,ST=0.1;
     const fitsA=[];
     for(let ax=0;ax<=NUD+1e-9;ax=R(ax+ST,1))for(let ay=0;ay<=NUD+1e-9;ay=R(ay+ST,1))
      if(polyInPoly(rectPts(F0.minx+ax,F0.miny+ay,WA,d),F0.loc))fitsA.push([ax,ay]);
     if(!fitsA.length){sawLegAFail=true;continue;}
     const fitsB=[];
     for(let bx=0;bx<=NUD+1e-9;bx=R(bx+ST,1))for(let by=0;by<=NUD+1e-9;by=R(by+ST,1)){
      const b9t=toF9(F0.maxx-d-bx,F0.maxx-bx,yB0+by,yB0+by+LB);
      if(polyInPoly(rectPts(b9t.x0,b9t.y0,b9t.w,b9t.d),F.loc))fitsB.push([bx,by,b9t]);}
     if(!fitsB.length){sawLegBFail=true;continue;}
     let pick=null;
     for(const [ax,ay] of fitsA)for(const [bx,by,b9t] of fitsB){
      /* front_run carries its break along the depth by construction (yB0 already
         sets the flanking row back by d + bm), so only `corner` tests the gap
         across the frontage. */
      const gapTry=front?bm:R((F0.maxx-d-bx)-(F0.minx+ax+WA),2);
      if(gapTry<bm-1e-9){if(narrowestGap===null||gapTry>narrowestGap)narrowestGap=gapTry;continue;}
      const cost=ax+ay+bx+by;
      if(!pick||cost<pick.cost-1e-9)pick={ax,ay,bx,by,b9t,cost};}
     if(!pick){sawBreakFail=true;continue;}
     const rA={theta:interp.theta,origin:F0.o,x0:F0.minx+pick.ax,y0:F0.miny+pick.ay,w:WA,d};
     const rB={theta:interp.theta+90,origin:F0.o,...pick.b9t};
     return{a,b,w,d,rA,rB,mode,
      gap:front?bm:R((F0.maxx-d-pick.bx)-(rA.x0+WA),2),
      availA:R(legAmax,1),availB:R(legBmax,1)};}}}
  /* Report the furthest stage reached, most specific first. Only the last branch
     is the historical width message, and it is now only used when width really is
     what bound. */
  const lGuide=" The Guidelines' corner form is a row of units along each street with a "+bm
   +" m break at the corner (§4.2(e)).";
  if(sawBreakFail)return{decline:"liveability",
   err:"The two rows of the corner form fit this site individually, but not with the "+bm
    +" m break the Guidelines ask for between them"
    +(narrowestGap!==null?" — the widest gap available is "+R(narrowestGap,1)+" m":"")
    +"."+lGuide+" A wider corner assembly is needed (§4.2(d))."};
  if(sawLegBFail)return{decline:"liveability",
   err:"The flanking-street row does not fit this site. It needs "+R(U-perLeg,0)+"× units of at least "
    +liveW+" m at a depth of "+legD+" m along the flanking street, and no position inside the required "
    +"yards holds it."+lGuide+" Leg depth is the typology's own and is never shrunk: the Guidelines "
    +"permit narrower units \"if improved liveability is provided\", but nothing permits shallower ones."};
  if(sawLegAFail)return{decline:"liveability",
   err:"The front-street row cannot be positioned inside the required yards at any offset, at the "
    +legD+" m depth this typology carries."+lGuide};
  /* Both legs short of their length across the two arrangements means the site is
     simply too small for this unit count in an L — naming only one of them sends
     the reader after the wrong dimension. */
  if(sawLegBLong&&sawLegANarrow)return{decline:"liveability",
   err:"This site is too small for a "+U+"-unit corner form. Neither arrangement fits: running the "
    +"front-street row full width leaves too little depth for the flanking row, and setting the "
    +"flanking row against the front street leaves too little frontage for the front row — at the "
    +liveW+" m minimum unit width, in both cases."+lGuide+" A larger corner assembly is needed (§4.2(d))."};
  if(sawLegBLong)return{decline:"liveability",
   err:"The flanking-street row is longer than this site allows. At the "+liveW+" m minimum unit width "
    +(U-perLeg)+" units need "+R((U-perLeg)*liveW,1)+" m along the flanking street"
    +(longestB!==null?", and only "+R(longestB,1)+" m is available between the required yards":"")
    +"."+lGuide+" A deeper corner site is needed (§4.2(d))."};
  if(sawWidthCap)return{decline:"liveability",
   err:"The corner form exceeds the maximum building width on this site — the rows fit the yards, but "
    +"not that cap."+lGuide};
  return{decline:"liveability",err:"This site is too narrow for a liveable corner form, so none is generated. The Guidelines' "
   +"corner form is a row of units along each street with a "+bm+" m break at the corner (§4.2(e)); "
   +"across this site the flanking row's "+legD+" m depth, that break and the front-street row must all "
   +(widest>0?"fit between the side yards, leaving at most "+R(widest,1)+" m for the front-street row — "
    :"fit between the side yards, and they cannot: there is no room left for the front-street row — ")
   +"not enough for "+perLeg+"+ units per leg at the "+liveW+" m minimum width. That width floor is the "
   +"Guidelines' 3.6 m clear (§4.4(b)) plus a party wall, and the "+legD+" m depth is the typology's own, "
   +"never shrunk: the Guidelines permit narrower units \"if improved liveability is provided\", but "
   +"nothing permits shallower ones. Packing the L in anyway would have produced units around "
   +minW+" m wide at a fraction of the permitted site coverage — compliant with every numeric cap and "
   +"not a dwelling worth building. A wider corner assembly is needed; the Guidelines contemplate "
   +"perpendicular rows on corner sites and on larger assemblies (§4.2(d))."};})():null;
 if(cornerL&&cornerL.err)return{err:cornerL.err,decline:cornerL.decline};
 if(cornerL){
  /* Both legs are front-role, so they take the front ratio. Stated rather than left to mk()'s fallback
     so a pack that ever sets a non-0.5 partial3 reaches the legs too. */
  const mkLeg=(name,rect,slices)=>mk(name,"front",rect,
   {...scen.front,slices,w_u:cornerL.w,d:cornerL.d,p3Ratio:reg.partial3});
  const A=mkLeg("Front-street row",cornerL.rA,cornerL.a);
  const B=mkLeg("Flanking-street row",cornerL.rB,cornerL.b);
  B.faceFlank=true;
  [A,B].forEach(b=>{b.cornerBreak=cornerL.gap;b.cornerL=true;});
  const placedL=[A,B];
  const footL=placedL.reduce((n,b)=>n+(b.foot!=null?b.foot:b.rect.w*b.rect.d),0);
  const gfaL=placedL.reduce((n,b)=>n+(b.fsrExempt?0:b.gfa),0);
  const capL=reg.sep!==undefined?reg.fsr:(pw&&typeof pw.fsrCap==="number"?pw.fsrCap:reg.fsr);
  if(capL!=null&&gfaL/P.attrs.area>capL+growth.entitlementEpsilon)
   return{err:"The L configuration at this unit count exceeds the "+capL.toFixed(2)+" FSR entitlement."};
  if(reg.coverage!=null&&footL/P.attrs.area>reg.coverage+growth.entitlementEpsilon)
   return{err:"The L configuration at this unit count exceeds the "
    +Math.round(reg.coverage*100)+"% site coverage entitlement."};
  scen.front.w_u=cornerL.w;scen.front.d=cornerL.d;scen.comp="corner_l";
  return{placed:placedL,scen,reg:regn};}
 const seed={wf:scen.front.w_u,wr:scen.rear?scen.rear.w_u:0,
  df:scen.front.d,dr:scen.rear?scen.rear.d:0};
 /* A typology seed carries its preferred depth, which can exceed a particular district/lot's cap (e.g.
    the triplex seed is 12.5 m; a 30 m-deep lot caps at 40% = 12.0 m). tryChain rejects df > depthCap
    outright, and the retry loop below only shrinks WIDTH — so the solver walked the width down to the
    minimum and failed with a misleading "…even at the 3 m minimum unit width" when depth was the real
    constraint. Clamp the seed depth to the cap instead: the form places, compliant, at the deepest the
    district allows. Growth still re-expands depth up to the cap on lots that permit it. */
 const seedDepthClamped=depthCap!==Infinity&&(seed.df>depthCap+1e-9||seed.dr>depthCap+1e-9);
 const dims={...seed};
 if(depthCap!==Infinity){
  dims.df=Math.min(dims.df,depthCap);
  if(scen.rear)dims.dr=Math.min(dims.dr,depthCap);}
 let laneFrame=null;
 if(scen.comp==="laneway"&&scen.lane){
  const bandReg=buildable(P.pts,interp.classes,{...sb,rear_lane:0.9});
  if(bandReg.length>2){
   /* Express the rear band in the SAME local frame as the main chain (F.o).
      Two localFrame() calls use different rotation centres; for theta != 0 the
      frames differ by a translation, and comparing y across them silently
      empties the scan range (legacy frame bug, exposed by map-frame parcels). */
   const loc=rotPts(bandReg,-th,F.o),xs=loc.map(p=>p[0]),ys=loc.map(p=>p[1]);
   laneFrame={loc,minx:Math.min(...xs),maxx:Math.max(...xs),maxy:Math.max(...ys)};}}
 const scanFit=(loc,minx,maxx,y,w,d,pref,flexible)=>{
  if(flexible&&maxx-minx>w+2e-7){
   const x=Math.max(minx+1e-7,Math.min(maxx-w-1e-7,pref-w/2));
   if(polyInPoly(rectPts(x,y,w,d),loc)){
    const rounded=R(x);
    return polyInPoly(rectPts(rounded,y,w,d),loc)?rounded:x;}}
  return scanRow(loc,minx,maxx,y,w,d,pref);};
 const tryChain=(d,flexible=false)=>{
  const W=R(scen.front.slices*d.wf),RW=scen.rear?R(scen.rear.units*d.wr):0;
  if(W>widthCap+1e-9||RW>widthCap+1e-9||d.df>depthCap+1e-9||d.dr>depthCap+1e-9)return null;
  if(d.df>acrossCap+1e-9||d.dr>acrossCap+1e-9)return null;
  const chain=scen.rear?d.df+sepReq+d.dr:d.df;
  for(let y=F.miny;y+chain<=F.maxy+1e-9;y+=growth.depthStepM){
   const roundedY=R(y),frontY=flexible&&scanFit(F.loc,F.minx,F.maxx,roundedY,W,d.df,cx,true)!==null?roundedY:y;
   /* §4.5.1: building depth is measured from the REQUIRED MINIMUM FRONT YARD to the rear of the building,
      not from the building's own front wall — so any front setback beyond the minimum still counts toward
      the depth cap. F.miny is that required line (buildable() insets the site by sb.front_street), so the
      §4.5.1 depth of the front building is (frontY + df) − F.miny. Reject rows where that breaks the cap.
      With the boundary tolerance above the front normally sits on the line and this is a no-op; it matters
      when the front cannot reach the line (irregular lots, courtyard schemes, flexible re-placement).
      Rear buildings keep physical depth — §4.5.1's datum is the front yard, which they do not front. */
   if(depthFromRequiredFrontYard()&&reg.depthRule&&(frontY+d.df)-frontDatumY>depthCap+1e-9)continue;
   const fx=scanFit(F.loc,F.minx,F.maxx,frontY,W,d.df,cx,flexible);
   if(fx===null)continue;
   let hit={fx,fy:flexible?frontY:snapIn(y,ry=>polyInPoly(rectPts(fx,ry,W,d.df),F.loc)),W};
   if(scen.rear){
    const rawRy=frontY+d.df+sepReq,roundedRy=R(rawRy);
    const ry=flexible&&scanFit(F.loc,F.minx,F.maxx,roundedRy,RW,d.dr,fx+W/2,true)!==null?roundedRy:rawRy;
    const rx=scanFit(F.loc,F.minx,F.maxx,ry,RW,d.dr,fx+W/2,flexible);
    if(rx===null)continue;
    hit={...hit,rx,ry:flexible?ry:snapIn(rawRy,v=>polyInPoly(rectPts(rx,v,RW,d.dr),F.loc)),RW};}
   if(scen.comp==="laneway"&&scen.lane){
    if(!laneFrame)continue;
    const clr=hit.fy+d.df+2.4;let lp=null;
    for(let ly=laneFrame.maxy-scen.lane.d;ly>=clr-1e-9&&!lp;ly-=growth.depthStepM){
     const roundedLy=R(ly),laneY=flexible&&scanRow(laneFrame.loc,laneFrame.minx,laneFrame.maxx,roundedLy,scen.lane.w,scen.lane.d,hit.fx+W/2)!==null?roundedLy:ly;
     const lx=scanRow(laneFrame.loc,laneFrame.minx,laneFrame.maxx,laneY,scen.lane.w,scen.lane.d,hit.fx+W/2);
     if(lx!==null)lp={x0:lx,y0:flexible?laneY:snapIn(ly,v=>polyInPoly(rectPts(lx,v,scen.lane.w,scen.lane.d),laneFrame.loc))};}
    if(!lp)continue;
    hit.lp=lp;}
   return hit;}
  return null;};
 let hit=null;
 while(!hit){
  hit=tryChain(dims);
  if(hit)break;
  if(scen.rear&&dims.wr>growth.minUnitWidthM+1e-9)dims.wr=R(dims.wr-growth.widthStepM,1);
  else if(dims.wf>growth.minUnitWidthM+1e-9)dims.wf=R(dims.wf-growth.widthStepM,1);
  else break;}
 if(!hit){
  /* Name the binding constraint. A bare "even at the minimum unit width" reads as a solver failure;
     when §3.1.2.13 has just widened the flanking-street yard it is the by-law, not the solver, that
     made this form unplaceable — and the reader needs the widths to see that for themselves. */
  const flankApplied=reg.sbFlankRule&&sb.side_flanking>=reg.sbFlankRule.m-1e-9;
  const availW=R(F.maxx-F.minx,1),needW=R(scen.front.slices*growth.minUnitWidthM,1);
  return{err:"No joint position fits front"+(scen.rear?" + rear with the "+sepReq+" m separation":"")
   +" even at the "+growth.minUnitWidthM+" m minimum unit width"
   +(seedDepthClamped?", with depth already clamped to the "+depthCap+" m cap":"")+"."
   +(flankApplied&&reorient
     ?" The building is turned to face the flanking street (§"+(reg.sbFlankRule.clause||"3.1.2.13")
      +"/§"+((reg.depthExemptRule||{}).clause||"3.1.2.14")+"), so the row runs back along the site and "
      +"each unit's depth is measured across the lot: §"+(reg.sbFlankRule.clause||"3.1.2.13")+" widened "
      +"the flanking-street yard to "+reg.sbFlankRule.m+" m, leaving "+R(F.maxy-F.miny,1)+" m between "
      +"that yard and the interior side yard, and this typology's units are "+scen.front.d
      +" m deep. A shallower unit would fit; this one does not."
    :flankApplied?" §"+(reg.sbFlankRule.clause||"3.1.2.13")+" widened the flanking-street side yard to "
      +reg.sbFlankRule.m+" m because the front doors face the flanking street, leaving "+availW
      +" m of buildable width; this form needs "+scen.front.slices+" units side by side, or "+needW
      +" m at the minimum.":"")};}
 const canonicalWidth=dims.wf>=seed.wf-1e-9&&(!scen.rear||dims.wr>=seed.wr-1e-9);
 const setTrial=(key,value)=>{const trial={...dims,[key]:value},trialHit=tryChain(trial,true);
  if(!trialHit)return false;Object.assign(dims,trial);hit=trialHit;return true;};
 if(growth.enabled&&(!growth.requireCanonicalSeedWidth||canonicalWidth)){
  while(setTrial("wf",R(dims.wf+growth.widthStepM,1))){}
  if(scen.rear)while(setTrial("wr",R(dims.wr+growth.widthStepM,1))){}
  while(setTrial("df",R(dims.df+growth.depthStepM,1))){}
  if(scen.rear)while(setTrial("dr",R(dims.dr+growth.depthStepM,1))){};}
 /* `frontY` is the y of the REQUIRED FRONT-YARD LINE in this frame — the buildable region's front
    boundary, which is the lot's front edge already inset by the front setback. depth451 needs it: a
    rect's y0 is an ABSOLUTE rotated coordinate, not an offset from the front of the lot, so the datum
    has to travel with the rect rather than be inferred from a setback figure. Carried on the rect so it
    survives mkBuilding round-trips through the massing editor. */
 const base={theta:th,origin:F.o,frontY:R(frontDatumY,3)};
 /* The partial-top-storey RATIO is a rulepack figure, not a constant. mk() has no `reg`, so it travels
    on the cfg — which both massing-editor call sites (r11.js `edit`, the workbench's `editMass`) already
    hand back verbatim as `p.cfg`, so it survives an edit round-trip the way `form` did not (item 23).
    Front buildings take reg.partial3; a REAR building takes reg.partial3Rear where the pack defines one
    — RM §3.1.2.12 allows the rear third storey 60% where the front regimes allow 50%. Only the RM packs
    define partial3Rear, so no other district's massing moves. */
 const p3RatioFor=role=>(role==="rear"&&reg.partial3Rear!=null?reg.partial3Rear:reg.partial3);
 /* A massing form normally belongs to the REGIME, because it describes how that use's envelope
    subdivides. §3.1 is the exception: it governs townhouse AND mixed-use residential building with one
    set of rules, so the form cannot hang off the regime without also restyling every townhouse. A
    scenario may therefore name a form out of the pack's `massingForms` table, and that wins. No
    scenario in any other district sets massingFormRef, so `reg.massingForm` remains the rule. */
 const scenForm=(scen.massingFormRef&&ACTIVE&&ACTIVE.massingForms&&ACTIVE.massingForms[scen.massingFormRef])||null;
 const activeForm=scenForm||reg.massingForm;
 const makePlaced=()=>{
  const frontCfg={...scen.front,w_u:dims.wf,d:dims.df,p3Ratio:p3RatioFor("front"),
   heightCapM:reg.hFront!=null?reg.hFront:null};
  /* The massing form applies to the principal street-facing building only; rear and laneway buildings
     keep their own regimes and are deliberately not subdivided. */
  const out=[mk("Front building","front",{...base,x0:hit.fx,y0:hit.fy,w:hit.W,d:dims.df},frontCfg,activeForm)];
  if(scen.rear){const rearCfg={...scen.rear,w_u:dims.wr,d:dims.dr,p3Ratio:p3RatioFor("rear")};
   /* The chain solver places the rear building immediately behind the required separation, which on a
      deep lot leaves it marooned mid-site with 8-12 m of rear yard. Where the rulepack asks for it, sit
      it on its required rear yard instead — against the lane, which is where a second principal building
      with vehicle access actually goes. The yard minimum is a MINIMUM with no maximum, and pushing the
      building back only widens the separation, so both stay satisfied.
      Only ever moves BACK (never forward, which could break the separation), and only if the moved
      rectangle still passes containment — an irregular lot may not accept it, in which case the chain
      position stands. */
   let ry=hit.ry;
   if(reg.rearPlacement&&reg.rearPlacement.mode==="against_rear_yard"){
    const back=R(F.maxy-dims.dr,2);
    if(back>=ry-1e-9&&polyInPoly(rectPts(hit.rx,back,hit.RW,dims.dr),F.loc))ry=back;}
   out.push(mk("Rear building","rear",{...base,x0:hit.rx,y0:ry,w:hit.RW,d:dims.dr},rearCfg));}
  if(scen.comp==="laneway"&&scen.lane)out.push(mk("Laneway house","lane",
   {...base,x0:hit.lp.x0,y0:hit.lp.y0,w:scen.lane.w,d:scen.lane.d},scen.lane));
  /* Mark the turned buildings. Consumers cannot infer this from rect.theta alone (a skew parcel also
     carries a non-zero theta), and both depth451 and the checks row need to know that local y is now
     measured from the flanking street rather than the front street. */
  if(reorient)out.forEach(b=>{b.faceFlank=true;});
  return out;};
 const effectiveFsrCap=()=>{
  let cap=reg.sep!==undefined?reg.fsr:(pw&&typeof pw.fsrCap==="number"?pw.fsrCap:reg.fsr);
  if(reg.fsrRule){const fru=reg.fsrRule,baseF=P.attrs.area<fru.areaThreshold?fru.belowFsr:fru.atOrAboveFsr;
   cap=scen.rental&&baseF<fru.condMaxFsr?fru.condMaxFsr:baseF;}
  if(reg.fsrBySite){const vals=reg.fsrBySite.any_of.map(rule=>{const v=rule.attr==="frontage"?interp.frontage:P.attrs[rule.attr];
    if(v==null||v==="unknown")return null;
    return rule.op==="<"?v<rule.value:rule.op==="<="?v<=rule.value:rule.op===">"?v>rule.value:rule.op===">="?v>=rule.value:v===rule.value;});
   const tier=vals.includes(true)?reg.fsrBySite.trigger_fsr:vals.includes(null)
    ?Math.min(reg.fsrBySite.default_fsr,reg.fsrBySite.trigger_fsr):reg.fsrBySite.default_fsr;
   cap=cap==null?tier:Math.min(cap,tier);}
  if(reg.fsrByFrontage){const rule=reg.fsrByFrontage,f=interp.frontage;
   const tier=f==null||f==="unknown"?Math.min(rule.below_fsr,rule.at_or_above_fsr)
    :(f>=rule.threshold_m?rule.at_or_above_fsr:rule.below_fsr);
   cap=cap==null?tier:Math.min(cap,tier);}
  return cap;};
 const compliant=placed=>{
  let gfa=0,foot=0,rearGfa=0;
  placed.forEach(pl=>{foot+=(pl.foot!=null?pl.foot:pl.rect.w*pl.rect.d);if(!pl.fsrExempt){gfa+=pl.gfa;if(pl.role==="rear")rearGfa+=pl.gfa;}});
  const cap=effectiveFsrCap(),permitted=reg.floorAreaFloorM2!=null
   ?Math.max(cap*P.attrs.area,reg.floorAreaFloorM2):cap*P.attrs.area;
  const fsrOk=reg.floorAreaFloorM2!=null?gfa<=permitted+1e-3:gfa/P.attrs.area<=cap+growth.entitlementEpsilon;
  const covOk=reg.coverage==null||foot/P.attrs.area<=reg.coverage+growth.entitlementEpsilon;
  const rearOk=!reg.fsrRearAllocMax||rearGfa/P.attrs.area<=reg.fsrRearAllocMax.pct+growth.entitlementEpsilon;
  return fsrOk&&covOk&&rearOk;};
 let placed=makePlaced();
 const trim=(key,step,floor)=>{while(!compliant(placed)&&dims[key]>floor+1e-9){
   const value=Math.max(floor,R(dims[key]-step,1));
   if(!setTrial(key,value))break;placed=makePlaced();}};
 if(!compliant(placed)){
  if(scen.rear)trim("dr",growth.depthStepM,seed.dr);
  trim("df",growth.depthStepM,seed.df);
  if(scen.rear)trim("wr",growth.widthStepM,seed.wr);
  trim("wf",growth.widthStepM,seed.wf);}
 if(!compliant(placed))return{err:"Canonical scenario exceeds the applicable FSR, coverage, or rear-allocation entitlement."};
 /* Dwelling count DERIVED from the residential floor area the form actually produced, where the form
    asks for it. A seed-authored count is a guess that stops responding the moment the envelope moves:
    the mixed-use seed said 6 units on 1,144 m² of residential floor (≈190 m² each), and the NGS seed
    said 4 on 314 m² (≈78 m² each, BELOW §3.1.1.3(a)'s 83–112 m² band, which would have made RM-8A's
    45% requirement unsatisfiable by construction). Only the residential BANDS count — the ground floor
    of a retail_base form is store, lobby and circulation, never a dwelling. Clamped to §3.1.1.5 so the
    tool cannot propose a count the density cap forbids. Inert for every seed that sets no form. */
 const uf=activeForm&&activeForm.unitsFromResidentialArea;
 if(uf){
  const host=placed.find(pl=>pl.stack&&pl.stack.bands);
  if(host){
   const resGfa=host.stack.bands.slice(1).reduce((n,b)=>n+b.w*b.d*b.storeys,0);
   let n=Math.max(uf.minUnits!=null?uf.minUnits:1,
    Math.floor(resGfa/(uf.avgUnitM2!=null?uf.avgUnitM2:100)));
   if(reg.unitsPerHa){
    const tot=placed.reduce((s2,pl)=>s2+(pl.fsrExempt?0:pl.gfa),0);
    const uh=reg.unitsPerHa;
    const rate=tot/P.attrs.area<=uh.fsrPivot?uh.low:uh.high;
    n=Math.min(n,Math.floor(P.attrs.area/10000*rate));}
   scen.units=Math.max(1,n);
   scen.unitsDerived={residentialGfaM2:R(resGfa,1),avgUnitM2:uf.avgUnitM2!=null?uf.avgUnitM2:100};}}
 scen.front.w_u=dims.wf;scen.front.d=dims.df;
 if(scen.rear){scen.rear.w_u=dims.wr;scen.rear.d=dims.dr;}
 return{placed,scen,reg:regn};}
/* A regime may carry a `massingForm` describing how the entitled envelope subdivides — currently the
   §3.6 house, whose reference is three gabled wings stepping down across the frontage with the tallest
   projecting to the street. The subdivision is REAL, not decoration: the secondary wings are recessed,
   so the building no longer fills its bounding rectangle, and `foot`/`gfa` must describe the wings or
   every area check would measure a shape that is not there. Because they shrink, the growth loop then
   re-expands the envelope until FSR or coverage binds — which is what keeps the articulated house using
   the entitlement rather than quietly giving it away. */
/* Two kinds of value live in a massingForm, and conflating them was a real mistake worth naming.
   PROPORTIONAL values divide a given extent and should scale — widthFrac splits whatever frontage the
   lot yields. DIMENSIONAL values are sized by human use and must NOT scale: the recess is porch depth,
   set by furniture and circulation, and it does not grow because the site is deeper. Held as a fraction
   of depth it reached 3.86 m on the deep lot — a porch the size of a room, drifting further from the
   reference exactly where the house was already most stretched. `recessM` is metres.
   The floor matters on the other end: 2.0 m out of an 8 m-deep house is a quarter of it, so a recess
   that would leave a secondary wing shallower than recessMinWingDepthM is reduced instead. */
/* A `retail_base` form stacks bands VERTICALLY rather than subdividing the plan: a commercial storey
   filling the buildable footprint, then residential storeys inset from it. The inset is REAL — the upper
   floor plates are smaller, so gfa is not footprint x storeys — and the bands carry their own
   floor-to-floor heights, which a single `fh` cannot express (4.0 m of retail under 3.0 m dwellings).
   The parapet takes whatever the height cap leaves once the bands and the cornice band are paid for,
   so the roofline stretches to the district rather than being pinned to the reference building. */
function bandsFor(rect,form,capM){
 if(!form||form.kind!=="retail_base"||!Array.isArray(form.bands)||!form.bands.length)return null;
 let z=0;const out=[];
 form.bands.forEach((b,i)=>{
  const inset=b.insetM||0;
  const w=Math.max(0.5,rect.w-2*inset),d=Math.max(0.5,rect.d-2*inset);
  const st=Math.max(1,b.storeys||1),fh=b.floorToFloorM||3;
  out.push({i,use:b.use||("band"+i),inset:R(inset,3),w:R(w,3),d:R(d,3),
   storeys:st,fh:R(fh,3),z0:R(z,3),z1:R(z+st*fh,3)});
  z+=st*fh;
  if(i===0)z+=(form.corniceBandM||0);});
 const stack=R(z,3);
 const pr=form.parapet||{};
 let par=pr.minM!=null?pr.minM:0.45;
 /* Two ways a parapet meets a height cap, and the reference decides which.
    `residual_of_height_cap` — the reference is TALLER than the cap, so the parapet absorbs the
    difference and the roofline stretches (mixed_retail_base: 12.45 m reference under an 11.5 m cap).
    `fixed_clamped_to_cap` — the reference already FITS, so it keeps its own parapet rather than being
    inflated into whatever slack the cap happens to leave, and only compresses if a tighter cap applies
    (ngs_corner_store: 11.20 m reference under the same 11.5 m cap). Inflating that one would have
    invented 0.30 m of parapet the reference does not have. */
 if(pr.mode==="residual_of_height_cap"&&capM!=null)par=Math.max(par,R(capM-stack,3));
 else if(pr.mode==="fixed_clamped_to_cap"){
  par=pr.refM!=null?pr.refM:par;
  if(capM!=null)par=Math.max(pr.minM!=null?pr.minM:0.45,Math.min(par,R(capM-stack,3)));}
 const fr=Array.isArray(pr.stepFracs)&&pr.stepFracs.length?pr.stepFracs:[1];
 return{bands:out,stackM:stack,parapetM:R(par,3),
  stepM:fr.map(f=>R(par*f,3)),
  balconyParapetM:R(par*(pr.balconyBayFrac!=null?pr.balconyBayFrac:1),3),
  topM:R(stack+par,3)};}
function wingsFor(rect,form,st){
 if(!form||!Array.isArray(form.wings)||!form.wings.length)return null;
 let recess=form.recessM!=null?form.recessM:0;
 const minWing=form.recessMinWingDepthM!=null?form.recessMinWingDepthM:0;
 if(recess>0&&rect.d-recess<minWing)recess=Math.max(0,rect.d-minWing);
 let x=0;const out=[];
 form.wings.forEach((w,i)=>{
  const ww=rect.w*w.widthFrac;
  const dy=(w.storeyDelta!=null||i>0)&&i>0?recess:0;   // wing 0 fronts the street; the rest step back
  const dd=Math.max(0.5,rect.d-dy);
  const storeys=Math.max(1,st+(w.storeyDelta||0));
  out.push({i,x0:R(x,3),w:R(ww,3),dy:R(dy,3),d:R(dd,3),
   storeys,ridgeFrac:w.ridgeFrac!=null?w.ridgeFrac:1});
  x+=ww;});
 return out;}
function mk(name,role,rect,cfg,form){
 const base=role==="rear"?0.4:role==="lane"?0.3:0.6;
 const fh=role==="rear"?2.75:role==="lane"?2.7:2.85;
 const st=cfg.storeys||(role==="rear"?2:3);
 const wall=base+st*fh;
 const roof=cfg.roof||"gable";
 /* cfg.partial3 says WHETHER this building carries a partial top storey; cfg.p3Ratio says how deep the
    governing clause lets it be. The 0.5 fallback is the pre-2026-08-11 constant, kept for any caller
    that predates p3Ratio (and for packs that set no ratio at all) so behaviour is unchanged there. */
 const p3r=cfg.p3Ratio!=null?cfg.p3Ratio:0.5;
 const p3=cfg.partial3?{d:R(rect.d*p3r),fh:2.7}:null;
 const capY=p3?wall+p3.fh:wall;
 const rise=roof==="flat_deck"?0.35:(role==="rear"?1.7:role==="lane"?1.9:2.2);
 const useForm=form&&(!form.appliesToRole||form.appliesToRole===role);
 const stack=useForm?bandsFor(rect,form,cfg.heightCapM):null;
 if(stack){
  /* Vertical-band branch. Footprint is the largest band (the retail base, inset 0); gfa sums each
     band's own plate; height is the stack plus the residual parapet. `storeys` is the sum across
     bands, which is what §3.1.2.3(a)'s "and 3 storeys" limb counts. */
  const foot=stack.bands.reduce((m,b)=>Math.max(m,b.w*b.d),0);
  const gfa=stack.bands.reduce((n,b)=>n+b.w*b.d*b.storeys,0);
  const storeys=stack.bands.reduce((n,b)=>n+b.storeys,0);
  return{name,role,rect,cfg,base:0,fh:stack.bands[0].fh,storeys,fullSt:storeys,p3:null,
   wall:R(stack.stackM),capY:R(stack.stackM),roof:"flat_deck",top:R(stack.topM),
   gfa:R(gfa,1),foot:R(foot,1),wings:null,stack,form,fsrExempt:false,
   /* Count STOREYS above the base, not bands — one residential band carrying two storeys read as
      "1 residential" in the height row, which is the number a reviewer checks against §3.1.2.3(a).
      "stepped" only where the parapet actually steps: ngs_corner_store carries one height, and
      calling that stepped describes a building the reader is not looking at. */
   roofName:"retail base + "+stack.bands.slice(1).reduce((n,b)=>n+b.storeys,0)
    +" residential storeys · "
    +(new Set(stack.stepM).size>1?"stepped parapet":"parapet")};}
 const wings=useForm?wingsFor(rect,form,st):null;
 const foot=wings?wings.reduce((n,w)=>n+w.w*w.d,0):rect.w*rect.d;
 /* A partial top storey has to be charged on BOTH branches. `capY` already adds
    its height whether or not the form subdivides into wings, so a winged form
    with partial3 set drew a roof tall enough to hold the half-storey while the
    wings-only floor-area sum ignored it — volume the drawing showed and the
    floor space ratio never paid for. Each wing carries the partial storey over
    its own depth, capped at p3.d, mirroring rect.w*p3.d on the plain branch.
    Inert unless a regime's massingForm defines wings AND the seed sets
    partial3: no district's own seeds do both today, so this only bites the
    cross-schedule case where one schedule's seed meets another's form. */
 const p3Wings=wings&&p3?wings.reduce((n,w)=>n+w.w*Math.min(w.d,p3.d),0):0;
 const gfa=wings?wings.reduce((n,w)=>n+w.w*w.d*w.storeys,0)+p3Wings
  :rect.w*rect.d*st+(p3?rect.w*p3.d:0);
 return{name,role,rect,cfg,base,fh,storeys:st+(p3?1:0),fullSt:st,p3,wall:R(wall),capY:R(capY),
  roof,top:R(capY+rise),gfa:R(gfa,1),foot:R(foot,1),wings,form:useForm?form:null,
  fsrExempt:role==="lane",
  roofName:(wings?"stepped wings · gable":roof==="gable"?"gable":roof==="hip"?"hip":"flat + parapet")
   +(p3?" · 3rd partial":"")};}
/* ---- compliance checks ---- */
function checks(P,interp,scen,placed,reg,pw){
 const rows=[],a=P.attrs.area,f=interp.frontage;
 const put=(cl,name,measured,pass,dep,na)=>rows.push({cl,name,measured,pass,dep:!!dep,na:!!na});
 const mains=placed.filter(pl=>pl.role!=="lane");
 let gfa=0,gfaEx=0,foot=0;
 /* pl.foot is the ACTUAL covered area — for a stepped-wing form that is less than the bounding
    rectangle, and coverage must measure the building rather than its envelope. */
 placed.forEach(pl=>{foot+=(pl.foot!=null?pl.foot:pl.rect.w*pl.rect.d);
  if(pl.fsrExempt)gfaEx+=pl.gfa;else gfa+=pl.gfa;});
 const site=P.pts,cls=interp.classes;
 const yard=(cName,pls)=>{let m=1e9;
  const fps=pls.map(pl=>toWorld(pl.rect));
  for(let i=0;i<site.length;i++)if(cls[i]===cName)
   for(const fp of fps)for(let k=0;k<fp.length;k++){
    m=Math.min(m,distPtSeg(fp[k],site[i],site[(i+1)%site.length]));
    const q=fp[(k+1)%fp.length];
    m=Math.min(m,distPtSeg([(fp[k][0]+q[0])/2,(fp[k][1]+q[1])/2],site[i],site[(i+1)%site.length]));}
  return m===1e9?null:R(m);};
 if(reg.sep!==undefined){ /* ---- multi-building regime (§3.1-style) ---- */
  const ur=unitRangeFor(reg,a,f);
  const cap=scen.rental?(ur.rental?ur.rental[1]:0):(ur.strata?ur.strata[1]:0);
  const lo=scen.rental?(ur.rental?ur.rental[0]:99):(ur.strata?ur.strata[0]:99);
  put(reg.clUnits||"3.1.2.1-3","Unit eligibility",
   (ladderNeedsFrontage(reg)?"frontage "+f+" m":"site area "+R(a,1)+" m²")+" → "
   +(scen.rental?"rental ":"strata ")+(cap?lo+"-"+cap:"empty")+" · scheme "+scen.units,
   scen.units>=lo&&scen.units<=cap,interp.prov==="jit");
  if(reg.fsrRule){
   const fru=reg.fsrRule;
   const base=a<fru.areaThreshold?fru.belowFsr:fru.atOrAboveFsr;
   let capF=base,how="";
   if(scen.rental&&base<fru.condMaxFsr){capF=fru.condMaxFsr;how=" · all-rental conditional route";}
   const over=gfa/a>capF+1e-4;
   put(fru.clause,"FSR ≤ "+capF.toFixed(2)+(capF!==base?" (conditional)":""),
    "GFA "+R(gfa,1)+" m² / FSR "+R(gfa/a,3)+how
    +(over&&gfa/a<=fru.condMaxFsr+1e-4?" · ≤"+fru.condMaxFsr.toFixed(2)+" reachable via conditional routes":""),
    !over);}
  else put(reg.clFsr,"FSR ≤ "+reg.fsr.toFixed(2),"GFA "+R(gfa,1)+" m² / FSR "+R(gfa/a,3),gfa/a<=reg.fsr+1e-4);
  const lift=reg.rearLift&&(a<reg.rearLift.areaLt
   ||(reg.rearLift.orNoSecondaryAccess&&P.attrs.has_rear_lane===false));
  placed.forEach(pl=>{
   const lim=pl.role==="rear"?(lift?reg.rearLift.h:reg.hRear):reg.hFront,
         st=pl.role==="rear"?(lift?reg.rearLift.st:reg.stRear):reg.stFront;
   put(pl.role==="rear"&&lift?reg.rearLift.clause:reg.clHeight,pl.name+" height / storeys",
    pl.top+" m / "+pl.storeys+" st ("+pl.roofName+")"+(pl.role==="rear"&&lift?" · rear limit lifted to "+lim+" m":""),
    pl.top<=lim&&pl.storeys<=st);});
  if(reg.partial3Rear!=null)placed.filter(pl=>pl.role==="rear").forEach(pl=>
   put(reg.clPartial3Rear||"3.1.2.12","Rear building third storey partial ≤ "+Math.round(reg.partial3Rear*100)+"%",
    pl.p3?("3rd storey depth "+pl.p3.d+" m = "+R(pl.p3.d/pl.rect.d*100,0)+"% of storey below"):"no third storey",
    !pl.p3||pl.p3.d<=pl.rect.d*reg.partial3Rear+1e-6));
  const fr=yard("front_street",placed);
  if(fr!==null)put(reg.clFront||"3.1.2.6","Front yard ≥ "+reg.sb.front_street+" m",fr+" m",fr>=reg.sb.front_street-0.02);
  /* Interior and flanking side yards are checked SEPARATELY. Collapsing them into one row against
     sb.side_interior (as this did) is only safe while the two requirements are equal — once §3.1.2.13
     raises the flanking yard to 2.4 m, a 1.3 m flanking yard would have passed a 1.2 m test. The
     required flanking figure comes from resolveSb so the row always states the number actually applied. */
  const rsMulti=resolveSb(reg,P.attrs,f,scen.comp==="courtyard"&&reg.sbCy?reg.sbCy:reg.sb);
  const sbReq=rsMulti.err?(scen.comp==="courtyard"&&reg.sbCy?reg.sbCy:reg.sb):rsMulti.sb;
  const s1=yard("side_interior",placed),s2=yard("side_flanking",placed);
  if(s1!==null)put(reg.clSide||"3.1.2.7","Side yard ≥ "+sbReq.side_interior+" m (interior)",
   R(s1)+" m",s1>=sbReq.side_interior-0.02);
  if(s2!==null){
   const flankLift=reg.sbFlankRule&&sbReq.side_flanking>=reg.sbFlankRule.m-1e-9;
   put(flankLift?(reg.sbFlankRule.clause||"3.1.2.13"):(reg.clSide||"3.1.2.7"),
    "Side yard ≥ "+sbReq.side_flanking+" m (flanking street)",
    R(s2)+" m"+(flankLift?" — raised from "+reg.sb.side_interior+" m because the front doors of the "
     +"building face the flanking street.":""),
    s2>=sbReq.side_flanking-0.02);}
  const rq=scen.comp==="courtyard"?(reg.sbCy?reg.sbCy.rear_lane:0.9):reg.sb.rear_lane,re=yard("rear_lane",placed);
  if(re!==null)put(reg.clRear||"3.1.2.8","Rear yard ≥ "+rq+" m",re+" m",re>=rq-0.02);
  if(reg.depthMax!=null||reg.widthMax!=null||reg.depthRule){
   const FS0=reg.depthRule?localFrame(P.pts,interp.theta):null;
   /* §3.1.2.14 lifts the depth cap entirely on a corner site whose front doors face the flanking street.
      State the exemption on the row rather than letting the cap silently vanish — the reader needs to see
      WHY an otherwise over-deep building passes, and that width/FSR/coverage still bind. */
   /* §3.1.2.14 is a per-BUILDING test — "where the front doors of a building face the flanking street".
      In an L only the flanking-street leg meets that; the front-street leg keeps the §3.1.2.9 cap. */
   const dEx=depthExempt(reg,P.attrs);
   const dcap=dEx?1e9:(reg.depthRule?R((FS0.maxy-FS0.miny)*reg.depthRule.pctSiteDepth,1)
    :(reg.depthMax!=null?reg.depthMax:1e9));
   const wcap=reg.widthMax!=null?reg.widthMax:1e9;
   placed.forEach(pl=>{const dep=depth451(pl,reg);
    /* When the building is turned to face the flanking street the local axes swap meaning: rect.w is
       the run BACK from the front street (the §4.5.1 depth, uncapped by §3.1.2.14) and rect.d is the
       dimension parallel to the front street. Naming them by the street they relate to avoids the row
       reading as though a 20 m building were 12 m deep. */
    if(pl.faceFlank){
     put(reg.depthExemptRule.clause||"3.1.2.14",pl.name+" depth / width",
      R(pl.rect.w,1)+" m back from the front street × "+R(pl.rect.d,1)+" m across the site — the "
      +"building faces the flanking street, so no maximum building depth is required. The dimension "
      +"parallel to the front street is the width for §"+(reg.clDims||"3.1.2.10")+" ("
      +(wcap<1e9?"≤ "+wcap+" m":"no cap")+"); FSR and site coverage still govern.",
      wcap>=1e9||pl.rect.d<=wcap+0.05);
     return;}
    /* A front-street leg of an L does not meet §3.1.2.14's condition, so it keeps the ordinary cap. */
    const plEx=pl.cornerL?false:dEx;
    const plCap=plEx?1e9:(reg.depthRule?R((FS0.maxy-FS0.miny)*reg.depthRule.pctSiteDepth,1)
     :(reg.depthMax!=null?reg.depthMax:1e9));
    put(plEx?(reg.depthExemptRule.clause||"3.1.2.14"):(reg.clDims||"3.1.2.9-10"),pl.name+" depth / width",
     dep+" × "+R(pl.rect.w,1)+" m"
     +(dep!==pl.rect.d?" (§4.5.1: measured from the required front-yard line)":"")
     +(plEx?" — no maximum building depth is required on a corner site where the front doors face the "
       +"flanking street; width ≤ "+(wcap<1e9?wcap+" m":"—")+", and FSR/site coverage still govern."
      :(reg.depthRule?" (caps "+plCap+" / "+(wcap<1e9?wcap:"—")+" m"
        +(pl.cornerL?" — this leg's doors face the front street, so §3.1.2.14 does not reach it":"")+")":"")),
     dep<=plCap+0.05&&pl.rect.w<=wcap+0.05);});}
  /* Site coverage. The §3.2 branch has reported this since it was written; this branch never did, so
     every §3.1 form — townhouse, mixed-use, and the two two-building forms — has been enforcing the cap
     in the solver (`covOk`, plus the placement guard) while showing the reader nothing. Enforced but
     unreported is the worst of the three states: the number was already in `stats.coverage_used`, and a
     building EDITED past the cap in the massing editor failed silently.
     Gated twice: only regimes defining `sep` reach this branch, and only those defining `coverage` emit
     the row. R1-1, RT-7 and RT-9 pass the first gate and fail the second — they set no coverage key —
     so this is inert for them by construction. Measured blast radius: RM's r31, tp and tp36 only. */
  if(reg.coverage!=null)put(reg.clCov||"3.1.2.7","Site coverage ≤ "+R(reg.coverage*100,0)+"%",
   R(foot,1)+" m² / "+R(100*foot/a,1)+"% (all buildings)",foot/a<=reg.coverage+1e-4);
  if(scen.comp==="courtyard"&&reg.minSiteDepthCourtyard){
   const FS=localFrame(P.pts,interp.theta),sd=R(FS.maxy-FS.miny,1);
   put(reg.clMinSiteDepthCourtyard||"","Site depth ≥ "+reg.minSiteDepthCourtyard+" m (courtyard configuration)",
    sd+" m",sd>=reg.minSiteDepthCourtyard-0.05);}
  if(placed.length>1){
   /* An L's two legs are not a front/rear chain — they both front a street, in different frames, so
      subtracting local y coordinates across them is meaningless. §3.1.2.11(c)'s 7.3 m dimensions a
      frontage building against a REAR building; for two frontage buildings the figure is §3.1.2.11(a)'s
      3.1 m. The Guidelines' 4.6 m corner break (§4.2(e)) is larger and is what the solver honours, so it
      is reported as its own row rather than folded into the legal minimum. */
   if(placed[0].cornerL){
    const gap=placed[0].cornerBreak,legalMin=reg.sepPairs?reg.sepPairs.frontage:reg.sep;
    put("3.1.2.11(a)","Separation between buildings on a site frontage ≥ "+legalMin+" m",
     gap+" m between the front-street row and the flanking-street row",gap>=legalMin-0.02);
    put(reg.cornerL.clause||"Guidelines 4.2(e)",
     "Corner break ≥ "+reg.cornerL.breakM+" m",
     gap+" m — the Guidelines ask a corner site to carry a row of units along each street with a break "
     +"at the corner; this is the governing dimension here, being larger than the §3.1.2.11(a) minimum.",
     gap>=reg.cornerL.breakM-0.02);
    /* §2.3(c) has two halves. The GEOMETRIC half — a row fronting each street, entrances on each — is
       what the corner_l composition builds, so it is modelled and met: report it as a pass. The
       QUALITATIVE half — both street elevations "fully designed and detailed" — is a design-review
       judgement no massing tool can measure, so it is disclosed in the text rather than scored. This
       mirrors how §4.7.2(b) reports corner entrances. Previously this passed `undefined` with no na/adv
       flag, which `rowView` renders as a red FAIL — a chip contradicting its own sentence. */
    put("Guidelines 2.3(c)","Fronts and entrances address both streets",
     "Both rows front a street and carry their entrances on it, which is the modelled half of the clause. "
     +"§2.3(c) also asks that both street-facing elevations be fully designed and detailed — a design "
     +"judgement this massing tool does not model.",true,false,false);}
   else{
   const sepV=sepRequired(reg,P.attrs,scen);
   const sepBase=reg.sepPairs?reg.sepPairs.cross:reg.sep;
   const sepLift=sepV>sepBase;
   const sep=R(placed[1].rect.y0-(placed[0].rect.y0+placed[0].rect.d));
   put(sepLift?(reg.sepStairRule.clause||"3.1.2.16"):(reg.clSep||"3.1.2.11(c)"),
    "Separation ≥ "+sepV+" m",
    sep+" m"+(sepLift?" — raised from the §3.1.2.11(c) "+sepBase+" m because stairs from an entrance at "
     +"or above 1.5 m of grade, or more than 0.6 m below grade, project into the courtyard.":""),
    sep>=sepV-0.02);}}
  if(reg.fsrRearAllocMax&&placed.some(pl=>pl.role==="rear")){
   let rg=0;placed.forEach(pl=>{if(pl.role==="rear"&&!pl.fsrExempt)rg+=pl.gfa;});
   put(reg.fsrRearAllocMax.clause,"Rear building FSR ≤ "+reg.fsrRearAllocMax.pct.toFixed(2),
    "rear GFA "+R(rg,1)+" m² / FSR "+R(rg/a,3),rg/a<=reg.fsrRearAllocMax.pct+1e-4);}
  if(reg.unitsPerHa){
   const uh=reg.unitsPerHa,fsrS=gfa/a;
   const rate=fsrS<=uh.fsrPivot?uh.low:uh.high;
   const capU=Math.floor(a/10000*rate);
   put(uh.clause,"Unit density ≤ "+rate+" units/ha",
    scen.units+" units / cap "+capU+(uh.high>uh.low?" ("+uh.low+"/ha at FSR ≤ "+uh.fsrPivot.toFixed(2)+", "+uh.high+"/ha above; 4.2.1 rounds down)":" ("+uh.low+" units per ha; rounds down)"),
    scen.units<=capU);}
  else if(reg.unitCap){
   put(reg.unitCap.clause,"Principal units ≤ "+reg.unitCap.max,
    scen.units+" units (lock-offs and suites not counted)",scen.units<=reg.unitCap.max);}
  else{
   const smax=reg.strataMax!=null?reg.strataMax:6,rmax=reg.rentalMax!=null?reg.rentalMax:8;
   put(reg.clUnitsCap||"3.1.1.3","Unit count cap",scen.units+" units / "+(scen.rental?"all-rental ≤ "+rmax:"with strata ≤ "+smax),
    scen.units<=(scen.rental?rmax:smax));}}
 else{ /* ---- §3.2 other uses ---- */
  if(reg.siteMin&&(reg.siteMin.paths?reg.siteMin.paths.includes(pw.id):true))
   put(reg.siteMin.clause,"Site min "+reg.siteMin.areaMin+" m²"
    +(reg.siteMin.frontageMin!=null?" / "+reg.siteMin.frontageMin+" m frontage":""),
    R(a,1)+" m² / "+f+" m",
    a>=reg.siteMin.areaMin&&(reg.siteMin.frontageMin==null||f>=reg.siteMin.frontageMin));
  const laneNote=gfaEx?(" (laneway "+R(gfaEx,1)+" m² exempt, 4.1.2(a))"):"";
  if(reg.floorAreaFloorM2!=null){
   const permitted=Math.max(pw.fsrCap*a,reg.floorAreaFloorM2);
   const floorBinds=pw.fsrCap*a<reg.floorAreaFloorM2;
   put(reg.clFsr+(floorBinds?"/"+(reg.clFloorAreaFloor||""):""),
    "FSR ≤ "+pw.fsrCap.toFixed(2)+(floorBinds?" (min floor area "+reg.floorAreaFloorM2+" m² applies)":""),
    "GFA "+R(gfa,1)+" m² / permitted "+R(permitted,1)+" m²"+laneNote,
    gfa<=permitted+1e-3);}
  else put(reg.clFsr,"FSR ≤ "+pw.fsrCap.toFixed(2),
   "GFA "+R(gfa,1)+" m² / FSR "+R(gfa/a,3)+laneNote,
   gfa/a<=pw.fsrCap+1e-4);
  mains.forEach(pl=>put(reg.clHeight,pl.name+" height / storeys",
   pl.top+" m / "+pl.storeys+" st ("+pl.roofName+")",pl.top<=reg.hFront&&pl.storeys<=reg.stFront));
  if(reg.partial3!=null)mains.forEach(pl=>put(reg.clPartial3||"3.2.2.10","Third storey partial ≤ "+(reg.partial3*100)+"%",
   pl.p3?("3rd storey depth "+pl.p3.d+" m = "+R(pl.p3.d/pl.rect.d*100,0)+"% of storey below"):"no 3rd storey",
   !pl.p3||pl.p3.d<=pl.rect.d*reg.partial3+1e-6));
  const rsc=resolveSb(reg,P.attrs,f);
  const fyReq=rsc.err?null:rsc.sb.front_street;
  const fr=yard("front_street",mains);
  if(fr!==null&&fyReq!=null)put(reg.clFront||"3.2.2.4",
   "Front yard ≥ "+fyReq+" m"+(reg.sbFrontRule?" (average of adjacent sites, declared)":""),
   fr+" m",fr>=fyReq-0.02);
  const s1=yard("side_interior",mains),s2=yard("side_flanking",mains);
  const si=Math.min(s1===null?99:s1,s2===null?99:s2);
  const syReq=rsc.err?null:rsc.sb.side_interior;
  if(si<99&&syReq!=null)put(reg.clSide||"3.2.2.5",
   "Side yard ≥ "+syReq+" m"+(reg.sideRule?" ("+(reg.sideRule.pctIfLe*100)+"% of site width rule)":""),
   R(si)+" m",si>=syReq-0.02);
  const re=yard("rear_lane",mains);
  if(reg.sb.rear_lane!=null){
   if(re!==null)put(reg.clRear||"3.2.2.6","Rear yard ≥ "+reg.sb.rear_lane+" m (principal building)",
    re+" m",re>=reg.sb.rear_lane-0.02);}
  else put(reg.clRear||"3.2","Rear yard","No rear-yard minimum in this schedule (§3.2); depth and coverage govern.",true,false,true);
  if(reg.depthRule){
   const FS=localFrame(P.pts,interp.theta);
   const dcap=R((FS.maxy-FS.miny)*reg.depthRule.pctSiteDepth,1);
   mains.forEach(pl=>{const dep=depth451(pl,reg);
    put(reg.depthRule.clause,pl.name+" depth ≤ "+dcap+" m ("
     +(reg.depthRule.pctSiteDepth*100)+"% of site depth)",
     dep+" m"+(dep!==pl.rect.d?" (§4.5.1: measured from the required front-yard line)":""),
     dep<=dcap+0.05);});}
  if(reg.coverage!=null)put(reg.clCov,"Site coverage ≤ "+R(reg.coverage*100,0)+"%",
   R(foot,1)+" m² / "+R(100*foot/a,1)+"% (all buildings)",foot/a<=reg.coverage+1e-4);
  if(reg.unitsPerHa){
   const uh=reg.unitsPerHa,fsrS=gfa/a;
   const rate=fsrS<=uh.fsrPivot?uh.low:uh.high;
   const capU=Math.floor(a/10000*rate);
   put(uh.clause,"Unit density ≤ "+rate+" units/ha",
    scen.units+" units / cap "+capU+(uh.high>uh.low?" ("+uh.low+"/ha at FSR ≤ "+uh.fsrPivot.toFixed(2)+", "+uh.high+"/ha above; rounds down)":" ("+uh.low+" units per ha; rounds down)"),
    scen.units<=capU);}
  put("2.2.x","Dwelling units",String(scen.units),true);
  if(placed.some(pl=>pl.role==="lane"))
   put("2.2.4","Laneway house regime","Section 11 governs; §3-4 of schedule do not apply. Massing indicative, not compiled.",true,false,true);}
 if(placed.length>1){
  const th0=placed[0].rect.theta,o0=placed[0].rect.origin;
  const bb=pl=>{const loc=rotPts(toWorld(pl.rect),-th0,o0);
   const xs=loc.map(q=>q[0]),ys=loc.map(q=>q[1]);
   return[Math.min(...xs),Math.max(...xs),Math.min(...ys),Math.max(...ys)];};
  for(let i=0;i<placed.length;i++)for(let j=i+1;j<placed.length;j++){
   const A=bb(placed[i]),B=bb(placed[j]);
   const clear=A[1]<=B[0]+1e-6||B[1]<=A[0]+1e-6||A[3]<=B[2]+1e-6||B[3]<=A[2]+1e-6;
   put("4.x","No overlap: "+placed[i].name+" / "+placed[j].name,
    clear?"footprints are disjoint":"footprints intersect",clear);}}
 return rows;}
function edgeInfo(P){
 return P.pts.map((a,i)=>{const b=P.pts[(i+1)%P.pts.length];
  return{i,a,b,len:R(len(sub(b,a))),adj:P.adj[i]};});}
function detector(P){
 const sig=[],streets=edgeInfo(P).filter(e=>e.adj==="street");
 if(P.cached)sig.push({lv:"ok",t:"Edge classes hit docket case #001 (orthogonal corner rule set / straight frontage)."});
 else if(streets.length>1){
  sig.push({lv:"warn",t:"Front lot line is a "+streets.length+"-segment polyline; no cached classification."});
  const ca=chordArc(P);
  const r31=ACTIVE.regimes&&ACTIVE.regimes.r31||{};
  const gates=r31.unitLadder
   ?[...new Set(r31.unitLadder.flatMap(b=>[b.frontageMin,b.frontageMax].filter(v=>v!=null)))]
   :[10];
  const hit=gates.find(t=>(ca.chord<t)!==(ca.arc<t));
  sig.push({lv:"warn",t:"Frontage measurement undefined: chord "+ca.chord+" m vs polyline "+ca.arc+" m"
   +(hit!==undefined?" straddles the "+hit.toFixed(1)+" m threshold":"")+"."});
  sig.push({lv:"warn",t:"Orientation basis for template placement is undefined."});}
 return sig;}
function chordArc(P){
 const streets=edgeInfo(P).filter(e=>e.adj==="street");
 if(streets.length<2)return null;
 const A=streets[0].a,C=streets[streets.length-1].b;
 return{chord:R(len(sub(C,A))),arc:R(streets.reduce((s,e)=>s+e.len,0))};}
return{R,area,centroid,rotPts,pip,polyInPoly,distPtSeg,distPtSegP,buildable,unitRange,unitRangeFor,rectPts,
 localFrame,scanRow,fitOriented,toWorld,evalPathway,geoScreen,buildScenario,checks,mkBuilding:mk,
 edgeInfo,detector,chordArc,setDistrict,resolveSb,ladderNeedsFrontage,
 massingGrowthDefaults:MASSING_GROWTH_DEFAULTS,activeDistrict:()=>ACTIVE};
})();
if(typeof module!=="undefined")module.exports={CORE,DATA};
