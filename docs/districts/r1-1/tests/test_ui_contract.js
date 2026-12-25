// Every C.* used by the Version 1 UI exists in CORE exports, and every inline
// onclick/onchange handler resolves to a defined global in the application script.
const {CORE,DATA}=require('../../../packages/district-engine/core.js');
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const html=fs.readFileSync(path.join(__dirname,'../R1-1_Workbench_v1.html'),'utf8');
const shared=fs.readFileSync(path.join(__dirname,'../../../packages/district-engine/core.js'),'utf8');
const model=require('../model/data.json');
const clauses=require('../model/clauses.json');
const coreStart=html.indexOf('<script id="core">');
const coreEnd=html.indexOf('</script>',coreStart);
const embeddedCore=html.slice(coreStart,coreEnd);
const main=html.slice(coreEnd);
let fail=0;
if(JSON.stringify(model)!==JSON.stringify(DATA)){
 console.error("R1-1 model/data.json and shared default DATA differ");fail=1;}
if(!embeddedCore.includes('const CLAUSE_INDEX='+JSON.stringify(clauses)+';')){
 console.error("R1-1 embedded clause index is stale; run model/build.py");fail=1;}
const marker='const CORE=(()=>{';
if(embeddedCore.slice(embeddedCore.indexOf(marker)).trim()!==shared.slice(shared.indexOf(marker)).trim()){
 console.error("R1-1 embedded engine is stale; run model/build.py");fail=1;}
if(DATA.meta.interface_version!=="1"){
 console.error("R1-1 DATA interface_version is not 1");fail=1;}
if(!html.includes('<title>R1-1 Integrated Workbench v1</title>')||
 !html.includes('R1-1 · INTEGRATED WORKBENCH V1 · LIVE MODEL CALLS')){
 console.error("R1-1 workbench identity is not Version 1");fail=1;}
if(!main.includes('href="reference/source-r1-1.pdf#page=${target.page}"')||
 !main.includes('${clauseLink(r.cl)}')||
 !main.includes('target="_blank" rel="noopener"')){
 console.error("R1-1 check-row clause links do not target the locked sibling PDF");fail=1;}
const helperSource=(main.match(/function clauseTarget[\s\S]*?(?=const UNIT_COLORS=)/)||[])[0];
if(!helperSource){console.error("R1-1 clause-link helper is missing");fail=1;}
else{
 const context={CLAUSE_INDEX:clauses};vm.runInNewContext(helperSource,context);
 const single=context.clauseLink('3.2.2.9'),range=context.clauseLink('3.1.2.1-3');
 const compound=context.clauseLink('3.2.2.3/10');
 const unresolved=context.clauseLink('2.2.4/§11');
 if(!single.includes('reference/source-r1-1.pdf#page=13')||
  !range.includes('reference/source-r1-1.pdf#page=8')||
  !compound.includes('reference/source-r1-1.pdf#page=12')||
  !compound.includes('reference/source-r1-1.pdf#page=13')||
  (unresolved.match(/href=/g)||[]).length!==1||!unresolved.endsWith('/§11')){
  console.error("R1-1 clause links do not resolve indexed and range citations");fail=1;}}
const used=[...new Set([...main.matchAll(/\bC\.([A-Za-z_$][\w$]*)/g)].map(m=>m[1]))];
const miss=used.filter(u=>!(u in CORE));
if(miss.length){console.error("MISSING CORE EXPORTS:",miss);fail=1;}
const handlers=[...new Set([...html.matchAll(/on(?:click|change)="(\w+)\(/g)].map(m=>m[1]))];
const defined=new Set([...main.matchAll(/(?:window\.(\w+)=|function (\w+)\()/g)].flatMap(m=>[m[1],m[2]].filter(Boolean)));
const hmiss=handlers.filter(h=>!defined.has(h));
if(hmiss.length){console.error("MISSING HANDLERS:",hmiss);fail=1;}
console.log(fail?"CONTRACT FAIL":"R1-1 v1 contract ok · C.* used: "+used.length+" · handlers: "+handlers.join(","));
process.exit(fail);
