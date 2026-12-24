import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildStageModelFromAttManagedHierarchy} from '../stage/parser/AttManagedHierarchyToStageModel.js';
import {buildJsonViewerUxml} from '../stage/export/JsonViewerUxmlExport.js';
import {validateJsonViewerUxmlTopology} from '../stage/export/JsonViewerUxmlConnectivity.js';
const p=(x,y,z=0)=>({x,y,z});
const span=(type,name,a,b,extra={})=>({type,name,attributes:{TYPE:type,APOS:a,LPOS:b,OUTSIDE_DIAMETER_MM:114.3,WALL_THICKNESS_MM:6.02,MATERIAL_NAME:'A106 & B "source"',...extra}});
const support=(name,pos,extra={})=>({type:'SUPPORT',name,attributes:{TYPE:'SUPPORT',POS:pos,...extra}});
const fixture=()=>[{type:'BRANCH',name:'/LINE-1/B1',children:[
  span('PIPE','P1',p(0,0),p(1000,0)),
  span('ELBO','E1',p(1000,0),p(1100,100),{POS:p(1100,0)}),
  span('PIPE','P2',p(1100,100),p(1100,1000)),
  span('TEE','T1',p(1100,1000),p(1100,1200),{POS:p(1100,1100),BPOS:p(1200,1100),BRANCH_OD_MM:60.3,BRANCH_WALL_MM:3.91}),
  span('PIPE','P3',p(1200,1100),p(2000,1100)),
  support('AN1',p(0,0),{SUPPORT_KIND:'ANCHOR'}),
  support('S2',p(500,0),{SUPPORT_KIND:'LINESTOP',SUPPORT_GAP_MM:0,PIPE_AXIS:'X',SUPPORT_DIRECTION:'PIPE_AXIS_X'}),
  support('UNKNOWN',p(750,0),{SUPPORT_KIND:'REST'}),
  support('NO-HOST',p(500,400),{SUPPORT_KIND:'GUIDE'}),
]}];
const stage=(tree=fixture())=>buildStageModelFromAttManagedHierarchy(tree,{fileName:'fixture & test.json',fileHash:'sha256-synthetic'});
const allPoints=graph=>new Map(graph.anchors.map(a=>[a.id,a.point]));
const crossRef=process.env.PIPECOMPONENTDATA_CHECKOUT;
let importUxml;
if(crossRef)({fromIsoUxmlXml:importUxml}=await import(pathToFileURL(path.resolve(crossRef,'src/iso3d/isoUxmlCodec.js')).href));
test('full model export is deterministic, exact source endpoints and section/arc metadata, no mutation',()=>{
  const m=stage(),before=JSON.stringify(m);
  const r=buildJsonViewerUxml(m,'fixture & test.json'),g=r.graph;
  assert.equal(JSON.stringify(m),before);
  assert.equal(buildJsonViewerUxml(m,'fixture & test.json').text,r.text);
  assert.equal(r.fileName,'fixture-test.uxml');
  assert.match(r.text,/schemaVersion="uxml-topology-v1"/);
  assert.match(r.text,/A106 &amp; B \\?&quot;source\\?&quot;/);
  assert.equal(g.header.axes.stored.up,'+Z');
  assert.equal(g.header.engineeringQualified,false);
  assert.equal(r.summary.appliedSupports,2);
  assert.equal(r.summary.supports,3);
  const e=g.segments.find(s=>s.type==='ELBOW');
  assert.ok(Math.abs(e.meta.bendRadiusMm-100)<1e-9);
  assert.ok(Math.abs(e.meta.arc.sweepRad-Math.PI/2)<1e-9);
  assert.ok(e.meta.arc.centerMm.every((v,i)=>Math.abs(v-[1000,100,0][i])<1e-9));
  const tee=g.segments.filter(s=>s.type==='TEE');assert.equal(tee.length,3);
  const branch=tee.find(s=>s.meta.teePortRole==='BP');assert.equal(branch.diameter,60.3);assert.equal(branch.thickness,3.91);
  const points=allPoints(g);for(const s of g.segments){assert.ok(points.has(s.startAnchorId)&&points.has(s.endAnchorId));assert.notEqual(s.startAnchorId,s.endAnchorId);}
  assert.ok(g.supports.some(s=>s.restraint==='STOP_X'));assert.ok(g.supports.some(s=>s.restraint==='FREE'));
  assert.ok(g.diagnostics.some(d=>d.code==='SUPPORT_HOST_UNRESOLVED'&&d.sourcePointMm[1]===400));
});
test('unknown section and absent branch geometry are not fabricated, exact coincident different lines stay separate',()=>{
  const m=stage([{type:'BRANCH',name:'/A/B1',children:[span('PIPE','a',p(0,0),p(100,0),{OUTSIDE_DIAMETER_MM:'',WALL_THICKNESS_MM:'',ABORE:'50mm'}),span('TEE','t',p(100,0),p(200,0),{POS:p(150,0)})]},
    {type:'BRANCH',name:'/B/B1',children:[span('PIPE','b',p(0,0),p(0,100))]}]);
  const g=buildJsonViewerUxml(m).graph;
  assert.equal(g.segments[0].diameter,null);assert.equal(g.segments[0].thickness,null);
  assert.equal(g.segments[0].meta.sourceNominalBoreMm,50);assert.equal(g.segments[0].meta.sectionUnavailable,true);
  assert.ok(g.diagnostics.some(x=>x.code==='TEE_BRANCH_PORT_UNVERIFIED'));
  assert.equal(g.anchors.filter(a=>a.point.every(n=>n===0)).length,2);
});
test('resolved or guessed enrichment is preserved as review evidence, never silently adopted as section',()=>{
  const m=stage([{type:'BRANCH',name:'/A/B1',children:[span('PIPE','a',p(0,0),p(100,0),{OUTSIDE_DIAMETER_MM:'',WALL_THICKNESS_MM:'',ABORE:'50mm'})]}]);
  m.hierarchy.nodes.find(n=>n.name==='a').enrichedAttributes={schema:'stage-json-enriched-attributes/v2',pipeOdMm:60.3,wallThicknessMm:3.91,needsReview:false,sources:{wallThickness:'piping-class-master'}};
  const s=buildJsonViewerUxml(m).graph.segments[0];assert.equal(s.diameter,null);assert.equal(s.thickness,null);
  assert.equal(s.meta.sourceEnrichmentUnreviewed.wallThicknessMm,3.91);
});
test('explicit source axis conversion and shared node identities are exact; conflicts fail closed',()=>{
  const m=stage([{type:'BRANCH',name:'/L1/B1',children:[span('PIPE','p',p(0,0),p(1,2,3),{FROM_NODE:10,TO_NODE:20})]},
    {type:'BRANCH',name:'/L2/B1',children:[span('PIPE','q',p(1,2,3),p(4,5,6),{FROM_NODE:20,TO_NODE:30})]}]);
  m.source.axes={up:'+Y'};const out=buildJsonViewerUxml(m);
  assert.equal(out.graph.anchors.length,3);assert.deepEqual(out.graph.anchors[1].point,[1,-3,2]);
  assert.equal(out.graph.header.axes.source.map,'X,-Z,Y');
  const q=m.hierarchy.nodes.find(n=>n.name==='q');q.attributes.APOS=JSON.stringify(p(1,9,3));
  assert.throws(()=>buildJsonViewerUxml(m),/Conflicting coordinates/);
});
test('geometry-only, missing units/axes and unsupported topology refuse; no NaN/null position coerce',()=>{
  assert.throws(()=>buildJsonViewerUxml(null),/valid RvmStageModel/);
  const m=stage([{type:'BRANCH',name:'/A/B1',children:[span('PIPE','bad',{x:null,y:0,z:0},p(1,0))]}]);
  assert.throws(()=>buildJsonViewerUxml(m),/No explicit piping route/);
  const valid=stage();valid.source.units='unknown';assert.throws(()=>buildJsonViewerUxml(valid),/coordinate units/);
  const input=stage();input.hierarchy.nodes.find(n=>n.name==='P1').attributes.SOURCE_FORMAT='INPUTXML_DIRECT_MANAGED_STAGE';
  assert.throws(()=>buildJsonViewerUxml(input),/explicit source.axes.up/);
  input.source.axes={up:'+Z'};assert.ok(buildJsonViewerUxml(input).summary.segments>0);
});
test('reciprocal exact branch references across different lines are reported, never silently joined',()=>{
  const tree=[{type:'BRANCH',name:'/A/B1',attributes:{HPOS:p(0,0),TPOS:p(100,0),TREF:'/B/B1'},children:[span('PIPE','A',p(0,0),p(100,0))]},
    {type:'BRANCH',name:'/B/B1',attributes:{HPOS:p(100,0),TPOS:p(200,0),HREF:'/A/B1'},children:[span('PIPE','B',p(100,0),p(200,0))]}];
  const r=buildJsonViewerUxml(stage(tree)),a=r.audit;
  assert.equal(a.summary.connectedGroups,2);assert.equal(a.summary.orphanAnchors,0);
  assert.equal(a.summary.explicitExactUnjoinedReferences,2);assert.equal(a.summary.explicitExactUnjoinedPairs,1);assert.equal(a.summary.reciprocalExactUnjoinedPairs,1);
  assert.equal(a.summary.exactCrossLineUnjoinedPairs,1);assert.equal(a.summary.status,'REVIEW_REQUIRED');assert.equal(r.graph.anchors.length,4);
  assert.ok(r.graph.header.connectivity.automaticRepair===false);assert.equal(r.graph.segments.length,2);
});
test('same-branch submillimetre gap is explicit, no snap or orphan node',()=>{
  const r=buildJsonViewerUxml(stage([{type:'BRANCH',name:'/L/B1',attributes:{HPOS:p(0,0),TPOS:p(200,0)},children:[span('PIPE','P1',p(0,0),p(100,0)),span('PIPE','P2',p(100.5,0),p(200,0))]}]));
  assert.equal(r.audit.summary.splitPipelines,1);assert.equal(r.audit.summary.splitLines,1);assert.equal(r.audit.summary.connectedGroups,2);
  assert.equal(r.audit.summary.sameLineNearUnjoinedPairs,1);assert.equal(r.audit.nearUnjoinedEndpointPairs[0].gapMm,0.5);
  assert.equal(r.audit.summary.orphanAnchors,0);assert.equal(r.graph.anchors.length,4);
});
test('parallel coincident generated pipe and instrument are flagged, including masked terminals',()=>{
  const r=buildJsonViewerUxml(stage([{type:'BRANCH',name:'/L/B1',attributes:{HPOS:p(0,0),TPOS:p(100,0)},children:[span('PIPE','AUTO',p(0,0),p(100,0),{AUTO_GENERATED_PIPE:true}),span('INST','I1',p(0,0),p(100,0))]}]));
  assert.equal(r.audit.summary.duplicateEndpointGroups,1);assert.equal(r.audit.summary.parallelMaskedTerminals,2);
  assert.equal(r.graph.segments.length,2);assert.ok(r.audit.duplicateEndpointGroups[0].sourceMembers.some(x=>x.autoGeneratedPipe));
  assert.ok(r.audit.diagnostics.some(x=>x.code==='COINCIDENT_SEGMENT_ENDPOINTS'));
});
test('invalid graph hard-fails isolated anchors, invalid endpoints, IDs and unattached supports',()=>{
  const g=buildJsonViewerUxml(stage()).graph;
  const a=structuredClone(g);a.anchors.push({id:'ORPHAN',point:[999,999,999]});
  const r=validateJsonViewerUxmlTopology(a);assert.equal(r.ok,false);assert.ok(r.errors.some(e=>e.includes('orphan anchors')));
  const b=structuredClone(g);b.segments[0].endAnchorId='MISSING';b.segments.push({...b.segments[0]});b.supports[0].supportAnchorId='ABSENT';
  const t=validateJsonViewerUxmlTopology(b);assert.equal(t.ok,false);assert.ok(t.errors.some(e=>e.includes('dangling segment')));assert.ok(t.errors.some(e=>e.includes('duplicate/missing segment')));assert.ok(t.errors.some(e=>e.includes('unattached support')));
});
test('actual PipeComponentData importer restores exact geometry, arcs, sections, supports and node IDs',{skip:!importUxml},()=>{
  const r=buildJsonViewerUxml(stage()),d=importUxml(r.text),g=r.graph;
  assert.equal(d.nodes.length,g.anchors.length);assert.equal(d.segments.length,g.segments.length);
  for(let i=0;i<d.nodes.length;i++){assert.equal(d.nodes[i].id,g.anchors[i].id);assert.deepEqual([d.nodes[i].x,d.nodes[i].y,d.nodes[i].z],g.anchors[i].point);}
  for(let i=0;i<d.segments.length;i++){const s=d.segments[i],a=g.segments[i];assert.equal(s.id,a.id);assert.equal(s.startNodeId,a.startAnchorId);assert.equal(s.endNodeId,a.endAnchorId);assert.equal(s.type,a.type);assert.equal(s.diameter,a.diameter);assert.equal(s.thickness,a.thickness);assert.equal(s.material,a.material);assert.deepEqual(s.meta,a.meta);}
  assert.equal(d.nodes.filter(n=>n.restraint==='ANCHOR').length,1);assert.equal(d.nodes.filter(n=>n.restraint==='STOP_X').length,1);assert.equal(d.nodes.filter(n=>n.meta.supportReviewRequired).length,1);
});
test('real repository multi-branch managed-stage fixture imports without anchor or length failure',{skip:!importUxml},()=>{
  const entries=JSON.parse(fs.readFileSync(new URL('../data/tmp-verify-managed-stage.json',import.meta.url),'utf8'));
  const m=buildStageModelFromAttManagedHierarchy(entries,{fileName:'repo-managed-stage.json'}),r=buildJsonViewerUxml(m),d=importUxml(r.text);
  assert.equal(entries.length,276);
  assert.equal(d.nodes.length,r.summary.nodes);assert.equal(d.segments.length,r.summary.segments);
  assert.deepEqual({...r.summary,connectivity:undefined},{nodes:4095,segments:3912,supports:661,appliedSupports:0,sourceWarnings:4820,warnings:5315,omitted:131,connectivity:undefined});
  // 22 of the warnings are supports whose type field and description name different types.
  assert.equal(r.graph.diagnostics.filter(d=>d.code==='SUPPORT_KIND_WORDS_DIFFER').length,22);
  assert.deepEqual(r.summary.connectivity,{connectedGroups:236,orphanAnchors:0,freeEndpoints:453,uniqueNeighbourTerminalNodes:474,parallelMaskedTerminals:21,declaredOrExternalFreeEndpoints:142,otherFreeEndpoints:311,singleSegmentGroups:9,sourceBranches:276,exportedPipelines:271,emptySourceBranches:5,declaredLines:120,splitLines:49,splitPipelines:2,duplicateEndpointGroups:53,duplicateExtraSegments:53,nearUnjoinedEndpointPairs:50,sameLineNearUnjoinedPairs:4,exactCrossLineUnjoinedPairs:46,explicitExactUnjoinedReferences:92,explicitExactUnjoinedPairs:46,reciprocalExactUnjoinedPairs:46,explicitInteriorReferenceCandidates:0,unattachedSupportRows:78,omittedSourceItems:131,status:'REVIEW_REQUIRED'});
  assert.equal(r.audit.duplicateEndpointGroups.filter(g=>g.sourceMembers.some(m=>m.autoGeneratedPipe)&&g.sourceMembers.some(m=>m.sourceType==='INST')).length,53);
  assert.equal(d.segments.filter(s=>s.meta.arc).length,368);
  assert.ok(d.segments.every(s=>s.startNodeId!==s.endNodeId));assert.ok(d.nodes.every(n=>[n.x,n.y,n.z].every(Number.isFinite)));
  console.log('real managed-stage compatibility',JSON.stringify({...r.summary,branches:entries.length,arcs:d.segments.filter(s=>s.meta.arc).length}));
});

