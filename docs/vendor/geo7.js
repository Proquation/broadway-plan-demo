/* VENDORED from decoding-urban-form-vancouver vzp/reference/r1-1/geo7.js (2026-07-13).
   Source of truth lives there; do not edit here — re-copy to update.

   SECOND provenance exception (2026-08-07): the rear-yard selection in
   classifyEdges is a local correctness fix that must ALSO be back-ported. It was
   made here because `vzp/reference/r1-1/geo7.js` does not exist in this repo —
   this vendored copy is the only one — so "re-copy to update" has no upstream to
   copy from. Whoever holds the platform source should take this change with the
   2026-07-15 simplification hotfix below. What changed: a lane-abutting edge is
   no longer automatically the rear. See the 2026-08-07 change-log entry.

   Decoding Urban Form provenance exception (2026-07-15): the guarded survey-ring
   simplification below is a local coverage hotfix that must be back-ported to
   the platform source of truth. It is intentionally isolated in the ring
   hygiene block and covered by tests/test_geo7.js. */
/* ===== Card G parcel service (pure geometry, no DOM, no network). =====
   Converts Vancouver Open Data features (WGS84) into workbench parcel objects
   in local metres, with edge adjacency, deterministic edge classification for
   the regular cases (docket #001 rule family), novelty signals for the rest,
   and honest `unknown` for attributes that cannot be derived from open data.
   Runs identically under node (require) and in the browser (script tag). */
const GEO=(()=>{
const R=(v,n=2)=>Math.round(v*10**n)/10**n;
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]], dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const len=a=>Math.hypot(a[0],a[1]);

/* ---- projection: local tangent plane, metres, y = north ---- */
function metersPerDeg(lat){
 const r=lat*Math.PI/180;
 return{lat:111132.954-559.822*Math.cos(2*r)+1.175*Math.cos(4*r),
  lon:111412.84*Math.cos(r)-93.5*Math.cos(3*r)+0.118*Math.cos(5*r)};}
function projectPt(lonlat,origin,mpd){
 return[(lonlat[0]-origin[0])*mpd.lon,(lonlat[1]-origin[1])*mpd.lat];}
function projectRing(ring,origin,mpd){return ring.map(q=>projectPt(q,origin,mpd));}

/* ---- ring hygiene ---- */
function dropClosing(pts){
 if(pts.length>1&&len(sub(pts[0],pts[pts.length-1]))<1e-6)return pts.slice(0,-1);
 return pts.slice();}
function signedArea(pts){let s=0;
 for(let i=0;i<pts.length;i++){const a=pts[i],b=pts[(i+1)%pts.length];s+=a[0]*b[1]-b[0]*a[1];}
 return s/2;}
function area(pts){return Math.abs(signedArea(pts));}
function centroid(pts){let x=0,y=0;pts.forEach(p=>{x+=p[0];y+=p[1];});return[x/pts.length,y/pts.length];}
function ensureCCW(pts){return signedArea(pts)>=0?pts.slice():pts.slice().reverse();}

/* Survey/digitization hygiene, in metres. The live Marguerite ODS ring has a
   4.9 mm maximum offset along its five-vertex side run and a 20 mm doubled
   closing vertex; after the whole run is collapsed, cumulative deviation from
   the final chord is 42.2 mm. A 50 mm perpendicular budget gives 7.8 mm of
   rounding headroom over that measured ODS noise and is only about 0.2% of
   this lot's shortest side, while still refusing visible jogs. The area guard makes the
   tolerance honest at parcel scale: both 0.05% and 0.5 m2 are hard ceilings.
   At 4611 Marguerite the accepted change is 0.310 m2 / 0.033%. */
const RING_SIMPLIFY=Object.freeze({
 MIN_VERTEX_SPACING_M:0.08,
 COLLINEAR_OFFSET_TOLERANCE_M:0.05,
 MAX_AREA_DELTA_RATIO:0.0005,
 MAX_AREA_DELTA_M2:0.5});

/* Remove duplicate vertices and locally collinear vertices, then validate the
   whole proposed ring against the original. The final deviation check is
   important: a sequence of individually-small deletions can otherwise drift
   farther than the stated tolerance. On rejection, return the original ring
   so the caller can keep the honest novelty/JIT route. */
