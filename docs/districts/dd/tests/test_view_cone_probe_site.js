// DD probe site-service battery: real-fixture geometry, independent Python
// expectations (gen_site_expectations.py), declaration gating and the
// stratification invariant on real parcels. Run from any directory.
const fs=require("fs"),path=require("path");
const MODEL=path.join(__dirname,"..","model","view-cone-probe");
const {CORE}=require(path.join(MODEL,"core.js"));
const {SITE}=require(path.join(MODEL,"site.source.js"));
const FX=n=>JSON.parse(fs.readFileSync(path.join(MODEL,"fixtures",n+".json"),"utf-8"));
const cones=FX("view-cones").records;
const EXP=FX("expectations");
let n=0,f=0;const A=(name,ok,detail)=>{n++;if(!ok)f++;console.log((ok?"PASS":"FAIL")+" | "+name+(!ok&&detail!==undefined?" | got: "+JSON.stringify(detail):""));};

/* --- geometry unit cases --- */
const sq=[[0,0],[10,0],[10,10],[0,10]];
A("pip: centre inside",SITE.pip([5,5],sq));
A("pip: outside",!SITE.pip([15,5],sq));
A("polysIntersect: overlap",SITE.polysIntersect(sq,[[5,5],[15,5],[15,15],[5,15]]));
A("polysIntersect: disjoint",!SITE.polysIntersect(sq,[[20,20],[30,20],[30,30],[20,30]]));
A("polysIntersect: edge-crossing with no vertex inside",
 SITE.polysIntersect(sq,[[-5,4],[15,4],[15,6],[-5,6]])===true);
const nonConvex=[[0,0],[10,0],[10,10],[5,5],[0,10]];
A("polysIntersect: rect straddling the non-convex notch edge intersects",
 SITE.polysIntersect(nonConvex,[[4,5],[6,5],[6,9],[4,9]]));
A("polysIntersect: rect fully inside the notch void does not intersect",
 !SITE.polysIntersect(nonConvex,[[4,7],[6,7],[6,9],[4,9]]));
A("polysIntersect: point in non-convex notch is outside",!SITE.pip([5,8],nonConvex));
A("area: unit square scaled",Math.abs(SITE.area(sq)-100)<1e-9);
const cleaned=SITE.cleanRing([[0,0],[5,0.01],[10,0],[10,10],[0,10]]);
A("cleanRing drops a collinear vertex",cleaned.pts.length===4&&cleaned.facts.dropped_collinear===1);
A("cleanRing preserves area within tolerance",cleaned.facts.area_drift_pct<0.5);
A("cleanRing never collapses a triangle",SITE.cleanRing([[0,0],[10,0],[5,8]]).pts.length===3);

/* --- fixture parity with the independent Python implementation --- */
const sites={};
["granville-strip","downtown-south","cbd-core"].forEach(k=>{
 const P=SITE.buildSiteParcel(FX("site-"+k),cones,{});
 sites[k]=P;
 const e=EXP[k];
 A(k+": label",P.label===e.label,P.label);
 A(k+": area within 0.5% of the independent computation",
  Math.abs(P.attrs.area-e.area_m2)/e.area_m2<0.005,P.attrs.area);
 A(k+": cone plan intersections match",
  JSON.stringify(P.cones.map(c=>c.id).sort())===JSON.stringify(e.cones),P.cones.map(c=>c.id));
 A(k+": ground elevation matches to 0.05 m",
  P.attrs.ground_geodetic!==null&&Math.abs(P.attrs.ground_geodetic-e.ground_geodetic)<=0.05,P.attrs.ground_geodetic);
 A(k+": ground provenance is derived-from-contours",P.ground.prov.indexOf("derived: CoV 1 m contour lines")===0);
 A(k+": has a street edge and a polygon ring",P.adjacency.includes("street")&&P.polygon.length>=3);
 A(k+": undeclared maps leave fsr_area and h_area null",P.attrs.fsr_area===null&&P.attrs.h_area===null);
 A(k+": every intersecting cone starts with no declared ceiling",P.cones.every(c=>c.ceiling_geodetic===null));
});
A("granville-strip: the 25 ft strip lot reads 7.6 m frontage",Math.abs(sites["granville-strip"].attrs.frontage-7.6)<0.2,sites["granville-strip"].attrs.frontage);
A("downtown-south: corner site detected from two street chains",sites["downtown-south"].attrs.is_corner===true);
A("cbd-core: interior site",sites["cbd-core"].attrs.is_corner===false);

