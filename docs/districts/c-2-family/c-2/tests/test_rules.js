// C-2 Card B fix-round regressions. Fixture expectations cite the governing clauses inline.
const fs=require('fs');
const path=require('path');
const {CORE:C,DATA:D}=require('../model/core.js');
let failed=0;
const A=(name,cond,info="")=>{if(!cond)failed+=1;console.log((cond?"PASS":"FAIL")+" | "+name+(info?" | "+info:""));};
const clone=x=>JSON.parse(JSON.stringify(x));
const pw=id=>D.pathways.find(p=>p.id===id);
const sc=id=>clone(D.scenarios.find(s=>s.id===id));
const rule=id=>D.rules.find(r=>r.id===id);
const row=(b,cl,match)=>b.rows.find(r=>r.cl===cl&&(!match||r.name.includes(match)));
function run(P,pwid,scid,forcedRegime){
 const w=pw(pwid),route=C.resolveLegalRegime(P,w),regime=forcedRegime||route.regime||(w.form==="rrtb"?"rrtb":"oth");
 const b=C.buildC2(P,sc(scid),regime);if(b.err)return b;
 b.rows=C.checksC2(P,w,b,regime);return b;
}
function knownGrade(id){const P=clone(D.parcels[id]);P.context.official_building_grade_plane=true;return P;}

// §1.2 and §3.2: every current-schedule use has a legal route independent of form availability.
const current=D.pathways.filter(p=>p.legal_regime!==null);
A("all 98 current-schedule pathways carry applies_to and legal_regime",current.length===98&&current.every(p=>p.applies_to.length&&p.legal_regime));
A("all 102 pathways carry complete source locators",D.pathways.every(p=>p.source_locator&&p.source_locator.url&&p.source_locator.edition&&p.source_locator.snippet));
const unmodeled=pw("nx-cr-1");
A("unmodeled use still routes to section 3.2",unmodeled.legal_regime==="oth"&&C.resolveLegalRegime(D.parcels.c1,unmodeled).regime==="oth");
A("unmodeled geometry reports Data needed, not legal N/A",C.geoScreenC2(D.parcels.c1,unmodeled).status==="unknown");

// §3.1(a)-(e): routing uses declared proposal facts, including declared unit count; no plate-width estimate.
let P=knownGrade("c1"),rental=pw("mxu-rental");
let ev=C.evalPathway(rental,P.attrs),route=C.resolveLegalRegime(P,rental);
A("complete RRTB gate resolves section 3.1",ev.status==="conditional"&&route.regime==="rrtb");
P.attrs.proposed_dwelling_units=2; // §3.1(b): source requires at least 3 declared dwelling units.
ev=C.evalPathway(rental,P.attrs);route=C.resolveLegalRegime(P,rental);
A("declared 2-unit proposal fails RRTB gate and falls through to section 3.2",ev.status==="fail"&&route.regime==="oth");
P=knownGrade("c1");P.attrs.all_units_non_stratified="unknown"; // §3.1(c): unknown tenure fact must not be guessed.
A("unknown RRTB definition fact is Data needed",C.evalPathway(rental,P.attrs).status==="unknown"&&C.resolveLegalRegime(P,rental).status==="unknown");
P=knownGrade("c1");let b=run(P,"mxu-rental","rrtb6");
A("RRTB check echoes declared unit count",row(b,"3.1(b)","dwelling-unit").measured==="24",row(b,"3.1(b)","dwelling-unit").measured);

// §3.1.1.1-.2: 0.35 is non-dwelling, and 45.7 m / 1,672 m boundaries are inclusive.
let density=row(b,"3.1.1.1","First-storey");
A("RRTB prerequisite uses non-dwelling terminology",density&&density.name.includes("non-dwelling")&&!density.name.includes("commercial"));
const lowFirst=clone(b);lowFirst.gfaGroundNonDwelling=P.attrs.area*(rule("rrtb-density").effect.first_storey_street_facing_non_dwelling_fsr_min-0.01);
lowFirst.rows=C.checksC2(P,rental,lowFirst,"rrtb");
A("RRTB 0.35 prerequisite falsification fails",row(lowFirst,"3.1.1.1","First-storey").status==="fail");
P=knownGrade("c2");P.attrs.frontage=rule("rrtb-density-corner").effect.front_property_line_min_m;P.attrs.area=rule("rrtb-density-corner").effect.site_area_min_m2;
b=run(P,"mxu-rental","rrtb6");
A("exact 45.7 m and 1,672 m corner boundaries select 3.70",row(b,"3.1.1.2")!==undefined);
P.attrs.frontage-=0.001;b=run(P,"mxu-rental","rrtb6");
A("below 45.7 m falls back to 3.50",row(b,"3.1.1.1","FSR ≤")!==undefined&&row(b,"3.1.1.2")===undefined);