function simplifyRingDetailed(pts,minLen=RING_SIMPLIFY.MIN_VERTEX_SPACING_M,
 tol=RING_SIMPLIFY.COLLINEAR_OFFSET_TOLERANCE_M,
 maxAreaRatio=RING_SIMPLIFY.MAX_AREA_DELTA_RATIO,
 maxAreaM2=RING_SIMPLIFY.MAX_AREA_DELTA_M2){
 const out=pts.slice();
 let changed=true,guard=0;
 while(changed&&guard++<12){
  changed=false;
  for(let i=0;i<out.length&&out.length>3;i++){          // short edges: drop the vertex
   const prev=out[(i-1+out.length)%out.length];
   if(len(sub(out[i],prev))<minLen){out.splice(i,1);changed=true;i--;}}
  for(let i=0;i<out.length&&out.length>3;i++){          // collinear vertices: drop
   const a=out[(i-1+out.length)%out.length],b=out[i],c=out[(i+1)%out.length];
   const ac=sub(c,a),L=len(ac);
   const off=L<1e-9?0:Math.abs((b[0]-a[0])*ac[1]-(b[1]-a[1])*ac[0])/L;
   if(off<=tol){out.splice(i,1);changed=true;i--;}}}
 const didChange=out.length!==pts.length;
 const before=area(pts),after=area(out),areaDelta=Math.abs(after-before);
 const areaDeltaRatio=before>1e-9?areaDelta/before:Infinity;
 let maxDeviation=0;
 if(didChange)for(const p of pts){
  let nearest=Infinity;
  for(let i=0;i<out.length;i++)nearest=Math.min(nearest,distPtSeg(p,out[i],out[(i+1)%out.length]));
  maxDeviation=Math.max(maxDeviation,nearest);}
 const deviationOk=maxDeviation<=tol+1e-9;
 const areaOk=areaDelta<=maxAreaM2+1e-9&&areaDeltaRatio<=maxAreaRatio+1e-12;
 const rejected=didChange&&(!deviationOk||!areaOk);
 const reasons=[];
 if(!deviationOk)reasons.push("maximum deviation "+R(maxDeviation,3)+" m exceeds "+R(tol,3)+" m");
 if(!areaOk)reasons.push("area delta "+R(areaDelta,3)+" m2 ("+R(areaDeltaRatio*100,3)
  +"%) exceeds the "+R(maxAreaRatio*100,3)+"% / "+R(maxAreaM2,2)+" m2 guard");
 return{pts:rejected?pts.slice():out,originalCount:pts.length,simplifiedCount:out.length,
  changed:didChange,rejected,maxDeviation:R(maxDeviation,4),areaBefore:R(before,4),
  areaAfter:R(after,4),areaDelta:R(areaDelta,4),areaDeltaRatio,
  reason:reasons.join("; "),tolerance:tol};}
function simplifyRing(pts,minLen=RING_SIMPLIFY.MIN_VERTEX_SPACING_M,
 tol=RING_SIMPLIFY.COLLINEAR_OFFSET_TOLERANCE_M){
 return simplifyRingDetailed(pts,minLen,tol).pts;}

/* ---- point/segment predicates ---- */
function pip(pt,poly){let c=false;
 for(let i=0,j=poly.length-1;i<poly.length;j=i++){
  const a=poly[i],b=poly[j];
  if(((a[1]>pt[1])!==(b[1]>pt[1]))&&pt[0]<(b[0]-a[0])*(pt[1]-a[1])/(b[1]-a[1])+a[0])c=!c;}
 return c;}
function distPtSeg(p,a,b){
 const ab=sub(b,a),d2=dot(ab,ab);
 const t=d2<1e-12?0:Math.max(0,Math.min(1,dot(sub(p,a),ab)/d2));
 return len(sub(p,[a[0]+ab[0]*t,a[1]+ab[1]*t]));}
function distToPolylines(p,lines){
 let m=Infinity;
 for(const ln of lines)for(let i=0;i<ln.length-1;i++)m=Math.min(m,distPtSeg(p,ln[i],ln[i+1]));
 return m;}

/* ---- edge adjacency: neighbour parcel / street ROW / lane ROW ---- */
const ADJ={LANE_MAX:8,STREET_MAX:18,PROBES:[0.8,2.5,4.5]};
function edgeAdjacency(pts,neighbours,lanes,streets){
 const ce=centroid(pts);
 return pts.map((a,i)=>{
  const b=pts[(i+1)%pts.length];
  const m=[(a[0]+b[0])/2,(a[1]+b[1])/2];
  const d=sub(b,a),L=len(d)||1;
  let n=[-d[1]/L,d[0]/L];
  if(dot(n,sub(m,ce))<0)n=[-n[0],-n[1]];               // outward
  for(const dp of ADJ.PROBES){
   const probe=[m[0]+n[0]*dp,m[1]+n[1]*dp];
   if(neighbours.some(r=>pip(probe,r)))return"neighbour";}
  const dl=distToPolylines(m,lanes),ds=distToPolylines(m,streets);
  if(dl<=ds&&dl<ADJ.LANE_MAX)return"lane";
  if(ds<ADJ.STREET_MAX)return"street";
  return"unknown";});}

