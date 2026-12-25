/* RT-7 / RT-9 mechanics through the parameterized engine.
   Constructed falsification parcels; every assertion states the governing clause. */
const {CORE:C,DATA:D}=require('../runtime.js');
const RT7=require('../model/district-rt-7.json');
const RT9=require('../model/district-rt-9.json');
const WT7=require('../reference/working-table-rt-7.json');
const WT9=require('../reference/working-table-rt-9.json');
let failed=0;
const ok=(name,cond,extra)=>{console.log((cond?"  pass: ":"  FAIL: ")+name+(extra?" | "+extra:""));if(!cond)failed++;};

/* Constructed parcels (metric, CCW; adj per edge). */
const lot=(w,d,attrs={})=>({
 pts:[[0,0],[w,0],[w,d],[0,d]],
 adj:["street","neighbour","lane","neighbour"],
 attrs:{area:w*d,frontage:w,has_rear_lane:true,has_developed_secondary_access:"unknown",is_corner:false,
  has_character_house:false,has_existing_building:false,shape_regular:true,
  in_srp_transition_area:false,toa_tier:"none",...attrs},
 cached:{classes:["front_street","side_interior","rear_lane","side_interior"],theta:0}});
const it=p=>({classes:p.cached.classes,theta:p.cached.theta,frontage:p.attrs.frontage,prov:"cache"});

/* ---------- RT-7 ---------- */
C.setDistrict(RT7);
console.log("== RT-7 unit ladder (3.1.2.1-2, tenure cap 3.1.1.2)");
let ur=C.unitRange(500,null);
ok("500 m²: 3 units barred by the 463 m² maximum (3.1.2.1)",ur.strata&&ur.strata[0]===4&&ur.strata[1]===6,JSON.stringify(ur));
ok("500 m²: 7-8 need 557 m², so rental tops at 6",ur.rental&&ur.rental[1]===6,JSON.stringify(ur.rental));
ur=C.unitRange(300,null);
ok("300 m²: 3 ok (no minimum), 4-6 ok (≥280)",ur.strata&&ur.strata[0]===3&&ur.strata[1]===6,JSON.stringify(ur));
ur=C.unitRange(250,null);
ok("250 m²: only 3 units (280 m² gate blocks 4-6)",ur.strata&&ur.strata[0]===3&&ur.strata[1]===3,JSON.stringify(ur));
ur=C.unitRange(600,null);
// June 2026 amendment: the 7-8 rental condition moved from old §2.2.4 to §3.1.1.2.
ok("600 m²: other tenure 4-6, 100%-rental 4-8 (§3.1.1.2)",
 ur.strata&&ur.strata[1]===6&&ur.rental&&ur.rental[1]===8,JSON.stringify(ur));
ok("ladder needs no frontage (no gates anywhere in RT-7)",C.ladderNeedsFrontage()===false);

console.log("== RT-7 UNITRANGE pathway with undefined frontage");
const mplx7=RT7.pathways.find(p=>p.id==="mplx");
let ev=C.evalPathway(mplx7,{area:400,frontage:null});
ok("mplx does NOT block on missing frontage (no frontage gates)",ev.status!=="unknown",ev.status+" | "+ev.detail);

console.log("== RT-7 flat FSR and tenure caps (3.1.1.1-3)");
const p640=lot(20,32);
const u6s=RT7.scenarios.find(s=>s.id==="u6_stack");
let r=C.buildScenario(p640,it(p640),u6s,RT7.regimes.r31,"r31");
ok("u6_stack places on 20×32",!r.err,r.err);
if(!r.err){
 let rows=C.checks(p640,it(p640),r.scen,r.placed,RT7.regimes.r31,mplx7);
 const fsr=rows.find(x=>x.cl==="3.1.1.1");
 // June 2026 amendment: §3.1.1.1 is flat 1.00; old 317 m² / 0.70 / discretionary lifts are repealed.
 ok("all §3.1 schemes use the measured flat 1.00 FSR cap",
  fsr&&fsr.name==="FSR ≤ 1.00"&&fsr.pass===true&&!fsr.measured.includes("conditional"),
  fsr&&(fsr.name+" · "+fsr.measured));
 const rental={...u6s,rental:true};
 const rr=C.buildScenario(p640,it(p640),rental,RT7.regimes.r31,"r31");
 const rrows=C.checks(p640,it(p640),rr.scen,rr.placed,RT7.regimes.r31,mplx7);
 const rfsr=rrows.find(x=>x.cl==="3.1.1.1");
 ok("rental does not invoke a discretionary FSR lift; §3.1.1.2 changes only the unit cap",
  rfsr&&rfsr.name==="FSR ≤ 1.00"&&rfsr.pass===true,rfsr&&(rfsr.name+" · "+rfsr.measured));}
