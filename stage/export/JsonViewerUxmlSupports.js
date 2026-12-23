import { numeric, upper, text, pointOnStraight } from './JsonViewerUxmlGeometry.js';

// The source support location is kept even when restraint mechanics cannot
// be justified. Never infer zero gaps, spring stiffness or friction.
function explicitRestraint(attrs) {
  const kind=upper(attrs.SUPPORT_KIND||attrs.SUPPORT_TYPE||attrs.RESTRAINT);
  const basis=upper(attrs.SUPPORT_KIND_SOURCE);
  if (!kind || /DEFAULT|COSINE|INFERRED/.test(basis)) return null;
  const gap=numeric(attrs.SUPPORT_GAP_MM??attrs.GAP);
  const axis=upper(attrs.SUPPORT_DIRECTION??attrs.DIRECTION);
  if ((kind==='ANCHOR'||kind==='PIN') && (gap===null||gap===0)) return { restraint:kind,preset:kind };
  if (gap!==0) return null;
  if (kind==='VERTICAL'&&['Z','+Z','Z+'].includes(axis)) return {restraint:'VERTICAL',preset:kind};
  // Only explicit pipe tangent, not the nearest visual primitive or guessed
  // lateral direction, is suitable for target GUIDE_X / STOP_X conventions.
  const tangent=upper(attrs.PIPE_AXIS??attrs.ROUTE_AXIS).replace(/^\+|^-|\+$|-$/g,'');
  if (['X','Y','Z'].includes(tangent)&&['GUIDE','LINESTOP','STOP'].includes(kind)&&
      (axis==='PIPE_NORMAL'&&kind==='GUIDE'||axis.startsWith('PIPE_AXIS_')&&kind!=='GUIDE')) {
    const preset=kind==='GUIDE'?'GUIDE':'STOP'; return {restraint:preset+'_'+tangent,preset,tangentAxis:tangent};
  }
  return null;
}
export function associateSourceSupports(records,nodes,segments,ensureNode,diag) {
  const supportByNode=new Map();
  for(const rec of records){
    if(!rec.pos){diag(rec,'SUPPORT_COORDINATE_MISSING','No explicit support point; not applied.');continue;}
    const matchingNodes=nodes.filter(n=>n.meta.lineKeys.includes(rec.lineKey)&&n.point.every((v,i)=>v===rec.pos[i]));
    let node=matchingNodes.length===1?matchingNodes[0]:null;
    if(!node&&!matchingNodes.length){
      // Only split an unambiguous real PIPE interior at its given point.
      const matches=segments.filter(s=>s.type==='PIPE'&&s.meta.lineKey===rec.lineKey&&pointOnStraight(rec.pos,s.a.point,s.b.point)!==null);
      if(matches.length===1){
        const s=matches[0];node=ensureNode(rec.pos,rec);
        const copy={...s,b:s.b,meta:{...s.meta,splitAtSourceSupport:true}};
        s.b=node;s.meta={...s.meta,splitAtSourceSupport:true};copy.a=node;segments.push(copy);
      }
    }
    if(!node){diag(rec,'SUPPORT_HOST_UNRESOLVED','No unique exact line endpoint or straight host; support not applied.');continue;}
    const rows=supportByNode.get(node.id)||[];rows.push(rec);supportByNode.set(node.id,rows);
  }
  const supports=[];
  for(const [id,rows] of supportByNode){
    const node=nodes.find(n=>n.id===id);
    node.meta.sourceSupportRows=rows.map(r=>({sourceNodeId:r.node.id,name:r.node.name??'',sourceRef:r.attributes.REF??'',kind:text(r.attributes.SUPPORT_KIND||r.attributes.SUPPORT_TYPE),direction:text(r.attributes.SUPPORT_DIRECTION),gapMm:numeric(r.attributes.SUPPORT_GAP_MM??r.attributes.CMPSUPGAP??r.attributes.GAP)}));
    const applied=rows.length===1&&rows[0].restraintsAllowed?explicitRestraint(rows[0].attributes):null;
    node.restraint=applied?.restraint||'FREE';
    if(applied) node.meta.isoSupport={preset:applied.preset,tag:applied.restraint,supportLabel:text(rows[0].attributes.SUPPORT_TAG||rows[0].node.name),...(applied.tangentAxis?{tangentAxis:applied.tangentAxis}:{})};
    else {node.meta.supportReviewRequired=true;for(const rec of rows)diag(rec,'SUPPORT_REVIEW_REQUIRED','Support location retained; restraint/gap/combined mechanics require review and are not applied.');}
    supports.push({id:'SUP:'+id,componentId:'3DV_SUP:'+id,supportAnchorId:id,supportKind:applied?.preset||'UNREVIEWED',restraint:node.restraint,meta:{nodeId:id,...(node.meta.isoSupport?{isoSupport:node.meta.isoSupport}:{})}});
  }
  return supports;
}
