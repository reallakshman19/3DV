import { numeric, upper, text, pointOnStraight } from './JsonViewerUxmlGeometry.js';
import { supportFromAttributes } from '../parser/RvmAttributeText.js';

const KINDS=Object.freeze(['REST','GUIDE','LINESTOP','ANCHOR','SPRING']),SAME_KIND=Object.freeze({STOP:'LINESTOP','LINE STOP':'LINESTOP',LIMIT:'LINESTOP','LIMIT STOP':'LINESTOP'});
// The kind and gap of a support as its source states them: the field for the kind first, else the type words and the
// description. When the two disagree the field is kept, and wordsKind says what the words mean.
export function statedSupport(attrs) {
  const field=text(attrs.SUPPORT_KIND||attrs.SUPPORT_TYPE),fieldKind=SAME_KIND[upper(field)]||upper(field),words=supportFromAttributes(attrs),known=KINDS.includes(fieldKind),wordsKnown=KINDS.includes(words.kind);
  return {kind:known?fieldKind:wordsKnown?words.kind:field||words.kind,gapMm:numeric(attrs.SUPPORT_GAP_MM)??words.gapMm??numeric(attrs.CMPSUPGAP??attrs.GAP),...(known&&wordsKnown&&fieldKind!==words.kind?{wordsKind:words.kind}:{})};
}
const WORDS_DIFFER='The field for the support type and its description name different types. The field is used.';
export function supportRow(node,attrs,diag) {
  const {wordsKind,...stated}=statedSupport(attrs);
  if(wordsKind)diag('SUPPORT_KIND_WORDS_DIFFER',`${WORDS_DIFFER} Field: ${stated.kind}. Description: ${wordsKind}.`);
  return {sourceNodeId:node.id,name:node.name??'',sourceRef:attrs.REF??'',kind:stated.kind,direction:text(attrs.SUPPORT_DIRECTION),gapMm:stated.gapMm,...(wordsKind?{wordsKind}:{})};
}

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
  // Looked up by place and by line: comparing every support with every node and pipe takes most of the time on a large model.
  const placeKey=(point)=>point.map(v=>v===0?0:v).join(),nodesAt=new Map(),pipesOf=new Map(),addTo=(map,key,item)=>{if(map.has(key))map.get(key).push(item);else map.set(key,[item]);};
  for(const n of nodes)addTo(nodesAt,placeKey(n.point),n);
  for(const s of segments)if(s.type==='PIPE')addTo(pipesOf,s.meta.lineKey,s);
  for(const rec of records){
    if(!rec.pos){diag(rec,'SUPPORT_COORDINATE_MISSING','No explicit support point; not applied.');continue;}
    const matchingNodes=(nodesAt.get(placeKey(rec.pos))||[]).filter(n=>n.meta.lineKeys.includes(rec.lineKey));
    let node=matchingNodes.length===1?matchingNodes[0]:null;
    if(!node&&!matchingNodes.length){
      // Only split an unambiguous real PIPE interior at its given point.
      const matches=(pipesOf.get(rec.lineKey)||[]).filter(s=>pointOnStraight(rec.pos,s.a.point,s.b.point)!==null);
      if(matches.length===1){
        const s=matches[0],known=nodes.length;node=ensureNode(rec.pos,rec);if(nodes.length>known)addTo(nodesAt,placeKey(node.point),node);
        const copy={...s,b:s.b,meta:{...s.meta,splitAtSourceSupport:true}};
        s.b=node;s.meta={...s.meta,splitAtSourceSupport:true};copy.a=node;segments.push(copy);addTo(pipesOf,rec.lineKey,copy);
      }
    }
    if(!node){diag(rec,'SUPPORT_HOST_UNRESOLVED','No unique exact line endpoint or straight host; support not applied.');continue;}
    const rows=supportByNode.get(node.id)||[];rows.push(rec);supportByNode.set(node.id,rows);
  }
  const supports=[],byId=new Map(nodes.map(n=>[n.id,n]));
  for(const [id,rows] of supportByNode){
    const node=byId.get(id);
    node.meta.sourceSupportRows=rows.map(r=>supportRow(r.node,r.attributes,(code,message)=>diag(r,code,message)));
    const applied=rows.length===1&&rows[0].restraintsAllowed?explicitRestraint(rows[0].attributes):null;
    node.restraint=applied?.restraint||'FREE';
    if(applied) node.meta.isoSupport={preset:applied.preset,tag:applied.restraint,supportLabel:text(rows[0].attributes.SUPPORT_TAG||rows[0].node.name),...(applied.tangentAxis?{tangentAxis:applied.tangentAxis}:{})};
    else {node.meta.supportReviewRequired=true;for(const rec of rows)diag(rec,'SUPPORT_REVIEW_REQUIRED','Support location retained; restraint/gap/combined mechanics require review and are not applied.');}
    supports.push({id:'SUP:'+id,componentId:'PLANT_SUP:'+id,supportAnchorId:id,supportKind:applied?.preset||'UNREVIEWED',restraint:node.restraint,meta:{nodeId:id,...(node.meta.isoSupport?{isoSupport:node.meta.isoSupport}:{})}});
  }
  return supports;
}