// §3.2.1.1: only 0.75 is hard; 2.15/2.50 require Director consideration.
P=knownGrade("c1");b=run(P,"mxu-strata","mxu4");
A("ordinary mixed-use generator targets hard 0.75 base",Math.abs(b.targetFsrCap-rule("oth-density-base").effect.max_fsr)<0.00001);
A("0.75 base check passes",row(b,"3.2.1.1","Base density").status==="pass",row(b,"3.2.1.1","Base density").measured);
A("ordinary mixed use omits the Multiple Dwelling 2.15 advisory",row(b,"3.2.1.1(a)")===undefined);
A("2.50 appears only as advisory",row(b,"3.2.1.1(b)").status==="advisory"&&row(b,"3.2.1.1(b)").pass===false);
b=run(P,"md","md4");
A("Multiple Dwelling 2.15 appears only as advisory",row(b,"3.2.1.1(a)").status==="advisory"&&row(b,"3.2.1.1(a)").pass===false);
const mdAdvisoryRefs=D.pathways.filter(p=>(p.density&&p.density.advisory_rule_ids||[]).includes("oth-density-md-advisory"));
A("canonical IR attaches 2.15 only to the Multiple Dwelling pathway",mdAdvisoryRefs.length===1&&mdAdvisoryRefs[0].id==="md");
const nonMdSection32=D.pathways.filter(p=>p.legal_regime==="oth"&&p.id!=="md");
A("every other section 3.2 pathway omits and cannot emit 2.15",nonMdSection32.length===96&&nonMdSection32.every(p=>!(p.density.advisory_rule_ids||[]).includes("oth-density-md-advisory")&&!C.densityAdvisories(p,b,P.attrs.area).some(x=>x.cl==="3.2.1.1(a)")));
const seniors=pw("seniors"),seniorAdvisories=C.densityAdvisories(seniors,b,P.attrs.area);
A("2.15 does not leak to seniors housing",seniors.form===null&&!seniorAdvisories.some(x=>x.cl==="3.2.1.1(a)"));
b=run(P,"retail","com1");
A("2.50 clause condition is evaluated outside ordinary mixed-use",row(b,"3.2.1.1(b)").measured.includes("threshold met")&&row(b,"3.2.1.1(b)").status==="advisory");
A("no 2.15/2.50 advisory can render hard PASS",D.advisory_register.filter(a=>a.clause==="3.2.1.1(a)"||a.clause==="3.2.1.1(b)").every(a=>a.hard_verdict===false));

// §§3.1.2.3/.13 and 3.2.2.3/.10: per-edge context, explicit predicates, contradiction → Data needed.
P=knownGrade("c3");b=run(P,"mxu-rental","rrtb6");
A("R-adjacent right side below fourth storey uses 3.7 m",row(b,"3.1.2.3(a)").status==="pass",row(b,"3.1.2.3(a)").measured);
A("R-adjacent right side fourth storey and above uses 10.7 m",row(b,"3.1.2.3(b)").status==="pass",row(b,"3.1.2.3(b)").measured);
A("R-side-yard/no-lane rear trigger uses 3.1 m",row(b,"3.1.2.13").status==="pass",row(b,"3.1.2.13").measured);
P.adj[2]="lane"; // Contradicts context.lane_intervenes[2] === false; must not guess which fact wins.
b=run(P,"mxu-rental","rrtb6");
A("physical/context lane contradiction produces Data needed",row(b,"3.1.2.13").status==="data-needed",row(b,"3.1.2.13").measured);
P=knownGrade("c3");P.context.edge_adjacent_district[2]="C-2";P.context.adjacent_site_yard_type[2]="rear";
b=run(P,"retail","com1");
A("section 3.2 rear trigger depends on no lane, not R adjacency",row(b,"3.2.2.10").status==="pass",row(b,"3.2.2.10").measured);
P.context.lane_intervenes[2]="unknown";b=run(P,"retail","com1");
A("unknown rear lane fact produces Data needed",row(b,"3.2.2.10").status==="data-needed");