/* ---- deterministic classification: docket #001 rule family ----
   Regular cases only; anything else returns classes:null + novelty signals
   so the workbench routes the lot to the JIT interpretation layer. */
function edgeAngleDeg(pts,i){
 const a=pts[i],b=pts[(i+1)%pts.length];
 return Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI;}
function angBetween(a,b){let d=Math.abs(a-b)%180;return Math.min(d,180-d);}
function edgeLen(pts,i){return len(sub(pts[(i+1)%pts.length],pts[i]));}
function isConvex(pts){
 let sign=0;
 for(let i=0;i<pts.length;i++){
  const a=pts[i],b=pts[(i+1)%pts.length],c=pts[(i+2)%pts.length];
  const cr=(b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]);
  if(Math.abs(cr)<0.05)continue;
  if(sign===0)sign=Math.sign(cr);
  else if(Math.sign(cr)!==sign)return false;}
 return true;}
function classifyEdges(pts,adj,simplification){
 const novelty=[];
 if(simplification&&simplification.rejected)
  novelty.push("Boundary simplification withheld: "+simplification.reason+"; edge roles remain unresolved.");
 const streetIdx=adj.map((v,i)=>v==="street"?i:-1).filter(i=>i>=0);
 const laneIdx=adj.map((v,i)=>v==="lane"?i:-1).filter(i=>i>=0);
 if(adj.some(v=>v==="unknown"))
  novelty.push("Adjacency unresolved on edge(s) "+adj.map((v,i)=>v==="unknown"?i:null).filter(v=>v!==null).join(", ")+": no neighbouring parcel and no street or lane centreline within range.");
 if(streetIdx.length===0)novelty.push("No street edge found; front lot line undetermined.");
 if(pts.length>6)novelty.push("Boundary keeps "+pts.length+" vertices after simplification; outside the compiled straight-frontage cases.");
 if(!isConvex(pts))novelty.push("Concave boundary; the compiled classification rule set only covers convex quadrilateral-family lots.");
 let front=null,flank=null;
 if(streetIdx.length===1)front=streetIdx[0];
 else if(streetIdx.length===2){
  const [i,j]=streetIdx;
  const adjacent=(j===(i+1)%pts.length)||(i===(j+1)%pts.length);
  const ang=angBetween(edgeAngleDeg(pts,i),edgeAngleDeg(pts,j));
  if(adjacent&&ang>=50&&ang<=130){
   front=edgeLen(pts,i)<=edgeLen(pts,j)?i:j;      // docket #001: shorter street edge = front
   flank=front===i?j:i;}
  else if(adjacent&&ang<40)
   novelty.push("Front lot line is a 2-segment polyline (nearly collinear street edges); frontage measurement and orientation are undefined.");
  else novelty.push("Two street edges that are neither a corner nor a straight polyline (through / double-fronting lot).");}
 else if(streetIdx.length>2)
  novelty.push("Front lot line is a "+streetIdx.length+"-segment polyline; no cached classification.");
 if(novelty.length||front===null)return{classes:null,front:null,novelty};
 const classes=adj.map(()=>null);
 classes[front]="front_street";
 if(flank!==null)classes[flank]="side_flanking";
 /* Exactly ONE rear yard, chosen POSITIONALLY: the non-front, non-flanking edge
    most nearly parallel to the front, farthest from it as a tiebreak. Abutting a
    lane is not what makes an edge the rear — Z&D section 2 frames a rear yard by
    the rear PROPERTY LINE and says nothing about lanes.
    Classing every lane-abutting edge as rear (the previous rule) gave a lot
    backing onto a wrapping lane THREE rear yards, counting the chamfer and the
    flank, which left ~23 m² buildable on a 470 m² parcel; and on a corner lot
    with the lane up one side it put the 10.7 m rear yard on a flank while the
    true rear kept a 1.2 m side yard. Both errors were silent.
    The class name stays `rear_lane` because the previous no-lane branch already
    applied it to a neighbour edge: it means "rear", not "abuts a lane". */
 const fa=edgeAngleDeg(pts,front);
 const fm=[(pts[front][0]+pts[(front+1)%pts.length][0])/2,(pts[front][1]+pts[(front+1)%pts.length][1])/2];
 let best=null;
 for(let i=0;i<pts.length;i++){
  if(classes[i])continue;
  if(adj[i]!=="neighbour"&&adj[i]!=="lane")continue;
  const off=angBetween(fa,edgeAngleDeg(pts,i));
  const m=[(pts[i][0]+pts[(i+1)%pts.length][0])/2,(pts[i][1]+pts[(i+1)%pts.length][1])/2];
  const d=len(sub(m,fm));
  /* most parallel wins; distance from the front separates edges of comparable
     orientation, which a wrapping lane's chamfer and flank can be */
  if(!best||off<best.off-1e-9||(Math.abs(off-best.off)<=1e-9&&d>best.d))best={i,off,d};}
 if(!best)return{classes:null,front:null,
  novelty:["No rear lot line candidate; every non-front edge abuts a street."]};
 classes[best.i]="rear_lane";
 /* The 35 degree parallelism test survives as a SIGNAL, not a gate. As a gate it
    stranded lots in the JIT layer that the previous rule had classified — a wedge
    with no edge near parallel to the front lost its rear entirely. Reported, not
    withheld. */
 const rearFlag=best.off>35
  ?["Rear lot line is "+R(best.off,1)+"° off parallel to the front; the rear yard is measured from the closest available edge."]
  :[];
 for(let i=0;i<classes.length;i++)if(!classes[i])classes[i]="side_interior";
 return{classes,front,novelty:rearFlag};}

