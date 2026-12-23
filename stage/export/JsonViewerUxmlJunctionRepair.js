// Source-referenced, topology-only third ports. Never infer geometry from proximity.
import {distance, sourcePoint, text, upper, numeric, TYPE_MAP} from './JsonViewerUxmlGeometry.js';
const attr=n=>n?.attributes??{};
const ends=s=>[s.startAnchorId,s.endAnchorId];
const other=(s,id)=>s.startAnchorId===id?s.endAnchorId:s.startAnchorId;
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const angle=(a,b)=>{const n=Math.hypot(...a)*Math.hypot(...b);return n?Math.acos(Math.max(-1,Math.min(1,a.reduce((v,x,i)=>v+x*b[i],0)/n)))*180/Math.PI:Infinity;};
const unique=a=>[...new Set(a)];
const screen=0.5;
export function planJunctionRepairs(graph,audit,model,axis){
  if(!axis)return {teePorts:[],oletJunctions:[],supportPreservingOlets:[]};
  const nodes=new Map(model.hierarchy.nodes.map(n=>[n.id,n])),A=new Map(graph.anchors.map(a=>[a.id,a])),inc=new Map(graph.anchors.map(a=>[a.id,[]]));
  const bySource=new Map(),byBranch=new Map(),refs=new Map(),support=new Set(graph.supports.map(s=>s.supportAnchorId));
  const add=(m,k,v)=>{if(!m.has(k))m.set(k,[]);m.get(k).push(v);};
  for(const s of graph.segments){for(const id of ends(s))inc.get(id).push(s);add(bySource,s.meta.sourceStageNodeId,s);add(byBranch,s.meta.sourceLineRef,s);}
  for(const r of audit.sourceBranchEvidence.records)if(r.targetSourceNodeId)add(refs,r.targetSourceNodeId,r);
  const protectedNode=id=>{const a=A.get(id);return !a||support.has(id)||a.meta?.sourceSupportRows||a.meta?.isoSupport||a.meta?.fittingKind||a.meta?.sourceNodeNumber||a.restraint&&a.restraint!=='FREE';};
  const ray=(s,id)=>{const p=A.get(id).point,arc=s.meta?.arc;if(arc){const t=cross(arc.normal,sub(p,arc.centerMm)),sign=Math.sign(arc.sweepRad)*(s.startAnchorId===id?1:-1);return t.map(x=>x*sign);}return sub(A.get(other(s,id)).point,p);};
  const pt=(a,k)=>axis.transform(sourcePoint(a[k]));
  const exact=(id,p)=>p&&distance(A.get(id).point,p)===0;
  // A support-protected anchor may never be merged, moved or stripped. This
  // separate review action only adds an explicitly witnessed radial OLET leg.
  // Both source declarations and EVERY existing FREE attachment must agree.
  const supportEvidence=(id,owner)=>{
    const n=A.get(id);
    if(!n||n.restraint!=='FREE'||n.role!=='SUPPORT_POINT'||n.meta?.supportReviewRequired!==true||
      n.meta.isoSupport||n.meta.fittingKind||n.meta.sourceNodeNumber||n.meta.recoveredSupportLocation)return null;
    const rows=n.meta.sourceSupportRows,attached=graph.supports.filter(s=>s.supportAnchorId===id);
    if(!Array.isArray(rows)||!rows.length||attached.length!==1||attached[0].restraint!=='FREE'||attached[0].supportKind!=='UNREVIEWED'||attached[0].meta?.isoSupport)return null;
    if(!rows.every(row=>{
      const raw=attr(nodes.get(row.sourceNodeId));
      return row.sourceRef&&text(raw.REF)===row.sourceRef&&upper(raw.TYPE)==='ATTA'&&text(raw.OWNER)===owner&&['POS','APOS','LPOS'].every(k=>exact(id,pt(raw,k)));
    }))return null;
    return {anchorId:id,pointMm:n.point,sourceRows:structuredClone(rows),supportRecord:structuredClone(attached[0]),owner};
  };
  const teePorts=[],oletJunctions=[],supportPreservingOlets=[];
  const diagnostics=graph.diagnostics.filter(d=>d.code==='TEE_BRANCH_PORT_UNVERIFIED'||d.code==='MISSING_OR_ZERO_ROUTE_PORTS'&&d.sourceType==='OLET');
  for(const d of diagnostics){
    const tee=d.sourceType==='TEE',n=nodes.get(d.sourceNodeId),a=attr(n),kind=tee?'tee-port':'olet-junction';
    const candidates=refs.get(d.sourceNodeId)||[],r=candidates[0],center=pt(a,'POS'),start=pt(a,'APOS'),end=pt(a,'LPOS');
    const sourceSegments=bySource.get(d.sourceNodeId)||[];
    const host=tee?sourceSegments:byBranch.get(d.pipelineRef)||[];
    const centers=unique(host.flatMap(ends)).filter(id=>exact(id,center)),c=centers.length===1?centers[0]:null;
    const t=r?.sourceAnchorIds?.length===1?r.sourceAnchorIds[0]:null;
    const arms=c?inc.get(c):[],out=t?inc.get(t):[];
    const failures=[];
    const ports=[text(a.ARRI),text(a.LEAV)],unused=['1','2','3'].filter(x=>!ports.includes(x));
    if(candidates.length!==1||!r||r.branch===d.pipelineRef||text(a.REF)!==r.reference||!['TARGET_ENDPOINT_NOT_COINCIDENT','REFERENCED_ITEM_NO_ROUTE'].includes(r.status))failures.push('One unique explicit source REF and unresolved terminal required');
    const centerValid=Boolean(c&&arms.length===2&&unique(arms.map(s=>other(s,c))).length===2&&arms.every(s=>s.meta.sourceLineRef===d.pipelineRef));
    const terminalValid=Boolean(t&&out.length===1&&out[0]?.meta.sourceLineRef===r?.branch&&exact(t,r?.pointMm));
    if(!centerValid||protectedNode(c))failures.push('Unique unprotected two-arm source center required');
    if(!terminalValid||protectedNode(t))failures.push('Unique unprotected declared source terminal required');
    if(['BPOS','BP','BRANCH_POS','BRANCH_POINT'].some(k=>pt(a,k)))failures.push('Explicit third port already present; review source');
    if(tee){
      if(TYPE_MAP[upper(a.CANONICAL_TYPE||a.TYPE||n?.kind)]!=='TEE'||!start||!end||sourceSegments.length!==2||arms.some(s=>s.type!=='TEE'||s.meta.sourceStageNodeId!==d.sourceNodeId)||!c||!start||!end||!arms.some(s=>exact(other(s,c),start))||!arms.some(s=>exact(other(s,c),end))||unused.length!==1||ports.some(p=>!['1','2','3'].includes(p)))failures.push('Two exact traversal arms and unused source port number required');
    }else if(TYPE_MAP[upper(a.CANONICAL_TYPE||a.TYPE||n?.kind)]!=='OLET'||sourceSegments.length||!start||!end||!center||distance(start,center)!==0||distance(end,center)!==0||arms.some(s=>s.type!=='PIPE'||s.meta.arc))failures.push('Zero-route OLET on two straight host pipes required');
    let geometry=null,role=null,roleAssignments=[];
    if(c&&t&&c!==t&&arms.length===2&&out.length===1){
      const leg=sub(A.get(t).point,A.get(c).point),len=Math.hypot(...leg),rays=[...arms.map(s=>ray(s,c)),leg];
      const pairs=[[0,1],[0,2],[1,2]].map(([i,j])=>({i,j,a:angle(rays[i],rays[j])})).sort((x,y)=>y.a-x.a);
      const {i,j,a:runAngle}=pairs[0],k=3-i-j,branchError=Math.max(Math.abs(angle(rays[k],rays[i])-90),Math.abs(angle(rays[k],rays[j])-90)),outward=angle(leg,ray(out[0],t));
      geometry={lengthMm:len,oppositionDeviationDeg:180-runAngle,branchDeviationDeg:branchError,outwardAngleDeg:outward};
      if(!(len>0.001&&Math.abs(180-runAngle)<=screen&&branchError<=screen&&outward<=screen))failures.push('Opposing/perpendicular rays and continuation must pass 0.5° source screen');
      if(tee&&unused.length===1&&start&&end){
        const portFor=s=>exact(other(s,c),start)?ports[0]:exact(other(s,c),end)?ports[1]:null;
        roleAssignments=arms.map((s,index)=>({segmentId:s.id,sourcePort:portFor(s),role:index===k?'branch':'run'}));
        role=k===2?'branch':'run';
        if([...roleAssignments,{sourcePort:unused[0],role}].some(x=>x.sourcePort==null||(x.sourcePort==='3')!==(x.role==='branch')))failures.push('Raw source port identities disagree with physical run/branch');
      }else if(!tee&&k!==2)failures.push('OLET leg is not perpendicular to opposing host pipes');
    }else failures.push('Distinct source center and terminal with positive length required');
    const row={id:kind+':'+d.sourceNodeId,kind,sourceNodeId:d.sourceNodeId,sourceName:d.sourceName,pipelineRef:d.pipelineRef,reference:r??null,centerAnchorId:c,terminalAnchorId:t,centerMm:center,terminalMm:r?.pointMm??null,geometry,sourcePort:tee?unused[0]??null:null,role:tee?role:'branch',roleAssignments,hostMemberIds:arms.map(s=>s.id),sourceAttributes:structuredClone(a),blocked:failures.length?failures.join('; '):null};
    (tee?teePorts:oletJunctions).push(row);
    // No proximity matching, no nominal dimensions turned into real section.
    // Branch CREF, HREF/TREF, host bore and smaller outlet bore are independent
    // source witnesses; preserve all support records without applying mechanics.
    if(!tee&&row.blocked&&centerValid&&terminalValid&&geometry&&
      failures.every(f=>['Unique unprotected two-arm source center required','Unique unprotected declared source terminal required'].includes(f))&&
      text(a.CREF)===r.branch&&text(a.OWNER)===d.pipelineRef){
      const branches=model.hierarchy.nodes.filter(n=>n.name===r.branch&&upper(n.kind)==='BRANCH'),branch=branches.length===1?branches[0]:null;
      const ba=attr(branch),head=r.side==='HEAD',sideKey=head?'H':'T';
      const hostBore=numeric(a.ABORE),branchBore=numeric(ba[sideKey+'BOR']);
      const protectedIds=[c,t].filter(protectedNode),evidence=protectedIds.map(id=>supportEvidence(id,id===c?d.pipelineRef:r.branch));
      if(branch&&['HEAD','TAIL'].includes(r.side)&&text(ba[sideKey+'REF'])===text(a.REF)&&exact(t,pt(ba,sideKey+'POS'))&&
        hostBore>0&&numeric(a.LBORE)===hostBore&&branchBore>0&&branchBore<hostBore&&
        arms.every(s=>s.meta.sourceNominalBoreMm===hostBore)&&out[0].meta.sourceNominalBoreMm===branchBore&&
        protectedIds.length>0&&evidence.every(Boolean)){
        supportPreservingOlets.push({...row,id:'support-preserving-olet:'+d.sourceNodeId,kind:'support-preserving-olet',blocked:null,
          supportEvidence:evidence,sourceBoreWitness:{hostNominalBoreMm:hostBore,branchNominalBoreMm:branchBore},ordinaryCandidateId:row.id});
      }
    }
  }
  // An endpoint may not be claimed twice by independent junction proposals.
  const uses=new Map();
  for(const r of [...teePorts,...oletJunctions,...supportPreservingOlets].filter(r=>!r.blocked))for(const id of [r.centerAnchorId,r.terminalAnchorId])uses.set(id,(uses.get(id)||0)+1);
  for(const r of [...teePorts,...oletJunctions,...supportPreservingOlets].filter(r=>!r.blocked))if([r.centerAnchorId,r.terminalAnchorId].some(id=>uses.get(id)>1))r.blocked='Anchor claimed by multiple junction candidates';
  return {teePorts,oletJunctions,supportPreservingOlets};
}
const portRole=p=>({'1':'EP1','2':'EP2','3':'BP'})[p];
export function applyJunctionRepairs(graph,rows,receipt){
  const A=new Map(graph.anchors.map(a=>[a.id,a])),S=new Map(graph.segments.map(s=>[s.id,s])),C=new Map(graph.components.map(c=>[c.id,c]));
  for(const r of rows){
    const tee=r.kind==='tee-port',type=tee?'TEE':'OLET',center=A.get(r.centerAnchorId),terminal=A.get(r.terminalAnchorId);
    const originalCenter=structuredClone(center),originalTerminal=structuredClone(terminal),originalArms=r.hostMemberIds.map(id=>structuredClone(S.get(id)));
    const host=originalArms[0].meta,meta={sourceComponentId:text(r.sourceAttributes.SOURCE_ELEMENT_ID||r.sourceAttributes.REF||r.sourceNodeId),sourceStageNodeId:r.sourceNodeId,sourceName:r.sourceName,sourceLineRef:r.pipelineRef,lineKey:host.lineKey,sectionBasis:'preliminary',sectionUnavailable:true,geometryReviewRequired:true,sourceJunctionTopologyOnly:true,...(r.kind==='support-preserving-olet'?{sourceSupportPreservingJunction:true}:{}),sourceJunctionReference:structuredClone(r.reference),sourceJunctionAttributes:structuredClone(r.sourceAttributes),...(tee?{teeRole:r.role,teePortRole:portRole(r.sourcePort),sourcePortNumber:r.sourcePort,teeSectionVerified:false}:{oletRole:'branch',oletSectionVerified:false})};
    if(tee)for(const x of r.roleAssignments){
      const s=S.get(x.segmentId);s.meta={...s.meta,teeRole:x.role,teePortRole:portRole(x.sourcePort),sourcePortNumber:x.sourcePort,teeSectionVerified:false,geometryReviewRequired:true,sourceJunctionTopologyOnly:true};C.get(s.componentId).meta=structuredClone(s.meta);
    }
    if(r.kind==='support-preserving-olet')for(const e of r.supportEvidence){
      const a=A.get(e.anchorId),sup=graph.supports.find(s=>s.id===e.supportRecord.id);
      if(!a||distance(a.point,e.pointMm)!==0||a.restraint!=='FREE'||JSON.stringify(a.meta.sourceSupportRows)!==JSON.stringify(e.sourceRows)||JSON.stringify(sup)!==JSON.stringify(e.supportRecord))throw Error('Support preservation evidence changed.');
    }
    center.meta={...center.meta,fittingKind:tee?'WELDING_TEE':'OLET',sourceStageNodeIds:unique([...(center.meta.sourceStageNodeIds||[]),r.sourceNodeId])};
    terminal.meta={...terminal.meta,sourceStageNodeIds:unique([...(terminal.meta.sourceStageNodeIds||[]),r.sourceNodeId]),lineKeys:unique([...(terminal.meta.lineKeys||[]),host.lineKey])};
    const id='S'+graph.adapter.isoDocState.nextSegSeq++;
    if(S.has(id))throw Error('Junction segment ID collision');
    const s={id,componentId:id,type,startAnchorId:center.id,endAnchorId:terminal.id,diameter:null,thickness:null,material:null,meta};
    graph.segments.push(s);S.set(id,s);
    graph.components.push({id,type,normalizedType:type,normalized:type,diameter:null,thickness:null,material:null,pipelineRef:r.pipelineRef,derived:{dimensions:{odMm:null,wallMm:null}},meta:structuredClone(meta),sourceRefs:[r.sourceNodeId]});
    for(const [role,anchorId] of [['EP1',center.id],['EP2',terminal.id]])graph.ports.push({id:id+':'+role,componentId:id,anchorId,role,connectsTo:anchorId});
    const pipeline=graph.pipelines.find(p=>p.id===r.pipelineRef);if(!pipeline)throw Error('Missing source host pipeline');pipeline.segmentIds.push(id);
    const diag=graph.diagnostics.find(d=>d.sourceNodeId===r.sourceNodeId&&d.code===(tee?'TEE_BRANCH_PORT_UNVERIFIED':'MISSING_OR_ZERO_ROUTE_PORTS'));
    if(!diag)throw Error('Missing original junction diagnostic');
    const originalDiagnostic=structuredClone(diag);diag.code=tee?'SOURCE_REFERENCED_TEE_PORT_RECOVERED_REVIEW_REQUIRED':'SOURCE_REFERENCED_OLET_PORT_RECOVERED_REVIEW_REQUIRED';diag.message='Explicit referenced source coordinates recovered as topology only. Physical section, fitting details and engineering suitability remain unverified.';diag.originalDiagnostic=originalDiagnostic;
    if(r.kind==='support-preserving-olet')for(const e of r.supportEvidence){
      const a=A.get(e.anchorId),sup=graph.supports.find(s=>s.id===e.supportRecord.id);
      if(distance(a.point,e.pointMm)!==0||a.restraint!=='FREE'||JSON.stringify(a.meta.sourceSupportRows)!==JSON.stringify(e.sourceRows)||JSON.stringify(sup)!==JSON.stringify(e.supportRecord))throw Error('Support changed while applying OLET topology.');
    }
    receipt.push({...r,originalCenter,originalTerminal,originalArms,originalDiagnostic,addedSegmentId:id,disposition:tee?'USER_APPROVED_SOURCE_REFERENCED_TEE_PORT':r.kind==='support-preserving-olet'?'USER_APPROVED_SUPPORT_PRESERVING_OLET_TOPOLOGY':'USER_APPROVED_SOURCE_REFERENCED_OLET_JUNCTION'});
  }
}
