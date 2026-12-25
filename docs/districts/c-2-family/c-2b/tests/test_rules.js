// C-2B regression fixtures: reviewed thresholds, context metamorphics and regime isolation.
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
const pathway=id=>D.rulepack.pathways.find(item=>item.id===id);
const scenario=id=>clone(D.scenarios.find(item=>item.id===id));
function run(parcel,pw,scen){
  const b=C.buildC2B(parcel,scen,pw.form,pw);
  assert.equal(b.err,undefined,b.err);
  b.rows=C.checksC2B(parcel,pw,b,pw.form);
  return b;
}
const r31=pathway('mixed-use-residential-building-r31-rental-tenure');
const r32=pathway('mixed-use-residential-building-r32');
const densityCorner=C.rule('r31-density-corner').effect;
const densityBase=C.rule('r31-density-base').effect;
const heightBranches=C.rule('r31-principal-height').effect.branches;
const rearBase=C.rule('r31-rear-yard-by-use-and-height').effect.branches.find(x=>x.when.height_m_lt);
const rearOverride=C.rule('r31-low-nondwelling-rear-r-sideyard-context').effect.branches.find(x=>x.min_rear_yard_and_setback_m);

A('3.1.1.2 qualifying corner resolves the reviewed corner FSR cap at both thresholds',()=>{
  const p=clone(D.parcels['qualifying-corner']);
  p.attrs.frontage=densityCorner.when.front_property_line_facing_street_m_min;
  p.attrs.area=densityCorner.when.site_area_m2_min;
  const b=run(p,r31,scenario('r31-six-high'));
  assert.equal(b.density.cap,densityCorner.max_fsr);
  assert.equal(b.density.clause,C.rule('r31-density-corner').clause);
});

A('frontage immediately below the corner threshold resolves the base FSR cap',()=>{
  const p=clone(D.parcels['qualifying-corner']);
  p.attrs.frontage=densityCorner.when.front_property_line_facing_street_m_min-0.01;
  p.attrs.area=densityCorner.when.site_area_m2_min;
  const b=run(p,r31,scenario('r31-six-high'));
  assert.equal(b.density.cap,densityBase.max_fsr);
});

A('site area immediately below the corner threshold resolves the base FSR cap',()=>{
  const p=clone(D.parcels['qualifying-corner']);
  p.attrs.frontage=densityCorner.when.front_property_line_facing_street_m_min;
  p.attrs.area=densityCorner.when.site_area_m2_min-0.1;
  const b=run(p,r31,scenario('r31-six-high'));
  assert.equal(b.density.cap,densityBase.max_fsr);
});

A('3.1.2.2 height branch selects the higher cap at the floor-to-floor threshold',()=>{
  const threshold=heightBranches[0].when.first_storey_street_facing_non_dwelling_floor_to_floor_m_gte;
  const s=scenario('r31-six-high');s.groundH=threshold;
  const b=run(clone(D.parcels['typical-midblock']),r31,s);
  assert.equal(b.height.cap,heightBranches[0].max_height_m);
  assert.equal(b.height.storeys,heightBranches[0].max_storeys);
});

A('3.1.2.2 height branch selects the lower cap immediately below the threshold',()=>{
  const threshold=heightBranches[0].when.first_storey_street_facing_non_dwelling_floor_to_floor_m_gte;
  const s=scenario('r31-six-high');s.groundH=threshold-0.01;
  const b=run(clone(D.parcels['typical-midblock']),r31,s);
  assert.equal(b.height.cap,heightBranches[1].max_height_m);
  assert.equal(b.height.storeys,heightBranches[1].max_storeys);
});

A('rear R-side-yard/no-lane toggle changes only the low rear branch and ground rear massing',()=>{
  const withLane=clone(D.parcels['rear-r-no-lane']);
  withLane.context.edges.rear.lane_intervenes=true;
  const withoutLane=clone(withLane);withoutLane.context.edges.rear.lane_intervenes=false;
  const a=run(withLane,r31,scenario('r31-six-high'));
  const b=run(withoutLane,r31,scenario('r31-six-high'));
  assert.equal(a.rearBands[0].setback,rearBase.min_rear_yard_and_setback_m);
  assert.equal(b.rearBands[0].setback,rearOverride.min_rear_yard_and_setback_m);
  assert.notEqual(a.tops[0].y1,b.tops[0].y1);
  const upperGeometry=x=>x.tops.slice(1).map(s=>[s.x0,s.x1,s.y0,s.y1,s.top]);
  assert.deepEqual(upperGeometry(a),upperGeometry(b));
  const verdicts=x=>x.rows.filter(row=>!row.name.startsWith('Rear yard')).map(row=>[row.clause,row.name,row.status,row.branch]);
  assert.deepEqual(verdicts(a),verdicts(b));
});

A('3.2.2.6 generally east-west orientation activates and clips the north-edge envelope',()=>{
  const eastWest=clone(D.parcels['typical-midblock']);
  eastWest.context.fronting_street_orientation='generally-east-west';
  eastWest.context.north_property_line_edge='rear';
  const northSouth=clone(eastWest);northSouth.context.fronting_street_orientation='generally-north-south';
  const active=run(eastWest,r32,scenario('r32-mixed-three'));
  const inactive=run(northSouth,r32,scenario('r32-mixed-three'));
  assert.equal(active.northEnvelope.apply,true);
  assert.equal(inactive.northEnvelope.apply,false);
  assert.ok(active.rearBands.at(-1).setback>inactive.rearBands.at(-1).setback);
  assert.equal(active.density.cap,inactive.density.cap);
});

