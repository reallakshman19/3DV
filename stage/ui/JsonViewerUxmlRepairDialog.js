import {TOPOLOGY_CONNECTION_TOLERANCE_MM} from '../export/JsonViewerUxmlConnectivity.js';
import {showJsonViewerUxmlGroupReview} from './JsonViewerUxmlGroupReview.js';
import { buildJsonViewerUxml } from '../export/JsonViewerUxmlExport.js';
import { STATED_REPAIRS } from '../uxml/UxmlDocument.js';
import { rebuildUxml, repairSource } from './JsonViewerUxmlActions.js';
import { showToast } from '../../core/toast.js';

const element=(tag,txt='')=>{const el=document.createElement(tag);el.textContent=txt;return el;};
const button=(txt,action)=>{const b=element('button',txt);b.type='button';b.dataset.repairAction=action;return b;};
const count=(r)=>r.summary.connectivity;
const summary=(before,after)=>`Connected groups: ${before.connectedGroups} → ${after.connectedGroups}; overlaps: ${before.duplicateEndpointGroups} → ${after.duplicateEndpointGroups}; exact unjoined references: ${before.explicitExactUnjoinedPairs} → ${after.explicitExactUnjoinedPairs}; source branch splits: ${before.splitPipelines} → ${after.splitPipelines}; orphan anchors: ${after.orphanAnchors}; unhosted support rows: ${before.unattachedSupportRows} → ${after.unattachedSupportRows}; omitted source items: ${before.omittedSourceItems} → ${after.omittedSourceItems}.`;
export function currentUxmlRepair(state){return state.uxmlRepair?.model===state.model?state.uxmlRepair:null;}
export function showJsonViewerUxmlRepair(state,updateStatus){
  try{
    const model=state.model,previous=currentUxmlRepair(state),source=repairSource(state);
    if(!source)throw Error('only a staged JSON opened in this session can be repaired');
    const options={previewRepair:true,toleranceMm:previous?.toleranceMm??TOPOLOGY_CONNECTION_TOLERANCE_MM,supportToleranceMm:previous?.supportToleranceMm??0.5};
    let base=buildJsonViewerUxml(source,state.sourceFileName,options),preview=null;
    const dialog=element('dialog');dialog.className='json-viewer-uxml-repair-dialog';dialog.setAttribute('aria-label','UXML topology repair');
    const head=element('h2','UXML topology repair');
    const note=element('p','Repairs affect only the derived UXML export, never the loaded 3D JSON. Exact reference joins move no geometry. Suppressing a duplicate retains the original source member as evidence. Nonzero gaps require individual selection; unsupported fitting moves stay blocked. Support recovery records locations only (FREE/unassessed); reference markers never create extra nodes. Tee and OLET junction candidates use exact source references, not proximity: added legs have unknown engineering section and require review. A separate support-preserving OLET action retains exact FREE attachment records and never activates restraints.');
    const tol=element('input');tol.type='number';tol.min='0';tol.max=String(TOPOLOGY_CONNECTION_TOLERANCE_MM);tol.step='any';tol.value=String(options.toleranceMm);tol.dataset.repairTolerance='';
    const label=element('label','Connection tolerance (mm) ');label.append(tol);
    const supportTol=element('input');supportTol.type='number';supportTol.min='0';supportTol.max='0.5';supportTol.step='any';supportTol.value=String(options.supportToleranceMm);supportTol.dataset.supportRecoveryTolerance='';
    const supportLabel=element('label',' Support-location tolerance (mm) ');supportLabel.append(supportTol);
    const refresh=button('Refresh candidates','refresh');
    const original=element('p',summary(count(base),count(base)));original.dataset.repairOriginal='';
    const list=element('div');list.className='json-viewer-uxml-repair-list';
    const result=element('p','Review and select candidates, then preview.');result.setAttribute('role','status');result.dataset.repairResult='';
    const reviewBtn=button('Review selected topology','review-topology');
    const previewBtn=button('Preview selected repairs','preview'),apply=button('Apply repairs','apply'),reset=button('Use original UXML','reset'),cancel=button('Cancel','cancel');
    apply.disabled=true;reset.disabled=!previous;
    const footer=element('div');footer.className='json-viewer-uxml-repair-footer';footer.append(previewBtn,reviewBtn,apply,reset,cancel);
    dialog.append(head,note,label,supportLabel,refresh,original,list,result,footer);
    const selected=()=>[...list.querySelectorAll('input[data-repair-id]:checked')].map(el=>el.dataset.repairId);
    const invalidate=()=>{preview=null;apply.disabled=true;result.textContent='Selection changed. Preview required before applying.';};
    function renderPlan(initialIds){
      list.replaceChildren();
      for(const [key,title] of [['exactJoins','Exact reciprocal source connections'],['overlaps','Generated pipe / native instrument overlaps'],['protectedOverlaps','Protected FREE attachment overlap review'],['gapJoins','Nonzero gaps — manual review'],['supportLocations','Recover support locations (FREE only)'],['supportReferences','SREF reference markers — no extra nodes'],['teePorts','Source-referenced missing tee ports (topology only)'],['oletJunctions','Source-referenced OLET junctions (topology only)'],['supportPreservingOlets','Support-preserving OLET junctions — separate explicit selection']]){
        const rows=base.repairPlan[key],section=element('section'),h=element('h3',`${title} (${rows.filter(r=>!r.blocked).length} eligible / ${rows.length})`);section.append(h);
        if(key==='supportPreservingOlets')section.append(element('p','Select only after reviewing exact source CREF and HREF/TREF, radial geometry, nominal bore evidence and unchanged FREE attachments. No support, pipe or fitting coordinates move; no mechanical restraints or section are inferred.'));
        if(key==='supportLocations')section.append(element('p',rows.filter(r=>!r.blocked).reduce((n,r)=>n+r.sourceRows.length,0)+' eligible source rows grouped into reviewed locations. No mechanical restraint applied.'));
        if(STATED_REPAIRS.includes(key))section.append(element('p','Always applied: two references in the source agree on each of these.'));
        else if(key!=='gapJoins'&&key!=='supportReferences'){
          const all=button('Select eligible','select-'+key),none=button('Clear','clear-'+key);
          all.onclick=()=>{section.querySelectorAll('input:not(:disabled)').forEach(c=>c.checked=true);invalidate();};
          none.onclick=()=>{section.querySelectorAll('input').forEach(c=>c.checked=false);invalidate();};
          section.append(all,none);
        }
        if(!rows.length)section.append(element('p','No candidates.'));
        for(const row of rows){
          const line=element('label');line.className='json-viewer-uxml-repair-row';const input=element('input');input.type='checkbox';input.dataset.repairId=row.id;const stated=STATED_REPAIRS.includes(key);input.disabled=Boolean(row.blocked)||stated;
          input.checked=!row.blocked&&(stated||Boolean(initialIds?.includes(row.id)));input.onchange=invalidate;
          let details;
          if(row.kind==='exact')details=`${row.drop} → ${row.keep}, 0 mm · ${row.records.map(r=>r.branch+' '+r.side+' → '+r.targetName).join(' | ')}`;
          else if(row.kind==='overlap'||row.kind==='protected-overlap')details=`Suppress ${row.suppress??'—'}; retain ${row.retain??'—'} · ${row.sourceMembers.map(s=>s.sourceName).join(' | ')} · ${row.inlineEvidence.description??''} · ports ${row.inlineEvidence.arrivalPort??'?'} / ${row.inlineEvidence.leavePort??'?'} · ref ${row.inlineEvidence.reference??'?'}`+(row.kind==='protected-overlap'?' · retain FREE attachment '+row.attachmentEvidence.map(e=>e.anchorId+' '+e.sourceRow.sourceRef).join(', '):'');
          else if(row.kind==='support-location'||row.kind==='support-reference')details=`${row.sourceRows.map(r=>r.name+' ['+r.sourcePointMm.join(', ')+']').join(' | ')} → ${row.hostId??'no host'} ${row.projectedPointMm?'['+row.projectedPointMm.map(v=>v.toFixed(4)).join(', ')+']':''} · ${Number.isFinite(row.distanceMm)?row.distanceMm.toPrecision(5)+' mm':'unknown offset'} · ${row.endpoint?'existing endpoint '+row.endpoint:'interior'} · ${row.kind==='support-location'?'FREE / unassessed':'reference only'}`;
          else if(row.kind==='tee-port'||row.kind==='olet-junction'||row.kind==='support-preserving-olet')details=`${row.sourceName} · ${row.reference?.branch??'no unique branch'} ${row.reference?.side??''} → ${row.reference?.reference??'?'} · ${row.centerAnchorId??'?'} → ${row.terminalAnchorId??'?'} · ${row.geometry?row.geometry.lengthMm.toFixed(3)+' mm':'unknown length'} · ${row.kind==='tee-port'?'source port '+(row.sourcePort??'?')+' ('+(row.role??'?')+')':'OLET branch'} · no inferred OD, wall, material or stiffness`+(row.kind==='support-preserving-olet'?' · retain FREE '+row.supportEvidence.map(e=>e.anchorId+' ('+e.sourceRows.map(x=>x.name).join(', ')+')').join(' | ')+' · nominal bore '+row.sourceBoreWitness.hostNominalBoreMm+' → '+row.sourceBoreWitness.branchNominalBoreMm+' mm':'');
          else details=`${row.drop} → ${row.keep} · ${row.gapMm.toPrecision(6)} mm · ${row.sourceMembers.map(s=>s.type+' '+s.name).join(' | ')}`;
          line.append(input,element('span',details+(row.blocked?' — NOT ELIGIBLE: '+row.blocked:'')));section.append(line);
        }
        list.append(section);
      }
      const c=count(base);original.textContent=`Original export: ${c.connectedGroups} connected groups · ${c.duplicateEndpointGroups} overlaps · ${c.explicitExactUnjoinedPairs} unjoined exact pairs · ${c.splitPipelines} split source branches · ${c.orphanAnchors} orphan anchors · ${c.unattachedSupportRows} unhosted support rows.`;
    }
    renderPlan(previous?.ids);
    const checkModel=()=>{if(state.model!==model)throw Error('Loaded model changed. Reopen repair preview.');};
    tol.oninput=supportTol.oninput=()=>{invalidate();previewBtn.disabled=true;reviewBtn.disabled=true;};
    refresh.onclick=()=>{try{checkModel();if(tol.value.trim()===''||supportTol.value.trim()==='')throw Error('Enter explicit tolerances.');const ids=selected();options.toleranceMm=Number(tol.value);options.supportToleranceMm=Number(supportTol.value);base=buildJsonViewerUxml(source,state.sourceFileName,options);renderPlan(ids);invalidate();previewBtn.disabled=false;reviewBtn.disabled=false;}catch(e){result.textContent=e.message;}};
    previewBtn.onclick=()=>{try{
      checkModel();const ids=selected();
      const r=buildJsonViewerUxml(source,state.sourceFileName,{...options,repairSelection:ids});
      preview={ids,receipt:r.graph.header.topologyRepair??null};
      result.textContent=summary(count(base),count(r))+` ${ids.length} selected actions. Remaining issues require engineering review.`;
      apply.disabled=ids.length===0;
    }catch(e){invalidate();result.textContent=e.message;}};
    reviewBtn.onclick=()=>{try{
      checkModel();const ids=selected(),review=buildJsonViewerUxml(source,state.sourceFileName,{...options,repairSelection:ids,reviewTopology:true});
      const alreadyApplied=previous&&JSON.stringify(review.graph.header.topologyRepair)===JSON.stringify(previous.receipt);
      showJsonViewerUxmlGroupReview(review,{basis:alreadyApplied?'Current applied derived export':ids.length?'Selected repair preview — not applied':'Original derived export'});
    }catch(e){result.textContent=e.message;}};
    apply.onclick=()=>{try{checkModel();if(!preview||JSON.stringify(selected())!==JSON.stringify(preview.ids))throw Error('Preview the current selection first.');
      rebuildUxml(state,source,{repairSelection:preview.ids,toleranceMm:options.toleranceMm,supportToleranceMm:options.supportToleranceMm});
      state.uxmlRepair={model,toleranceMm:options.toleranceMm,supportToleranceMm:options.supportToleranceMm,ids:preview.ids,receipt:preview.receipt};
      state.statusText='Applied '+preview.ids.length+' reviewed UXML export repairs. Original Stage JSON unchanged. Use UXML to download, UXML QA to review, or UXML Repair to reset.';
      showToast(state.statusText,'success',10000);dialog.close();updateStatus();
    }catch(e){result.textContent=e.message;}};
    reset.onclick=()=>{state.uxmlRepair=null;rebuildUxml(state,source,{});state.statusText='Original UXML export restored; source JSON unchanged.';dialog.close();updateStatus();};
    cancel.onclick=()=>dialog.close();
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});document.body.append(dialog);dialog.showModal();
  }catch(e){state.statusText='UXML repair unavailable: '+e.message;showToast(state.statusText,'error',10000);updateStatus();}
}
