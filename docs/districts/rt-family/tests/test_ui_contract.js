/* RT Family v1 UI contract: the generated reviewed IR is standalone and all
   regulatory thresholds flow from that embedded bundle, not application logic. */
const assert=require('node:assert/strict');
const childProcess=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');

const district=path.join(__dirname,'..');
const file=path.join(district,'RT_Family_Workbench_v1.html');
const build=path.join(district,'model/build.py');
const before=fs.readFileSync(file);
childProcess.execFileSync('python3',[build]);
const first=fs.readFileSync(file);
childProcess.execFileSync('python3',[build]);
const second=fs.readFileSync(file);
assert.deepEqual(first,second,'two consecutive builds must be byte-identical');
assert.deepEqual(before,first,'checked-in workbench is stale; run model/build.py');

const html=second.toString('utf8');
assert.ok(html.includes('<title>RT Family Workbench v1 (RT-7 + RT-9)</title>'),'title/version mismatch');
assert.ok(html.includes('RT FAMILY · CANONICAL IR CONSUMER · JUNE 2026'),'family identity missing');
assert.ok(!/[\u4e00-\u9fff]/.test(html),'CJK found in product surface');

const scripts=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
const embedded=scripts.find(match=>/\bid=["']rulepacks["']/.test(match[1]));
assert.ok(embedded,'generated rulepacks script is missing');
assert.ok(/\btype=["']application\/json["']/.test(embedded[1]),'rulepacks script must be application/json');
const bundle=JSON.parse(embedded[2]);
assert.deepEqual(Object.keys(bundle.rulepacks),['RT-7','RT-9']);
assert.deepEqual(Object.keys(bundle.source_meta),['RT-7','RT-9']);
assert.deepEqual(Object.keys(bundle.working_tables),['RT-7','RT-9']);
for(const districtName of ['RT-7','RT-9']){
  assert.equal(bundle.rulepacks[districtName].district,districtName);
  assert.equal(bundle.source_meta[districtName].independent_review,'card-b-complete-merge');
  assert.ok(Array.isArray(bundle.working_tables[districtName].rows)&&bundle.working_tables[districtName].rows.length,
    `${districtName} working table missing`);
}
assert.equal(bundle.provenance.generated_by,'model/build.py');
assert.equal(bundle.provenance.generated_date,
  Object.values(bundle.source_meta).map(meta=>meta.retrieved).sort().at(-1));
assert.equal(bundle.provenance.date_basis,'reviewed source snapshot (deterministic)');
assert.deepEqual(bundle.provenance.source_files,[
  'model/district-rt-7.json','model/district-rt-9.json',
  'reference/source-rt-7.meta.json','reference/source-rt-9.meta.json',
  'reference/working-table-rt-7.json','reference/working-table-rt-9.json'
]);

const inline=scripts
  .filter(match=>!/\bsrc\s*=/.test(match[1])&&!/\btype=["']application\/json["']/.test(match[1]))
  .map(match=>match[2]);
assert.equal(inline.length,1,'expected one inline application script');
for(const script of inline)new Function(script);
const main=inline.join('\n');
assert.ok(!/\bfetch\s*\(/.test(main),'application must not fetch model/reference JSON at runtime');
assert.ok(!/MODEL_URLS|model\/district-rt-|reference\/(?:source-rt-|working-table-rt-)/.test(main),
  'runtime model/reference loader remains in application logic');
for(const literal of ['0.60','0.75','1.00','4.9','8.5','10.7','11.5','15.1','185','280','306','463','557'])
  assert.ok(!new RegExp(`(^|[^0-9.])${literal.replace('.','\\.')}([^0-9.]|$)`).test(main),
    `possible rule threshold literal in application script: ${literal}`);

for(const token of ['PASS','FAIL','DATA NEEDED','N/A'])
  assert.ok(html.includes(token),`verdict register missing: ${token}`);
for(const phrase of ['Card B','card-b-complete-merge','districtSwitch','pathDetail','Evaluate canonical rules'])
  assert.ok(html.includes(phrase),`required workbench surface missing: ${phrase}`);

console.log('RT UI contract ok · embedded 2 rulepacks + 2 metadata records + 2 tables · application script parses · deterministic rebuild');