ok("old area-tier/discretion object is absent",!("fsrRule" in RT7.regimes.r31));
ok("tenure rule is typed at §3.1.1.2 with the §3.1.1.3 owner exception",
 RT7.regimes.r31.tenureRule.rental_max===8&&RT7.regimes.r31.tenureRule.other_tenure_max===6&&
 RT7.regimes.r31.tenureRule.registered_owner_exception.clause==="3.1.1.3");

console.log("== RT-7 courtyard site-depth gate (3.1.2.3(a))");
const shallow=lot(14,30);        // depth 30 < 33.5
const u4c=RT7.scenarios.find(s=>s.id==="u4_court");
r=C.buildScenario(shallow,it(shallow),u4c,RT7.regimes.r31,"r31");
// June 2026 retained clause §3.1.2.3(a): test the legal row directly, independent of geometry refusal.
const shallowPlaced=[C.mkBuilding("Front building","front",{x0:1.2,y0:4.9,w:10,d:10,theta:0,origin:[0,0]},
 {storeys:2,roof:"gable"})];
const shallowRow=C.checks(shallow,it(shallow),u4c,shallowPlaced,RT7.regimes.r31,mplx7)
 .find(x=>x.cl==="3.1.2.3(a)");
ok("§3.1.2.3(a) row is present and FAILs at 30 m",shallowRow&&shallowRow.pass===false,shallowRow&&shallowRow.measured);
const deep=lot(14,40);
r=C.buildScenario(deep,it(deep),u4c,RT7.regimes.r31,"r31");
ok("courtyard places on 40 m depth",!r.err,r.err);
if(!r.err){
 const row=C.checks(deep,it(deep),r.scen,r.placed,RT7.regimes.r31,mplx7).find(x=>x.cl==="3.1.2.3(a)");
 ok("site-depth row passes at 40 m",row&&row.pass===true,row&&row.measured);}

function rearHeightProbe(pack,lanePresent,developedAccess,omitAccess=false){
 const parcel=lot(12,40,{has_rear_lane:lanePresent,has_developed_secondary_access:developedAccess});
 if(omitAccess)delete parcel.attrs.has_developed_secondary_access;
 const scenario=pack.scenarios.find(s=>s.id==="u4_court");
 const pathway=pack.pathways.find(p=>p.id==="mplx");
 const built=C.buildScenario(parcel,it(parcel),scenario,pack.regimes.r31,"r31");
 if(built.err)return{err:built.err};
 const rear3=C.mkBuilding(built.placed[1].name,"rear",built.placed[1].rect,
  {...built.placed[1].cfg,storeys:3});
 const row=C.checks(parcel,it(parcel),built.scen,[built.placed[0],rear3],pack.regimes.r31,pathway)
  .find(x=>x.name.startsWith("Rear building height"));
 return{row};
}
function checkDevelopedAccessBranches(pack){
 console.log(`== ${pack.district} developed-secondary-access branches (3.1.2.11)`);
 const noAccess=rearHeightProbe(pack,true,false);
 ok(`${pack.district}: false developed access lifts the rear cap even when a lane is present`,
  noAccess.row&&noAccess.row.pass===true&&noAccess.row.cl==="3.1.2.11"&&!noAccess.row.dep,
  noAccess.err||(noAccess.row&&(noAccess.row.cl+" · "+noAccess.row.measured)));
 const hasAccess=rearHeightProbe(pack,false,true);
 ok(`${pack.district}: true developed access keeps the base cap even when no rear lane is present`,
  hasAccess.row&&hasAccess.row.pass===false&&hasAccess.row.cl==="3.1.2.4"&&!hasAccess.row.dep,
  hasAccess.err||(hasAccess.row&&(hasAccess.row.cl+" · "+hasAccess.row.measured)));
 const unknown=rearHeightProbe(pack,true,undefined,true);
 ok(`${pack.district}: omitted developed access yields Data needed, never PASS/FAIL`,
  unknown.row&&unknown.row.status==="data_needed"&&unknown.row.dep===true&&unknown.row.pass===null,
  unknown.err||(unknown.row&&(unknown.row.cl+" · "+unknown.row.measured)));
}
checkDevelopedAccessBranches(RT7);
ok("RT-7 model declares the false/true/unknown access branch table",
 JSON.stringify(RT7.regimes.r31.rearLift.accessBranches)===
 JSON.stringify({false:"lift",true:"base",unknown:"data_needed"}));