test('preview exact reciprocal references, apply only selected, preserve aliases, no geometry movement',()=>{
  const tree=[{type:'BRANCH',name:'/A/B1',attributes:{HPOS:p(0,0),TPOS:p(100,0),TREF:'/B/B1'},children:[span('PIPE','A',p(0,0),p(100,0))]},
    {type:'BRANCH',name:'/B/B1',attributes:{HPOS:p(100,0),TPOS:p(200,0),HREF:'/A/B1'},children:[span('PIPE','B',p(100,0),p(200,0))]}];
  const m=stage(tree),source=JSON.stringify(m),before=buildJsonViewerUxml(m),r=buildJsonViewerUxml(m,'',{previewRepair:true});
  assert.equal(before.text,r.text);const row=r.repairPlan.exactJoins[0];assert.equal(row.blocked,null);
  const after=buildJsonViewerUxml(m,'',{repairSelection:[row.id]});
  assert.equal(after.summary.connectivity.connectedGroups,1);assert.equal(after.summary.connectivity.explicitExactUnjoinedPairs,0);
  assert.equal(after.summary.nodes,3);assert.equal(after.summary.segments,2);
  assert.deepEqual(after.graph.anchors.find(a=>a.id===row.keep).meta.sourceAnchorAliases[0].point,row.dropPointMm);
  assert.equal(after.graph.header.topologyRepair.actions[0].disposition,'RECIPROCAL_REFERENCE_JOIN');
  assert.equal(after.graph.header.topologyRepair.engineeringQualified,false);
  assert.equal(JSON.stringify(m),source);assert.equal(buildJsonViewerUxml(m).text,before.text);
  assert.throws(()=>buildJsonViewerUxml(m,'',{repairSelection:['unlisted']}),/unavailable/);
  assert.throws(()=>buildJsonViewerUxml(m,'',{repairSelection:[row.id,row.id]}),/unique/);
  if(importUxml){const doc=importUxml(after.text);assert.equal(doc.nodes.length,3);assert.equal(doc.segments.length,2);assert.ok(doc.nodes.some(n=>n.meta.sourceAnchorAliases?.length));}
  delete tree[1].attributes.HREF;
  const unilateral=buildJsonViewerUxml(stage(tree),'',{previewRepair:true});assert.ok(unilateral.repairPlan.exactJoins[0].blocked);
});
test('explicit inline native source evidence allows reviewed generated pipe suppression, not native deletion',()=>{
  const tree=[{type:'BRANCH',name:'/L/B1',children:[span('PIPE','AUTO',p(0,0),p(100,0),{AUTO_GENERATED_PIPE:true}),
    span('INST','I1',p(0,0),p(100,0),{ARRI:'1',LEAV:'2',REF:'=native1',OWNER:'/L/B1',ABORE:'100mm',LBORE:'100mm'})]}];
  const m=stage(tree),before=buildJsonViewerUxml(m,'',{previewRepair:true}),row=before.repairPlan.overlaps[0];assert.equal(row.blocked,null);
  const after=buildJsonViewerUxml(m,'',{repairSelection:[row.id]});assert.equal(after.graph.segments.length,1);assert.equal(after.graph.segments[0].type,'RIGID');
  assert.deepEqual(after.graph.segments[0].meta.suppressedGeneratedMembers[0].segment,before.graph.segments.find(s=>s.id===row.suppress));
  assert.equal(after.graph.header.topologyRepair.actions[0].original.ports.length,2);
  assert.equal(after.audit.summary.duplicateEndpointGroups,0);assert.equal(after.summary.nodes,2);
  if(importUxml)assert.equal(importUxml(after.text).segments[0].meta.suppressedGeneratedMembers.length,1);
  delete tree[0].children[1].attributes.ARRI;assert.ok(buildJsonViewerUxml(stage(tree),'',{previewRepair:true}).repairPlan.overlaps[0].blocked);
  tree[0].children[1].attributes.ARRI='1';tree[0].children.push(support('S',p(0,0),{SUPPORT_KIND:'ANCHOR'}));
  assert.ok(buildJsonViewerUxml(stage(tree),'',{previewRepair:true}).repairPlan.overlaps[0].blocked);
});
test('nonzero gap requires explicit tolerance and individual selection; no fitting or unsupported lateral move',()=>{
  const tree=[{type:'BRANCH',name:'/L/B1',children:[span('PIPE','P1',p(0,0),p(100,0)),span('PIPE','P2',p(100.5,0),p(200,0))]}];
  const m=stage(tree),normal=buildJsonViewerUxml(m,'',{previewRepair:true,toleranceMm:0.2});assert.ok(normal.repairPlan.gapJoins[0].blocked);
  const preview=buildJsonViewerUxml(m,'',{previewRepair:true,toleranceMm:1}),row=preview.repairPlan.gapJoins[0];assert.equal(row.blocked,null);
  assert.equal(preview.audit.summary.connectedGroups,2);
  const repaired=buildJsonViewerUxml(m,'',{toleranceMm:1,repairSelection:[row.id]});
  assert.equal(repaired.audit.summary.connectedGroups,1);
  assert.equal(repaired.graph.header.topologyRepair.actions[0].disposition,'USER_APPROVED_PIPE_ENDPOINT_TRANSLATION');
  assert.equal(repaired.graph.header.topologyRepair.actions[0].gapMm,0.5);
  assert.throws(()=>buildJsonViewerUxml(m,'',{toleranceMm:0.2,repairSelection:[row.id]}),/unavailable/);
  assert.throws(()=>buildJsonViewerUxml(m,'',{previewRepair:true,toleranceMm:500}),/0–7/);
  tree[0].children[1]=span('PIPE','P2',p(100,0.5),p(200,0.5));assert.ok(buildJsonViewerUxml(stage(tree),'',{previewRepair:true,toleranceMm:1}).repairPlan.gapJoins[0].blocked);
  tree[0].children[0]=span('GASK','G',p(0,0),p(100,0));tree[0].children[1]=span('VALV','V',p(100.5,0),p(200,0));
  assert.match(buildJsonViewerUxml(stage(tree),'',{previewRepair:true,toleranceMm:1}).repairPlan.gapJoins[0].blocked,/No movable straight pipe/);
});
test('real 276-branch reviewed repair: 46 exact joins, 50 eligible overlaps, 3 protected, 4 nonzero fitting candidates not moved',{skip:!importUxml},()=>{
  const m=buildStageModelFromAttManagedHierarchy(JSON.parse(fs.readFileSync(new URL('../data/tmp-verify-managed-stage.json',import.meta.url),'utf8'))),before=buildJsonViewerUxml(m,'',{previewRepair:true}),plan=before.repairPlan;
  const exact=plan.exactJoins.filter(x=>!x.blocked),overlap=plan.overlaps.filter(x=>!x.blocked);
  assert.equal(exact.length,46);assert.equal(overlap.length,50);assert.equal(plan.overlaps.filter(x=>x.blocked).length,3);assert.equal(plan.gapJoins.filter(x=>!x.blocked).length,0);
  const result=buildJsonViewerUxml(m,'',{repairSelection:[...exact,...overlap].map(x=>x.id)}),g=result.graph,d=importUxml(result.text);
  assert.equal(result.summary.nodes,4049);assert.equal(result.summary.segments,3862);assert.equal(result.audit.summary.connectedGroups,190);assert.equal(result.audit.summary.explicitExactUnjoinedPairs,0);
  assert.equal(result.audit.summary.duplicateEndpointGroups,3);assert.equal(result.audit.summary.splitPipelines,2);assert.equal(result.audit.summary.orphanAnchors,0);
  assert.equal(result.audit.summary.unattachedSupportRows,78);assert.equal(result.audit.summary.omittedSourceItems,131);
  assert.deepEqual(g.supports,before.graph.supports);assert.equal(d.segments.filter(s=>s.meta.arc).length,368);
  assert.deepEqual(g.segments.filter(s=>s.meta.arc).map(s=>s.meta.arc),before.graph.segments.filter(s=>s.meta.arc).map(s=>s.meta.arc));
  assert.equal(d.segments.filter(s=>s.meta.suppressedGeneratedMembers).length,50);
  const originals=allPoints(before.graph);for(const a of g.anchors)assert.deepEqual(a.point,originals.get(a.id));
  assert.equal(g.header.topologyRepair.actions.length,96);assert.equal(result.audit.summary.status,'REVIEW_REQUIRED');
  console.log('real repaired export',JSON.stringify({nodes:d.nodes.length,segments:d.segments.length,connectivity:result.audit.summary,actions:g.header.topologyRepair.actions.length}));
});

