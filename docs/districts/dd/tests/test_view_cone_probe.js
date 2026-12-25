// DD view-cone probe battery. Run from any directory with Node.
const {CORE:C,DATA:D}=require("../model/view-cone-probe/core.js");
let n=0,f=0;const A=(name,ok,got)=>{n++;if(!ok)f++;console.log((ok?"PASS":"FAIL")+" | "+name+(ok?"":" | got: "+got));};
const S=id=>JSON.parse(JSON.stringify(D.scenarios.find(s=>s.id===id)));
const run=(pid,scid,mut,ch)=>{const s=S(scid);if(mut)Object.assign(s,mut);return C.checks(D.parcels[pid],s,ch||"none");};
const row=(r,cl)=>r.rows.find(x=>x.cl.startsWith(cl));
const rowN=(r,frag)=>r.rows.find(x=>x.name.includes(frag));

console.log("== census ==");
A("current census 14/7/6/10/5 (daylight reclassified interpretive in the fix round)",
 D.census.measured.length===14&&D.census.eligible_ceiling.length===7&&
 D.census.interpretive.length===6&&D.census.discretionary.length===10&&D.census.process.length===5,
 [D.census.measured.length,D.census.eligible_ceiling.length,D.census.interpretive.length,D.census.discretionary.length,D.census.process.length].join("/"));

console.log("== build math ==");
let r=run("d3","mid");
A("d3 mid: gfa 12360, fsr 5.618, top 49.2",Math.abs(r.b.gfa-12360)<0.5&&Math.abs(r.b.fsr-5.618)<0.002&&Math.abs(r.b.top-49.2)<0.05,
 r.b.gfa+" "+r.b.fsr+" "+r.b.top);
A("topGeo = ground + top (15 + 49.2)",Math.abs(r.b.topGeo-64.2)<0.05,r.b.topGeo);

console.log("== FSR eligibility semantics ==");
let fr=row(r,"3.1 area A");
A("under the ceiling reads ELIGIBLE, never PASS",fr.badge==="ELIGIBLE"&&fr.tier==="eligible"&&fr.decl===true,fr.badge);
A("eligible note names the Board",fr.note.includes("DP Board"),fr.note);
r=run("d2","tall");
A("d2 tall FSR 7.22 over base 3.00 fails",Math.abs(r.b.fsr-7.224)<0.002&&row(r,"3.1 area L1").badge==="FAIL","");
r=run("d2","mid");
A("d2 mid 4.92 over base fails",row(r,"3.1 area L1").badge==="FAIL",row(r,"3.1 area L1").measured);
r=run("d2","mid",null,"social");
A("social channel lifts d2 mid to ELIGIBLE under 5.00",row(r,"3.1 area L1").badge==="ELIGIBLE","");
A("social pathway exposes the declared 67 percent tenure gate for review",r.rows.some(x=>x.cl==="3.2(b)"&&x.badge==="REVIEW"&&x.decl),"");
r=run("d2","mid",null,"bigsite");
A("big-site gate honestly unmet on 164 ft: stays FAIL with the threshold note",
 row(r,"3.1 area L1").badge==="FAIL"&&row(r,"3.1 area L1").note.includes("does not meet"),row(r,"3.1 area L1").note);
let f3=C.fsrCeil(D.parcels.d3,"transfer");
A("heritage transfer ceiling in area A: 12.10",Math.abs(f3.ceil-12.10)<0.001,f3.ceil);
r=run("d3","tall",{pod:4,tw:42,plate:[22,18]},"transfer");
A("heritage transfer exposes the donor-ledger PROCESS row",r.rows.some(x=>x.cl==="3.14"&&x.badge==="PROCESS"),"");
const c2=JSON.parse(JSON.stringify(D.parcels.d1));c2.attrs.fsr_area="C2";c2.attrs.frontage=22;
A("C2 frontage gate lifts the total dwelling-density ceiling to 6.00",C.fsrCeil(c2,"c2rental").ceil===6.00,C.fsrCeil(c2,"c2rental").ceil);
A("removed 2022 pathways do not survive in the active data",!JSON.stringify(D).includes("$925")&&!JSON.stringify(D).includes("hotel +15%"),"");

console.log("== residential caps and use gating ==");
r=run("d1","pod_low",{resShare:0.5});
A("d1 pod-only FSR 5.00 sits exactly at the C4 ceiling: ELIGIBLE",row(r,"3.1 area C4").badge==="ELIGIBLE",row(r,"3.1 area C4").measured);
A("d1 residential 2.50 within the 3.00 cap: PASS (measured, not eligible)",row(r,"3.4").badge==="PASS"&&row(r,"3.4").tier==="measured","");
r=run("d2","mid",{resShare:0.85});
A("L1 is exempt from the 3.00 residential cap: no 3.4 row",!row(r,"3.4"),"");
A("L1 office/institutional/cultural/hotel cap: REVIEW Data needed (no use-area breakdown; the old 5% invented mix is dead)",
 (x=>x&&x.badge==="REVIEW"&&x.measured.includes("Data needed"))(r.rows.find(x=>x.name.includes("Office, institutional, cultural and hotel"))),
 JSON.stringify(r.rows.find(x=>x.name.includes("Office, institutional"))));
