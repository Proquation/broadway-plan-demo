/* RM Family v1 UI contract: the generated reviewed IR is standalone, shared-core
   calls resolve, handlers exist, and rule thresholds stay out of application logic. */
const assert=require('node:assert/strict');
const childProcess=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
const {CORE}=require('../../../packages/district-engine/core.js');

const district=path.join(__dirname,'..');
const file=path.join(district,'RM_Family_Workbench_v1.html');
const build=path.join(district,'model/build.py');
/* Honour $PYTHON (check-all.sh exports it) before falling back to python3. On
   Windows the repo venv is .venv/Scripts/python.exe and a bare `python3` resolves
   to the Microsoft Store stub, which exits non-zero without running the builder. */
const PY=process.env.PYTHON||'python3';
const before=fs.readFileSync(file);
childProcess.execFileSync(PY,[build]);
const first=fs.readFileSync(file);
childProcess.execFileSync(PY,[build]);
const second=fs.readFileSync(file);
assert.deepEqual(first,second,'two consecutive builds must be byte-identical');
assert.deepEqual(before,first,'checked-in workbench is stale; run model/build.py');

const html=second.toString('utf8');
assert.ok(html.includes('<title>RM Family Workbench v1 (RM-8 + RM-8A)</title>'),'title/version mismatch');
assert.ok(html.includes('RM FAMILY · RM-8 + RM-8A · ONE ENGINE, TWO RULEPACKS'),'family identity missing');
assert.ok(!/[\u4e00-\u9fff]/.test(html),'CJK found in product surface');

const scripts=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
const embedded=scripts.find(match=>/\bid=["']rulepacks["']/.test(match[1]));
assert.ok(embedded,'generated rulepacks script is missing');
assert.ok(/\btype=["']application\/json["']/.test(embedded[1]),'rulepacks script must be application/json');
const bundle=JSON.parse(embedded[2]);
assert.deepEqual(Object.keys(bundle.rulepacks),['RM-8','RM-8A']);
assert.equal(bundle.rulepacks['RM-8'].district,'RM-8');
assert.equal(bundle.rulepacks['RM-8A'].district,'RM-8A');
assert.equal(bundle.source_meta.independent_review.post_fix_status,'card-b-complete-merge');
assert.ok(Array.isArray(bundle.working_table.rows)&&bundle.working_table.rows.length,'working table missing');
assert.equal(bundle.provenance.generated_by,'model/build.py');
assert.equal(bundle.provenance.generated_date,bundle.source_meta.independent_review.reviewed);
assert.equal(bundle.provenance.date_basis,'reviewed source snapshot (deterministic)');
assert.deepEqual(bundle.provenance.source_files,[
  'model/district-rm-8.json','model/district-rm-8a.json',
  'reference/source.meta.json','reference/working_table.json'
]);

const inline=scripts
  .filter(match=>!/\bsrc\s*=/.test(match[1])&&!/\btype=["']application\/json["']/.test(match[1]))
  .map(match=>match[2]);
assert.equal(inline.length,1,'expected one inline application script');
for(const script of inline)new Function(script);
const main=inline.join('\n');
const used=[...new Set([...main.matchAll(/\bC\.([A-Za-z_$][\w$]*)/g)].map(m=>m[1]))];
const missing=used.filter(name=>!(name in CORE));
assert.deepEqual(missing,[],'application references missing shared-core exports');

const handlers=[...new Set([...html.matchAll(/on(?:click|change)="(\w+)\(/g)].map(m=>m[1]))];
const defined=new Set([...main.matchAll(/(?:window\.(\w+)\s*=|function\s+(\w+)\s*\()/g)]
  .flatMap(m=>[m[1],m[2]].filter(Boolean)));
assert.deepEqual(handlers.filter(handler=>!defined.has(handler)),[],'inline handler is not globally defined');

assert.ok(!/\bfetch\s*\(/.test(main),'application must not fetch model/reference JSON at runtime');
assert.ok(!/loadJson|model\/district-rm-|reference\/(?:source\.meta|working_table)\.json/.test(main),
  'runtime model/reference loader remains in application logic');
for(const literal of ['0.75','0.90','1.20','10.7','11.5','17.1','83','112','303','445','623'])
  assert.ok(!new RegExp(`(^|[^0-9.])${literal.replace('.','\\.')}([^0-9.]|$)`).test(main),
    `possible rule threshold literal in application script: ${literal}`);

for(const token of ['PASS','FAIL','Data needed','ADVISORY','N/A'])
  assert.ok(html.includes(token),`verdict register missing: ${token}`);
for(const phrase of ['Card B complete','card-b-complete-merge','Uncompiled and omitted scope',
  'Massing only','source-footer','Sibling comparison'])
  assert.ok(html.includes(phrase),`required workbench surface missing: ${phrase}`);

console.log(`RM UI contract ok · embedded 2 rulepacks + metadata/table · ${used.length} shared-core calls · ${handlers.length} handlers · deterministic rebuild`);