/* ---- normalization: front edge horizontal at the bottom, bbox at origin ---- */
function rot(pts,deg,o){const t=deg*Math.PI/180,c=Math.cos(t),s=Math.sin(t);
 return pts.map(p=>[o[0]+(p[0]-o[0])*c-(p[1]-o[1])*s,o[1]+(p[0]-o[0])*s+(p[1]-o[1])*c]);}
function normalize(pts,frontIdx){
 let out=pts.slice(),ang=0;
 const ce=centroid(pts);
 if(frontIdx!==null&&frontIdx!==undefined){
  ang=edgeAngleDeg(pts,frontIdx);
  out=rot(out,-ang,ce);
  const fm=(i=>[(out[i][0]+out[(i+1)%out.length][0])/2,(out[i][1]+out[(i+1)%out.length][1])/2])(frontIdx);
  const c2=centroid(out);
  if(fm[1]>c2[1]){out=rot(out,180,c2);ang+=180;}}
 const xs=out.map(p=>p[0]),ys=out.map(p=>p[1]);
 const dx=Math.min(...xs),dy=Math.min(...ys);
 return{pts:out.map(p=>[R(p[0]-dx,3),R(p[1]-dy,3)]),rotationDeg:R(ang,2)};}

/* ---- attributes (honest unknowns; every derivation is geometric or a
        documented street-name convention, never a guess) ---- */
function rectangularity(pts){
 const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
 const bb=(Math.max(...xs)-Math.min(...xs))*(Math.max(...ys)-Math.min(...ys));
 return bb>0?area(pts)/bb:0;}
function attrsFrom(pts,adj,classes,streetName){
 const frontIdx=classes?classes.indexOf("front_street"):-1;
 const frontage=frontIdx>=0?R(edgeLen(pts,frontIdx)):null;
 // Vancouver's E/W street numbering splits at Ontario St; derivable only for E/W-prefixed streets.
 const wo=/^W /.test(streetName||"")?true:/^E /.test(streetName||"")?false:"unknown";
 return{
  area:R(area(pts),1),
  frontage,
  has_rear_lane:adj.includes("lane"),
  is_corner:classes?classes.includes("side_flanking"):adj.filter(v=>v==="street").length>1,
  west_of_ontario:wo,
  in_flood_plain:"unknown",            // designated-floodplain dataset semantics unverified vs Flood Plain Standards
  lot_pre_oct2023_or_subdiv:"unknown", // registration date not in open data
  has_character_house:"unknown",       // character assessment not in open data
  shape_regular:classes!==null&&pts.length<=5&&rectangularity(pts)>=0.80,
  in_srp_transition_area:"unknown",    // SRP transition layer not published as open data
  toa_tier:"unknown"};}                // TOA tier layer not published as open data

/* ---- feature helpers ---- */
function lineCoords(geom){
 if(!geom)return[];
 if(geom.type==="LineString")return[geom.coordinates];
 if(geom.type==="MultiLineString")return geom.coordinates;
 return[];}
