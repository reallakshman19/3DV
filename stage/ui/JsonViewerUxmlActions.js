import { buildJsonViewerUxml, requiresJsonViewerUxmlSourceAxis } from '../export/JsonViewerUxmlExport.js';
import { currentUxmlRepair } from './JsonViewerUxmlRepairDialog.js';
import { showToast } from '../../core/toast.js';

// Browser actions are explicit; QA only writes a review report, never modifies
// the loaded model or performs a topology repair.
export function runJsonViewerUxmlAction(state,mode,download,updateStatus){
  try {
    const repair=currentUxmlRepair(state);
    const sourceUp = repair?repair.sourceUp:requiresJsonViewerUxmlSourceAxis(state.model) ? window.prompt('UXML source elevation axis: enter +Z or +Y (no default). Cancel to keep the model unchanged.', '') : undefined;
    if(sourceUp===null){state.statusText='UXML export/validation cancelled';return updateStatus();}
    const result=buildJsonViewerUxml(state.model,state.sourceFileName,{sourceUp:sourceUp?.trim().toUpperCase(),repairSelection:repair?.ids,toleranceMm:repair?.toleranceMm,supportToleranceMm:repair?.supportToleranceMm,reviewTopology:mode==='audit'});
    if(repair&&JSON.stringify(result.graph.header.topologyRepair)!==JSON.stringify(repair.receipt))throw Error('Source/repair evidence changed; reopen UXML Repair and preview again.');
    const n=result.summary,c=n.connectivity;
    if(mode==='audit'){
      const name=result.fileName.replace(/\.uxml$/i,'-connectivity.json');
      download(name,JSON.stringify({schema:'3dv-uxml-connectivity-review/v1',source:state.sourceFileName,engineeringQualified:false,...result.audit,groupReview:result.groupReview},null,2),'application/json');
      state.statusText=`Validated UXML: ${c.status}. ${c.connectedGroups} groups, ${c.orphanAnchors} orphan nodes, ${c.splitPipelines} split branches, ${c.duplicateEndpointGroups} overlaps, ${c.explicitExactUnjoinedPairs} exact reference pairs unjoined, ${c.unattachedSupportRows} unhosted supports. Downloaded ${name}; no automatic repairs.`+(repair?' '+repair.ids.length+' reviewed actions applied to export.':'');
    }else{
      download(result.fileName,result.text,'application/xml');
      state.statusText=`Exported ${result.fileName}: ${n.segments} segments, ${c.connectedGroups} connected groups, ${c.splitPipelines} split branches, ${c.duplicateEndpointGroups} overlap groups, ${c.unattachedSupportRows} unattached support rows; ${n.warnings} review warnings, ${n.omitted} omitted. See UXML Diagnostics; not analysis-qualified.`+(repair?' '+repair.ids.length+' reviewed actions applied to export.':'');
    }
    showToast(state.statusText,n.warnings?'warn':'success',10000);
  }catch(error){state.statusText=`UXML ${mode==='audit'?'validation':'export'} unavailable: ${error?.message||error}`;showToast(state.statusText,'error',10000);}
  updateStatus();
}
