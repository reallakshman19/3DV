// Deterministic, independently constructed fixtures; no product/vendor geometry.
import { deflateSync } from 'node:zlib';

export function encodeGlb(doc, data) {
  const json = Buffer.from(JSON.stringify(doc));
  const j = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)]);
  const bin = Buffer.concat([data, Buffer.alloc((4 - data.length % 4) % 4)]);
  const out = Buffer.alloc(28 + j.length + bin.length);
  out.write('glTF');
  out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(j.length, 12); out.writeUInt32LE(0x4e4f534a, 16);
  j.copy(out, 20); out.writeUInt32LE(bin.length, 20 + j.length);
  out.writeUInt32LE(0x004e4942, 24 + j.length); bin.copy(out, 28 + j.length);
  return out;
}

// A row of axis-aligned closed boxes. Each box has 8 vertices, 6 quads, 12 triangles.
// Winding is outward. The dimensions and expected counts do not depend on the importer.
export function boxMesh(cells = 8) {
  const vertices = [], faces = [], indices = [];
  for (let i = 0; i < cells; i++) {
    const x = i * 2, base = vertices.length / 3;
    vertices.push(x,0,0, x+1,0,0, x+1,1,0, x,1,0, x,0,1, x+1,0,1, x+1,1,1, x,1,1);
    for (const face of [[0,3,2,1],[4,5,6,7],[0,1,5,4],[3,7,6,2],[0,4,7,3],[1,2,6,5]]) {
      const q = face.map(v => base + v);
      faces.push(q);
      indices.push(q[0],q[1],q[2],q[0],q[2],q[3]);
    }
  }
  return { vertices, faces, indices };
}

export function makeGlb({ count = 1, cells = 8, unique = false } = {}) {
  const {vertices,indices} = boxMesh(cells);
  const data = Buffer.alloc(vertices.length*4+indices.length*4);
  vertices.forEach((v,i)=>data.writeFloatLE(v,i*4));
  indices.forEach((v,i)=>data.writeUInt32LE(v,vertices.length*4+i*4));
  const mesh = { primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] };
  const meshes = Array.from({length: unique ? count : 1}, () => mesh);
  const nodes = Array.from({length: count},(_,i)=>({
    name: `GLB_${String(i).padStart(6,'0')}`, mesh: unique ? i : 0,
    translation: [500000 + (i%200)*20, Math.floor(i/200)*3, 20],
  }));
  const doc = { asset:{version:'2.0'}, scene:0, scenes:[{nodes:nodes.map((_,i)=>i)}],
    nodes, meshes, materials:[{pbrMetallicRoughness:{baseColorFactor:[0.25,0.5,0.75,1]}}],
    buffers:[{byteLength:data.length}], bufferViews:[
      {buffer:0,byteOffset:0,byteLength:vertices.length*4},
      {buffer:0,byteOffset:vertices.length*4,byteLength:indices.length*4}
    ], accessors:[
      {bufferView:0,componentType:5126,count:vertices.length/3,type:'VEC3',min:[0,0,0],max:[cells*2-1,1,1]},
      {bufferView:1,componentType:5125,count:indices.length,type:'SCALAR'}
    ] };
  return {bytes:encodeGlb(doc,data),doc,data,expected:{nodes:count,meshes:unique?count:1,triangles:count*cells*12,instances:count}};
}

const beWord = v => { const b = Buffer.alloc(4); b.writeUInt32BE(v); return b; };
const beFloats = a => { const b = Buffer.alloc(a.length*4); a.forEach((v,i)=>b.writeFloatBE(v,i*4)); return b; };
const beString = s => { const text = Buffer.from(s); const words = Math.ceil((text.length+1)/4); const b=Buffer.alloc(words*4); text.copy(b); return Buffer.concat([beWord(words),b]); };
export function makeRvm({count=1, role='PRIM', primitive='box', attrs=false, v3=false}={}) {
  const records=[]; let offset=0;
  const record=(tag,version,...body)=>{
    const payload=Buffer.concat(body), head=Buffer.alloc(28);
    [...tag].forEach((c,i)=>head.writeUInt32BE(c.charCodeAt(0),i*4));
    head.writeUInt32BE(offset+28+payload.length,16); head.writeUInt32BE(1,20); head.writeUInt32BE(version,24);
    offset+=28+payload.length; records.push(head,payload);
  };
  record('HEAD',2,...['qualification','generated fixture','2026','3DV','UTF-8'].map(beString));
  record('MODL',1,beString('PROJECT'),beString('QUALIFICATION'));
  const att=['ACD_AttFile v1.0'];
  for(let i=0;i<count;i++){
    const name=`/RVM_${String(i).padStart(6,'0')}`, x=500000+(i%200)*3, y=Math.floor(i/200)*3, z=5;
    record('CNTB',v3?3:2,beString(name),beFloats([0,0,0]),beWord(1),...(v3?[beWord(0)]:[]));
    const transform=[1,0,0,0,1,0,0,0,1,x,y,z], bbox=[-1,-1,-1,1,1,1];
    if(primitive==='cylinder') record(role,1,beWord(8),beFloats(transform),beFloats(bbox),beFloats([0.4,2]));
    else if(primitive==='sphere') record(role,1,beWord(9),beFloats(transform),beFloats(bbox),beFloats([2]));
    else record(role,1,beWord(2),beFloats(transform),beFloats(bbox),beFloats([2,1,1]));
    record('CNTE',1);
    if(attrs)att.push(`NEW ${name}`,`TYPE := PIPE&end&:TAG := T-${i}`,'END');
  }
  record('END:',1);
  return {bytes:Buffer.concat(records),att:Buffer.from(att.join('\n')+'\n'),expected:{nodes:count+1,meshes:count,instances:count,triangles:primitive==='box'?count*12:undefined}};
}

