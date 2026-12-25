/* ===== C-2A deterministic core v3: DOM-free.
   Polygon-based: the building footprint is the parcel polygon clipped by per-edge
   setbacks (front / contextual side / rear / flanking street), so ANGLED and CORNER
   lots work — not just axis-aligned rectangles. Numeric storey stack (commercial +
   residential, FSR/height binding), the street-commercial + two-bed
   conditions, balcony + rooftop-mechanical exclusions, a rebuildable spec for the
   live editor, and declarative JIT validators.
   Every zoning NUMBER is read from the IR (DATA.rulepack) / model_config; none are
   literals here (enforced by tests/test_rules.js forbidden-literals guard). ===== */
const CORE=(()=>{
const IR=DATA.rulepack;
const CFG=DATA.model_config||{};
const cfg=(k,d)=>(CFG[k]&&typeof CFG[k].value==="number")?CFG[k].value:d;
const rd=cfg("rounding_digits",2), EPS=cfg("numeric_epsilon",1e-4);
const GROUND_H=cfg("ground_floor_to_floor_m",4.5), RES_FTF=cfg("residential_floor_to_floor_m",3);
const PENT_H=cfg("penthouse_height_m",2.4), PENT_FRAC=cfg("penthouse_plate_fraction",0.22);
const R=(v,n=rd)=>Math.round(v*10**n)/10**n;
const MURB=new Set(["murb-rental","murb-other"]);

/* ---- vector / polygon geometry (ported from the R1-1 engine) ---- */
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]], dot=(a,b)=>a[0]*b[0]+a[1]*b[1], len=a=>Math.hypot(a[0],a[1]);
function area(pts){let s=0;for(let i=0;i<pts.length;i++){const a=pts[i],b=pts[(i+1)%pts.length];s+=a[0]*b[1]-b[0]*a[1];}return Math.abs(s)/2;}
function centroid(pts){let x=0,y=0;pts.forEach(p=>{x+=p[0];y+=p[1];});return[x/pts.length,y/pts.length];}
function bbox(pts){const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);return{minx:Math.min(...xs),maxx:Math.max(...xs),miny:Math.min(...ys),maxy:Math.max(...ys)};}
function rotPts(pts,deg,o){const t=deg*Math.PI/180,c=Math.cos(t),s=Math.sin(t);
 return pts.map(p=>[o[0]+(p[0]-o[0])*c-(p[1]-o[1])*s,o[1]+(p[0]-o[0])*s+(p[1]-o[1])*c]);}
function clipHalf(poly,a,b,off,inPt){                 // clip `poly` to the half-plane `off` inward from edge a-b
 const d=sub(b,a),L=len(d)||1;let n=[-d[1]/L,d[0]/L];
 if(dot(n,sub(inPt,a))<0)n=[-n[0],-n[1]];
 const s=p=>dot(n,sub(p,a))-off, out=[];
 for(let i=0;i<poly.length;i++){
  const P=poly[i],Q=poly[(i+1)%poly.length],sp=s(P),sq=s(Q);
  if(sp>=0)out.push(P);
  if((sp>=0)!==(sq>=0)){const t=sp/(sp-sq);out.push([P[0]+t*(Q[0]-P[0]),P[1]+t*(Q[1]-P[1])]);}}
 return out;}
function pip(pt,poly){let c=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];
 if(((a[1]>pt[1])!==(b[1]>pt[1]))&&pt[0]<(b[0]-a[0])*(pt[1]-a[1])/(b[1]-a[1])+a[0])c=!c;}return c;}
function distPtSeg(p,a,b){const ab=sub(b,a),t=Math.max(0,Math.min(1,dot(sub(p,a),ab)/(dot(ab,ab)||1)));return len(sub(p,[a[0]+ab[0]*t,a[1]+ab[1]*t]));}
function scalePoly(poly,f){const c=centroid(poly);return poly.map(p=>[c[0]+(p[0]-c[0])*f,c[1]+(p[1]-c[1])*f]);}
function translatePoly(poly,dx,dy){return poly.map(p=>[p[0]+dx,p[1]+dy]);}

