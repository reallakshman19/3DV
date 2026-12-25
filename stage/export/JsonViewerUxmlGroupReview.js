// Read-only triage of derived UXML groups. Evidence of a source boundary is not
// a proof of hydraulic/mechanical isolation or plant qualification.
import {distance, sourcePoint, text, upper} from './JsonViewerUxmlGeometry.js';
import {planJunctionRepairs} from './JsonViewerUxmlJunctionRepair.js';
const unique=a=>[...new Set(a)];
const attrs=n=>n?.attributes??{};
const ends=s=>[s.startAnchorId,s.endAnchorId];
const add=(map,key,value)=>{if(!map.has(key))map.set(key,[]);map.get(key).push(value);};
const eq=(a,b)=>Boolean(a&&b&&distance(a,b)===0);
const isBranch=n=>['BRAN','BRANCH'].includes(upper(n?.kind||attrs(n).TYPE));
const markerInstrument=n=>upper(attrs(n).RAW_TYPE||attrs(n).TYPE||n?.kind)==='INST'&&/\b(?:PRESSURE (?:GAUGE|TRANSMITTER|INSTRUMENT TRANSMITTER TYPE)|TEMPERATURE (?:GAUGE|TRANSMITTER|INDICATOR|ELEMENT|INSTRUMENT)|LEVEL (?:GAUGE|TRANSMITTER|INDICATOR)|THERMOWELL)\b/i.test(text(attrs(n).DTXR));
export function buildJsonViewerUxmlGroupReview(graph,audit,model,axis){
  if(!audit.ok)throw Error('Review requires structurally valid UXML.');
  const groupByAnchor=new Map(audit.groups.flatMap(g=>g.anchorIds.map(id=>[id,g.id]))),A=new Map(graph.anchors.map(a=>[a.id,a])),S=new Map(graph.segments.map(s=>[s.id,s])),N=new Map(model.hierarchy.nodes.map(n=>[n.id,n]));
  const inc=new Map(graph.anchors.map(a=>[a.id,[]])),byBranch=new Map(),bySource=new Map(),children=new Map();
  for(const n of N.values())add(children,n.parentId,n);
  for(const s of S.values()){for(const id of ends(s))inc.get(id).push(s);add(byBranch,s.meta.sourceLineRef,s);add(bySource,s.meta.sourceStageNodeId,s);}
  const ids=ss=>unique((ss||[]).flatMap(ends)),groups=ns=>unique(ns.map(id=>groupByAnchor.get(id)).filter(Boolean));
  const free=new Set(audit.uniqueNeighbourTerminalAnchorIds),pt=(n,k)=>axis.transform(sourcePoint(attrs(n)[k]));
  const at=(ss,p)=>ids(ss).filter(id=>eq(A.get(id).point,p));
  const omitted=new Map(audit.omittedSourceItems.map(d=>[d.sourceNodeId,d])),records=audit.sourceBranchEvidence.records;
  const boundary=new Map(),issues=[],markers=[],unassigned=[];
  const mk=(o)=>{o.id='R'+(issues.length+1);issues.push(o);if(!o.groupIds.length)unassigned.push(o.id);return o;};
  const boundaryAdd=(id,o)=>{if(free.has(id))add(boundary,id,o);};
  const recordKey=r=>r.branch+'|'+r.side;
  const markerRecords=new Map();
  // Strict instrument-only branch: identical declared head/tail and one explicit
  // zero-route terminal instrument, reciprocal host reference at one exact anchor.
  for(const n of N.values()){
    if(!isBranch(n)||byBranch.has(n.name))continue;
    const kids=children.get(n.id)||[],h=pt(n,'HPOS'),t=pt(n,'TPOS');
    if(kids.length!==1||!markerInstrument(kids[0])||!omitted.has(kids[0].id)||!eq(h,t)||!eq(h,pt(kids[0],'APOS'))||!eq(h,pt(kids[0],'LPOS'))||!eq(h,pt(kids[0],'POS')))continue;
    const own=records.filter(r=>r.branch===n.name),peer=own.find(r=>r.reference&&r.status==='SOURCE_BRANCH_NO_ROUTE'&&r.targetAnchorIds.length===1);
    if(!peer||own.some(r=>r!==peer&&r.reference))continue;
    const host=peer.targetAnchorIds[0],reciprocal=records.filter(r=>r.targetSourceNodeId===n.id&&r.branch===peer.targetName&&r.sourceAnchorIds.length===1&&r.sourceAnchorIds[0]===host&&eq(r.pointMm,h));
    if(reciprocal.length!==1||!free.has(host))continue;
    const marker={kind:'INSTRUMENT_ONLY_BRANCH_MARKER',sourceName:kids[0].name,sourceNodeId:kids[0].id,pipelineRef:n.name,anchorId:host,pointMm:h,groupIds:groups([host]),sourceDescription:text(attrs(kids[0]).DTXR),records:[...own,...reciprocal]};
    markers.push(marker);boundaryAdd(host,marker);for(const r of marker.records)markerRecords.set(recordKey(r),marker);
  }
  // Exact zero-length blind flange at a unique terminal: retain marker location,
  // not a pressure boundary assertion. No automatic connection is implied.
  for(const d of omitted.values()){
    const n=N.get(d.sourceNodeId),a=attrs(n),p=pt(n,'POS');
    const blind=upper(a.RAW_TYPE||a.TYPE||n?.kind)==='FBLI'&&/BLIND\s+FLANGE/i.test(text(a.DTXR));
    const inst=markerInstrument(n);
    if(!(blind||inst)||!eq(p,pt(n,'APOS'))||!eq(p,pt(n,'LPOS'))||records.some(r=>r.targetSourceNodeId===n.id))continue;
    const hosts=at(byBranch.get(d.pipelineRef),p);
    if(hosts.length!==1||!free.has(hosts[0]))continue;
    const marker={kind:blind?'BLIND_FLANGE_TERMINAL_MARKER':'INSTRUMENT_TERMINAL_MARKER',sourceName:d.sourceName,sourceNodeId:d.sourceNodeId,pipelineRef:d.pipelineRef,anchorId:hosts[0],pointMm:p,groupIds:groups(hosts),sourceDescription:text(a.DTXR)};
    markers.push(marker);boundaryAdd(hosts[0],marker);
  }
  // Existing shared SET ON tee marker: reference and owner arms already meet at
  // the exact same anchor. Do not invent a new arm or assert fitting qualification.
  for(const d of omitted.values()){
    const n=N.get(d.sourceNodeId),p=pt(n,'POS'),a=attrs(n);
    if(d.sourceType!=='TEE'||!/SET\s+ON\s+TEE/i.test(text(a.DTXR))||!eq(p,pt(n,'APOS'))||!eq(p,pt(n,'LPOS')))continue;
    const hosts=at(byBranch.get(d.pipelineRef),p),rr=records.filter(r=>r.targetSourceNodeId===d.sourceNodeId);
    if(hosts.length!==1||rr.length!==1||rr[0].sourceAnchorIds.length!==1||rr[0].sourceAnchorIds[0]!==hosts[0]||!eq(rr[0].pointMm,p)||inc.get(hosts[0]).length<3||!inc.get(hosts[0]).some(s=>s.meta.sourceLineRef===rr[0].branch))continue;
    const marker={kind:'ALREADY_SHARED_SET_ON_TEE_MARKER',sourceName:d.sourceName,sourceNodeId:d.sourceNodeId,pipelineRef:d.pipelineRef,anchorId:hosts[0],pointMm:p,groupIds:groups(hosts),sourceDescription:text(a.DTXR),records:rr};
    markers.push(marker);markerRecords.set(recordKey(rr[0]),marker);
  }
  // A coincident source BEND marker may document a corner, but never proves
  // radius, tangent length or a new connection. Keep it visible in group review.
  for(const d of omitted.values()){
    const n=N.get(d.sourceNodeId),p=pt(n,'POS'),a=attrs(n);
    if(d.sourceType!=='ELBOW'||upper(a.RAW_TYPE||a.TYPE||n?.kind)!=='BEND'||!eq(p,pt(n,'APOS'))||!eq(p,pt(n,'LPOS')))continue;
    const host=at(byBranch.get(d.pipelineRef),p);
    if(host.length!==1)continue;
    markers.push({kind:'ZERO_ROUTE_BEND_MARKER',sourceName:d.sourceName,sourceNodeId:d.sourceNodeId,pipelineRef:d.pipelineRef,anchorId:host[0],pointMm:p,groupIds:groups(host),sourceDescription:text(a.DTXR)+' · source angle '+text(a.ANGL)+'; radius/tangent unverified'});
  }
  const locations=(r)=>{
    // Exact exported source endpoint first; otherwise branch-wide attribution,
    // clearly distinguished from a verified anchor.
    const sourceIds=r.sourceAnchorIds||[],sourceGroupIds=groups(sourceIds.length?sourceIds:ids(byBranch.get(r.branch)));
    const n=N.get(r.targetSourceNodeId),d=omitted.get(r.targetSourceNodeId),targetSegs=isBranch(n)?byBranch.get(n.name):bySource.get(n?.id);
    const targetIds=r.targetAnchorIds||[],targetPoint=d?pt(n,'POS'):null;
    const ownerIds=d?at(byBranch.get(d.pipelineRef),targetPoint):[];
    const targetGroupIds=groups(targetIds.length?targetIds:ownerIds.length?ownerIds:ids(targetSegs||byBranch.get(d?.pipelineRef)));
    return {sourceAnchorIds:sourceIds,sourceGroupIds,sourceAttribution:sourceIds.length===1?'EXACT_ANCHOR':sourceIds.length>1?'EXACT_ANCHORS_AMBIGUOUS':'BRANCH_WIDE_ONLY',targetAnchorIds:targetIds.length?targetIds:ownerIds,targetGroupIds,targetAttribution:targetIds.length===1?'EXACT_ANCHOR':targetIds.length>1?'EXACT_ANCHORS_AMBIGUOUS':ownerIds.length===1?'EXACT_OWNER_STATION':ownerIds.length>1?'EXACT_OWNER_STATIONS_AMBIGUOUS':'SOURCE_OWNER_OR_BRANCH_ONLY'};
  };
  for(const r of records){
    if(markerRecords.has(recordKey(r)))continue;
    if(r.status==='EXACT_SHARED_ANCHOR')continue;
    const l=locations(r);
    if(['DECLARED_TERMINAL','REFERENCE_OUTSIDE_LOADED_MODEL'].includes(r.status)&&r.sourceAnchorIds.length===1&&free.has(r.sourceAnchorIds[0])){
      boundaryAdd(r.sourceAnchorIds[0],{kind:r.status,record:r});continue;
    }
    const unresolved=Boolean(r.reference&&r.status!=='REFERENCE_OUTSIDE_LOADED_MODEL');
    // An ambiguous/no-coordinate external or blank branch terminal is not
    // evidence of an internal junction. Surface it for boundary review only.
    const reciprocal=records.filter(x=>x.branch===r.targetName&&x.targetName===r.branch&&x.reference);
    const mate=reciprocal.length===1?reciprocal[0]:null;
    mk({kind:unresolved?'IN_MODEL_REFERENCE':'UNVERIFIED_BOUNDARY',status:r.status,description:r.branch+' '+r.side+(r.reference?' → '+r.reference:''),record:r,...l,groupIds:unique([...l.sourceGroupIds,...l.targetGroupIds]),pointMm:r.pointMm??null,reciprocalRecord:mate,reciprocalPointMm:mate?.pointMm??null,declaredTerminalSeparationMm:r.pointMm&&mate?.pointMm?distance(r.pointMm,mate.pointMm):null,anchorIds:unique([...l.sourceAnchorIds,...l.targetAnchorIds,...(mate?.sourceAnchorIds||[])])});
  }
  for(const r of audit.nearUnjoinedEndpointPairs.filter(r=>r.sameLine))mk({kind:'SAME_LINE_NEAR_GAP',status:'REVIEW_ONLY_NO_SNAP',description:'Same-line separate ends, '+r.gapMm.toPrecision(5)+' mm',groupIds:groups(r.anchorIds),anchorIds:r.anchorIds,points:r.points,gapMm:r.gapMm});
  for(const r of audit.splitPipelines)mk({kind:'SPLIT_SOURCE_BRANCH',status:'REVIEW_REQUIRED',description:r.name,groupIds:r.groups,anchorIds:[],segmentIds:r.segmentIds});
  for(const r of audit.splitLines)mk({kind:'SPLIT_DECLARED_LINE',status:'NOT_PROOF_OF_CONNECTION',description:r.name,groupIds:r.groups,anchorIds:[],segmentIds:r.segmentIds});
  for(const r of audit.duplicateEndpointGroups)mk({kind:'OVERLAPPING_MEMBERS',status:'REVIEW_REQUIRED',description:r.segmentIds.join(' / '),groupIds:groups(r.anchorIds),anchorIds:r.anchorIds,segmentIds:r.segmentIds});
  const p=planJunctionRepairs(graph,audit,model,axis),junctions=[...p.teePorts,...p.oletJunctions].map(r=>{
    const references=records.filter(x=>x.targetSourceNodeId===r.sourceNodeId),locs=references.map(locations);
    const anchorIds=unique([r.centerAnchorId,r.terminalAnchorId,...locs.flatMap(l=>[...l.sourceAnchorIds,...l.targetAnchorIds])].filter(Boolean));
    const groupIds=unique([...groups(anchorIds),...locs.flatMap(l=>[...l.sourceGroupIds,...l.targetGroupIds]),...(!r.centerAnchorId?groups(ids(byBranch.get(r.pipelineRef))):[])]);
    const alternative=p.supportPreservingOlets.find(x=>x.ordinaryCandidateId===r.id&&!x.blocked);
    return {...r,...(alternative?{supportPreservingAlternative:{candidateId:alternative.id,supportEvidence:alternative.supportEvidence,sourceBoreWitness:alternative.sourceBoreWitness}}:{}),references,anchorIds,groupIds,sourceGroupIds:unique(locs.flatMap(l=>l.sourceGroupIds)),targetGroupIds:unique([...groups(r.centerAnchorId?[r.centerAnchorId]:ids(byBranch.get(r.pipelineRef))),...locs.flatMap(l=>l.targetGroupIds)])};
  });
  for(const r of junctions)mk({kind:'JUNCTION_REVIEW',status:r.blocked?'BLOCKED':'ELIGIBLE_NOT_APPLIED',description:r.sourceName,groupIds:r.groupIds,anchorIds:r.anchorIds,pointMm:r.centerMm,terminalMm:r.terminalMm,junctionId:r.id,blocked:r.blocked});
  const markerBySource=new Map(markers.map(m=>[m.sourceNodeId,m])),junctionBySource=new Map(junctions.map(j=>[j.sourceNodeId,j]));
  const omittedReview=[...omitted.values()].map(d=>{
    const marker=markerBySource.get(d.sourceNodeId),junction=junctionBySource.get(d.sourceNodeId),pointMm=pt(N.get(d.sourceNodeId),'POS'),anchorIds=at(byBranch.get(d.pipelineRef),pointMm),groupIds=marker?.groupIds||junction?.groupIds||groups(anchorIds.length?anchorIds:ids(byBranch.get(d.pipelineRef)));
    const evidence=marker?.kind||(junction?'UNRESOLVED_JUNCTION':'OMITTED_SOURCE_ITEM_UNVERIFIED');
    if(!marker&&!junction)mk({kind:'OMITTED_SOURCE_ITEM_REVIEW',status:'SOURCE_GEOMETRY_UNVERIFIED',description:d.sourceName,groupIds,anchorIds,pointMm,sourceNodeId:d.sourceNodeId});
    return {...d,evidence,groupIds,anchorIds,pointMm};
  });
  // Only explicit connection evidence, split source branches or same-line
  // near-gaps elevate to unresolved; split line names alone cannot identify a join.
  const unresolvedKinds=new Set(['IN_MODEL_REFERENCE','SPLIT_SOURCE_BRANCH','SAME_LINE_NEAR_GAP','OVERLAPPING_MEMBERS']);
  const rows=audit.groups.map(g=>{
    const ss=g.segmentIds.map(id=>S.get(id)),endsHere=g.anchorIds.filter(id=>free.has(id)),boundaries=endsHere.filter(id=>boundary.has(id)).map(id=>({anchorId:id,pointMm:A.get(id).point,evidence:boundary.get(id)})),unexplained=endsHere.filter(id=>!boundary.has(id));
    const relevant=issues.filter(i=>i.groupIds.includes(g.id)),blocking=relevant.filter(i=>unresolvedKinds.has(i.kind));
    // A missing-port marker without a referring branch is uncertain, not proof
    // another group belongs here. All unknown source boundaries stay reviewable.
    const uncertain=relevant.filter(i=>i.kind==='UNVERIFIED_BOUNDARY'||i.kind==='SPLIT_DECLARED_LINE'||i.kind==='JUNCTION_REVIEW'||i.kind==='OMITTED_SOURCE_ITEM_REVIEW');
    const classification=blocking.length?'UNRESOLVED_IN_MODEL_CONNECTION':unexplained.length||uncertain.length?'BOUNDARY_EVIDENCE_INCOMPLETE':'SOURCE_BOUNDARY_SUPPORTED';
    return {...g,classification,branchNames:unique(ss.map(s=>s.meta.sourceLineRef)),lineNames:unique(ss.map(s=>s.meta.lineKey)),freeEndpointIds:endsHere,boundaries,unexplainedFreeEndpointIds:unexplained,issueIds:relevant.map(i=>i.id),blockingIssueIds:blocking.map(i=>i.id),uncertainIssueIds:uncertain.map(i=>i.id),markerIds:markers.filter(m=>m.groupIds.includes(g.id)).map(m=>m.sourceNodeId),omittedSourceIds:omittedReview.filter(m=>m.groupIds.includes(g.id)).map(m=>m.sourceNodeId)};
  });
  return {schema:'plant-viewer-uxml-group-review/v1',engineeringQualified:false,disclaimer:'Source boundary supported means no detected internal disconnect and every free endpoint has explicit source boundary evidence; not proof of plant isolation. Unresolved records and near-gaps require source review, not automatic joining.',summary:{groups:rows.length,classes:rows.reduce((o,r)=>(o[r.classification]=(o[r.classification]||0)+1,o),{}),blockedJunctions:junctions.filter(r=>r.blocked).length,eligibleUnappliedJunctions:junctions.filter(r=>!r.blocked).length,supportPreservingAlternatives:junctions.filter(r=>r.supportPreservingAlternative).length,markerKinds:markers.reduce((o,r)=>(o[r.kind]=(o[r.kind]||0)+1,o),{}),unassignedIssues:unassigned.length,omittedSourceItems:omittedReview.length},groups:rows,issues,junctions,markers,omittedReview,unassignedIssueIds:unassigned};
}
