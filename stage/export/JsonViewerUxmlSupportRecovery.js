/** Reviewed location-only support association. No mechanical restraints assigned. */
import {distance,text,upper} from './JsonViewerUxmlGeometry.js';
const byId=rows=>new Map(rows.map(r=>[r.id,r]));
const sub=(a,b)=>a.map((x,i)=>x-b[i]),dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0),scale=(a,k)=>a.map(x=>x*k),add=(a,b)=>a.map((x,i)=>x+b[i]);
const norm=a=>Math.hypot(...a),unit=a=>scale(a,1/norm(a)),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const EPS=1e-6, MIN_SPAN=1;
function closest(p,s,a,b){
  const v=sub(b,a),length=norm(v);
  if(s.meta?.arc){
    const {centerMm:c,normal,sweepRad:sweep}=s.meta.arc,e=unit(sub(a,c)),f=cross(unit(normal),e),radius=distance(a,c);
    const theta=Math.atan2(dot(sub(p,c),f),dot(sub(p,c),e)),choices=[a,b];
    for(const q of [theta,theta+2*Math.PI,theta-2*Math.PI])if(q>=Math.min(0,sweep)&&q<=Math.max(0,sweep))choices.push(add(c,scale(add(scale(e,Math.cos(q)),scale(f,Math.sin(q))),radius)));
    return {distanceMm:Math.min(...choices.map(q=>distance(q,p))),segment:s};
  }
  const t=Math.max(0,Math.min(1,dot(sub(p,a),v)/(length*length))),point=add(a,scale(v,t));
  // Chord-only fitting geometry cannot establish a valid host.
  return {segment:s,distanceMm:distance(p,point),t,stationMm:t*length,length,point,endpoint:t*length<=EPS?s.startAnchorId:(1-t)*length<=EPS?s.endAnchorId:null};
}
const protectedAnchor=(a,supports)=>!a||a.restraint&&a.restraint!=='FREE'||a.meta?.sourceSupportRows||a.meta?.isoSupport||a.meta?.fittingKind||a.meta?.sourceNodeNumber||supports.has(a.id);
const marker=a=>[a.NAME,a.CMPSUPREFN,a.SUPPORT_TAG].some(v=>/\/SREF$/i.test(text(v)));
const eligiblePipe=s=>s.type==='PIPE'&&!s.meta?.arc&&!s.meta?.geometryReviewRequired&&!s.meta?.manualLock&&s.componentId===s.id;
const groupedId=rows=>'support:'+rows.map(r=>r.sourceNodeId).sort().join(':');
const rowInfo=(d,n)=>({sourceNodeId:d.sourceNodeId,name:d.sourceName,sourceRef:text(n.attributes?.REF),kind:d.sourceSupportKind,direction:d.sourceSupportDirection,gapMm:d.sourceGap,
  sourcePointMm:d.sourcePointMm,sourceBranch:d.pipelineRef,rawAttributes:structuredClone(n.attributes??{}),diagnosticId:d.id});
