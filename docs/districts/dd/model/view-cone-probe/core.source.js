/* ===== DD probe deterministic core. Verdict types: PASS/FAIL (measured), ELIGIBLE
   (within a discretionary ceiling - never PASS), REVIEW (unknown input), ADVISORY
   (guideline tier), PROCESS (who decides), N/A (declared basis). Rows carry tier and
   a decl flag when the source is a declared map reading rather than fetched text. ===== */
const DATA=/*__DATA__*/null;
const CORE=(()=>{
const R=(v,n=2)=>Math.round(v*10**n)/10**n;
const FA=DATA.fsr_areas,HA=DATA.h_areas,CB=DATA.cone_bonus,DL=DATA.daylight,RC=DATA.res_cap;
function mkRow(cl,name,measured,badge,tier,o){o=o||{};
 return{cl,name,measured,badge,tier,decl:!!o.decl,note:o.note||""};}
/* --- plan-geometry helpers for site-mode parcels (rings in the local frame).
   Exact polygon intersection: vertex containment both ways plus edge crossing;
   convexity is not assumed. --- */
function pip(pt,poly){let c=false;
 for(let i=0,j=poly.length-1;i<poly.length;j=i++){
  const xi=poly[i][0],yi=poly[i][1],xj=poly[j][0],yj=poly[j][1];
  if(((yi>pt[1])!==(yj>pt[1]))&&pt[0]<(xj-xi)*(pt[1]-yi)/(yj-yi)+xi)c=!c;}
 return c;}
function orient(a,b,c){return(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);}
function onSeg(a,b,p){return Math.min(a[0],b[0])-1e-9<=p[0]&&p[0]<=Math.max(a[0],b[0])+1e-9&&
 Math.min(a[1],b[1])-1e-9<=p[1]&&p[1]<=Math.max(a[1],b[1])+1e-9;}
function segsIntersect(a,b,c,d){
 const o1=orient(a,b,c),o2=orient(a,b,d),o3=orient(c,d,a),o4=orient(c,d,b);
 if(((o1>0&&o2<0)||(o1<0&&o2>0))&&((o3>0&&o4<0)||(o3<0&&o4>0)))return true;
 if(Math.abs(o1)<1e-9&&onSeg(a,b,c))return true;
 if(Math.abs(o2)<1e-9&&onSeg(a,b,d))return true;
 if(Math.abs(o3)<1e-9&&onSeg(c,d,a))return true;
 if(Math.abs(o4)<1e-9&&onSeg(c,d,b))return true;
 return false;}
function polysIntersect(A,B){
 if(A.some(p=>pip(p,B))||B.some(p=>pip(p,A)))return true;
 for(let i=0;i<A.length;i++)for(let j=0;j<B.length;j++)
  if(segsIntersect(A[i],A[(i+1)%A.length],B[j],B[(j+1)%B.length]))return true;
 return false;}
function distPtSeg(p,a,b){
 const abx=b[0]-a[0],aby=b[1]-a[1];
 const t=Math.max(0,Math.min(1,((p[0]-a[0])*abx+(p[1]-a[1])*aby)/(abx*abx+aby*aby||1e-12)));
 return Math.hypot(p[0]-(a[0]+abx*t),p[1]-(a[1]+aby*t));}
function polyDist(A,B){
 if(polysIntersect(A,B))return 0;
 let d=Infinity;
 for(const p of A)for(let j=0;j<B.length;j++)d=Math.min(d,distPtSeg(p,B[j],B[(j+1)%B.length]));
 for(const p of B)for(let j=0;j<A.length;j++)d=Math.min(d,distPtSeg(p,A[j],A[(j+1)%A.length]));
 return d;}
function rectRing(x,y,w,d){return[[x,y],[x+w,y],[x+w,y+d],[x,y+d]];}
/* massing: podium (lot-line) + tower */
function build(P,s){
 const a=P.attrs;
 const pod=s.pod,tw=s.tw,pw=s.plate[0],pd=s.plate[1];
 const fw=a.frame_w!==undefined?a.frame_w:a.frontage,fd=a.frame_d!==undefined?a.frame_d:a.depth;
 const px=s.px!==undefined?s.px:R((fw-pw)/2),py=s.py!==undefined?s.py:R((fd-pd)/2);
 const AS=DATA.assumptions;
 const podH=R(pod*AS.podium_f2f_m),twH=R(tw*AS.tower_f2f_m),top=R(podH+(tw>0?twH:0));
 const gfa=R(a.area*pod+(tw>0?pw*pd*tw:0),1);
 return{pod,tw,pw,pd,px,py,podH,top,gfa,fsr:R(gfa/a.area,3),
  topGeo:a.ground_geodetic===null||a.ground_geodetic===undefined?null:R(a.ground_geodetic+top,1),
  resShare:s.resShare!==undefined?s.resShare:0.0,
  retailPct:s.retailPct!==undefined?s.retailPct:30};}
/* FSR ceiling for the parcel's declared area letter, plus the selected channel.
   Every threshold reads from DATA; unresolved site facts (frontage, corner
   status) surface as Data-needed notes and never satisfy a gate. */
function fsrCeil(P,ch){
 const A=FA[P.attrs.fsr_area];let base=A.fsr!==undefined?A.fsr:A.fsr_nonres;
 let cl="3.1 area "+P.attrs.fsr_area,notes=[],extra=0,uncond;
 const unknown=v=>v===null||v===undefined;
 if(ch==="social"&&A.social_fsr){base=A.social_fsr;notes.push("at least 67 percent of residential floor area must be social housing (3.2(b))");}
 if(ch==="bigsite"&&A.bigsite_fsr){
  const BS=DATA.bigsite;
  if(unknown(P.attrs.frontage_ft)||P.attrs.is_corner===null)
   notes.push("Data needed: "+(P.attrs.is_corner===null?"corner status unresolved":"frontage unresolved")+" - the big-site thresholds ("+BS.cl+") cannot be tested");
  else{
   const T=P.attrs.is_corner?BS.corner:BS.interior;
   const q=P.attrs.frontage_ft>=T.frontage_ft&&P.attrs.area_sf>=T.area_sf;
   if(q){base=A.bigsite_fsr;notes.push("big-site thresholds met ("+BS.cl.split(" ")[0]+")");}
   else notes.push("site does not meet the big-site thresholds: "+P.attrs.frontage_ft+" ft frontage, "+P.attrs.area_sf+" sf (needs "+T.frontage_ft+" ft + "+T.area_sf+" sf "+(P.attrs.is_corner?"corner":"interior")+")");}}
 if(ch==="c2rental"){
  const FM=RC.c2_uplift.frontage_max_m;
  if(P.attrs.fsr_area!=="C2")notes.push("C2 dwelling-density pathway requires area C2 and frontage no greater than "+FM+" m");
  else if(unknown(P.attrs.frontage))notes.push("Data needed: frontage unresolved - the "+FM+" m gate ("+RC.c2_uplift.cl+") cannot be tested");
  else if(P.attrs.frontage<=FM){uncond=base;base=RC.c2_uplift.v;cl=RC.c2_uplift.cl+" area C2";notes.push("frontage gate met; tenure gate remains a declared input");}
  else notes.push("C2 dwelling-density pathway requires area C2 and frontage no greater than "+FM+" m");}
 if(ch==="transfer"){
  const cap=(DATA.channels.find(c=>c.id==="heritage_transfer")||{}).cap_pct;
  extra=base*cap;notes.push("heritage floor space transfer, max +"+R(cap*100,0)+"% (3.14)");}
 return{base:R(base,2),ceil:R(base+extra,2),cl,notes,channel:ch||"none",
  uncond:uncond===undefined?null:R(uncond+extra,2)};}
/* Full plate-versus-parcel coverage with a fixed 0.01 m tolerance: the plate is
   shrunk by the tolerance, then it must have (a) all corners inside the ring,
   (b) no edge crossing the ring boundary, and (c) no ring vertex inside it.
   This holds for concave rings; corner sampling alone does not. */
const PLACEMENT_TOL_M=0.01;
function plateInsideRing(px,py,pw,pd,ring){
 const t=PLACEMENT_TOL_M;
 const sp=rectRing(px+t,py+t,Math.max(0.001,pw-2*t),Math.max(0.001,pd-2*t));
 if(!sp.every(q=>pip(q,ring)))return false;
 for(let i=0;i<sp.length;i++)for(let j=0;j<ring.length;j++)
  if(segsIntersect(sp[i],sp[(i+1)%sp.length],ring[j],ring[(j+1)%ring.length]))return false;
 for(const v of ring)if(pip(v,sp))return false;
 return true;}
function placementRows(P,b){
 if(!P.polygon||b.tw===0)return[];
 const inside=plateInsideRing(b.px,b.py,b.pw,b.pd,P.polygon);
 return[mkRow("parcel fabric","Tower plate "+(inside?"within":"extends beyond")+" the parcel boundary",
  b.pw+" x "+b.pd+" m plate at ("+b.px+", "+b.py+") on the "+P.attrs.area+" m2 parcel ring",
  inside?"PASS":"FAIL","measured",
  {note:"plan geometry: CoV property-parcel-polygons; coverage test (corners, edge crossings, ring vertices) at "+PLACEMENT_TOL_M+" m tolerance"})];}
function useGate(P,b){
 const rows=[];
 if(P.site){
  const rg=DATA.use_regimes&&P.attrs.fsr_area?DATA.use_regimes[P.attrs.fsr_area]:null;
  if(!rg){rows.push(mkRow("ODP 1","Use rules route by the ODP Map 1 area letter",
   "Data needed: declare the Map 1 letter (official map geometry is not open data)","REVIEW","measured",{decl:true}));
   return rows;}
  if(b.resShare>0&&rg.dwelling==="not_listed")
   rows.push(mkRow(rg.cl,"Dwelling Uses are not in the permitted-use list for area "+P.attrs.fsr_area,
    R(b.resShare*100)+" percent of floor area is residential","FAIL","measured",
    {decl:true,note:"the area letter is declared; the section 1 use list is verbatim"}));
  if(b.resShare>0&&rg.dwelling==="existing_2015")
   rows.push(mkRow(rg.cl,"Area E: only dwelling uses existing as of March 26, 2015 may be permitted",
    R(b.resShare*100)+" percent of floor area is residential; existing-dwelling status is a site fact","REVIEW","measured",{decl:true}));
  rows.push(mkRow(rg.cl,"Listed uses in area "+P.attrs.fsr_area+" may be permitted subject to DP Board conditions",
   (rg.uses||[]).length+" use rows; see the use panel","PROCESS","process"));
  return rows;}
 const u=DATA.uses[P.id]||[];
 const res=u.find(x=>x[0]==="res");
 if(b.resShare>0&&res&&res[2]===false)
  rows.push(mkRow("ODP 1.1","Dwelling uses in area "+P.attrs.fsr_area+" (CBD core): not in the permitted list",
   R(b.resShare*100)+" percent of floor area is residential","FAIL","measured",{decl:true}));
 u.forEach(x=>{if(x[2]===null)rows.push(mkRow("ODP 1","Use requires DP Board determination: "+x[1],"conditions in the section","PROCESS","process"));});
 return rows;}
function fsrRows(P,b,ch){
 const rows=[],a=P.attrs;
 if(!a.fsr_area||!FA[a.fsr_area]){
  rows.push(mkRow("ODP 3.1","Density rules route by the ODP Map 1 area letter",
   "Data needed: declare the Map 1 letter (official map geometry is not open data)","REVIEW","measured",{decl:true}));
  return rows;}
 const f=fsrCeil(P,ch);
 const ok=b.fsr<=f.ceil+1e-4;
 /* a ceiling raised only by an unverified tenure instrument must never be the
    displayed eligibility basis: below the unconditioned ceiling the row is
    ELIGIBLE against that unconditioned value (the gated pathway is a note);
    inside the gated band it is REVIEW until the instrument is real */
 const underUncond=ok&&f.uncond!==null&&b.fsr<=f.uncond+1e-4;
 const tenureBand=ok&&f.uncond!==null&&b.fsr>f.uncond+1e-4;
 const dispCeil=underUncond?f.uncond:f.ceil;
 const dispCl=underUncond?"3.1 area "+a.fsr_area:f.cl;
 rows.push(mkRow(dispCl,
  tenureBand?"Total FSR "+b.fsr.toFixed(2)+" above "+f.uncond.toFixed(2)+": the "+f.ceil.toFixed(2)+" ceiling applies only if the tenure gate is verified"
   :"Total FSR within the discretionary ceiling "+dispCeil.toFixed(2)+(f.channel!=="none"&&!underUncond?" ("+f.channel+" channel)":""),
  tenureBand?"tenure (100 percent secured rental or at least 67 percent social housing) is a securing instrument, not compiled"
   :"GFA "+b.gfa+" m2 / FSR "+b.fsr.toFixed(2)+" on "+a.area+" m2",
  tenureBand?"REVIEW":(ok?"ELIGIBLE":"FAIL"),
  tenureBand?"measured":(ok?"eligible":"measured"),
  {decl:true,note:tenureBand?"GFA "+b.gfa+" m2 / FSR "+b.fsr.toFixed(2)+" on "+a.area+" m2"
   :(ok?"a ceiling to seek under, never an entitlement; DP Board decides"+(underUncond?"; a tenure-gated pathway to "+f.ceil.toFixed(2)+" exists ("+RC.c2_uplift.cl+")":"")
    :f.notes.join("; "))}));
 if(ch==="social")rows.push(mkRow("3.2(b)","Social-housing pathway requires at least 67 percent of residential floor area as social housing",
  "tenure mix is declared in this probe","REVIEW","measured",{decl:true,note:"verify the proposal and securing instruments"}));
 if(ch==="c2rental")rows.push(mkRow("3.2(a)","C2 dwelling-density pathway requires 100 percent secured rental tenure or at least 67 percent social housing",
  "tenure mix is declared in this probe","REVIEW","measured",{decl:true,note:"verify the proposal and securing instruments"}));
 if(ch==="transfer")rows.push(mkRow("3.14","Heritage transfer requires transferable donor floor space and the current Transfer of Density Policy route",
  "donor ledger not compiled","PROCESS","process"));
 const A=FA[a.fsr_area];
 if(A.nonres_min&&b.resShare>0){
  const nr=R(b.fsr*(1-b.resShare),2);
  rows.push(mkRow("3.1 "+a.fsr_area,"Non-residential floor space at least FSR "+A.nonres_min.toFixed(2),
   "non-residential FSR "+nr.toFixed(2),nr>=A.nonres_min-1e-4?"PASS":"FAIL","measured",{decl:true}));}
 /* use-scoped caps: the scheme carries no office/institutional/cultural/hotel
    floor-area breakdown, so these caps cannot be measured - honest REVIEW,
    never a verdict from an invented use mix */
 [["office_max","Office floor space at most FSR "],
  ["office_inst_cult_max","Office, institutional and cultural combined at most FSR "],
  ["office_inst_cult_hotel_max","Office, institutional, cultural and hotel combined at most FSR "]].forEach(([k,label])=>{
  if(A[k]!==undefined)
   rows.push(mkRow("3.1 "+a.fsr_area,label+A[k].toFixed(2),
    "Data needed: the scheme has no use-area breakdown; this cap cannot be measured here","REVIEW","measured",{decl:true}));});
 if(b.resShare>0&&!RC.exempt.includes(a.fsr_area)){
  const rf=R(b.fsr*b.resShare,2);
  const FM=RC.c2_uplift.frontage_max_m;
  const c2Path=ch==="c2rental"&&a.fsr_area==="C2";
  const gateKnown=a.frontage!==null&&a.frontage!==undefined;
  if(c2Path&&!gateKnown)
   rows.push(mkRow(RC.c2_uplift.cl,"Residential FSR cap: the "+RC.c2_uplift.v.toFixed(2)+" pathway needs the site frontage ("+FM+" m gate)",
    "Data needed: frontage unresolved (declarable)","REVIEW","measured",{decl:true}));
  else if(c2Path&&a.frontage<=FM){
   if(rf<=RC.v+1e-4)
    rows.push(mkRow(RC.cl,"Residential FSR at most "+RC.v.toFixed(2),
     "residential FSR "+rf.toFixed(2)+" (within the base cap; the 3.2(a) uplift is not needed)","PASS","measured"));
   else if(rf<=RC.c2_uplift.v+1e-4)
    rows.push(mkRow(RC.c2_uplift.cl,"Residential FSR "+rf.toFixed(2)+" above "+RC.v.toFixed(2)+": the "+RC.c2_uplift.v.toFixed(2)+" cap applies only if the tenure gate is verified",
     "tenure (100 percent secured rental or at least 67 percent social housing) is a securing instrument, not compiled","REVIEW","measured",{decl:true}));
   else
    rows.push(mkRow(RC.c2_uplift.cl,"Residential FSR at most "+RC.c2_uplift.v.toFixed(2)+" even with the tenure gate",
     "residential FSR "+rf.toFixed(2),"FAIL","measured"));}
  else
   rows.push(mkRow(RC.cl,"Residential FSR at most "+RC.v.toFixed(2),
    "residential FSR "+rf.toFixed(2),rf<=RC.v+1e-4?"PASS":"FAIL","measured"));}
 return rows;}
function heightRows(P,b){
 const rows=[];
 if(!P.attrs.h_area||!HA[P.attrs.h_area]){
  rows.push(mkRow("ODP 4.2","Basic height routes by the ODP Map 3 height area",
   "Data needed: declare the Map 3 height area (official map geometry is not open data)","REVIEW","measured",{decl:true}));
  return rows;}
 const h=HA[P.attrs.h_area];
 const basic=h.basic!==null&&h.basic!==undefined?h.basic:P.figure1_declared;
 const declBasic=h.basic===null||h.basic===undefined;
 if(basic===null||basic===undefined){
  rows.push(mkRow("4.2 Table 1 area "+P.attrs.h_area,"Basic maximum is the Figure 1 planes (a graphic)",
   "Data needed: declare the Figure 1 street-wall plane height for this parcel","REVIEW","measured",{decl:true}));
  return rows;}
 if(b.top<=basic+1e-4)
  rows.push(mkRow("4.2 Table 1 area "+P.attrs.h_area,"Height within the basic maximum "+basic+" m"+(declBasic?" (Figure 1 planes, declared)":""),
   b.top+" m structure","PASS","measured",{decl:true}));
 else if(h.inc&&b.top<=h.inc+1e-4){
  rows.push(mkRow("4.2 Table 1 area "+P.attrs.h_area,"Height above basic "+basic+" m, within the increased maximum "+h.inc+" m",
   b.top+" m structure","ELIGIBLE","eligible",{decl:true,note:h.inc_cond}));
  if(h.inc_process!==false)rows.push(mkRow("4.3","DP Board must consider the criteria before any increase",
   "site, context, views, overshadowing, open space, design, advisory submissions","PROCESS","process"));}
 else rows.push(mkRow("4.2 Table 1 area "+P.attrs.h_area,"Height exceeds "+(h.inc?("the increased maximum "+h.inc+" m"):("the maximum "+basic+" m (no increase column)")),
   b.top+" m structure","FAIL","measured",{decl:true}));
 return rows;}
/* cone: site parcels carry the real plan polygon (open data) in the local frame;
   demo parcels keep the declared half-plane with bearing. The ceiling is a
   horizontal geodetic plane in both cases (PVG mechanics). */
function inCone(P,c,x,y){
 if(c.ringLocal)return pip([x,y],c.ringLocal);
 const th=c.bearing*Math.PI/180,w=P.attrs.frontage;
 return ((y-c.edge_offset)*Math.cos(th)-(x-w/2)*Math.sin(th))>0;}
function coneRows(P,b){
 const rows=[];
 (P.cones||[]).forEach(c=>{
  const sitePlan=!!(c.ringLocal&&P.polygon);
  let towerIn,podIn;
  if(sitePlan){
   towerIn=b.tw>0&&polysIntersect(rectRing(b.px,b.py,b.pw,b.pd),c.ringLocal);
   podIn=polysIntersect(P.polygon,c.ringLocal);}
  else{
   const corners=[[b.px,b.py],[b.px+b.pw,b.py],[b.px,b.py+b.pd],[b.px+b.pw,b.py+b.pd]];
   towerIn=b.tw>0&&corners.some(q=>inCone(P,c,q[0],q[1]));
   podIn=[[0,0],[P.attrs.frontage,0],[0,P.attrs.depth],[P.attrs.frontage,P.attrs.depth]].some(q=>inCone(P,c,q[0],q[1]));}
  const planNote=sitePlan?"plan extent: open-data view-cones polygon":"";
  const inPlan=towerIn||podIn;
  if(c.ceiling_geodetic===null||c.ceiling_geodetic===undefined){
   const label0="View "+c.id+" ("+c.origin+" to "+c.subject+")";
   if(!inPlan)rows.push(mkRow("PVG/ODP 4.4",label0,"no part of the scheme is inside the cone plan","PASS","measured",
    sitePlan?{note:planNote}:{decl:true}));
   else rows.push(mkRow("PVG/ODP 4.4",label0+": the scheme is inside the cone plan",
    "Data needed: geodetic ceiling is a declared input (the open-data cone polygons carry no heights; official numbers live in the City GIS/survey view model)",
    "REVIEW","measured",{decl:true,note:planNote}));
   return;}
  if(inPlan&&(P.attrs.ground_geodetic===null||P.attrs.ground_geodetic===undefined)){
   rows.push(mkRow("PVG/ODP 4.4","View "+c.id+" ("+c.origin+" to "+c.subject+")",
    "Data needed: ground elevation unresolved, so the geodetic top of the scheme cannot be measured","REVIEW","measured",{decl:true}));
   return;}
  const topGeo=towerIn?b.topGeo:(podIn?R(P.attrs.ground_geodetic+b.podH,1):null);
  const ceil=c.ceiling_geodetic,band=R(ceil*(1+CB.pct),1);
  const label="View "+c.id+" ("+c.origin+" to "+c.subject+"): geodetic ceiling "+ceil+" m";
  if(topGeo===null)rows.push(mkRow("PVG/ODP 4.4",label,"no part of the scheme is inside the cone plan","PASS","measured",
   sitePlan?{note:planNote}:{decl:true}));
  else if(topGeo<=ceil+1e-4)rows.push(mkRow("PVG/ODP 4.4",label,
   topGeo+" m geodetic ("+P.attrs.ground_geodetic+" ground + "+R(topGeo-P.attrs.ground_geodetic,1)+" structure)","PASS","measured",{decl:true}));
  else if(topGeo<=band+1e-4){
   rows.push(mkRow("ODP 4.4",label+" - within the +10% band ("+band+" m)",
    topGeo+" m geodetic, "+R(topGeo-ceil,1)+" m over","ELIGIBLE","eligible",{decl:true,note:CB.who}));
   rows.push(mkRow("ODP 4.4","DP Board may increase a Map 4 basic maximum by no more than 10 percent","after considering Council policies and guidelines","PROCESS","process"));
   if(topGeo-ceil<=DATA.pvg.encroach.max_m)rows.push(mkRow("PVG 3.1.2-3.1.5","Exceedance is "+DATA.pvg.encroach.max_m+" m or less: only safety, vegetation or climate elements may be considered minor encroachments, on demonstrated hardship",
    R(topGeo-ceil,1)+" m over; opaque tower floors do not qualify","ADVISORY","interpretive"));}
  else{rows.push(mkRow("PVG 3.1.1",label,
    topGeo+" m geodetic, "+R(topGeo-ceil,1)+" m over the ceiling","FAIL","measured",{decl:true}));
   if(topGeo-ceil<=DATA.pvg.encroach.max_m)rows.push(mkRow("PVG 3.1.2-3.1.5","Exceedance is "+DATA.pvg.encroach.max_m+" m or less: only safety, vegetation or climate elements may be considered minor encroachments, on demonstrated hardship",
    R(topGeo-ceil,1)+" m over; opaque tower floors do not qualify","ADVISORY","interpretive"));}
 });
 return rows;}
/* ODP section 5 is a per-window plane test (50 degrees, or two planes summing
   to 70, measured from each exterior habitable window, with the building
   itself and the largest permitted adjoining building as obstructions). That
   test is NOT compiled here. What follows is an exploratory gap proxy and is
   typed interpretive/ADVISORY - it must never read as a section 5 verdict. */
function daylightRow(P,b){
 if(P.polygon&&P.neighboursLocal&&P.neighboursLocal.length){
  if(b.tw===0)return[mkRow("ODP 5","Daylight (section 5 not compiled)",
   "podium-only scheme: the per-window plane test would apply to podium habitable windows; no proxy is computed","ADVISORY","interpretive",
   {note:"the "+DL.angle_single+" degree / "+DL.angle_sum+" degree / "+DL.dist+" m mechanics are verbatim but uncompiled"})];
  const plate=rectRing(b.px,b.py,b.pw,b.pd);
  let gap=Infinity;
  P.neighboursLocal.forEach(r=>{gap=Math.min(gap,polyDist(plate,r));});
  gap=R(gap,1);
  return[mkRow("ODP 5","Daylight proxy (section 5 not compiled): minimum tower-plate gap to a neighbouring parcel",
   gap+" m; the compiled rule would test "+DL.angle_single+" degree planes over "+DL.dist+" m per window, with own-building obstruction and a "+DL.vary_min+" m variance floor (5.4)",
   "ADVISORY","interpretive",{note:"exploratory metric from the parcel fabric; not a verdict"})];}
 const gap=R(Math.min(b.px,P.attrs.frontage-(b.px+b.pw))+6.0,1); /* declared 6.0 m to the neighbouring wall */
 return[mkRow("ODP 5","Daylight proxy (section 5 not compiled): side gap to an assumed neighbouring wall",
  gap+" m (6.0 m declared neighbour offset); the compiled rule would test "+DL.angle_single+" degree planes over "+DL.dist+" m per window",
  "ADVISORY","interpretive",{decl:true,note:"exploratory metric; not a verdict"})];}
function retailRow(P,b){
 const a=P.attrs;
 if(P.site&&(a.frontage_ft===null||a.frontage_ft===undefined))
  return[mkRow("ODP 2.1","Retail continuity triggers at 75 ft of street frontage",
   "Data needed: street frontage unresolved from centreline adjacency (declarable)","REVIEW","measured",{decl:true})];
 if(a.frontage_ft<DATA.retail.trigger_frontage_ft)return[];
 const ok=b.retailPct>=DATA.retail.min_pct*100;
 return[mkRow("ODP 2.1","Ground floor retail on at least 25 percent of each street frontage (site is "+a.frontage_ft+" ft, over the 75 ft trigger)",
  b.retailPct+" percent provided",ok?"PASS":"FAIL","measured",{decl:true})];}
function processRows(){
 return[mkRow("S1 s.5","Every development permit requires Development Permit Board approval (or Director under 4.3)","","PROCESS","process"),
  mkRow("Intent","The Board must be satisfied the spirit and intent of Council guidelines is fulfilled","design guidelines are the advisory tier here","ADVISORY","interpretive")];}
function checks(P,s,ch){
 const b=build(P,s);
 let rows=[]
  .concat(useGate(P,b))
  .concat(placementRows(P,b))
  .concat(fsrRows(P,b,ch))
  .concat(heightRows(P,b))
  .concat(coneRows(P,b))
  .concat(daylightRow(P,b))
  .concat(retailRow(P,b))
  .concat(processRows());
 rows.push(mkRow("defs","Floor space ratio basis","gross to the extreme outer limits; exclusions (8% balconies, storage, below-base parking, insulation) not itemized - conservative; storey heights "+DATA.assumptions.podium_f2f_m+" m podium / "+DATA.assumptions.tower_f2f_m+" m tower are scheme assumptions, not by-law values","N/A","measured"));
 return{b,rows};}
/* Gate for model-proposed massing parameters: schema and range validation
   BEFORE anything reaches the deterministic checker. Rejection is loud and
   itemized; nothing is silently clamped. */
function validateProposal(j,P){
 const errs=[];
 if(!j||typeof j!=="object"||Array.isArray(j))return{ok:false,errors:["response is not a parameter object"]};
 const isInt=v=>Number.isInteger(v);
 if(!isInt(j.pod)||j.pod<1||j.pod>8)errs.push("pod must be an integer 1-8");
 if(!isInt(j.tw)||j.tw<0||j.tw>60)errs.push("tw must be an integer 0-60");
 if(!Array.isArray(j.plate)||j.plate.length!==2||!j.plate.every(v=>Number.isFinite(v)))
  errs.push("plate must be [width, depth] in metres");
 else if((j.tw||0)>0&&!j.plate.every(v=>v>=10&&v<=40))
  errs.push("plate dimensions must be 10-40 m for a tower");
 else if(!j.plate.every(v=>v>=0&&v<=40))
  errs.push("plate values must be 0-40 m");
 const a=P&&P.attrs?P.attrs:{};
 const fw=a.frame_w!==undefined?a.frame_w:a.frontage,fd=a.frame_d!==undefined?a.frame_d:a.depth;
 if(!Number.isFinite(j.px)||j.px<0||(Number.isFinite(fw)&&j.px>fw))errs.push("px outside the site frame 0-"+fw);
 if(!Number.isFinite(j.py)||j.py<0||(Number.isFinite(fd)&&j.py>fd))errs.push("py outside the site frame 0-"+fd);
 const extra=Object.keys(j).filter(k=>!["pod","tw","plate","px","py"].includes(k));
 if(extra.length)errs.push("unexpected fields rejected: "+extra.join(", "));
 return{ok:errs.length===0,errors:errs};}
/* the stratification invariant: nothing discretionary may ever read PASS */
function invariant(rows){
 return rows.every(r=>!( (r.tier==="eligible"||r.tier==="discretionary"||r.tier==="process"||r.tier==="interpretive") && r.badge==="PASS"));}
 return{R,build,fsrCeil,inCone,checks,invariant,validateProposal,
 fsrRows,heightRows,coneRows,daylightRow,retailRow,useGate,placementRows,plateInsideRing,
 geom:{pip,segsIntersect,polysIntersect,polyDist,rectRing}};
})();
if(typeof module!=="undefined")module.exports={CORE,DATA};
