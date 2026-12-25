const C=CORE,$=id=>document.getElementById(id);
const state={mode:"demo",parcel:"d1",scen:"mid",channel:"none",custom:{},
 siteParcel:null,sitePayload:null,siteKey:null,declared:{},docket:[
 {no:"#001",title:"Declared map memberships",prov:"compile log",
  body:"ODP Maps 1 and 3 are graphics. Each demo parcel declares its area letter and height area; every dependent row carries a declared chip. On site-mode parcels the letter and height area are declared through the input panel; no permissive default exists."},
 {no:"#002",title:"Cone plan extents measured, geodetic ceilings declared",prov:"compile log",
  body:"V2 ingests the 24 official view-cone PLAN polygons from the City open-data portal: on a real parcel the cone intersection is measured geometry. The dataset carries no height attributes, so each cone's geodetic ceiling remains a declared input on every real parcel; demo ceilings stay 68.0, 112.0 and 142.0 m."},
 {no:"#003",title:"Ground elevation derived from 1 m contour lines",prov:"compile log",
  body:"Site-mode ground geodetic elevation is interpolated between the City's 1 m contour lines: the nearest contour and an adjacent-elevation contour on the opposite side of an interior sample point (spatial bracketing; same-side pairs return the nearest contour value; 60 m acceptance limit; contour-interval precision +/-1 m). It is a derived value with the method shown in the site facts, and it can be overridden by a declared survey value."}]};
try{Object.assign(state.declared,JSON.parse(localStorage.getItem("dd_probe_declared_v2")||"{}"));}catch(e){}
function saveDeclared(){try{localStorage.setItem("dd_probe_declared_v2",JSON.stringify(state.declared));}catch(e){}}
const P=()=>state.mode==="map"&&state.siteParcel?state.siteParcel:DATA.parcels[state.parcel];
function scenNow(){
 const base=DATA.scenarios.find(s=>s.id===state.scen);
 const resDefault=state.mode==="map"?0.0:({d1:0.5,d2:0.85,d3:0.0})[state.parcel];
 const d={pod:base.pod,tw:base.tw,plate:base.plate.slice(),resShare:resDefault,retailPct:30};
 return Object.assign(d,state.custom);}
function run(){return C.checks(P(),scenNow(),state.channel);}
/* ---------- site mode: real parcels over CoV open data ---------- */
const ODS="https://opendata.vancouver.ca/api/explore/v2.1/catalog/datasets/";
async function qODS(ds,params){
 const u=new URL(ODS+ds+"/records");
 Object.entries(params).forEach(([k,v])=>u.searchParams.set(k,v));
 const r=await fetch(u);if(!r.ok)throw new Error(ds+" HTTP "+r.status);
 return r.json();}
async function fetchAllODS(ds,where,cap){
 let out=[],offset=0;
 while(out.length<cap){
  const d=await qODS(ds,{where,limit:100,offset});
  out=out.concat(d.results);
  if(!d.results.length||out.length>=Math.min(d.total_count,cap))break;
  offset+=100;}
 return out.slice(0,cap);}
async function resolveSiteAt(lon,lat){
 const pw="GEOM'POINT("+lon+" "+lat+")'";
 const z=await qODS("zoning-districts-and-labels",{where:"intersects(geom, "+pw+")",limit:5,select:"zoning_district"});
 const zs=z.results.map(r=>r.zoning_district);
 if(!zs.includes("DD"))throw new Error("This point is zoned "+(zs.join(", ")||"nothing here")+", not DD. The probe compiles the Downtown District only.");
 const parcel=await qODS("property-parcel-polygons",{where:"intersects(geom, "+pw+")",limit:1});
 if(!parcel.results.length)throw new Error("No parcel polygon at this point (streets and water are not parcels).");
 const [neighbours,streets,lanes,contours]=await Promise.all([
  fetchAllODS("property-parcel-polygons","within_distance(geom, "+pw+", 100m)",150),
  fetchAllODS("public-streets","within_distance(geom, "+pw+", 160m)",120),
  fetchAllODS("lanes","within_distance(geom, "+pw+", 160m)",120),
  fetchAllODS("elevation-contour-lines-1-metre-contours","within_distance(geom, "+pw+", 250m)",300)]);
 return{click:[lon,lat],note:"live query",parcel:parcel.results[0],neighbours,streets,lanes,contours,addresses:[]};}
function siteDeclKey(payload){
 const p=payload.parcel||{};
 return"site:"+String(p.civic_number||"x")+"-"+String(p.streetname||"x").toLowerCase().replace(/\s+/g,"-");}
function rebuildSite(){
 if(!state.sitePayload)return;
 const decl=state.declared[state.siteKey]||{};
 state.siteParcel=SITE.buildSiteParcel(state.sitePayload,SITE_DATA.cones.records,decl);
 if(state.siteParcel.error){mapMsg(state.siteParcel.error);state.siteParcel=null;}}
function adoptSitePayload(payload){
 state.sitePayload=payload;
 state.siteKey=siteDeclKey(payload);
 state.custom={};state.channel="none";
 rebuildSite();
 renderAll();
 /* never wipe the Leaflet-unavailable banner: it stays until the map works */
 if(state.siteParcel){
  if(typeof L==="undefined")mapMsg("Leaflet did not load (offline or CDN blocked): the map pane is unavailable; the baked fixture parcels still work fully.");
  else mapMsg("");}}
function mapMsg(t){
 const el=$("mapmsg");
 if(!t){el.style.display="none";el.textContent="";return;}
 el.style.display="block";el.textContent=t;}