/* ---- fact resolver ---- */
function known(v){return!(v===null||v===undefined||v==="unknown");}
function fact(P,name){if(P.attrs&&name in P.attrs)return P.attrs[name];if(P.declared&&name in P.declared)return P.declared[name];return undefined;}
function edgeCtx(P,i){return(P.edge_context&&P.edge_context[i])||{};}

/* ---- IR lookups ---- */
function regimeRule(id){return(IR.regimes.all.rules||[]).find(r=>r.id===id);}
function useRule(id){return(IR.use_rules||[]).find(r=>r.id===id);}
function pathway(id){return(IR.pathways||[]).find(p=>p.id===id);}
const GROUND_BAND=()=>useRule("murb-ground-floor-residential-exclusion").effect.first_storey_non_residential_depth_m;
const BALCONY_PCT=()=>useRule("gross-floor-area-basis").effect.exclusion_thresholds_recorded.balcony_pct_of_permitted;
const COMM_MIN_FSR=()=>{const sp=(pathway("murb-rental").fsrCapContext||{}).shared_prerequisite;return sp?sp.condition.value:null;};
const TWO_BED_MIN=()=>{const dc=(pathway("murb-rental").fsrCapContext||{}).declared_conditions;return dc&&dc[0]?dc[0].condition.value:null;};
const FRONT_YARD=()=>regimeRule("front-yard").effect.min_front_yard_m;
const REAR_YARD=()=>regimeRule("rear-yard").effect.min_rear_yard_m;
const NAMED_SIDE=()=>{const b=regimeRule("side-yard-context").effect.branches.filter(x=>x.min_side_yard_m!=null).map(x=>x.min_side_yard_m);return b.length?Math.max(...b):0;};

/* ---- edge classification (front_street / side_flanking / side_interior / rear_lane) ---- */
function classifyEdges(P){
 if(P.classes&&P.classes.length===P.pts.length)return P.classes;
 let seenStreet=false;
 return P.adj.map(a=>{
  if(a==="lane")return"rear_lane";
  if(a==="street"){if(!seenStreet){seenStreet=true;return"front_street";}return"side_flanking";}
  return"side_interior";});
}
function edgeInfo(P){const cls=classifyEdges(P);return P.pts.map((a,i)=>{const b=P.pts[(i+1)%P.pts.length];
 return{i,a,b,len:R(len(sub(b,a))),adj:P.adj?P.adj[i]:null,cls:cls[i]};});}
function frontTheta(P){
 const cls=classifyEdges(P);
 for(let i=0;i<P.pts.length;i++)if(cls[i]==="front_street"){const a=P.pts[i],b=P.pts[(i+1)%P.pts.length];return R(Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI,2);}
 return 0;
}

/* ---- pathway predicate evaluation ---- */
function evalPathway(pw,P){
 const fails=[],unknowns=[];
 for(const pr of(pw.preds||[])){
  const v=fact(P,pr.attr);
  const item={attr:pr.attr,label:(IR.attr_label||{})[pr.attr]||pr.attr,clause:pr.clause,value:known(v)?v:"unknown",req:pr.op+" "+pr.value};
  if(!known(v)){unknowns.push(item);continue;}
  const ok=pr.op==="=="?v===pr.value:pr.op==="!="?v!==pr.value:pr.op===">="?v>=pr.value:pr.op==="<="?v<=pr.value:pr.op===">"?v>pr.value:pr.op==="<"?v<pr.value:false;
  if(!ok)fails.push(item);
 }
 let status;
 if(pw.form==="delegated")status="delegated";else if(fails.length)status="fail";else if(unknowns.length)status="unknown";else status=pw.channel;
 return{status,fails,unknowns};
}