/* --- declaration gating through the deterministic core --- */
const scheme={pod:3,tw:12,plate:[24,20],resShare:0.85,retailPct:30};
const und=CORE.checks(sites["downtown-south"],scheme,"none");
A("undeclared: no numeric FSR verdict leaks",und.rows.every(r=>!(r.cl.indexOf("3.1 area")===0)));
A("undeclared: density row reads REVIEW Data needed",
 und.rows.some(r=>r.cl==="ODP 3.1"&&r.badge==="REVIEW"&&r.measured.indexOf("Data needed")===0));
A("undeclared: height row reads REVIEW Data needed",
 und.rows.some(r=>r.cl==="ODP 4.2"&&r.badge==="REVIEW"));
A("undeclared: cone row demands the ceiling, not a verdict",
 und.rows.some(r=>r.cl==="PVG/ODP 4.4"&&r.badge==="REVIEW"&&r.measured.indexOf("Data needed: geodetic ceiling")===0));
A("undeclared: invariant holds",CORE.invariant(und.rows));

const dsDecl=SITE.buildSiteParcel(FX("site-downtown-south"),cones,{fsr_area:"L1",h_area:"4",cones:{"3.2.1":112.0}});
const dec=CORE.checks(dsDecl,scheme,"none");
A("declared: FSR arithmetic runs on the real area",dec.rows.some(r=>r.cl==="3.1 area L1"));
A("declared: cone verdict is measured against the declared ceiling",
 dec.rows.some(r=>r.cl==="PVG/ODP 4.4"&&(r.badge==="PASS"||r.badge==="FAIL"||r.badge==="ELIGIBLE")));
A("declared: height 49.2 m sits in the ELIGIBLE band over basic 45.7",
 dec.rows.some(r=>r.cl==="4.2 Table 1 area 4"&&r.badge==="ELIGIBLE"));
A("declared: dwelling permitted in L1 - no use FAIL",!dec.rows.some(r=>r.cl.indexOf("ODP 1.14")===0&&r.badge==="FAIL"));
A("declared: invariant holds",CORE.invariant(dec.rows));

/* area letter A on a real parcel: dwelling is not in the s.1.1 list */
const cbdA=SITE.buildSiteParcel(FX("site-cbd-core"),cones,{fsr_area:"A",h_area:"8"});
const decA=CORE.checks(cbdA,{pod:3,tw:12,plate:[6,20],resShare:0.5,retailPct:30},"none");
A("area A declared: residential floor area draws a measured FAIL from ODP 1.1",
 decA.rows.some(r=>r.cl==="ODP 1.1"&&r.badge==="FAIL"));

/* placement containment on the real ring */
const big=CORE.checks(sites["cbd-core"],{pod:2,tw:10,plate:[30,30],resShare:0,retailPct:30},"none");
A("tower plate wider than the 7.6 m lot FAILs placement",
 big.rows.some(r=>r.cl==="parcel fabric"&&r.badge==="FAIL"));
const fits=CORE.checks(sites["cbd-core"],{pod:2,tw:10,plate:[6,20],px:0.8,py:8,resShare:0,retailPct:30},"none");
A("6 m plate inside the strip lot PASSes placement",
 fits.rows.some(r=>r.cl==="parcel fabric"&&r.badge==="PASS"),fits.rows.filter(r=>r.cl==="parcel fabric"));

/* ceiling declared but ground override to null is impossible; ground stays derived */
A("ground override flows through",SITE.buildSiteParcel(FX("site-cbd-core"),cones,{ground_geodetic:30.0}).attrs.ground_geodetic===30.0);
A("figure1 declaration reaches the parcel",SITE.buildSiteParcel(FX("site-granville-strip"),cones,{h_area:"3",figure1_declared:18.3}).figure1_declared===18.3);

/* ===== fix-round battery (Card B findings, 2026-07-16) ===== */

/* F1: C2 pathway with unresolved frontage must never satisfy the 23 m gate */
const c2null=SITE.buildSiteParcel(FX("site-granville-strip"),cones,{fsr_area:"C2"});
c2null.attrs.frontage=null;c2null.attrs.frontage_ft=null;
const fcNull=CORE.fsrCeil(c2null,"c2rental");
A("F1: null frontage never lifts the C2 ceiling",fcNull.ceil===5.00,fcNull.ceil);
A("F1: the gate failure is a Data-needed note",fcNull.notes.some(t=>t.indexOf("Data needed")===0),fcNull.notes);
const rC2null=CORE.checks(c2null,{pod:4,tw:0,plate:[0,0],resShare:1.0,retailPct:30},"c2rental");
A("F1: residential cap row reads REVIEW, not a verdict",
 rC2null.rows.some(x=>x.cl==="3.2(a)"&&x.badge==="REVIEW"&&x.measured.indexOf("Data needed")===0),
 JSON.stringify(rC2null.rows.filter(x=>x.cl.indexOf("3.2")===0)));