let map=null,parcelHl=null;
function initMap(){
 if(map)return;
 map=L.map("map",{zoomControl:true}).setView([49.2800,-123.1180],15);
 L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  {maxZoom:19,attribution:"&copy; OpenStreetMap contributors"}).addTo(map);
 (SITE_DATA.ddBoundary.records||[]).forEach(r=>{
  L.geoJSON(r.geom,{style:{color:"#2C4E9E",weight:2,fill:false,dashArray:"6 4"}}).addTo(map);});
 (SITE_DATA.cones.records||[]).forEach(c=>{
  L.geoJSON(c.geom,{style:{color:"#0E8A8A",weight:1,fillColor:"#0E8A8A",fillOpacity:0.08}})
   .bindTooltip("View "+c.view_number+" - "+c.view_cone_name,{sticky:true}).addTo(map);});
 Object.entries(SITE_DATA.sites||{}).forEach(([k,fx])=>{
  L.circleMarker([fx.click[1],fx.click[0]],{radius:6,color:"#B4690E",fillColor:"#B4690E",fillOpacity:0.85})
   .bindTooltip("Baked fixture: "+(fx.parcel.civic_number||"")+" "+(fx.parcel.streetname||""))
   .on("click",e=>{L.DomEvent.stopPropagation(e);adoptSitePayload(fx);drawParcelHl();})
   .addTo(map);});
 map.on("click",async e=>{
  mapMsg("Resolving parcel at "+e.latlng.lat.toFixed(5)+", "+e.latlng.lng.toFixed(5)+" from CoV open data...");
  try{
   const payload=await resolveSiteAt(e.latlng.lng,e.latlng.lat);
   adoptSitePayload(payload);drawParcelHl();}
  catch(err){mapMsg(err.message+(err.message.indexOf("zoned")<0?" Offline? The three amber fixture markers work without a network.":""));}});}
function drawParcelHl(){
 if(!map)return;
 if(parcelHl){map.removeLayer(parcelHl);parcelHl=null;}
 if(!state.sitePayload)return;
 parcelHl=L.geoJSON(state.sitePayload.parcel.geom,{style:{color:"#C0392B",weight:3,fillOpacity:0.12}}).addTo(map);
 try{map.fitBounds(parcelHl.getBounds().pad(1.8));}catch(e){}}
window.setMode=m=>{
 state.mode=m;state.custom={};state.channel="none";
 $("mode_demo").setAttribute("aria-pressed",m==="demo");
 $("mode_map").setAttribute("aria-pressed",m==="map");
 $("demo_panel").style.display=m==="demo"?"":"none";
 $("site_panel").style.display=m==="map"?"":"none";
 $("map").style.display=m==="map"?"block":"none";
 if(m==="map"){
  /* Leaflet is a pinned CDN dependency: without a network the map tile pane
     is unavailable, but the baked fixtures and every verdict still run */
  if(typeof L==="undefined")mapMsg("Leaflet did not load (offline or CDN blocked): the map pane is unavailable; the baked fixture parcels below still work fully.");
  else{initMap();setTimeout(()=>map.invalidateSize(),0);}
  if(!state.sitePayload)adoptSitePayload(SITE_DATA.sites["granville-strip"]);}
 else mapMsg("");
 renderAll();
 if(m==="map"&&map)drawParcelHl();};
window.setSiteFixture=k=>{adoptSitePayload(SITE_DATA.sites[k]);if(map)drawParcelHl();};
window.declInput=(field,value)=>{
 const d=state.declared[state.siteKey]=state.declared[state.siteKey]||{};
 if(field.startsWith("cone:")){
  d.cones=d.cones||{};
  const id=field.slice(5);
  if(value===""||value===null)delete d.cones[id];else d.cones[id]=parseFloat(value);}
 else if(field==="ground_geodetic"||field==="figure1_declared"||field==="frontage"){
  if(value===""||value===null)delete d[field];else d[field]=parseFloat(value);}
 else{if(value===""||value===null)delete d[field];else d[field]=value;}
 saveDeclared();rebuildSite();renderAll();};
/* ---------- left column ---------- */
function renderParcels(){
 $("pchips").innerHTML=Object.values(DATA.parcels).map(p=>
  `<button class="pc" aria-pressed="${p.id===state.parcel}" onclick="setParcel('${p.id}')">
   <b>${p.label}</b><span>area ${p.attrs.fsr_area} · height area ${p.attrs.h_area} · ground ${p.attrs.ground_geodetic} m geodetic · ${p.attrs.frontage} x ${p.attrs.depth} m</span></button>`).join("");}
function renderSiteChips(){
 const cur=state.siteParcel;
 $("sitechips").innerHTML=
  `<div style="font-size:11.5px;color:var(--sub);margin-bottom:4px">Click any DD parcel on the map (live open-data query), or load a baked fixture:</div>`+
  Object.entries(SITE_DATA.sites||{}).map(([k,fx])=>{
   const lbl=((fx.parcel.civic_number||"")+" "+(fx.parcel.streetname||"")).trim();
   const sel=cur&&state.siteKey===siteDeclKey(fx);
   return `<button class="pc" aria-pressed="${sel}" onclick="setSiteFixture('${k}')"><b>${lbl}</b><span>${fx.note}</span></button>`;}).join("")+
  (cur?`<div style="font-size:11.5px;margin-top:5px"><b>${cur.label}</b> · ${cur.attrs.area} m2 · ground ${cur.attrs.ground_geodetic===null?"unresolved":cur.attrs.ground_geodetic+" m geodetic"} · ${cur.cones.length} cone(s) intersect the plan</div>`:"");}