// Binary FBX record encoder, supporting both header widths and raw/zlib arrays.
export function makeFbx({count=1,cells=8,version=7500,compressed=true,unitScale=100,
  invalidIndex=false,unterminated=false,concave=false,layered=false}={}){
  const wide=version>=7500, headerSize=wide?25:13;
  const prefix=Buffer.alloc(27); prefix.write('Kaydara FBX Binary  \x00\x1a\x00','ascii'); prefix.writeUInt32LE(version,23);
  const word=(tag,v,type)=>{const n=type==='D'||type==='L'?8:4,b=Buffer.alloc(n+1); b[0]=tag.charCodeAt(0);
    if(type==='D')b.writeDoubleLE(v,1); else if(type==='L')b.writeBigInt64LE(BigInt(v),1); else b.writeInt32LE(v,1);return b;};
  const S=s=>{const v=Buffer.from(s),b=Buffer.alloc(5);b[0]=83;b.writeUInt32LE(v.length,1);return Buffer.concat([b,v]);};
  const I=v=>word('I',v,'I'), L=v=>word('L',v,'L'), D=v=>word('D',v,'D');
  const A=(tag,values)=>{
    const width=tag==='d'?8:4, raw=Buffer.alloc(values.length*width);
    values.forEach((v,i)=>tag==='d'?raw.writeDoubleLE(v,i*width):raw.writeInt32LE(v,i*width));
    const payload=compressed?deflateSync(raw):raw, h=Buffer.alloc(13);h[0]=tag.charCodeAt(0);
    h.writeUInt32LE(values.length,1);h.writeUInt32LE(compressed?1:0,5);h.writeUInt32LE(payload.length,9);return Buffer.concat([h,payload]);
  };
  const rec=(name,props=[],children=[])=>({name,props,children});
  const property=(name,type,values)=>rec('P',[S(name),S(type),S(''),S(''),...values]);
  const props=(...ps)=>rec('Properties70',[],ps);
  const {vertices,faces}=concave?{vertices:[0,0,0, 2,0,0, 2,1,0, 1,1,0, 1,2,0, 0,2,0],faces:[[0,1,2,3,4,5]]}:boxMesh(cells);
  const pvi=faces.flatMap(f=>f.map((v,i)=>i===f.length-1?~v:v));
  if(invalidIndex)pvi[0]=999999;
  if(unterminated)pvi[pvi.length-1]=~pvi[pvi.length-1];
  const geom=[rec('Vertices',[A('d',vertices)]),rec('PolygonVertexIndex',[A('i',pvi)])];
  if(layered){
    const uvs=Array.from({length:vertices.length/3},(_,i)=>[i%2,(i>>1)%2]).flat();
    geom.push(rec('LayerElementUV',[I(0)],[rec('MappingInformationType',[S('ByPolygonVertex')]),rec('ReferenceInformationType',[S('IndexToDirect')]),rec('UV',[A('d',uvs)]),rec('UVIndex',[A('i',pvi.map(v=>v<0?~v:v))])]));
    geom.push(rec('LayerElementNormal',[I(0)],[rec('MappingInformationType',[S('AllSame')]),rec('ReferenceInformationType',[S('Direct')]),rec('Normals',[A('d',[0,0,1])])]));
  }
  const objects=[rec('Geometry',[L(100),S('Mesh\x00\x01Geometry'),S('Mesh')],geom)], connections=[];
  for(let i=0;i<count;i++){
    const id=1000+i, x=500000+(i%200)*20, y=Math.floor(i/200)*3;
    objects.push(rec('Model',[L(id),S(`FBX_${String(i).padStart(6,'0')}\x00\x01Model`),S('Mesh')],[props(property('Lcl Translation','Lcl Translation',[D(x),D(y),D(20)]))]));
    connections.push(rec('C',[S('OO'),L(id),L(0)]),rec('C',[S('OO'),L(100),L(id)]));
  }
  const roots=[rec('GlobalSettings',[],[props(property('UnitScaleFactor','double',[D(unitScale)]),property('UpAxis','int',[I(1)]))]),rec('Objects',[],objects),rec('Connections',[],connections)];
  // Compute sizes and offsets once; write into a preallocated buffer. This avoids O(n²) copying.
  function size(node){node.nameBytes=Buffer.from(node.name);node.propertyBytes=Buffer.concat(node.props);node.size=headerSize+node.nameBytes.length+node.propertyBytes.length+node.children.reduce((sum,c)=>sum+size(c),0)+(node.children.length?headerSize:0);return node.size;}
  const out=Buffer.alloc(prefix.length+roots.reduce((sum,n)=>sum+size(n),0)+headerSize);
  prefix.copy(out);
  function write(n,at){
    const end=at+n.size;
    if(wide){out.writeBigUInt64LE(BigInt(end),at);out.writeBigUInt64LE(BigInt(n.props.length),at+8);out.writeBigUInt64LE(BigInt(n.propertyBytes.length),at+16);}
    else{out.writeUInt32LE(end,at);out.writeUInt32LE(n.props.length,at+4);out.writeUInt32LE(n.propertyBytes.length,at+8);}
    out[at+headerSize-1]=n.nameBytes.length;let off=at+headerSize;
    n.nameBytes.copy(out,off);off+=n.nameBytes.length;n.propertyBytes.copy(out,off);off+=n.propertyBytes.length;
    for(const child of n.children)off=write(child,off);
    return end;
  }
  let at=27;for(const root of roots)at=write(root,at);
  return {bytes:out,expected:{nodes:count+1,meshes:1,triangles:count*(concave?4:cells*12),instances:count}};
}