test('reviewed support projection creates location only, marker not split, original source and lengths preserved',()=>{
  const tree=[{type:'BRANCH',name:'/S/B1',children:[span('PIPE','P1',p(0,0),p(1000,0)),support('PS1',p(500,0.3),{SUPPORT_KIND:'ANCHOR',OWNER:'/S/B1',REF:'=support-1'}),support('PS1/SREF',p(500.0002,0.3),{NAME:'/PS1/SREF',OWNER:'/S/B1',REF:'=ref-1'})]}];
  const m=stage(tree),original=JSON.stringify(m),base=buildJsonViewerUxml(m,'',{previewRepair:true}),plan=base.repairPlan;
  assert.equal(plan.supportLocations.length,1);assert.equal(plan.supportReferences.length,1);assert.equal(plan.supportLocations[0].blocked,null);
  assert.equal(plan.supportReferences[0].blocked,'SREF reference metadata only; no independent support or split.');
  assert.equal(base.summary.connectivity.unattachedSupportRows,2);
  const output=buildJsonViewerUxml(m,'',{repairSelection:[plan.supportLocations[0].id]});
  assert.equal(output.summary.nodes,3);assert.equal(output.summary.segments,2);assert.equal(output.summary.supports,1);assert.equal(output.summary.appliedSupports,0);
  const n=output.graph.anchors.find(n=>n.meta.recoveredSupportLocation);assert.deepEqual(n.point,[500,0,0]);assert.equal(n.restraint,'FREE');
  assert.deepEqual(n.meta.sourceSupportRows[0].sourcePointMm,[500,0.3,0]);assert.equal(n.meta.sourceSupportRows[0].kind,'ANCHOR');assert.equal(n.meta.sourceSupportRows[0].rawAttributes.REF,'=support-1');
  assert.equal(output.graph.header.topologyRepair.referenceMarkers.length,1);
  assert.equal(output.audit.summary.unattachedSupportRows,1);assert.equal(output.audit.summary.connectedGroups,1);assert.equal(output.audit.summary.orphanAnchors,0);
  assert.equal(output.graph.segments.every(s=>s.diameter===114.3&&s.thickness===6.02),true);
  assert.equal(JSON.stringify(m),original);assert.equal(base.text,buildJsonViewerUxml(m).text);
  assert.throws(()=>buildJsonViewerUxml(m,'',{repairSelection:[plan.supportReferences[0].id]}),/unavailable/);
  assert.throws(()=>buildJsonViewerUxml(m,'',{supportToleranceMm:0.2,repairSelection:[plan.supportLocations[0].id]}),/unavailable/);
  assert.throws(()=>buildJsonViewerUxml(m,'',{previewRepair:true,supportToleranceMm:0.6}),/0–0.5/);
  if(importUxml){const d=importUxml(output.text);assert.equal(d.nodes.find(n=>n.meta.recoveredSupportLocation).restraint,'FREE');assert.equal(d.segments.length,2);}
});
test('location recovery rejects ambiguous host, conflicting station, offset above cap and protected endpoint',()=>{
  const tree=[{type:'BRANCH',name:'/S/B1',children:[span('PIPE','P1',p(0,0),p(1000,0)),support('A',p(500,0.1)),support('B',p(500.007,0.1)),support('Far',p(900,0.6)),support('NearExisting',p(0.3,0.05)),support('EXACT',p(0,0),{SUPPORT_KIND:'ANCHOR'}),support('NearProtected',p(-0.1,0))]}];
  const r=buildJsonViewerUxml(stage(tree),'',{previewRepair:true});const rows=r.repairPlan.supportLocations;
  assert.equal(rows.filter(x=>/Conflicting locations/.test(x.blocked)).length,2);
  assert.equal(rows.filter(x=>/Outside/.test(x.blocked)).length,1);
  assert.equal(rows.filter(x=>/shorter/.test(x.blocked)).length,1);
  assert.equal(rows.filter(x=>/Endpoint has protected/.test(x.blocked)).length,1);
  assert.equal(rows.filter(x=>!x.blocked).length,0);
  const amb=[{type:'BRANCH',name:'/L/B1',children:[span('PIPE','P1',p(0,0),p(1000,0)),span('PIPE','P2',p(0,0.4),p(1000,0.4)),support('Between',p(500,0.2))]}];
  assert.match(buildJsonViewerUxml(stage(amb),'',{previewRepair:true}).repairPlan.supportLocations[0].blocked,/Multiple/);
});
test('protected FREE ATTA overlap requires strict explicit source facts and preserves support record',()=>{
  const tree=[{type:'BRANCH',name:'/L/B1',children:[span('PIPE','A',p(0,0),p(100,0)),span('PIPE','AUTO',p(100,0),p(200,0),{AUTO_GENERATED_PIPE:true}),span('INST','I1',p(100,0),p(200,0),{ARRI:'1',LEAV:'2',REF:'=native1',OWNER:'/L/B1',ABORE:'100mm',LBORE:'100mm'}),span('PIPE','B',p(200,0),p(300,0)),support('Attachment',p(200,0),{RAW_TYPE:'ATTA',SPRE:'/SPEC/ATTA-100',MTOC:'OFF',SPKBRK:'false',REF:'=atta1'})]}];
  const m=stage(tree),b=buildJsonViewerUxml(m,'',{previewRepair:true});assert.equal(b.repairPlan.overlaps[0].blocked,'Support or fitting on overlapping endpoints requires review.');assert.equal(b.repairPlan.protectedOverlaps.length,1);
  const r=buildJsonViewerUxml(m,'',{repairSelection:[b.repairPlan.protectedOverlaps[0].id]});assert.deepEqual(r.graph.anchors,b.graph.anchors);assert.deepEqual(r.graph.supports,b.graph.supports);assert.equal(r.audit.summary.duplicateEndpointGroups,0);assert.equal(r.summary.appliedSupports,0);
  assert.equal(r.graph.header.topologyRepair.actions[0].disposition,'USER_APPROVED_PROTECTED_ATTACHMENT_PIPE_SUPPRESSION');
  tree[0].children[4].attributes.NODETYPE='14';
  assert.equal(buildJsonViewerUxml(stage(tree),'',{previewRepair:true}).repairPlan.protectedOverlaps.length,0);
});
test('actual fixture: protected overlaps + 39 location groups preserve existing support rows and geometry, recover 49 source rows',{skip:!importUxml},()=>{
  const m=buildStageModelFromAttManagedHierarchy(JSON.parse(fs.readFileSync(new URL('../data/tmp-verify-managed-stage.json',import.meta.url),'utf8'))),before=buildJsonViewerUxml(m,'',{previewRepair:true}),p=before.repairPlan;
  assert.equal(p.protectedOverlaps.length,3);assert.equal(p.supportReferences.length,21);
  const locations=p.supportLocations.filter(r=>!r.blocked);assert.equal(locations.length,39);assert.equal(locations.reduce((n,r)=>n+r.sourceRows.length,0),49);
  assert.equal(p.supportLocations.filter(r=>r.blocked).length,8);assert.equal(p.gapJoins.filter(r=>!r.blocked).length,0);
  const selected=[...p.exactJoins,...p.overlaps,...p.protectedOverlaps,...locations].filter(r=>!r.blocked).map(r=>r.id);
  const r=buildJsonViewerUxml(m,'',{repairSelection:selected}),g=r.graph,d=importUxml(r.text);
  assert.equal(selected.length,138);assert.equal(g.anchors.length,4087);assert.equal(g.segments.length,3897);assert.equal(g.supports.length,700);
  assert.equal(r.audit.summary.connectedGroups,190);assert.equal(r.audit.summary.duplicateEndpointGroups,0);assert.equal(r.audit.summary.orphanAnchors,0);
  assert.equal(r.audit.summary.unattachedSupportRows,29);assert.equal(r.audit.summary.omittedSourceItems,131);assert.equal(r.summary.appliedSupports,0);
  assert.deepEqual(g.supports.slice(0,661),before.graph.supports);assert.deepEqual(g.segments.filter(s=>s.meta.arc).map(s=>s.meta.arc),before.graph.segments.filter(s=>s.meta.arc).map(s=>s.meta.arc));
  const orig=allPoints(before.graph);for(const a of g.anchors.filter(a=>orig.has(a.id)))assert.deepEqual(a.point,orig.get(a.id));
  assert.equal(d.nodes.filter(n=>n.meta.recoveredSupportLocation&&n.restraint==='FREE').length,39);
  assert.equal(g.header.topologyRepair.referenceMarkers.length,21);assert.equal(g.header.topologyRepair.actions.filter(x=>x.disposition==='USER_APPROVED_SUPPORT_LOCATION_ONLY').length,39);
  // Geometric conservation: every split host retains original length and all physical section inputs.
  const gm=allPoints(g),source=allPoints(before.graph);
  for(const id of new Set(g.segments.filter(s=>s.meta.splitAtRecoveredSourceSupport).map(s=>s.meta.originalSupportRecoverySegmentId))){
    const old=before.graph.segments.find(s=>s.id===id),parts=g.segments.filter(s=>s.meta.originalSupportRecoverySegmentId===id);
    const len=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
    assert.ok(Math.abs(parts.reduce((n,s)=>n+len(gm.get(s.startAnchorId),gm.get(s.endAnchorId)),0)-len(source.get(old.startAnchorId),source.get(old.endAnchorId)))<1e-6);
    assert.ok(parts.every(s=>s.diameter===old.diameter&&s.thickness===old.thickness&&s.material===old.material));
    assert.ok(parts.every(s=>len(gm.get(s.startAnchorId),gm.get(s.endAnchorId))>=1));
  }
  assert.equal(r.audit.summary.status,'REVIEW_REQUIRED');
  console.log('actual source support recovery',JSON.stringify({nodes:d.nodes.length,segments:d.segments.length,supports:g.supports.length,recoveredRows:49,locations:39,groups:r.audit.summary.connectedGroups,overlaps:r.audit.summary.duplicateEndpointGroups,unhosted:r.audit.summary.unattachedSupportRows}));
});
test('support recovery refuses simultaneous translation of its host and never silently applies stale station',()=>{
  const tree=[{type:'BRANCH',name:'/L/B1',children:[span('PIPE','P1',p(0,0),p(100,0)),span('PIPE','P2',p(100.5,0),p(200,0)),support('R',p(150,0.2))]}];
  const m=stage(tree),preview=buildJsonViewerUxml(m,'',{previewRepair:true,toleranceMm:1});
  const gap=preview.repairPlan.gapJoins.find(x=>!x.blocked),loc=preview.repairPlan.supportLocations.find(x=>!x.blocked);
  assert.ok(gap&&loc);assert.throws(()=>buildJsonViewerUxml(m,'',{toleranceMm:1,repairSelection:[gap.id,loc.id]}),/Support host geometry changed/);
});