function renderDeclInputs(){
 const cur=state.siteParcel;if(!cur){$("dinp").innerHTML="";return;}
 const d=state.declared[state.siteKey]||{};
 const letters=Object.keys(DATA.fsr_areas);
 const hs=Object.keys(DATA.h_areas);
 const opt=(vals,sel)=>`<option value="">- not declared -</option>`+vals.map(v=>`<option value="${v}" ${v===sel?"selected":""}>${v}</option>`).join("");
 let h=`<div class="drow"><label>ODP Map 1 area letter <span class="dc-chip">declared</span></label>
   <select onchange="declInput('fsr_area',this.value)">${opt(letters,d.fsr_area)}</select></div>
  <div class="drow"><label>ODP Map 3 height area <span class="dc-chip">declared</span></label>
   <select onchange="declInput('h_area',this.value)">${opt(hs,d.h_area)}</select></div>`;
 if(d.h_area==="3")h+=`<div class="drow"><label>Figure 1 plane height, m <span class="dc-chip">declared</span></label>
   <input type="number" step="0.1" value="${d.figure1_declared!==undefined?d.figure1_declared:""}" onchange="declInput('figure1_declared',this.value)"></div>`;
 (cur.cones||[]).forEach(c=>{
  h+=`<div class="drow"><label>View ${c.id} geodetic ceiling, m <span class="dc-chip">declared</span></label>
   <input type="number" step="0.1" value="${c.ceiling_geodetic!==null?c.ceiling_geodetic:""}" placeholder="not declared" onchange="declInput('cone:${c.id}',this.value)"></div>`;});
 h+=`<div class="drow"><label>Ground geodetic override, m <span class="dc-chip">declared</span></label>
   <input type="number" step="0.01" value="${d.ground_geodetic!==undefined?d.ground_geodetic:""}" placeholder="derived: ${cur.ground&&cur.ground.value!==null?cur.ground.value:"none"}" onchange="declInput('ground_geodetic',this.value)"></div>`;
 if(cur.attrs.is_corner===null||d.is_corner!==undefined)
  h+=`<div class="drow"><label>Corner status <span class="dc-chip">declared</span></label>
   <select onchange="declInput('is_corner',this.value===''?null:this.value==='corner')">
    <option value="">- unresolved -</option>
    <option value="corner" ${d.is_corner===true?"selected":""}>corner</option>
    <option value="interior" ${d.is_corner===false?"selected":""}>interior</option></select></div>`;
 if(cur.attrs.frontage===null||d.frontage!==undefined)
  h+=`<div class="drow"><label>Frontage override, m <span class="dc-chip">declared</span></label>
   <input type="number" step="0.1" value="${d.frontage!==undefined?d.frontage:""}" placeholder="unresolved" onchange="declInput('frontage',this.value)"></div>`;
 $("dinp").innerHTML=h;}
function renderSiteFacts(){
 const cur=state.siteParcel;if(!cur){$("sitefacts").innerHTML="";return;}
 const a=cur.attrs;
 const adjSummary=cur.adjacency.map((v,i)=>i+":"+v).join(" · ");
 $("sitefacts").innerHTML=
  `<div><b>Parcel ring</b> ${cur.polygon.length} vertices · area ${a.area} m2 (${a.area_sf} sf) · plan: CoV property-parcel-polygons</div>
   <div><b>Edges</b> ${adjSummary}</div>
   <div><b>Frontage</b> ${a.frontage!==null?a.frontage+" m ("+a.frontage_ft+" ft)":"unresolved - Data needed"} · ${a.is_corner===null?"corner status unresolved (unknown edge)":a.is_corner?"corner site":"interior site"} · centreline adjacency</div>
   <div><b>Ground</b> ${a.ground_geodetic!==null?a.ground_geodetic+" m geodetic":"unresolved"} · ${cur.ground.prov}</div>
   <div><b>Cones over the plan</b> ${cur.cones.length?cur.cones.map(c=>"view "+c.id).join(", "):"none"} · open-data view-cones polygons</div>
   ${cur.ring_facts&&(cur.ring_facts.dropped_close||cur.ring_facts.dropped_collinear)?`<div><b>Ring cleaning</b> ${cur.ring_facts.dropped_close} close + ${cur.ring_facts.dropped_collinear} collinear vertices removed · area drift ${cur.ring_facts.area_drift_pct}%</div>`:""}
   ${cur.notes?`<div><b>Notes</b> ${cur.notes}</div>`:""}`;}
function renderCensus(){
 const c=DATA.census;
 $("census").innerHTML=
  `<div class="m"><b>${c.measured.length}</b><span>measured</span></div>
   <div class="e"><b>${c.eligible_ceiling.length}</b><span>eligible</span></div>
   <div class="i"><b>${c.interpretive.length}</b><span>interpretive</span></div>
   <div class="d"><b>${c.discretionary.length}</b><span>discretionary</span></div>
   <div class="p"><b>${c.process.length}</b><span>process</span></div>`;}
function renderUses(){
 if(state.mode==="map"){
  const cur=state.siteParcel;
  const letter=cur?cur.attrs.fsr_area:null;
  const rg=letter?DATA.use_regimes[letter]:null;
  if(!rg){$("uses").innerHTML=`<div><span>Declare the ODP Map 1 letter to route the section 1 use list</span><span class="tag" style="color:var(--review)">DATA NEEDED</span></div>`;return;}
  const uni=DATA.use_regimes._universal||{};
  const uniRows=(uni.all||[]).concat(rg.dwelling==="listed"||rg.dwelling==="existing_2015"?(uni.where_dwelling||[]):[]);
  $("uses").innerHTML=rg.uses.map(u=>
   `<div><span>${u}</span><span class="tag" style="color:var(--proc)">DP BOARD</span></div>`).join("")+
   uniRows.map(u=>`<div><span>${u}</span><span class="tag" style="color:var(--proc)">DP BOARD</span></div>`).join("")+
   (rg.note?`<div><span style="color:var(--sub)">${rg.note}</span><span class="tag" style="color:var(--na)">${rg.cl}</span></div>`:
    `<div><span style="color:var(--sub)">Clause</span><span class="tag" style="color:var(--na)">${rg.cl}</span></div>`);
  return;}
 $("uses").innerHTML=(DATA.uses[state.parcel]||[]).map(u=>{
  /* ODP s.1 uses "may be permitted subject to DP Board conditions": never
     render an entitlement-style PERMITTED for a discretionary use list */
  const t=u[2]===true?['DP BOARD MAY PERMIT','var(--proc)']:u[2]===false?['NOT PERMITTED','var(--fail)']:['DP BOARD','var(--proc)'];
  return `<div><span>${u[1]}</span><span class="tag" style="color:${t[1]}">${t[0]}</span></div>`;}).join("");}
