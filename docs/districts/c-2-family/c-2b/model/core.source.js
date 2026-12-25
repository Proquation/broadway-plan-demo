const CORE=(()=>{
const IR=DATA.rulepack,CFG=DATA.model_config;
const digits=CFG.rounding_digits.value,eps=CFG.numeric_epsilon.value;
const R=(v,n=digits)=>Math.round(v*10**n)/10**n;
const known=v=>v!==undefined&&v!==null&&v!=="unknown"&&v!=="";
const bool=v=>v===true||v==="true"?true:v===false||v==="false"?false:v;
const display=v=>known(v)?(typeof v==="boolean"?(v?"yes":"no"):String(v)):"undeclared";
const rules=[...IR.regimes.r31.rules,...IR.regimes.r32.rules,...IR.use_rules];
const rule=id=>rules.find(x=>x.id===id);
const useRule=id=>IR.use_rules.find(x=>x.id===id);
const clauseOf=id=>rule(id).clause;
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]],dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const len=a=>Math.hypot(a[0],a[1]);
function area(pts){let s=0;for(let i=0;i<pts.length;i++){const a=pts[i],b=pts[(i+1)%pts.length];s+=a[0]*b[1]-b[0]*a[1];}return Math.abs(s)/2;}
function centroid(pts){let x=0,y=0;for(const p of pts){x+=p[0];y+=p[1];}return[x/pts.length,y/pts.length];}
function edgeInfo(P){return P.pts.map((a,i)=>{const b=P.pts[(i+1)%P.pts.length];return{i,a,b,len:R(len(sub(b,a)))};});}
function fact(P,name,edgeName){
 const c=P.context||{},a=P.attrs||{};
 if(name in a)return a[name];
 if(name==="qualifies_for_section_3_1")return deriveQualification(P).value;
 if(name==="rear_abuts_r_district")return ((c.edges||{}).rear||{}).adjoins_r_district;
 if(["edge_adjacent_district_family","adjoins_r_district","lane_intervenes","adjacent_site_yard_type"].includes(name)){
  const key=name==="edge_adjacent_district_family"?"district_family":name;
  return (((c.edges||{})[edgeName||"rear"]||{})[key]);}
 return c[name];
}
function test(value,op,target){
 value=bool(value);target=bool(target);
 return op===">="?value>=target:op==="<="?value<=target:op==="=="?value===target:op==="!="?value!==target:
  op===">"?value>target:value<target;
}
function deriveQualification(P){
 const spec=IR.context_contract.derived_context_fields.qualifies_for_section_3_1;
 const results=spec.conditions_all_required.map(c=>{const v=fact(P,c.attr);return{...c,target:c.value,value:v,known:known(v),pass:known(v)&&test(v,c.op,c.value)};});
 if(results.some(x=>!x.known))return{value:"unknown",status:"data-needed",results};
 const pass=results.every(x=>x.pass);
 return{value:pass,status:pass?"pass":"fail",results};
}
function evalPathway(pw,P){
 const fails=[],unknowns=[];
 for(const pr of pw.preds||[]){
  const v=fact(P,pr.attr),item={label:IR.attr_label[pr.attr]||pr.attr,clause:pr.clause,value:v,req:pr.op+" "+pr.value};
  if(!known(v)){unknowns.push(item);continue;}
  if(!test(v,pr.op,pr.value))fails.push(item);
 }
 return{status:fails.length?"fail":unknowns.length?"unknown":pw.channel,fails,unknowns};
}
function r31Pathway(){return IR.pathways.find(p=>p.form==="r31");}
function resolveR31Density(P){
 const spec=r31Pathway().fsrCapContext,pre=spec.shared_prerequisite,preValue=fact(P,pre.required_fact);
 if(!known(preValue))return{cap:pre.when_unknown.fsrCap,renderCap:pre.when_unknown.fsrCap,status:pre.when_unknown.status,
  clause:pre.when_unknown.clause||rule("r31-density-base").clause,branch:"Shared density prerequisite is undeclared; conservative base-cap placeholder rendered."};
 if(!test(preValue,pre.condition.op,pre.condition.value))return{cap:null,renderCap:r31Pathway().fsrCap,status:pre.when_known_failed.status,
  clause:pre.when_known_failed.clause,branch:"Shared density prerequisite is declared below the required minimum; no density cap resolves."};
 const cs=spec.corner_qualifiers,items=cs.conditions_all_required.map(c=>({c,v:fact(P,c.attr)}));
 if(items.some(x=>!known(x.v))){const out=cs.when_any_required_fact_unknown;return{cap:out.fsrCap,renderCap:out.fsrCap,status:out.status,
  clause:rule("r31-density-base").clause,branch:"One or more corner qualifiers are undeclared; conservative base-cap placeholder rendered."};}
 const corner=items.every(x=>test(x.v,x.c.op,x.c.value));
 const out=corner?cs.when_all_conditions_true:cs.when_all_facts_known_and_any_condition_false;
 return{cap:out.fsrCap,renderCap:out.fsrCap,status:out.status,clause:out.clause,
  branch:corner?"Trigger facts: corner status, frontage and site area all qualify for the corner cap.":
   "Trigger facts: at least one declared corner qualifier is false; the base cap applies."};
}
function resolveR32Density(pw){
 const density=rule("r32-density-by-use"),caps=density.effect.branches.map(b=>b.max_fsr);
 if(!known(pw.fsrCap))return{cap:null,renderCap:Math.min(...caps),status:"data-needed",clause:density.clause,
  branch:"Use-class comparability is unresolved; the smallest section 3.2 cap is rendered conservatively."};
 const branch=density.effect.branches.find(b=>Math.abs(b.max_fsr-pw.fsrCap)<=eps);
 return{cap:pw.fsrCap,renderCap:pw.fsrCap,status:"resolved",clause:density.clause,
  branch:"Pathway use class selects the "+pw.fsrCap.toFixed(digits)+" FSR branch"+(branch&&branch.when.use_class?" ("+branch.when.use_class+")":"")+"."};
}
function resolveDensity(P,pw,form){return form==="r31"?resolveR31Density(P):resolveR32Density(pw);}
function storeyTops(scen){
 const tops=[];let h=CFG.base_datum_m.value;
 for(let c=0;c<scen.comFloors;c++){
  h+=c===0?scen.groundH:CFG.upper_non_dwelling_floor_to_floor_m.value;
  tops.push({k:tops.length+1,use:"non-dwelling-only",top:R(h)});
 }
 for(let d=0;d<scen.resFloors;d++){
  h+=CFG.residential_floor_to_floor_m.value;
  tops.push({k:tops.length+1,use:"dwelling",top:R(h)});
 }
 return tops;
}
function planeRunPerRise(angle){return Math.abs(Math.tan(angle*Math.PI/180));}
function maxSideRequirement(sideRule){
 return Math.max(...sideRule.effect.branches.map(b=>b.min_side_yard_m).filter(known));
}
function resolveSide(P,edgeName,form){
 const sr=rule(form==="r31"?"r31-side-yard-context":"r32-side-yard-context"),fr=rule(form==="r31"?"r31-front-yard":"r32-front-yard");
 const corner=bool(fact(P,"is_corner")),ext=fact(P,"exterior_side_edge"),e=(P.context.edges||{})[edgeName]||{};
 const conservative=Math.max(maxSideRequirement(sr),fr.effect.min_front_yard_m);
 if(!known(corner))return{req:conservative,status:"data-needed",clause:sr.clause,
  branch:"Trigger fact: corner status is undeclared; the exterior-side possibility is retained conservatively."};
 if(corner&&(ext===edgeName||!known(ext))){
  if(!known(ext))return{req:fr.effect.min_front_yard_m,status:"data-needed",clause:sr.clause,
   branch:"Trigger fact: this is a corner site, but the exterior side edge is undeclared; the front-yard width is retained conservatively."};
  const cr=rule(form==="r31"?"r31-corner-exterior-side-yard":"r32-corner-exterior-side-yard");
  if(cr.compilation_status==="uncompiled")return{req:fr.effect.min_front_yard_m,status:"data-needed",clause:cr.clause,
   branch:"Trigger facts: corner site; "+edgeName+" is the exterior side. The described front-yard standard is retained conservatively pending cross-reference clarification."};
  return{req:fr.effect.min_front_yard_m,status:"resolved",clause:cr.clause,
   branch:"Trigger facts: corner site; "+edgeName+" is the exterior side, so the front-yard rule applies."};
 }
 const fam=e.district_family,adj=bool(e.adjoins_r_district),lane=bool(e.lane_intervenes);
 if(lane===true)return{req:0,status:"not-required",clause:sr.clause,
  branch:"Trigger fact: a lane intervenes at the "+edgeName+" edge, so the adjoining-site branches do not fire."};
 if(adj===false)return{req:0,status:"not-required",clause:sr.clause,
  branch:"Trigger fact: the "+edgeName+" edge is declared not to adjoin an R district."};
 if(!known(fam)||!known(adj)||!known(lane))return{req:maxSideRequirement(sr),status:"data-needed",clause:sr.clause,
  branch:"The "+edgeName+" district family, R adjacency, or lane fact is undeclared; the largest named side yard is retained conservatively."};
 if(fam==="other-R")return{req:maxSideRequirement(sr),status:"data-needed",clause:sr.clause,
  branch:"Trigger fact: an unlisted R family adjoins without a lane; the schedule has no stated branch, so the largest named yard is retained."};
 const b=sr.effect.branches.find(x=>x.when&&(
  x.when.edge_adjacent_district_family===fam||
  (x.when.edge_adjacent_district_family_in||[]).includes(fam)
 ));
 if(b&&adj===true&&lane===false)return{req:b.min_side_yard_m,status:"resolved",clause:sr.clause,
  branch:"Trigger facts: "+edgeName+" adjoins "+fam+" and no lane intervenes; the named district-family branch fired."};
 return{req:maxSideRequirement(sr),status:"data-needed",clause:sr.clause,
  branch:"The declared "+edgeName+" edge facts are inconsistent with a listed branch; conservative geometry is retained."};
}
function rearBase(t,form){
 const rr=rule(form==="r31"?"r31-rear-yard-by-use-and-height":"r32-rear-yard-by-use");
 if(form==="r32"){
  const b=rr.effect.branches.find(x=>x.when.use===(t.use==="dwelling"?"dwelling":"non-dwelling-only"));
  return{req:b.min_rear_yard_and_setback_m,clause:rr.clause,branch:t.use==="dwelling"?"dwelling portion":"non-dwelling-only portion"};
 }
 let b;
 if(t.use==="dwelling")b=rr.effect.branches.find(x=>x.when.use==="dwelling");
 else{
  const low=rr.effect.branches.find(x=>known(x.when.height_m_lt));
  b=t.top<low.when.height_m_lt?low:rr.effect.branches.find(x=>known(x.when.height_m_gte));
 }
 return{req:b.min_rear_yard_and_setback_m,clause:rr.clause,
  branch:t.use==="dwelling"?"dwelling portion":known(b.when.height_m_lt)?"low non-dwelling portion":"higher non-dwelling portion"};
}
function resolveRearLowOverride(P,base){
 const rr=rule("r31-low-nondwelling-rear-r-sideyard-context"),e=(P.context.edges||{}).rear||{};
 const adj=bool(e.adjoins_r_district),yard=e.adjacent_site_yard_type,lane=bool(e.lane_intervenes);
 const override=rr.effect.branches.find(b=>known(b.min_rear_yard_and_setback_m)).min_rear_yard_and_setback_m;
 if(adj===false||lane===true||(known(yard)&&yard!=="side-yard"))return{req:base.req,status:"resolved",clause:base.clause,
  branch:"Trigger facts do not form an R-side-yard/no-lane condition; the base low non-dwelling rear branch fired."};
 if(!known(adj)||!known(yard)||!known(lane))return{req:Math.max(base.req,override),status:"data-needed",clause:rr.clause,
  branch:"Rear R adjacency, neighbour yard type, or lane intervention is undeclared; the larger rear setback is retained conservatively."};
 return{req:override,status:"resolved",clause:rr.clause,
  branch:"Trigger facts: rear adjoins an R-district side yard and no lane intervenes; the rear override fired."};
}
function resolveFrontEnvelope(P){
 const er=rule("r31-front-height-envelope"),c=P.context||{},ex=er.effect.exempt_when_any;
 const lines=bool(c.building_lines_exist);let width,basis;
 if(!known(lines))return{apply:true,status:"data-needed",rule:er,
  branch:"Official building-line existence is undeclared; the base front envelope is retained conservatively."};
 if(lines){width=c.street_width_building_line_to_building_line_m;basis="building lines";}
 else{width=c.street_width_property_line_to_property_line_m;basis="property lines";}
 if(!known(width))return{apply:true,status:"data-needed",rule:er,
  branch:"Street width on the required "+basis+" basis is undeclared; the base front envelope is retained conservatively."};
 const any=ex.find(x=>known(x.effective_street_width_m_gt));
 if(width>any.effective_street_width_m_gt)return{apply:false,status:"exempt",rule:er,
  branch:"Trigger fact: effective street width is "+width+" m, above the orientation-independent exemption threshold ("+basis+")."};
 const oriented=ex.find(x=>known(x.effective_street_width_m_gte)),orientation=c.fronting_street_orientation;
 if(width<oriented.effective_street_width_m_gte)return{apply:true,status:"resolved",rule:er,
  branch:"Trigger fact: effective street width is "+width+" m; no width exemption can fire ("+basis+")."};
 if(!known(orientation))return{apply:true,status:"data-needed",rule:er,
  branch:"Street orientation is undeclared at a width where the orientation-specific exemption could fire; the envelope is retained."};
 if(width>=oriented.effective_street_width_m_gte&&orientation===oriented.fronting_street_orientation)
  return{apply:false,status:"exempt",rule:er,branch:"Trigger facts: effective width "+width+" m and generally north-south orientation fire the exemption ("+basis+")."};
 return{apply:true,status:"resolved",rule:er,
  branch:"Trigger facts: effective width "+width+" m and "+orientation+" orientation do not satisfy an exemption ("+basis+")."};
}
function resolveNorthEnvelope(P){
 const er=rule("r32-north-property-line-height-envelope"),orientation=fact(P,"fronting_street_orientation"),edge=fact(P,"north_property_line_edge");
 if(!known(orientation))return{apply:true,edges:["front","rear","left","right"],status:"data-needed",rule:er,
  branch:"Street orientation and the envelope trigger are undeclared; all possible north edges are retained conservatively."};
 if(orientation!==er.effect.when.fronting_street_orientation)return{apply:false,edges:[],status:"not-applicable",rule:er,
  branch:"Trigger fact: the street is declared "+orientation+", so the generally-east-west envelope does not fire."};
 if(!known(edge))return{apply:true,edges:["front","rear","left","right"],status:"data-needed",rule:er,
  branch:"Trigger fact: the street is generally east-west, but the north property line is undeclared; all candidate edges are retained."};
 return{apply:true,edges:[edge],status:"resolved",rule:er,
  branch:"Trigger facts: the street is generally east-west and the "+edge+" edge is the north property line; the north envelope fired."};
}
function heightResolution(scen,form){
 if(form==="r32")return{cap:rule("r32-building-height").effect.max_height_m,storeys:null,clause:rule("r32-building-height").clause,
  branch:"Section 3.2 base-height branch."};
 const hr=rule("r31-principal-height"),bs=hr.effect.branches,threshold=bs[0].when.first_storey_street_facing_non_dwelling_floor_to_floor_m_gte;
 const b=scen.groundH>=threshold?bs[0]:bs[1];
 return{cap:b.max_height_m,storeys:b.max_storeys,clause:hr.clause,
  branch:"First-storey street-facing non-dwelling floor-to-floor is "+scen.groundH+" m; "+(scen.groundH>=threshold?"at or above":"below")+" the "+threshold+" m branch point."};
}
function scenarioForPath(pw){
 if(pw.form==="r31")return DATA.scenarios.find(s=>s.id==="r31-six-high");
 if(pw.id==="mixed-use-residential-building-r32"||pw.id==="principal-dwelling-unit-with-lock-off-unit")return DATA.scenarios.find(s=>s.id==="r32-mixed-three");
 const dr=rule("r32-density-by-use").effect.branches;
 const office=dr.find(x=>x.when.use_class==="office").max_fsr,dw=dr.find(x=>x.when.use_class==="dwelling").max_fsr;
 if(pw.fsrCap===office)return DATA.scenarios.find(s=>s.id==="r32-office-one");
 if(pw.fsrCap===dw)return DATA.scenarios.find(s=>s.id==="r32-dwelling-two");
 return DATA.scenarios.find(s=>s.id==="r32-other-two");
}
function scenariosFor(pw){
 if(pw.form==="r31")return DATA.scenarios.filter(s=>s.form==="r31");
 const d=scenarioForPath(pw);return DATA.scenarios.filter(s=>s.form==="r32"&&s.scenarioClass===d.scenarioClass);
}
function buildC2B(P,scenario,form,pw){
 const scen=JSON.parse(JSON.stringify(scenario)),pathway=pw||IR.pathways.find(p=>p.form===form),a=P.attrs;
 const density=resolveDensity(P,pathway,form),height=heightResolution(scen,form),tops=storeyTops(scen);
 if(!tops.length)return{err:"Scenario has no storeys."};
 const frontRule=rule(form==="r31"?"r31-front-yard":"r32-front-yard"),front=frontRule.effect.min_front_yard_m;
 const sideL=resolveSide(P,"left",form),sideR=resolveSide(P,"right",form);
 const env=form==="r31"?resolveFrontEnvelope(P):resolveNorthEnvelope(P),flags=[];
 for(const x of [sideL,sideR,env])if(x.status==="data-needed")flags.push(x.branch);
 if(form==="r31"){
  const decrease=bool(fact(P,"rear_yard_decrease_under_3_1_2_16_resolved_true"));
  if(!known(decrease)||decrease===true)flags.push("The corner rear-yard decrease and linked height-band exception are unresolved; the base rear height band is retained conservatively.");
 }
 const per=tops.map((t,index)=>{
  let x0=sideL.req,x1=a.frontage-sideR.req,y0=front;
  const baseRear=rearBase(t,form);let rear=baseRear.req,rearResolution={...baseRear,status:"resolved"};
  if(form==="r31"&&t.use==="non-dwelling-only"&&baseRear.branch==="low non-dwelling portion"){
   rearResolution=resolveRearLowOverride(P,baseRear);rear=rearResolution.req;
   if(rearResolution.status==="data-needed")flags.push(rearResolution.branch);
  }
  if(form==="r31"){
   const band=rule("r31-rear-height-band").effect;
   if(t.top>band.max_height_m)rear=Math.max(rear,band.within_ultimate_rear_property_line_m);
   if(env.apply){const e=env.rule.effect.base_envelope;
    y0=Math.max(y0,Math.max(0,t.top-e.vertex_height_m)*planeRunPerRise(e.plane_angle_from_vertical_deg));}
  }else if(env.apply){
   const e=env.rule.effect.envelope,ins=Math.max(0,t.top-e.vertex_height_m)*planeRunPerRise(e.plane_angle_from_vertical_deg);
   if(env.edges.includes("left"))x0=Math.max(x0,ins);
   if(env.edges.includes("right"))x1=Math.min(x1,a.frontage-ins);
   if(env.edges.includes("front"))y0=Math.max(y0,ins);
   if(env.edges.includes("rear"))rear=Math.max(rear,ins);
  }
  return{...t,index,bottom:index?tops[index-1].top:CFG.base_datum_m.value,x0:R(x0),x1:R(x1),y0:R(y0),
   y1:R(a.depth-rear),baseRear:R(baseRear.req),rear:R(rear),rearResolution,insL:R(x0),insR:R(a.frontage-x1)};
 });
 const renderCap=density.renderCap;
 if(known(renderCap)){
  const target=renderCap*a.area;
  if(form==="r31"&&per.length>1){
   const ground=per[0],baselineGround=Math.max(0,ground.x1-ground.x0)*Math.max(0,a.depth-ground.baseRear-ground.y0);
   const upperRaw=per.slice(1).reduce((sum,s)=>sum+Math.max(0,s.x1-s.x0)*Math.max(0,s.y1-s.y0),0);
   const factor=upperRaw>0?Math.max(0,Math.min(1,(target-baselineGround)/upperRaw)):1;
   if(factor<1)for(const s of per.slice(1)){const d=Math.max(0,s.y1-s.y0)*factor;s.y0=s.y1-d;}
  }else{
   const raw=per.reduce((sum,s)=>sum+Math.max(0,s.x1-s.x0)*Math.max(0,s.y1-s.y0),0),factor=raw>0?Math.min(1,target/raw):1;
   if(factor<1)for(const s of per){const d=Math.max(0,s.y1-s.y0)*factor;s.y0=s.y1-d;}
  }
 }
 const bad=per.find(s=>s.x1-s.x0<CFG.minimum_viable_plate_width_m.value||s.y1-s.y0<CFG.minimum_viable_plate_depth_m.value);
 if(bad)return{err:"Storey "+bad.k+" has no viable plate after the rule-derived envelope and conservative context branches.",
  contextFlags:[...new Set(flags)],density,height,scen};
 const vols=[];
 for(const s of per){
  const last=vols[vols.length-1],same=last&&last.use===s.use&&last.x0===s.x0&&last.x1===s.x1&&last.y0===s.y0&&last.y1===s.y1;
  if(same){last.k1=s.k;last.top=s.top;continue;}
  vols.push({k0:s.k,k1:s.k,use:s.use,bottom:s.bottom,top:s.top,x0:s.x0,x1:s.x1,y0:s.y0,y1:s.y1,
   w:R(s.x1-s.x0),d:R(s.y1-s.y0),rear:s.rear});
 }
 let gfa=0,gfaNonDwelling=0,gfaDwelling=0;
 for(const s of per){const ar=Math.max(0,s.x1-s.x0)*Math.max(0,s.y1-s.y0);gfa+=ar;if(s.use==="dwelling")gfaDwelling+=ar;else gfaNonDwelling+=ar;}
 const ground=per[0],groundGfa=ground.use==="non-dwelling-only"?(ground.x1-ground.x0)*(ground.y1-ground.y0):0;
 const frontRuleId=form==="r31"?"r31-commercial-unit-frontage":"r32-commercial-unit-frontage",frontageCap=rule(frontRuleId).effect.max_commercial_unit_frontage_m;
 const commercialWidth=scen.comFloors?Math.max(...per.filter(s=>s.use==="non-dwelling-only").map(s=>s.x1-s.x0)):0;
 const commercialUnits=commercialWidth?Math.max(1,Math.ceil(commercialWidth/frontageCap)):0;
 return{vols,tops:per,topH:tops[tops.length-1].top,gfa:R(gfa,1),gfaRaw:gfa,gfaNonDwelling:R(gfaNonDwelling,1),gfaDwelling:R(gfaDwelling,1),
  groundGfa:R(groundGfa,1),groundGfaRaw:groundGfa,groundDepth:R(ground.y1-ground.y0),density,height,frontEnvelope:form==="r31"?env:null,
  northEnvelope:form==="r32"?env:null,side:{left:sideL,right:sideR},contextFlags:[...new Set(flags)],scen,form,pathway,
  siteW:a.frontage,dLot:a.depth,commercialUnits,maxCommercialUnitFrontage:commercialUnits?R(commercialWidth/commercialUnits):null,
  rearBands:per.map(s=>({storey:s.k,use:s.use,setback:R(a.depth-s.y1),base:s.baseRear,status:s.rearResolution.status,clause:s.rearResolution.clause}))};
}
function passMax(v,max){return v<=max+eps;}function passMin(v,min){return v>=min-eps;}
function checksC2B(P,pw,b,form){
 const rows=[],a=P.attrs,put=(clause,name,measured,status,branch,kind="measured")=>rows.push({clause,name,measured,status,branch,kind});
 if(form==="r31"){
  const q=deriveQualification(P);
  for(const item of q.results){const label=IR.attr_label[item.attr]||item.attr;
   put(item.clause,label,display(item.value)+"; required "+item.op+" "+display(item.target),
    !item.known?"data-needed":item.pass?"pass":"fail","Section 3.1 definition fact: "+label+" is "+display(item.value)+".");}
  const dr=rule("r31-density-base"),pre=dr.effect.min_first_storey_street_facing_non_dwelling_fsr,decl=fact(P,"first_storey_street_facing_non_dwelling_fsr");
   put(dr.clause,"First-storey street-facing non-dwelling FSR prerequisite",known(decl)?("declared "+decl+"; modeled "+R(b.groundGfaRaw/a.area,3)):"undeclared",
   !known(decl)?"data-needed":passMin(decl,pre)&&passMin(b.groundGfaRaw/a.area,pre)?"pass":"fail",
   "Shared prerequisite before either section 3.1 density cap: minimum "+pre+".");
  put(b.density.clause||dr.clause,"Maximum FSR",b.density.cap===null?("no authorized cap; modeled FSR "+R(b.gfaRaw/a.area,3)):
   ("modeled "+R(b.gfaRaw/a.area,3)+" / cap "+b.density.cap),b.density.status==="data-needed"?"data-needed":
   b.density.cap===null?"fail":passMax(b.gfaRaw/a.area,b.density.cap)?"pass":"fail",b.density.branch);
 }else{
  const densityRule=rule("r32-density-by-use"),allOther=densityRule.effect.branches.find(x=>x.when.use_class==="all-other"),decl=fact(P,"first_storey_street_facing_non_dwelling_fsr");
  if(b.density.cap===allOther.max_fsr){const min=densityRule.effect.min_first_storey_street_facing_non_dwelling_fsr;
   if(known(min))put(densityRule.clause,"First-storey street-facing non-dwelling FSR prerequisite",known(decl)?("declared "+decl+"; modeled "+R(b.groundGfaRaw/a.area,3)):"undeclared",
    !known(decl)?"data-needed":passMin(decl,min)&&passMin(b.groundGfaRaw/a.area,min)?"pass":"fail",
    "The all-other-use density branch carries the first-storey non-dwelling minimum of "+min+".");}
  put(densityRule.clause,"Maximum FSR by use class",b.density.cap===null?("use class unresolved; modeled "+R(b.gfaRaw/a.area,3)):
   ("modeled "+R(b.gfaRaw/a.area,3)+" / cap "+b.density.cap),b.density.status==="data-needed"?"data-needed":passMax(b.gfaRaw/a.area,b.density.cap)?"pass":"fail",b.density.branch);
 }
 if(b.scen.comFloors){const fr=rule(form==="r31"?"r31-commercial-unit-frontage":"r32-commercial-unit-frontage");
  put(fr.clause,"Maximum commercial unit frontage",b.commercialUnits+" modeled unit(s); maximum frontage "+b.maxCommercialUnitFrontage+" m / "+fr.effect.max_commercial_unit_frontage_m+" m",
   passMax(b.maxCommercialUnitFrontage,fr.effect.max_commercial_unit_frontage_m)?"pass":"fail","Commercial frontage was divided into equal modeled units for this check.");}
 const hr=rule(form==="r31"?"r31-principal-height":"r32-building-height"),grade=form==="r31"?fact(P,"official_building_grade_plane"):"base-surface";
 put(hr.clause,"Maximum building height",b.topH+" m / "+b.height.cap+" m",
  form==="r31"&&!known(grade)?"data-needed":passMax(b.topH,b.height.cap)?"pass":"fail",
  b.height.branch+(form==="r31"?" Height datum: "+display(grade)+".":""));
 if(form==="r31")put(hr.clause,"Maximum storeys",b.tops.length+" storeys / "+b.height.storeys,
  passMax(b.tops.length,b.height.storeys)?"pass":"fail",b.height.branch);
 if(form==="r31"){
  const band=rule("r31-rear-height-band"),e=band.effect,tall=b.tops.filter(s=>s.top>e.max_height_m),actual=tall.length?Math.min(...tall.map(s=>s.rear)):null;
  put(band.clause,"Rear low height band",actual===null?"no portion exceeds the band height":"closest higher portion is "+R(actual)+" m from the ultimate rear line",
   actual===null||passMin(actual,e.within_ultimate_rear_property_line_m)?"pass":"fail","Portions within "+e.within_ultimate_rear_property_line_m+" m of the ultimate rear line are capped at "+e.max_height_m+" m.");
  const exception=rule("r31-rear-height-cap-exception"),decrease=bool(fact(P,"rear_yard_decrease_under_3_1_2_16_resolved_true"));
  put(exception.clause,"Corner rear-yard decrease / rear-height-band exception",!known(decrease)?"decrease resolution undeclared":decrease?"decrease declared true; interpretation remains uncompiled":"decrease not used",
   !known(decrease)||decrease?"data-needed":"na",!known(decrease)?"The decrease fact is undeclared; the base rear band remains in the conservative massing.":
   decrease?"Trigger fact: a decrease under the linked clause is declared, but its interpretation is uncompiled; the base rear band remains.":"Trigger fact: no linked rear-yard decrease is used, so the exception does not fire.");
 }
 const frontRule=rule(form==="r31"?"r31-front-yard":"r32-front-yard"),frontActual=Math.min(...b.tops.map(s=>s.y0));
 put(frontRule.clause,"Minimum front yard",R(frontActual)+" m / "+frontRule.effect.min_front_yard_m+" m",
  passMin(frontActual,frontRule.effect.min_front_yard_m)?"pass":"fail","Base front-yard rule for the selected regime.");
 for(const edgeName of ["left","right"]){const sr=b.side[edgeName],actual=Math.min(...b.tops.map(s=>edgeName==="left"?s.x0:a.frontage-s.x1));
  put(sr.clause,edgeName[0].toUpperCase()+edgeName.slice(1)+" side yard",sr.status==="not-required"?(actual<=eps?"not required; built to property line":"not required; "+R(actual)+" m supplied by another envelope"):R(actual)+" m / "+sr.req+" m",
   sr.status==="data-needed"?"data-needed":sr.status==="not-required"?"na":passMin(actual,sr.req)?"pass":"fail",sr.branch);}
 const rearGroups=[];
 for(const s of b.tops){const key=s.rearResolution.clause+"|"+s.rearResolution.status+"|"+s.rearResolution.branch+"|"+s.rear;
  let g=rearGroups.find(x=>x.key===key);if(!g){g={key,clause:s.rearResolution.clause,status:s.rearResolution.status,branch:s.rearResolution.branch,items:[]};rearGroups.push(g);}g.items.push(s);}
 for(const g of rearGroups){const actual=Math.min(...g.items.map(s=>s.rear)),req=Math.max(...g.items.map(s=>s.rear));
  put(g.clause,"Rear yard and setback · storey "+g.items.map(s=>s.k).join(", "),R(actual)+" m / "+R(req)+" m",
   g.status==="data-needed"?"data-needed":passMin(actual,req)?"pass":"fail",g.branch);}
 if(form==="r31"){
  const er=b.frontEnvelope,e=er.rule.effect.base_envelope,worst=b.tops.map(s=>({s,allowed:e.vertex_height_m+s.y0/planeRunPerRise(e.plane_angle_from_vertical_deg)})).sort((x,y)=>(y.s.top-y.allowed)-(x.s.top-x.allowed))[0];
  put(er.rule.clause,"Front height envelope",er.apply?("worst modeled top "+worst.s.top+" m / allowed "+R(worst.allowed)+" m"):"exemption fired",
   er.status==="data-needed"?"data-needed":er.status==="exempt"?"na":passMax(worst.s.top,worst.allowed)?"pass":"fail",er.branch);
 }else{
  const er=b.northEnvelope,e=er.rule.effect.envelope;
  put(er.rule.clause,"North-property-line height envelope",er.apply?("envelope modeled from "+er.edges.join(", ")+" edge(s); vertex "+e.vertex_height_m+" m and plane "+e.plane_angle_from_vertical_deg+"° from vertical"):"not triggered",
   er.status==="data-needed"?"data-needed":er.status==="not-applicable"?"na":"pass",er.branch);
 }
 const parkingRule=rule(form==="r31"?"r31-corner-parking-side-setback":"r32-corner-parking-side-setback"),parking=fact(P,"parking_area_geometry"),corner=bool(fact(P,"is_corner"));
 put(parkingRule.clause,"Corner parking-area side setback",!known(parking)?"parking geometry undeclared":parking==="none"?"no parking area":"parking geometry supplied",
  !known(corner)||!known(parking)?"data-needed":!corner||parking==="none"?"na":"data-needed",
  !known(corner)?"Corner status is undeclared.":!corner?"Trigger fact: the site is not a corner.":parking==="none"?"Trigger fact: no parking area is proposed.":"Parking is present; measured parking geometry is not compiled in this massing model.");
 const mixed=useRule("mixed-use-ground-floor-residential-exclusion");
 if(b.scen.comFloors&&b.scen.resFloors)put(mixed.clause,"First-storey residential exclusion",b.groundDepth+" m of modeled non-dwelling ground-floor depth",
  passMin(b.groundDepth,mixed.effect.first_storey_front_depth_m)?"pass":"fail","The modeled ground storey is non-dwelling across its full plate width.");
 const office=useRule("general-office-near-grade-front-zone");
 if(pw.id==="office-uses"){
  const elevation=fact(P,"storey_elevation_relative_to_street_grade_m"),streetCount=fact(P,"site_street_abutment_count"),designation=fact(P,"fronting_street_designation"),limit=office.effect.base_restriction.storey_elevation_within_street_grade_m;
  const unresolved=!known(elevation)||!known(streetCount)||!known(designation);
  put(office.clause,"General-office near-grade front zone",unresolved?"grade or fronting-street fact undeclared":"storey elevation "+elevation+" m from street grade; fronting edge "+display(designation),
   unresolved?"data-needed":elevation<=limit?"fail":"na",unresolved?"The contextual grade/fronting-street bundle is incomplete; no permissive office exception is assumed.":
   elevation<=limit?"Trigger fact: the office storey lies within the near-grade band; the modeled front zone is general office.":"Trigger fact: the office storey lies outside the near-grade band, so the restriction does not fire.");
 }
 const third=useRule("third-floor-dwelling-use-base");
 put(third.clause,"Third-floor dwelling-only base rule",b.tops.length<third.effect.storey?"third floor not present":b.scen.thirdStoreyUse,
  b.tops.length<third.effect.storey?"na":b.scen.thirdStoreyUse===third.effect.permitted_use?"pass":"fail","Mandatory base rule; any Director variation is shown only in the advisory register.");
 const gfaRule=useRule("gross-floor-area-basis");
 put(gfaRule.clause,"Floor-area computation basis",b.gfa+" m² gross to modeled outer limits","na","Mandatory exclusions not itemized; the workbench reports conservative gross floor area.");
 return rows;
}
function geoScreenC2B(P,pw){
 const s=scenarioForPath(pw),b=buildC2B(P,s,pw.form,pw);return b.err?{status:"nofit",note:b.err}:{status:"fit",note:""};
}
function detector(P,pw){
 const form=pw?pw.form:"r31",s=[];
 const q=deriveQualification(P),allFacts=[...new Set(IR.contextual_rules_index.flatMap(id=>(rule(id).context_bundle||{required_facts:[]}).required_facts))];
 const missing=allFacts.filter(name=>{
  if(["edge_adjacent_district_family","adjoins_r_district","lane_intervenes","adjacent_site_yard_type"].includes(name))
   return ["left","right","rear"].some(e=>!known(fact(P,name,e)));
  return !known(fact(P,name));});
 s.push({level:missing.length?"warn":"ok",text:missing.length?missing.length+" contextual fact type(s) remain undeclared; affected checks show Data needed and conservative geometry.":"All contextual fact types are declared for this preset."});
 if(form==="r31")s.push({level:q.status==="data-needed"?"warn":"ok",text:"Section 3.1 qualification: "+(q.value==="unknown"?"Data needed":q.value?"definition facts satisfied":"definition facts not satisfied")+"."});
 const rear=resolveRearLowOverride(P,rearBase({use:"non-dwelling-only",top:CFG.base_datum_m.value},"r31"));
 s.push({level:rear.status==="data-needed"?"warn":"ok",text:rear.branch});
 return s;
}
return{R,area,centroid,edgeInfo,known,fact,rule,useRule,deriveQualification,evalPathway,resolveDensity,
 storeyTops,resolveSide,resolveRearLowOverride,resolveFrontEnvelope,resolveNorthEnvelope,heightResolution,
 scenarioForPath,scenariosFor,buildC2B,checksC2B,geoScreenC2B,detector,IR,CFG};
})();
if(typeof module!=="undefined")module.exports={CORE,DATA};
