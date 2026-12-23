// Builds every mesh of shapes.rvm and extra-record.rvm and compares size and surface with calculated values.
// Sizes are mm around the shape's own origin, surface is cm2 (24-sided circles are a little under the true value).
// args: checkout root, folder with the RVM files
import {readFileSync} from 'node:fs';import * as THREE from 'three';
const [root,folder]=process.argv.slice(-2),load=(path)=>import(`${root}/${path}`);
const {runStageRvmEvidencePipeline}=await load('stage/worker/StageRvmEvidencePipeline.js'),{buildComponentAwareStageRenderPlan}=await load('stage/render/StageRenderPlan.js'),{createPreviewObject}=await load('stage/render/StagePreviewGeometry.js');
// name: [x from, x to, y from, y to, z from, z to, surface]
const WANT={'1 PYRAMID':[-200,200,-200,200,-150,150,5795],'2 BOX tilted':[-212,212,-150,150,-212,212,5200],'3 RECT TORUS':[0,300,0,300,-50,50,1771],'4 ELBOW':[0,209,0,209,-57,57,857],'5 ELLIPTICAL DISH':[-200,200,-200,200,0,100,2991],'6 SPHERICAL DISH':[-200,200,-200,200,0,80,2714],'7 CONCENTRIC REDUCER':[-84,84,-84,84,-70,70,960],'7 ECCENTRIC REDUCER':[-98,71,-84,84,-70,70,966],'7 MITRED END':[-57,57,-57,57,-100,124,936],'8 PIPE sloped':[-251,251,-251,251,-98,98,2360],'9 SPHERE':[-100,100,-100,100,-100,100,1257],'10 LINE':[-300,300,0,0,0,0,0],'11 PLATE WITH HOLE':[-200,200,-200,200,0,0,1200],'8 PIPE after':[-50,50,-50,50,-300,300,2042]};
let failed=0;
for(const file of ['shapes.rvm','extra-record.rvm']){
  const result=runStageRvmEvidencePipeline({arrayBuffer:Uint8Array.from(readFileSync(`${folder}/${file}`)).buffer,fileName:file}),model=result.stageModel,seen=new Set();
  const names=new Map(model.hierarchy.nodes.map((n)=>[n.id,n.name])),shapes=new Map(model.primitives.map((p)=>[p.id,p]));
  for(const entry of buildComponentAwareStageRenderPlan(model,'full').entries){
    const shape=shapes.get(entry.primitiveId),name=names.get(shape?.nodeId),object=shape&&createPreviewObject(entry,shape);if(!WANT[name]||!object)continue;
    object.updateMatrixWorld(true);const at=object.geometry.attributes.position,index=object.geometry.index,box=new THREE.Box3(),points=Array.from({length:at.count},(_,i)=>new THREE.Vector3().fromBufferAttribute(at,i).applyMatrix4(object.matrixWorld));
    points.forEach((p)=>box.expandByPoint(p));let area=0;const corner=(i)=>points[index?index.getX(i):i];
    if(object.isMesh)for(let i=0;i<(index?index.count:at.count);i+=3)area+=corner(i+1).clone().sub(corner(i)).cross(corner(i+2).clone().sub(corner(i))).length()/2;
    const centre=shape.transform.matrix3x4.slice(9,12),got=['x','y','z'].flatMap((k,i)=>[(box.min[k]-centre[i])*1000,(box.max[k]-centre[i])*1000]),want=WANT[name];
    const ok=got.every((v,i)=>Math.abs(v-want[i])<=1.5)&&Math.abs(area*1e4-want[6])<=want[6]*0.015+0.5;seen.add(name);if(!ok)failed+=1;
    if(file==='shapes.rvm'||!ok)console.log(ok?'PASS':'FAIL',name.padEnd(22),got.map((v)=>v.toFixed(0)).join(' '),'cm2',(area*1e4).toFixed(0),'wanted',want.join(' '));
  }
  const missing=Object.keys(WANT).filter((n)=>!seen.has(n)),errors=result.readerReport.errors.length,skipped=JSON.stringify(result.readerReport.skippedRecords);if(missing.length||errors)failed+=1;
  console.log(missing.length||errors?'FAIL':'PASS',file,'drawn',seen.size,'missing',missing.join(', ')||'none','reader errors',errors,'stepped over',skipped);
}
console.log(failed?`${failed} FAILED`:'all passed');process.exitCode=failed?1:0;