/* ---- density: tenure/corner-conditioned FSR ---- */
function resolveDensity(P,pw){
 if(pw.delegated_form&&pw.delegated_form.fsrCap!=null)return{cap:pw.delegated_form.fsrCap,status:"delegated-form",clause:"2.2.6",note:pw.delegated_form.note||"Form regulated by the R1-1 district."};
 const fx=pw.fsrCapContext;
 if(!fx)return{cap:pw.fsrCap!=null?pw.fsrCap:null,status:pw.fsrCap!=null?"resolved":"delegated",clause:pw.fsrCapClause||"",note:pw.form==="delegated"?"Density delegated to R1-1.":""};
 if(fx.shared_prerequisite){
  const sp=fx.shared_prerequisite,v=fact(P,sp.required_fact);
  if(!known(v))return{cap:sp.when_unknown.fsrCap,status:"data-needed",clause:sp.condition.clause,role:sp.when_unknown.fsrCapRole,note:sp.when_unknown.reason};
  if(!(v>=sp.condition.value-EPS))return{cap:sp.when_known_failed.fsrCap,status:"failed-prerequisite",clause:sp.condition.clause,note:sp.when_known_failed.reason};
 }
 if(fx.corner_bonus_applies){
  const cq=IR.fsr_cases.corner_qualifiers,vals=cq.conditions_all_required.map(c=>{const v=fact(P,c.attr);if(!known(v))return null;
   return c.op===">="?v>=c.value-EPS:c.op==="=="?v===c.value:c.op===">"?v>c.value:v<=c.value;});
  if(vals.includes(null))return{cap:fx.base_cap,status:"data-needed",clause:fx.corner_clause,role:"placeholder",note:"corner-bonus inputs (corner / frontage / area) undeclared"};
  if(vals.every(Boolean))return{cap:fx.corner_cap,status:"resolved-corner",clause:fx.corner_clause,note:"corner-site FSR bonus applied"};
 }
 return{cap:fx.base_cap,status:"resolved",clause:fx.base_clause,note:""};
}

/* ---- height: base vs TOA ---- */
function resolveHeight(P,pw){
 if(pw&&pw.delegated_form&&pw.delegated_form.max_height_m!=null)return{cap:pw.delegated_form.max_height_m,status:"delegated",clause:"2.2.6",note:pw.delegated_form.note};
 const r=regimeRule("height-toa"),base=regimeRule("height-base").effect.max_height_m,v=fact(P,"in_toa");
 for(const br of r.effect.branches){const w=br.when.in_toa;
  if(w==="unknown"&&!known(v))return{cap:br.max_height_m,status:"data-needed",clause:br.clause||r.clause,note:br.reason};
  if(w===true&&v===true)return{cap:br.max_height_m,status:"toa",clause:br.clause};
  if(w===false&&v===false)return{cap:br.max_height_m,status:"base",clause:br.clause};}
 return{cap:base,status:"base",clause:regimeRule("height-base").clause};
}

/* ---- contextual side yard (per edge context) ---- */
function resolveSideCtx(e){
 const r=regimeRule("side-yard-context"),adjoins=e.adjoins_r_district,lane=e.lane_intervenes;
 for(const br of r.effect.branches){const w=br.when;
  if("lane_intervenes"in w&&w.lane_intervenes===true&&lane===true)return{req:0,required:false,status:"resolved",clause:br.clause,note:br.derivation};
  if("adjoins_r_district"in w&&w.adjoins_r_district===true&&"lane_intervenes"in w&&w.lane_intervenes===false&&adjoins===true&&lane===false)return{req:br.min_side_yard_m,required:true,status:"resolved",clause:br.clause};
  if("adjoins_r_district"in w&&w.adjoins_r_district===false&&adjoins===false)return{req:0,required:false,status:"resolved",clause:br.clause};}
 if(!known(adjoins)||(adjoins===true&&!known(lane)))return{req:null,required:"unknown",status:"data-needed",clause:r.clause,note:"neighbour district / lane intervention undeclared; no permissive default"};
 return{req:0,required:false,status:"resolved",clause:r.clause};
}
function resolveSideEdge(P,i){return resolveSideCtx(edgeCtx(P,i));}
/* legacy named-edge accessor kept for tests/back-compat */
function resolveSide(P,name){const idx={left:3,right:1,rear:2}[name];return resolveSideEdge(P,idx!=null?idx:0);}