const junctionTree=(arrival='1',leave='2')=>{
  const main=arrival==='3'?p(100,100):p(0,0),branch=arrival==='3'?p(0,0):p(100,100);
  return [{type:'BRANCH',name:'/TEE-HOST/B1',children:[span('TEE','T',main,p(200,0),{POS:p(100,0),REF:'=TEE1',ARRI:arrival,LEAV:leave})]},
    {type:'BRANCH',name:'/TEE-REF/B1',attributes:{HPOS:branch,HREF:'=TEE1'},children:[span('PIPE','T-OUT',branch,arrival==='3'?p(-100,0):p(100,200))]},
    {type:'BRANCH',name:'/OLET-HOST/B1',children:[span('PIPE','L',p(500,0),p(600,0)),span('OLET','O',p(600,0),p(600,0),{POS:p(600,0),REF:'=OLET1'}),span('PIPE','R',p(600,0),p(700,0))]},
    {type:'BRANCH',name:'/OLET-REF/B1',attributes:{HPOS:p(600,100),HREF:'=OLET1'},children:[span('PIPE','O-OUT',p(600,100),p(600,200))]}];
};
test('explicit missing tee port and zero-route OLET are separately selectable; original points and source remain exact',()=>{
  for(const arrival of ['1','3']){
    const m=stage(junctionTree(arrival)),source=JSON.stringify(m),b=buildJsonViewerUxml(m,'',{previewRepair:true}),{teePorts,oletJunctions}=b.repairPlan;
    assert.equal(teePorts.length,1);assert.equal(oletJunctions.length,1);
    const t=teePorts[0],o=oletJunctions[0];assert.equal(t.blocked,null);assert.equal(o.blocked,null);
    assert.equal(t.role,arrival==='3'?'run':'branch');assert.equal(t.sourcePort,arrival==='3'?'1':'3');
    assert.equal(buildJsonViewerUxml(m).text,b.text);
    const tee=buildJsonViewerUxml(m,'',{repairSelection:[t.id]});assert.equal(tee.audit.summary.connectedGroups,3);
    const r=buildJsonViewerUxml(m,'',{repairSelection:[t.id,o.id]}),g=r.graph;
    assert.equal(r.audit.summary.connectedGroups,2);assert.equal(r.audit.summary.omittedSourceItems,0);
    assert.deepEqual(allPoints(g),allPoints(b.graph));assert.equal(JSON.stringify(m),source);
    assert.equal(g.header.engineeringQualified,false);assert.equal(g.header.topologyRepair.actions.length,2);
    const added=g.header.topologyRepair.actions.map(x=>g.segments.find(s=>s.id===x.addedSegmentId));
    assert.deepEqual(added.map(s=>s.type),['TEE','OLET']);assert.ok(added.every(s=>s.diameter===null&&s.thickness===null&&s.material===null&&s.meta.sectionUnavailable&&s.meta.geometryReviewRequired));
    assert.deepEqual(g.segments.filter(s=>s.type==='TEE').map(s=>s.meta.teePortRole).sort(),['BP','EP1','EP2']);
    for(const s of b.graph.segments){const n=g.segments.find(x=>x.id===s.id);assert.deepEqual([n.startAnchorId,n.endAnchorId,n.diameter,n.thickness,n.material],[s.startAnchorId,s.endAnchorId,s.diameter,s.thickness,s.material]);}
    assert.equal(g.diagnostics.filter(d=>d.originalDiagnostic).length,2);
    if(importUxml){const d=importUxml(r.text);assert.equal(d.nodes.length,g.anchors.length);assert.equal(d.segments.length,g.segments.length);for(const s of added){const x=d.segments.find(x=>x.id===s.id);assert.equal(x.diameter,null);assert.equal(x.thickness,null);assert.equal(x.type,s.type);}}
  }
});
test('junction candidates reject mismatched port identities, protected and misaligned endpoints, explicit BPOS and ambiguous references',()=>{
  const plans=tree=>buildJsonViewerUxml(stage(tree),'',{previewRepair:true}).repairPlan;
  let f=junctionTree();f[0].children[0].attributes.ARRI='3';assert.ok(plans(f).teePorts[0].blocked);
  f=junctionTree();f[1].children.push(support('protected',p(100,100),{SUPPORT_KIND:'ANCHOR'}));assert.ok(plans(f).teePorts[0].blocked);
  f=junctionTree();f[3].children[0].attributes.LPOS=p(620,200);assert.ok(plans(f).oletJunctions[0].blocked);
  f=junctionTree();f[0].children[0].attributes.BPOS=p(100,100);assert.equal(plans(f).teePorts.length,0);
  f=junctionTree();f.push({...structuredClone(f[1]),name:'/DUP/B1'});assert.ok(plans(f).teePorts[0].blocked);
  f=junctionTree();f[2].children.push(support('protected',p(600,0),{SUPPORT_KIND:'ANCHOR'}));assert.ok(plans(f).oletJunctions[0].blocked);
  const m=stage(f),b=buildJsonViewerUxml(m,'',{previewRepair:true});assert.throws(()=>buildJsonViewerUxml(m,'',{repairSelection:[b.repairPlan.oletJunctions[0].id]}),/unavailable/);
});
test('real 276-branch source-referenced junction repair: 148 tee ports then 47 OLET; exact import and no geometry alteration',{skip:!importUxml},()=>{
  const m=stage(JSON.parse(fs.readFileSync(new URL('../data/tmp-verify-managed-stage.json',import.meta.url),'utf8'))),b=buildJsonViewerUxml(m,'',{previewRepair:true}),p=b.repairPlan;
  const ids=keys=>keys.flatMap(k=>p[k].filter(r=>!r.blocked).map(r=>r.id)),baseIds=ids(['exactJoins','overlaps','protectedOverlaps','supportLocations']),teeIds=ids(['teePorts']),oletIds=ids(['oletJunctions']);
  assert.equal(teeIds.length,148);assert.equal(oletIds.length,47);assert.equal(p.teePorts.filter(r=>!r.blocked&&r.role==='run').length,8);assert.equal(p.oletJunctions.filter(r=>r.blocked).length,18);
  const base=buildJsonViewerUxml(m,'',{repairSelection:baseIds}),tee=buildJsonViewerUxml(m,'',{repairSelection:[...baseIds,...teeIds]});
  assert.equal(base.audit.summary.connectedGroups,190);assert.equal(tee.audit.summary.connectedGroups,65);assert.equal(tee.audit.sourceBranchEvidence.counts.TARGET_ENDPOINT_NOT_COINCIDENT,4);
  const r=buildJsonViewerUxml(m,'',{repairSelection:[...baseIds,...teeIds,...oletIds],reviewTopology:true}),g=r.graph,d=importUxml(r.text);
  assert.equal(r.audit.summary.connectedGroups,33);assert.equal(r.summary.omitted,84);assert.equal(r.audit.summary.duplicateEndpointGroups,0);assert.equal(r.audit.summary.orphanAnchors,0);assert.equal(r.summary.appliedSupports,0);
  assert.deepEqual(allPoints(g),allPoints(base.graph));assert.deepEqual(g.supports,base.graph.supports);assert.equal(d.nodes.length,4087);assert.equal(d.segments.length,4092);
  assert.equal(r.graph.header.topologyRepair.actions.length,333);assert.equal(g.diagnostics.filter(x=>x.code==='SOURCE_REFERENCED_TEE_PORT_RECOVERED_REVIEW_REQUIRED').length,148);assert.equal(g.diagnostics.filter(x=>x.code==='SOURCE_REFERENCED_OLET_PORT_RECOVERED_REVIEW_REQUIRED').length,47);
  const byId=new Map(g.segments.map(s=>[s.id,s])),imported=new Map(d.segments.map(s=>[s.id,s]));
  for(const s of base.graph.segments){const n=byId.get(s.id);assert.deepEqual([n.type,n.startAnchorId,n.endAnchorId,n.diameter,n.thickness,n.material,n.meta.arc],[s.type,s.startAnchorId,s.endAnchorId,s.diameter,s.thickness,s.material,s.meta.arc]);}
  for(const r of g.header.topologyRepair.actions.filter(x=>['tee-port','olet-junction'].includes(x.kind))){const s=byId.get(r.addedSegmentId),i=imported.get(s.id);assert.equal(s.diameter,null);assert.equal(i.diameter,null);assert.equal(i.thickness,null);assert.equal(i.meta.sourceJunctionTopologyOnly,true);assert.equal(i.type,r.kind==='tee-port'?'TEE':'OLET');}
  const review=r.groupReview;assert.equal(review.summary.groups,33);assert.deepEqual(review.summary.classes,{UNRESOLVED_IN_MODEL_CONNECTION:21,SOURCE_BOUNDARY_SUPPORTED:12});
  assert.equal(review.summary.blockedJunctions,19);assert.equal(review.summary.eligibleUnappliedJunctions,0);
  assert.deepEqual(review.summary.markerKinds,{INSTRUMENT_ONLY_BRANCH_MARKER:5,BLIND_FLANGE_TERMINAL_MARKER:12,INSTRUMENT_TERMINAL_MARKER:29,ALREADY_SHARED_SET_ON_TEE_MARKER:2,ZERO_ROUTE_BEND_MARKER:18});
  assert.equal(review.omittedReview.length,84);assert.equal(review.omittedReview.filter(x=>x.evidence==='UNRESOLVED_JUNCTION').length,18);assert.equal(review.omittedReview.filter(x=>x.evidence==='OMITTED_SOURCE_ITEM_UNVERIFIED').length,0);
  assert.equal(review.groups.flatMap(g=>g.segmentIds).length,4092);assert.equal(review.groups.flatMap(g=>g.anchorIds).length,4087);
  assert.equal(review.groups.filter(g=>g.classification==='SOURCE_BOUNDARY_SUPPORTED').every(g=>g.unexplainedFreeEndpointIds.length===0&&g.blockingIssueIds.length===0),true);
  assert.equal(review.issues.filter(i=>i.status==='TARGET_ENDPOINT_NOT_COINCIDENT').length,4);
  assert.ok(review.issues.filter(i=>i.status==='TARGET_ENDPOINT_NOT_COINCIDENT').every(i=>i.reciprocalRecord&&i.reciprocalPointMm&&i.groupIds.length===2));
  assert.equal(review.issues.filter(i=>i.kind==='SAME_LINE_NEAR_GAP').length,4);
  assert.ok(review.junctions.every(j=>j.blocked&&j.groupIds.length>0));
  assert.equal(review.engineeringQualified,false);
  // The existing 333-action export is unchanged; the separate action requires
  // additional selection, preserves support records, and creates no section.
  const protectedIds=ids(['supportPreservingOlets']);
  assert.equal(protectedIds.length,10);assert.equal(review.summary.supportPreservingAlternatives,10);
  assert.ok(p.supportPreservingOlets.every(x=>x.supportEvidence.length===1&&x.supportEvidence[0].supportRecord.restraint==='FREE'));
  const all=buildJsonViewerUxml(m,'',{repairSelection:[...baseIds,...teeIds,...oletIds,...protectedIds],reviewTopology:true}),ag=all.graph,ad=importUxml(all.text);
  assert.equal(all.audit.summary.connectedGroups,25);assert.equal(all.groupReview.summary.blockedJunctions,9);assert.equal(all.summary.omitted,74);assert.equal(all.audit.summary.nearUnjoinedEndpointPairs,4);
  assert.equal(all.groupReview.summary.supportPreservingAlternatives,0);assert.deepEqual(allPoints(ag),allPoints(g));assert.deepEqual(ag.supports,g.supports);assert.equal(all.summary.appliedSupports,0);
  assert.equal(ad.nodes.length,4087);assert.equal(ad.segments.length,4102);
  const ap=new Map(ag.anchors.map(a=>[a.id,a])),dp=new Map(ad.nodes.map(a=>[a.id,a]));
  const added=ag.header.topologyRepair.actions.filter(x=>x.kind==='support-preserving-olet');assert.equal(added.length,10);
  for(const action of added){for(const e of action.supportEvidence){assert.deepEqual(ap.get(e.anchorId).meta.sourceSupportRows,e.sourceRows);assert.equal(ap.get(e.anchorId).restraint,'FREE');assert.equal(dp.get(e.anchorId).restraint,'FREE');}
    const s=ag.segments.find(s=>s.id===action.addedSegmentId),imp=ad.segments.find(s=>s.id===s?.id);assert.equal(s.meta.sourceSupportPreservingJunction,true);assert.equal(s.diameter,null);assert.equal(imp.diameter,null);assert.equal(imp.thickness,null);}
  for(const s of g.segments){const x=ag.segments.find(t=>t.id===s.id);assert.deepEqual(x,s);}
  console.log('support-preserving actual repair',JSON.stringify({added:10,groups:[33,25],nodes:ad.nodes.length,segments:ad.segments.length,supports:ag.supports.length,blocked:all.groupReview.summary.blockedJunctions}));
  console.log('actual source group classification',JSON.stringify(review.summary));
  console.log('actual junction repair',JSON.stringify({tee:148,olet:47,groups:[190,65,33],nodes:d.nodes.length,segments:d.segments.length,supports:g.supports.length,omitted:r.summary.omitted,references:r.audit.sourceBranchEvidence.counts,arcs:g.segments.filter(s=>s.meta.arc).length}));
});


