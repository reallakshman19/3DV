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
  assert.deepEqual({...r.summary,connectivity:undefined},{nodes:4095,segments:3912,supports:661,appliedSupports:0,sourceWarnings:4798,warnings:5293,omitted:131,connectivity:undefined});
  assert.deepEqual(r.summary.connectivity,{connectedGroups:236,orphanAnchors:0,freeEndpoints:453,uniqueNeighbourTerminalNodes:474,parallelMaskedTerminals:21,declaredOrExternalFreeEndpoints:142,otherFreeEndpoints:311,singleSegmentGroups:9,sourceBranches:276,exportedPipelines:271,emptySourceBranches:5,declaredLines:120,splitLines:49,splitPipelines:2,duplicateEndpointGroups:53,duplicateExtraSegments:53,nearUnjoinedEndpointPairs:50,sameLineNearUnjoinedPairs:4,exactCrossLineUnjoinedPairs:46,explicitExactUnjoinedReferences:92,explicitExactUnjoinedPairs:46,reciprocalExactUnjoinedPairs:46,explicitInteriorReferenceCandidates:0,unattachedSupportRows:78,omittedSourceItems:131,status:'REVIEW_REQUIRED'});
  assert.equal(r.audit.duplicateEndpointGroups.filter(g=>g.sourceMembers.some(m=>m.autoGeneratedPipe)&&g.sourceMembers.some(m=>m.sourceType==='INST')).length,53);
  assert.equal(d.segments.filter(s=>s.meta.arc).length,368);
  assert.ok(d.segments.every(s=>s.startNodeId!==s.endNodeId));assert.ok(d.nodes.every(n=>[n.x,n.y,n.z].every(Number.isFinite)));
  console.log('real managed-stage compatibility',JSON.stringify({...r.summary,branches:entries.length,arcs:d.segments.filter(s=>s.meta.arc).length}));
});