/* ---- setback per edge, and the setback-clipped buildable polygon ---- */
function sbForEdge(P,i,classes){
 const c=classes[i];
 if(c==="front_street")return FRONT_YARD();
 if(c==="rear_lane")return REAR_YARD();
 if(c==="side_flanking")return 0;
 const s=resolveSideEdge(P,i);
 return s.status==="data-needed"?NAMED_SIDE():(s.req||0);   // conservative when neighbour context unknown
}
function buildablePoly(P){
 const classes=classifyEdges(P),pts=P.pts,ip=centroid(pts);let poly=pts.slice();
 for(let i=0;i<pts.length;i++){poly=clipHalf(poly,pts[i],pts[(i+1)%pts.length],sbForEdge(P,i,classes),ip);if(poly.length<3)return[];}
 return poly;
}
function sideStatus(P){const cls=classifyEdges(P);let dn=false;
 cls.forEach((c,i)=>{if(c==="side_interior"&&resolveSideEdge(P,i).status==="data-needed")dn=true;});return dn?"data-needed":"resolved";}

/* ---- yard measurement: min distance from the building polygon to a parcel edge of a class ---- */
function measureYard(poly,P,classes,cls){
 let m=1e9;const site=P.pts;
 for(let i=0;i<site.length;i++)if(classes[i]===cls){const a=site[i],b=site[(i+1)%site.length];
  for(let k=0;k<poly.length;k++){m=Math.min(m,distPtSeg(poly[k],a,b));
   const q=poly[(k+1)%poly.length];m=Math.min(m,distPtSeg([(poly[k][0]+q[0])/2,(poly[k][1]+q[1])/2],a,b));}}
 return m===1e9?null:R(m);
}
function measureYardEdge(poly,P,i){                 // distance from the building poly to ONE parcel edge (per-edge yards)
 const a=P.pts[i],b=P.pts[(i+1)%P.pts.length];let m=1e9;
 for(let k=0;k<poly.length;k++){m=Math.min(m,distPtSeg(poly[k],a,b));
  const q=poly[(k+1)%poly.length];m=Math.min(m,distPtSeg([(poly[k][0]+q[0])/2,(poly[k][1]+q[1])/2],a,b));}
 return m===1e9?null:R(m);
}

/* ---- storey stack solve (plate = buildable-polygon area) ---- */
function stackDefault(P,pw){
 const dens=resolveDensity(P,pw),ht=resolveHeight(P,pw),poly=buildablePoly(P);
 if(dens.cap==null||poly.length<3)return{dens,ht,poly,spec:null};
 const a=fact(P,"area")||area(P.pts),plate=area(poly),permitted=dens.cap*a;
 const isMurb=MURB.has(pw.id),upperFtf=isMurb?RES_FTF:GROUND_H;
 let com=1,res=0,gfa=plate,h=GROUND_H;
 while(gfa+plate<=permitted+EPS && h+upperFtf<=ht.cap+EPS){if(isMurb)res++;else com++;gfa+=plate;h+=upperFtf;}
 return{dens,ht,poly,spec:{poly,comFloors:com,resFloors:res}};
}
/* ---- rebuild the massing from a (possibly edited) spec ---- */
function rebuild(P,pw,spec){
 const dens=resolveDensity(P,pw),ht=resolveHeight(P,pw),classes=classifyEdges(P);
 if(dens.cap==null)return{err:"No form model (delegated to R1-1 or existing-form continuation).",dens,ht};
 const poly=spec.poly;if(!poly||poly.length<3)return{err:"Setbacks consume the site — no buildable envelope.",dens,ht};
 const a=fact(P,"area")||area(P.pts),plate=area(poly);
 const isMurb=MURB.has(pw.id);
 const com=Math.max(1,Math.round(spec.comFloors)),res=Math.max(0,Math.round(spec.resFloors)),storeys=com+res;
 const heightM=R(com*GROUND_H+res*RES_FTF);
 const comGfa=R(plate*com,1),resGfa=R(plate*res,1),gfa=R(plate*storeys,1),permitted=R(dens.cap*a,1);
 const upperFtf=isMurb?RES_FTF:GROUND_H;
 const nextGfaOver=gfa+plate>permitted+EPS, nextHOver=heightM+upperFtf>ht.cap+EPS;
 const binding=nextGfaOver&&!nextHOver?"FSR":(!nextGfaOver&&nextHOver?"height":nextGfaOver&&nextHOver?"FSR+height":"none");
 const yards={front:measureYard(poly,P,classes,"front_street"),rear:measureYard(poly,P,classes,"rear_lane"),side:measureYard(poly,P,classes,"side_interior")};
 const bandDepth=GROUND_BAND();
 const frontBand={depth:bandDepth,reqComFsr:COMM_MIN_FSR(),reqComGfa:R((COMM_MIN_FSR()||0)*a,1)};
 return{err:null,dens,ht,classes,area:R(a,1),plate:R(plate,1),poly,comFloors:com,resFloors:res,storeys,heightM,groundH:GROUND_H,resFtf:RES_FTF,
  comGfa,resGfa,gfa,permittedGfa:permitted,binding,yards,frontBand,isMurb,theta:frontTheta(P),
  penthouse:{present:storeys>=2&&plate>0,h:PENT_H,frac:PENT_FRAC}};
}
function buildC2A(P,pw){const s=stackDefault(P,pw);if(!s.spec)return{err:s.dens.cap==null?"No form model (delegated / existing-form).":"Setbacks consume the site.",dens:s.dens,ht:s.ht};return rebuild(P,pw,s.spec);}

