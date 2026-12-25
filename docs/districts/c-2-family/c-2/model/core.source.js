const CORE=(()=>{
const R=(v,n=2)=>Math.round(v*10**n)/10**n;
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]],dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const len=a=>Math.hypot(a[0],a[1]);
function area(pts){let s=0;for(let i=0;i<pts.length;i++){const a=pts[i],b=pts[(i+1)%pts.length];s+=a[0]*b[1]-b[0]*a[1];}return Math.abs(s)/2;}
function centroid(pts){let x=0,y=0;pts.forEach(p=>{x+=p[0];y+=p[1];});return[x/pts.length,y/pts.length];}
function distPtSeg(p,a,b){const ab=sub(b,a),t=Math.max(0,Math.min(1,dot(sub(p,a),ab)/dot(ab,ab)));return len(sub(p,[a[0]+ab[0]*t,a[1]+ab[1]*t]));}
function distPtSegP(p,a,b){const ab=sub(b,a),t=Math.max(0,Math.min(1,dot(sub(p,a),ab)/dot(ab,ab)));const q=[a[0]+ab[0]*t,a[1]+ab[1]*t];return[len(sub(p,q)),q];}
function edgeInfo(P){return P.pts.map((a,i)=>{const b=P.pts[(i+1)%P.pts.length];return{i,a,b,len:R(len(sub(b,a))),adj:P.adj[i]};});}

const RULE=Object.fromEntries(DATA.rules.map(r=>[r.id,r]));
const E=id=>RULE[id].effect;
const V=id=>DATA.model_parameters[id].value;
const unknown=v=>v===null||v===undefined||v==="unknown";
const isR=v=>typeof v==="string"&&/^R/i.test(v);
const ruleIds={
 rrtb:{density:"rrtb-density",cornerDensity:"rrtb-density-corner",height:"rrtb-height",rearBand:"rrtb-rear-height-band",front:"rrtb-front-yard",side:"rrtb-side-context",rear:"rrtb-rear-by-use-height",streetwall:"rrtb-streetwall",providedSide:"rrtb-provided-side-yard",cornerSide:"rrtb-corner-side",rearContext:"rrtb-rear-r-side-context",grade:"rrtb-grade-plane"},
 oth:{density:"oth-density-base",height:"oth-height",rearBand:"oth-rear-height-band",front:"oth-front-yard",side:"oth-side-context",rear:"oth-rear-by-use",providedSide:"oth-provided-side-yard",cornerSide:"oth-corner-side",rearContext:"oth-rear-lane-context",grade:"oth-grade-plane"}
};
function makeReg(key){
 const ids=ruleIds[key],h=E(ids.height),band=E(ids.rearBand),front=E(ids.front),side=E(ids.side),rear=E(ids.rear);
 const reg={
  applies_to:DATA.regimes[key].applies_to,
  h:{tall:h.high_branch_max_height_m,low:h.low_branch_max_height_m,f2f:h.floor_to_floor_split_m},
  rearBand:{within:band.within_rear_property_line_m,hMax:band.max_height_m},front:front.min_m,
  side:{adjR_low:side.below_min_m,adjR_hi:side.upper_min_m,splitStorey:side.at_or_above_storey,other:side.no_r_adjacency_required_m,provided:E(ids.providedSide).provided_min_m},
  rear:key==="rrtb"?{nondw_low:rear.non_dwelling_below_min_m,nondw_hi:rear.non_dwelling_at_or_above_min_m,dw:rear.dwelling_min_m,splitHeight:rear.non_dwelling_height_split_m,ctx_nondw:E(ids.rearContext).min_m}:{nondw:rear.non_dwelling_min_m,dw:rear.dwelling_min_m,ctx_nondw:E(ids.rearContext).min_m},
  cl:Object.fromEntries(Object.entries(ids).map(([k,id])=>[k,RULE[id].clause]))
 };
 if(key==="rrtb"){
  const d=E(ids.density),c=E(ids.cornerDensity),sw=E(ids.streetwall);
  reg.fsr=d.max_fsr;reg.groundNonDwellingMin=d.first_storey_street_facing_non_dwelling_fsr_min;
  reg.fsrCorner={v:c.max_fsr,frontMin:c.front_property_line_min_m,areaMin:c.site_area_min_m2};
  reg.st=h.max_storeys;reg.streetwall={v:sw.vertex_height_m,angle:sw.plane_angle_from_vertical_deg,exempt_ns:sw.north_south_street_width_min_m,exempt_any:sw.any_street_width_strictly_greater_m};
 }else reg.fsrBase=E(ids.density).max_fsr;
 return reg;
}
const REG={rrtb:makeReg("rrtb"),oth:makeReg("oth")};