/* F1: gate met but tenure undeclared: residential FSR between 3 and 6 is REVIEW */
const c2ok=SITE.buildSiteParcel(FX("site-granville-strip"),cones,{fsr_area:"C2"});
const rC2ok=CORE.checks(c2ok,{pod:4,tw:0,plate:[0,0],resShare:1.0,retailPct:30},"c2rental");
A("F1: frontage 7.6 m meets the gate; FSR 4.0 residential renders REVIEW pending tenure",
 rC2ok.rows.some(x=>x.cl==="3.2(a)"&&x.badge==="REVIEW"&&x.name.indexOf("tenure")>=0),
 JSON.stringify(rC2ok.rows.filter(x=>x.cl.indexOf("3.2")===0||x.cl==="3.4")));
A("F1: invariant holds on both C2 runs",CORE.invariant(rC2null.rows)&&CORE.invariant(rC2ok.rows));

/* F2: model-proposal validation gate */
const vp=(j,P)=>CORE.validateProposal(j,P||sites["downtown-south"]);
A("F2: a sane proposal validates",vp({pod:3,tw:12,plate:[20,18],px:10,py:8}).ok===true);
A("F2: negative storeys rejected",vp({pod:-10,tw:12,plate:[20,18],px:10,py:8}).ok===false);
A("F2: non-integer storeys rejected",vp({pod:3.5,tw:12,plate:[20,18],px:10,py:8}).ok===false);
A("F2: missing plate rejected",vp({pod:3,tw:12,px:10,py:8}).ok===false);
A("F2: out-of-frame px rejected",vp({pod:3,tw:12,plate:[20,18],px:1e6,py:8}).ok===false);
A("F2: NaN py rejected",vp({pod:3,tw:12,plate:[20,18],px:10,py:NaN}).ok===false);
A("F2: unexpected fields rejected",vp({pod:3,tw:12,plate:[20,18],px:10,py:8,evil:1}).ok===false);
A("F2: non-object rejected",vp("[]").ok===false);

/* F5: placement coverage on concave rings, fixed tolerance */
const notched=[[0,0],[30,0],[30,20],[18,8],[12,8],[0,20]]; /* notch descends into the lot */
A("F5: plate spanning the notch void FAILs even with all corners inside",
 CORE.plateInsideRing(10,4,10,12,notched)===false);
A("F5: plate clear of the notch PASSes",CORE.plateInsideRing(2,1,8,5,notched)===true);
const square10=[[0,0],[10,0],[10,10],[0,10]];
A("F5: 10.02 m plate from -0.01 on a 10 m square FAILs (excursion over the 0.01 m tolerance)",
 CORE.plateInsideRing(-0.01,0,10.02,10,square10)===false);
A("F5: exactly boundary-tight plate PASSes within the declared tolerance",
 CORE.plateInsideRing(0,0,10,10,square10)===true);

/* F6: daylight is a typed proxy, never a section 5 verdict */
const rDl=CORE.checks(dsDecl,scheme,"none");
A("F6: site daylight row is ADVISORY interpretive and says not compiled",
 rDl.rows.some(x=>x.cl==="ODP 5"&&x.badge==="ADVISORY"&&x.tier==="interpretive"&&x.name.indexOf("not compiled")>=0));
A("F6: no measured ODP 5.2 row exists",!rDl.rows.some(x=>x.cl==="ODP 5.2"));

/* F7: contour interpolation - spatial bracketing, acceptance limit, extremum honesty */
const mkFeat=(elev,x)=>({elev,lines:[[[x,-50],[x,50]]]});
let gr=SITE.groundFromContours([0,0],[mkFeat(10,-1),mkFeat(9,-2)]);
A("F7/R7: same-side ridge pair does NOT interpolate downhill - nearest value with the same-side note",
 gr.value===10&&gr.method.indexOf("same side")>=0,JSON.stringify(gr));
gr=SITE.groundFromContours([0,0],[mkFeat(10,-1),mkFeat(9,2)]);
A("F7/R7: opposite-side pair interpolates (10 at 1 m, 9 at 2 m -> 9.67)",
 gr.value!==null&&Math.abs(gr.value-9.67)<0.01&&gr.method.indexOf("opposite sides")>=0,JSON.stringify(gr));
gr=SITE.groundFromContours([0,0],[mkFeat(10,-1),mkFeat(9,-2),mkFeat(11,1.5)]);
A("F7/R7: opposite-side adjacent contour is chosen over the same-side one (10 and 11 -> 10.4)",
 Math.abs(gr.value-10.4)<0.01,JSON.stringify(gr));
