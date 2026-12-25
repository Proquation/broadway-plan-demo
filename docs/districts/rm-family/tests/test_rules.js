/* RM-8 / RM-8A current-law regression, reconstructed from the May lock plus
   By-law 14747 item 18 (effective June 30, 2026). */
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const {CORE:C}=require('../../../packages/district-engine/core.js');
const RM8=require('../model/district-rm-8.json');
const RM8A=require('../model/district-rm-8a.json');
const META=require('../reference/source.meta.json');
const TABLE=require('../reference/working_table.json');

let failed=0;
const ok=(name,cond,extra)=>{console.log((cond?'  pass: ':'  FAIL: ')+name+(extra?' | '+extra:''));if(!cond)failed++;};
const collectStrings=value=>{
 const strings=[];
 const visit=current=>{
  if(typeof current==='string'){strings.push(current);return;}
  if(!current||typeof current!=='object')return;
  for(const child of Object.values(current))visit(child);
 };
 visit(value);
 return strings;
};
const gate=RM8.context_bundle.two_principal_and_infill_site_gate;
const depthThreshold=gate.any_of.find(rule=>rule.attr==='depth').value;
const lot=(w,d,attrs={})=>({
 pts:[[0,0],[w,0],[w,d],[0,d]],
 adj:['street','neighbour','lane','neighbour'],
 attrs:{area:w*d,frontage:w,depth:d,has_rear_lane:true,is_corner:false,
  has_existing_building:false,building_pre_1940:false,abuts_park_or_school:false,
  map_1_2_site:'unknown',single_lot_pre_2026_06_30:'unknown',
  west_of_ontario_or_carrall:'unknown',shape_regular:true,
  in_srp_transition_area:false,toa_tier:'none',...attrs},
 cached:{classes:['front_street','side_interior','rear_lane','side_interior'],theta:0}
});
const attrsFor=(pack,p)=>{
 const values=[p.attrs.abuts_park_or_school,p.attrs.is_corner,p.attrs.depth>depthThreshold];
 const siteGate=values.includes(true)?true:values.some(v=>v==null||v==='unknown')?'unknown':false;
 return {...p.attrs,site_criteria_2_2_2:siteGate,district_map_eligible:pack.district==='RM-8'};
};
const evaluate=(pack,id,p)=>{C.setDistrict(pack);return C.evalPathway(pack.pathways.find(x=>x.id===id),attrsFor(pack,p));};
const interp=p=>({classes:p.cached.classes,theta:p.cached.theta,frontage:p.attrs.frontage,prov:'fixture'});

console.log('== By-law 14747 density replacements');
// By-law 14747 item 18(c).
ok('§3.1 maximum FSR is directly 1.20',RM8.regimes.r31.fsr===1.2&&!RM8.regimes.r31.fsrRule);
ok('§3.1 unit-density clause renumbered to 3.1.1.5',RM8.regimes.r31.unitsPerHa.clause==='3.1.1.5');
// By-law 14747 item 18(g).
ok('§3.2 maximum FSR is directly 1.20',RM8.regimes.rw.fsr===1.2&&RM8.pathways.find(p=>p.id==='rowhouse').fsrCap===1.2);
ok('§3.2 unit-density clause renumbered to 3.2.1.5',RM8.regimes.rw.unitsPerHa.clause==='3.2.1.5');
// By-law 14747 item 18(k).
ok('§3.3 carries the area-or-frontage 0.90 branch',RM8.regimes.tx.fsrBySite.trigger_fsr===0.9&&RM8.regimes.tx.fsrBySite.any_of.length===2);
// By-law 14747 items 18(l) and 18(m).
ok('§§3.5 and 3.6 are direct 0.85 regimes with rear allocation caps',
 RM8.regimes.tp.fsr===0.85&&RM8.regimes.tp36.fsr===0.85&&
 RM8.regimes.tp.fsrRearAllocMax.pct===0.25&&RM8.regimes.tp36.fsrRearAllocMax.pct===0.25);
// By-law 14747 items 18(n) and 18(bb).
ok('§3.7 pre-1940 ceiling is registered as a §5.1 relaxation',
 RM8.regimes.inf.fsrTiers.pre_1940_relaxation.channel==='relax'&&
 RM8.pathways.find(p=>p.id==='infill-1940').channel==='relax');
