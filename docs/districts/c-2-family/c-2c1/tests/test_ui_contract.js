// Contract: the C-2C1 UI only calls exported core methods and declares every inline handler.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {CORE:C,DATA:D}=require('../model/core.js');

const html=fs.readFileSync(path.join(__dirname,'../C-2C1_Workbench_v1.html'),'utf8');
assert.ok(html.includes('<title>C-2C1 Integrated Workbench v1</title>'));
assert.ok(html.includes('id="context"'),'context declaration panel missing');
assert.ok(html.includes('id="advisories"'),'advisory register missing');
assert.ok(html.includes('id="omissions"'),'omissions panel missing');
assert.ok(html.includes('Data needed'),'Data needed product status missing');
assert.ok(html.includes('Conservative context branch'),'conservative massing flag missing');
assert.ok(!/[\u4e00-\u9fff]/.test(html),'CJK found in workbench');

const coreEnd=html.indexOf('</script>',html.indexOf('<script id="core">'));
const main=html.slice(coreEnd);
const used=[...new Set([...main.matchAll(/\bC\.(\w+)/g)].map(match=>match[1]))];
const missing=used.filter(name=>!(name in C));
const handlers=[...new Set([...html.matchAll(/on(?:click|change)="(\w+)\(/g)].map(match=>match[1]))];
const handlerMissing=handlers.filter(name=>!new RegExp('window\\.'+name+'\\s*=|function '+name+'\\(').test(main));
assert.deepEqual(missing,[],'missing core exports: '+missing.join(', '));
assert.deepEqual(handlerMissing,[],'missing handlers: '+handlerMissing.join(', '));

const required=new Set([
  ...D.rulepack.regimes.r31.rules,
  ...D.rulepack.regimes.r32.rules,
  ...D.rulepack.use_rules,
].filter(item=>item.kind==='contextual').flatMap(item=>item.context_bundle.required_facts));
const fields=new Set(D.context_ui.groups.flatMap(group=>group.fields.map(field=>field.fact)));
for(const field of D.context_ui.edge_fields)fields.add(field.fact);
for(const alias of Object.keys(D.context_ui.aliases))fields.add(alias);
assert.deepEqual([...required].filter(fact=>!fields.has(fact)),[],'context controls do not cover the IR');

const advisory=['3.1.1.3','3.1.2.14','3.2.2.7','5.1'];
for(const clause of advisory)assert.ok(D.rulepack.uncompiled.some(item=>item.clause===clause),clause+' advisory missing');

console.log('contract ok · C.* used:',used.length,'· handlers:',handlers.join(','),'· contextual facts:',required.size);