function polyRings(geom){
 if(!geom)return[];
 if(geom.type==="Polygon")return[geom.coordinates[0]];
 if(geom.type==="MultiPolygon")return geom.coordinates.map(p=>p[0]);
 return[];}

/* ---- main entry: open-data records around a point -> parcel object ---- */
function districtOf(pt,zoningResults,origin,mpd){
 for(const z of zoningResults){
  const g=z.geom&&z.geom.geometry;
  for(const ring of polyRings(g))
   if(pip(pt,projectRing(dropClosing(ring),origin,mpd)))return z.zoning_district;}
 return null;}
function buildParcel(rec,ctx){
 /* rec: one property-parcel-polygons record.
    ctx: {origin:{lon,lat}, parcels, lanes, streets, zoning, addresses, fetched} */
 const g=rec.geom&&rec.geom.geometry;
 if(!g||g.type!=="Polygon")
  return{err:"Unsupported parcel geometry ("+(g?g.type:"none")+"); not loaded."};
 const origin=[ctx.origin.lon,ctx.origin.lat],mpd=metersPerDeg(ctx.origin.lat);
 const raw=ensureCCW(projectRing(dropClosing(g.coordinates[0]),origin,mpd));
 const simplification=simplifyRingDetailed(raw);
 let pts=ensureCCW(simplification.pts);
 if(pts.length<3)return{err:"Degenerate parcel ring after simplification."};
 const neighbours=ctx.parcels
  .filter(p=>p!==rec&&p.site_id!==rec.site_id&&p.geom&&p.geom.geometry&&p.geom.geometry.type==="Polygon")
  .map(p=>projectRing(dropClosing(p.geom.geometry.coordinates[0]),origin,mpd));
 const lanes=ctx.lanes.flatMap(l=>lineCoords(l.geom&&l.geom.geometry)).map(c=>projectRing(c,origin,mpd));
 const streets=ctx.streets.flatMap(s=>lineCoords(s.geom&&s.geom.geometry)).map(c=>projectRing(c,origin,mpd));
 const adj=edgeAdjacency(pts,neighbours,lanes,streets);
 const cls=classifyEdges(pts,adj,simplification);
 /* district precedence: explicit ctx.district (browser point query) >
    ctx.districts lookup (fixtures) > PIP against provided zoning polygons */
 const sid=rec.site_id||rec.tax_coord;
 const district=ctx.district!==undefined?ctx.district
  :(ctx.districts&&sid&&sid in ctx.districts)?ctx.districts[sid]
  :districtOf(centroid(pts),ctx.zoning||[],origin,mpd);
 const addr=(ctx.addresses||[]).find(a=>a.site_id&&a.site_id===rec.site_id);
 const street=addr?addr.std_street:(rec.streetname||null);
 const civic=addr?addr.civic_number:(rec.civic_number||null);
 const norm=normalize(pts,cls.front);
 const attrs=attrsFrom(norm.pts,adj,cls.classes,street);
 const label=(civic&&street)?civic+" "+street:"Parcel "+(rec.site_id||rec.tax_coord||"?");
 return{
  label,
  pts:norm.pts,
  adj,
  attrs,
  cached:cls.classes?{classes:cls.classes,theta:0,
   provenance:"map AOT · docket #001 rule family"}:null,
  novelty:cls.novelty,
  context:{edge_adjacent_district:adj.map(()=>null),lane_intervenes:adj.map(()=>null),
   block_building_line:null,neighbour_buildings:[]},
  map:{site_id:rec.site_id||null,tax_coord:rec.tax_coord||null,district,
   civic_number:civic,street,fetched:ctx.fetched||null,
   rotation_deg:norm.rotationDeg,
   simplification:{original_vertices:simplification.originalCount,vertices:pts.length,
    max_deviation_m:simplification.maxDeviation,area_delta_m2:simplification.areaDelta,
    area_delta_ratio:R(simplification.areaDeltaRatio,7),rejected:simplification.rejected},
   source:"City of Vancouver Open Data (property-parcel-polygons, lanes, public-streets, zoning-districts-and-labels, property-addresses)"}};}

return{metersPerDeg,projectPt,projectRing,dropClosing,simplifyRing,simplifyRingDetailed,RING_SIMPLIFY,
 ensureCCW,signedArea,area,centroid,
 pip,distPtSeg,distToPolylines,edgeAdjacency,classifyEdges,normalize,attrsFrom,rectangularity,
 lineCoords,polyRings,districtOf,buildParcel,R};
})();
if(typeof module!=="undefined")module.exports={GEO};
