// Contract: the generated browser core and maintained UI stay synchronized after Card B fixes.
const fs=require('fs');
const path=require('path');
const {CORE:C,DATA:D}=require('../model/core.js');
const html=fs.readFileSync(path.join(__dirname,'../C-2_Workbench_v1.html'),'utf8');
const coreStart=html.indexOf('<script id="core">');
const coreEnd=html.indexOf('</script>',html.indexOf('<script id="core">'));
const generatedCore=html.slice(coreStart,coreEnd);
const main=html.slice(coreEnd);
const used=[...new Set([...main.matchAll(/\bC\.(\w+)/g)].map(m=>m[1]))];
const missing=used.filter(k=>!(k in C));
const handlers=[...new Set([...html.matchAll(/on(?:click|change)="(\w+)\(/g)].map(m=>m[1]))];
const hmiss=handlers.filter(h=>!new RegExp("window\\."+h+"\\s*=|function "+h+"\\(").test(main));
const forbidden=["adjR_noLane_sideL","adjR_noLane_sideR","adjR_noLane_rear","has_rear_lane","gfaGroundCom","groundComMin"];
const stale=forbidden.filter(x=>main.includes(x));
const checks=[
  ["district/source top-level contract",D.district==="C-2"&&D.source.edition==="May 2026"],
  ["advisory register rendered distinctly",main.includes('r.advisory?"ADVISORY"')],
  ["Data-needed geometry label",main.includes('unknown:["Data needed"')],
  ["non-dwelling UI vocabulary",main.includes("gfaNonDwelling")&&!main.includes("gfaCom")],
  ["per-edge context used",main.includes("edge_adjacent_district")&&main.includes("lane_intervenes")],
  ["density advisory display follows pathway IR",generatedCore.includes("density.advisory_rule_ids||density.fallback_advisory_rule_ids")&&!generatedCore.includes('pw.name==="Multiple Dwelling"')],
  ["no stale flattened context/data keys",stale.length===0]
];
const bad=checks.filter(x=>!x[1]).map(x=>x[0]);
if(missing.length||hmiss.length||bad.length){console.log("CONTRACT FAIL",{missing,hmiss,bad,stale});process.exit(1);}
console.log("contract ok · C.* used:",used.length,"· handlers:",handlers.join(","),"· Card B UI checks:",checks.length);