function edgeFact(P,i){
 const c=P.context||{},district=(c.edge_adjacent_district||[])[i],lane=(c.lane_intervenes||[])[i],yard=(c.adjacent_site_yard_type||[])[i];
 const physical=P.adj&&P.adj[i],contradiction=!unknown(lane)&&physical!=="street"&&((physical==="lane")!==(lane===true));
 return{district,lane,yard,physical,contradiction};
}
function sideTrigger(P,i){
 const f=edgeFact(P,i);
 if(f.physical==="street")return{status:"inactive",active:false,reason:"street edge",...f};
 if(f.contradiction)return{status:"unknown",active:false,reason:"physical edge and lane_intervenes contradict",...f};
 if(unknown(f.lane))return{status:"unknown",active:false,reason:"lane_intervenes needed",...f};
 if(f.lane===true)return{status:"inactive",active:false,reason:"lane intervenes",...f};
 if(unknown(f.district))return{status:"unknown",active:false,reason:"adjacent district needed",...f};
 return{status:isR(f.district)?"active":"inactive",active:isR(f.district),reason:isR(f.district)?"R district without an intervening lane":"known non-R district",...f};
}
function rearRSideTrigger(P,i){
 const f=edgeFact(P,i);
 if(f.contradiction)return{status:"unknown",active:false,reason:"physical edge and lane_intervenes contradict",...f};
 if(unknown(f.lane))return{status:"unknown",active:false,reason:"lane_intervenes needed",...f};
 if(f.lane===true)return{status:"inactive",active:false,reason:"lane intervenes",...f};
 if(unknown(f.district))return{status:"unknown",active:false,reason:"adjacent district needed",...f};
 if(!isR(f.district))return{status:"inactive",active:false,reason:"known non-R district",...f};
 if(unknown(f.yard))return{status:"unknown",active:false,reason:"adjacent-site yard type needed",...f};
 return{status:f.yard==="side"?"active":"inactive",active:f.yard==="side",reason:f.yard==="side"?"rear adjoins an R-district side yard without a lane":"R-district edge is not a side yard",...f};
}
function rearLaneTrigger(P,i){
 const f=edgeFact(P,i);
 if(f.contradiction)return{status:"unknown",active:false,reason:"physical edge and lane_intervenes contradict",...f};
 if(unknown(f.lane))return{status:"unknown",active:false,reason:"lane_intervenes needed",...f};
 return{status:f.lane===false?"active":"inactive",active:f.lane===false,reason:f.lane===false?"no intervening lane":"lane intervenes",...f};
}
function ctxOf(P,regKey){
 const a=P.attrs,c=P.context||{},classes=(P.cached&&P.cached.classes)||[];
 const frontIndex=Math.max(0,classes.indexOf("front_street"));
 const rearIndex=(frontIndex+Math.floor(classes.length/2))%classes.length;
 const rightIndex=(frontIndex+1)%classes.length,leftIndex=(frontIndex+classes.length-1)%classes.length;
 const cornerSide=classes[rightIndex]==="side_flanking"?"R":classes[leftIndex]==="side_flanking"?"L":null;
 const sideL=sideTrigger(P,leftIndex),sideR=sideTrigger(P,rightIndex),rearRSide=rearRSideTrigger(P,rearIndex),rearNoLane=rearLaneTrigger(P,rearIndex);
 const sw=a.street_width,swKnown=!unknown(sw),swRule=REG.rrtb.streetwall;
 const exemptSW=swKnown&&(sw>swRule.exempt_any||(sw>=swRule.exempt_ns&&a.street_ns===true));
 const scopedRear=regKey==="rrtb"?[rearRSide]:regKey==="oth"?[rearNoLane]:[rearRSide,rearNoLane];
 const needed=[sideL,sideR,...scopedRear].filter(x=>x.status==="unknown").map(x=>x.reason);
 if(unknown(c.official_building_grade_plane))needed.push("official building-grade plane needed");
 return{sideL,sideR,rearRSide,rearNoLane,adjL:sideL.active,adjRt:sideR.active,rearAdj:rearRSide.active,corner:a.is_corner===true,cornerSide,sw,ns:a.street_ns===true,swKnown,exemptSW,rearIndex,leftIndex,rightIndex,dataNeeded:[...new Set(needed)]};
}