// By-law 14747 items 18(p), 18(q), and 18(bb).
ok('§3.8 base FSR is 0.75 and pre-1940 0.90 routes to §5.2',
 RM8.regimes.mc.fsr===0.75&&RM8.regimes.mc.fsrRelaxation.clause==='3.8.1.2/5.2');
// By-law 14747 item 18(r).
ok('§3.9 is frontage-pivoted at 1.20 / 0.90',
 RM8.regimes.sn.fsrByFrontage.at_or_above_fsr===1.2&&RM8.regimes.sn.fsrByFrontage.below_fsr===0.9);

console.log('== complete use routing and channels');
const expectedForms={townhouse:'r31',mixed:'r31',rowhouse:'rw',triplex:'tx',duplex:'dx',
 'duplex-suite':'dx','two-principal':'tp','two-principal-sdh-front':'tp36',
 'infill-1940':'inf',mcd2:'mc',mcd:'mc',seniors:'sn'};
for(const [id,form] of Object.entries(expectedForms))
 ok(`${id} routes to ${form}`,RM8.pathways.find(p=>p.id===id)?.form===form);
ok('all ordinary §3.10 pathways route to r32',RM8.pathways
 .filter(p=>/^nr-(inst|cul|ret)-/.test(p.id)||/^nr-oth-[01]$/.test(p.id)).every(p=>p.form==='r32'));
ok('§3.10 depth is scoped to dwelling uses only',
 JSON.stringify(RM8.regimes.r32.depthRule.applies_to)==='["dwelling_use"]');
ok('SDH and SDH-with-suite channels remain separate and delegated',
 RM8.pathways.find(p=>p.id==='sdh').channel==='outright'&&
 RM8.pathways.find(p=>p.id==='sdh-suite').channel==='conditional'&&
 RM8.pathways.find(p=>p.id==='sdh-suite').form===null);
ok('accessory building/use channels are not collapsed',
 ['nr-oth-2','accessory-building-nonfamily-conditional','accessory-building-townhouse-family',
  'accessory-use-outright','accessory-use-conditional'].every(id=>RM8.pathways.some(p=>p.id===id)));

console.log('== source-shaped context and unknown handling');
// The 46 m fixture now satisfies the unchanged §2.2.2(a)(iii) depth limb directly.
let p=lot(20,46);
let ev=evaluate(RM8,'two-principal',p);
ok('46 m deep midblock site satisfies the OR gate',ev.status==='conditional',ev.status);
p=lot(20,depthThreshold);
ev=evaluate(RM8,'two-principal',p);
ok('exact 45.7 m boundary does not satisfy “more than”',ev.status==='fail',ev.status);
p=lot(20,depthThreshold,{abuts_park_or_school:'unknown'});
ev=evaluate(RM8,'two-principal',p);
ok('unknown park/school context degrades to Data needed',ev.status==='unknown',ev.status);
p=lot(20,30,{is_corner:true,abuts_park_or_school:'unknown'});
ev=evaluate(RM8,'two-principal-sdh-front',p);
ok('known corner limb resolves the OR gate despite another unknown limb',ev.status==='conditional',ev.status);

console.log('== Map 1/2 and MCD compound predicates');
p=lot(20,35);
ev=evaluate(RM8,'nr-ret-1',p);
ok('unknown RM-8 map membership returns Data needed',ev.status==='unknown',ev.status);
p=lot(20,35,{map_1_2_site:true});
ok('known RM-8 Map 1/2 site can reach conditional status',evaluate(RM8,'nr-ret-1',p).status==='conditional');
ok('RM-8A cannot assert positive Map 1/2 eligibility',evaluate(RM8A,'nr-ret-1',p).status==='fail');
ev=evaluate(RM8,'mixed',lot(20,35));
ok('§2.2.8(a) mixed-use retail is Data needed until Map 1/2 membership is declared',ev.status==='unknown',ev.status);
ok('§2.2.8(a) mixed-use retail reaches conditional on a declared Map 1/2 site',
 evaluate(RM8,'mixed',p).status==='conditional');
ok('§2.2.8(a) mixed-use retail is ineligible under RM-8A, matching nr-ret-1',
 evaluate(RM8A,'mixed',p).status==='fail');
ok('§2.2.8(b) neighbourhood-grocery mixed use carries no Map 1/2 gate in either district',
 evaluate(RM8,'mixed-ngs',lot(20,35)).status==='conditional'&&
 evaluate(RM8A,'mixed-ngs',lot(20,35)).status==='conditional');