const accessRow7=WT7.rows.find(row=>row.clause==="3.1.2.11");
ok("RT-7 working table quotes both governing clauses and the same access predicate",
 accessRow7.base_clause_quote.includes("8.5 m and 2 storeys")&&
 accessRow7.lift_clause_quote.includes("no developed secondary access")&&
 accessRow7.access_predicate.input==="has_developed_secondary_access"&&
 accessRow7.access_predicate.unknown==="data_needed");

console.log("== RT-7 §3.2: contextual front yard, proportional side yard, 185 m² floor, depth cap");
const sdh7=RT7.pathways.find(p=>p.id==="sdh");
const p300=lot(10,30);
r=C.buildScenario(p300,it(p300),{units:1,comp:"single",front:RT7.typo.sdh.front},RT7.regimes.r32,"r32");
ok("SDH without declared front yard refuses with the 3.2.2.2 reason",
 !!r.err&&r.err.includes("average of the 2 adjacent front yards"),r.err);
const p300d=lot(10,30,{front_yard_avg_m:5.5});
r=C.buildScenario(p300d,it(p300d),{units:1,comp:"single",front:RT7.typo.sdh.front},RT7.regimes.r32,"r32");
ok("SDH places once front_yard_avg_m=5.5 is declared",!r.err,r.err);
if(!r.err){
 const rows=C.checks(p300d,it(p300d),{units:1,comp:"single",rental:false,front:RT7.typo.sdh.front},r.placed,RT7.regimes.r32,sdh7);
 const fy=rows.find(x=>x.cl==="3.2.2.2");
 ok("front-yard row uses the declared average",fy&&fy.name.includes("5.5")&&fy.name.includes("declared"),fy&&fy.name);
 const sy=rows.find(x=>x.cl==="3.2.2.3");
 ok("side yard = 10% of 10 m width = 1 m",sy&&sy.name.includes("1 m")&&sy.pass===true,sy&&(sy.name+" · "+sy.measured));
 const fsr=rows.find(x=>x.cl&&x.cl.startsWith("3.2.1.1"));
 ok("185 m² floor binds on 300 m² (0.60×300=180 → permitted 185)",
  fsr&&fsr.name.includes("185")&&fsr.measured.includes("permitted 185"),fsr&&(fsr.name+" · "+fsr.measured));
 const rear=rows.find(x=>x.name==="Rear yard");
 ok("rear yard row is the honest N/A (no minimum in RT-7 §3.2)",rear&&rear.na===true,rear&&rear.measured);
 const dep=rows.find(x=>x.cl==="3.2.2.5");
 ok("depth cap row = 50% of 30 m site depth = 15 m",dep&&dep.name.includes("15 m"),dep&&(dep.name+" · "+dep.measured));
 const cov=rows.find(x=>x.cl==="3.2.2.4");
 ok("coverage row reads 45%",cov&&cov.name.includes("45"),cov&&cov.name);
 const sm=rows.find(x=>x.name.startsWith("Site min"));
 ok("NO R1-1 site-min row leaks into RT-7",!sm,sm&&sm.name);}
ok("RT-7 site-width rule is not encoded as a frontage proxy",
 RT7.regimes.r32.sideRule.measurementBasis==="site_width"&&RT7.regimes.r32.sideRule.declaredAttr==="site_width_m");
ok("RT-7 developed-secondary-access input is dedicated and unknown-tolerant",
 RT7.regimes.r31.rearLift.accessAttr==="has_developed_secondary_access"&&RT7.regimes.r31.rearLift.unknown==="data_needed");