function predicateResult(pr,attrs){
 const value=attrs[pr.attr];
 if(unknown(value))return{status:"unknown",value:"unknown"};
 const pass=pr.op===">="?value>=pr.value:pr.op==="<="?value<=pr.value:pr.op==="=="?value===pr.value:value!==pr.value;
 return{status:pass?"pass":"fail",value};
}
function evalPathway(pw,attrs){
 const fails=[],unknowns=[];
 for(const pr of pw.preds||[]){
  const result=predicateResult(pr,attrs),item={label:DATA.attr_label[pr.attr]||pr.attr,clause:pr.clause,note:pr.label||"",value:result.value,req:pr.op+" "+pr.value};
  if(result.status==="unknown")unknowns.push(item);else if(result.status==="fail")fails.push(item);
 }
 let status;
 if(pw.channel==="legislative")status="legislative";else if(fails.length)status="fail";else if(unknowns.length)status="unknown";else status=pw.channel;
 return{status,fails,unknowns,detail:""};
}
function resolveLegalRegime(P,pw){
 if(pw.legal_regime===null)return{status:"na",regime:null,note:"Policy pathway outside the current C-2 schedule."};
 if(pw.id!=="mxu-rental")return{status:"resolved",regime:"oth",note:"Section 3.2 route."};
 const ev=evalPathway(pw,P.attrs);
 if(ev.status==="unknown")return{status:"unknown",regime:null,note:"Section 3.1 definition facts are incomplete; legal route needs data."};
 if(ev.status==="fail")return{status:"resolved",regime:"oth",note:"Section 3.1 gate failed; the Mixed-Use Residential Building falls through to section 3.2."};
 return{status:"resolved",regime:"rrtb",note:"Every section 3.1 definition fact passed."};
}