r=run("d3","mid",{resShare:0.2});
A("dwelling in the CBD core: FAIL use gate",row(r,"ODP 1.1")&&row(r,"ODP 1.1").badge==="FAIL","");
r=run("d3","mid");
A("no dwelling, no gate row; light industrial goes to the Board",!row(r,"ODP 1.1")&&r.rows.some(x=>x.cl==="ODP 1"&&x.badge==="PROCESS"),"");

console.log("== heights ==");
r=run("d3","mid");
A("area 8 basic 137.2: 49.2 m PASS",row(r,"4.2").badge==="PASS","");
r=run("d3","mid",{tw:46});
A("area 8 has no increase column: 152.9 m FAIL",row(r,"4.2").badge==="FAIL"&&row(r,"4.2").name.includes("no increase column"),row(r,"4.2").name);
r=run("d2","tall");
A("area 4 band: 110.2 m between 45.7 and 137.2 reads ELIGIBLE plus the 4.3 criteria PROCESS row",
 row(r,"4.2").badge==="ELIGIBLE"&&row(r,"4.3")&&row(r,"4.3").badge==="PROCESS","");
r=run("d1","pod_low");
A("area 3 declared Figure 1 basic 18.3: podium 21 m lands in the band to 27.4, ELIGIBLE with declared chip",
 row(r,"4.2").badge==="ELIGIBLE"&&row(r,"4.2").decl===true,row(r,"4.2").badge);
r=run("d1","pod_low",{pod:4});
A("podium 16.8 m under the declared planes: PASS",row(r,"4.2").badge==="PASS","");

console.log("== the cone ==");
r=run("d1","mid");
let cn=rowN(r,"View 20");
A("d1 mid: 70.2 m geodetic over the 68 m ceiling, inside the +10% band: ELIGIBLE",cn.badge==="ELIGIBLE"&&cn.measured.includes("2.2 m over"),cn.measured);
A("the 4.4 PROCESS row rides along",r.rows.some(x=>x.cl==="ODP 4.4"&&x.badge==="PROCESS"),"");
r=run("d1","mid",{tw:13,pod:2});
cn=rowN(r,"View 20");
A("1.1 m over: ELIGIBLE band plus the 2 m encroachment ADVISORY",
 cn.badge==="ELIGIBLE"&&r.rows.some(x=>x.cl==="PVG 3.1.2-3.1.5"&&x.badge==="ADVISORY"),"");
r=run("d1","tall");
cn=rowN(r,"View 20");
A("131.2 m geodetic: hard FAIL past the band",cn.badge==="FAIL"&&cn.tier==="measured","");
r=run("d2","mid");
cn=rowN(r,"View 3.2.2");
A("d2 tower inside the cone plan but under 112 m: PASS with the geodetic arithmetic shown",
 cn.badge==="PASS"&&cn.measured.includes("geodetic"),cn.measured);
r=run("d2","mid",{plate:[24,16],py:0,px:0});
cn=rowN(r,"View 3.2.2");
A("tower dragged out of the cone plan: podium governs at 18.6 m geodetic, PASS",
 cn.badge==="PASS"&&cn.measured.includes("18.6"),cn.measured);
A("every cone row carries the declared chip",r.rows.filter(x=>x.name.includes("View ")).every(x=>x.decl),"");

console.log("== daylight (retyped: proxy, never a section 5 verdict) and retail ==");
r=run("d2","mid");
A("daylight renders as an ADVISORY interpretive proxy, not a measured verdict",
 (x=>x&&x.badge==="ADVISORY"&&x.tier==="interpretive"&&x.name.includes("not compiled"))(row(r,"ODP 5")),
 JSON.stringify(row(r,"ODP 5")));
A("no ODP 5.2 measured row survives",!r.rows.some(x=>x.cl==="ODP 5.2"),"");
r=run("d1","mid");
A("d1 at 72.2 ft is under the 75 ft retail trigger: no continuity row",!row(r,"ODP 2.1"),"");
r=run("d2","mid");
A("d2 at 164 ft: 30 percent retail PASS",row(r,"ODP 2.1").badge==="PASS","");
r=run("d2","mid",{retailPct:10});
A("10 percent retail FAIL",row(r,"ODP 2.1").badge==="FAIL","");

console.log("== the stratification invariant ==");
["d1","d2","d3"].forEach(pid=>D.scenarios.forEach(s=>{
 const rr=C.checks(D.parcels[pid],JSON.parse(JSON.stringify(s)),"none");
 A(pid+" / "+s.id+": nothing discretionary ever reads PASS",C.invariant(rr.rows),"");}));
A("invariant catches a forged PASS on an eligible row",
 C.invariant([{tier:"eligible",badge:"PASS"}])===false,"");
console.log((f?"RED ":"GREEN ")+(n-f)+"/"+n);
