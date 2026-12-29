import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import init, { load_model_bundle, load_single_file } from '../rust-viewer/wasm/engine_wasm.js';
import { encodeGlb, makeGlb, makeRvm, makeFbx } from './rust-cad-qualification-fixtures.mjs';

const bytes = fs.readFileSync(process.env.CAD_WASM_FILE || new URL('../rust-viewer/wasm/engine_wasm_bg.wasm', import.meta.url));
await init({module_or_path:bytes});
function withModel(bytes, name, callback, options=null) {
  const h=load_single_file(bytes,name,options===null?null:JSON.stringify(options));
  try { callback(h,JSON.parse(h.stats_json())); } finally { h.free(); }
}
function close(actual, expected, tolerance=1e-5) {
  assert.equal(actual.length,expected.length);
  actual.forEach((x,i)=>assert.ok(Math.abs(x-expected[i])<=tolerance, `dimension ${i}: expected ${expected[i]}, got ${x}`));
}
// Reconstruct physical world coordinates, including the float64 floating origin.
function bounds(h) {
  const origin=[...h.world_origin()], min=[Infinity,Infinity,Infinity], max=[-Infinity,-Infinity,-Infinity];
  for(const {chunk_index,world_matrix:m} of JSON.parse(h.instances_json())) {
    const p=h.chunk_positions(chunk_index);
    for(let j=0;j<p.length;j+=3) for(let i=0;i<3;i++) {
      const w=origin[i]+m[i]*p[j]+m[i+4]*p[j+1]+m[i+8]*p[j+2]+m[i+12];
      min[i]=Math.min(min[i],w);max[i]=Math.max(max[i],w);
    }
  }
  return [...min,...max];
}