/* ---- clause checks ---- */
function put(rows,cl,name,measured,pass,dep,na){rows.push({cl,name,measured,pass,dep:!!dep,na:!!na});}
function checksC2A(P,pw,b){
 const rows=[];
 if(b.err){put(rows,"3.1","Massing",b.err,false,false,true);return rows;}
 const a=b.area,fsr=R(b.gfa/a,3),ddep=b.dens.status==="data-needed";
 put(rows,b.dens.clause||"3.1.1","FSR ≤ "+b.dens.cap.toFixed(2)+(b.dens.status==="resolved-corner"?" (corner)":ddep?" (placeholder)":""),
  "GFA "+b.gfa+" m² / FSR "+fsr+" · permitted "+b.permittedGfa+" m²"+(b.binding!=="none"?" · binds on "+b.binding:""),fsr<=b.dens.cap+EPS,ddep);
 const hdep=b.ht.status==="data-needed";
 put(rows,b.ht.clause||"3.1.2.1","Building height ≤ "+b.ht.cap+" m"+(b.ht.status==="toa"?" (TOA)":hdep?" (base; TOA unknown)":""),
  b.heightM+" m · "+b.storeys+" storeys ("+b.comFloors+" commercial @ "+b.groundH+" m + "+b.resFloors+" residential @ "+b.resFtf+" m)",b.heightM<=b.ht.cap+EPS,hdep);
 if(b.isMurb){
  const minFsr=b.frontBand.reqComFsr,comFsr=R(b.comGfa/a,3);
  put(rows,"3.1.1.1","Street commercial FSR ≥ "+minFsr,"ground-floor commercial "+b.comGfa+" m² / FSR "+comFsr,comFsr>=minFsr-EPS);
  if(pw.id==="murb-rental"){const share=fact(P,"two_or_more_bedroom_unit_share_percent"),tb=TWO_BED_MIN(),sdep=!known(share);
   put(rows,"3.1.1.1(a)(ii)","Two-bedroom units ≥ "+tb+"%",sdep?"declared share unknown":share+"% declared",sdep?false:share>=tb-EPS,sdep);}
 }
 const fY=FRONT_YARD();if(b.yards.front!=null)put(rows,regimeRule("front-yard").clause,"Front yard ≥ "+fY+" m",b.yards.front+" m",b.yards.front>=fY-0.05);
 // contextual side yard — evaluated PER interior-side edge (an R-abutting side needs the contextual yard; a non-R side needs none)
 const sideEdges=b.classes.map((c,i)=>c==="side_interior"?i:-1).filter(i=>i>=0);
 if(sideEdges.length){
  let dep=false,required=false,req=0,measuredAtReq=null,ok=true;
  for(const i of sideEdges){const s=resolveSideEdge(P,i);
   if(s.status==="data-needed"){dep=true;continue;}
   if(s.required){required=true;const m=measureYardEdge(b.poly,P,i);if((s.req||0)>=req){req=s.req||0;measuredAtReq=m;}if(m<(s.req||0)-0.05)ok=false;}}
  if(dep)put(rows,regimeRule("side-yard-context").clause,"Side yard (contextual)","Data needed: neighbour district / lane intervention undeclared; no permissive default",false,true);
  else if(required)put(rows,regimeRule("side-yard-context").clause,"Side yard ≥ "+req+" m (adjoins R, no lane)",(measuredAtReq!=null?measuredAtReq:0)+" m"+(sideEdges.length>1?" (binding interior side)":""),ok);
  else put(rows,regimeRule("side-yard-context").clause,"Side yard not required","no R-district adjacency without a lane; commercial may build to the interior side line",true,false,true);
 }
 const rY=REAR_YARD();if(b.yards.rear!=null)put(rows,regimeRule("rear-yard").clause,"Rear yard ≥ "+rY+" m",b.yards.rear+" m",b.yards.rear>=rY-0.05);
 if(b.isMurb)put(rows,useRule("murb-ground-floor-residential-exclusion").clause,"Ground-floor non-residential band "+b.frontBand.depth+" m (full width)",
  "front "+b.frontBand.depth+" m of storey 1 non-residential (except entrances). Layout-level; not massing-checked.",true,false,true);
 put(rows,"4.1.2(a)","Balcony/deck FSR exclusion ≤ "+(BALCONY_PCT()*100)+"%","exclusions capped at "+(BALCONY_PCT()*100)+"% of permitted floor area; balconies unenclosed for the life of the building.",true,false,true);
 if(b.penthouse.present)put(rows,"4.1.2(c)","Rooftop mechanical excluded from FSR","penthouse (mechanical) shown above the roof; excluded from floor-area per 4.1.2(c).",true,false,true);
 return rows;
}