export function planSupportLocations(graph,audit,model,{supportToleranceMm=0.5}={}){
  if(!Number.isFinite(supportToleranceMm)||supportToleranceMm<0||supportToleranceMm>0.5)throw Error('Support-location tolerance must be 0–0.5 mm.');
  const anchors=byId(graph.anchors),nodes=byId(model.hierarchy.nodes),supports=new Set(graph.supports.map(s=>s.supportAnchorId)),byBranch=new Map();
  for(const s of graph.segments){const k=s.meta?.sourceLineRef;if(!byBranch.has(k))byBranch.set(k,[]);byBranch.get(k).push(s);}
  const groups=new Map(),blockedRows=[],referenceRows=[];
  for(const d of audit.unattachedSupportRows){
    const node=nodes.get(d.sourceNodeId);if(!node||!Array.isArray(d.sourcePointMm)||!d.sourcePointMm.every(Number.isFinite))continue;
    const row=rowInfo(d,node),candidates=(byBranch.get(d.pipelineRef)||[]).map(s=>closest(d.sourcePointMm,s,anchors.get(s.startAnchorId).point,anchors.get(s.endAnchorId).point)).sort((a,b)=>a.distanceMm-b.distanceMm||a.segment.id.localeCompare(b.segment.id));
    const c=candidates[0],brief=c?{hostId:c.segment.id,hostName:c.segment.meta?.sourceName,distanceMm:c.distanceMm,projectedPointMm:c.point??null,stationMm:c.stationMm??null,endpoint:c.endpoint??null}:null;
    if(marker(node.attributes??{})||/\/SREF$/i.test(text(node.name))){referenceRows.push({id:'reference:'+row.sourceNodeId,kind:'support-reference',sourceRows:[row],...brief,blocked:'SREF reference metadata only; no independent support or split.'});continue;}
    let reason=null;
    if(text(node.attributes?.OWNER)&&text(node.attributes.OWNER)!==d.pipelineRef)reason='Declared support owner conflicts with source branch.';
    else if(!c||c.distanceMm>supportToleranceMm)reason='Outside support-location tolerance or no same-branch route.';
    else if(candidates.filter(x=>x.distanceMm<=supportToleranceMm).length!==1)reason='Multiple same-branch hosts in tolerance.';
    else if(!eligiblePipe(c.segment))reason='Nearest host is not an eligible straight pipe.';
    else if(c.endpoint&&protectedAnchor(anchors.get(c.endpoint),supports))reason='Endpoint has protected identity, support or fitting.';
    else if(!c.endpoint&&Math.min(c.stationMm,c.length-c.stationMm)<MIN_SPAN)reason='Would produce an element shorter than 1 mm.';
    // An unverified source fitting is not a valid competitor: if its chord is
    // near the point it already blocks above; unknown real curve cannot be assumed.
    if(reason){blockedRows.push({id:groupedId([row]),kind:'support-location',sourceRows:[row],...brief,blocked:reason});continue;}
    const station=c.endpoint?'END:'+c.endpoint:'T:'+Math.round(c.stationMm/EPS);
    const key=c.segment.id+'|'+station;
    if(!groups.has(key))groups.set(key,{kind:'support-location',hostId:c.segment.id,hostName:c.segment.meta?.sourceName,sourceBranch:d.pipelineRef,originalEndpoints:[c.segment.startAnchorId,c.segment.endAnchorId],originalPoints:[anchors.get(c.segment.startAnchorId).point,anchors.get(c.segment.endAnchorId).point],stationMm:c.stationMm,lengthMm:c.length,projectedPointMm:c.endpoint?anchors.get(c.endpoint).point:c.point,endpoint:c.endpoint,sourceRows:[],blocked:null});
    const r=groups.get(key);r.sourceRows.push({...row,distanceMm:distance(row.sourcePointMm,r.projectedPointMm)});
    // A rounded station bucket may only coalesce numerically identical projections.
    if(distance(c.point,r.projectedPointMm)>EPS)r.blocked='Different projected stations; separate source review.';
  }
  const locations=[...groups.values()];for(const r of locations){r.id=groupedId(r.sourceRows);r.distanceMm=Math.max(...r.sourceRows.map(x=>x.distanceMm));if(r.distanceMm>supportToleranceMm)r.blocked='Grouped point exceeds location tolerance.';}
  for(const r of locations)for(const q of locations)if(r!==q&&r.hostId===q.hostId&&Math.abs(r.stationMm-q.stationMm)<MIN_SPAN){r.blocked='Conflicting locations within 1 mm; review shared station.';q.blocked=r.blocked;}
  return {supportToleranceMm,supportLocations:[...locations,...blockedRows],supportReferences:referenceRows};
}

/** Apply only approved grouped stations to a cloned graph. All source rows and
 * original positions survive in the receipt and node metadata. */