p=lot(15,35,{has_existing_building:true});
ok('flattened MCD boolean no longer establishes outright eligibility',evaluate(RM8,'mcd2',p).status==='unknown');
p=lot(15,35,{has_existing_building:true,mcd_no_additions:true,
 mcd_no_housekeeping_or_sleeping:true,mcd_form_complies:true,mcd_other_permits_issuable:true});
ok('all §2.2.9 inputs establish the two-unit outright route',evaluate(RM8,'mcd2',p).status==='outright');
p=lot(15,35,{building_existing_2018_09_18:true,mcd_liveability_suitable:true,
 mcd_post_1940_additions_within_5m2_exit:true,mcd_no_housekeeping_or_sleeping:true,mcd_units:3});
ok('all §2.2.10 inputs establish the three-unit conditional route',evaluate(RM8,'mcd',p).status==='conditional');

console.log('== RM-8A-only current requirements');
// By-law 14747 items 18(c) and 18(g).
const r31Mix=RM8A.regimes.r31.unitComposition;
const rwMix=RM8A.regimes.rw.unitComposition;
ok('25% three-bedroom rule covers townhouse and mixed-use',
 r31Mix.three_bedroom.min_pct===0.25&&r31Mix.three_bedroom.applies_to.includes('mixed'));
ok('45% 83-112 m² rule excludes lock-offs in both §3.1 and §3.2',
 r31Mix.medium_size.min_pct===0.45&&rwMix.medium_size.min_pct===0.45&&
 r31Mix.medium_size.excludes.includes('lock-off units'));
ok('8% inclusionary branch carries all four compound inputs for both forms',
 r31Mix.inclusionary.required_social_housing_floor_area_pct===0.08&&
 rwMix.inclusionary.required_social_housing_floor_area_pct===0.08&&
 r31Mix.inclusionary.all_of.length===4&&rwMix.inclusionary.all_of.length===4);
ok('Schedule J operations are expressly uncompiled, never silent',
 RM8A.uncompiled.some(u=>u.governed_by.includes('Schedule J')&&u.handling.includes('8% trigger')));

console.log('== current-law geometry and clause rows');
p=lot(20,46);
C.setDistrict(RM8);
let sc=RM8.scenarios.find(s=>s.id==='rw5_row');
let built=C.buildScenario(p,interp(p),sc,RM8.regimes.rw,'rw');
ok('rowhouse scenario still places under the current rulepack',!built.err,built.err);
if(!built.err){
 const rows=C.checks(p,interp(p),sc,built.placed,RM8.regimes.rw,RM8.pathways.find(x=>x.id==='rowhouse'));
 ok('rowhouse FSR row uses current §3.2.1.2',rows.some(row=>row.cl==='3.2.1.2'));
 ok('rowhouse unit row uses current §3.2.1.5',rows.some(row=>row.cl==='3.2.1.5'));
}
sc=RM8.typo['two-principal-sdh-front'];
built=C.buildScenario(p,interp(p),sc,RM8.regimes.tp36,'tp36');
ok('distinct §3.6 two-principal seed places',!built.err,built.err);
if(!built.err){
 const rows=C.checks(p,interp(p),sc,built.placed,RM8.regimes.tp36,RM8.pathways.find(x=>x.id==='two-principal-sdh-front'));
 ok('§3.6 front height cap is 9.5 m / 2 storeys and the row passes',
  RM8.regimes.tp36.hFront===9.5&&RM8.regimes.tp36.stFront===2&&
  rows.some(row=>row.cl==='3.6.2.2'&&row.name.startsWith('Front building')&&row.pass));
}

console.log('== full-height townhouse/rowhouse populate the standard 50-ft lot (scoped minUnitWidthM)');
const p50=lot(15.24,36.6);
C.setDistrict(RM8);
const twPw=RM8.pathways.find(x=>x.id==='townhouse');
ok('RM rulepack scopes minUnitWidthM to 3.0 so 4 full-height units fit a 50-ft lot',!!RM8.massingGrowth&&RM8.massingGrowth.minUnitWidthM===3.0);
ok('no townhouse scenario is stacked (RM townhouses are full-height 3-storey, §3.1)',
 !RM8.scenarios.some(s=>s.pathway==='townhouse'&&s.front&&s.front.stacked));
const scTh=RM8.scenarios.find(s=>s.id==='th4_row');
ok('th4_row is a 4-unit full-height townhouse (Z&D §2: townhouse = 4+ units), 4 slices, no stacking',
 !!scTh&&scTh.units===4&&scTh.pathway==='townhouse'&&scTh.front.slices===4&&!scTh.front.stacked);
