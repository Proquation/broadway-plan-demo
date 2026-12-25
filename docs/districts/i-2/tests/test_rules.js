// I-2 regression fixtures: reviewed ledger, selectors, industrial massing, and advisories.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {CORE:C,DATA:D}=require('../model/core.js');

let failed=0;
function A(name,fn){
  try{fn();console.log('PASS | '+name);}
  catch(error){failed+=1;console.log('FAIL | '+name+' | '+error.message);}
}
const clone=value=>JSON.parse(JSON.stringify(value));
const scenario=id=>D.rulepack.scenarios.find(item=>item.id===id);
const approx=(actual,expected,label)=>assert.ok(Math.abs(actual-expected)<1e-8,`${label}: ${actual} != ${expected}`);

function assertLedgerScenario(id){
  const fixture=scenario(id),actual=C.evaluateLedger(fixture.ledger_id,clone(fixture.proposal)),expected=fixture.expected;
  assert.equal(actual.status,expected.status);
  if(expected.total_fsr!==undefined)approx(actual.total_fsr,expected.total_fsr,'total FSR');
  for(const [key,value] of Object.entries(expected.bucket_fsr||{}))approx(actual.bucket_fsr[key],value,key);
  for(const [key,value] of Object.entries(expected.view_fsr||{}))approx(actual.view_fsr[key],value,key);
  for(const [key,value] of Object.entries(expected.view_floor_area_m2||{}))approx(actual.view_area[key],value,key);
  for(const [key,value] of Object.entries(expected.view_limit_m2||{}))approx(actual.view_limit[key],value,key+' limit');
  if(expected.failing_rules)assert.deepEqual(actual.failing_rules,expected.failing_rules);
  assert.equal(actual.rows.length,1+D.rulepack.allocation_ledgers.ledgers[fixture.ledger_id].primary_buckets.length+(D.rulepack.allocation_ledgers.ledgers[fixture.ledger_id].subcaps||[]).length+(D.rulepack.allocation_ledgers.ledgers[fixture.ledger_id].conditional_relationships||[]).length,'every ledger group/constraint row must report');
}

for(const [id,label] of [
  ['industrial-full','ledger demo 1 · industrial full allocation'],
  ['office-heavy-combined-cap','ledger demo 2 · office greater-of cap'],
  ['subarea-a-accessory-retail','ledger demo 3 · sub-area A accessory retail'],
  ['vehicle-overlap','ledger demo 4 · Vehicle Dealer non-additive overlap'],
  ['reviewer-proposal-a','reviewer adversarial A · split lounge fail'],
  ['reviewer-proposal-b','reviewer adversarial B · cross-bucket qualifying pass'],
])A(label,()=>assertLedgerScenario(id));

A('height-band threshold pair activates middle front and side setbacks only above the IR threshold',()=>{
  const parcel=clone(D.parcels['large-plate-b']),threshold=C.regimeRule('s32','s32-height-base').value,delta=0.01;
  const at=C.buildMassing(parcel,{floor_heights_m:[threshold],plate_width_m:40,plate_depth_m:40});
  const above=C.buildMassing(parcel,{floor_heights_m:[threshold+delta],plate_width_m:40,plate_depth_m:40});
  assert.deepEqual(at.slices.map(item=>item.id),['base']);
  assert.deepEqual(above.slices.map(item=>item.id),['base','middle']);
  assert.ok(at.rows.filter(item=>item.name.startsWith('Middle-band')).every(item=>item.status==='na'));
  assert.ok(above.rows.filter(item=>item.name.startsWith('Middle-band')).every(item=>item.status==='pass'));
});

A('large-plate width/depth cap pair passes at both IR caps and fails immediately above each',()=>{
  const parcel=clone(D.parcels['large-plate-b']),width=C.regimeRule('s32','s32-building-width').value,depth=C.regimeRule('s32','s32-building-depth').value,delta=0.01;
  const at=C.buildMassing(parcel,{floor_heights_m:[10],plate_width_m:width,plate_depth_m:depth});
  const above=C.buildMassing(parcel,{floor_heights_m:[10],plate_width_m:width+delta,plate_depth_m:depth+delta});
  const status=(result,name)=>result.rows.find(item=>item.name===name).status;
  assert.equal(status(at,'Maximum building width'),'pass');
  assert.equal(status(at,'Maximum building depth'),'pass');
  assert.equal(status(above,'Maximum building width'),'fail');
  assert.equal(status(above,'Maximum building depth'),'fail');
});

