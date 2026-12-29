#!/usr/bin/env bash
set -euo pipefail

FEATURES="${1:-glb,rvm,fbx,panic-hook}"
OUT_DIR="${2:-../rust-viewer/wasm}"

echo "Building engine-wasm (features: ${FEATURES})..."
RUSTFLAGS="-C target-feature=+simd128" cargo build --locked -p engine-wasm \
  --no-default-features \
  --features "${FEATURES}" \
  --profile wasm-release \
  --target wasm32-unknown-unknown

mkdir -p "${OUT_DIR}"

WB="$(command -v wasm-bindgen || find "${HOME}/.cache/.wasm-pack" -name wasm-bindgen -type f 2>/dev/null | head -n 1)"
if [ -z "${WB}" ]; then
  echo "Error: wasm-bindgen not found in PATH or ~/.cache/.wasm-pack" >&2
  exit 1
fi

EXPECTED_WB="$(awk '/^name = "wasm-bindgen"$/ { getline; gsub(/"/, "", $3); print $3; exit }' Cargo.lock)"
if [ "$("$WB" --version)" != "wasm-bindgen ${EXPECTED_WB}" ]; then
  echo "Error: Cargo.lock requires wasm-bindgen CLI ${EXPECTED_WB}" >&2
  exit 1
fi
echo "Running wasm-bindgen (${WB})..."
"${WB}" target/wasm32-unknown-unknown/wasm-release/engine_wasm.wasm \
  --out-dir "${OUT_DIR}" \
  --target web \
  --typescript

WO="$(command -v wasm-opt || find "${HOME}/.cache/.wasm-pack" -name wasm-opt -type f 2>/dev/null | head -n 1 || true)"
if [ -n "${WO}" ]; then
  echo "Optimizing with wasm-opt (${WO})..."
  "${WO}" "${OUT_DIR}/engine_wasm_bg.wasm" \
    -Oz --enable-simd --strip-debug --strip-producers \
    -o "${OUT_DIR}/engine_wasm_bg.wasm"
else
  echo "Note: wasm-opt (Binaryen) not found; skipping post-optimization."
fi

# Ensure relative './' URL specifier for static ESM import audits
sed -i "s|new URL('engine_wasm_bg.wasm'|new URL('./engine_wasm_bg.wasm'|g" "${OUT_DIR}/engine_wasm.js"

echo "Done! Artifacts written to ${OUT_DIR}"