function renderSignals(){
 const p=P();
 if(p.site){
  $("sig").innerHTML=[
   `<div class="ok">Measured from open data: parcel ring, area, edge adjacency, cone plan intersections. Derived: ground elevation from 1 m contours. Declared: ${p.declared.join("; ")}.</div>`,
   `<div class="warn">The Map 1 letter and Map 3 height area have no permissive default: until declared, density, height and use rows read Data needed.</div>`,
   `<div class="ok">Stratification inverted: downtown the discretionary tier is the spine. FSR maxima and height increases render as ELIGIBLE, never PASS; the Development Permit Board decides.</div>`].join("");
  return;}
 $("sig").innerHTML=[
  `<div class="warn">Everything on this parcel that depends on a map is declared: ${p.declared.join("; ")}.</div>`,
  `<div class="ok">${p.notes}</div>`,
  `<div class="ok">Stratification inverted: downtown the discretionary tier is the spine. FSR maxima and height increases render as ELIGIBLE, never PASS; the Development Permit Board decides.</div>`,
  `<div class="ok">Cone mechanics (verbatim): two vertical boundaries in plan plus a horizontal lower boundary, the maximum geodetic height. Ceiling minus ground elevation is the buildable height, which this scene draws.</div>`].join("");}
/* ---------- right column ---------- */
function renderScen(){
 $("scen").innerHTML=DATA.scenarios.map(s=>
  `<button class="fc" aria-pressed="${s.id===state.scen}" onclick="setScen('${s.id}')"><b>${s.title}</b><span>podium ${s.pod} st${s.tw?` + tower ${s.tw} st`:""}</span></button>`).join("");}
function renderSteps(){
 const s=scenNow();
 const st=(k,lab,v,step,min,max)=>`<div class="st"><span>${lab}</span>
  <span><button onclick="bump('${k}',${-step},${min},${max})">-</button> <b>${v}</b> <button onclick="bump('${k}',${step},${min},${max})">+</button></span></div>`;
 $("steps").innerHTML=st("pod","Podium storeys",s.pod,1,1,8)+st("tw","Tower storeys",s.tw,2,0,60)
  +st("pw","Tower plate width",s.plate[0],2,10,40)+st("pd","Tower plate depth",s.plate[1],2,10,40)
  +st("resShare","Residential share",Math.round(s.resShare*100)+"%",0.05,0,1)
  +st("retailPct","Ground retail frontage",s.retailPct+"%",5,0,100);}
window.bump=(k,d,min,max)=>{
 const s=scenNow();
 if(k==="pw"||k==="pd"){const i=k==="pw"?0:1;const pl=s.plate.slice();pl[i]=Math.min(max,Math.max(min,pl[i]+d));state.custom.plate=pl;}
 else state.custom[k]=Math.round(Math.min(max,Math.max(min,(s[k])+d))*100)/100;
 renderAll();};
function renderChips(){
 const a=P().attrs,A=a.fsr_area?DATA.fsr_areas[a.fsr_area]:null;
 if(!A){$("chips").innerHTML=`<div style="font-size:11.5px;color:var(--sub)">Density pathways route by the ODP Map 1 letter - declare it in the site panel.</div>`;return;}
 const chips=[["none","Base ceiling","area "+a.fsr_area+" table value"],
  ["transfer","Heritage transfer +10%","3.14 - donor ledger declared"]];
 if(A.social_fsr)chips.push(["social","Social housing 5.00","3.2(b) - at least 67% of residential floor area"]);
 if(A.bigsite_fsr)chips.push(["bigsite","Big site 5.00","3.1 - 175/200 ft thresholds"]);
 if(a.fsr_area==="C2")chips.push(["c2rental","C2 dwelling density 6.00","3.2(a) - frontage and tenure gates"]);
 $("chips").innerHTML=chips.map(c=>
  `<button class="fc" aria-pressed="${state.channel===c[0]}" onclick="setChannel('${c[0]}')"><b>${c[1]}</b><span>${c[2]}</span></button>`).join("");}
function badgeColor(b){return b==="PASS"?"var(--pass)":b==="FAIL"?"var(--fail)":b==="ELIGIBLE"?"var(--elig)":
 b==="REVIEW"?"var(--review)":b==="ADVISORY"?"var(--purple)":b==="PROCESS"?"var(--proc)":"var(--na)";}
function renderChecks(){
 const {b,rows}=run();
 const head=`<div class="ghead"><h3>Scheme under the two rulebooks and one geometry</h3>
  <span>GFA ${b.gfa} m2 · FSR ${b.fsr.toFixed(2)} · top ${b.top} m (${b.topGeo} m geodetic)</span></div>`;
 $("checks").innerHTML=head+rows.map(r=>
  `<div class="crow ${r.badge==="FAIL"?"fail":""}"><div class="rt">
   <span class="clx">${r.cl}</span>
   <span class="rn">${r.name}${r.decl?'<span class="prov dc">declared</span>':""}</span>
   <span class="bd" style="color:${badgeColor(r.badge)}">${r.badge}</span></div>
   ${r.measured||r.note?`<div class="rm">${r.measured}${r.note?" · "+r.note:""}</div>`:""}</div>`).join("");
 renderAI(rows);}
