/** Real browser button/download and actual external target importer. Requires Playwright + served 3DV; optional pinned local Three package substitutes identical CDN version. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const base=process.env.THREEDV_URL||'http://127.0.0.1:8081/';
const target=process.env.PIPECOMPONENTDATA_URL;
const reference=process.env.PIPECOMPONENTDATA_CHECKOUT;
assert.ok(reference,'Set PIPECOMPONENTDATA_CHECKOUT to the pinned checkout.');
const {fromIsoUxmlXml}=await import(pathToFileURL(path.resolve(reference,'src/iso3d/isoUxmlCodec.js')).href);
const out=path.resolve(process.env.THREEDV_EVIDENCE||'browser-evidence/uxml-export');await fs.mkdir(out,{recursive:true});
const p=(x,y,z=0)=>({x,y,z});
const data=[{type:'BRANCH',name:'/UI-LINE/B1',attributes:{HPOS:p(0,0),TPOS:p(1100,1000)},children:[
 {type:'PIPE',name:'P1',attributes:{TYPE:'PIPE',APOS:p(0,0),LPOS:p(1000,0),OUTSIDE_DIAMETER_MM:114.3,WALL_THICKNESS_MM:6.02}},
 {type:'ELBO',name:'E1',attributes:{TYPE:'ELBO',APOS:p(1000,0),POS:p(1100,0),LPOS:p(1100,100),OUTSIDE_DIAMETER_MM:114.3,WALL_THICKNESS_MM:6.02}},
 {type:'PIPE',name:'P2',attributes:{TYPE:'PIPE',APOS:p(1100,100),LPOS:p(1100,1000),OUTSIDE_DIAMETER_MM:114.3,WALL_THICKNESS_MM:6.02}},
 {type:'SUPPORT',name:'A1',attributes:{TYPE:'SUPPORT',POS:p(0,0),SUPPORT_KIND:'ANCHOR'}},
]}];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try {
 const context=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true}),page=await context.newPage(),errors=[],requests=[],checks=[];
 page.setDefaultTimeout(90000);page.on('pageerror',error=>errors.push(error.message));page.on('requestfailed',req=>requests.push({url:req.url(),error:req.failure()?.errorText}));
 if(process.env.THREE_PACKAGE_ROOT)await context.route('https://unpkg.com/three@0.160.1/**',async route=>{
   const suffix=new URL(route.request().url()).pathname.split('/three@0.160.1/')[1];
   await route.fulfill({path:path.resolve(process.env.THREE_PACKAGE_ROOT,suffix),contentType:'application/javascript'});
 });
 await page.goto(base,{waitUntil:'domcontentloaded'});
 await page.getByText('3D Json Viewer',{exact:true}).click();
 const btn=page.locator('[data-action="export-uxml"]'),qa=page.locator('[data-action="validate-uxml"]'),repair=page.locator('[data-action="repair-uxml"]'),status=page.locator('.json-viewer-status-text');
 await btn.waitFor();assert.equal(await btn.isDisabled(),true);assert.equal(await qa.isDisabled(),true);assert.equal(await repair.isDisabled(),true);checks.push('export and UXML QA disabled without accepted model');
 async function load(tree,name) {
   await page.locator('input[type=file][accept=".json,application/json"]').setInputFiles({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(tree))});
   await page.waitForFunction(()=>!document.querySelector('[data-action="export-uxml"]')?.disabled,null,{timeout:30000});
   // Worker accepted the loaded hierarchy, not the previously displayed sample.
   await status.filter({hasText:/accepted|Loaded|Stage JSON/i}).waitFor({timeout:30000});
 }
 async function download(name,up) {
   if(up)page.once('dialog',d=>d.accept(up));
   const [download]=await Promise.all([page.waitForEvent('download'),btn.click()]);
   assert.equal(download.suggestedFilename(),name);
   const raw=await fs.readFile(await download.path(),'utf8');await fs.writeFile(path.join(out,name),raw);
   const doc=fromIsoUxmlXml(raw);return {raw,doc};
 }
 async function auditDownload(name) {
   const [d]=await Promise.all([page.waitForEvent('download'),qa.click()]);
   assert.equal(d.suggestedFilename(),name);
   const raw=await fs.readFile(await d.path(),'utf8');await fs.writeFile(path.join(out,name),raw);
   return JSON.parse(raw);
 }
 await load(data,'3dv-cross-interop.json');
 const acceptedAudit=await auditDownload('3dv-cross-interop-connectivity.json');
 assert.equal(acceptedAudit.summary.connectedGroups,1);assert.equal(acceptedAudit.summary.orphanAnchors,0);
 assert.equal(acceptedAudit.summary.status,'STRUCTURALLY_VALID');
 checks.push('actual UXML QA button downloads connected source report, no orphans and no topology mutation');

 const {raw,doc}=await download('3dv-cross-interop.uxml');
 assert.equal(doc.nodes.length,4);assert.equal(doc.segments.length,3);assert.ok(doc.segments.find(s=>s.type==='ELBOW').meta.arc);
 assert.equal(doc.nodes[0].restraint,'ANCHOR');assert.ok(doc.segments.every(s=>s.diameter===114.3&&s.thickness===6.02));
 await status.filter({hasText:'Exported 3dv-cross-interop.uxml'}).waitFor();
 await page.getByRole('alert').filter({hasText:'Exported 3dv-cross-interop.uxml'}).waitFor();
 await page.screenshot({path:path.join(out,'3dv-uxml-export.png')});checks.push('actual UXML button produces XML download; pinned importer restores 4 nodes, 3 segments, exact section, arc and anchor');
 // Real InputXML-derived Stage JSON forces an explicit source axis selection.
 const input=structuredClone(data);input[0].children[0].attributes.SOURCE_FORMAT='INPUTXML_DIRECT_MANAGED_STAGE';delete input[0].children[0].attributes.WALL_THICKNESS_MM;
 await load(input,'source-axis.json');
 const converted=await download('source-axis.uxml','+Y');assert.deepEqual([converted.doc.nodes.at(-1).x,converted.doc.nodes.at(-1).y,converted.doc.nodes.at(-1).z],[1100,0,1000]);assert.equal(converted.doc.segments[0].thickness,null);await page.getByRole('alert').filter({hasText:'Exported source-axis.uxml'}).filter({hasText:'review warnings'}).waitFor();checks.push('explicit +Y source selection is converted once into Z-up target coordinates; missing wall remains null, visible review warning');
 const disconnected=[{type:'BRANCH',name:'/GAP/B1',attributes:{HPOS:p(0,0),TPOS:p(200,0)},children:[
   {type:'PIPE',name:'P1',attributes:{TYPE:'PIPE',APOS:p(0,0),LPOS:p(100,0)}},
   {type:'PIPE',name:'P2',attributes:{TYPE:'PIPE',APOS:p(100.5,0),LPOS:p(200,0)}}
 ]}];
 await load(disconnected,'disconnected.json');
 const gapAudit=await auditDownload('disconnected-connectivity.json');
 assert.equal(gapAudit.summary.connectedGroups,2);assert.equal(gapAudit.summary.splitPipelines,1);assert.equal(gapAudit.summary.orphanAnchors,0);assert.equal(gapAudit.nearUnjoinedEndpointPairs[0].gapMm,0.5);
 await page.getByRole('alert').filter({hasText:'Validated UXML: REVIEW_REQUIRED'}).waitFor();
 await page.screenshot({path:path.join(out,'3dv-uxml-qa-disconnected.png')});
 checks.push('actual QA flags a 0.5 mm same-branch disconnect and downloads review evidence without snapping');
 // Actual repair dialog: cancel leaves export unchanged; individual preview and apply,
 // separate explicit overlap selection, review download and reset; load clears repair state.
 const repairTree=[{type:'BRANCH',name:'/A/B1',attributes:{HPOS:p(0,0),TPOS:p(100,0),TREF:'/B/B1'},children:[{type:'PIPE',name:'A',attributes:{TYPE:'PIPE',APOS:p(0,0),LPOS:p(100,0)}}]},
   {type:'BRANCH',name:'/B/B1',attributes:{HPOS:p(100,0),TPOS:p(200,0),HREF:'/A/B1'},children:[
    {type:'PIPE',name:'AUTO',attributes:{TYPE:'PIPE',APOS:p(100,0),LPOS:p(200,0),AUTO_GENERATED_PIPE:true}},
    {type:'INST',name:'I1',attributes:{TYPE:'INST',APOS:p(100,0),LPOS:p(200,0),REF:'=native1',OWNER:'/B/B1',ARRI:'1',LEAV:'2',ABORE:'100mm',LBORE:'100mm'}}]}];
 await load(repairTree,'repair.json');
 const dialog=page.getByRole('dialog',{name:'UXML topology repair'});
 await repair.click();await dialog.waitFor();
 assert.equal(await dialog.locator('input[data-repair-id^="join:"]:checked').count(),1);
 assert.equal(await dialog.locator('input[data-repair-id^="overlap:"]:checked').count(),0);
 assert.equal(await dialog.getByRole('button',{name:'Apply repairs'}).isDisabled(),true);
 await dialog.getByRole('button',{name:'Cancel'}).click();
 const original=await download('repair.uxml');assert.equal(original.doc.nodes.length,4);assert.equal(original.doc.segments.length,3);
 await repair.click();await dialog.locator('input[data-repair-id^="overlap:"]').check();
 await dialog.getByRole('button',{name:'Preview selected repairs'}).click();
 assert.match(await dialog.locator('[data-repair-result]').innerText(),/Connected groups: 2 → 1; overlaps: 1 → 0/);
 await page.screenshot({path:path.join(out,'3dv-uxml-repair-preview.png')});
 await dialog.getByRole('button',{name:'Apply repairs'}).click();
 const applied=await download('repair.uxml');await fs.writeFile(path.join(out,'repair-applied.uxml'),applied.raw);assert.equal(applied.doc.nodes.length,3);assert.equal(applied.doc.segments.length,2);
 assert.ok(applied.doc.segments.some(s=>s.meta.suppressedGeneratedMembers?.length===1));
 const repairedAudit=await auditDownload('repair-connectivity.json');assert.equal(repairedAudit.repairReceipt.actions.length,2);
 assert.equal(repairedAudit.summary.connectedGroups,1);assert.equal(repairedAudit.summary.duplicateEndpointGroups,0);
 await repair.click();await dialog.getByRole('button',{name:'Use original UXML'}).click();
 const reset=await download('repair.uxml');assert.equal(reset.raw,original.raw);
 checks.push('repair preview/cancel, explicit overlap opt-in, apply and receipt, reset original bytes verified in real browser');
 await load(disconnected,'gap-repair.json');await repair.click();
 await dialog.locator('[data-repair-tolerance]').fill('1');
 await dialog.getByRole('button',{name:'Refresh candidates'}).click();
 const gap=dialog.locator('input[data-repair-id^="gap:"]');assert.equal(await gap.isChecked(),false);assert.equal(await gap.isDisabled(),false);
 await gap.check();await dialog.getByRole('button',{name:'Preview selected repairs'}).click();
 assert.match(await dialog.locator('[data-repair-result]').innerText(),/Connected groups: 2 → 1/);
 await gap.uncheck();assert.equal(await dialog.getByRole('button',{name:'Apply repairs'}).isDisabled(),true);
 await gap.check();await dialog.getByRole('button',{name:'Preview selected repairs'}).click();await dialog.getByRole('button',{name:'Apply repairs'}).click();
 const gapOut=await download('gap-repair.uxml');assert.equal(gapOut.doc.nodes.length,3);
 // Exactly 7 mm now scans by default, remains individually opt-in, and
 // rejecting an invalid tolerance cannot enable preview or apply.
 const sevenTree=[{type:'BRANCH',name:'/SEVEN/B1',children:[{type:'PIPE',name:'A',attributes:{TYPE:'PIPE',APOS:p(0,0),LPOS:p(100,0)}},{type:'PIPE',name:'B',attributes:{TYPE:'PIPE',APOS:p(107,0),LPOS:p(200,0)}}]}];
 await load(sevenTree,'seven-mm.json');await repair.click();const tol7=dialog.locator('[data-repair-tolerance]');
 assert.equal(await tol7.inputValue(),'7');assert.equal(await tol7.getAttribute('max'),'7');
 assert.equal(await dialog.locator('[data-support-recovery-tolerance]').inputValue(),'0.5');
 const gap7=dialog.locator('input[data-repair-id^="gap:"]');assert.equal(await gap7.count(),1);assert.equal(await gap7.isChecked(),false);assert.equal(await gap7.isDisabled(),false);
 await tol7.fill('5');await dialog.getByRole('button',{name:'Refresh candidates'}).click();assert.equal(await gap7.isDisabled(),true);
 await tol7.fill('7.01');await dialog.getByRole('button',{name:'Refresh candidates'}).click();assert.match(await dialog.locator('[data-repair-result]').innerText(),/0–7 mm/);assert.equal(await dialog.getByRole('button',{name:'Apply repairs'}).isDisabled(),true);
 await tol7.fill('7');await dialog.getByRole('button',{name:'Refresh candidates'}).click();assert.equal(await gap7.isChecked(),false);await gap7.check();
 await dialog.getByRole('button',{name:'Preview selected repairs'}).click();assert.match(await dialog.locator('[data-repair-result]').innerText(),/Connected groups: 2 → 1/);await page.screenshot({path:path.join(out,'seven-mm-explicit-preview.png')});
 await dialog.getByRole('button',{name:'Apply repairs'}).click();const sevenOut=await download('seven-mm.uxml');assert.equal(sevenOut.doc.nodes.length,3);const sevenAudit=await auditDownload('seven-mm-connectivity.json');assert.equal(sevenAudit.repairReceipt.toleranceMm,7);assert.equal(sevenAudit.repairReceipt.actions[0].gapMm,7);
 checks.push('7 mm default/cap, 5 mm exclusion, >7 refusal, explicit opt-in, actual export and receipt; support tolerance unchanged');
 await load(repairTree,'new-source.json');const fresh=await download('new-source.uxml');assert.equal(fresh.doc.nodes.length,4);
 checks.push('nonzero gap explicitly selected after tolerance, changed selection invalidates preview, source load clears repair');
 // Location-only recovery with independently selectable grouped station, SREF marker and tolerance cap.
 const supportTree=[{type:'BRANCH',name:'/SUP/B1',children:[
  {type:'PIPE',name:'Host',attributes:{TYPE:'PIPE',APOS:p(0,0),LPOS:p(1000,0)}},
  {type:'SUPPORT',name:'PS1',attributes:{TYPE:'SUPPORT',POS:p(250,0.3),OWNER:'/SUP/B1',SUPPORT_KIND:'ANCHOR',REF:'=PS1'}},
  {type:'SUPPORT',name:'PS1/SREF',attributes:{TYPE:'SUPPORT',POS:p(250.0002,0.3),OWNER:'/SUP/B1',NAME:'/PS1/SREF',REF:'=SREF'}},
  {type:'SUPPORT',name:'PS2',attributes:{TYPE:'SUPPORT',POS:p(750,0.4),OWNER:'/SUP/B1',SUPPORT_KIND:'REST',REF:'=PS2'}}]}];
 await load(supportTree,'support-recovery.json');await repair.click();
 assert.equal(await dialog.locator('input[data-repair-id^="support:"]:checked').count(),0);
 assert.equal(await dialog.locator('input[data-repair-id^="reference:"]:disabled').count(),1);
 const supportTolerance=dialog.locator('[data-support-recovery-tolerance]');await supportTolerance.fill('0.6');await dialog.getByRole('button',{name:'Refresh candidates'}).click();
 assert.match(await dialog.locator('[data-repair-result]').innerText(),/0–0.5/);
 await supportTolerance.fill('0.5');await dialog.getByRole('button',{name:'Refresh candidates'}).click();
 await dialog.locator('[data-repair-action="select-supportLocations"]').click();
 await dialog.getByRole('button',{name:'Preview selected repairs'}).click();
 assert.match(await dialog.locator('[data-repair-result]').innerText(),/unhosted support rows: 3 → 1/);
 await page.screenshot({path:path.join(out,'3dv-support-recovery-preview.png')});
 await dialog.getByRole('button',{name:'Apply repairs'}).click();
 const recovered=await download('support-recovery.uxml');assert.equal(recovered.doc.nodes.length,4);assert.equal(recovered.doc.segments.length,3);
 assert.equal(recovered.doc.nodes.filter(n=>n.meta.recoveredSupportLocation&&n.restraint==='FREE').length,2);
 const recoveryAudit=await auditDownload('support-recovery-connectivity.json');assert.equal(recoveryAudit.repairReceipt.referenceMarkers.length,1);assert.equal(recoveryAudit.repairReceipt.actions.length,2);
 assert.equal(recoveryAudit.summary.unattachedSupportRows,1);
 checks.push('support location tolerance capped, independent opt-in, FREE only, SREF marker not split, actual UXML and QA receipt');
 const protectedTree=[{type:'BRANCH',name:'/P/B1',children:[
  {type:'PIPE',name:'Before',attributes:{TYPE:'PIPE',APOS:p(0,0),LPOS:p(100,0)}},
  {type:'PIPE',name:'AUTO',attributes:{TYPE:'PIPE',APOS:p(100,0),LPOS:p(200,0),AUTO_GENERATED_PIPE:true}},
  {type:'INST',name:'I',attributes:{TYPE:'INST',APOS:p(100,0),LPOS:p(200,0),REF:'=native2',OWNER:'/P/B1',ARRI:'1',LEAV:'2',ABORE:'100mm',LBORE:'100mm'}},
  {type:'PIPE',name:'After',attributes:{TYPE:'PIPE',APOS:p(200,0),LPOS:p(300,0)}},
  {type:'SUPPORT',name:'ATTA',attributes:{TYPE:'SUPPORT',POS:p(200,0),RAW_TYPE:'ATTA',SPRE:'/SPEC/ATTA-100',MTOC:'OFF',SPKBRK:'false',REF:'=atta2'}}]}];
 await load(protectedTree,'protected-overlap.json');await repair.click();
 assert.equal(await dialog.locator('input[data-repair-id^="overlap:"]:disabled').count(),1);
 const protectedBox=dialog.locator('input[data-repair-id^="protected-overlap:"]');assert.equal(await protectedBox.isChecked(),false);assert.equal(await protectedBox.isDisabled(),false);
 await protectedBox.check();await dialog.getByRole('button',{name:'Preview selected repairs'}).click();
 assert.match(await dialog.locator('[data-repair-result]').innerText(),/overlaps: 1 → 0/);
 await page.screenshot({path:path.join(out,'3dv-protected-overlap-preview.png')});
 await dialog.getByRole('button',{name:'Apply repairs'}).click();const protectedOut=await download('protected-overlap.uxml');
 assert.equal(protectedOut.doc.nodes.length,4);assert.equal(protectedOut.doc.segments.length,3);assert.equal(protectedOut.doc.nodes.filter(n=>n.restraint==='FREE'&&n.meta.sourceSupportRows?.length===1).length,1);
 checks.push('protected FREE ATTA overlap separate opt-in; original support remains unchanged');
 const jspan=(type,name,a,b,extra={})=>({type,name,attributes:{TYPE:type,APOS:a,LPOS:b,...extra}});
 const junctionTree=[{type:'BRANCH',name:'/TH/B1',children:[jspan('TEE','T',p(100,100),p(200,0),{POS:p(100,0),REF:'=T1',ARRI:'3',LEAV:'2'})]},
   {type:'BRANCH',name:'/TR/B1',attributes:{HPOS:p(0,0),HREF:'=T1'},children:[jspan('PIPE','TP',p(0,0),p(-100,0))]},
   {type:'BRANCH',name:'/OH/B1',children:[jspan('PIPE','L',p(500,0),p(600,0)),jspan('OLET','O',p(600,0),p(600,0),{POS:p(600,0),REF:'=O1'}),jspan('PIPE','R',p(600,0),p(700,0))]},
   {type:'BRANCH',name:'/OR/B1',attributes:{HPOS:p(600,100),HREF:'=O1'},children:[jspan('PIPE','OP',p(600,100),p(600,200))]}];
 await load(junctionTree,'junction-repair.json');const junctionOriginal=await download('junction-repair.uxml');
 await repair.click();const tee=dialog.locator('input[data-repair-id^="tee-port:"]'),olet=dialog.locator('input[data-repair-id^="olet-junction:"]');
 assert.equal(await tee.isChecked(),false);assert.equal(await olet.isChecked(),false);
 await tee.check();await dialog.getByRole('button',{name:'Preview selected repairs'}).click();
 assert.match(await dialog.locator('[data-repair-result]').innerText(),/Connected groups: 4 → 3/);
 assert.match(await tee.locator('..').innerText(),/source port 1 \(run\)/);
 await olet.check();assert.equal(await dialog.getByRole('button',{name:'Apply repairs'}).isDisabled(),true);
 await dialog.getByRole('button',{name:'Preview selected repairs'}).click();assert.match(await dialog.locator('[data-repair-result]').innerText(),/Connected groups: 4 → 2/);
 await page.screenshot({path:path.join(out,'3dv-junction-preview.png')});
 await dialog.getByRole('button',{name:'Cancel'}).click();assert.equal((await download('junction-repair.uxml')).raw,junctionOriginal.raw);
 await repair.click();await tee.check();await olet.check();await dialog.getByRole('button',{name:'Preview selected repairs'}).click();await dialog.getByRole('button',{name:'Apply repairs'}).click();
 const junctionOut=await download('junction-repair.uxml');await fs.writeFile(path.join(out,'junction-repaired.uxml'),junctionOut.raw);
 const junctionAudit=await auditDownload('junction-repair-connectivity.json');assert.equal(junctionAudit.summary.connectedGroups,2);assert.equal(junctionAudit.summary.omittedSourceItems,0);assert.equal(junctionAudit.repairReceipt.actions.length,2);
 assert.equal(junctionOut.doc.nodes.length,junctionOriginal.doc.nodes.length);assert.equal(junctionOut.doc.segments.length,junctionOriginal.doc.segments.length+2);
 assert.equal(junctionOut.doc.segments.filter(s=>s.meta.sourceJunctionTopologyOnly&&s.diameter===null&&s.thickness===null).length,4);
 await repair.click();await dialog.getByRole('button',{name:'Use original UXML'}).click();assert.equal((await download('junction-repair.uxml')).raw,junctionOriginal.raw);
 checks.push('Tee main-run and OLET graph repairs opt-in independently, preview invalidation, cancel/reset byte parity, actual target codec and QA receipt');
 // Read-only group review with both supported boundaries and a blocked OLET.
 const blockedTree=structuredClone(junctionTree);blockedTree[3].children[0].attributes.LPOS=p(620,200);
 blockedTree.push({type:'BRANCH',name:'/BOUND/B1',attributes:{HPOS:p(900,0),TPOS:p(1000,0),TREF:'/OUTSIDE/B1'},children:[jspan('PIPE','BOUND',p(900,0),p(1000,0))]});
 await load(blockedTree,'group-review.json');const groupOriginal=await download('group-review.uxml');
 await repair.click();await tee.check();assert.equal(await olet.isDisabled(),true);
 await dialog.getByRole('button',{name:'Review selected topology'}).click();
 const review=page.getByRole('dialog',{name:'UXML connected group review'});
 assert.match(await review.locator('[data-group-review-summary]').innerText(),/4 groups.*1 source boundary supported.*1 blocked junctions/);
 assert.equal(await review.locator('[data-group-review-action="group"]').count(),4);
 await review.locator('[data-group-review-action="group"]').last().click();
 assert.match(await review.locator('[data-group-review-details]').innerText(),/Source boundary supported/);
 await review.getByRole('button',{name:'Fit all'}).click();
 await review.getByRole('combobox',{name:'Topology projection'}).selectOption('XY');
 assert.equal(await review.locator('svg path[data-review-group]').count(),4);
 await page.screenshot({path:path.join(out,'3dv-group-review-groups.png')});
 const groupPath=review.locator('svg path[data-review-group="G1"]');
 const pick=await groupPath.evaluate(path=>{const p=path.getPointAtLength(path.getTotalLength()/3),screen=p.matrixTransform(path.getScreenCTM());return {x:screen.x,y:screen.y};});
 await page.mouse.click(pick.x,pick.y);
 assert.equal(await review.locator('[data-group-review-action="group"][data-review-id="G1"]').getAttribute('aria-pressed'),'true');

 await review.getByRole('button',{name:'Blocked junctions',exact:true}).click();
 assert.equal(await review.locator('[data-group-review-action="junction"]').count(),1);
 await review.getByRole('searchbox',{name:'Filter topology review'}).fill('nonexistent');
 assert.equal(await review.locator('[data-group-review-action="junction"]').count(),0);
 await review.getByRole('searchbox',{name:'Filter topology review'}).fill('O');
 await review.locator('[data-group-review-action="junction"]').click();
 assert.match(await review.locator('[data-group-review-details]').innerText(),/BLOCKED.*0.5° source screen/s);
 assert.equal(await review.locator('[data-review-marker="centre"]').count(),1);assert.equal(await review.locator('[data-review-marker="terminal"]').count(),1);
 assert.equal(await review.locator('svg path[data-review-group]').count(),4);
 await page.screenshot({path:path.join(out,'3dv-group-review-blocked-junction.png')});
 await review.getByRole('button',{name:'Other issues',exact:true}).click();
 assert.ok(await review.locator('[data-group-review-action="issue"]').count()>0);
 await review.locator('[data-group-review-action="issue"]').first().click();
 assert.match(await review.locator('[data-group-review-details]').innerText(),/Source points and attribution/);
 await review.getByRole('button',{name:'Close review'}).click();
 assert.equal(await dialog.getByRole('button',{name:'Apply repairs'}).isDisabled(),true);
 await dialog.getByRole('button',{name:'Cancel'}).click();
 assert.equal((await download('group-review.uxml')).raw,groupOriginal.raw);
 const groupAudit=await auditDownload('group-review-connectivity.json');assert.equal(groupAudit.groupReview.summary.groups,5);assert.equal(groupAudit.groupReview.engineeringQualified,false);
 assert.equal(groupAudit.groupReview.summary.blockedJunctions,1);
 checks.push('actual group/blocked-junction visual inspector: search, group focus, projection, source markers, issue selection and unchanged export; QA classification included');
 if(target){
   const other=await context.newPage();other.setDefaultTimeout(90000);other.on('pageerror',error=>errors.push('target: '+error.message));
   await other.goto(target,{waitUntil:'domcontentloaded'});await other.locator('[data-module="3D Iso Draw"]').click({timeout:60000});await other.waitForSelector('#iso3d-svg',{timeout:60000});
   await other.locator('[data-iso-uxml-file]').setInputFiles({name:'3dv-cross-interop.uxml',mimeType:'application/xml',buffer:Buffer.from(raw)});
   await other.getByText('Imported UXML (4 nodes, 3 seg)',{exact:false}).waitFor({timeout:30000});
   await other.screenshot({path:path.join(out,'pipecd-import-uxml.png')});checks.push('actual PipeComponentData 3D Iso Draw Import UXML UI accepted exported file: 4 nodes, 3 segments');
   await other.locator('[data-iso-uxml-file]').setInputFiles({name:'repaired.uxml',mimeType:'application/xml',buffer:Buffer.from(applied.raw)});
   await other.getByText('Imported UXML (3 nodes, 2 seg)',{exact:false}).waitFor({timeout:30000});
   await other.screenshot({path:path.join(out,'pipecd-import-repaired.png')});checks.push('actual PipeComponentData UI imported repaired UXML: 3 nodes, 2 segments');
   await other.locator('[data-iso-uxml-file]').setInputFiles({name:'support-recovered.uxml',mimeType:'application/xml',buffer:Buffer.from(recovered.raw)});
   await other.getByText('Imported UXML (4 nodes, 3 seg)',{exact:false}).waitFor({timeout:30000});
   await other.screenshot({path:path.join(out,'pipecd-import-support-recovered.png')});checks.push('actual PipeComponentData UI imported recovered support locations: 4 nodes, 3 segments');
   await other.locator('[data-iso-uxml-file]').setInputFiles({name:'junction-repaired.uxml',mimeType:'application/xml',buffer:Buffer.from(junctionOut.raw)});
   await other.getByText(`Imported UXML (${junctionOut.doc.nodes.length} nodes, ${junctionOut.doc.segments.length} seg)`,{exact:false}).waitFor({timeout:30000});
   await other.screenshot({path:path.join(out,'pipecd-import-junction-repaired.png')});checks.push('actual PipeComponentData UI accepted source-referenced tee and OLET repaired export');
 }
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 await fs.writeFile(path.join(out,'browser-receipt.json'),JSON.stringify({checks,errors,requestFailures:requests,targetUiVerified:Boolean(target)},null,2));console.log(JSON.stringify({checks,errors,requests,targetUiVerified:Boolean(target)},null,2));
}finally{await browser.close();}