const bTh=C.buildScenario(p50,interp(p50),scTh,RM8.regimes.r31,twPw);
ok('th4_row (full-height) places on the standard 50-ft (15.24 m) lot',!bTh.err,bTh.err);
if(!bTh.err){
 ok('th4_row units are full-height 3-storey, not stacked',bTh.placed[0].fullSt===3&&!bTh.placed[0].cfg.stacked);
 const rows=C.checks(p50,interp(p50),scTh,bTh.placed,RM8.regimes.r31,twPw);
 ok('th4_row passes every §3.1 form/density check on the 50-ft lot',
  rows.every(row=>row.pass!==false),rows.filter(row=>row.pass===false).map(row=>row.name).join('; '));
}
const rwPw=RM8.pathways.find(x=>x.id==='rowhouse');
const scRw=RM8.scenarios.find(s=>s.id==='rw4_row');
ok('rw4_row is a 4-unit freehold rowhouse (Z&D §2: rowhouse = 3+ units)',!!scRw&&scRw.units===4&&scRw.pathway==='rowhouse');
const bRw=C.buildScenario(p50,interp(p50),scRw,RM8.regimes.rw,rwPw);
ok('rw4_row places on the standard 50-ft lot',!bRw.err,bRw.err);
if(!bRw.err){
 const rows=C.checks(p50,interp(p50),scRw,bRw.placed,RM8.regimes.rw,rwPw);
 ok('rw4_row passes every §3.2 form/density check on the 50-ft lot',
  rows.every(row=>row.pass!==false),rows.filter(row=>row.pass===false).map(row=>row.name).join('; '));
}
ok('townhouse stays ineligible on a sub-445 m2 / sub-12.8 m lot (§3.1.2.1-2, no massing forced)',
 evaluate(RM8,'townhouse',lot(11,30)).status==='fail');

console.log('== §4.5.1 depth datum, placement on the required setback line, seed-depth clamp');
ok('RM rulepacks declare the §4.5.1 depth datum',
 RM8.depthDatum==='required_front_yard'&&RM8A.depthDatum==='required_front_yard');
const pFam=lot(20,46),dxPw=RM8.pathways.find(x=>x.id==='duplex');
const bDx=C.buildScenario(pFam,interp(pFam),RM8.typo.duplex,RM8.regimes.dx,dxPw);
ok('duplex places on the family lot',!bDx.err,bDx.err);
if(!bDx.err){
 const front=bDx.placed[0],rf=RM8.regimes.dx.sb.front_street;
 /* Regression: placement used to land depthStepM (0.3 m) behind the required line because the strict
    containment test rejected a rectangle sitting exactly on the buildable boundary. */
 /* The §4.7.2(c) covered entry projects in front of the wall and this schedule grants a duplex no
    projection allowance (§4.3.1 covers townhouses, mixed-use, triplexes and rowhouses, and only the
    basement area BELOW a porch), so the body is held back by exactly the porch depth and the porch
    occupies the line. The guard stays EXACT — a body further back than the porch depth is the 0.3 m
    drift this test was written to catch. */
 const porchM=((RM8.regimes.dx.massingForm||{}).frontPorch||{}).projectionM||0;
 ok('front building sits exactly the §4.7.2(c) porch depth behind the required front-yard line',
  Math.abs(front.rect.y0-(rf+porchM))<1e-6,
  'y0='+front.rect.y0+' vs required '+rf+' + porch '+porchM);
 const d451=(front.rect.y0+front.rect.d)-rf,dcap=46*RM8.regimes.dx.depthRule.pctSiteDepth;
 /* Regression: the generated duplex used to be 18.7 m deep under §4.5.1 against an 18.4 m cap. */
 ok('§4.5.1 duplex depth stays within the 40% cap on the family lot',
  d451<=dcap+0.05,'§4.5.1 depth '+d451.toFixed(2)+' > cap '+dcap.toFixed(2));
 const rows=C.checks(pFam,interp(pFam),RM8.typo.duplex,bDx.placed,RM8.regimes.dx,dxPw);
 ok('duplex passes every §3.4 check with the §4.5.1 datum applied',
  rows.every(row=>row.pass!==false),rows.filter(row=>row.pass===false).map(row=>row.name).join('; '));
}
/* Regression: the triplex seed is 12.5 m deep but a 30 m lot caps at 40% = 12.0 m. The solver used to
   reject it and shrink WIDTH to the minimum, failing with a misleading unit-width message. */