/* ---- geometry screen ---- */
function geoScreenC2A(P,pw){
 if(pw.renders_as)pw=pathway(pw.renders_as)||pw;   // lock-off etc. render as their host MURB
 if(pw.form==="delegated"&&!pw.delegated_form)return{status:"na",note:"Regulated by the R1-1 district."};
 if(pw.form===null)return{status:"na",note:"Existing-form continuation; no new-build form model."};
 const poly=buildablePoly(P);
 if(poly.length<3)return{status:"nofit",note:"Setbacks consume the site."};
 return{status:sideStatus(P)==="data-needed"?"locked":"fit",note:sideStatus(P)==="data-needed"?"Side yard awaits neighbour context.":""};
}

/* ---- novelty detector + JIT ---- */
function detector(P,pw){
 const sig=[],cls=classifyEdges(P);
 if(!known(fact(P,"in_toa")))sig.push({lv:"warn",t:"TOA layer unknown; height capped at base "+regimeRule("height-base").effect.max_height_m+" m (3.1.2.6)."});
 cls.forEach((c,i)=>{if(c==="side_interior"&&!known(edgeCtx(P,i).adjoins_r_district))sig.push({lv:"warn",t:"Edge "+(i+1)+" (interior side): R-district adjacency undeclared (3.1.2.3 side yard)."});});
 if(pw.fsrCapContext&&pw.fsrCapContext.shared_prerequisite&&!known(fact(P,"first_storey_street_facing_non_dwelling_fsr")))
  sig.push({lv:"warn",t:"First-storey street-facing non-dwelling FSR undeclared (3.1.1.1); density is a placeholder."});
 if(!sig.length)sig.push({lv:"ok",t:"All contextual facts declared; density, height and side yard fully resolved."});
 return sig;
}
function jitAmbiguities(P,pw){
 const out=[],cls=classifyEdges(P),streets=cls.filter(c=>c==="front_street"||c==="side_flanking").length;
 if(fact(P,"is_corner")===true||streets>1)out.push({id:"street-facing",clause:"3.1.1.1(a)(i)",
  title:"“Facing the street” is undefined for the "+COMM_MIN_FSR()+" first-storey commercial FSR on a corner/multi-street lot",
  detail:"Two or more street frontages exist; the schedule does not say which frontage(s), or how much length, the required non-dwelling ground floor must face."});
 cls.forEach((c,i)=>{if(c==="side_interior"&&edgeCtx(P,i).adjoins_r_district==="unknown")out.push({id:"adjoins-"+i,clause:"3.1.2.3",
  title:"“Adjoins” an R district is undeclared on interior-side edge "+(i+1),
  detail:"Point-touching and lane-separated parcels make the R-district side-yard trigger ambiguous; declare or interpret."});});
 return out;
}
const FRONTAGE_METHODS=["sum","max","chord"];
function validateInterp(j,P){
 if(!j||typeof j!=="object")return{ok:false,error:"no JSON object"};
 const n=P.pts.length,ok=["front_street","side_flanking","side_interior","rear_lane"];
 if(!Array.isArray(j.edge_classes)||j.edge_classes.length!==n)return{ok:false,error:"edge_classes must have "+n+" entries"};
 if(!j.edge_classes.every(c=>ok.includes(c)))return{ok:false,error:"illegal edge class value"};
 if(!j.edge_classes.includes("front_street"))return{ok:false,error:"at least one edge must be front_street"};
 if(!FRONTAGE_METHODS.includes(j.frontage_method))return{ok:false,error:"frontage_method must be one of "+FRONTAGE_METHODS.join("|")};
 const c=Number(j.confidence);if(!(c>=0&&c<=1))return{ok:false,error:"confidence must be 0..1"};
 return{ok:true};
}
function computeFrontage(pts,frontIdx,method){
 if(!frontIdx||!frontIdx.length)return null;
 const seg=i=>{const a=pts[i],b=pts[(i+1)%pts.length];return Math.hypot(b[0]-a[0],b[1]-a[1]);};
 if(method==="max")return R(Math.max(...frontIdx.map(seg)),2);
 if(method==="chord"){const a=pts[frontIdx[0]],b=pts[(frontIdx[frontIdx.length-1]+1)%pts.length];return R(Math.hypot(b[0]-a[0],b[1]-a[1]),2);}
 return R(frontIdx.reduce((s,i)=>s+seg(i),0),2);
}
/* Split a footprint polygon into front / rear sub-polygons by a line parallel to the
   front edge at `frac` of the depth — used to draw the guideline step-back overlay. */