A('unknown sub-area returns Data needed and renders a flagged conservative regime',()=>{
  const parcel=clone(D.parcels['large-plate-b']);parcel.context.subarea='unknown';
  const route=C.routeRegime(parcel.context),massing=C.buildMassing(parcel,{floor_heights_m:[10],plate_width_m:40,plate_depth_m:40});
  assert.equal(route.status,'data-needed');
  assert.equal(massing.status,'data-needed');
  assert.equal(massing.conservative_branch,true);
  assert.equal(massing.regime,C.conservativeRegime());
  assert.ok(massing.context_flags.some(item=>item.includes('Conservative context branch')));
});

A('paired Public Utility selector falls back from failed outright condition to its conditional row',()=>{
  const context=clone(D.parcels['typical-industrial'].context),threshold=C.rule('public-utility-outright-distance').value;
  context.distance_to_any_r_district_m=threshold-0.01;
  context.conditional_operational_rules_compliant=true;
  const result=C.resolveUsePathway('public-utility-outright',context);
  assert.equal(result.status,'conditional');
  assert.equal(result.channel,'conditional');
  assert.equal(result.selected_pathway_id,'public-utility-conditional');
});

A('section 2.2.12(a) independently listed Outright exception bypasses the accessory-share failure',()=>{
  const fixture=scenario('accessory-use-independent-outright-exception');
  const selected=C.evaluateChannelSelector(fixture.selector_ref,clone(fixture.context));
  assert.equal(selected.predicate,true);
  assert.equal(selected.status,'outright');
  assert.equal(selected.pathway_id,'accessory-uses-outright');
});

A('unknown independent-listing fact remains Data needed even when the accessory-share result passes',()=>{
  const fixture=scenario('accessory-use-independent-listing-unknown');
  const selected=C.evaluateChannelSelector(fixture.selector_ref,clone(fixture.context));
  assert.equal(selected.predicate,'unknown');
  assert.equal(selected.status,'Data needed');
  assert.equal(selected.pathway_id,null);
});

A('discretionary 4.00 density scenario is advisory, never PASS, when every numeric prerequisite is satisfied',()=>{
  const proposal={site_area_m2:1000,context:{subarea:'B'},components:[
    {use_pathway_id:'creative-products-manufacturing-subarea-b',floor_area_m2:3000},
    {use_pathway_id:'bakery-products-manufacturing',floor_area_m2:1000},
  ]};
  const result=C.evaluateDensityScenarios(proposal,proposal.context);
  assert.equal(result.base.status,'fail');
  assert.equal(result.discretionary.numerical_status,'satisfied');
  assert.equal(result.discretionary.status,'advisory');
  assert.notEqual(result.discretionary.status,'pass');
  assert.ok(result.discretionary.rows.every(item=>item.status==='pass'),'numeric rows may pass only inside the advisory object');
});

A('use matrix preserves all reviewed rows, categories, source channels, and one-time channel bundles',()=>{
  const result=C.evaluateUseMatrix(clone(D.parcels['typical-industrial'].context));
  assert.equal(result.counts.rows,114);
  assert.equal(result.counts.categories,13);
  assert.deepEqual(Object.keys(result.bundles).sort(),['conditional','outright']);
  assert.equal(result.rows.filter(item=>item.requested.channel==='outright').length,52);
  assert.equal(result.rows.filter(item=>item.requested.channel==='conditional').length,62);
});

A('section 5.1 always renders in the advisory register',()=>{
  const parcel=clone(D.parcels['typical-industrial']),scenarioInput=clone(D.massing_scenarios[0]);
  parcel.context.in_still_creek_flood_plain_schedule_map_2=true;
  const massing=C.buildMassing(parcel,{...scenarioInput,...parcel.proposal.massing}),relax=C.evaluateRelaxation(parcel.context,massing);
  assert.equal(relax.status,'advisory');
  assert.equal(relax.verdict_type,'advisory-only');
  assert.equal(relax.eligibility_status,'eligible-for-advisory-review');
});

A('engine source contains no I-2 zoning threshold literals',()=>{
  const source=fs.readFileSync(path.join(__dirname,'../model/core.source.js'),'utf8');
  const forbidden=['18.3','1.5','0.9','3.1','6.1','4.0','30.5','0.6','3.7','7.6','10.7','12.2','61.0','36.5','1.2','3.5','235','33.3','1000','500','200','300','80','24.4','4.6','7.3'];
  const found=forbidden.filter(value=>new RegExp('(^|[^0-9.])'+value.replace('.','\\.')+'([^0-9.]|$)').test(source));
  assert.deepEqual(found,[],'hard-coded zoning literals: '+found.join(', '));
});

console.log(failed?'failed: '+failed:'done');
if(failed)process.exitCode=1;