const pNarrow=lot(11,30),txPw=RM8.pathways.find(x=>x.id==='triplex');
const bTx=C.buildScenario(pNarrow,interp(pNarrow),RM8.typo.triplex,RM8.regimes.tx,txPw);
ok('triplex seed deeper than the lot cap is clamped and still places (narrow 11 x 30 lot)',!bTx.err,bTx.err);
if(!bTx.err)ok('clamped triplex respects the narrow lot 40% depth cap',
 bTx.placed[0].rect.d<=30*RM8.regimes.tx.depthRule.pctSiteDepth+0.05,'depth '+bTx.placed[0].rect.d);

console.log('== §3.1.2.12 townhouse rear building third storey must be a partial storey (<=60%)');
const famLot=lot(20,46);
const scCourt=RM8.scenarios.find(s=>s.id==='th6_court');
ok('th6_court is a front+rear courtyard townhouse scheme',!!scCourt&&scCourt.comp==='courtyard'&&!!scCourt.rear);
const bCourt=C.buildScenario(famLot,interp(famLot),scCourt,RM8.regimes.r31,twPw);
ok('th6_court places on the wide lot',!bCourt.err,bCourt.err);
if(!bCourt.err){
 const rowsC=C.checks(famLot,interp(famLot),scCourt,bCourt.placed,RM8.regimes.r31,twPw);
 const rearPartial=rowsC.find(r=>r.cl==='3.1.2.12');
 ok('§3.1.2.12 rear partial-third-storey row present and passes (60% cap)',!!rearPartial&&rearPartial.pass!==false,rearPartial?rearPartial.measured:'row missing');
}
const bTh2=C.buildScenario(p50,interp(p50),scTh,RM8.regimes.r31,twPw);
ok('single-building townhouse emits no §3.1.2.12 rear row (rule is rear-only)',
 !bTh2.err&&!C.checks(p50,interp(p50),scTh,bTh2.placed,RM8.regimes.r31,twPw).some(r=>r.cl==='3.1.2.12'));

console.log('== locators, hashes, and table vocabulary');
const ref=path.join(__dirname,'../reference');
const amendmentPdfPath=path.join(ref,'source-amendment-14747.pdf');
const amendmentText=fs.readFileSync(path.join(ref,'source-amendment-14747.txt'),'utf8');
const currentBuffer=fs.readFileSync(path.join(ref,'source-reconstructed-2026-06-30.txt'));
const current=currentBuffer.toString('utf8');
const alias=fs.readFileSync(path.join(ref,'source.txt'));
const sha256=value=>crypto.createHash('sha256').update(value).digest('hex');
if(fs.existsSync(amendmentPdfPath)){
 const amendment=fs.readFileSync(amendmentPdfPath);
 ok('amendment PDF hash matches the locked hash',
  sha256(amendment)===RM8.source.amendment_sha256&&
  sha256(amendment)===META.files.amendment_pdf.sha256);
}else{
 console.log('skip: amendment PDF hash (source PDF not fetched; run scripts/fetch_sources.py)');
}
ok('current aliases are byte-identical and match both provenance hashes',
 alias.equals(currentBuffer)&&sha256(currentBuffer)===META.files.current_reconstructed_text.sha256&&
 sha256(alias)===META.files.current_alias.sha256);

// Scan every text addition/replacement authored by item 18. Layout-only whitespace
// is collapsed, while case, punctuation, token boundaries, and wording stay exact.
const item18=amendmentText.slice(
 amendmentText.indexOf('18.   In the RM-8 and RM-8A'),
 amendmentText.indexOf('19.   In the RM-9A'));
const amendmentQuotes=[...item18.matchAll(/“([\s\S]*?)”/g)].map(match=>match[1]);
const appliedQuoteIndexes=[0,2,3,5,6,7,8,9,11,13,14,16,18,20,22,24,26,28,29];
const canonical=text=>text.replace(/\s+/gu,' ').trim();
const canonicalCurrent=canonical(current);
const exactnessMisses=appliedQuoteIndexes.filter(index=>
 !canonicalCurrent.includes(canonical(amendmentQuotes[index]||'')));