function renderDocket(){
 $("docket").innerHTML=state.docket.map(d=>
  `<div class="crow"><div class="rt"><span class="clx">${d.no}</span><span class="rn">${d.title}</span>
   <span class="bd" style="color:var(--na)">${d.prov}</span></div><div class="rm">${d.body}</div></div>`).join("");}
/* ---------- live model calls ---------- */
async function llm(prompt,max){
 const r=await fetch("https://api.anthropic.com/v1/messages",{method:"POST",
  headers:{"Content-Type":"application/json"},
  body:JSON.stringify({model:"claude-sonnet-4-6",max_tokens:max||1000,
   messages:[{role:"user",content:prompt}]})});
 const d=await r.json();return d.content.filter(x=>x.type==="text").map(x=>x.text).join("\n");}
function renderAI(rows){
 const hasEncroach=rows.some(r=>r.cl==="PVG 3.1.2-3.1.5");
 $("aiw").innerHTML=`<b>Live model tier (never a verdict)</b><br>
  <span style="color:var(--sub);font-size:11.5px">The checker above is deterministic and closed. The model may only narrate guideline intent, draft interpretation code for the docket, or propose parameters that the checker then judges.</span><br><br>
  <button onclick="aiAdvisory()">Guidelines advisory</button>
  ${hasEncroach?'<button style="margin-left:6px" onclick="aiEncroach()">Draft encroachment interpretation (JIT)</button>':""}
  <button style="margin-left:6px" onclick="aiPropose()">Propose a massing</button>
  <pre id="aiout" style="display:none"></pre>`;}
window.aiAdvisory=async()=>{
 const o=$("aiout");o.style.display="block";o.textContent="calling the model...";
 const {b}=run(),p=P();
 try{o.textContent=await llm(
 `You are the advisory tier of a zoning workbench for the Vancouver Downtown District (DD). You never issue verdicts; the deterministic checker does that. In 130 words or fewer, narrate how this scheme sits against the intent of the Downtown ODP and Public Views Guidelines: parcel "${p.label}", area ${p.attrs.fsr_area}, height area ${p.attrs.h_area}; podium ${b.pod} storeys, tower ${b.tw} storeys at ${b.pw}x${b.pd} m, top ${b.topGeo} m geodetic against a declared cone ceiling of ${(p.cones[0]||{}).ceiling_geodetic} m. Speak to skyline shape, the pedestrian realm, and what the DP Board will weigh. End with: This is advisory, not a determination.`,400);}
 catch(e){o.textContent="model call failed: "+e.message;}};
window.aiEncroach=async()=>{
 const o=$("aiout");o.style.display="block";o.textContent="drafting interpretation code...";
 try{const code=await llm(
 `Write a single JavaScript function isMinorEncroachment(element) for a zoning workbench docket. Input: {kind, heightOverCeiling_m, translucent, openSided, isVegetation, hardshipDemonstrated}. Encode Public Views Guidelines 3.1.2-3.1.5 verbatim logic: only rooftop amenity safety elements, vegetation or climate technologies qualify; must be low-profile or translucent (vegetation exempt); open-sided if a shade structure; never more than 2.0 m over, and only on demonstrated hardship; opaque habitable floors never qualify. Return {qualifies:boolean, reasons:[...]}. Reply with only the code, no prose, no backticks.`,700);
 o.textContent=code;
 state.docket.push({no:"#"+String(state.docket.length+1).padStart(3,"0"),
  title:"JIT interpretation drafted: minor encroachment classifier (PVG 3.1.2-3.1.5)",prov:"model draft, pending human sign-off",
  body:"Interpretation-as-code for the docket; the deterministic checker does not execute unsigned drafts."});
 renderDocket();}catch(e){o.textContent="model call failed: "+e.message;}};
window.aiPropose=async()=>{
 const o=$("aiout");o.style.display="block";o.textContent="asking for parameters...";
 const p=P(),c=p.cones[0]||{},a=p.attrs;
 if(!a.fsr_area){o.textContent="declare the ODP Map 1 letter first: the FSR ceiling routes by it";return;}
 const f=C.fsrCeil(p,state.channel);
 const fw=a.frame_w!==undefined?a.frame_w:a.frontage,fd=a.frame_d!==undefined?a.frame_d:a.depth;
 const coneTxt=c.id?(c.ringLocal?
  `a view cone plan polygon (view ${c.id}) crosses the site${c.ceiling_geodetic!==null&&c.ceiling_geodetic!==undefined?` with a declared geodetic ceiling of ${c.ceiling_geodetic} m`:" and its geodetic ceiling is NOT declared, so treat any encroachment as unresolved"}`:
  `a view cone ceiling at ${c.ceiling_geodetic} m geodetic covers part of the site beyond a line ${c.edge_offset} m from the front, bearing ${c.bearing} degrees`):
  "no view cone crosses the site plan";
 try{const t=await llm(
 `You are a parametric massing assistant for the Vancouver Downtown District. Site frame ${fw} x ${fd} m (area ${a.area} m2), ground ${a.ground_geodetic} m geodetic. Hard geometry: ${coneTxt}. FSR ceiling to seek under: ${f.ceil}. Podium storeys are 4.2 m, tower storeys 3.05 m. Reply ONLY with JSON: {"pod":int 1-8,"tw":int 0-60,"plate":[w,d] metres 10-40,"px":number,"py":number} placing the tower plate at px,py from the front-left corner so the tower clears the cone or stays under its ceiling while using the FSR room.`,300);
 const j=JSON.parse(t.replace(/```json|```/g,"").trim());
 const v=C.validateProposal(j,P());
 if(!v.ok){o.textContent="model proposal REJECTED before the checker:\n- "+v.errors.join("\n- ")+"\nraw: "+JSON.stringify(j);return;}
 state.custom={pod:j.pod,tw:j.tw,plate:j.plate,px:j.px,py:j.py,resShare:scenNow().resShare,retailPct:scenNow().retailPct};
 o.textContent="validated and applied: "+JSON.stringify(j)+"\nThe deterministic checker now judges it below.";
 renderAll();}catch(e){o.textContent="model call failed or returned non-JSON: "+e.message;}};