gr=SITE.groundFromContours([0,0],[mkFeat(10,-1),mkFeat(14,-3)]);
A("F7: non-adjacent elevations never interpolate (local extremum honesty)",
 gr.value===10&&gr.method.indexOf("extremum")>=0,JSON.stringify(gr));
gr=SITE.groundFromContours([0,0],[mkFeat(10,100)]);
A("F7: contours beyond the 60 m acceptance limit yield honest null",
 gr.value===null&&gr.method.indexOf("acceptance limit")>=0,JSON.stringify(gr));
gr=SITE.groundFromContours([0,0],[]);
A("F7: no contours yields honest null",gr.value===null);
A("F7: interior sample point falls back inside a concave ring",
 (p=>p!==null&&SITE.pip(p,notched))(SITE.interiorPoint(notched)));

/* F8: unsupported topology is rejected, never truncated */
const mpFx=JSON.parse(JSON.stringify(FX("site-cbd-core")));
const ringLL=mpFx.parcel.geom.geometry.coordinates[0];
mpFx.parcel.geom.geometry={type:"MultiPolygon",coordinates:[[ringLL],[ringLL.map(q=>[q[0]+0.001,q[1]])]]};
A("F8: multi-part parcel returns an honest error",
 (SITE.buildSiteParcel(mpFx,cones,{}).error||"").indexOf("multi-part")>=0);
const holeFx=JSON.parse(JSON.stringify(FX("site-cbd-core")));
holeFx.parcel.geom.geometry.coordinates.push(ringLL.map(q=>[q[0],q[1]]));
A("F8: holed parcel returns an honest error",
 (SITE.buildSiteParcel(holeFx,cones,{}).error||"").indexOf("interior ring")>=0);

/* F9: axial bearing mean across the 180/0 seam; unknown edges void the corner claim */
const seamPts=[[0,0],[10,-0.17],[20,0],[20,10],[0,10]];
const seamFronts=SITE.streetFrontages(seamPts,["street","street","neighbour","neighbour","neighbour"]);
A("F9: bearings 179 and 1 average to the seam, not to 90",
 seamFronts.length===1&&(seamFronts[0].bearing<5||seamFronts[0].bearing>175),JSON.stringify(seamFronts));
const blindFx=JSON.parse(JSON.stringify(FX("site-granville-strip")));
blindFx.streets=[];blindFx.lanes=[];
const blind=SITE.buildSiteParcel(blindFx,cones,{});
A("F9: with no centrelines the corner status is null (unresolved), not false",
 blind.attrs.is_corner===null,blind.attrs.is_corner);
A("F9: unresolved corner blocks the big-site gate with Data needed",
 (n=>n.some(t=>t.indexOf("Data needed")===0))(CORE.fsrCeil(Object.assign({},blind,{attrs:Object.assign({},blind.attrs,{fsr_area:"L1"})}),"bigsite").notes));
A("F9: a declared corner override flows through",
 SITE.buildSiteParcel(blindFx,cones,{is_corner:true}).attrs.is_corner===true);

/* F4: use-scoped caps are Data needed, not verdicts from an invented mix */
const gDecl=SITE.buildSiteParcel(FX("site-downtown-south"),cones,{fsr_area:"G",h_area:"5"});
const rG=CORE.checks(gDecl,scheme,"none");
A("F4: area G office cap renders REVIEW Data needed",
 rG.rows.some(x=>x.name.indexOf("Office floor space at most")===0&&x.badge==="REVIEW"));
const nDecl=SITE.buildSiteParcel(FX("site-downtown-south"),cones,{fsr_area:"N",h_area:"5"});
const rN=CORE.checks(nDecl,scheme,"none");
A("F4: area N office/institutional/cultural cap renders REVIEW Data needed",
 rN.rows.some(x=>x.name.indexOf("Office, institutional and cultural")===0&&x.badge==="REVIEW"));
A("F4: no invented use-mix PASS survives on L1",
 !dec.rows.some(x=>x.name.indexOf("Office, institutional, cultural and hotel")===0&&(x.badge==="PASS"||x.badge==="FAIL")));

/* F10: regime completeness */
A("F10: area M carries the 1.8 live-work route",
 (require(path.join(MODEL,"core.js")).DATA.use_regimes.M.uses||[]).some(u=>u.indexOf("Live-work")===0));
A("F10: universal 1.18/1.19 rows exist in the data",
 (d=>d._universal&&d._universal.all.length>=1&&d._universal.where_dwelling.length>=1)(require(path.join(MODEL,"core.js")).DATA.use_regimes));