function storeyTops(scen){
 const tops=[];let h=V("base_height_offset_m");
 for(let c=0;c<scen.nonDwellingFloors;c++){h+=c===0?scen.groundH:V("upper_non_dwelling_floor_to_floor_m");tops.push({k:tops.length+1,use:"nondw",top:R(h)});}
 for(let r=0;r<scen.residentialFloors;r++){h+=V("residential_floor_to_floor_m");tops.push({k:tops.length+1,use:"dw",top:R(h)});}
 return tops;
}
function buildC2(P,scen,regKey){
 const reg=REG[regKey],ctx=ctxOf(P,regKey),a=P.attrs,w=a.frontage,dLot=a.depth,fy=reg.front,tops=storeyTops(scen);
 if(!tops.length)return{err:"Scenario has no storeys."};
 const topH=tops[tops.length-1].top;
 const per=tops.map(t=>{
  let frontIns=0;
  if(regKey==="rrtb"&&ctx.swKnown&&!ctx.exemptSW){
   const slope=Math.abs(Math.tan(REG.rrtb.streetwall.angle*Math.PI/180));
   frontIns=Math.max(0,R((t.top-REG.rrtb.streetwall.v)/slope-fy));
  }
  const insSide=side=>{
   if(ctx.cornerSide===side)return reg.front;
   const trigger=side==="L"?ctx.sideL:ctx.sideR;
   if(!trigger.active)return reg.side.other;
   return t.k>=reg.side.splitStorey?reg.side.adjR_hi:reg.side.adjR_low;
  };
  let rear;
  if(t.use==="dw")rear=reg.rear.dw;
  else{
   rear=regKey==="rrtb"?(t.top>=reg.rear.splitHeight?reg.rear.nondw_hi:reg.rear.nondw_low):reg.rear.nondw;
   const contextual=regKey==="rrtb"?ctx.rearRSide.active:ctx.rearNoLane.active;
   if(contextual)rear=Math.max(rear,reg.rear.ctx_nondw);
  }
  if(t.top>reg.rearBand.hMax)rear=Math.max(rear,reg.rearBand.within);
  return{...t,frontIns,insL:insSide("L"),insR:insSide("R"),rear:R(rear)};
 });
 const vols=[];
 for(const s of per){
  const last=vols[vols.length-1];
  if(last&&last.frontIns===s.frontIns&&last.insL===s.insL&&last.insR===s.insR&&last.rear===s.rear&&last.use===s.use){last.k1=s.k;last.top=s.top;continue;}
  vols.push({k0:s.k,k1:s.k,use:s.use,top:s.top,bottom:last?last.top:0,frontIns:s.frontIns,insL:s.insL,insR:s.insR,rear:s.rear});
 }
 vols.forEach(v=>{v.x0=R(v.insL);v.x1=R(w-v.insR);v.y0=R(fy+v.frontIns);v.y1=R(dLot-v.rear);v.w=R(v.x1-v.x0);v.d=R(v.y1-v.y0);});
 const cornerRule=REG.rrtb.fsrCorner;
 const cornerCap=ctx.corner&&a.frontage>=cornerRule.frontMin&&a.area>=cornerRule.areaMin;
 const cap=regKey==="rrtb"?(cornerCap?cornerRule.v:REG.rrtb.fsr):REG.oth.fsrBase;
 let raw=0;vols.forEach(v=>{raw+=v.w*v.d*(v.k1-v.k0+1);});
 const f=Math.min(1,(a.area*cap)/raw);
 if(f<1)vols.forEach(v=>{v.d=R(v.d*f);v.y1=R(v.y0+v.d);});
 const bad=vols.find(v=>v.w<V("minimum_viable_plate_width_m")||v.d<V("minimum_viable_plate_depth_m"));
 if(bad)return{err:"Storeys "+bad.k0+"-"+bad.k1+" have no viable plate after envelope insets ("+R(bad.w,1)+" × "+R(bad.d,1)+" m)."};
 let gfa=0,gfaNonDwelling=0,gfaResidential=0;
 vols.forEach(v=>{const ar=v.w*v.d*(v.k1-v.k0+1);gfa+=ar;if(v.use==="nondw")gfaNonDwelling+=ar;else gfaResidential+=ar;});
 const groundVol=vols[0],gfaGroundNonDwelling=groundVol&&groundVol.use==="nondw"?R(groundVol.w*groundVol.d,1):0;
 return{vols,tops:per,topH:R(topH),gfa:R(gfa,1),gfaNonDwelling:R(gfaNonDwelling,1),gfaResidential:R(gfaResidential,1),gfaGroundNonDwelling,groundDepth:groundVol?groundVol.d:0,ctx,scen,siteW:w,dLot,targetFsrCap:cap,regKey};
}