const exactnessPass=amendmentQuotes.length===30&&exactnessMisses.length===0;
console.log(`exactness scan: ${exactnessPass?'PASS':'FAIL'} · ${appliedQuoteIndexes.length-exactnessMisses.length}/${appliedQuoteIndexes.length} item 18 additions/replacements match case-sensitively after layout-whitespace canonicalization`);
if(!exactnessPass){
 console.log(`  exactness misses: ${exactnessMisses.join(', ')||'unexpected amendment quote count'}`);
 failed++;
}

// Collect actual locator objects (the working-table row summaries deliberately
// duplicate snippet/page but have no file field and are not source locators).
const locators=[];
const collectLocators=(value,owner)=>{
 if(!value||typeof value!=='object')return;
 if(!Array.isArray(value)&&typeof value.file==='string'&&Number.isInteger(value.page)&&
    typeof value.snippet==='string')locators.push({owner,...value});
 for(const [key,child] of Object.entries(value))collectLocators(child,`${owner}.${key}`);
};
collectLocators(RM8,'RM-8');
collectLocators(RM8A,'RM-8A');
collectLocators(TABLE,'working_table');
const currentPages=current.split('\f');
const amendmentPages=amendmentText.split('\f');
const locatorMisses=locators.filter(locator=>{
 const pages=locator.file.endsWith('.pdf')?amendmentPages:currentPages;
 return !canonical(pages[locator.page-1]||'').includes(canonical(locator.snippet));
});
const locatorPass=locators.length===364&&locatorMisses.length===0;
console.log(`locator scan: ${locators.length-locatorMisses.length}/${locators.length} pass${locators.length===364?'':' (expected 364)'}`);
if(!locatorPass){
 for(const locator of locatorMisses)
  console.log(`  locator miss: ${locator.owner} · ${locator.file} p.${locator.page} · ${locator.snippet}`);
 failed++;
}

ok('amended pathway regime prose matches current structured density values',
 [RM8,RM8A].every(pack=>{
  const byId=Object.fromEntries(pack.pathways.map(pathway=>[pathway.id,pathway]));
  return byId.townhouse.regime==='Direct maximum FSR 1.20 · 11.5 m/3 st · rear 10.1 m/3 st'&&
   byId.mixed.regime==='Direct maximum FSR 1.20 · §3.1 envelope'&&
   byId.rowhouse.regime==='FSR 1.20 · 10.7 m/3 st (3rd partial ≤50%)'&&
   byId.triplex.regime==='Direct maximum FSR 0.90 when area <445 m² or frontage <12.8 m; otherwise 0.75 · 10.7 m/3 st'&&
   byId['two-principal'].regime==='FSR 0.85 (≤0.25 to rear) · front 10.7 m/3 st · rear 7.7 m/2 st'&&
   byId['two-principal-sdh-front'].regime==='FSR 0.85 (≤0.25 to rear) · front 9.5 m/2 st · rear 7.7 m/2 st'&&
   byId.seniors.regime==='Direct maximum FSR 1.20 at frontage ≥12.8 m; 0.90 below · 9.5 m/2 st';
 }));
ok('rulepacks contain no obsolete share, Schedule F, or 0.75-to-higher-FSR route prose',
 [RM8,RM8A].every(pack=>collectStrings(pack).every(value=>
  !/(?:amenity|affordable-housing)[ -]share|amenity\s*(?:→|->)|Schedule F|(?:FSR\s*)?0\.75[\s\S]{0,80}(?:→|->|\bto\b)[\s\S]{0,20}(?:0\.85|0\.90|1\.20)/i.test(value))));
ok('external pathways no longer claim page-0 RM locators',
 RM8.pathways.filter(p=>['srp','toa','social','cd1','text'].includes(p.id)).every(p=>p.source_locator===null&&p.locator_status));
const allowed=new Set(['measured','declared','interpretive','discretionary','delegated','contextual','uncompiled']);
ok('working table uses only aligned kinds',TABLE.rows.every(row=>allowed.has(row.kind)));
ok('working table is one row per numbered clause',new Set(TABLE.rows.map(row=>row.clause)).size===TABLE.rows.length);
ok('every changed table row has current and amendment locators',
 TABLE.rows.filter(row=>row.changed_by).every(row=>row.source_locator&&row.amendment_locator));

C.setDistrict(null);
const ur=C.unitRange(374.2,10.06);
ok('R1-1 shared-core default remains unchanged',ur.strata&&ur.strata[0]===3&&ur.strata[1]===4,JSON.stringify(ur));

console.log(failed?`RM rule test: ${failed} FAILURES`:'RM rule test: all pass');
process.exit(failed?1:0);