/* ---------- three.js scene ---------- */
let scene,cam,ren,rot={a:-0.6,b:0.32,d:190,tx:0,ty:26,tz:0},drag=null,towerMesh=null;
function M(c,o){return new THREE.MeshLambertMaterial({color:c,transparent:o!==undefined,opacity:o!==undefined?o:1});}
function box(g,x0,y0,z0,w,h,d,mat){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);
 m.position.set(x0+w/2,z0+h/2,-(y0+d/2));g.add(m);return m;}
function line(g,pts,c,dash){const geo=new THREE.BufferGeometry().setFromPoints(pts.map(p=>new THREE.Vector3(p[0],p[2],-p[1])));
 const mat=dash?new THREE.LineDashedMaterial({color:c,dashSize:3,gapSize:2}):new THREE.LineBasicMaterial({color:c});
 const l=new THREE.Line(geo,mat);if(dash)l.computeLineDistances();g.add(l);return l;}
function sprite(g,txt,x,y,z,s){const cv=document.createElement("canvas");cv.width=256;cv.height=64;
 const c2=cv.getContext("2d");c2.font="26px sans-serif";c2.fillStyle="#DCE4F5";c2.textAlign="center";c2.fillText(txt,128,40);
 const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(cv),transparent:true}));
 sp.position.set(x,z,-y);sp.scale.set(s||26,(s||26)/4,1);g.add(sp);}
function mountains(g){
 const grp=new THREE.Group();
 const ridge=[[-560,90],[-420,150],[-330,208],[-262,238],[-218,252],[-176,246],[-118,196],[-40,158],[36,206],[96,168],[188,120],[320,150],[470,86],[620,50]];
 const shape=new THREE.Shape();shape.moveTo(ridge[0][0],0);ridge.forEach(p=>shape.lineTo(p[0],p[1]));shape.lineTo(620,0);shape.closePath();
 const mesh=new THREE.Mesh(new THREE.ShapeGeometry(shape),new THREE.MeshBasicMaterial({color:0x2A3550}));
 mesh.position.set(0,0,560);mesh.rotation.y=Math.PI;grp.add(mesh);
 const snow=new THREE.Shape();snow.moveTo(-262,238);snow.lineTo(-218,252);snow.lineTo(-176,246);snow.lineTo(-196,222);snow.lineTo(-240,220);snow.closePath();
 const sm=new THREE.Mesh(new THREE.ShapeGeometry(snow),new THREE.MeshBasicMaterial({color:0x8FA2C8}));
 sm.position.set(0,0.5,559.5);sm.rotation.y=Math.PI;grp.add(sm);
 g.add(grp);
 sprite(g,"the Two Sisters",-40,-540,268,90);}
