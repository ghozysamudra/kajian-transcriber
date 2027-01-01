#!/usr/bin/env bash
# Builds the speech engine to WebAssembly: ../public/engine/kajian-engine.{relaxed,simd}.wasm
# Needs git, and Rust with the wasm32-unknown-unknown target. The built files are part of the project, so this is only
# needed after changing the engine.
set -euo pipefail
cd "$(dirname "$0")"

repo=https://github.com/dkaraush/tinyasr
commit=c2e03f26442ab2e4b9e14c3919a85eede2f86d84
out=../public/engine

if [ ! -d vendor/tinyasr ]; then
  # Only the source: the repository also holds more than 1 GB of models.
  git init -q vendor/tinyasr
  git -C vendor/tinyasr remote add origin "$repo"
  git -C vendor/tinyasr sparse-checkout set src include
  git -C vendor/tinyasr fetch -q --depth 1 --filter=blob:none origin "$commit"
  git -C vendor/tinyasr checkout -q FETCH_HEAD
  git -C vendor/tinyasr apply "$PWD/patches/word-confidence.patch" # how sure each word is
  git -C vendor/tinyasr apply "$PWD/patches/second-reading.patch" # Arabic words corrected by src/phrases.rs
fi

mkdir -p "$out"
build() { # name, target features
  RUSTFLAGS="-C target-feature=$2" cargo build --release --locked --target wasm32-unknown-unknown --target-dir "target/$1"
  cp "target/$1/wasm32-unknown-unknown/release/kajian_engine.wasm" "$out/kajian-engine.$1.wasm"
}
# Relaxed SIMD is faster where the browser has it; plain SIMD is for the others.
build relaxed +simd128,+relaxed-simd &
relaxed=$!
build simd +simd128
wait "$relaxed"
ls -l "$out"
