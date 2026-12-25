/* Constructed-parcel pathway and scenario matrix for the R1-1 Version 1 core. */
const {CORE:C,DATA:D}=require('../../../packages/district-engine/core.js');
const P=id=>D.parcels[id];
const cache=p=>({classes:p.cached.classes,theta:p.cached.theta,frontage:p.attrs.frontage,prov:"cache"});
const pwM=D.pathways.find(p=>p.id==="mplx");
// 1) Evaluate all pathways across the five parcels
for(const pid of Object.keys(D.parcels)){
 const it=P(pid).cached?cache(P(pid)):{classes:null,theta:null,frontage:null};
 const attrs={...P(pid).attrs,frontage:it.frontage};
 const cnt={};
 for(const pw of D.pathways){
  const ev=C.evalPathway(pw,attrs);cnt[ev.status]=(cnt[ev.status]||0)+1;}
 console.log(pid,JSON.stringify(cnt));}
// 2) p4 star: duplex outright + geo nofit
const it4=cache(P("p4"));
const evD=C.evalPathway(D.pathways.find(p=>p.id==="duplex"),{...P("p4").attrs});
const gD=C.geoScreen(P("p4"),it4,"duplex");
console.log("p4 duplex:",evD.status,gD.status,"|",gD.note);
// 3) p1: all seven multiplex scenario presets
const it1=cache(P("p1"));
for(const s of D.scenarios){
 const ur=C.unitRange(P("p1").attrs.area,it1.frontage);
 const rng=s.rental?ur.rental:ur.strata;
 const elig=rng&&s.units>=rng[0]&&s.units<=rng[1];
 if(!elig){console.log("p1",s.id,"INELIGIBLE",JSON.stringify(rng));continue;}
 const r=C.buildScenario(P("p1"),it1,s,D.regimes.r31,pwM);
 if(r.err){console.log("p1",s.id,"ERR:",r.err);continue;}
 const rows=C.checks(P("p1"),it1,r.scen,r.placed,D.regimes.r31,D.pathways.find(p=>p.id==="mplx"));
 const bad=rows.filter(x=>!x.pass).map(x=>x.name);
 console.log("p1",s.id,bad.length?("FAIL "+bad.join(",")):"all pass",
  "| eff w_u f"+C.R(r.scen.front.w_u,1)+(r.scen.rear?" r"+C.R(r.scen.rear.w_u,1):""));}
// 4) p2 (33 ft): u4_stack should adaptively narrow
const it2=cache(P("p2"));
for(const sid of ["u3_row","u4_stack","u4_court"]){
 const s=D.scenarios.find(x=>x.id===sid);
 const ur=C.unitRange(P("p2").attrs.area,it2.frontage);
 const rng=s.rental?ur.rental:ur.strata;
 if(!(rng&&s.units>=rng[0]&&s.units<=rng[1])){console.log("p2",sid,"INELIGIBLE");continue;}
 const r=C.buildScenario(P("p2"),it2,s,D.regimes.r31,pwM);
 console.log("p2",sid,r.err?("ERR: "+r.err):("ok w_u f"+C.R(r.scen.front.w_u,1)+(r.scen.rear?" r"+C.R(r.scen.rear.w_u,1):"")+
  " | checks "+(C.checks(P("p2"),it2,r.scen,r.placed,D.regimes.r31,D.pathways.find(p=>p.id==="mplx")).filter(x=>!x.pass&&!x.na).length===0?"pass":"FAIL")));}
// 5) p5 before and after JIT interpretation
const evM5=C.evalPathway(D.pathways.find(p=>p.id==="mplx"),{...P("p5").attrs,frontage:null});
console.log("p5 mplx pre-JIT:",evM5.status,"|",evM5.detail);
const ca=C.chordArc(P("p5"));
console.log("p5 chord/arc:",ca.chord,ca.arc);
const it5={classes:["front_street","front_street","side_interior","rear_lane","side_interior"],theta:18,frontage:ca.arc,prov:"jit"};
const r5=C.buildScenario(P("p5"),it5,D.scenarios.find(s=>s.id==="u4_court"),D.regimes.r31,pwM);
console.log("p5 u4_court:",r5.err||("placed "+r5.placed.length+", checks "+
 (C.checks(P("p5"),it5,r5.scen,r5.placed,D.regimes.r31,D.pathways.find(p=>p.id==="mplx")).filter(x=>!x.pass&&!x.na).length===0?"all pass":"FAIL")));
const g5=C.geoScreen(P("p5"),{classes:null},"sdh");
console.log("p5 sdh geo pre-JIT:",g5.status);
