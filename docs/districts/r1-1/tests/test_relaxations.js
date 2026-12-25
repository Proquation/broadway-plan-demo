/* Site-minimum relaxation and grandfathered narrow-lot route regressions. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {CORE:C,DATA:D}=require('../../../packages/district-engine/core.js');

const pathway=id=>D.pathways.find(p=>p.id===id);
const rule=clause=>D.rules.find(r=>r.clause===clause);
const relaxRef={
 clause:'3.2.2.9',
 label:'Director may reduce minimum site area/frontage (liveability)',
 register:'relaxation'
};

// The evaluator learns the channel from predicate IR, not a district or clause name.
const genericRef={clause:'x.9',label:'Generic measured-gate relaxation',register:'relaxation'};
C.setDistrict({attr_label:{width:'Width'}});
let ev=C.evalPathway({channel:'conditional',preds:[
 {attr:'width',op:'>=',value:10,clause:'x.1',relaxRef:genericRef}
]},{width:8});
assert.equal(ev.status,'fail');
assert.deepEqual(ev.relaxAvailable,[genericRef]);
assert.deepEqual(ev.fails[0].relaxRef,genericRef);
ev=C.evalPathway({channel:'conditional',preds:[
 {attr:'width',op:'>=',value:10,clause:'x.1',relaxRef:genericRef},
 {attr:'recorded',op:'==',value:true,clause:'x.2'}
]},{width:8,recorded:false});
assert.equal(ev.status,'fail');
assert.deepEqual(ev.relaxAvailable,[],'a non-relaxable failure must suppress the advisory channel');
C.setDistrict(D);

// Clause text, scope and provenance are locked to the June 2026 printed schedule.
assert.equal(rule('3.2.2.9').source_locator.page,13);
assert.equal(rule('3.2.2.9').source_locator.snippet,
 'The Director of Planning may reduce the minimum site area and minimum site frontage for a building containing a dwelling use if the Director of Planning is satisfied with the liveability of the dwelling units.');
assert.deepEqual(rule('3.2.2.9').does_not_apply_to,
 ['section 3.1 multiple-dwelling unit-ladder minima']);
assert.equal(rule('3.2.2.12').source_locator.page,13);
assert.equal(rule('3.2.2.12').source_locator.snippet,
 'For sites less than 7.3 m in width, the minimum side yard width will be reduced to permit the construction of a single detached house on an existing lot that was on record in the Land Title Office as of June 24, 2014, if the use was previously approved under issued development or building permits.');

// 3427-Ash-style dimensions: the measured area gate fails, with §3.2.2.9 separate.
const ash={...D.parcels.ash3427.attrs};
assert.equal(C.R(C.area(D.parcels.ash3427.pts),1),ash.area);
const siteMinPaths=D.regimes.r32.siteMin.paths.filter(id=>id!=='sdh-existing-narrow-lot');
assert.deepEqual(siteMinPaths,
 ['sdh','sdh-suite','duplex','duplex-suite','duplex-lock','sdh-lane','sdh-suite-lane','care-a']);
const ashRows=siteMinPaths.map(id=>({id,ev:C.evalPathway(pathway(id),ash)}));
for(const row of ashRows){
 assert.equal(row.ev.status,'fail',`${row.id}: measured verdict must remain fail`);
 assert.deepEqual(row.ev.relaxAvailable,[relaxRef],`${row.id}: relaxation register missing`);
 assert.deepEqual(row.ev.fails.map(f=>[f.attr,f.value,f.req]),[['area',254.4,'>= 306']]);
 assert.deepEqual(row.ev.fails[0].relaxRef,relaxRef);
}

// The §3.1 ladder is outside §3.2.2.9 and names the actual binding values.
const multiplex=C.evalPathway(pathway('mplx'),{
 ...ash,has_rear_lane:true,in_flood_plain:false,lot_pre_oct2023_or_subdiv:true
});
assert.equal(multiplex.status,'fail');
assert.deepEqual(multiplex.relaxAvailable,[]);
assert.equal(multiplex.detail,
 'No unit count satisfies the ladder: site area 254.4 < 306 (§3.1.2.1-3).');
assert.deepEqual(multiplex.fails.map(f=>[f.attr,f.value,f.req]),[['area',254.4,'>= 306']]);

// Other §3.2 uses are not named by §§3.2.2.1-2 and must not inherit those gates.
assert.equal(C.evalPathway(pathway('mixed'),ash).status,'conditional');

// The narrow-lot route keeps the 7.3 m frontage FAIL, then exposes §3.2.2.9;
// all separate §3.2.2.12 grandfather facts pass in this fixture.
const narrowAttrs={
 area:350,
 frontage:6.5,
 lot_on_record_2014_06_24:true,
 sdh_use_previously_approved_under_issued_permit:true
};
const narrow=C.evalPathway(pathway('sdh-existing-narrow-lot'),narrowAttrs);
assert.equal(narrow.status,'fail');
assert.deepEqual(narrow.fails.map(f=>f.clause),['3.2.2.2']);
assert.deepEqual(narrow.relaxAvailable,[relaxRef]);
const notGrandfathered=C.evalPathway(pathway('sdh-existing-narrow-lot'),{
 ...narrowAttrs,lot_on_record_2014_06_24:false
});
assert.ok(notGrandfathered.fails.some(f=>f.clause==='3.2.2.12'));
assert.deepEqual(notGrandfathered.relaxAvailable,[]);

const html=fs.readFileSync(path.join(__dirname,'../R1-1_Workbench_v1.html'),'utf8');
assert.ok(html.includes('Requires relaxation §${ref.clause}'));
assert.ok(html.includes('Advisory register'));

console.log('compiled clauses: §3.2.2.9 "'+rule('3.2.2.9').source_locator.snippet+'"');
console.log('compiled clauses: §3.2.2.12 "'+rule('3.2.2.12').source_locator.snippet+'"');
console.log('3427-Ash-style fixture · area 254.4 m² · frontage 12.31 m');
for(const row of ashRows)
 console.log(`${row.id}: status=${row.ev.status} · requires relaxation §${row.ev.relaxAvailable[0].clause} · ${row.ev.relaxAvailable[0].label}`);
console.log(`mplx: status=${multiplex.status} · ${multiplex.detail}`);
console.log(`sdh-existing-narrow-lot: status=${narrow.status} · route §3.2.2.12 facts pass · requires relaxation §${narrow.relaxAvailable[0].clause}`);
console.log('relaxation fixtures ok');
