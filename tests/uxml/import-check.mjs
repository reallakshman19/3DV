// Sends the new UXML through the real importer of PipeComponentData. args: checkout root, benchmark JSON, known.rvm,
// PipeComponentData checkout at 0c8286503a6556103a548d23ead3539733cdd904
import {readFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';
const [root,bench,rvm,target]=process.argv.slice(-4),load=(path)=>import(`${root}/${path}`);
const {openStagedTree,uxmlFromRvm}=await load('stage/uxml/UxmlPipeline.js'),{serializeUxml}=await load('stage/uxml/UxmlFile.js'),{runStageRvmEvidencePipeline}=await load('stage/worker/StageRvmEvidencePipeline.js'),{fromIsoUxmlXml}=await import(pathToFileURL(`${target}/src/iso3d/isoUxmlCodec.js`).href);
const documents={'staged JSON':openStagedTree(JSON.parse(readFileSync(bench,'utf8')),{fileName:'bench.json',fileHash:'test'}).uxml,RVM:uxmlFromRvm(runStageRvmEvidencePipeline({arrayBuffer:Uint8Array.from(readFileSync(rvm)).buffer,fileName:'known.rvm'}).stageModel,'known.rvm').uxml};
let failed=0;
for(const[name,doc]of Object.entries(documents)){
  try{
    const got=fromIsoUxmlXml(serializeUxml(doc)),byId=new Map(got.nodes.map((n)=>[n.id,n]));let worst=0,lost=0;
    for(const a of doc.anchors){const n=byId.get(a.id);if(!n)lost+=1;else worst=Math.max(worst,Math.hypot(n.x-a.point.x,n.y-a.point.y,n.z-a.point.z));}
    const ok=got.segments.length===doc.segments.length&&lost===0&&worst<0.001;if(!ok)failed+=1;
    console.log(ok?'PASS':'FAIL',name,'segments',doc.segments.length,'->',got.segments.length,'points lost',lost,'largest shift mm',worst);
  }catch(error){failed+=1;console.log('FAIL',name,error.message);}
}
process.exitCode=failed?1:0;