function frontSplit(P,poly,frac){
 const cls=classifyEdges(P);let fi=cls.indexOf("front_street");if(fi<0)fi=0;
 const a=P.pts[fi],b=P.pts[(fi+1)%P.pts.length],ip=centroid(P.pts);
 const d=sub(b,a),L=len(d)||1;let n=[-d[1]/L,d[0]/L];if(dot(n,sub(ip,a))<0)n=[-n[0],-n[1]];
 let maxd=0;poly.forEach(p=>{maxd=Math.max(maxd,dot(n,sub(p,a)));});
 const off=maxd*frac,S=p=>dot(n,sub(p,a))-off;
 const clip=near=>{const out=[];for(let i=0;i<poly.length;i++){const p=poly[i],q=poly[(i+1)%poly.length];
  let sp=S(p),sq=S(q);if(near){sp=-sp;sq=-sq;}
  if(sp>=0)out.push(p);
  if((sp>=0)!==(sq>=0)){const t=sp/(sp-sq);out.push([p[0]+t*(q[0]-p[0]),p[1]+t*(q[1]-p[1])]);}}return out;};
 return{front:clip(true),rear:clip(false)};
}
function acceptFrontage(val,P,frontIdx){
 const arc=frontIdx.reduce((s,i)=>{const q1=P.pts[i],q2=P.pts[(i+1)%P.pts.length];return s+Math.hypot(q2[0]-q1[0],q2[1]-q1[1]);},0);
 return{ok:typeof val==="number"&&isFinite(val)&&val>1&&val<=arc*1.05,arc:R(arc,2)};
}

return{R,area,centroid,bbox,rotPts,pip,distPtSeg,scalePoly,translatePoly,known,fact,edgeCtx,
 regimeRule,useRule,pathway,classifyEdges,edgeInfo,frontTheta,buildablePoly,measureYard,
 evalPathway,resolveDensity,resolveHeight,resolveSide,resolveSideEdge,stackDefault,rebuild,buildC2A,checksC2A,
 geoScreenC2A,detector,jitAmbiguities,validateInterp,computeFrontage,acceptFrontage,frontSplit,
 measureYardEdge,IR,CFG,GROUND_H,RES_FTF};
})();
if(typeof module!=="undefined")module.exports={CORE,DATA};