let webglDead=false;
function drawAll(){
 if(webglDead)return;
 const holder=$("cv");
 if(!ren){
  try{ren=new THREE.WebGLRenderer({canvas:holder,antialias:true});}
  catch(e){webglDead=true;
   $("hint").textContent="WebGL unavailable in this browser: the 3D scene is off; every panel and verdict still runs.";
   $("geod").textContent="";return;}
  cam=new THREE.PerspectiveCamera(46,1,0.5,4000);bindPointer(holder);}
 const w=holder.clientWidth||holder.parentElement.clientWidth,h=560;
 ren.setSize(w,h,false);cam.aspect=w/h;cam.updateProjectionMatrix();
 scene=new THREE.Scene();scene.background=new THREE.Color(0x101521);
 scene.fog=new THREE.Fog(0x101521,600,1600);
 scene.add(new THREE.AmbientLight(0xffffff,0.62));
 const sun=new THREE.DirectionalLight(0xffffff,0.85);sun.position.set(-140,220,180);scene.add(sun);
 const p=P(),a=p.attrs,{b,rows}=run();
 const g=new THREE.Group();scene.add(g);
 const poly=p.polygon||null;
 const fw=a.frame_w!==undefined?a.frame_w:a.frontage,fd=a.frame_d!==undefined?a.frame_d:a.depth;
 const shapeOf=ring=>{const sh=new THREE.Shape();ring.forEach((q,i)=>i?sh.lineTo(q[0],q[1]):sh.moveTo(q[0],q[1]));sh.closePath();return sh;};
 const extrude=(grp,ring,z0,h,mat)=>{
  const m=new THREE.Mesh(new THREE.ExtrudeGeometry(shapeOf(ring),{depth:h,bevelEnabled:false}),mat);
  m.rotation.x=-Math.PI/2;m.position.y=z0;grp.add(m);return m;};
 /* ground and street */
 box(g,-320,-360,-0.6,1040,0.6,1100,M(0x171D2C));
 if(!poly){
  box(g,-320,-26,-0.3,1040,0.3,26,M(0x232B3F));
  sprite(g,"street (south) - origin side",a.frontage/2,-16,6,60);}
 /* site slab */
 if(poly){
  extrude(g,poly,0,0.5,M(0x3A445C));
  line(g,poly.concat([poly[0]]).map(q=>[q[0],q[1],0.6]),0xAFB9D6);
  /* neighbouring parcels as thin context slabs */
  (p.neighboursLocal||[]).forEach(r=>{extrude(g,r,0,0.35,M(0x232B3F));});
  /* street edges labelled from measured adjacency */
  (p.adjacency||[]).forEach((v,i)=>{
   if(v!=="street"&&v!=="lane")return;
   const q1=poly[i],q2=poly[(i+1)%poly.length];
   sprite(g,v,(q1[0]+q2[0])/2,(q1[1]+q2[1])/2-4,2.5,26);});}
 else{
  box(g,0,0,0,a.frontage,0.5,a.depth,M(0x3A445C));
  line(g,[[0,0,0.6],[a.frontage,0,0.6],[a.frontage,a.depth,0.6],[0,a.depth,0.6],[0,0,0.6]],0xAFB9D6);}
 /* podium and tower */
 const pod=poly?extrude(g,poly,0.5,b.podH,M(0xB9B2A2)):box(g,0,0,0.5,a.frontage,b.podH,a.depth,M(0xB9B2A2));
 towerMesh=null;
 if(b.tw>0){towerMesh=box(g,b.px,b.py,0.5+b.podH,b.pw,b.top-b.podH,b.pd,M(0xD8D2C4));
  towerMesh.userData.tower=true;
  const e=new THREE.LineSegments(new THREE.EdgesGeometry(towerMesh.geometry),new THREE.LineBasicMaterial({color:0x8E8877}));
  e.position.copy(towerMesh.position);g.add(e);}
 /* mountains and sightline: demo scenery only (site cones carry no bearing) */
 if($("ly_mtn").checked&&!p.site)mountains(g);
 (p.cones||[]).forEach(c=>{
  if(c.ringLocal){
   if(!$("ly_cone").checked)return;
   const ring=c.ringLocal;
   line(g,ring.concat([ring[0]]).map(q=>[q[0],q[1],0.8]),0x18C2C2);
   if(c.ceiling_geodetic!==null&&a.ground_geodetic!==null){
    const ceilAGL=c.ceiling_geodetic-a.ground_geodetic;
    const slab=new THREE.Mesh(new THREE.ShapeGeometry(shapeOf(ring)),
     new THREE.MeshBasicMaterial({color:0x18C2C2,transparent:true,opacity:0.13,side:THREE.DoubleSide}));
    slab.rotation.x=-Math.PI/2;slab.position.y=ceilAGL;g.add(slab);
    line(g,ring.concat([ring[0]]).map(q=>[q[0],q[1],ceilAGL]),0x2FE0E0);
    sprite(g,"view "+c.id+" ceiling "+c.ceiling_geodetic+" m geodetic ("+C.R(ceilAGL,1)+" m here)",fw/2,fd+30,ceilAGL+7,120);}
   else{
    sprite(g,"view "+c.id+" plan (ceiling not declared)",fw/2,fd+26,16,110);}
   return;}
  const th=c.bearing*Math.PI/180,ceilAGL=c.ceiling_geodetic-a.ground_geodetic;
  if($("ly_cone").checked){
   /* boundary trace on the ground across the whole block */
   const x0=-260,x1=260,yAt=x=>c.edge_offset+Math.tan(th)*(x-a.frontage/2);
   line(g,[[x0,yAt(x0),0.7],[x1,yAt(x1),0.7]],0x18C2C2);
   /* the geodetic ceiling: a vast translucent slab over the cone side */
   const slab=new THREE.Mesh(new THREE.PlaneGeometry(1000,760),new THREE.MeshBasicMaterial({color:0x18C2C2,transparent:true,opacity:0.13,side:THREE.DoubleSide}));
   slab.rotation.x=-Math.PI/2;slab.rotation.z=-th;
   const cx=a.frontage/2-Math.sin(th)*0,cy=c.edge_offset+380*Math.cos(th);
   slab.position.set(a.frontage/2+Math.sin(-th)*380*0+0,ceilAGL,-(cy));
   scene.add(slab);
   const rim=new THREE.Mesh(new THREE.PlaneGeometry(1000,2.2),new THREE.MeshBasicMaterial({color:0x2FE0E0,transparent:true,opacity:0.8,side:THREE.DoubleSide}));
   rim.rotation.z=0;rim.position.set(a.frontage/2,ceilAGL,-(yAt(a.frontage/2)));rim.rotation.y=-th;scene.add(rim);
   sprite(g,"view "+c.id+" ceiling "+c.ceiling_geodetic+" m geodetic ("+C.R(ceilAGL,1)+" m here)",a.frontage/2,c.edge_offset+46,ceilAGL+7,120);
  }
  if($("ly_sight").checked){
   line(g,[[a.frontage/2,-330,26],[a.frontage/2- Math.tan(th)*860*0, 530, 250]],0x2FE0E0,true);
   box(g,a.frontage/2-1.4,-332,0,2.8,24,2.8,M(0x2FE0E0,0.9));
   sprite(g,"origin: "+c.origin,a.frontage/2,-352,34,120);}});
 /* height bands */
 if($("ly_hband").checked&&a.h_area&&DATA.h_areas[a.h_area]){
  const H=DATA.h_areas[a.h_area];
  const basic=(H.basic!==null&&H.basic!==undefined)?H.basic:p.figure1_declared;
  const outline=poly?poly.concat([poly[0]]):[[0,0],[a.frontage,0],[a.frontage,a.depth],[0,a.depth],[0,0]];
  [(basic!==null&&basic!==undefined?[basic,0x7FA6FF,"basic "+basic+" m"]:null),
   (H.inc?[H.inc,0x4C6FD1,"increased "+H.inc+" m"]:null)].filter(Boolean).forEach(([v,c2,lab])=>{
   line(g,outline.map(q=>[q[0],q[1],v]),c2);
   sprite(g,lab,fw+16,4,v,52);});}
 if($("ly_dims").checked){
  if(a.frontage!==null&&a.frontage!==undefined)sprite(g,a.frontage+" m frontage",fw/2,-7,2,42);
  sprite(g,"top "+b.top+" m"+(b.topGeo!==null?" = "+b.topGeo+" m geodetic":""),b.px+b.pw/2,b.py+b.pd/2,b.top+5,110);}
 /* geodetic readout */
 const declaredCones=(p.cones||[]).filter(c=>c.ceiling_geodetic!==null&&c.ceiling_geodetic!==undefined);
 if(a.ground_geodetic===null||a.ground_geodetic===undefined)
  $("geod").innerHTML="ground elevation unresolved<br>structure "+b.top+" m";
 else if(declaredCones.length&&b.topGeo!==null){
  const worst=declaredCones.reduce((w,c)=>{const m=C.R(c.ceiling_geodetic-b.topGeo,1);return(w===null||m<w.m)?{c,m}:w;},null);
  $("geod").innerHTML="ground "+a.ground_geodetic+" m geodetic<br>structure "+b.top+" m -> top "+b.topGeo+" m<br>view "+worst.c.id+" ceiling "+worst.c.ceiling_geodetic+" m · margin <b style='color:"+(worst.m>=0?"#37D08A":"#FF7A6B")+"'>"+worst.m+" m</b>"+((p.cones||[]).length>declaredCones.length?"<br>"+((p.cones||[]).length-declaredCones.length)+" cone(s) without a declared ceiling":"");}
 else if((p.cones||[]).length)
  $("geod").innerHTML="ground "+a.ground_geodetic+" m geodetic<br>structure "+b.top+" m -> top "+b.topGeo+" m<br>"+(p.cones||[]).length+" cone(s) over the plan · no ceiling declared";
 else
  $("geod").innerHTML="ground "+a.ground_geodetic+" m geodetic<br>structure "+b.top+" m -> top "+b.topGeo+" m<br>no view cone over the plan";
 cam.position.set(rot.tx+rot.d*Math.sin(rot.a)*Math.cos(rot.b),rot.ty+rot.d*Math.sin(rot.b),rot.tz+rot.d*Math.cos(rot.a)*Math.cos(rot.b));
 cam.lookAt(rot.tx,rot.ty,rot.tz);
 ren.render(scene,cam);}