ok("all three separation pair values are typed; same-band execution is honestly uncompiled",
 RT7.regimes.r31.sepPairs.frontage===2.4&&RT7.regimes.r31.sepPairs.rear===2.4&&
 RT7.regimes.r31.sepPairs.cross===6.1&&RT7.regimes.r31.sepPairs.execution.frontage==="uncompiled");

console.log("== RT-7 typology seeds respect the 10.7 m r32 cap");
{const rows=r.err?[]:C.checks(p300d,it(p300d),{units:1,comp:"single",rental:false,front:RT7.typo.sdh.front},
  C.buildScenario(p300d,it(p300d),{units:1,comp:"single",front:RT7.typo.sdh.front},RT7.regimes.r32,"r32").placed,
  RT7.regimes.r32,sdh7);
 const h=rows.find(x=>x.name.includes("height"));
 ok("SDH seed (2 st gable, no partial) ≤ 10.7 m",h&&h.pass===true,h&&h.measured);}

/* ---------- RT-9 ---------- */
C.setDistrict(RT9);
console.log("== RT-9 divergences");
const sdh9=RT9.pathways.find(p=>p.id==="sdh");
const q300=lot(10,30,{front_yard_avg_m:5.5});
r=C.buildScenario(q300,it(q300),{units:1,comp:"single",front:RT9.typo.sdh.front},RT9.regimes.r32,"r32");
ok("RT-9 SDH places with declared front yard",!r.err,r.err);
if(!r.err){
 const rows=C.checks(q300,it(q300),{units:1,comp:"single",rental:false,front:RT9.typo.sdh.front},r.placed,RT9.regimes.r32,sdh9);
 const fsr=rows.find(x=>x.cl==="3.2.1.1");
 ok("FSR row is plain 0.75 with no floor-area floor (RT-9 3.2.1.1)",
  fsr&&fsr.name==="FSR ≤ 0.75"&&fsr.measured.includes("FSR "),fsr&&(fsr.name+" · "+fsr.measured));
 ok("measured scheme passes at 0.75 (and would exceed RT-7's 0.60 cap)",fsr&&fsr.pass===true,fsr&&fsr.measured);
 const rear=rows.find(x=>x.name==="Rear yard");
 ok("RT-9 §3.2 rear yard is the explicit N/A negative",rear&&rear.na===true,rear&&rear.measured);}
// June 2026 amendment: RT-9 care-A moved to §2.2.9 and now delegates to the R1-1 rules.
const care9=RT9.pathways.find(p=>p.id==="care-a");
ok("care-a is outright and delegated to R1-1 in current RT-9 §2.2.9",
 care9.channel==="outright"&&care9.clauses==="2.2.9"&&care9.delegation.to==="R1-1 district schedule");
ok("club pathway exists in RT-9 only",!!RT9.pathways.find(p=>p.id==="nr-cul-4")&&!RT7.pathways.find(p=>p.id==="nr-cul-4"));
// June 2026 amendment: RT-9 adds Child Day Care Facility Conversion Dwelling at §2.2.13.
const daycare9=RT9.pathways.find(p=>p.id==="nr-inst-2");
ok("RT-9 day-care conversion route exists at §2.2.13 and delegates to SDH rules",
 daycare9&&daycare9.clauses==="2.2.13"&&daycare9.form==="r32"&&daycare9.delegation);
ur=C.unitRange(500,null);
ok("RT-9 ladder has the same regulatory effect as RT-7 without claiming verbatim identity",
 ur.strata&&ur.strata[0]===4&&ur.strata[1]===6&&
 RT9.meta.rulepack_metadata.section_3_1_comparison.claim==="not verbatim-identical",JSON.stringify(ur));
ok("RT-9 June §3.1 provenance for 7-8 units is §3.1.1.2",
 RT9.regimes.r31.unitLadder[2].clauses.includes("3.1.1.2")&&!RT9.regimes.r31.unitLadder[2].clauses.includes("2.2.4"));
checkDevelopedAccessBranches(RT9);
ok("RT-9 model declares the false/true/unknown access branch table",
 JSON.stringify(RT9.regimes.r31.rearLift.accessBranches)===
 JSON.stringify({false:"lift",true:"base",unknown:"data_needed"}));