test('read-only group classification separates declared boundaries from unproven endpoints and internal references',()=>{
  const tree=[{type:'BRANCH',name:'/BOUND/B1',attributes:{HPOS:p(0,0),TPOS:p(100,0),TREF:'/OUTSIDE/B1'},children:[span('PIPE','P',p(0,0),p(100,0))]},
    {type:'BRANCH',name:'/UNKNOWN/B1',children:[span('PIPE','P2',p(200,0),p(300,0))]},
    {type:'BRANCH',name:'/BREAK/B1',attributes:{HPOS:p(400,0),TPOS:p(500,0),TREF:'/PEER/B1'},children:[span('PIPE','P3',p(400,0),p(500,0))]},
    {type:'BRANCH',name:'/PEER/B1',attributes:{HPOS:p(600,0),TPOS:p(700,0),HREF:'/BREAK/B1'},children:[span('PIPE','P4',p(600,0),p(700,0))]}];
  const m=stage(tree),source=JSON.stringify(m),before=buildJsonViewerUxml(m),r=buildJsonViewerUxml(m,'',{reviewTopology:true});
  assert.equal(before.text,r.text);assert.equal(JSON.stringify(m),source);assert.deepEqual(before.graph,r.graph);assert.equal(r.groupReview.engineeringQualified,false);
  assert.deepEqual(r.groupReview.summary.classes,{SOURCE_BOUNDARY_SUPPORTED:1,BOUNDARY_EVIDENCE_INCOMPLETE:1,UNRESOLVED_IN_MODEL_CONNECTION:2});
  const g=r.groupReview.groups.find(g=>g.branchNames.includes('/BOUND/B1'));assert.equal(g.boundaries.length,2);
  const issues=r.groupReview.issues.filter(i=>i.kind==='IN_MODEL_REFERENCE');assert.equal(issues.length,2);assert.ok(issues.every(i=>i.groupIds.length===2&&i.reciprocalPointMm));
});
test('strict marker-only instrument branch and shared SET ON tee are source evidence, not added mechanical or pipe geometry',()=>{
  const tree=[{type:'BRANCH',name:'/HOST/B1',attributes:{HPOS:p(0,0),TPOS:p(100,0),TREF:'/INST/B1'},children:[span('PIPE','HOST',p(0,0),p(100,0))]},
    {type:'BRANCH',name:'/INST/B1',attributes:{HPOS:p(100,0),TPOS:p(100,0),HREF:'/HOST/B1'},children:[span('INST','GAUGE',p(100,0),p(100,0),{POS:p(100,0),RAW_TYPE:'INST',DTXR:'PRESSURE GAUGE RF900#'})]}];
  const review=f=>buildJsonViewerUxml(stage(f),'',{reviewTopology:true}),r=review(tree);
  assert.equal(r.graph.segments.length,1);assert.equal(r.groupReview.summary.markerKinds.INSTRUMENT_ONLY_BRANCH_MARKER,1);
  assert.equal(r.groupReview.groups[0].classification,'SOURCE_BOUNDARY_SUPPORTED');assert.equal(r.summary.omitted,1);assert.equal(r.summary.appliedSupports,0);
  tree[1].children[0].attributes.DTXR='UNKNOWN';const bad=review(tree);assert.equal(bad.groupReview.summary.markerKinds.INSTRUMENT_ONLY_BRANCH_MARKER,undefined);assert.equal(bad.groupReview.groups[0].classification,'UNRESOLVED_IN_MODEL_CONNECTION');
});
test('blocked junction review attributes both referring and source-owner groups, never reapplies candidate',()=>{
  const f=junctionTree();f[3].children[0].attributes.LPOS=p(620,200);const m=stage(f),b=buildJsonViewerUxml(m,'',{previewRepair:true});
  const selected=[b.repairPlan.teePorts[0].id],r=buildJsonViewerUxml(m,'',{repairSelection:selected,reviewTopology:true}),j=r.groupReview.junctions.find(j=>j.kind==='olet-junction');
  assert.equal(r.groupReview.summary.blockedJunctions,1);assert.ok(j.blocked);assert.equal(j.groupIds.length,2);assert.ok(j.centerMm&&j.terminalMm);
  assert.equal(r.graph.header.topologyRepair.actions.length,1);assert.equal(r.graph.segments.filter(s=>s.type==='OLET').length,0);
  assert.equal(r.groupReview.groups.filter(g=>g.classification==='UNRESOLVED_IN_MODEL_CONNECTION').length,2);
});

