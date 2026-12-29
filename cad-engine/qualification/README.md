# CAD/WASM qualification — 29 December 2026

Scope: the Rust CAD viewer added by PR #17 (base commit `18c2e90a2d5d9d1aead3060e94c096099127a583`).
This is software regression and synthetic plant-scale qualification, not general CAD-format certification or customer-model acceptance.

## Build and acceptance

- Rust toolchain and wasm-bindgen CLI are pinned by `rust-toolchain.toml` and `Cargo.lock`; Binaryen 125 is mandatory for release builds. The release keeps GLB/glTF, RVM+ATT and binary FBX and the panic hook.
- Build from `cad-engine`: install the matching wasm-bindgen CLI, then `npm install --prefix /tmp/cad-tools --no-save binaryen@125.0.0` and run `WASM_OPT=/tmp/cad-tools/node_modules/binaryen/bin/wasm-opt bash scripts/build-wasm.sh`.
- Raw WASM budget 650,000 bytes; gzip level 9 budget 255,000 bytes. GitHub CI rebuilds the release from source independently and runs the qualification tests against both the rebuilt and committed artifacts, plus native Rust, Stage and browser gates.
- `npm test` includes the qualification assertions. Run `npm run benchmark:cad -- --out measurements.json`, or `--wasm /path/to/baseline.wasm` to compare a compatible baseline API. Use `--case NAME` and `--trials N` for isolated repeats.
- For the browser gate use the pinned Playwright and Three.js versions in the workflow: `node tests/rust-cad-browser.mjs --industrial` (set `NODE_PATH`, `THREE_PACKAGE_ROOT`, optionally `CHROMIUM_PATH` and `CAD_BROWSER_REPORT`).

## Geometry and malformed-input checks

| Format | Qualified cases |
| --- | --- |
| GLB / glTF 2.0 | Shared meshes; exact floating-origin bounds at 500 km offset; default-scene isolation and hierarchy transforms; unindexed triangle strip/fan; sparse positions and malformed sparse indices/offset; explicit buffer and index failures; material factors. Existing tests cover external/inline buffers, extras and cycles. |
| RVM + ATT | Four repository RVM fixtures (including unknown record, all 14 shapes and tags); 400 mm square plate minus 200 mm square hole = 0.12 m²; generated v3 groups, role filtering, Z-up transform, exact box dimensions, ATT matching, malformed chunk and group termination; 20,000 cylinders. |
| Binary FBX | 7400 and 7500 record headers; raw and zlib arrays; concave polygon area and winding, indexed UVs, normals, centimetre-to-metre scaling; invalid polygon/index, property boundary, 64-bit offsets and root truncation. |

### Benchmark design

All large input files are deterministic **generated** models (no customer projects or proprietary CAD data). The workload matrix distinguishes drawn triangles from unique tessellated geometry:

- GLB shared: 25,000 nodes, 2,400,000 drawn triangles, 96 unique triangles.
- GLB geometry-heavy: 5,000 distinct mesh assets (repeated source accessor data), 1,920,000 unique/drawn triangles.
- RVM: 20,000 cylinders with ATT tags, 1,600,000 unique/drawn triangles (80 triangles per cylinder at current tessellation defaults).
- FBX shared: 20,000 instances, 1,920,000 drawn triangles, 96 unique triangles.
- FBX geometry-heavy: 50,000 boxes in one mesh, two instances, 600,000 unique and 1,200,000 drawn triangles.

Each case asserts node, mesh, instance and triangle counts and extracts all geometry buffers, nodes, instance matrices and chunk metadata. The measured interval starts after fixture generation and excludes network/file-system transfer. Import includes tessellation and GPU packing; extraction includes JS API copies and JSON parsing. The report includes 3 samples and their median, raw/gzip bytes, packed bytes and process RSS and WASM linear-memory size (observed, not true peak; memory can remain grown between cases). Browser timings measure upload to correct ready status plus two animation frames on a software-rendered headless Chromium session, not FPS, GPU memory, or a production hardware guarantee.

### Remaining limitations

No large real exported industrial GLB/FBX/RVM projects were supplied. The four RVM repository fixtures are small. Texture rendering, animation/skinning, Draco/meshopt and arbitrary glTF extensions; ASCII FBX, vendor-specific FBX transform inheritance/material variants and exporter coverage; additional AVEVA format variants and complex real plant assemblies are not certified. A large-model browser load does not demonstrate interactive frame-rate performance; the viewer currently creates individual Three.js meshes per draw instance. Exact binary reproducibility across build hosts is not claimed; the independently rebuilt artifact has to satisfy the same semantic/size checks. Timing comparisons are descriptive, not deterministic merge thresholds.