const accessRow9=WT9.rows.find(row=>row.clause==="3.1.2.11");
ok("RT-9 working table quotes both governing clauses and the same access predicate",
 accessRow9.base_clause_quote.includes("8.5 m and 2 storeys")&&
 accessRow9.lift_clause_quote.includes("no developed secondary access")&&
 accessRow9.access_predicate.input==="has_developed_secondary_access"&&
 accessRow9.access_predicate.unknown==="data_needed");

console.log("== RT-9 leakage and negative regressions");
// June 2026 retained clause §3.2.1.1: RT-9 has 0.75 only; RT-7's §3.2.1.2 does not exist here.
ok("RT-9 contains no 185 m² floor field or floor clause",
 !("floorAreaFloorM2" in RT9.regimes.r32)&&!("clFloorAreaFloor" in RT9.regimes.r32)&&
 !JSON.stringify(RT9).includes('"floorAreaFloorM2": 185'));
ok("RT-9 ladder needs no frontage (negative re-test on June 2026)",C.ladderNeedsFrontage()===false);
const mplx9=RT9.pathways.find(p=>p.id==="mplx");
ev=C.evalPathway(mplx9,{area:400,frontage:null});
ok("RT-9 multiple dwelling does not block on missing frontage",ev.status!=="unknown",ev.status+" | "+ev.detail);
ok("RT-9 §3.2 negative is recorded against the June lock",
 RT9.meta.rulepack_metadata.negative_retests.section_3_2_rear_yard_minimum.result==="absent");

console.log("== routing, channels, and active-interface structure");
for(const pack of [RT7,RT9]){
 const inf=pack.pathways.find(p=>p.id==="infill"),mcd=pack.pathways.find(p=>p.id==="mcd");
 ok(`${pack.district} Infill and conditional MCD use explicit unit-count routing`,
  inf.form==="dynamic"&&mcd.form==="dynamic"&&inf.routing.unknown==="data_needed"&&mcd.routing.branches.length===2);
 ok(`${pack.district} keeps four accessory approval rows distinct`,
  pack.pathways.filter(p=>p.id.startsWith("accessory-")).length===4);
 ok(`${pack.district} types the accessory envelope`,pack.accessory_rules.total_floor_area_max_m2===48&&pack.accessory_rules.kind==="measured");
}
const fs=require('node:fs'),path=require('node:path');
const wb=fs.readFileSync(path.join(__dirname,'..','RT_Family_Workbench_v1.html'),'utf8');
const embeddedMatch=wb.match(/<script id="rulepacks" type="application\/json">\n([\s\S]*?)\n<\/script>/);
const embedded=embeddedMatch&&JSON.parse(embeddedMatch[1]);
ok("active workbench contains no RT-9 fsrFloor literal",!wb.includes('"fsrFloor": 185'));
ok("active workbench embeds both canonical model JSON packs",
 embedded?.rulepacks?.['RT-7']?.district==='RT-7'&&embedded?.rulepacks?.['RT-9']?.district==='RT-9');
ok("active workbench resolves the rear-height input through rearLift.accessAttr",
 wb.includes('r.rearLift.accessAttr')&&wb.includes('has_developed_secondary_access'));
// Personal bilingual learning notes live outside this code repository. Repository
// tests deliberately stop at the canonical rulepack, source table and workbench.

/* ---------- back to R1-1 ---------- */
C.setDistrict(null);
console.log("== R1-1 default restored");
ur=C.unitRange(374.2,10.06);
ok("R1-1 ladder via IR: 374 m² / 10.06 m → strata 3-4",ur.strata&&ur.strata[0]===3&&ur.strata[1]===4,JSON.stringify(ur));
ok("R1-1 still requires frontage for the unit range",C.ladderNeedsFrontage()===true);
const evR=C.evalPathway(D.pathways.find(p=>p.id==="mplx"),{area:374.2,frontage:null,has_rear_lane:true,in_flood_plain:false,lot_pre_oct2023_or_subdiv:true});
ok("R1-1 mplx with undefined frontage is still unknown",evR.status==="unknown",evR.status);

console.log(failed?("RT rule test: "+failed+" FAILURES"):"RT rule test: all pass");
process.exit(failed?1:0);
