const CORE=(()=>{
const IR=DATA.rulepack,CFG=DATA.model_config;
const eps=CFG.numeric_epsilon.value,digits=CFG.rounding_digits.value,UNKNOWN=Symbol("unknown");
const unknownValues=new Set(IR.context_contract.predicate_language.unknown_values);
const R=(value,n=digits)=>Math.round(value*10**n)/10**n;
const isUnknown=value=>value===UNKNOWN||value===undefined||unknownValues.has(value)||value==="";
const known=value=>!isUnknown(value);
const bool=value=>value===true||value==="true"?true:value===false||value==="false"?false:value;
const publicValue=value=>value===UNKNOWN?"unknown":value;
const clone=value=>JSON.parse(JSON.stringify(value));
const allRules=[...Object.values(IR.regimes).flatMap(regime=>regime.form_rules||[]),...IR.use_specific_rules,...IR.global_rules,...IR.relaxations];
const rule=id=>allRules.find(item=>item.id===id);
const pathway=id=>IR.pathways.find(item=>item.id===id);
const regimeRule=(regime,id)=>IR.regimes[regime].form_rules.find(item=>item.id===id);
const pretty=id=>id.split("-").map(word=>word?word[0].toUpperCase()+word.slice(1):word).join(" ");

function getPath(root,path,bindings={}){
 let normalized=path;
 for(const [name,value] of Object.entries(bindings))normalized=normalized.replaceAll(`[${name}]`,`.${value}`);
 const parts=normalized.split(".").filter(Boolean);let current=root;
 for(const part of parts){if(current===undefined||current===null||!(part in Object(current)))return UNKNOWN;current=current[part];}
 return isUnknown(current)?UNKNOWN:current;
}
function resolveRef(path){return getPath(IR,path);}
function kleeneAll(values){if(values.includes(false))return false;return values.includes(UNKNOWN)?UNKNOWN:true;}
function kleeneAny(values){if(values.includes(true))return true;return values.includes(UNKNOWN)?UNKNOWN:false;}
function evaluate(predicate,scope={},bindings={}){
 if(!predicate)return true;
 switch(predicate.op){
  case"all":return kleeneAll(predicate.args.map(arg=>evaluate(arg,scope,bindings)));
  case"any":return kleeneAny(predicate.args.map(arg=>evaluate(arg,scope,bindings)));
  case"not":{const value=evaluate(predicate.arg,scope,bindings);return value===UNKNOWN?UNKNOWN:!value;}
  case"known":return isUnknown(getPath(scope,predicate.path,bindings))?UNKNOWN:true;
  case"unknown":return isUnknown(getPath(scope,predicate.path,bindings));
  case"eq":{const value=getPath(scope,predicate.path,bindings);return isUnknown(value)?UNKNOWN:bool(value)===bool(predicate.value);}
  case"in":{const value=getPath(scope,predicate.path,bindings),values=predicate.values_ref?resolveRef(predicate.values_ref):predicate.values;return isUnknown(value)||isUnknown(values)?UNKNOWN:values.includes(value);}
  case"not_in":{const value=evaluate({...predicate,op:"in"},scope,bindings);return value===UNKNOWN?UNKNOWN:!value;}
  case"contains":{const value=getPath(scope,predicate.path,bindings);return isUnknown(value)?UNKNOWN:Array.isArray(value)||typeof value==="string"?value.includes(predicate.value):false;}
  case"gte":{const value=getPath(scope,predicate.path,bindings);return isUnknown(value)?UNKNOWN:Number(value)>=predicate.value;}
  case"lt":{const value=getPath(scope,predicate.path,bindings);return isUnknown(value)?UNKNOWN:Number(value)<predicate.value;}
  case"rule_result_is":{const value=getPath(scope,`context.rule_results.${predicate.rule_ref}`,bindings);return isUnknown(value)||value==="unknown"?UNKNOWN:value===predicate.value;}
  default:throw new Error(`Unsupported predicate operator: ${predicate.op}`);
 }
}
function compare(actual,op,limit){
 if(op==="<=")return actual<=limit+eps;
 if(op===">=")return actual+eps>=limit;
 if(op==="==")return Math.abs(actual-limit)<=eps;
 throw new Error(`Unsupported comparison operator: ${op}`);
}
function evaluateTrigger(trigger,context){
 if(!trigger)return{predicate:true,status:"applicable"};
 const scope={context};
 if(trigger.bind){
  const source=getPath(scope,trigger.bind.from);
  if(isUnknown(source))return{predicate:"unknown",status:trigger.on_unknown?.status||"Data needed"};
  const values=Array.isArray(source)?source:[source],results=values.map(value=>evaluate(trigger.predicate,scope,{[trigger.bind.var]:value}));
  const predicate=kleeneAll(results);
  return{predicate:publicValue(predicate),status:predicate===UNKNOWN?(trigger.on_unknown?.status||"Data needed"):predicate?"applicable":(trigger.on_false?.status||"not-applicable")};
 }
 const predicate=evaluate(trigger.predicate,scope);
 return{predicate:publicValue(predicate),status:predicate===UNKNOWN?(trigger.on_unknown?.status||"Data needed"):predicate?"applicable":(trigger.on_false?.status||"not-applicable")};
}

function routeRegime(context){
 const scope={context};
 for(const route of IR.regime_routing.routes){
  if(route.when.op==="unknown")continue;
  const predicate=evaluate(route.when,scope);
  if(predicate===UNKNOWN)return{status:"data-needed",regime:null,form:null,clause:IR.regime_routing.clause,reason:IR.regime_routing.unknown_result.reason};
  if(predicate===true)return{status:"resolved",regime:route.regime,form:route.form,clause:IR.regime_routing.clause,reason:`Declared sub-area routes to ${IR.regimes[route.regime].label}.`};
 }
 return{status:"data-needed",regime:null,form:null,clause:IR.regime_routing.clause,reason:IR.regime_routing.unknown_result.reason};
}
function evaluatePathwayPredicates(item,context){
 const failed=[],unknown=[];
 for(const predicate of item.preds||[]){
  const value=getPath({context},`context.${predicate.attr}`),target=predicate.value;
  if(isUnknown(value)){unknown.push({predicate,value:"unknown"});continue;}
  const pass=predicate.op==="in"?target.includes(value):predicate.op==="=="?bool(value)===bool(target):false;
  if(!pass)failed.push({predicate,value});
 }
 return{status:failed.length?"ineligible":unknown.length?"data-needed":"eligible",failed,unknown};
}
function evaluateChannelBundles(context){
 const specs={
  conditional:{rule:rule("conditional-operational-declarations"),fact:"conditional_operational_rules_compliant"},
  outright:{rule:rule("outright-operational-declarations"),fact:"outright_operational_rules_compliant"},
 };
 return Object.fromEntries(Object.entries(specs).map(([channel,spec])=>{
  const value=getPath({context},`context.${spec.fact}`),resolved=bool(value);
  return[channel,{channel,clause:spec.rule.clause,rule_id:spec.rule.id,value:publicValue(value),status:isUnknown(value)?"data-needed":resolved?"pass":"fail",handling:spec.rule.handling}];
 }));
}
function selector(id){return IR.approval_channel_selectors.selectors.find(item=>item.id===id);}
function explicitSelectorFor(pathwayId){
 return IR.approval_channel_selectors.selectors.find(item=>item.stage==="explicit-companion-selector"&&(item.on_true.pathway_id===pathwayId||item.on_false.pathway_id===pathwayId));
}
function evaluateChannelSelector(selectorOrId,context){
 const spec=typeof selectorOrId==="string"?selector(selectorOrId):selectorOrId,predicate=evaluate(spec.predicate,{context});
 const outcome=predicate===UNKNOWN?spec.on_unknown:predicate?spec.on_true:spec.on_false;
 return{selector_id:spec.id,clause:spec.clause,predicate:publicValue(predicate),...clone(outcome)};
}
function resolveUsePathway(pathwayId,context,bundles=evaluateChannelBundles(context)){
 const requested=pathway(pathwayId);if(!requested)return{status:"ineligible",reason:`Unknown pathway ${pathwayId}.`};
 const qualifier=evaluatePathwayPredicates(requested,context),explicit=explicitSelectorFor(pathwayId);
 let selected=explicit?evaluateChannelSelector(explicit,context):{status:requested.channel,pathway_id:requested.id,predicate:true,selector_id:null};
 if(selected.status==="outright"){
  const operational=evaluateChannelSelector(selector("outright-operational-selector"),context);
  if(operational.pathway_id_from)operational.pathway_id=selected.pathway_id;
  selected={...operational,prior_selector:explicit?selected:null};
 }
 const selectedPath=selected.pathway_id?pathway(selected.pathway_id):null,channel=selected.status==="outright"||selected.status==="conditional"?selected.status:null;
 const bundle=channel?bundles[channel]:null;
 let status=selected.status==="Data needed"?"data-needed":selected.status;
 if(qualifier.status!=="eligible")status=qualifier.status;
 if(bundle&&bundle.status==="data-needed")status="data-needed";
 if(bundle&&bundle.status==="fail"&&channel==="conditional")status="ineligible";
 return{requested,selected_pathway:selectedPath,selected_pathway_id:selected.pathway_id||null,channel,status,qualifier,bundle,selector:selected};
}
function evaluateUseMatrix(context){
 const bundles=evaluateChannelBundles(context),rows=IR.pathways.map(item=>resolveUsePathway(item.id,context,bundles)),groups={};
 for(const result of rows)(groups[result.requested.cat]=groups[result.requested.cat]||[]).push(result);
 return{rows,groups,bundles,counts:{rows:rows.length,categories:Object.keys(groups).length}};
}

function capLimit(cap,totalArea){
 if(cap.value!==undefined)return cap.value;
 if(cap.limit?.op==="greater_of")return Math.max(...cap.limit.options.map(option=>String(option.unit).startsWith("%")?totalArea*option.value/100:option.value));
 throw new Error("Unsupported cap limit");
}
function rowResult({id,label,clause,kind,actual,limit,op,unit,status,active=true,note=""}){
 const measuredStatus=status||(active?compare(actual,op,limit)?"pass":"fail":"na"),binding=active&&known(limit)&&(measuredStatus==="fail"||Math.abs(actual-limit)<=eps);
 return{id,label,clause,kind,actual:R(actual),limit:known(limit)?R(limit):null,op,unit,status:measuredStatus,binding,note};
}
function bucketLabel(bucket){
 const ref=bucket.membership.value||bucket.membership.args?.map(arg=>arg.value).find(value=>typeof value==="string"&&value.startsWith("allocation_groups."));
 const group=ref?resolveRef(ref):UNKNOWN;
 return known(group)&&group.label?group.label:pretty(bucket.id);
}
function evaluateLedger(ledgerId,proposal,options={}){
 const ledger=IR.allocation_ledgers.ledgers[ledgerId];
 if(!ledger)throw new Error(`Unknown allocation ledger ${ledgerId}`);
 const siteArea=Number(proposal.site_area_m2),components=proposal.components||[],context=proposal.context||{},pathways=new Map(IR.pathways.map(item=>[item.id,item]));
 const assigned=new Map(),assignmentRows=[];let assignmentNeeded=!Number.isFinite(siteArea)||siteArea<=CFG.base_datum_m.value;
 for(const component of components){
  const item=pathways.get(component.use_pathway_id);
  if(!item){assignmentNeeded=true;assignmentRows.push({component,status:"fail",reason:`Unknown pathway ${component.use_pathway_id}.`});continue;}
  const scope={component,pathway:item,context},evaluations=ledger.primary_buckets.map(bucket=>({bucket,value:evaluate(bucket.membership,scope)}));
  const matching=evaluations.filter(entry=>entry.value===true).map(entry=>entry.bucket);
  const hasUnknown=evaluations.some(entry=>entry.value===UNKNOWN);
  if(!matching.length&&item.fsrSourceRef===ledger.membership_fallback?.when.value){
   const fallback=ledger.primary_buckets.find(bucket=>bucket.id===component.declared_primary_bucket_id);
   if(fallback)matching.push(fallback);
  }
  if(matching.length!==1){assignmentNeeded=assignmentNeeded||matching.length===0||hasUnknown;assignmentRows.push({component,status:matching.length>1?"fail":"data-needed",reason:matching.length>1?"Component matches multiple primary buckets.":"Component needs one declared primary bucket."});continue;}
  assigned.set(component,matching[0].id);assignmentRows.push({component,status:"assigned",bucket_id:matching[0].id});
 }
 const bucketArea=Object.fromEntries(ledger.primary_buckets.map(bucket=>[bucket.id,CFG.base_datum_m.value]));
 for(const component of components)if(assigned.has(component))bucketArea[assigned.get(component)]+=Number(component.floor_area_m2)||CFG.base_datum_m.value;
 const safeArea=siteArea>CFG.base_datum_m.value?siteArea:1;
 const bucketFsr=Object.fromEntries(Object.entries(bucketArea).map(([id,value])=>[id,value/safeArea]));
 const totalArea=Object.values(bucketArea).reduce((sum,value)=>sum+value,CFG.base_datum_m.value),totalFsr=totalArea/safeArea;
 const viewComponents=new Map(),viewArea={},viewState={};let viewDataNeeded=false;
 for(const view of [...(ledger.subset_views||[]),...(ledger.subcaps||[])]){
  let candidates=components,active=true,triggerStatus="applicable";
  if(view.parent_bucket_id)candidates=candidates.filter(component=>assigned.get(component)===view.parent_bucket_id);
  if(view.parent_view_id)candidates=viewComponents.get(view.parent_view_id)||[];
  if(view.trigger){const trigger=evaluate(view.trigger.predicate,{context});if(trigger===UNKNOWN){active=false;triggerStatus="data-needed";viewDataNeeded=true;}else if(trigger!==true){active=false;triggerStatus="not-applicable";}}
  const selected=[];
  if(active)for(const component of candidates){const value=evaluate(view.membership,{component,pathway:pathways.get(component.use_pathway_id),context});if(value===true)selected.push(component);}
  viewComponents.set(view.id,selected);viewArea[view.id]=selected.reduce((sum,component)=>sum+(Number(component.floor_area_m2)||CFG.base_datum_m.value),CFG.base_datum_m.value);viewState[view.id]={active,triggerStatus};
 }
 const viewFsr=Object.fromEntries(Object.entries(viewArea).map(([id,value])=>[id,value/safeArea])),rows=[];
 const forced=options.forceDataNeeded||assignmentNeeded;
 rows.push(rowResult({id:ledger.total_cap.id,label:"All uses combined",clause:ledger.total_cap.clause,kind:"total",actual:totalFsr,limit:ledger.total_cap.value,op:ledger.total_cap.op,unit:ledger.total_cap.unit,status:forced?"data-needed":undefined}));
 for(const bucket of ledger.primary_buckets)rows.push(rowResult({id:bucket.id,label:bucketLabel(bucket),clause:bucket.cap.clause,kind:"bucket",actual:bucketFsr[bucket.id],limit:bucket.cap.value,op:bucket.cap.op,unit:bucket.cap.unit,status:forced?"data-needed":undefined}));
 const viewLimit={};
 for(const view of ledger.subcaps||[]){
  const state=viewState[view.id],limit=capLimit(view.cap,totalArea);viewLimit[view.id]=limit;
  const status=forced||state.triggerStatus==="data-needed"?"data-needed":!state.active?"na":undefined;
  rows.push(rowResult({id:view.id,label:pretty(view.id.replace(`${ledger.regime}-other-`,"")),clause:view.cap.clause||view.cap.limit?.options[0].clause,kind:"view",actual:viewArea[view.id],limit,op:view.cap.op,unit:view.cap.unit||"m2",status,active:state.active,note:view.parent_bucket_id?`Non-additive view within ${view.parent_bucket_id}.`:"Non-additive nested view."}));
 }
 for(const relationship of ledger.conditional_relationships||[]){
  const active=(bucketFsr[relationship.when.bucket_id]||CFG.base_datum_m.value)>eps,requirement=relationship.require;
  const actual=requirement.metric==="bucket_fsr"?bucketFsr[requirement.bucket_id]:viewFsr[requirement.view_id];
  rows.push(rowResult({id:relationship.id,label:pretty(relationship.id),clause:requirement.clause,kind:"relationship",actual:actual||CFG.base_datum_m.value,limit:requirement.value,op:requirement.op,unit:requirement.unit,status:forced||viewDataNeeded?"data-needed":!active?"na":undefined,active,note:"Conditional minimum; qualifying overlap does not add floor area to the total."}));
 }
 const failingRules=rows.filter(item=>item.status==="fail").map(item=>item.id),dataNeeded=rows.some(item=>item.status==="data-needed")||viewDataNeeded;
 return{ledger_id:ledgerId,regime:ledger.regime,status:dataNeeded?"data-needed":failingRules.length?"fail":"pass",rows,assignment_rows:assignmentRows,failing_rules:failingRules,total_area_m2:R(totalArea),total_fsr:R(totalFsr),bucket_area:bucketArea,bucket_fsr:bucketFsr,view_area:viewArea,view_fsr:viewFsr,view_limit:viewLimit,aggregates:{totalArea,totalFsr,bucketArea,bucketFsr,viewArea,viewFsr},proposal};
}
function regimeScore(regimeId){
 return IR.regimes[regimeId].form_rules.filter(item=>known(item.value)&&["front_yard_depth","side_yard_width","rear_yard_depth","front_setback","side_setback"].includes(item.metric)).reduce((sum,item)=>sum+item.value,CFG.base_datum_m.value);
}
function conservativeRegime(){return Object.keys(IR.regimes).sort((a,b)=>regimeScore(b)-regimeScore(a))[0];}
function ledgerIdForRegime(regimeId){const ledger=resolveRef(IR.regimes[regimeId].allocation_ledger_ref);return Object.entries(IR.allocation_ledgers.ledgers).find(([,value])=>value===ledger)?.[0]||Object.entries(IR.allocation_ledgers.ledgers).find(([,value])=>value.regime===regimeId)[0];}
function evaluateLedgerForContext(proposal,context=proposal.context||{}){
 const route=routeRegime(context),regime=route.regime||conservativeRegime(),ledgerId=ledgerIdForRegime(regime),normalized={...proposal,context};
 const result=evaluateLedger(ledgerId,normalized,{forceDataNeeded:route.status==="data-needed"});result.route=route;result.conservative_route=route.status==="data-needed";return result;
}

function resolveRear(context,regimeId){
 const rules=IR.regimes[regimeId].form_rules,base=rules.find(item=>item.metric==="rear_yard_depth"&&known(item.value)),lane=rules.find(item=>item.formula&&item.metric==="rear_yard_depth");
 const abuts=bool(context.rear_abuts_lane),distance=context.rear_property_line_to_lane_ultimate_centreline_m;
 if(!known(abuts))return{required:base.value,status:"data-needed",clause:lane.clause,branch:"Rear-lane status is undeclared; the base rear yard is retained conservatively."};
 if(!abuts)return{required:base.value,status:"resolved",clause:base.clause,branch:"The rear is declared not to abut a lane; the base rear yard applies."};
 if(!known(distance))return{required:base.value,status:"data-needed",clause:lane.clause,branch:"The lane centre-line distance is undeclared; the base rear yard is retained conservatively."};
 return{required:Math.max(CFG.base_datum_m.value,base.value-Number(distance)),status:"resolved",clause:lane.clause,branch:"The rear-lane formula is evaluated from the declared ultimate-centre-line distance."};
}
function resolveS31Side(context,index){
 const rules=IR.regimes.s31.form_rules,rm=regimeRule("s31","s31-side-yard-rm"),family=regimeRule("s31","s31-side-yard-r1-rt-ra"),none=regimeRule("s31","s31-side-yard-no-r-adjacency"),maximum=Math.max(rm.value,family.value);
 const edgeClass=(context.edge_adjacent_district_class||[])[index],lane=(context.lane_intervenes||[])[index];
 if(!known(edgeClass)||!known(lane))return{required:maximum,status:"data-needed",clause:rm.clause,branch:"District class or lane intervention is undeclared; the largest named side yard is retained."};
 if(bool(lane))return{required:CFG.base_datum_m.value,status:"not-required",clause:none.clause,branch:"A lane intervenes, so an adjoining-R no-lane branch does not fire."};
 const rmClass=rm.trigger.predicate.args.find(arg=>arg.path?.includes("edge_adjacent_district_class")).value;
 const familyClasses=family.trigger.predicate.args.find(arg=>arg.path?.includes("edge_adjacent_district_class")).values;
 const noneClasses=none.trigger.predicate.values;
 if(edgeClass===rmClass)return{required:rm.value,status:"resolved",clause:rm.clause,branch:"The edge adjoins the named RM class without a lane."};
 if(familyClasses.includes(edgeClass))return{required:family.value,status:"resolved",clause:family.clause,branch:"The edge adjoins a named R1, RT, or RA class without a lane."};
 if(noneClasses.includes(edgeClass))return{required:CFG.base_datum_m.value,status:"not-required",clause:none.clause,branch:"The authoritative edge class is non-R or none."};
 return{required:maximum,status:"data-needed",clause:rm.clause,branch:"The R-district class has no named measured branch; conservative geometry is retained."};
}
function s32BandRules(band){
 if(band==="base")return{front:regimeRule("s32","s32-front-yard"),side:regimeRule("s32","s32-side-yard")};
 if(band==="middle")return{front:regimeRule("s32","s32-front-setback-middle"),side:regimeRule("s32","s32-side-setback-middle")};
 return{front:regimeRule("s32","s32-front-setback-upper"),side:regimeRule("s32","s32-side-setback-upper")};
}
function resolveS32Side(context,index,band){
 const rules=s32BandRules(band),corner=bool(context.is_corner),exterior=context.exterior_side_edge,conservative=Math.max(rules.front.value,rules.side.value);
 if(!known(corner))return{required:conservative,status:"data-needed",clause:rules.side.clause,role:"unknown",branch:"Corner status is undeclared; the larger front/side requirement is retained."};
 if(corner&&!known(exterior))return{required:conservative,status:"data-needed",clause:regimeRule("s32","s32-corner-exterior-side").clause,role:"unknown",branch:"The exterior side edge is undeclared; the larger candidate requirement is retained."};
 if(corner&&Number(exterior)===index)return{required:rules.front.value,status:"resolved",clause:regimeRule("s32","s32-corner-exterior-side").clause,role:"exterior",branch:"The corner exterior side is remapped to the corresponding front rule."};
 return{required:rules.side.value,status:"resolved",clause:rules.side.clause,role:"interior",branch:"The edge uses the interior side-yard or side-setback rule."};
}
function verticalBands(regimeId,totalHeight){
 if(regimeId!=="s32")return[{id:"base",bottom:CFG.base_datum_m.value,top:totalHeight}];
 const baseHeight=regimeRule("s32","s32-height-base").value,middleHeight=regimeRule("s31","s31-height-discretionary").value,bands=[];
 if(totalHeight>CFG.base_datum_m.value)bands.push({id:"base",bottom:CFG.base_datum_m.value,top:Math.min(totalHeight,baseHeight)});
 if(totalHeight>baseHeight)bands.push({id:"middle",bottom:baseHeight,top:Math.min(totalHeight,middleHeight)});
 if(totalHeight>middleHeight)bands.push({id:"upper",bottom:middleHeight,top:totalHeight});
 return bands.filter(item=>item.top-item.bottom>eps);
}
function evaluateFloorProfile(context,regimeId,floorHeights,forced){
 const ids=regimeId==="s32"?["s32-first-floor-f2f","s32-upper-floor-f2f"]:["s31-subarea-a-first-floor-f2f","s31-subarea-a-upper-floor-f2f"],rows=[];
 for(const [index,id] of ids.entries()){
  const spec=regimeRule(regimeId,id),trigger=evaluateTrigger(spec.trigger,context),values=index?[...floorHeights.slice(1)]:floorHeights.slice(0,1),actual=values.length?Math.min(...values):CFG.base_datum_m.value;
  const status=forced||trigger.status==="Data needed"?"data-needed":trigger.status==="not-applicable"||!values.length?"na":compare(actual,spec.op,spec.value)?"pass":"fail";
  rows.push({clause:spec.clause,name:index?"Upper-floor industrial floor-to-floor profile":"First-floor industrial floor-to-floor profile",measured:values.length?`${R(actual)} m / minimum ${spec.value} m`:"No applicable floor",status,branch:trigger.status==="applicable"?spec.applies_to:trigger.status==="not-applicable"?"The contextual trigger is known false.":"Required context is undeclared."});
 }
 return rows;
}
function buildMassing(parcel,scenarioInput){
 const context=parcel.context||{},route=routeRegime(context),regimeId=route.regime||conservativeRegime(),forced=route.status==="data-needed",scenario=clone(scenarioInput||{}),floorHeights=(scenario.floor_heights_m||[]).map(Number),totalHeight=floorHeights.reduce((sum,value)=>sum+value,CFG.base_datum_m.value);
 const plateWidth=Number(scenario.plate_width_m),plateDepth=Number(scenario.plate_depth_m),lotWidth=parcel.attrs.frontage,lotDepth=parcel.attrs.depth,rear=resolveRear(context,regimeId),contextFlags=[];
 if(forced)contextFlags.push(`Conservative context branch: ${route.reason}`);
 if(rear.status==="data-needed")contextFlags.push(rear.branch);
 const baseFront=regimeId==="s32"?s32BandRules("base").front.value:CFG.base_datum_m.value;
 const baseLeft=regimeId==="s32"?resolveS32Side(context,0,"base"):resolveS31Side(context,0),baseRight=regimeId==="s32"?resolveS32Side(context,1,"base"):resolveS31Side(context,1);
 if(baseLeft.status==="data-needed")contextFlags.push(baseLeft.branch);if(baseRight.status==="data-needed")contextFlags.push(baseRight.branch);
 const baseX0=baseLeft.required,baseX1=baseX0+plateWidth,baseY0=baseFront,baseY1=baseY0+plateDepth,gradeKnown=known(context.grade_property_line_plane);
 const slices=verticalBands(regimeId,totalHeight).map(band=>{
  const front=regimeId==="s32"?s32BandRules(band.id).front.value:baseFront,left=regimeId==="s32"?resolveS32Side(context,0,band.id):baseLeft,right=regimeId==="s32"?resolveS32Side(context,1,band.id):baseRight;
  const x0=left.required,x1=baseX1-Math.max(CFG.base_datum_m.value,right.required-baseRight.required),y0=front,y1=baseY1;
  return{...band,x0:R(x0),x1:R(x1),y0:R(y0),y1:R(y1),width:R(x1-x0),depth:R(y1-y0),front_setback:R(y0),left_setback:R(x0),right_setback:R(lotWidth-x1),rear_setback:R(lotDepth-y1),left_resolution:left,right_resolution:right};
 });
 if(regimeId==="s32"&&!gradeKnown)contextFlags.push("The grade/property-line plane is undeclared; height-band setbacks are rendered conservatively and report Data needed.");
 const rows=[],put=(clause,name,measured,status,branch)=>rows.push({clause,name,measured,status:forced&&status!=="na"?"data-needed":status,branch});
 const heightRule=regimeRule(regimeId,regimeId==="s32"?"s32-height-base":"s31-height-base");
 put(heightRule.clause,"Maximum base-channel building height",`${R(totalHeight)} m / ${heightRule.value} m`,compare(totalHeight,heightRule.op,heightRule.value)?"pass":"fail","The base measured height remains separate from any discretionary height channel.");
 if(regimeId==="s32"){
  const frontRule=s32BandRules("base").front;put(frontRule.clause,"Minimum front yard",`${R(baseY0)} m / ${frontRule.value} m`,compare(baseY0,frontRule.op,frontRule.value)?"pass":"fail",frontRule.applies_to);
 }
 const actualSides=[baseX0,lotWidth-baseX1],sideRes=[baseLeft,baseRight];
 for(const index of [0,1]){
  const side=sideRes[index],name=index?"Right side yard":"Left side yard",actual=actualSides[index];
  if(regimeId==="s31"&&side.status==="not-required"){
   const provided=regimeRule("s31","s31-side-yard-provided");
   put(actual>eps?provided.clause:side.clause,name,actual>eps?`${R(actual)} m / ${provided.value} m when provided`:"No side yard required or provided",actual>eps?(compare(actual,provided.op,provided.value)?"pass":"fail"):"na",side.branch);
  }else put(side.clause,name,`${R(actual)} m / ${side.required} m`,side.status==="data-needed"?"data-needed":actual+eps>=side.required?"pass":"fail",side.branch);
 }
 const rearActual=lotDepth-baseY1;put(rear.clause,"Minimum rear yard",`${R(rearActual)} m / ${R(rear.required)} m`,rear.status==="data-needed"?"data-needed":rearActual+eps>=rear.required?"pass":"fail",rear.branch);
 if(regimeId==="s32"){
  for(const [id,name,actual] of [["s32-building-width","Maximum building width",plateWidth],["s32-building-depth","Maximum building depth",plateDepth]]){const spec=regimeRule("s32",id);put(spec.clause,name,`${R(actual)} m / ${spec.value} m`,compare(actual,spec.op,spec.value)?"pass":"fail",spec.applies_to);}
  for(const bandName of ["middle","upper"]){
   const slice=slices.find(item=>item.id===bandName),rules=s32BandRules(bandName),status=!slice?"na":!gradeKnown?"data-needed":"pass";
   put(rules.front.clause,`${pretty(bandName)}-band front setback`,slice?`${slice.front_setback} m / ${rules.front.value} m`:"No building portion enters this height band",status,rules.front.applies_to);
   const supplied=slice?Math.min(slice.left_setback,slice.right_setback):CFG.base_datum_m.value;
   put(rules.side.clause,`${pretty(bandName)}-band side setback`,slice?`${R(supplied)} m; edge-specific requirements evaluated independently`:"No building portion enters this height band",status,rules.side.applies_to);
  }
 }
 rows.push(...evaluateFloorProfile(context,regimeId,floorHeights,forced));
 const invalidSlice=slices.find(item=>item.width<CFG.minimum_viable_plate_dimension_m.value||item.depth<CFG.minimum_viable_plate_dimension_m.value),status=rows.some(item=>item.status==="fail")?"fail":rows.some(item=>item.status==="data-needed")?"data-needed":"pass";
 return{status,route,regime:regimeId,form:IR.regimes[regimeId].form,conservative_branch:forced||contextFlags.length>0,context_flags:[...new Set(contextFlags)],scenario,slices,volumes:slices,total_height_m:R(totalHeight),plate_width_m:R(plateWidth),plate_depth_m:R(plateDepth),site_width_m:lotWidth,site_depth_m:lotDepth,rows,err:invalidSlice?"A vertical slice has no viable plate after the rule-derived setbacks.":null,measurements:{front_yard_m:R(baseY0),rear_yard_m:R(rearActual),left_yard_m:R(baseX0),right_yard_m:R(lotWidth-baseX1),width_m:R(plateWidth),depth_m:R(plateDepth),height_m:R(totalHeight)}};
}

function evaluateDensityOverlay(ledgerResult){
 const ledger=IR.allocation_ledgers.ledgers[ledgerResult.ledger_id],overlay=ledger.discretionary_overlay;
 if(!overlay)return{id:null,status:"advisory",numerical_status:"not-applicable",applicable:false,rows:[],clause:null,note:"The discretionary density overlay is available only in the routed sub-area B ledger."};
 const a=ledgerResult.aggregates,rows=[];
 rows.push(rowResult({id:`${overlay.id}-total`,label:"Discretionary total ceiling",clause:overlay.total_cap_override.clause,kind:"advisory",actual:a.totalFsr,limit:overlay.total_cap_override.value,op:overlay.total_cap_override.op,unit:overlay.total_cap_override.unit}));
 for(const override of overlay.bucket_cap_overrides){rows.push(rowResult({id:`${overlay.id}-${override.bucket_id}`,label:`Discretionary ${pretty(override.bucket_id)} ceiling`,clause:override.clause,kind:"advisory",actual:a.bucketFsr[override.bucket_id]||CFG.base_datum_m.value,limit:override.value,op:override.op,unit:override.unit}));}
 for(const requirement of overlay.requirements){rows.push(rowResult({id:`${overlay.id}-${requirement.view_id}`,label:"Qualifying-use prerequisite",clause:requirement.clause,kind:"advisory",actual:a.viewFsr[requirement.view_id]||CFG.base_datum_m.value,limit:requirement.value,op:requirement.op,unit:requirement.unit}));}
 const numericalStatus=ledgerResult.status==="data-needed"?"data-needed":rows.every(item=>item.status==="pass")?"satisfied":"not-satisfied";
 return{id:overlay.id,status:"advisory",register:overlay.register,verdict_type:overlay.verdict_type,numerical_status:numericalStatus,applicable:true,clause:overlay.total_cap_override.clause,rows,note:"Numerical prerequisites are screened, but approval remains a discretionary advisory and never becomes PASS."};
}
function evaluateDensityScenarios(proposal,context=proposal.context||{}){const base=evaluateLedgerForContext(proposal,context),discretionary=evaluateDensityOverlay(base);return{base,discretionary};}
function evaluateRelaxation(context,massing){
 const spec=IR.relaxations[0],predicate=evaluate(spec.trigger.predicate,{context}),baseRule=regimeRule(massing.regime,massing.regime==="s32"?"s32-height-base":"s31-height-base"),additional=Math.max(CFG.base_datum_m.value,massing.total_height_m-baseRule.value);
 const eligibility=predicate===UNKNOWN?"data-needed":predicate?"eligible-for-advisory-review":"not-applicable",numerical=predicate===UNKNOWN?"data-needed":predicate?(compare(additional,spec.ceiling.op,spec.ceiling.value)?"satisfied":"not-satisfied"):"not-applicable";
 return{id:spec.id,clause:spec.clause,status:"advisory",register:spec.register,verdict_type:spec.verdict_type,eligibility_status:eligibility,numerical_status:numerical,additional_height_m:R(additional),ceiling_m:spec.ceiling.value,note:"The typed ceiling is a screening input only; the unnecessary-hardship finding remains discretionary."};
}
function evaluateProposal(parcel,scenario){
 const normalized={...parcel.proposal,context:parcel.context},density=evaluateDensityScenarios(normalized,parcel.context),massing=buildMassing(parcel,{...(scenario||{}),...(normalized.massing||{})}),relaxation=evaluateRelaxation(parcel.context,massing),matrix=evaluateUseMatrix(parcel.context);
 return{density,massing,relaxation,matrix};
}
function area(pts){let sum=CFG.base_datum_m.value;for(let index=0;index<pts.length;index++){const a=pts[index],b=pts[(index+1)%pts.length];sum+=a[0]*b[1]-b[0]*a[1];}return Math.abs(sum)/2;}
function centroid(pts){let x=CFG.base_datum_m.value,y=CFG.base_datum_m.value;for(const point of pts){x+=point[0];y+=point[1];}return[x/pts.length,y/pts.length];}
function detector(parcel,result){
 const messages=[],route=result.massing.route;
 messages.push({level:route.status==="resolved"?"ok":"warn",text:route.status==="resolved"?route.reason:`Data needed: ${route.reason} Conservative geometry is displayed.`});
 messages.push({level:result.density.base.status==="pass"?"ok":"warn",text:`Floor-area ledger: ${result.density.base.status}; ${result.density.base.rows.filter(item=>item.binding).length} binding or exceeded row(s).`});
 messages.push({level:result.massing.context_flags.length?"warn":"ok",text:result.massing.context_flags[0]||"All live massing-context inputs are declared for this preset."});
 return messages;
}
return{R,known,bool,getPath,evaluate,evaluateTrigger,rule,pathway,regimeRule,routeRegime,evaluatePathwayPredicates,evaluateChannelBundles,evaluateChannelSelector,resolveUsePathway,evaluateUseMatrix,evaluateLedger,evaluateLedgerForContext,evaluateDensityOverlay,evaluateDensityScenarios,conservativeRegime,verticalBands,buildMassing,evaluateRelaxation,evaluateProposal,area,centroid,detector,IR,CFG};
})();
if(typeof module!=="undefined")module.exports={CORE,DATA};
