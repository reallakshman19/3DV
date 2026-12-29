import { deflateSync } from 'node:zlib';

export function buildSyntheticGlb() {
  const bin = Buffer.alloc(44);
  const verts = [0, 0, 0, 2, 0, 0, 0, 2, 0];
  verts.forEach((v, i) => bin.writeFloatLE(v, i * 4));
  [0, 1, 2].forEach((idx, i) => bin.writeUInt16LE(idx, 36 + i * 2));

  const jsonObj = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0, 1] }],
    nodes: [
      { name: 'Pipe_A', mesh: 0, translation: [10, 0, 0], extras: { Tag: 'P-101', DN: 150 } },
      { name: 'Pipe_B', mesh: 0, translation: [15, 0, 0] },
    ],
    meshes: [
      {
        name: 'PipeMesh',
        primitives: [{ attributes: { POSITION: 0 }, indices: 1 }],
      },
    ],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 6 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [2, 2, 0] },
      { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
    ],
  };
  let jsonBuf = Buffer.from(JSON.stringify(jsonObj), 'utf8');
  while (jsonBuf.length % 4 !== 0) jsonBuf = Buffer.concat([jsonBuf, Buffer.from(' ')]);

  const totalLen = 12 + 8 + jsonBuf.length + 8 + bin.length;
  const header = Buffer.alloc(12);
  header.write('glTF', 0, 'ascii');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);

  const jHdr = Buffer.alloc(8);
  jHdr.writeUInt32LE(jsonBuf.length, 0);
  jHdr.writeUInt32LE(0x4e4f534a, 4);

  const bHdr = Buffer.alloc(8);
  bHdr.writeUInt32LE(bin.length, 0);
  bHdr.writeUInt32LE(0x004e4942, 4);

  return Buffer.concat([header, jHdr, jsonBuf, bHdr, bin]);
}

export function buildSyntheticFbx7500() {
  const parts = [Buffer.from('Kaydara FBX Binary  \x00\x1a\x00', 'ascii')];
  const ver = Buffer.alloc(4);
  ver.writeUInt32LE(7500, 0);
  parts.push(ver);

  const propStr = (s) => {
    const b = Buffer.from(s, 'utf8');
    const hdr = Buffer.alloc(5);
    hdr[0] = 0x53; // 'S'
    hdr.writeUInt32LE(b.length, 1);
    return Buffer.concat([hdr, b]);
  };
  const propI32 = (v) => {
    const b = Buffer.alloc(5);
    b[0] = 0x49;
    b.writeInt32LE(v, 1);
    return b;
  };
  const propI64 = (v) => {
    const b = Buffer.alloc(9);
    b[0] = 0x4c;
    b.writeBigInt64LE(BigInt(v), 1);
    return b;
  };
  const propF64 = (v) => {
    const b = Buffer.alloc(9);
    b[0] = 0x44;
    b.writeDoubleLE(v, 1);
    return b;
  };
  const propArr = (tag, raw, len) => {
    const deflated = deflateSync(raw);
    const hdr = Buffer.alloc(13);
    hdr[0] = tag.charCodeAt(0);
    hdr.writeUInt32LE(len, 1);
    hdr.writeUInt32LE(1, 5);
    hdr.writeUInt32LE(deflated.length, 9);
    return Buffer.concat([hdr, deflated]);
  };
  const node = (name, props, children, startOffset) => {
    const nameB = Buffer.from(name, 'utf8');
    const propsB = Buffer.concat(props);
    const hdrSize = 25 + nameB.length;
    let cursor = startOffset + hdrSize + propsB.length;
    const childBufs = [];
    for (const c of children) {
      const cb = c(cursor);
      childBufs.push(cb);
      cursor += cb.length;
    }
    const sentinel = children.length ? Buffer.alloc(25, 0) : Buffer.alloc(0);
    const endOffset = cursor + sentinel.length;
    const hdr = Buffer.alloc(25);
    hdr.writeBigUInt64LE(BigInt(endOffset), 0);
    hdr.writeBigUInt64LE(BigInt(props.length), 8);
    hdr.writeBigUInt64LE(BigInt(propsB.length), 16);
    hdr[24] = nameB.length;
    return Buffer.concat([hdr, nameB, propsB, ...childBufs, sentinel]);
  };

  const p70 = (key, typ, vals) => (off) =>
    node('P', [propStr(key), propStr(typ), propStr(''), propStr(''), ...vals], [], off);

  const vertsRaw = Buffer.alloc(12 * 8);
  [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0].forEach((v, i) => vertsRaw.writeDoubleLE(v, i * 8));
  const pviRaw = Buffer.alloc(4 * 4);
  [0, 1, 2, ~3].forEach((v, i) => pviRaw.writeInt32LE(v, i * 4));

  const rootChildren = [
    (off) =>
      node(
        'GlobalSettings',
        [],
        [
          (o2) =>
            node(
              'Properties70',
              [],
              [
                p70('UnitScaleFactor', 'double', [propF64(100)]),
                p70('UpAxis', 'int', [propI32(1)]),
              ],
              o2
            ),
        ],
        off
      ),
    (off) =>
      node(
        'Objects',
        [],
        [
          (o2) =>
            node(
              'Geometry',
              [propI64(101), propStr('PumpGeo\x00\x01Geometry'), propStr('Mesh')],
              [
                (o3) => node('Vertices', [propArr('d', vertsRaw, 12)], [], o3),
                (o3) => node('PolygonVertexIndex', [propArr('i', pviRaw, 4)], [], o3),
              ],
              o2
            ),
          (o2) =>
            node(
              'Model',
              [propI64(102), propStr('PumpBody\x00\x01Model'), propStr('Mesh')],
              [
                (o3) =>
                  node(
                    'Properties70',
                    [],
                    [p70('Lcl Translation', 'Lcl Translation', [propF64(5), propF64(0), propF64(0)])],
                    o3
                  ),
              ],
              o2
            ),
        ],
        off
      ),
    (off) =>
      node(
        'Connections',
        [],
        [
          (o2) => node('C', [propStr('OO'), propI64(102), propI64(0)], [], o2),
          (o2) => node('C', [propStr('OO'), propI64(101), propI64(102)], [], o2),
        ],
        off
      ),
  ];

  let offset = 27;
  for (const builder of rootChildren) {
    const b = builder(offset);
    parts.push(b);
    offset += b.length;
  }
  parts.push(Buffer.alloc(25, 0));
  return Buffer.concat(parts);
}
