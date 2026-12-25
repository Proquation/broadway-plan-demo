/* ===== DD probe site service: deterministic geometry over real city data.
   Pure module: geojson-shaped records in, a probe parcel object out. No network,
   no DOM, no model calls. Runs identically in node tests and in the browser.

   Sources it understands (City of Vancouver Open Data, ODS explore v2.1):
   property-parcel-polygons, public-streets, lanes,
   elevation-contour-lines-1-metre-contours, view-cones, property-addresses.

   Provenance discipline:
   - parcel ring, area, edge adjacency, cone PLAN intersection: measured (open data)
   - ground elevation: derived (interpolated between CoV 1 m contour lines)
   - ODP Map 1 letter, Map 3 height area, cone geodetic ceilings: declared
     (official geometry/numbers are not open data; no permissive default)
   Ported primitives (projection, ring cleaning, edge probing) follow the
   R1-1 Card G parcel service (geo7). ===== */
const SITE=(()=>{
const R=(v,n=2)=>Math.round(v*10**n)/10**n;
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const len=a=>Math.hypot(a[0],a[1]);
/* --- projection: local equirectangular metres around an origin lon/lat --- */
function metersPerDeg(lat){
 const mlat=111132.954-559.822*Math.cos(2*lat*Math.PI/180)+1.175*Math.cos(4*lat*Math.PI/180);
 const mlon=111319.488*Math.cos(lat*Math.PI/180);
 return{mlat,mlon};}
function projectPt(ll,origin,mpd){return[(ll[0]-origin[0])*mpd.mlon,(ll[1]-origin[1])*mpd.mlat];}
function projectRing(ring,origin,mpd){return ring.map(q=>projectPt(q,origin,mpd));}
/* --- ring helpers --- */
function ringsOf(rec){
 const g=rec&&rec.geom&&rec.geom.geometry;if(!g)return[];
 if(g.type==="Polygon")return[g.coordinates[0]];
 if(g.type==="MultiPolygon")return g.coordinates.map(p=>p[0]);
 return[];}
function linesOf(rec){
 const g=rec&&rec.geom&&rec.geom.geometry;if(!g)return[];
 if(g.type==="LineString")return[g.coordinates];
 if(g.type==="MultiLineString")return g.coordinates;
 return[];}
function dropClosing(pts){
 if(pts.length>1&&Math.abs(pts[0][0]-pts[pts.length-1][0])<1e-9&&Math.abs(pts[0][1]-pts[pts.length-1][1])<1e-9)
  return pts.slice(0,-1);
 return pts.slice();}
function signedArea(pts){let s=0;
 for(let i=0;i<pts.length;i++){const a=pts[i],b=pts[(i+1)%pts.length];s+=a[0]*b[1]-b[0]*a[1];}
 return s/2;}
function area(pts){return Math.abs(signedArea(pts));}
function centroid(pts){let x=0,y=0;pts.forEach(p=>{x+=p[0];y+=p[1];});return[x/pts.length,y/pts.length];}
function ensureCCW(pts){return signedArea(pts)>=0?pts.slice():pts.slice().reverse();}
/* Clean a projected ring: drop near-duplicate vertices, then drop vertices
   whose removal moves the boundary by less than a fixed deviation floor.
   The deviation bound (0.05 m, survey noise scale) - not an angle - is what
   guarantees a real geometric feature (e.g. a 0.4 m legal notch) is never
   simplified away: removing a notch vertex would move the boundary by the
   notch depth. Guarded so the ring never collapses and the area never drifts
   past the tolerance; the facts object reports what was simplified. */
function cleanRing(pts,minSpacing=0.05,maxDeviationM=0.05,maxAreaDriftPct=0.5){
 const a0=area(pts);const facts={dropped_close:0,dropped_collinear:0,area_drift_pct:0,rejected:false};
 let out=pts.slice();
 let spaced=[];
 for(const p of out){
  if(!spaced.length||len(sub(p,spaced[spaced.length-1]))>=minSpacing)spaced.push(p);
  else facts.dropped_close++;}
 if(spaced.length>=3&&len(sub(spaced[0],spaced[spaced.length-1]))<minSpacing){spaced.pop();facts.dropped_close++;}
 if(spaced.length>=4)out=spaced;
 let changed=true;
 while(changed&&out.length>4){
  changed=false;
  for(let i=0;i<out.length;i++){
   const a=out[(i+out.length-1)%out.length],b=out[i],c=out[(i+1)%out.length];
   if(distPtSeg(b,a,c)<maxDeviationM){
    const trial=out.slice(0,i).concat(out.slice(i+1));
    if(Math.abs(area(trial)-a0)/a0*100<=maxAreaDriftPct){
     out=trial;facts.dropped_collinear++;changed=true;break;}}}}
 facts.area_drift_pct=R(Math.abs(area(out)-a0)/a0*100,3);
 if(out.length<4||facts.area_drift_pct>maxAreaDriftPct){facts.rejected=true;return{pts:pts.slice(),facts};}
 return{pts:out,facts};}
/* --- point/segment/polygon predicates --- */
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
/* Exact polygon intersection test (convexity not assumed): any vertex of one
   inside the other, or any pair of edges crossing. */
function polysIntersect(A,B){
 if(A.some(p=>pip(p,B))||B.some(p=>pip(p,A)))return true;
 for(let i=0;i<A.length;i++)for(let j=0;j<B.length;j++)
  if(segsIntersect(A[i],A[(i+1)%A.length],B[j],B[(j+1)%B.length]))return true;
 return false;}
function distPtSeg(p,a,b){
 const ab=sub(b,a),t=Math.max(0,Math.min(1,((p[0]-a[0])*ab[0]+(p[1]-a[1])*ab[1])/(ab[0]*ab[0]+ab[1]*ab[1]||1e-12)));
 return len(sub(p,[a[0]+ab[0]*t,a[1]+ab[1]*t]));}
function distToLines(p,lines){
 let d=Infinity;
 lines.forEach(line=>{for(let i=0;i+1<line.length;i++)d=Math.min(d,distPtSeg(p,line[i],line[i+1]));});
 return d;}
function closestPtSeg(p,a,b){
 const abx=b[0]-a[0],aby=b[1]-a[1];
 const t=Math.max(0,Math.min(1,((p[0]-a[0])*abx+(p[1]-a[1])*aby)/(abx*abx+aby*aby||1e-12)));
 return[a[0]+abx*t,a[1]+aby*t];}
function closestPtOnLines(p,lines){
 let d=Infinity,best=null;
 lines.forEach(line=>{for(let i=0;i+1<line.length;i++){
  const q=closestPtSeg(p,line[i],line[i+1]);
  const dd=Math.hypot(p[0]-q[0],p[1]-q[1]);
  if(dd<d){d=dd;best=q;}}});
 return{dist:d,pt:best};}
function distPolyToPoly(A,B){
 let d=Infinity;
 for(const p of A)for(let j=0;j<B.length;j++)d=Math.min(d,distPtSeg(p,B[j],B[(j+1)%B.length]));
 for(const p of B)for(let j=0;j<A.length;j++)d=Math.min(d,distPtSeg(p,A[j],A[(j+1)%A.length]));
 return d;}
/* --- edge adjacency: probe outward of each edge midpoint --- */
const ADJ={PROBE_OFFSET_M:2.0,STREET_MAX_M:16.0,LANE_MAX_M:9.0};
function edgeAdjacency(pts,neighbourRings,laneLines,streetLines){
 const ccw=signedArea(pts)>=0;
 return pts.map((a,i)=>{
  const b=pts[(i+1)%pts.length];
  const mid=[(a[0]+b[0])/2,(a[1]+b[1])/2];
  const e=sub(b,a),L=len(e)||1e-9;
  /* outward normal: for a CCW ring the outside is to the right of the edge */
  const n=ccw?[e[1]/L,-e[0]/L]:[-e[1]/L,e[0]/L];
  const probe=[mid[0]+n[0]*ADJ.PROBE_OFFSET_M,mid[1]+n[1]*ADJ.PROBE_OFFSET_M];
  if(neighbourRings.some(r=>pip(probe,r)))return"neighbour";
  const dLane=distToLines(probe,laneLines),dStreet=distToLines(probe,streetLines);
  if(dLane<=ADJ.LANE_MAX_M&&dLane<=dStreet)return"lane";
  if(dStreet<=ADJ.STREET_MAX_M)return"street";
  return"unknown";});}
function edgeLen(pts,i){return len(sub(pts[(i+1)%pts.length],pts[i]));}
function edgeAngleDeg(pts,i){
 const e=sub(pts[(i+1)%pts.length],pts[i]);
 return((Math.atan2(e[1],e[0])*180/Math.PI)%180+180)%180;}
function angBetween(a,b){const d=Math.abs(a-b)%180;return Math.min(d,180-d);}
/* Group contiguous street edges into frontages; each frontage carries its
   total length and mean bearing. */
function streetFrontages(pts,adj){
 const n=pts.length;const idx=adj.map((v,i)=>v==="street"?i:-1).filter(i=>i>=0);
 if(!idx.length)return[];
 const used=new Set(),chains=[];
 idx.forEach(start=>{
  if(used.has(start))return;
  let chain=[start];used.add(start);
  let i=start;
  while(true){const nx=(i+1)%n;
   if(adj[nx]==="street"&&!used.has(nx)&&angBetween(edgeAngleDeg(pts,i),edgeAngleDeg(pts,nx))<35){chain.push(nx);used.add(nx);i=nx;}
   else break;}
  i=start;
  while(true){const pv=(i-1+n)%n;
   if(adj[pv]==="street"&&!used.has(pv)&&angBetween(edgeAngleDeg(pts,i),edgeAngleDeg(pts,pv))<35){chain.unshift(pv);used.add(pv);i=pv;}
   else break;}
  chains.push(chain);});
 /* bearing: length-weighted circular mean on the 0-180 axial domain (doubled
    angles), so a chain crossing the 180/0 seam does not average to 90 */
 return chains.map(ch=>{
  const wsum=ch.reduce((s,i)=>s+edgeLen(pts,i),0);
  const sx=ch.reduce((s,i)=>s+Math.cos(2*edgeAngleDeg(pts,i)*Math.PI/180)*edgeLen(pts,i),0);
  const sy=ch.reduce((s,i)=>s+Math.sin(2*edgeAngleDeg(pts,i)*Math.PI/180)*edgeLen(pts,i),0);
  const br=((Math.atan2(sy,sx)*90/Math.PI)%180+180)%180;
  return{edges:ch,length:R(wsum,2),bearing:R(br,1)};})
  .sort((a,b)=>b.length-a.length);}
/* Normalize the ring into the probe frame: primary frontage along +x at y=0,
   interior toward +y, bbox min-x at 0. */
function normalizeFrame(pts,frontEdgeIdx){
 const a=pts[frontEdgeIdx],b=pts[(frontEdgeIdx+1)%pts.length];
 const ang=Math.atan2(b[1]-a[1],b[0]-a[0]);
 const c=Math.cos(-ang),s=Math.sin(-ang);
 let out=pts.map(p=>[(p[0]-a[0])*c-(p[1]-a[1])*s,(p[0]-a[0])*s+(p[1]-a[1])*c]);
 const cen=centroid(out);
 if(cen[1]<0)out=out.map(p=>[p[0],-p[1]]);
 const xs=out.map(p=>p[0]),ys=out.map(p=>p[1]);
 const dx=Math.min(...xs),dy=Math.min(...ys);
 return{pts:out.map(p=>[R(p[0]-dx,3),R(p[1]-dy,3)]),
  rotationDeg:R(-ang*180/Math.PI,2),
  frame:{origin:a,cos:c,sin:s,flipY:cen[1]<0,dx,dy}};}
function applyFrame(p,f){
 let x=(p[0]-f.origin[0])*f.cos-(p[1]-f.origin[1])*f.sin;
 let y=(p[0]-f.origin[0])*f.sin+(p[1]-f.origin[1])*f.cos;
 if(f.flipY)y=-y;
 return[R(x-f.dx,3),R(y-f.dy,3)];}
/* --- terrain: interpolate ground geodetic elevation from 1 m contours ---
   Method: per-elevation minimum distance from the sample point; interpolate
   only between the nearest contour and an ADJACENT-elevation contour (+/-1 m),
   which bounds the estimate by the contour interval even on a ridge or in a
   valley where both neighbours lie on the same side. A single elevation in
   range is a flat block or local extremum and returns that value. Contours
   farther than the acceptance limit, or no contours at all: honest null.
   Precision is the 1 m contour interval; the result is DERIVED, never a
   measurement, and the declared ground override exists for survey values. */
const GROUND_MAX_CONTOUR_DIST_M=60;
function groundFromContours(ptLocal,contourFeats){
 const byElev=new Map();
 contourFeats.forEach(f=>{
  const c=closestPtOnLines(ptLocal,f.lines);
  if(!c.pt||!isFinite(c.dist))return;
  if(!byElev.has(f.elev)||c.dist<byElev.get(f.elev).dist)byElev.set(f.elev,c);});
 if(!byElev.size)return{value:null,method:"no contour lines in range",nearest:[]};
 const cands=[...byElev.entries()].map(([elev,c])=>({elev,dist:c.dist,pt:c.pt})).sort((a,b)=>a.dist-b.dist);
 const first=cands[0];
 if(first.dist>GROUND_MAX_CONTOUR_DIST_M)
  return{value:null,method:"nearest contour is "+R(first.dist,0)+" m away, over the "+GROUND_MAX_CONTOUR_DIST_M+" m acceptance limit",
   nearest:[{elev:first.elev,dist:R(first.dist,1)}]};
 if(first.dist<0.5)
  return{value:R(first.elev,2),method:"on the "+first.elev+" m contour (contour-interval precision +/-1 m)",
   nearest:[{elev:first.elev,dist:R(first.dist,1)}]};
 /* spatial bracketing: interpolate only against an adjacent-elevation contour
    that lies on the OPPOSITE side of the sample point; a same-side pair is a
    ridge or valley shoulder and must not pull the estimate downhill/uphill */
 const opposite=q=>((first.pt[0]-ptLocal[0])*(q[0]-ptLocal[0])+(first.pt[1]-ptLocal[1])*(q[1]-ptLocal[1]))<0;
 const adj=[first.elev+1,first.elev-1]
  .map(e=>byElev.has(e)?{elev:e,dist:byElev.get(e).dist,pt:byElev.get(e).pt}:null)
  .filter(Boolean).sort((a,b)=>a.dist-b.dist);
 const second=adj.find(c=>opposite(c.pt));
 if(!second){
  const why=adj.length?"adjacent contours lie on the same side (ridge or valley shoulder)":"single adjacent elevation in range (flat block or local extremum)";
  return{value:R(first.elev,2),method:why+"; nearest-contour value (contour-interval precision +/-1 m)",
   nearest:[{elev:first.elev,dist:R(first.dist,1)}]};}
 const v=(first.elev*second.dist+second.elev*first.dist)/(first.dist+second.dist);
 return{value:R(v,2),method:"inverse-distance between the "+first.elev+" m and "+second.elev+" m contours on opposite sides (contour-interval precision +/-1 m)",
  nearest:[{elev:first.elev,dist:R(first.dist,1)},{elev:second.elev,dist:R(second.dist,1)}]};}
/* Interior sample point: the vertex mean of a concave ring can fall outside
   the parcel; probe bbox-fraction candidates and refuse honestly if none land
   inside. */
function interiorPoint(ring){
 const cen=centroid(ring);
 if(pip(cen,ring))return cen;
 const xs=ring.map(p=>p[0]),ys=ring.map(p=>p[1]);
 const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
 for(const fx of[0.5,0.25,0.75,0.35,0.65])for(const fy of[0.5,0.25,0.75,0.35,0.65]){
  const p=[x0+(x1-x0)*fx,y0+(y1-y0)*fy];
  if(pip(p,ring))return p;}
 return null;}
/* --- assembly: fixture/live payload -> probe parcel object --- */
function buildSiteParcel(payload,coneRecords,declared){
 declared=declared||{};
 const notes=[];
 /* unsupported topology is rejected loudly, never silently truncated */
 const g=payload.parcel&&payload.parcel.geom&&payload.parcel.geom.geometry;
 if(!g)return{error:"no parcel geometry in payload"};
 if(g.type==="MultiPolygon"&&g.coordinates.length>1)
  return{error:"parcel is a multi-part polygon ("+g.coordinates.length+" components); this topology is not supported yet - Data needed"};
 const polyCoords=g.type==="Polygon"?g.coordinates:(g.type==="MultiPolygon"?g.coordinates[0]:null);
 if(!polyCoords)return{error:"unsupported parcel geometry type "+g.type};
 if(polyCoords.length>1)
  return{error:"parcel has "+(polyCoords.length-1)+" interior ring(s); holed parcels are not supported yet - Data needed"};
 const parcelRingLL=polyCoords[0];
 if(!parcelRingLL||parcelRingLL.length<4)return{error:"no parcel ring in payload"};
 const origin=centroid(dropClosing(parcelRingLL));
 const mpd=metersPerDeg(origin[1]);
 const raw=ensureCCW(dropClosing(projectRing(parcelRingLL,origin,mpd)));
 const cleaned=cleanRing(raw);
 const ring=cleaned.pts;
 const selfArea=area(ring);
 const neighbourRings=(payload.neighbours||[])
  .flatMap(r=>ringsOf(r)).map(rr=>projectRing(dropClosing(rr),origin,mpd))
  .filter(rr=>area(rr)>1&&distPolyToPoly(rr,ring)<60)
  .filter(rr=>!(pip(centroid(rr),ring)&&Math.abs(area(rr)-selfArea)/selfArea<0.05));
 const streetLines=(payload.streets||[]).flatMap(linesOf).map(l=>l.map(q=>projectPt(q,origin,mpd)));
 const laneLines=(payload.lanes||[]).flatMap(linesOf).map(l=>l.map(q=>projectPt(q,origin,mpd)));
 const adj=edgeAdjacency(ring,neighbourRings,laneLines,streetLines);
 const fronts=streetFrontages(ring,adj);
 let frontage=null,frontIdx=null,isCorner=false;
 if(fronts.length){
  frontage=fronts[0].length;
  frontIdx=fronts[0].edges[Math.floor(fronts[0].edges.length/2)];
  isCorner=fronts.length>=2&&angBetween(fronts[0].bearing,fronts[1].bearing)>45;}
 else notes.push("No street edge resolved from centreline adjacency; frontage is Data needed (declarable).");
 const hasUnknownEdge=adj.some(v=>v==="unknown");
 if(hasUnknownEdge){
  notes.push("Adjacency unresolved on edge(s) "+adj.map((v,i)=>v==="unknown"?i:null).filter(v=>v!==null).join(", ")+".");
  /* an unresolved edge could hide a second street: corner status is unknown,
     not false, unless already proven corner or declared */
  if(!isCorner)isCorner=null;}
 if(declared.is_corner!==undefined&&declared.is_corner!==null)isCorner=declared.is_corner;
 const frame=frontIdx!==null?normalizeFrame(ring,frontIdx):normalizeFrame(ring,0);
 const local=frame.pts;
 const xs=local.map(p=>p[0]),ys=local.map(p=>p[1]);
 const frameW=R(Math.max(...xs),2),frameD=R(Math.max(...ys),2);
 const A=R(area(ring),1);
 /* contours in the local frame */
 const contourFeats=(payload.contours||[]).map(f=>({elev:f.elevation,
  lines:linesOf(f).map(l=>l.map(q=>applyFrame(projectPt(q,origin,mpd),frame.frame)))})).filter(f=>f.lines.length);
 const samplePt=interiorPoint(local);
 const ground=samplePt?groundFromContours(samplePt,contourFeats):
  {value:null,method:"no interior sample point found on this ring",nearest:[]};
 const groundDeclared=declared.ground_geodetic!==undefined&&declared.ground_geodetic!==null;
 /* cones: attach every official cone whose PLAN polygon intersects the parcel */
 const cones=(coneRecords||[]).map(c=>{
  const ringsLL=ringsOf(c);
  const ringsLocal=ringsLL.map(rr=>dropClosing(rr).map(q=>applyFrame(projectPt(q,origin,mpd),frame.frame)));
  const hit=ringsLocal.some(rr=>polysIntersect(local,rr));
  if(!hit)return null;
  const decl=(declared.cones||{})[c.view_number];
  return{id:c.view_number,subject:c.description||c.view_cone_name,origin:c.view_cone_name,
   ceiling_geodetic:decl!==undefined&&decl!==null?decl:null,
   ringLocal:ringsLocal[0],ringsLL,
   prov:"plan: open-data view-cones; ceiling: "+(decl!==undefined&&decl!==null?"declared":"not declared")};
 }).filter(Boolean);
 const label=((payload.parcel.civic_number||"")+" "+(payload.parcel.streetname||"parcel")).trim();
 const P={
  id:"site:"+label.toLowerCase().replace(/\s+/g,"-"),
  label:label,
  site:true,
  attrs:(()=>{
   const eff=declared.frontage!==undefined&&declared.frontage!==null?declared.frontage:(frontage!==null?R(frontage,1):null);
   return{
    frontage:eff,
    depth:frameD,
    area:A,
    ground_geodetic:groundDeclared?declared.ground_geodetic:ground.value,
    fsr_area:declared.fsr_area||null,
    h_area:declared.h_area||null,
    is_corner:isCorner,
    frontage_ft:eff!==null?R(eff*3.28084,1):null,
    area_sf:R(A*10.7639,0),
    frame_w:frameW,frame_d:frameD};})(),
  polygon:local,
  neighboursLocal:neighbourRings.map(rr=>rr.map(p=>applyFrame(p,frame.frame))),
  adjacency:adj,
  frontages:fronts,
  cones:cones,
  ring_facts:cleaned.facts,
  ground:Object.assign({},ground,{declared:groundDeclared,
   prov:groundDeclared?"declared override":"derived: CoV 1 m contour lines, "+ground.method}),
  figure1_declared:declared.figure1_declared!==undefined?declared.figure1_declared:null,
  notes:notes.join(" "),
  declared:[
   "fsr_area (ODP Map 1): "+(declared.fsr_area||"NOT DECLARED - Data needed"),
   "h_area (ODP Map 3): "+(declared.h_area||"NOT DECLARED - Data needed"),
   "corner status: "+(declared.is_corner!==undefined&&declared.is_corner!==null?"declared "+declared.is_corner:(isCorner===null?"UNRESOLVED (unknown edge) - declarable":"measured from street-edge chains")),
   "cone geodetic ceilings: "+(cones.length?cones.map(c=>"view "+c.id+" "+(c.ceiling_geodetic!==null?c.ceiling_geodetic+" m":"NOT DECLARED")).join(", "):"no cones intersect the parcel plan"),
   groundDeclared?"ground_geodetic: declared override":"ground_geodetic: derived from contours ("+ground.method+")"],
  origin_lonlat:origin,
  frame:frame.frame};
 return P;}
return{metersPerDeg,projectPt,projectRing,ringsOf,linesOf,dropClosing,signedArea,area,centroid,ensureCCW,
 cleanRing,pip,segsIntersect,polysIntersect,distPtSeg,distToLines,distPolyToPoly,closestPtOnLines,
 edgeAdjacency,streetFrontages,normalizeFrame,applyFrame,groundFromContours,interiorPoint,
 buildSiteParcel,ADJ,R,GROUND_MAX_CONTOUR_DIST_M};
})();
if(typeof module!=="undefined")module.exports={SITE};