test('support-preserving OLET remains a distinct opt-in and refuses mismatched source evidence',()=>{
  const create=()=>{const f=junctionTree();const o=f[2].children[1];Object.assign(o.attributes,{CREF:'/OLET-REF/B1',OWNER:'/OLET-HOST/B1',ABORE:'150mm',LBORE:'150mm'});
    for(const x of [f[2].children[0],f[2].children[2]])Object.assign(x.attributes,{ABORE:'150mm',LBORE:'150mm'});
    Object.assign(f[3].attributes,{HBOR:'50mm'});Object.assign(f[3].children[0].attributes,{ABORE:'50mm',LBORE:'50mm'});
    f[3].children.push(support('source attachment',p(600,100),{TYPE:'ATTA',REF:'=ATTA1',OWNER:'/OLET-REF/B1',APOS:p(600,100),LPOS:p(600,100)}));return f;};
  const plan=f=>buildJsonViewerUxml(stage(f),'',{previewRepair:true}).repairPlan;
  const f=create(),p0=plan(f);assert.ok(p0.oletJunctions[0].blocked);assert.equal(p0.supportPreservingOlets.length,1);
  const m=stage(f),id=p0.supportPreservingOlets[0].id,b=buildJsonViewerUxml(m),r=buildJsonViewerUxml(m,'',{repairSelection:[id]});
  assert.deepEqual(r.graph.supports,b.graph.supports);assert.deepEqual(allPoints(r.graph),allPoints(b.graph));assert.equal(r.summary.appliedSupports,0);assert.equal(r.audit.summary.connectedGroups,b.audit.summary.connectedGroups-1);
  const changes=[x=>x[2].children[1].attributes.CREF='/WRONG',x=>x[3].attributes.HBOR='150mm',x=>x[3].children[1].attributes.OWNER='/WRONG',x=>x[3].children[1].attributes.LPOS=p(600,101),x=>x[3].children[1].attributes.SUPPORT_KIND='ANCHOR',x=>x[3].children[0].attributes.LPOS=p(640,200)];
  for(const change of changes){const x=create();change(x);assert.equal(plan(x).supportPreservingOlets.length,0);}
});