export function applySupportLocations(graph,selected,receipt){
  if(!selected.length)return;
  const anchors=byId(graph.anchors),segments=byId(graph.segments),components=byId(graph.components),usedIds=new Set(graph.anchors.map(x=>x.id)),usedSegments=new Set(graph.segments.map(x=>x.id)),sourceRows=new Set(),groups=new Map();
  let nseq=Math.max(graph.adapter.isoDocState.nextNodeSeq,1),sseq=Math.max(graph.adapter.isoDocState.nextSegSeq,1);
  const nextNode=()=>{let id;do{id='N'+nseq++;}while(usedIds.has(id));usedIds.add(id);return id;};
  const nextSeg=()=>{let id;do{id='S'+sseq++;}while(usedSegments.has(id));usedSegments.add(id);return id;};
  for(const r of selected){
    if(r.blocked)throw Error('Unavailable support location.');
    const s=segments.get(r.hostId);if(!s||!eligiblePipe(s)||s.meta?.sourceLineRef!==r.sourceBranch)throw Error('Selected support host changed; re-preview without conflicting repair.');
    const a=anchors.get(s.startAnchorId),b=anchors.get(s.endAnchorId);
    if(distance(a.point,r.originalPoints[0])>EPS||distance(b.point,r.originalPoints[1])>EPS)throw Error('Support host geometry changed; re-preview separately.');
    if(!groups.has(s.id))groups.set(s.id,[]);groups.get(s.id).push(r);
    for(const row of r.sourceRows){if(sourceRows.has(row.sourceNodeId))throw Error('Duplicate support source row.');sourceRows.add(row.sourceNodeId);}
  }
  const supportAnchors=new Set(graph.supports.map(s=>s.supportAnchorId));
  for(const [id,rows] of groups){
    const s=segments.get(id),c=components.get(s.componentId),first=anchors.get(s.startAnchorId),last=anchors.get(s.endAnchorId);
    const interior=[],originalSegment=structuredClone(s),originalComponent=structuredClone(c),originalPorts=graph.ports.filter(p=>p.componentId===c.id).map(p=>structuredClone(p));
    for(const r of rows.sort((a,b)=>a.stationMm-b.stationMm)){
      let a;
      if(r.endpoint){
        const eid=r.endpoint===r.originalEndpoints[0]?s.startAnchorId:s.endAnchorId;a=anchors.get(eid);
        if(protectedAnchor(a,supportAnchors)||distance(a.point,r.projectedPointMm)>EPS)throw Error('Existing endpoint is now protected; re-preview separately.');
      }else{
        const aid=nextNode();a={id:aid,componentId:'PLANT_NODE:'+aid,role:'SUPPORT_POINT',point:r.projectedPointMm,meta:{lineKey:s.meta.lineKey,lineKeys:[s.meta.lineKey],sourceStageNodeIds:[s.meta.sourceStageNodeId]},restraint:'FREE'};
        anchors.set(a.id,a);graph.anchors.push(a);interior.push({row:r,anchor:a});
      }
      a.role='SUPPORT_POINT';a.restraint='FREE';a.meta={...a.meta,sourceSupportRows:r.sourceRows.map(row=>({...row,projectedPointMm:a.point,recoveryBasis:'USER_APPROVED_LOCATION_ONLY',gapMm:row.gapMm??null})),supportReviewRequired:true,recoveredSupportLocation:true};
      graph.supports.push({id:'SUP:'+a.id,componentId:'PLANT_SUP:'+a.id,supportAnchorId:a.id,supportKind:'UNREVIEWED',restraint:'FREE',meta:{nodeId:a.id,recoveredSupportLocation:true}});
      supportAnchors.add(a.id);
      receipt.push({...r,anchorId:a.id,disposition:'USER_APPROVED_SUPPORT_LOCATION_ONLY',originalSegment,originalComponent,originalPorts,mechanicalRestraint:'FREE'});
    }
    if(interior.length){
      const stops=[first,...interior.map(r=>r.anchor),last];
      for(let i=1;i<stops.length;i++)if(distance(stops[i-1].point,stops[i].point)<MIN_SPAN)throw Error('Selected support locations would create a short span.');
      const replacements=[];
      for(let i=1;i<stops.length;i++){
        const sid=i===1?id:nextSeg(),piece={...structuredClone(originalSegment),id:sid,componentId:sid,startAnchorId:stops[i-1].id,endAnchorId:stops[i].id,meta:{...originalSegment.meta,splitAtRecoveredSourceSupport:true,originalSupportRecoverySegmentId:id}};
        replacements.push(piece);
        if(i===1){Object.assign(s,piece);Object.assign(c,{meta:structuredClone(piece.meta)});}
        else{graph.segments.push(piece);graph.components.push({...structuredClone(originalComponent),id:sid,meta:structuredClone(piece.meta)});}
      }
      graph.ports=graph.ports.filter(p=>p.componentId!==id);
      for(const q of replacements)graph.ports.push({id:q.id+':EP1',componentId:q.id,anchorId:q.startAnchorId,role:'EP1',connectsTo:q.startAnchorId},{id:q.id+':EP2',componentId:q.id,anchorId:q.endAnchorId,role:'EP2',connectsTo:q.endAnchorId});
      for(const pipeline of graph.pipelines)pipeline.segmentIds=pipeline.segmentIds.flatMap(x=>x===id?replacements.map(y=>y.id):[x]);
    }
  }
  graph.adapter.isoDocState.nextNodeSeq=nseq;graph.adapter.isoDocState.nextSegSeq=sseq;
  graph.diagnostics=graph.diagnostics.map(d=>d.code==='SUPPORT_HOST_UNRESOLVED'&&sourceRows.has(d.sourceNodeId)?{...d,code:'SUPPORT_LOCATION_RECOVERED_REVIEW_REQUIRED',message:'Location-only association explicitly reviewed; original source point preserved; mechanical restraint FREE / unassessed.'}:d);
}