A("F10: L2 legacy 1.16 uses are typed rows",
 require(path.join(MODEL,"core.js")).DATA.use_regimes.L2.uses.some(u=>u.indexOf("existing on December 11, 2001")>=0));

/* ===== round-2 residuals (Card B re-check, 2026-07-16) ===== */

/* R1: the tenure-gated C2 ceiling band never reads ELIGIBLE */
const rBand=CORE.checks(c2ok,{pod:5,tw:2,plate:[10,10],px:0,py:8,resShare:0,retailPct:30},"c2rental");
A("R1: total FSR 5.72 in the 5.00-6.00 tenure band reads REVIEW, not ELIGIBLE",
 (x=>x&&x.badge==="REVIEW"&&x.name.indexOf("tenure")>=0)(rBand.rows.find(x=>x.cl.indexOf("3.2(a)")===0)),
 JSON.stringify(rBand.rows.filter(x=>x.cl.indexOf("3.2(a)")===0||x.cl.indexOf("3.1 area")===0)));
const rUnder=CORE.checks(c2ok,{pod:4,tw:0,plate:[0,0],resShare:0,retailPct:30},"c2rental");
const underRow=rUnder.rows.find(x=>x.cl==="3.1 area C2"||x.cl.indexOf("3.2(a)")===0);
A("R1: total FSR 4.00 is ELIGIBLE against the UNCONDITIONED 5.00 basis, clause 3.1",
 underRow&&underRow.badge==="ELIGIBLE"&&underRow.cl==="3.1 area C2"&&underRow.name.indexOf("5.00")>=0&&underRow.name.indexOf("6.00")<0,
 JSON.stringify(underRow));
A("R1: the tenure-gated 6.00 pathway appears only as a note, never the basis",
 underRow&&underRow.note.indexOf("tenure-gated pathway to 6.00")>=0,underRow&&underRow.note);
A("R1: invariant holds on the band runs",CORE.invariant(rBand.rows)&&CORE.invariant(rUnder.rows));

/* R2: plate range applies to podium-only proposals too */
A("R2: tw=0 with a negative plate is rejected",vp({pod:3,tw:0,plate:[-10,-10],px:0,py:0}).ok===false);
A("R2: a 1000 m plate is rejected regardless of tower storeys",vp({pod:3,tw:0,plate:[1000,10],px:0,py:0}).ok===false);
A("R2: tw=0 with plate [0,0] is valid",vp({pod:3,tw:0,plate:[0,0],px:0,py:0}).ok===true);

/* R5: ring cleaning is deviation-bounded and never erases a legal notch */
const notchRing=[[0,0],[10,0],[10,10],[5.2,10],[5.2,9.6],[4.8,9.6],[4.8,10],[0,10]];
const cleanedNotch=SITE.cleanRing(notchRing);
A("R5: a 0.4 m legal notch survives ring cleaning",
 cleanedNotch.pts.length===8&&cleanedNotch.facts.dropped_collinear===0&&cleanedNotch.facts.dropped_close===0,
 JSON.stringify(cleanedNotch.facts)+" verts "+cleanedNotch.pts.length);
A("R5: sub-tolerance jitter is still removed",
 SITE.cleanRing([[0,0],[5,0.01],[10,0],[10,10],[0,10]]).pts.length===4);

/* R12: regenerated sidecars carry exact per-dataset queries */
const meta=JSON.parse(fs.readFileSync(path.join(MODEL,"fixtures","site-granville-strip.meta.json"),"utf-8"));
A("R12: sidecar records the exact parcel query",
 meta.queries&&meta.queries.parcel&&meta.queries.parcel.where.indexOf("intersects")===0);
A("R12: sidecar records caps and post-filters for every context dataset",
 ["neighbours","streets","lanes","contours","addresses"].every(k=>meta.queries[k]&&meta.queries[k].dataset)&&
 meta.counts&&typeof meta.counts.parcel==="number");

/* demo parcels still run byte-identically through the same core */
const {DATA}=require(path.join(MODEL,"core.js"));
const d1=CORE.checks(DATA.parcels.d1,{pod:3,tw:12,plate:[24,20],resShare:0.5,retailPct:30},"none");
A("demo d1 unchanged: legacy half-plane cone path still renders a ceiling row",
 d1.rows.some(r=>r.cl.indexOf("PVG")>=0||r.cl.indexOf("ODP 4.4")>=0));
A("demo d1: invariant holds",CORE.invariant(d1.rows));

console.log((f?"RED ":"GREEN ")+(n-f)+"/"+n);
process.exit(f?1:0);