// Regime scoping: §3.2.2.10 needs only the rear lane fact; adjacent-yard type belongs to §3.1.2.13.
P=knownGrade("c3");P.context.adjacent_site_yard_type[2]="unknown";
b=run(P,"retail","com1");
A("section 3.2 ignores undeclared section 3.1-only adjacent-yard fact",row(b,"3.2.2.10").status==="pass"&&!b.rows.some(r=>r.status==="data-needed"&&r.measured.includes("adjacent-site yard type")));
A("section 3.2 geometry screen agrees with passing 3.2.2.10 row",C.geoScreenC2(P,pw("retail")).status==="fit",C.geoScreenC2(P,pw("retail")).note);
b=run(P,"mxu-rental","rrtb6");
A("section 3.1 still requires adjacent-yard type for 3.1.2.13",row(b,"3.1.2.13").status==="data-needed"&&C.geoScreenC2(P,pw("mxu-rental")).note.includes("adjacent-site yard type needed"));

// §3.1.2.4: exactly 6.1 m belongs to the “6.1 m or more” 4.6 m branch in generation and checking.
P=knownGrade("c1");const exact=clone(sc("com1"));exact.form="rrtb";exact.groundH=rule("rrtb-rear-by-use-height").effect.non_dwelling_height_split_m-D.model_parameters.base_height_offset_m.value;
b=C.buildC2(P,exact,"rrtb");
A("exactly 6.1 m generation uses 4.6 m rear setback",b.tops[0].top===rule("rrtb-rear-by-use-height").effect.non_dwelling_height_split_m&&b.vols[0].rear===rule("rrtb-rear-by-use-height").effect.non_dwelling_at_or_above_min_m,JSON.stringify({top:b.tops[0].top,rear:b.vols[0].rear}));

// Grade plane, rear-decrease context, exemptions, and complete clause inventory.
P=clone(D.parcels.c1);b=run(P,"mxu-rental","rrtb6");
A("unknown official grade plane produces Data needed",row(b,"3.1.2.1(a)").status==="data-needed");
const rear14=D.contextual_rules_index.find(r=>r.clause==="3.1.2.14 exception");
A("3.1.2.14 has measured gates and contextual prohibition inputs",rule("rrtb-corner-rear-decrease-measured").effect.distance_from_adjoining_site_min_m===22.8&&rear14.trigger_predicates.includes("adjacent_site_yard_type")&&rear14.trigger_predicates.includes("lane_intervenes"));
A("2.2.9 accessory thresholds are inventory-backed",JSON.stringify(rule("accessory-building-measured").effect)===JSON.stringify({roof_reference_height_max_m:3.7,absolute_height_max_m:4.6,lane_centre_distance_min_m:3.1,total_site_area_percent_max:15}));
A("2.2.10 base and discretionary caps are split",rule("accessory-use-base").kind==="measured"&&rule("accessory-use-variation").kind==="discretionary");
A("4.1.3 excludes RRTBs from applies_to",rule("enclosed-balcony-exclusion").applies_to.some(x=>x.includes("other than residential rental tenure")));
A("provided-side-yard rules have their own clauses",rule("rrtb-provided-side-yard").clause==="3.1.2.10"&&rule("oth-provided-side-yard").clause==="3.2.2.7");
A("working-table kinds use aligned vocabulary",D.rules.every(r=>["measured","declared","interpretive","discretionary","delegated","contextual","uncompiled"].includes(r.kind)));

// Locator drift check: every locked-source locator is a whitespace-normalized verbatim substring.
const source=fs.readFileSync(path.join(__dirname,'../reference/source-c-2.txt'),'utf8').replace(/\s+/g,' ').trim();
const bad=[];let locatorCount=0;
function locWalk(x,p=""){
 if(!x||typeof x!=="object")return;
 if(!Array.isArray(x)&&x.url===D.source.url&&typeof x.snippet==="string"){
  locatorCount+=1;const snippet=x.snippet.replace(/\s+/g,' ').trim();if(!source.includes(snippet))bad.push(p+" => "+snippet);
 }
 for(const [k,v] of Object.entries(x))locWalk(v,p+"/"+k);
}
locWalk(D);
A("all locked-source locators re-grep verbatim",bad.length===0,bad.slice(0,3).join(" | "));
A("locator audit covers rules, predicates, pathways, advisories, and uncompiled entries",locatorCount>300,"count "+locatorCount);

console.log(failed?"failed: "+failed:"done");
if(failed)process.exitCode=1;
