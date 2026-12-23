import { buildJsonViewerUxml, requiresJsonViewerUxmlSourceAxis } from '../export/JsonViewerUxmlExport.js';
import { showToast } from '../../core/toast.js';

const element=(tag,txt='')=>{const el=document.createElement(tag);el.textContent=txt;return el;};
const button=(txt,action)=>{const b=element('button',txt);b.type='button';b.dataset.repairAction=action;return b;};
const count=(r)=>r.summary.connectivity;
const summary=(before,after)=>`Connected groups: ${before.connectedGroups} → ${after.connectedGroups}; overlaps: ${before.duplicateEndpointGroups} → ${after.duplicateEndpointGroups}; exact unjoined references: ${before.explicitExactUnjoinedPairs} → ${after.explicitExactUnjoinedPairs}; source branch splits: ${before.splitPipelines} → ${after.splitPipelines}; orphan anchors: ${after.orphanAnchors}.`;
export function currentUxmlRepair(state){return state.uxmlRepair?.model===state.model?state.uxmlRepair:null;}
export function showJsonViewerUxmlRepair(state,updateStatus){
  try{
    const model=state.model,previous=currentUxmlRepair(state);
    const up=previous?.sourceUp??(requiresJsonViewerUxmlSourceAxis(model)?window.prompt('UXML source elevation axis: enter +Z or +Y (no default).',''):undefined);
    if(up===null)return;
    const sourceUp=up?.trim().toUpperCase(),options={sourceUp,previewRepair:true,toleranceMm:previous?.toleranceMm??0.2};
    let base=buildJsonViewerUxml(model,state.sourceFileName,options),preview=null;
    const dialog=element('dialog');dialog.className='json-viewer-uxml-repair-dialog';dialog.setAttribute('aria-label','UXML topology repair');
    const head=element('h2','UXML topology repair');
    const note=element('p','Repairs affect only the derived UXML export, never the loaded 3D JSON. Exact reference joins move no geometry. Suppressing a duplicate retains the original source member as evidence. Nonzero gaps require individual selection; unsupported fitting moves stay blocked.');
    const tol=element('input');tol.type='number';tol.min='0';tol.max='5';tol.step='any';tol.value=String(options.toleranceMm);tol.dataset.repairTolerance='';
    const label=element('label','Connection tolerance (mm) ');label.append(tol);
    const refresh=button('Refresh candidates','refresh');
    const original=element('p',summary(count(base),count(base)));original.dataset.repairOriginal='';
    const list=element('div');list.className='json-viewer-uxml-repair-list';
    const result=element('p','Review and select candidates, then preview.');result.setAttribute('role','status');result.dataset.repairResult='';
    const previewBtn=button('Preview selected repairs','preview'),apply=button('Apply repairs','apply'),reset=button('Use original UXML','reset'),cancel=button('Cancel','cancel');
    apply.disabled=true;reset.disabled=!previous;
    const footer=element('div');footer.className='json-viewer-uxml-repair-footer';footer.append(previewBtn,apply,reset,cancel);
    dialog.append(head,note,label,refresh,original,list,result,footer);
    const selected=()=>[...list.querySelectorAll('input[data-repair-id]:checked')].map(el=>el.dataset.repairId);
    const invalidate=()=>{preview=null;apply.disabled=true;result.textContent='Selection changed. Preview required before applying.';};
    function renderPlan(initialIds){
      list.replaceChildren();
      for(const [key,title] of [['exactJoins','Exact reciprocal source connections'],['overlaps','Generated pipe / native instrument overlaps'],['gapJoins','Nonzero gaps — manual review']]){
        const rows=base.repairPlan[key],section=element('section'),h=element('h3',`${title} (${rows.filter(r=>!r.blocked).length} eligible / ${rows.length})`);section.append(h);
        if(key!=='gapJoins'){
          const all=button('Select eligible','select-'+key),none=button('Clear','clear-'+key);
          all.onclick=()=>{section.querySelectorAll('input:not(:disabled)').forEach(c=>c.checked=true);invalidate();};
          none.onclick=()=>{section.querySelectorAll('input').forEach(c=>c.checked=false);invalidate();};
          section.append(all,none);
        }
        if(!rows.length)section.append(element('p','No candidates.'));
        for(const row of rows){
          const line=element('label');line.className='json-viewer-uxml-repair-row';const input=element('input');input.type='checkbox';input.dataset.repairId=row.id;input.disabled=Boolean(row.blocked);
          input.checked=!row.blocked&&(initialIds?initialIds.includes(row.id):key==='exactJoins');input.onchange=invalidate;
          let details;
          if(row.kind==='exact')details=`${row.drop} → ${row.keep}, 0 mm · ${row.records.map(r=>r.branch+' '+r.side+' → '+r.targetName).join(' | ')}`;
          else if(row.kind==='overlap')details=`Suppress ${row.suppress??'—'}; retain ${row.retain??'—'} · ${row.sourceMembers.map(s=>s.sourceName).join(' | ')} · ${row.inlineEvidence.description??''} · ports ${row.inlineEvidence.arrivalPort??'?'} / ${row.inlineEvidence.leavePort??'?'} · ref ${row.inlineEvidence.reference??'?'}`;
          else details=`${row.drop} → ${row.keep} · ${row.gapMm.toPrecision(6)} mm · ${row.sourceMembers.map(s=>s.type+' '+s.name).join(' | ')}`;
          line.append(input,element('span',details+(row.blocked?' — NOT ELIGIBLE: '+row.blocked:'')));section.append(line);
        }
        list.append(section);
      }
      const c=count(base);original.textContent=`Original export: ${c.connectedGroups} connected groups · ${c.duplicateEndpointGroups} overlaps · ${c.explicitExactUnjoinedPairs} unjoined exact pairs · ${c.splitPipelines} split source branches · ${c.orphanAnchors} orphan anchors.`;
    }
    renderPlan(previous?.ids);
    const checkModel=()=>{if(state.model!==model)throw Error('Loaded model changed. Reopen repair preview.');};
    tol.oninput=()=>{invalidate();previewBtn.disabled=true;}; 
    refresh.onclick=()=>{try{checkModel();if(tol.value.trim()==='')throw Error('Enter an explicit tolerance.');const ids=selected();options.toleranceMm=Number(tol.value);base=buildJsonViewerUxml(model,state.sourceFileName,options);renderPlan(ids);invalidate();previewBtn.disabled=false;}catch(e){result.textContent=e.message;}};
    previewBtn.onclick=()=>{try{
      checkModel();const ids=selected();
      const r=buildJsonViewerUxml(model,state.sourceFileName,{...options,repairSelection:ids});
      preview={ids,receipt:r.graph.header.topologyRepair??null};
      result.textContent=summary(count(base),count(r))+` ${ids.length} selected actions. Remaining issues require engineering review.`;
      apply.disabled=ids.length===0;
    }catch(e){invalidate();result.textContent=e.message;}};
    apply.onclick=()=>{try{checkModel();if(!preview||JSON.stringify(selected())!==JSON.stringify(preview.ids))throw Error('Preview the current selection first.');
      state.uxmlRepair={model,sourceUp,toleranceMm:options.toleranceMm,ids:preview.ids,receipt:preview.receipt};
      state.statusText='Applied '+preview.ids.length+' reviewed UXML export repairs. Original Stage JSON unchanged. Use UXML to download, UXML QA to review, or UXML Repair to reset.';
      showToast(state.statusText,'success',10000);dialog.close();updateStatus();
    }catch(e){result.textContent=e.message;}};
    reset.onclick=()=>{state.uxmlRepair=null;state.statusText='Original UXML export restored; source JSON unchanged.';dialog.close();updateStatus();};
    cancel.onclick=()=>dialog.close();
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});document.body.append(dialog);dialog.showModal();
  }catch(e){state.statusText='UXML repair unavailable: '+e.message;showToast(state.statusText,'error',10000);updateStatus();}
}