A('3.2.1.1 routes office, dwelling and all-other pathways to separate IR caps',()=>{
  const cases=[
    ['office-uses','r32-office-one','office'],
    ['multiple-conversion-dwelling-pre-1956','r32-dwelling-two','dwelling'],
    ['retail-store','r32-other-two','all-other'],
  ];
  const branches=C.rule('r32-density-by-use').effect.branches;
  for(const [pathId,scenarioId,useClass] of cases){
    const pw=pathway(pathId),b=run(clone(D.parcels['typical-midblock']),pw,scenario(scenarioId));
    assert.equal(b.density.cap,branches.find(item=>item.when.use_class===useClass).max_fsr);
  }
});

A('unresolved rear context returns Data needed and renders the larger conservative setback',()=>{
  const p=clone(D.parcels['rear-r-no-lane']);
  p.context.edges.rear.adjacent_site_yard_type='unknown';
  const b=run(p,r31,scenario('r31-six-high'));
  const row=b.rows.find(x=>x.name.startsWith('Rear yard')&&x.status==='data-needed');
  assert.ok(row,'expected a Data needed rear row');
  assert.equal(b.rearBands[0].setback,rearOverride.min_rear_yard_and_setback_m);
  assert.ok(b.contextFlags.some(text=>text.includes('undeclared')));
});

A('unknown side context returns Data needed and keeps the largest named side-yard branch',()=>{
  const p=clone(D.parcels['typical-midblock']);
  p.context.edges.left={district_family:'unknown',adjoins_r_district:'unknown',lane_intervenes:'unknown',adjacent_site_yard_type:'unknown'};
  const b=run(p,r31,scenario('r31-six-high'));
  const row=b.rows.find(x=>x.name==='Left side yard');
  assert.equal(row.status,'data-needed');
  assert.ok(b.tops.every(storey=>storey.x0>0));
});

A('regime swap isolates section 3.1 and section 3.2 clause rows',()=>{
  const p31=clone(D.parcels['typical-midblock']);
  const p32=clone(p31);p32.context.all_units_secured_residential_rental_tenure=false;
  const b31=run(p31,r31,scenario('r31-six-high'));
  const b32=run(p32,r32,scenario('r32-mixed-three'));
  assert.equal(b31.rows.some(row=>String(row.clause).startsWith('3.2')),false);
  assert.equal(b32.rows.some(row=>String(row.clause).startsWith('3.1')),false);
});

A('an edited section 3.1 stack above the storey cap fails measured height/storey checks',()=>{
  const s=scenario('r31-six-high');s.resFloors+=2;
  const b=run(clone(D.parcels['typical-midblock']),r31,s);
  assert.ok(b.rows.some(row=>row.name==='Maximum storeys'&&row.status==='fail'));
  assert.ok(b.rows.some(row=>row.name==='Maximum building height'&&row.status==='fail'));
});

A('discretionary clauses stay out of PASS/FAIL rows and remain in the advisory source',()=>{
  const b31=run(clone(D.parcels['typical-midblock']),r31,scenario('r31-six-high'));
  const b32=run(clone(D.parcels['typical-midblock']),r32,scenario('r32-mixed-three'));
  const advisoryClauses=['3.1.1.3','3.1.2.14','3.2.2.7','5.1'];
  assert.equal([...b31.rows,...b32.rows].some(row=>advisoryClauses.includes(row.clause)),false);
  for(const clause of advisoryClauses)assert.ok(D.rulepack.uncompiled.some(item=>item.clause===clause));
});

A('every contextual rule fact has an exposed context-panel binding or alias',()=>{
  const required=new Set([
    ...D.rulepack.regimes.r31.rules,
    ...D.rulepack.regimes.r32.rules,
    ...D.rulepack.use_rules,
  ].filter(item=>item.kind==='contextual').flatMap(item=>item.context_bundle.required_facts));
  const exposed=new Set(D.context_ui.groups.flatMap(group=>group.fields.map(field=>field.fact)));
  for(const field of D.context_ui.edge_fields)exposed.add(field.fact);
  for(const alias of Object.keys(D.context_ui.aliases))exposed.add(alias);
  assert.deepEqual([...required].filter(fact=>!exposed.has(fact)),[]);
});

A('engine source contains no C-2B zoning threshold literals',()=>{
  const source=fs.readFileSync(path.join(__dirname,'../model/core.source.js'),'utf8');
  const forbidden=['3.50','3.70','45.7','1672','22.0','19.8','6.1','4.6','15.3','135','1.20','1.50','3.00','10.7','7.3','120'];
  const found=forbidden.filter(value=>new RegExp('(^|[^0-9.])'+value.replace('.','\\.')+'([^0-9.]|$)').test(source));
  assert.deepEqual(found,[],'hard-coded zoning literals: '+found.join(', '));
});

console.log(failed?'failed: '+failed:'done');
if(failed)process.exitCode=1;
