// Editing math: mutate placed rect/cfg, rebuild via mkBuilding, re-check.
const {CORE:C,DATA:D}=require('../../../packages/district-engine/core.js');
const P=D.parcels.p1;
const it={classes:P.cached.classes,theta:0,frontage:P.attrs.frontage,prov:"cache"};
const pwS=D.pathways.find(p=>p.id==="sdh");
let r=C.buildScenario(P,it,D.typo["sdh"],D.regimes.r32,pwS);
const recheck=()=> {r.placed=r.placed.map(p=>C.mkBuilding(p.name,p.role,p.rect,p.cfg));
 return C.checks(P,it,r.scen,r.placed,D.regimes.r32,pwS);}
let rows=recheck();
console.log("baseline fails:",rows.filter(x=>!x.pass&&!x.na).map(x=>x.name).join(",")||"none");
// +1 storey: 2 full + partial third + extra => expect height/storeys FAIL (3.2.2.3)
r.placed[0].cfg.storeys=3;rows=recheck();
const h=rows.find(x=>x.cl==="3.2.2.3/10");
console.log("+1 storey:",h.pass?"UNEXPECTED PASS":"height/storeys FAIL as expected","|",h.measured);
r.placed[0].cfg.storeys=2;
// The grown p1 seed measures a 15.17 m rear yard. The legal surplus is
// 15.17 - 10.7 = 4.47 m, so 16 editor steps (16*0.3 = 4.8 m) must FAIL.
r.placed[0].rect.d=C.R(r.placed[0].rect.d+4.8);rows=recheck();
const ry=rows.find(x=>x.cl==="3.2.2.6");
console.log("rear wall +4.8m:",ry.pass?"UNEXPECTED PASS":"rear yard FAIL as expected","|",ry.measured);
// mplx overlap: move rear building onto front
const pwM=D.pathways.find(p=>p.id==="mplx");
let m=C.buildScenario(P,it,D.scenarios.find(s=>s.id==="u6_court"),D.regimes.r31,pwM);
m.placed[1].rect.y0=m.placed[0].rect.y0+2;
m.placed=m.placed.map(p=>C.mkBuilding(p.name,p.role,p.rect,p.cfg));
const mrows=C.checks(P,it,m.scen,m.placed,D.regimes.r31,pwM);
const ov=mrows.find(x=>x.cl==="4.x");
console.log("overlap test:",ov?(ov.pass?"UNEXPECTED disjoint":"intersect FAIL as expected"):"row missing");
