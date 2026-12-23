// A read-only projected topology inspector: selecting never applies a repair.
const el=(tag,text='')=>{const n=document.createElement(tag);n.textContent=text;return n;};
const btn=(text,action)=>{const n=el('button',text);n.type='button';n.dataset.groupReviewAction=action;return n;};
const svgEl=(tag,attrs={})=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));return n;};
const labels={UNRESOLVED_IN_MODEL_CONNECTION:'Unresolved in-model connection',BOUNDARY_EVIDENCE_INCOMPLETE:'Boundary evidence incomplete',SOURCE_BOUNDARY_SUPPORTED:'Source boundary supported'};
const colors={UNRESOLVED_IN_MODEL_CONNECTION:'#ffb45e',BOUNDARY_EVIDENCE_INCOMPLETE:'#d3a8ff',SOURCE_BOUNDARY_SUPPORTED:'#5bd4b0'};
const unique=a=>[...new Set(a)];
const add=(m,k,v)=>{if(!m.has(k))m.set(k,[]);m.get(k).push(v);};
const pointText=p=>Array.isArray(p)?p.map(x=>Number(x).toFixed(3)).join(', ')+' mm':'not established';
const vec=(a,b)=>a.map((x,i)=>x-b[i]);
const norm=a=>Math.hypot(...a);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0);
const valid=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite);
function samples(s,A){
  const a=A.get(s.startAnchorId).point,b=A.get(s.endAnchorId).point,arc=s.meta?.arc;
  if(!arc||!valid(arc.centerMm)||!valid(arc.normal)||!Number.isFinite(arc.sweepRad)||!norm(arc.normal))return [a,b];
  const n=arc.normal.map(x=>x/norm(arc.normal)),v=vec(a,arc.centerMm),nv=cross(n,v),steps=Math.max(6,Math.ceil(Math.abs(arc.sweepRad)*12)),out=[a];
  for(let i=1;i<steps;i++){const t=arc.sweepRad*i/steps,c=Math.cos(t),sn=Math.sin(t);out.push(arc.centerMm.map((x,k)=>x+v[k]*c+nv[k]*sn+n[k]*dot(n,v)*(1-c)));}
  out.push(b);return out;
}
const projection={ISO:([x,y,z])=>[(x-y)*Math.SQRT1_2,(x+y)/Math.sqrt(6)-z*Math.sqrt(2/3)],XY:([x,y])=>[x,-y],XZ:([x,y,z])=>[x,-z],YZ:([x,y,z])=>[y,-z]};
export function showJsonViewerUxmlGroupReview(result,{basis='Selected export preview — not applied'}={}){
  const g=result.graph,r=result.groupReview,A=new Map(g.anchors.map(a=>[a.id,a])),S=new Map(g.segments.map(s=>[s.id,s])),G=new Map(r.groups.map(q=>[q.id,q])),I=new Map(r.issues.map(i=>[i.id,i])),J=new Map(r.junctions.map(j=>[j.id,j]));
  const inc=new Map();for(const s of S.values())for(const id of [s.startAnchorId,s.endAnchorId])add(inc,id,s.id);
  const pathSamples=new Map([...S].map(([id,s])=>[id,samples(s,A)]));
  let mode='groups',activeGroup=null,activeIssue=null,activeJunction=null,fitAll=true,axis='ISO';
  const d=el('dialog');d.className='json-viewer-uxml-repair-dialog json-viewer-uxml-group-review-dialog';d.setAttribute('aria-label','UXML connected group review');
  const head=el('h2','UXML connected group review'),note=el('p',basis+' · Read-only. Source boundaries are not plant qualification. No repair, snap or model edit is performed here.');
  const metric=el('p');metric.dataset.groupReviewSummary='';metric.textContent=r.summary.groups+' groups · '+Object.keys(labels).map(k=>(r.summary.classes[k]||0)+' '+labels[k].toLowerCase()).join(' · ')+' · '+r.summary.blockedJunctions+' blocked junctions'+(r.summary.supportPreservingAlternatives?' ('+r.summary.supportPreservingAlternatives+' separate support-preserving options)':'');
  const layout=el('div');layout.className='uxml-review-layout';
  const left=el('aside'),main=el('div'),toolbar=el('div');toolbar.className='uxml-review-toolbar';
  const groupTab=btn('Groups','groups'),junctionTab=btn('Blocked junctions','junctions'),issueTab=btn('Other issues','issues');toolbar.append(groupTab,junctionTab,issueTab);
  const search=el('input');search.type='search';search.placeholder='Filter by group, source name or reason';search.setAttribute('aria-label','Filter topology review');
  const list=el('div');list.className='uxml-review-list';list.dataset.groupReviewList='';left.append(toolbar,search,list);
  const plotToolbar=el('div');plotToolbar.className='uxml-review-toolbar';
  const fit=btn('Fit selection','fit-selection'),all=btn('Fit all','fit-all'),project=el('select');project.setAttribute('aria-label','Topology projection');
  for(const key of Object.keys(projection)){const opt=el('option',key==='ISO'?'Isometric':key+' plane');opt.value=key;project.append(opt);}
  plotToolbar.append(fit,all,project);
  const legend=el('p','Paths = existing members; selected reference: cyan source, dashed magenta target; ring = centre/reciprocal point, square = declared terminal. No new connection drawn.');legend.className='uxml-review-legend';
  const svg=svgEl('svg',{viewBox:'0 0 820 440',role:'img','aria-label':'Projected source topology; use the group list or select a path'});svg.classList.add('uxml-review-svg');
  const details=el('div');details.className='uxml-review-details';details.dataset.groupReviewDetails='';
  main.append(plotToolbar,legend,svg,details);layout.append(left,main);
  const close=btn('Close review','close');d.append(head,note,metric,layout,close);
  const active=()=>activeJunction?J.get(activeJunction):activeIssue?I.get(activeIssue):activeGroup?G.get(activeGroup):null;
  const selectGroup=id=>{activeGroup=id;activeIssue=null;activeJunction=null;fitAll=false;render();};
  const selectIssue=id=>{const i=I.get(id);if(i?.junctionId&&J.has(i.junctionId)){selectJunction(i.junctionId);return;}activeIssue=id;activeGroup=null;activeJunction=null;fitAll=false;render();};
  const selectJunction=id=>{activeJunction=id;activeGroup=null;activeIssue=null;fitAll=false;render();};
  function row(title,sub,action,id,selected,color,callback){
    const b=btn('',action);b.className='uxml-review-row';b.dataset.reviewId=id;b.setAttribute('aria-pressed',String(selected));if(color)b.style.borderLeftColor=color;
    b.append(el('strong',title),el('span',sub));b.onclick=callback;list.append(b);
  }
  function renderList(){
    list.replaceChildren();
    for(const [b,key] of [[groupTab,'groups'],[junctionTab,'junctions'],[issueTab,'issues']])b.setAttribute('aria-pressed',String(mode===key));
    const query=search.value.trim().toLowerCase(),match=x=>!query||x.toLowerCase().includes(query);
    if(mode==='groups'){for(const q of r.groups){
      const label=labels[q.classification],title=q.id+' · '+q.segmentIds.length+' member'+(q.segmentIds.length===1?'':'s');
      if(match([title,label,...q.branchNames,...q.lineNames].join(' ')))row(title,label+' · '+q.freeEndpointIds.length+' ends','group',q.id,q.id===activeGroup,colors[q.classification],()=>selectGroup(q.id));
    }}
    else if(mode==='junctions'){for(const j of r.junctions.filter(j=>j.blocked))if(match([j.sourceName,j.pipelineRef,j.blocked,j.reference?.branch,j.reference?.reference,...j.groupIds].join(' ')))row(j.sourceName,j.kind+' · '+j.groupIds.join(', ')+' · '+j.blocked,'junction',j.id,j.id===activeJunction,'#f18ed8',()=>selectJunction(j.id));}
    else {for(const i of r.issues.filter(i=>i.kind!=='JUNCTION_REVIEW'))if(match([i.description,i.status,i.kind,...i.groupIds].join(' ')))row(i.description,i.kind+' · '+i.status+' · '+i.groupIds.join(', '),'issue',i.id,i.id===activeIssue,'#ffb45e',()=>selectIssue(i.id));}
    if(!list.children.length)list.append(el('p','No matching records.'));
  }
  function renderDetails(){
    details.replaceChildren();const q=active();
    if(!q){details.append(el('h3','All groups'),el('p','Choose a group or blocked junction to fit the actual source coordinates. A split line name alone does not prove a connection.'));return;}
    if(activeGroup){
      details.append(el('h3',q.id+' · '+labels[q.classification]),el('p',q.anchorIds.length+' anchors · '+q.segmentIds.length+' member'+(q.segmentIds.length===1?'':'s')+' · '+q.boundaries.length+' source-supported ends · '+q.unexplainedFreeEndpointIds.length+' unexplained ends'));
      const branches=el('details'),sum=el('summary',q.branchNames.length+' source branches');branches.append(sum,el('p',q.branchNames.join(' · ')));details.append(branches);
      const b=el('details'),bs=el('summary',q.boundaries.length+' source boundary records');b.append(bs);for(const x of q.boundaries)b.append(el('p',x.anchorId+' ['+pointText(x.pointMm)+'] · '+x.evidence.map(e=>e.kind+(e.sourceName?' '+e.sourceName:e.record?.reference?' '+e.record.reference:'')).join(' | ')));details.append(b);
      if(q.markerIds.length){const markerDetails=el('details');markerDetails.append(el('summary',q.markerIds.length+' source markers'));for(const m of r.markers.filter(m=>q.markerIds.includes(m.sourceNodeId)))markerDetails.append(el('p',m.kind+' · '+m.sourceName+' · '+m.anchorId+' ['+pointText(m.pointMm)+']'));details.append(markerDetails);}
      if(q.omittedSourceIds.length){const omitted=el('details');omitted.append(el('summary',q.omittedSourceIds.length+' omitted source items'));for(const m of r.omittedReview.filter(m=>q.omittedSourceIds.includes(m.sourceNodeId)))omitted.append(el('p',m.sourceName+' · '+m.evidence));details.append(omitted);}
      if(q.unexplainedFreeEndpointIds.length)details.append(el('p','Unexplained terminal anchors: '+q.unexplainedFreeEndpointIds.join(', ')));
      if(q.issueIds.length){const related=el('details');related.open=true;related.append(el('summary',q.issueIds.length+' related issues'));for(const id of q.issueIds){const i=I.get(id),b=btn(i.kind+' · '+i.description,'related-issue');b.dataset.reviewId=id;b.onclick=()=>{mode=i.junctionId?'junctions':'issues';selectIssue(id);};related.append(b);}details.append(related);}
    }else if(activeJunction){
      details.append(el('h3',q.sourceName),el('p','BLOCKED — '+q.blocked),el('p','Centre: '+pointText(q.centerMm)+' · '+(q.centerAnchorId||'no unique host anchor')),el('p','Declared terminal: '+pointText(q.terminalMm)+' · '+(q.terminalAnchorId||'no unique terminal anchor')),el('p','Source reference: '+(q.reference?.branch||'not unique')+' '+(q.reference?.side||'')+' → '+(q.reference?.reference||'unavailable')),el('p','Source groups: '+(q.groupIds.join(', ')||'unattributed')+' · host: '+q.pipelineRef));
      if(q.supportPreservingAlternative){const a=q.supportPreservingAlternative;details.append(el('p','Separate explicit support-preserving option available in UXML Repair. Existing support locations and FREE records will be retained without mechanical assignment.'),el('p','Nominal bore witnesses: '+a.sourceBoreWitness.hostNominalBoreMm+' → '+a.sourceBoreWitness.branchNominalBoreMm+' mm. Not a physical section.'),...a.supportEvidence.map(x=>el('p',x.anchorId+' ['+pointText(x.pointMm)+'] · '+x.sourceRows.map(y=>y.name).join(' | '))));}
      if(q.references.length!==1){details.append(el('p',q.references.length+' source references; no unique branch terminal inferred.'));for(const rr of q.references)details.append(el('p',rr.branch+' '+rr.side+' '+pointText(rr.pointMm)+' · '+rr.status));}
      if(q.geometry)details.append(el('p','Leg length '+q.geometry.lengthMm.toFixed(3)+' mm; host opposition error '+q.geometry.oppositionDeviationDeg.toFixed(3)+'°; branch error '+q.geometry.branchDeviationDeg.toFixed(3)+'°; continuation '+q.geometry.outwardAngleDeg.toFixed(3)+'°. Screening only.'));
      const raw=el('details');raw.append(el('summary','Raw source attributes'),el('pre',JSON.stringify(q.sourceAttributes,null,2)));details.append(raw);
    }else{
      details.append(el('h3',q.kind+' · '+q.status),el('p',q.description),el('p','Source points and attribution: '+pointText(q.pointMm)+' · '+q.groupIds.join(', ')));
      if(q.sourceAttribution)details.append(el('p','Source: '+q.sourceAttribution+' · target: '+q.targetAttribution));
      if(q.reciprocalRecord)details.append(el('p','Reciprocal declared terminal: '+pointText(q.reciprocalPointMm)+' · '+q.reciprocalRecord.branch+' '+q.reciprocalRecord.side));
      if(Number.isFinite(q.declaredTerminalSeparationMm))details.append(el('p','Declared terminal separation: '+q.declaredTerminalSeparationMm.toFixed(3)+' mm. Not a measured free gap; existing fitting geometry may overlap.'));
      if(q.record)details.append(el('pre',JSON.stringify(q.record,null,2)));
    }
  }
  function renderPlot(){
    svg.replaceChildren();const q=active(),selectedGroups=activeGroup?[activeGroup]:q?.groupIds||[],focusIds=activeGroup?G.get(activeGroup).anchorIds:q?.anchorIds||[];
    const markerPoints=activeJunction?[{p:q.centerMm,kind:'centre'},...q.references.map(x=>({p:x.pointMm,kind:'terminal'}))]:activeIssue?[{p:q.pointMm,kind:'terminal'},{p:q.reciprocalPointMm,kind:'centre'},...(q.points||[]).map(p=>({p,kind:'centre'}))]:[];
    const points=markerPoints.filter(x=>valid(x.p)),localSegs=unique(focusIds.flatMap(id=>inc.get(id)||[]));
    let focus=fitAll?[...pathSamples.values()].flat():activeGroup?G.get(activeGroup).segmentIds.flatMap(id=>pathSamples.get(id)):localSegs.flatMap(id=>pathSamples.get(id));
    if(!fitAll)focus=[...focus,...points.map(x=>x.p)];
    if(!focus.length)focus=selectedGroups.flatMap(id=>(G.get(id)?.segmentIds||[]).flatMap(id=>pathSamples.get(id)));
    if(!focus.length)focus=[...A.values()].map(a=>a.point);
    const proj=projection[axis],p2=focus.map(proj);
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for(const [x,y] of p2){minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);}
    const scale=Math.min(740/Math.max(10,maxX-minX),360/Math.max(10,maxY-minY)),mx=(maxX+minX)/2,my=(maxY+minY)/2;
    const map=p=>{const [x,y]=proj(p);return [(x-mx)*scale+410,(y-my)*scale+220];};
    const roleFor=id=>{const src=q?.sourceGroupIds?.includes(id),target=q?.targetGroupIds?.includes(id);return src&&target?'both':src?'source':target?'target':'group';};
    const sortWeight=id=>roleFor(id)==='target'?2:selectedGroups.includes(id)?1:0;
    for(const g of [...r.groups].sort((a,b)=>sortWeight(a.id)-sortWeight(b.id))){
      const selected=selectedGroups.includes(g.id),highlight=selectedGroups.length===0||selected,role=roleFor(g.id);
      const path=svgEl('path',{d:g.segmentIds.map(id=>pathSamples.get(id).map((p,i)=>{const [x,y]=map(p);return (i?'L':'M')+x.toFixed(2)+' '+y.toFixed(2);}).join(' ')).join(' '),fill:'none',stroke:role==='source'?'#74e8ff':role==='target'?'#ff88df':colors[g.classification],opacity:highlight?1:(fitAll ? 0.55 : 0.16),'stroke-dasharray':role==='target'?'8 4':'none','stroke-width':selected?3:1.5,'data-review-role':role,'data-review-group':g.id,'pointer-events':'stroke'});
      path.style.cursor='pointer';path.append(svgEl('title'));path.lastChild.textContent=g.id+' '+labels[g.classification];path.addEventListener('click',()=>{mode='groups';selectGroup(g.id);});svg.append(path);
    }
    // Only explicit marker coordinates, never a line connecting the proposed ports.
    if(activeGroup)for(const id of G.get(activeGroup).unexplainedFreeEndpointIds){const [cx,cy]=map(A.get(id).point);svg.append(svgEl('circle',{cx,cy,r:4,fill:'#ffb45e',stroke:'#101b28','data-review-unexplained':id}));}
    for(const {p,kind} of points){const [x,y]=map(p),marker=kind==='centre'?svgEl('circle',{cx:x,cy:y,r:8,fill:'none',stroke:'#ff88df','stroke-width':3}):svgEl('rect',{x:x-6,y:y-6,width:12,height:12,fill:'none',stroke:'#74e8ff','stroke-width':3});marker.setAttribute('data-review-marker',kind);svg.append(marker);}
    const title=svgEl('text',{x:12,y:24,fill:'#cfe1f0','font-size':14});title.textContent=axis+' · '+(fitAll?'all groups':activeGroup||activeJunction?'selected source geometry':'selected issue')+' · '+(1/scale).toPrecision(3)+' mm / px';svg.append(title);
  }
  function render(){renderList();renderPlot();renderDetails();}
  for(const [control,key] of [[groupTab,'groups'],[junctionTab,'junctions'],[issueTab,'issues']])control.onclick=()=>{mode=key;search.value='';renderList();};
  search.oninput=renderList;project.onchange=()=>{axis=project.value;renderPlot();};fit.onclick=()=>{fitAll=false;renderPlot();};all.onclick=()=>{fitAll=true;renderPlot();};
  close.onclick=()=>d.close();d.addEventListener('close',()=>d.remove(),{once:true});document.body.append(d);render();d.showModal();
}
