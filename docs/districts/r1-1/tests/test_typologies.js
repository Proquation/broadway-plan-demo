/* Typology placement and clause-check regression for R1-1 Version 1. */
const {CORE:C,DATA:D}=require('../../../packages/district-engine/core.js');
const P=id=>D.parcels[id];
const cache=p=>({classes:p.cached.classes,theta:p.cached.theta,frontage:p.attrs.frontage,prov:"cache"});
const pwOf=id=>D.pathways.find(p=>p.id===id);
function run(pid,pwid){
 const it=cache(P(pid)),pw=pwOf(pwid);
 const reg=pw.form==="r31"?D.regimes.r31:D.regimes.r32;
 const scen=pwid==="mplx"?D.scenarios.find(s=>s.id==="u6_court"):D.typo[pwid];
 const r=C.buildScenario(P(pid),it,scen,reg,pw);
 if(r.err){console.log(pid,pwid,"ERR:",r.err);return;}
 const rows=C.checks(P(pid),it,r.scen,r.placed,reg,pw);
 const bad=rows.filter(x=>!x.pass&&!x.na);
 const fsrRow=rows.find(x=>x.name.startsWith("FSR")),cov=rows.find(x=>x.cl==="3.2.2.7");
 console.log(pid,pwid,bad.length?("FAIL "+bad.map(b=>b.name).join(",")):"all pass",
  "|",fsrRow.measured,cov?("| "+cov.measured):"","| placed:",r.placed.map(p=>p.role).join("+"));
}
["sdh","sdh-suite","duplex","duplex-suite","sdh-lane","mplx"].forEach(id=>run("p1",id));
["duplex","sdh-lane"].forEach(id=>run("p2",id));
run("p4","sdh");run("p4","duplex");
// p5 post-JIT typology + mplx
const ca=C.chordArc(P("p5"));
const it5={classes:["front_street","front_street","side_interior","rear_lane","side_interior"],theta:18,frontage:ca.arc,prov:"jit"};
const r5=C.buildScenario(P("p5"),it5,D.typo["sdh"],D.regimes.r32,pwOf("sdh"));
console.log("p5 sdh:",r5.err||("ok, checks "+(C.checks(P("p5"),it5,r5.scen,r5.placed,D.regimes.r32,pwOf("sdh")).filter(x=>!x.pass&&!x.na).length===0?"pass":"FAIL")));
const r5m=C.buildScenario(P("p5"),it5,D.scenarios.find(s=>s.id==="u4_court"),D.regimes.r31,pwOf("mplx"));
console.log("p5 mplx u4_court:",r5m.err||("ok, checks "+(C.checks(P("p5"),it5,r5m.scen,r5m.placed,D.regimes.r31,pwOf("mplx")).filter(x=>!x.pass&&!x.na).length===0?"pass":"FAIL")));
