// Contract: I-2 UI calls exported core methods and exposes reviewed context inputs.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {CORE:C,DATA:D}=require('../model/core.js');

const html=fs.readFileSync(path.join(__dirname,'../I-2_Workbench_v1.html'),'utf8');
assert.ok(html.includes('<title>I-2 Integrated Workbench v1</title>'));
for(const id of ['context','proposal','list','ledger','checks','advisories','omissions'])assert.ok(html.includes(`id="${id}"`),id+' panel missing');
for(const text of ['Data needed','N/A','ADVISORY','Binding row','FLOOR-AREA LEDGER','REVIEWED RULEPACK'])assert.ok(html.toUpperCase().includes(text.toUpperCase()),text+' product register missing');
assert.ok(html.includes('Conservative context branch'),'conservative geometry label missing');
assert.ok(!/[\u4e00-\u9fff]/.test(html),'CJK found in workbench');

const coreEnd=html.indexOf('</script>',html.indexOf('<script id="core">'));
const main=html.slice(coreEnd);
const used=[...new Set([...main.matchAll(/\bC\.(\w+)/g)].map(match=>match[1]))];
const missing=used.filter(name=>!(name in C));
const handlers=[...new Set([...html.matchAll(/on(?:click|change|input)="(\w+)\(/g)].map(match=>match[1]))];
const handlerMissing=handlers.filter(name=>!new RegExp('window\\.'+name+'\\s*=|function '+name+'\\(').test(main));
assert.deepEqual(missing,[],'missing core exports: '+missing.join(', '));
assert.deepEqual(handlerMissing,[],'missing handlers: '+handlerMissing.join(', '));

const required=new Set(D.rulepack.regime_routing.required_context||[]);
for(const regime of Object.values(D.rulepack.regimes))for(const item of regime.form_rules||[])for(const fact of item.context_bundle||[])required.add(fact);
for(const item of D.rulepack.use_specific_rules)for(const fact of item.context_bundle||[])required.add(fact);
for(const item of D.rulepack.global_rules)for(const fact of item.context_bundle||[])required.add(fact);
for(const item of D.rulepack.approval_channel_selectors.selectors){for(const fact of item.required_context||[])required.add(fact);for(const condition of item.conditional_required_context||[])for(const fact of condition.required||[])required.add(fact);}
for(const item of D.rulepack.relaxations)for(const fact of item.trigger.required_context||[])required.add(fact);
const fields=new Set([
  ...D.context_ui.context_groups.flatMap(group=>group.fields.map(field=>field.fact)),
  ...D.context_ui.proposal_groups.flatMap(group=>group.fields.map(field=>field.fact)),
  ...D.context_ui.edge_fields.map(field=>field.fact),
  ...Object.keys(D.context_ui.aliases),
]);
assert.deepEqual([...required].filter(fact=>!fields.has(fact)),[],'context/proposal controls do not cover the IR');

assert.equal(D.rulepack.pathways.length,114);
assert.equal(new Set(D.rulepack.pathways.map(item=>item.cat)).size,13);
assert.equal(D.rulepack.allocation_ledgers.ledgers['s32-base'].discretionary_overlay.verdict_type,'advisory-only');
assert.equal(D.rulepack.relaxations[0].verdict_type,'advisory-only');

const inline=[...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(match=>match[1]);
for(const script of inline)new Function(script);

console.log('contract ok · C.* used:',used.length,'· handlers:',handlers.length,'· contextual facts:',required.size,'· pathways: 114 · categories: 13');