function bindPointer(el){
 let last=null,mode=null;
 const ray=new THREE.Raycaster(),v2=new THREE.Vector2();
 const pick=e=>{const r=el.getBoundingClientRect();
  v2.x=((e.clientX-r.left)/r.width)*2-1;v2.y=-((e.clientY-r.top)/r.height)*2+1;
  ray.setFromCamera(v2,cam);return ray;};
 el.addEventListener("pointerdown",e=>{
  last=[e.clientX,e.clientY];mode=e.shiftKey?"pan":"orbit";
  if(towerMesh){const hit=pick(e).intersectObject(towerMesh);
   if(hit.length){mode="tower";el.style.cursor="move";}}
  el.setPointerCapture(e.pointerId);});
 el.addEventListener("pointermove",e=>{
  if(!last)return;const dx=e.clientX-last[0],dy=e.clientY-last[1];last=[e.clientX,e.clientY];
  if(mode==="orbit"){rot.a-=dx*0.005;rot.b=Math.min(1.35,Math.max(0.06,rot.b+dy*0.004));drawAll();}
  else if(mode==="pan"){rot.tx-=dx*0.12*Math.cos(rot.a);rot.tz+=dx*0.12*Math.sin(rot.a);rot.ty=Math.max(4,rot.ty+dy*0.14);drawAll();}
  else if(mode==="tower"&&towerMesh){
   const pl=new THREE.Plane(new THREE.Vector3(0,1,0),0),pt=new THREE.Vector3();
   pick(e).ray.intersectPlane(pl,pt);
   const a=P().attrs,s=scenNow();
   const fw=a.frame_w!==undefined?a.frame_w:a.frontage,fd=a.frame_d!==undefined?a.frame_d:a.depth;
   state.custom.px=C.R(Math.min(fw-s.plate[0],Math.max(0,pt.x-s.plate[0]/2)),1);
   state.custom.py=C.R(Math.min(fd-s.plate[1],Math.max(0,-pt.z-s.plate[1]/2)),1);
   renderAll();}});
 el.addEventListener("pointerup",e=>{last=null;mode=null;el.style.cursor="grab";});
 el.addEventListener("wheel",e=>{e.preventDefault();
  if(towerMesh&&pick(e).intersectObject(towerMesh).length){
   const s=scenNow();state.custom.tw=Math.max(0,Math.min(60,s.tw+(e.deltaY<0?1:-1)));renderAll();}
  else{rot.d=Math.min(900,Math.max(60,rot.d*(e.deltaY>0?1.07:0.93)));drawAll();}},{passive:false});}
/* ---------- wiring ---------- */
window.setParcel=id=>{state.parcel=id;state.custom={};state.channel="none";renderAll();};
window.setScen=id=>{state.scen=id;state.custom={};renderAll();};
window.setChannel=c=>{state.channel=state.channel===c?"none":c;renderAll();};
function renderFoot(){
 const c=DATA.census;
 const total=c.measured.length+c.eligible_ceiling.length+c.interpretive.length+c.discretionary.length+c.process.length;
 $("foot").innerHTML=`<b>Probe verdict census:</b> of ${total} classified provisions, ${c.measured.length} are measured, ${c.eligible_ceiling.length} are discretionary ceilings (ELIGIBLE), ${c.interpretive.length} interpretive, ${c.discretionary.length} discretionary decisions and ${c.process.length} process gates. The by-law split them first: its Interpretation section separates regulations from interpretive requirements, and this probe just finishes the sentence. Sources: ${DATA.meta.sources.join(" · ")}. ${DATA.meta.disclaimer}`;}
function renderAll(){renderParcels();if(state.mode==="map"){renderSiteChips();renderDeclInputs();renderSiteFacts();}renderCensus();renderUses();renderSignals();renderScen();renderSteps();renderChips();renderChecks();renderDocket();renderFoot();drawAll();}
renderAll();
window.addEventListener("resize",drawAll);
