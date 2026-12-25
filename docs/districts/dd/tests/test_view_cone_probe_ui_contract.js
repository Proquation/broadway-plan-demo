// Shipped-artifact contract for the DD view-cone probe (v2, site grounded). Run from any directory.
const fs=require("fs"),path=require("path");
const t=fs.readFileSync(path.join(__dirname,"..","DD_ViewCone_Probe_v2.html"),"utf-8");
let n=0,f=0;const A=(name,ok)=>{n++;if(!ok)f++;console.log((ok?"PASS":"FAIL")+" | "+name);};
A("title is DD View Cone Probe v2",t.includes("<title>DD View Cone Probe v2 - site grounded</title>"));
A("all four sources named",["By-law 4911","By-law 4912","Public Views Guidelines","view-cones"].every(s=>t.includes(s)));
A("ELIGIBLE verdict type wired with its own colour",t.includes("--elig:#0E8A8A")&&t.includes('"ELIGIBLE"'));
A("PROCESS verdict type wired",t.includes("--proc:")&&t.includes('"PROCESS"'));
A("declared-provenance chip exists",t.includes('prov dc')&&t.includes(">declared<"));
A("geodetic arithmetic is spelled out",t.includes("m geodetic")&&t.includes("ceiling_geodetic"));
A("docket opens with the declared-input entries",t.includes("Declared map memberships")&&t.includes("Cone plan extents measured, geodetic ceilings declared"));
A("docket explains contour-derived ground",t.includes("Ground elevation derived from 1 m contour lines"));
A("verdict census panel present",t.includes('id="census"')&&t.includes("Probe verdict census"));
A("live model calls target the API with Sonnet",t.includes("api.anthropic.com")&&t.includes("claude-sonnet-4-6"));
A("browser storage confined to declared inputs",(t.match(/localStorage/g)||[]).length<=3&&t.includes("dd_probe_declared_v2")&&!t.includes("sessionStorage"));
A("no CJK in the shipped file",!/[一-鿿]/.test(t));
A("three r128 from cdnjs",t.includes("cdnjs.cloudflare.com/ajax/libs/three.js/r128"));
A("leaflet 1.9.4 pinned",t.includes("leaflet@1.9.4/dist/leaflet.js")&&t.includes("leaflet@1.9.4/dist/leaflet.css"));
A("map panel and mode toggle shipped",t.includes('id="map"')&&t.includes('id="mode_map"')&&t.includes("setMode"));
A("stratification invariant lives in the core",t.includes("function invariant"));
A("eligibility honesty in the copy",t.includes("never an entitlement")&&t.includes("ELIGIBLE</b> for discretionary ceilings (never PASS)"));
A("source lock is the June 2026 ODP",t.includes("June 2026 consolidation"));
A("obsolete 2022 priced pathways are absent",!t.includes("$925")&&!t.includes("Hotel +15%")&&!t.includes("July 2022 consolidation"));
A("the Two Sisters stand behind the scene",t.includes("the Two Sisters"));
/* --- v2 site grounding --- */
const m=t.match(/const SITE_DATA=(\{.*?\});\n<\/script>/s);
A("SITE_DATA payload embedded",!!m);
let SD=null;try{SD=m&&JSON.parse(m[1]);}catch(e){}
A("SITE_DATA parses as JSON",!!SD);
A("all 24 official view-cone plan polygons embedded",!!SD&&SD.cones.records.length===24);
A("DD zoning boundary embedded",!!SD&&SD.ddBoundary.records.length>=1);
A("three baked site fixtures with parcel, contours, streets, lanes",!!SD&&["granville-strip","downtown-south","cbd-core"].every(k=>{
 const s=SD.sites[k];return s&&s.parcel&&s.contours.length>0&&s.streets.length>0&&s.lanes.length>0&&s.neighbours.length>0;}));
A("fixture provenance metadata embedded",!!SD&&SD.fixture_meta&&SD.fixture_meta["view-cones"].dataset==="view-cones");
A("live queries target the CoV ODS API",t.includes("opendata.vancouver.ca/api/explore/v2.1"));
A("non-DD click is refused honestly",t.includes("not DD. The probe compiles the Downtown District only"));
A("map memberships have no permissive default",t.includes("no permissive default"));
A("use regimes routed by declared letter",t.includes('"use_regimes"')&&t.includes("ODP 1.14"));
A("ceilings-not-published honesty in the data note",t.includes("carries no height attributes"));
A("site service is deterministic and shipped",t.includes("buildSiteParcel")&&t.includes("groundFromContours"));
A("model proposals pass the validation gate before the checker",t.includes("validateProposal")&&t.includes("REJECTED before the checker"));
A("no entitlement-style PERMITTED register on discretionary use lists",!t.includes("'PERMITTED'"));
A("daylight ships as a proxy, never a section 5 verdict",t.includes("Daylight proxy (section 5 not compiled)"));
A("the Leaflet-unavailable banner is sticky (guarded in setMode and adoptSitePayload)",
 (t.match(/Leaflet did not load/g)||[]).length>=2);
A("single-file honesty: no self-contained claim in the shipped copy",!/self-contained/i.test(t));
console.log((f?"RED ":"GREEN ")+(n-f)+"/"+n);