test('WASM release meets 650 KB raw and 255 KB gzip release budgets',()=>{
  // Budgets deliberately retain margin for new functionality but forbid return to baseline.
  assert.ok(bytes.length <= 650000, `raw bytes: ${bytes.length}`);
  assert.ok(gzipSync(bytes,{level:9}).length <= 255000);
});
test('GLB shared geometry, material and floating-origin bounds remain exact at plant coordinates',()=>{
  withModel(makeGlb({count:3,cells:1}).bytes,'plant.glb',(h,s)=>{
    assert.equal(s.instanced_triangles,36);assert.equal(s.unique_triangles,12);assert.equal(s.instance_count,3);
    close(bounds(h),[500000,0,20,500041,1,21]);
    close(JSON.parse(h.materials_json())[0].base_color,[.25,.5,.75,1]);
  });
});
test('GLB default scene excludes alternate nodes and unused meshes; hierarchy transforms compose',()=>{
  const {doc,data}=makeGlb({count:3,cells:1,unique:true});
  doc.nodes[0]={name:'Parent',translation:[500000,10,20],children:[1]};
  doc.nodes[1].translation=[2,3,4];doc.nodes[1].scale=[2,3,4];
  doc.scenes=[{nodes:[2]},{nodes:[0]}];doc.scene=1;
  withModel(encodeGlb(doc,data),'scenes.glb',(h,s)=>{
    assert.equal(s.node_count,2);assert.equal(s.mesh_count,1);assert.equal(s.instanced_triangles,12);
    assert.deepEqual(JSON.parse(h.scene_tree_json()).map(n=>[n.name,n.parent]),[['Parent',null],['GLB_000001',0]]);
    close(bounds(h),[500002,13,24,500004,16,28]);
  });
});
test('GLB unindexed triangle fan and strip triangulate, malformed accessor is rejected',()=>{
  const {doc,data}=makeGlb({cells:1});
  const p=doc.meshes[0].primitives[0];delete p.indices;doc.accessors[0].count=4;doc.accessors[0].max=[1,1,0];
  for(const [mode,expected] of [[5,[0,1,2,2,1,3]],[6,[0,1,2,0,2,3]]]){
    p.mode=mode;
    withModel(encodeGlb(doc,data),'mode.glb',(h,s)=>{
      assert.equal(s.unique_triangles,2); assert.deepEqual([...h.chunk_indices(0)],expected);
    });
  }
  doc.accessors[0].count=50000001;
  assert.throws(()=>load_single_file(encodeGlb(doc,data),'oversize.glb',null),/max_array_elements/i);
});
test('GLB sparse POSITION without a base bufferView produces specified geometry',()=>{
  const {doc}=makeGlb({cells:1});
  const data=Buffer.alloc(40); data.set([0,1,2],0);
  [0,0,0,2,0,0,0,3,0].forEach((v,i)=>data.writeFloatLE(v,4+i*4));
  doc.buffers=[{byteLength:40}];
  doc.bufferViews=[{buffer:0,byteOffset:0,byteLength:3},{buffer:0,byteOffset:4,byteLength:36}];
  doc.accessors=[{componentType:5126,count:3,type:'VEC3',min:[0,0,0],max:[2,3,0],
    sparse:{count:3,indices:{bufferView:0,componentType:5121},values:{bufferView:1}}}];
  delete doc.meshes[0].primitives[0].indices;
  withModel(encodeGlb(doc,data),'sparse.glb',(h,s)=>{
    assert.equal(s.unique_triangles,1);close([...h.chunk_positions(0)],[0,0,0,2,0,0,0,3,0]);
    close(bounds(h),[500000,0,20,500002,3,20]);
  });
  for (const indices of [[0,0,2],[0,1,3]]) {
    const malformed=Buffer.from(data);malformed.set(indices,0);
    assert.throws(()=>load_single_file(encodeGlb(doc,malformed),'bad-sparse.glb',null),/sparse indices/i);
  }
  doc.accessors[0].sparse.values.byteOffset=4294967292;
  assert.throws(()=>load_single_file(encodeGlb(doc,data),'bad-offset.glb',null),/accessor|offset/i);
});
test('RVM repository samples preserve counts; 400 mm plate minus 200 mm hole has 0.12 m² area',()=>{
  for(const [name,nodes,triangles] of [['known.rvm',10,380],['extra-record.rvm',16,724],['shapes.rvm',16,684],['e3d-forms.rvm',20,956]]){
    const data=fs.readFileSync(new URL('../tests/uxml/'+name,import.meta.url));
    withModel(data,name,(h,s)=>{
      assert.equal(s.node_count,nodes);assert.equal(s.instanced_triangles,triangles);
      if(name==='shapes.rvm'){
        const node=JSON.parse(h.scene_tree_json()).find(n=>n.name==='11 PLATE WITH HOLE');
        const {chunk_index}=JSON.parse(h.instances_json()).find(i=>i.node_id===node.id);
        const p=h.chunk_positions(chunk_index), idx=h.chunk_indices(chunk_index);let area=0;
        for(let i=0;i<idx.length;i+=3){
          const [a,b,c]=[idx[i]*3,idx[i+1]*3,idx[i+2]*3];
          area+=Math.abs((p[b]-p[a])*(p[c+1]-p[a+1])-(p[b+1]-p[a+1])*(p[c]-p[a]))/2;
          const x=(p[a]+p[b]+p[c])/3,y=(p[a+1]+p[b+1]+p[c+1])/3;
          assert.ok(Math.abs(x)>=.1 || Math.abs(y)>=.1,'triangle centroid must not cover hole');
        }
        close([area],[.12],1e-7);
      }
    });
  }
});
test('RVM v3 groups, Z-up, physical dimensions, ATT tags and role filters',()=>{
  const f=makeRvm({count:2,attrs:true,v3:true});
  const h=load_model_bundle(f.bytes,'plant.rvm',['plant.att'],[f.att],null);
  try{
    const s=JSON.parse(h.stats_json());assert.equal(s.instanced_triangles,24);
    close(bounds(h),[499999,4.5,-.5,500004,5.5,.5]);
    const props=JSON.parse(h.node_properties_json(2));
    assert.ok(props.some(p=>p.key==='TAG'&&p.value==='T-1'));
  }finally{h.free();}
  for(const [role,key] of [['OBST','include_obstructions'],['INSU','include_insulation']]){
    const f=makeRvm({role});
    withModel(f.bytes,'role.rvm',(h,s)=>assert.equal(s.instanced_triangles,12),{[key]:true});
    // A completely filtered scene can be valid empty or be explicitly rejected.
    let filtered;
    try{filtered=load_single_file(f.bytes,'role.rvm',JSON.stringify({[key]:false}));}
    catch(err){assert.match(String(err),/empty|geometry|mesh|scene/i);}
    if(filtered){try{assert.equal(JSON.parse(filtered.stats_json()).instanced_triangles,0);}finally{filtered.free();}}
  }
});
test('RVM malformed boundaries, missing END and unmatched group are rejected',()=>{
  const f=makeRvm().bytes;
  const boundary=Buffer.from(f);boundary.writeUInt32BE(28,16);
  assert.throws(()=>load_single_file(boundary,'bad.rvm',null),/offset|EOF|end/i);
  assert.throws(()=>load_single_file(f.subarray(0,-28),'bad.rvm',null),/missing END/i);
  const unclosed=Buffer.from(f);unclosed.writeUInt32BE(88,unclosed.length-56+12); // CNTE -> CNTX (unknown)
  assert.throws(()=>load_single_file(unclosed,'bad.rvm',null),/unclosed CNTB/i);
});
test('FBX 7400 raw and 7500 zlib preserve concave polygon area, normals, indexed UVs and unit scaling',()=>{
  for(const [version,compressed] of [[7400,false],[7500,true]]){
    const f=makeFbx({version,compressed,concave:true,layered:true,unitScale:1});
    withModel(f.bytes,'plant.fbx',(h,s)=>{
      assert.equal(s.unique_triangles,4);
      close(bounds(h),[5000,0,.2,5000.02,.02,.2],1e-6);
      const p=h.chunk_positions(0), idx=h.chunk_indices(0);let area=0;
      for(let i=0;i<idx.length;i+=3){
        const [a,b,c]=[idx[i]*3,idx[i+1]*3,idx[i+2]*3];
        const signed=((p[b]-p[a])*(p[c+1]-p[a+1])-(p[b+1]-p[a+1])*(p[c]-p[a]))/2;
        assert.ok(signed>0);area+=signed;
      }
      assert.equal(area,3);
      close([...h.chunk_normals(0)],Array.from({length:6},()=>[0,0,1]).flat());
      close([...h.chunk_uvs(0)],[0,1,1,1,0,0,1,0,0,1,1,1]);
    },{flip_uv_v:true});
  }
});
test('FBX invalid polygon, unterminated polygon, 64-bit offset overflow and truncated root fail closed',()=>{
  for(const opts of [{invalidIndex:true},{unterminated:true}]){
    assert.throws(()=>load_single_file(makeFbx(opts).bytes,'bad.fbx',null),/polygon|index/i);
  }
  const original=makeFbx().bytes;
  const high=Buffer.from(original);high.writeBigUInt64LE(high.readBigUInt64LE(27)+(1n<<32n),27);
  assert.throws(()=>load_single_file(high,'bad.fbx',null),/offset|addressable/i);
  const wrong=Buffer.from(original);wrong.writeBigUInt64LE(1n,27+16);
  assert.throws(()=>load_single_file(wrong,'bad.fbx',null),/property|offset|record/i);
  assert.throws(()=>load_single_file(original.subarray(0,-25),'bad.fbx',null),/EOF|end|offset/i);
});
