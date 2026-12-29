# cad-engine — Modular Rust + WASM 3D Scene Engine (GLB / RVM / FBX)

Compiler-style Intermediate Representation (IR) workspace where format frontends (`fmt-glb`, `fmt-rvm`, `fmt-fbx`) all emit one shared canonical **Scene IR** (`scene-ir`). Geometry processing (`geom-kernel`), `f64` world-origin recentering, instanced GPU packing (`gpu-packer`), CLI inspection (`engine-cli`), and the WebAssembly Worker bridge (`engine-wasm`) are shared across every format.

## Module Roadmap

| Milestone | Scope | Status |
| :--- | :--- | :--- |
| **Module 1** | Workspace scaffolding, `io-core`, `scene-ir`, `geom-kernel`, `gpu-packer`, **`fmt-glb`**, `engine-core`, `engine-wasm`, `engine-cli`, TypeScript Web Worker | Done |
| **Module 2** | **`fmt-rvm`** binary parser (v1–v3), `.att`/`.txt` attribute loader, Z-up → Y-up conversion, **`geom-kernel::primitives`** (9 parametric tessellators) + `FacetGroup` ear-clipping | Done |
| **Module 3 (This Archive)** | **`fmt-fbx`** pure-Rust binary FBX 7.1–7.7 decoder (`raw.rs` 32/64-bit record switch + bounded zlib), `Objects`/`Connections`/`Definitions`/`Properties70`, full `f64` pivot & `Geometric*` transform stacks (`transform.rs`), `GlobalSettings` axis/unit normalization, and mesh/layer/n-gon extraction (`geometry.rs`) | Done |
| **Module 4** | Runnable Vite + TypeScript + Three.js browser 3D viewer in `web/` | Planned |

## Quick Start

```bash
# Run all workspace unit & round-trip tests (GLB, RVM+.att, FBX 7.4 & 7.5 zlib, primitives)
cargo test --workspace

# Inspect any .glb, .rvm (+.att), or .fbx file natively
cargo run -p engine-cli -- path/to/model.fbx
cargo run -p engine-cli -- path/to/plant.rvm path/to/plant.att

# Build WebAssembly + TypeScript bindings into ../rust-viewer/wasm
./scripts/build-wasm.sh
```

## Viewer integration and scope

The Rust viewer is a geometry-only preview, not a StageModel or engineering
UXML conversion pipeline. It does not certify texture, animation, unsupported
primitives or full FBX/glTF feature fidelity. Stage-only tools are disabled
while the Rust scene owns the canvas. Select **Open UXML / Staged JSON**,
**Open RVM** (original JavaScript pipeline), or **Load Sample** to return.

Build from this directory with the committed Cargo.lock and the matching
wasm-bindgen CLI version recorded in the lockfile. Run `cargo test --workspace
--locked` and from the repository root run `npm test` and
`node --test tests/rust-cad-engine-wasm.test.mjs`.