function sideRows(put,reg,ctx,b,ids){
 [["L",ctx.sideL,"Left"],["R",ctx.sideR,"Right"]].forEach(([sd,trigger,name])=>{
  const actual=Math.min(...b.vols.map(v=>sd==="L"?v.x0:R(b.siteW-v.x1)));
  if(ctx.cornerSide===sd){put(RULE[ids.cornerSide].clause,name+" exterior side yard equals front yard","minimum "+actual+" m",actual>=reg.front-V("setback_tolerance_m"));return;}
  if(trigger.status==="unknown"){put(RULE[ids.side].clause,name+" side context","Data needed: "+trigger.reason,false,{review:true,dep:true});return;}
  if(!trigger.active){
   const valid=actual===reg.side.other||actual>=reg.side.provided-V("setback_tolerance_m");
   const clause=actual===reg.side.other?RULE[ids.side].clause:RULE[ids.providedSide].clause;
   put(clause,name+" side (R/no-lane trigger inactive)",actual===reg.side.other?"not required; built to property line":actual+" m provided / ≥ "+reg.side.provided+" m",valid);return;
  }
  const low=Math.min(...b.vols.filter(v=>v.k0<reg.side.splitStorey).map(v=>sd==="L"?v.x0:R(b.siteW-v.x1)).concat([Infinity]));
  const hi=Math.min(...b.vols.filter(v=>v.k1>=reg.side.splitStorey).map(v=>sd==="L"?v.x0:R(b.siteW-v.x1)).concat([Infinity]));
  if(Number.isFinite(low))put(RULE[ids.side].clause+"(a)",name+" side · below storey "+reg.side.splitStorey+" ≥ "+reg.side.adjR_low+" m",low+" m",low>=reg.side.adjR_low-V("setback_tolerance_m"));
  if(Number.isFinite(hi))put(RULE[ids.side].clause+"(b)",name+" side · storey "+reg.side.splitStorey+" and above ≥ "+reg.side.adjR_hi+" m",hi+" m",hi>=reg.side.adjR_hi-V("setback_tolerance_m"));
 });
}
function rearRows(put,reg,ctx,b,regKey,ids){
 const dw=Math.min(...b.vols.filter(v=>v.use==="dw").map(v=>b.dLot-v.y1).concat([Infinity]));
 if(Number.isFinite(dw))put(RULE[ids.rear].clause,"Rear · dwelling portions ≥ "+reg.rear.dw+" m",R(dw)+" m",dw>=reg.rear.dw-V("setback_tolerance_m"));
 const nd=b.vols.filter(v=>v.use==="nondw");if(!nd.length)return;
 const trigger=regKey==="rrtb"?ctx.rearRSide:ctx.rearNoLane;
 if(trigger.status==="unknown"){put(RULE[ids.rearContext].clause,"Rear · contextual trigger","Data needed: "+trigger.reason,false,{review:true,dep:true});return;}
 const checks=nd.map(v=>{
  const base=regKey==="rrtb"?(v.top>=reg.rear.splitHeight?reg.rear.nondw_hi:reg.rear.nondw_low):reg.rear.nondw;
  const req=trigger.active?Math.max(base,reg.rear.ctx_nondw):base;
  return{actual:R(b.dLot-v.y1),req,k0:v.k0,k1:v.k1};
 });
 const clause=trigger.active?RULE[ids.rearContext].clause:RULE[ids.rear].clause;
 const pass=checks.every(x=>x.actual>=x.req-V("setback_tolerance_m"));
 put(clause,"Rear · non-dwelling portions ("+trigger.reason+")",checks.map(x=>"storeys "+x.k0+"-"+x.k1+": "+x.actual+" m / ≥ "+x.req+" m").join("; "),pass);
}
function densityAdvisories(pw,b,siteA){
 const fsr=b.gfa/siteA,first=b.gfaGroundNonDwelling/siteA,out=[];
 const md=RULE["oth-density-md-advisory"],combined=RULE["oth-density-combined-advisory"];
 const density=pw.density||{},advisoryIds=new Set(density.advisory_rule_ids||density.fallback_advisory_rule_ids||[]);
 if(advisoryIds.has(md.id))out.push({cl:md.clause,name:"Director-considered Multiple Dwelling ceiling ≤ "+md.effect.max_fsr.toFixed(2),measured:"proposal FSR "+R(fsr,3)+"; availability requires a Director decision",status:"advisory",eligible:true});
 const eligible=first>=combined.effect.first_storey_street_facing_non_dwelling_fsr_min-V("ratio_tolerance");
 if(advisoryIds.has(combined.id))out.push({cl:combined.clause,name:"Director-considered all-uses-combined ceiling ≤ "+combined.effect.max_fsr.toFixed(2),measured:"first-storey street-facing non-dwelling FSR "+R(first,3)+" / ≥ "+combined.effect.first_storey_street_facing_non_dwelling_fsr_min+"; "+(eligible?"threshold met, Director decision still required":"threshold not met"),status:"advisory",eligible});
 return out;
}
function checksC2(P,pw,b,requestedRegKey){
 const route=resolveLegalRegime(P,pw),regKey=route.regime||requestedRegKey,reg=REG[regKey],ids=ruleIds[regKey],a=P.attrs,ctx=b.ctx||ctxOf(P,regKey),rows=[];
 const put=(cl,name,measured,pass,opts={})=>rows.push({cl,name,measured,pass:!!pass,review:!!opts.review,advisory:!!opts.advisory,na:!!opts.na,dep:!!opts.dep,status:opts.advisory?"advisory":opts.review?"data-needed":opts.na?"na":pass?"pass":"fail"});
 const siteA=a.area,scen=b.scen,hCap=scen.nonDwellingFloors>=1&&scen.groundH>=reg.h.f2f?reg.h.tall:reg.h.low;
 if(pw.id==="mxu-rental"){
  for(const pr of pw.preds){const result=predicateResult(pr,a);put(pr.clause,DATA.attr_label[pr.attr]||pr.attr,result.value==="unknown"?"Data needed":String(result.value),result.status==="pass",{review:result.status==="unknown",dep:result.status==="unknown"});}
 }
 if(regKey==="rrtb"){
  const firstRatio=b.gfaGroundNonDwelling/siteA,cornerRule=REG.rrtb.fsrCorner;
  const corner=ctx.corner&&a.frontage>=cornerRule.frontMin&&siteA>=cornerRule.areaMin&&firstRatio>=REG.rrtb.groundNonDwellingMin-V("ratio_tolerance");
  const cap=corner?cornerRule.v:REG.rrtb.fsr,clause=corner?RULE[ids.cornerDensity].clause:RULE[ids.density].clause;
  put(clause,"FSR ≤ "+cap.toFixed(2)+(corner?" (all corner qualifiers pass)":""),"GFA "+b.gfa+" m² / FSR "+R(b.gfa/siteA,3),b.gfa/siteA<=cap+V("ratio_tolerance"));
  put(RULE[ids.density].clause,"First-storey street-facing non-dwelling FSR ≥ "+REG.rrtb.groundNonDwellingMin,R(firstRatio,3)+" (non-dwelling "+b.gfaGroundNonDwelling+" m²)",firstRatio>=REG.rrtb.groundNonDwellingMin-V("ratio_tolerance"));
  const gradeUnknown=unknown((P.context||{}).official_building_grade_plane);
  put(RULE[ids.height].clause,"Height ≤ "+hCap+" m · ≤ "+reg.st+" storeys",b.topH+" m / "+b.tops.length+" st (ground f2f "+scen.groundH+" m)"+(gradeUnknown?"; official grade plane needed":""),b.topH<=hCap+V("ratio_tolerance")&&b.tops.length<=reg.st,{review:gradeUnknown,dep:gradeUnknown});
  const hiRear=Math.min(...b.vols.filter(v=>v.top>reg.rearBand.hMax).map(v=>v.rear).concat([Infinity]));
  put(RULE[ids.rearBand].clause,"Portions over "+reg.rearBand.hMax+" m clear the rear "+reg.rearBand.within+" m band",Number.isFinite(hiRear)?"closest tall portion "+hiRear+" m from rear line":"no portion over "+reg.rearBand.hMax+" m",hiRear>=reg.rearBand.within-V("ratio_tolerance"));
  if(!ctx.swKnown)put(RULE[ids.streetwall].clause,"Street-wall envelope","Data needed: street width undefined; exemption undecidable",false,{review:true,dep:true});
  else if(ctx.exemptSW)put(RULE[ids.streetwall].clause,"Street-wall envelope","exempt: street "+ctx.sw+" m"+(ctx.ns?" · north-south":""),true);
  else{
   const slope=Math.abs(Math.tan(reg.streetwall.angle*Math.PI/180));
   const worst=b.vols.map(v=>({v,allow:reg.streetwall.v+v.y0*slope,top:v.top})).reduce((m,x)=>x.top-x.allow>m.top-m.allow?x:m);
   put(RULE[ids.streetwall].clause,"Street-wall envelope "+reg.streetwall.v+" m + "+reg.streetwall.angle+"°","top face at "+worst.v.y0+" m → allowed "+R(worst.allow,1)+" m, built "+worst.top+" m",worst.top<=worst.allow+V("ratio_tolerance"));
  }
 }else{
  const fsr=b.gfa/siteA,base=E(ids.density).max_fsr;
  put(RULE[ids.density].clause,"Base density FSR ≤ "+base.toFixed(2)+" (separate from use approval channel)","GFA "+b.gfa+" m² / FSR "+R(fsr,3),fsr<=base+V("ratio_tolerance"));
  densityAdvisories(pw,b,siteA).forEach(x=>put(x.cl,x.name,x.measured,false,{review:true,advisory:true}));
  const gradeUnknown=unknown((P.context||{}).official_building_grade_plane);
  put(RULE[ids.height].clause,"Height ≤ "+hCap+" m","built "+b.topH+" m (ground f2f "+(scen.nonDwellingFloors?scen.groundH:"n/a, dwelling first storey")+")"+(gradeUnknown?"; official grade plane needed":""),b.topH<=hCap+V("ratio_tolerance"),{review:gradeUnknown,dep:gradeUnknown});
  const hiRear=Math.min(...b.vols.filter(v=>v.top>reg.rearBand.hMax).map(v=>v.rear).concat([Infinity]));
  put(RULE[ids.rearBand].clause,"Portions over "+reg.rearBand.hMax+" m clear the rear "+reg.rearBand.within+" m band",Number.isFinite(hiRear)?"closest tall portion "+hiRear+" m from rear line":"no portion over "+reg.rearBand.hMax+" m",hiRear>=reg.rearBand.within-V("ratio_tolerance"));
 }
 put(RULE[ids.front].clause,"Front yard ≥ "+reg.front+" m",b.vols[0].y0+" m",b.vols[0].y0>=reg.front-V("setback_tolerance_m"));
 sideRows(put,reg,ctx,b,ids);rearRows(put,reg,ctx,b,regKey,ids);
 if(pw.form==="rrtb"||pw.form==="mxu"){
  const ground=E("mixed-use-first-storey-depth").minimum_non_residential_depth_m;
  put(RULE["mixed-use-first-storey-depth"].clause,"First-storey non-residential zone depth ≥ "+ground+" m across full width","ground non-residential depth "+b.groundDepth+" m",b.groundDepth>=ground-V("ratio_tolerance"));
 }
 put(RULE["floor-area-inclusion"].clause,"Floor area basis","gross to outer limits; detailed 4.1.2 exclusions and 4.1.3 discretion are declared uncompiled",true,{na:true});
 return rows;
}
function geoScreenC2(P,pw){
 if(!pw.form&&pw.legal_regime===null)return{status:"na",note:"Policy pathway outside the current C-2 schedule; no district form model applies."};
 if(!pw.form)return{status:"unknown",note:"Legal regime "+pw.legal_regime+" is declared; form geometry is Data needed because this typology is uncompiled."};
 const route=resolveLegalRegime(P,pw);if(route.status==="unknown")return{status:"unknown",note:route.note};
 const regKey=route.regime||"oth",sc=DATA.scenarios.find(s=>s.form===pw.form),b=buildC2(P,sc,regKey);
 if(b.err)return{status:"nofit",note:b.err};
 const ctx=b.ctx||ctxOf(P,regKey);if(ctx.dataNeeded.length)return{status:"unknown",note:"Data needed: "+ctx.dataNeeded.join("; ")};
 return{status:"fit",note:""};
}
function detector(P,regKey){
 const a=P.attrs,ctx=ctxOf(P,regKey),sig=[];
 sig.push({lv:"ok",t:"Edge classes: "+(P.cached.provenance||"demo compile")+"; neighbour and lane triggers use the per-edge context bundle."});
 if(unknown(a.street_width))sig.push({lv:"warn",t:"Fronting street width is undefined, so the section "+RULE["rrtb-streetwall"].clause+" exemption needs data."});
 if(unknown(a.in_subarea_A))sig.push({lv:"warn",t:"Sub-area A membership is unverified; the section 3.1 route needs data."});
 if(ctx.dataNeeded.length)sig.push({lv:"warn",t:"Context data needed: "+ctx.dataNeeded.join("; ")+"."});
 const rearActive=regKey==="rrtb"?ctx.rearRSide.active:regKey==="oth"?ctx.rearNoLane.active:ctx.rearRSide.active||ctx.rearNoLane.active;
 if(ctx.sideL.active||ctx.sideR.active||rearActive)sig.push({lv:"ok",t:"One or more clause-backed neighbour/lane predicates are active; the massing uses their scoped setbacks."});
 return sig;
}
return{R,area,centroid,distPtSeg,distPtSegP,edgeInfo,ctxOf,storeyTops,buildC2,checksC2,evalPathway,resolveLegalRegime,densityAdvisories,geoScreenC2,detector,REG,RULE};
})();
if(typeof module!=="undefined")module.exports={CORE,DATA};
