import { TYPE_MAP, text, upper, sourcePoint, sourceAxes, sectionFromAttributes, circularElbow, distance } from './JsonViewerUxmlGeometry.js';
import { associateSourceSupports, statedSupport } from './JsonViewerUxmlSupports.js';
import { validateJsonViewerUxmlTopology, TOPOLOGY_CONNECTION_TOLERANCE_MM } from './JsonViewerUxmlConnectivity.js';
import {buildJsonViewerUxmlGroupReview} from './JsonViewerUxmlGroupReview.js';
import { planJsonViewerUxmlRepairs, applyJsonViewerUxmlRepairs } from './JsonViewerUxmlRepair.js';

const SECTIONS=[['sources','Sources'],['mappings','Mappings'],['pipelines','Pipelines'],['components','Components'],['anchors','Anchors'],['ports','Ports'],['segments','Segments'],['supports','Supports'],['topologyHints','TopologyHints'],['rayEvidence','RayEvidence'],['lossContract','LossContract'],['diagnostics','Diagnostics']];
const escapeXml=value=>String(value).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/'/g,'&apos;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
function serialized(tag,value){return `  <${tag} data="${escapeXml(JSON.stringify(value))}"/>`;}
export function serializeJsonViewerUxml(graph){
  return ['<UXML schemaVersion="uxml-topology-v1" profile="UXML-TOPOLOGY-FULL">',serialized('Header',graph.header),serialized('Units',graph.units),serialized('Adapter',graph.adapter),
    ...SECTIONS.flatMap(([key,tag])=>[`  <${tag}>`,...(graph[key]||[]).map(v=>'  '+serialized('Item',v)),`  </${tag}>`]),'</UXML>'].join('\n');
}
function attrs(node){return node?.attributes&&typeof node.attributes==='object'?node.attributes:{};}
function branchFor(node,byId) {
  let current=node;const seen=new Set();
  while(current&&!seen.has(current.id)){
    seen.add(current.id);
    if(['BRAN','BRANCH'].includes(upper(current.kind||attrs(current).TYPE)))return current;
    current=byId.get(current.parentId);
  }
  return null;
}
export function lineFor(branch,node) {
  const a=attrs(branch), line=text(a.LINE_NO||a.LINENO||a.LINE||a.PIPELINE_REFERENCE);
  if(line)return line;
  const path=text(branch?.name||branch?.path);
  if(path)return path.replace(/\/B\d+[A-Z0-9_-]*$/i,'');
  return text(attrs(node).LINE_NO||attrs(node).LINENO)||'UNASSIGNED:'+text(node.parentId||'root');
}
function recordsFor(model,axis,diag){
  const byId=new Map((model.hierarchy?.nodes||[]).map(n=>[n.id,n])),records=[];
  for(const node of byId.values()){
    const a=attrs(node),rawType=upper(a.CANONICAL_TYPE||a.TYPE||node.kind),branch=branchFor(node,byId),known=TYPE_MAP[rawType];
    // Any other item directly in a branch is a part of the route too. With two ends it is kept as a rigid part, else it is reported.
    if(!known&&(!branch||node.parentId!==branch.id))continue;
    const type=known||'RIGID',lineKey=lineFor(branch,node);
    const transformKey=(...keys)=>{for(const key of keys){const pt=sourcePoint(a[key]);if(pt)return axis.transform(pt);}return null;};
    const start=transformKey('APOS','EP1'),end=transformKey('LPOS','EP2'),pos=type==='SUPPORT'?transformKey('SUPPORT_COORD','SUPPORTCOORD','POS'):transformKey('POS','CP'),
      bp=transformKey('BPOS','BP','BRANCH_POS','BRANCH_POINT');
    const rec={node,attributes:a,type,lineKey,pipeline:text(branch?.name||branch?.id||lineKey),start,end,pos,bp,restraintsAllowed:axis.axes.source.up==='+Z'};
    if(!known){
      const usable=start&&end&&distance(start,end)>0.001;
      diag(rec,usable?'PART_TYPE_UNKNOWN':'PART_TYPE_UNKNOWN_NOT_EXPORTED',`Type ${rawType||'not stated'} is not known here; ${usable?'exported as a rigid part between its two stated ends':'it states no two different ends, so it is left out'}.`);
      if(!usable)continue;
    }
    // An olet has no length along its own pipe. Its route is the leg from the pipe to the branch.
    if(type==='OLET'&&pos&&bp&&distance(pos,bp)>0.001){rec.start=pos;rec.end=bp;rec.attributes={...a,OUTSIDE_DIAMETER_MM:a.BRANCH_OD_MM,WALL_THICKNESS_MM:a.BRANCH_WALL_MM,ABORE:a.BBORE,BORE:undefined,LBORE:undefined,HBOR:undefined};records.push(rec);continue;}
    if(type!=='SUPPORT'&&(!start||!end||distance(start,end)<=0.001)){
      diag(rec,'MISSING_OR_ZERO_ROUTE_PORTS','No distinct explicit source endpoint pair; source component omitted, no mesh or bbox inferred.');continue;
    }
    records.push(rec);
  }
  return records;
}
function pieceMeta(rec,section){
  const a=rec.attributes;
  const process={};
  for(const key of ['PRESSURE1','PRESSURE2','PRESSURE3','TEMP_EXP_C1','TEMP_EXP_C2','TEMP_EXP_C3','FLUID_DENSITY','PIPE_DENSITY','INSUL_DENSITY','INSUL_THICK','CORR_ALLOW','MATERIAL_NUM','MATERIAL_NAME']) if(a[key]!==undefined&&a[key]!==null&&a[key]!=='')process[key]=a[key];
  const e=rec.node.enrichedAttributes;
  return {sourceComponentId:text(a.SOURCE_ELEMENT_ID||a.REF||rec.node.id),sourceStageNodeId:rec.node.id,sourceName:text(rec.node.name),sourceLineRef:rec.pipeline,lineKey:rec.lineKey,
    sectionBasis:section.sectionUnavailable?'preliminary':'uxml',sectionUnavailable:section.sectionUnavailable,sourceNominalBoreMm:section.nominalBore,schedule:section.schedule,
    ...(Object.keys(process).length?{sourceProcessUnreviewed:process}:{}),
    ...(e&&typeof e==='object'&&e.schema==='stage-json-enriched-attributes/v2'?{sourceEnrichmentUnreviewed:structuredClone(e)}:{}),
    ...(text(a.MATERIAL_NUM)?{materialNumber:text(a.MATERIAL_NUM)}:{})};
}
function toGraph(model,axis,nodes,pieces,supports,diagnostics,sourceFileName){
  const ids=new Map(),components=[],segments=[],ports=[];
  for(const piece of pieces){
    const id='S'+(segments.length+1),meta=piece.meta;
    const s={id,componentId:id,type:piece.type,startAnchorId:piece.a.id,endAnchorId:piece.b.id,diameter:piece.section.diameter,thickness:piece.section.thickness,material:piece.section.material,meta};
    segments.push(s);
    components.push({id,type:piece.type,normalizedType:piece.type,normalized:piece.type,diameter:s.diameter,thickness:s.thickness,material:s.material,pipelineRef:meta.sourceLineRef,
      derived:{dimensions:{odMm:s.diameter,wallMm:s.thickness}},meta,sourceRefs:[meta.sourceStageNodeId]});
    ports.push({id:id+':EP1',componentId:id,anchorId:s.startAnchorId,role:'EP1',connectsTo:s.startAnchorId},{id:id+':EP2',componentId:id,anchorId:s.endAnchorId,role:'EP2',connectsTo:s.endAnchorId});
    if(!ids.has(meta.sourceLineRef))ids.set(meta.sourceLineRef,[]);ids.get(meta.sourceLineRef).push(id);
  }
  const anchors=nodes.map(n=>({id:n.id,componentId:'PLANT_NODE:'+n.id,role:n.meta.sourceSupportRows?'SUPPORT_POINT':'CP',point:n.point,meta:n.meta,...(n.restraint?{restraint:n.restraint}:{})}));
  return {schemaVersion:'uxml-topology-v1',profile:'UXML-TOPOLOGY-FULL',
    header:{source:'3D Plant Viewer: RvmStageModel.v1',createdBy:'3D Plant Viewer',purpose:'PipeComponentData 3D Iso Draw interoperability; source geometry and unreviewed engineering data',axes:axis.axes,engineeringQualified:false},
    units:{coordinates:'MM',bore:'MM',length:'MM',weight:'KG',pressure:'kPa',temperature:'C',rotation:'DEGREES'},
    // Use the target's documented round-trip adapter so circular arcs, unique
    // node identity and explicit missing engineering properties survive import.
    adapter:{kind:'ISO3D_ROUNDTRIP_ADAPTER',idNamespace:'plant-stage',isoDocState:{schema:'pipetools-iso3d-sketch/v1',unit:'mm',nextNodeSeq:nodes.length+1,nextSegSeq:segments.length+1,activeNodeId:nodes[0].id,selectedNodeId:null,selectedSegmentId:segments[0].id}},
    sources:[{id:'PLANT_STAGE',format:'RvmStageModel.v1',name:sourceFileName||model.source?.fileName||'',hash:model.source?.fileHash||'',role:'PRIMARY'}],
    mappings:[{id:'PLANT_EXPLICIT_ROUTE',sourceFormat:'RvmStageModel.v1',sourceField:'hierarchy.nodes.attributes.APOS/LPOS/POS/BPOS (explicit source coordinates)',targetField:'Iso3D anchors, segments and supports',confidence:'SOURCE_TOPOLOGY_ONLY'}],
    pipelines:[...ids].map(([id,segmentIds])=>({id,pipelineRef:id,segmentIds})),components,anchors,ports,segments,supports,topologyHints:[],rayEvidence:[],lossContract:[],diagnostics};
}