test('7 mm topology scan and default: exact inclusive boundary, no automatic move or widened support protection',()=>{
  const tree=gap=>[{type:'BRANCH',name:'/G/B1',children:[span('PIPE','P1',p(0,0),p(100,0)),span('PIPE','P2',p(100+gap,0),p(200,0))]}];
  for(const dist of [5.5,7]){
    const m=stage(tree(dist)),source=JSON.stringify(m),base=buildJsonViewerUxml(m),r=buildJsonViewerUxml(m,'',{previewRepair:true}),row=r.repairPlan.gapJoins[0];
    assert.equal(r.graph.header.connectivity.nearToleranceMm,7);assert.equal(r.repairPlan.toleranceMm,7);assert.equal(r.repairPlan.supportToleranceMm,0.5);
    assert.equal(row.gapMm,dist);assert.equal(row.blocked,null);assert.equal(r.audit.summary.connectedGroups,2);assert.equal(base.text,r.text);
    assert.ok(buildJsonViewerUxml(m,'',{previewRepair:true,toleranceMm:5}).repairPlan.gapJoins[0].blocked);
    const applied=buildJsonViewerUxml(m,'',{repairSelection:[row.id]});assert.equal(applied.audit.summary.connectedGroups,1);
    assert.equal(applied.graph.header.topologyRepair.toleranceMm,7);assert.equal(applied.graph.header.topologyRepair.actions[0].gapMm,dist);assert.equal(JSON.stringify(m),source);
    assert.throws(()=>buildJsonViewerUxml(m,'',{previewRepair:true,toleranceMm:7.001}),/0–7/);
  }
  const outside=buildJsonViewerUxml(stage(tree(7.001)),'',{previewRepair:true});assert.equal(outside.repairPlan.gapJoins.length,0);
  const protectedTree=tree(6);protectedTree[0].children.push(support('ANCHOR',p(106,0),{SUPPORT_KIND:'ANCHOR'}));assert.match(buildJsonViewerUxml(stage(protectedTree),'',{previewRepair:true}).repairPlan.gapJoins[0].blocked,/Protected/);
  const lateral=tree(6);lateral[0].children[1]=span('PIPE','P2',p(100,6),p(200,6));assert.ok(buildJsonViewerUxml(stage(lateral),'',{previewRepair:true}).repairPlan.gapJoins[0].blocked);
  const fitting=tree(6);fitting[0].children[1]=span('GASK','G',p(106,0),p(200,0));assert.ok(buildJsonViewerUxml(stage(fitting),'',{previewRepair:true}).repairPlan.gapJoins[0].blocked);
});