// Pure export from the loaded model, never renderer or selection state.
export function requiresJsonViewerUxmlSourceAxis(model){
  if(!model?.hierarchy?.nodes?.length||model.source?.axes?.up||model.source?.upAxis)return false;
  return model.source?.coordinateBasis!=='att-managed-hierarchy'||model.hierarchy.nodes.some(n=>/INPUTXML_DIRECT_MANAGED_STAGE/i.test(text(attrs(n).SOURCE_FORMAT)));
}
export function buildJsonViewerUxml(model,sourceFileName='',options={}){
  if(model?.schema!=='RvmStageModel.v1'||!Array.isArray(model?.hierarchy?.nodes))throw Error('Load a valid RvmStageModel JSON first.');
  // Managed InputXML position axes may differ from AVEVA. Require stated axes
  // rather than guessing from numeric ranges or the render orientation.
  if(requiresJsonViewerUxmlSourceAxis(model)&&!['+Y','+Z'].includes(options.sourceUp))
    throw Error('Stage needs explicit source.axes.up (+Y or +Z) before UXML export.');
  const effective=options.sourceUp?{...model,source:{...model.source,axes:{...model.source?.axes,up:options.sourceUp}}}:model;
  const axis=sourceAxes(effective),diagnostics=[];
  const diag=(rec,code,message)=>diagnostics.push({id:'D'+(diagnostics.length+1),severity:'WARNING',code,message,sourceNodeId:rec.node.id,sourceName:text(rec.node.name),pipelineRef:rec.pipeline,sourceType:rec.type,...(code==='MISSING_OR_ZERO_ROUTE_PORTS'?{sourceStartMm:rec.start,sourceEndMm:rec.end,sourcePortStatus:rec.start&&rec.end?'ZERO_LENGTH':'MISSING_ENDPOINT'}:{}),...(rec.type==='SUPPORT'?{sourcePointMm:rec.pos,sourceSupportKind:statedSupport(rec.attributes).kind,sourceSupportDirection:text(rec.attributes.SUPPORT_DIRECTION),sourceGap:statedSupport(rec.attributes).gapMm}:{})});
  const records=recordsFor(model,axis,diag),nodes=[],pieces=[],byCoord=new Map(),byExplicit=new Map();
  const ensureNode=(pt,rec)=>{
    // Merge only exact coincident endpoints of the same declared line. No
    // proximity welding, no cross-line body intersection or visual inference.
    const key=(model.source?.joinCoincidentEnds?'':rec.lineKey)+'|'+pt.map(v=>Object.is(v,-0)?0:v).join(',');
    const same=(a,b)=>a&&a.every((v,i)=>v===b[i]);
    const explicit=text(rec.type==='SUPPORT'?rec.attributes.NODE:
      same(rec.start,pt)?rec.attributes.FROM_NODE:same(rec.end,pt)?rec.attributes.TO_NODE:null);
    const choices=byCoord.get(key)||[];
    let n=explicit?byExplicit.get(explicit):undefined;
    if(n&&!same(n.point,pt))throw Error('Conflicting coordinates for explicit source node '+explicit+'. Review source topology before exporting.');
    if(!n){
      const compatible=choices.filter(x=>!explicit||!x.meta.sourceNodeNumber||x.meta.sourceNodeNumber===explicit);
      if(compatible.length===1)n=compatible[0];
    }
    if(!n){n={id:'N'+(nodes.length+1),point:pt,meta:{lineKey:rec.lineKey,lineKeys:[],sourceStageNodeIds:[]}};nodes.push(n);}
    if(!choices.includes(n))byCoord.set(key,[...choices,n]);
    if(explicit){n.meta.sourceNodeNumber=explicit;byExplicit.set(explicit,n);}
    if(!n.meta.lineKeys.includes(rec.lineKey))n.meta.lineKeys.push(rec.lineKey);
    if(!n.meta.sourceStageNodeIds.includes(rec.node.id))n.meta.sourceStageNodeIds.push(rec.node.id);
    return n;
  };
  const add=(rec,a,b,section,meta)=>{
    if(distance(a,b)<=0.001)return;
    pieces.push({a:ensureNode(a,rec),b:ensureNode(b,rec),type:rec.type,section,meta});
  };
  for(const rec of records){
    if(rec.type==='SUPPORT')continue;
    const section=sectionFromAttributes(rec.attributes),meta=pieceMeta(rec,section);
    if(rec.type==='REDUCER'){const outlet=sectionFromAttributes({OUTSIDE_DIAMETER_MM:rec.attributes.OUTLET_OD_MM,WALL_THICKNESS_MM:rec.attributes.OUTLET_WALL_MM,ABORE:rec.attributes.LBORE});meta.sourceOutletBoreMm=outlet.nominalBore;if(outlet.diameter)meta.outletOdMm=outlet.diameter;if(!outlet.sectionUnavailable){meta.outletOdMm=outlet.diameter;meta.outletWallMm=outlet.thickness;}else diag(rec,'REDUCER_OUTLET_SECTION_UNVERIFIED','Outlet nominal bore retained; actual outlet OD/wall not assumed.');}
    if(section.sectionUnavailable)diag(rec,'MISSING_ENGINEERING_SECTION','Actual OD/wall not fully specified; no schedule or wall assumed.');
    if(rec.type==='ELBOW'){
      const arc=circularElbow(rec.start,rec.pos,rec.end,options.arcToleranceMm);
      if(arc)add(rec,rec.start,rec.end,section,{...meta,...arc});
      else {diag(rec,'ELBOW_ARC_UNVERIFIED','Tangent/corner evidence cannot establish circular arc; chord retained for review only.');add(rec,rec.start,rec.end,section,{...meta,geometryReviewRequired:true,sourceCornerMm:rec.pos});}
    }else if(rec.type==='TEE'&&rec.pos&&distance(rec.pos,rec.start)>0.001&&distance(rec.pos,rec.end)>0.001){
      add(rec,rec.start,rec.pos,section,{...meta,teePortRole:'EP1',teeRole:'run',teeSectionVerified:false});
      add(rec,rec.pos,rec.end,section,{...meta,teePortRole:'EP2',teeRole:'run',teeSectionVerified:false});
      if(rec.bp&&distance(rec.bp,rec.pos)>0.001&&distance(rec.bp,rec.start)>0.001&&distance(rec.bp,rec.end)>0.001){
        // Branch section is independent; never copy the run bore/wall.
        const branch=sectionFromAttributes({OUTSIDE_DIAMETER_MM:rec.attributes.BRANCH_OD_MM,WALL_THICKNESS_MM:rec.attributes.BRANCH_WALL_MM,ABORE:rec.attributes.BBORE,MATERIAL_NAME:section.material});
        if(branch.sectionUnavailable)diag(rec,'TEE_BRANCH_SECTION_UNVERIFIED','Branch OD/wall absent; branch geometry retained without nominal guess.');
        add(rec,rec.pos,rec.bp,branch,{...meta,teePortRole:'BP',teeRole:'branch',teeSectionVerified:false,sectionBasis:branch.sectionUnavailable?'preliminary':'uxml',sectionUnavailable:branch.sectionUnavailable,sourceNominalBoreMm:branch.nominalBore});
        ensureNode(rec.pos,rec).meta.fittingKind='WELDING_TEE';
      }else {diag(rec,'TEE_BRANCH_PORT_UNVERIFIED','Only the two declared path ports are exported; third branch point not inferred.');for(const p of pieces.filter(p=>p.meta.sourceStageNodeId===rec.node.id))p.meta.geometryReviewRequired=true;}
    }else{
      if(rec.type==='TEE')diag(rec,'TEE_CENTER_UNVERIFIED','Tee center/third port missing; declared endpoint chord for review only.');
      add(rec,rec.start,rec.end,section,{...meta,...(rec.type==='TEE'?{geometryReviewRequired:true}:{})});
    }
  }
  if(!pieces.length)throw Error('No explicit piping route endpoints found. Geometry-only RVM/mesh and semantic names are not UXML piping topology.');
  const supports=associateSourceSupports(records.filter(r=>r.type==='SUPPORT'),nodes,pieces,ensureNode,diag);
  let graph=toGraph(model,axis,nodes,pieces,supports,diagnostics,sourceFileName);
  let audit=validateJsonViewerUxmlTopology(graph,{model:effective,axis});
  if(!audit.ok)throw Error('UXML topology validation failed: '+audit.errors.slice(0,5).join('; '));
  const repairPlan=options.previewRepair||options.repairSelection?.length?planJsonViewerUxmlRepairs(graph,audit,effective,{toleranceMm:options.toleranceMm??TOPOLOGY_CONNECTION_TOLERANCE_MM,supportToleranceMm:options.supportToleranceMm??0.5,axis}):null;
  if(options.repairSelection?.length){
    const before=audit.summary;
    graph=applyJsonViewerUxmlRepairs(graph,repairPlan,options.repairSelection,{model:effective,axis});
    audit=validateJsonViewerUxmlTopology(graph,{model:effective,axis});
    if(!audit.ok)throw Error('Repaired UXML topology validation failed: '+audit.errors.slice(0,5).join('; '));
    graph.header.topologyRepair.before=before;
    graph.header.topologyRepair.after=audit.summary;
    audit.repairReceipt=graph.header.topologyRepair;
  }
  const sourceWarnings=diagnostics.length;
  graph.header.connectivity={...audit.summary,sourceWarnings,auditWarnings:audit.diagnostics.length,nearToleranceMm:TOPOLOGY_CONNECTION_TOLERANCE_MM,automaticRepair:false};
  graph.diagnostics=[...graph.diagnostics,...audit.diagnostics];
  graph.lossContract=[{id:'PLANT_CONNECTIVITY_REVIEW',scope:graph.header.topologyRepair?'Only explicit reviewed actions applied; source originals and aliases retained. No unsupported support/friction inference; independent engineering review required.':'No proximity welding, duplicate deletion or unsupported support/friction inference; run independent connectivity review before analysis.',status:audit.summary.status}];
  const stem=(text(sourceFileName||model.source?.fileName)||'plant-model').replace(/\.[^.]+$/,'').replace(/[^a-zA-Z0-9_.-]+/g,'-')||'plant-model';
  const omitted=audit.summary.omittedSourceItems;
  return {graph,audit,repairPlan,...(options.reviewTopology?{groupReview:buildJsonViewerUxmlGroupReview(graph,audit,effective,axis)}:{}),text:options.withoutText?'':serializeJsonViewerUxml(graph),fileName:stem+'.uxml',summary:{nodes:graph.anchors.length,segments:graph.segments.length,supports:graph.supports.length,appliedSupports:graph.supports.filter(s=>s.restraint!=='FREE').length,sourceWarnings,warnings:graph.diagnostics.length,omitted,connectivity:audit.summary}};
}
