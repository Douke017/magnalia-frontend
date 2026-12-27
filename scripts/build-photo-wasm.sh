#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p public/local
rustc --edition=2021 --crate-type=cdylib --target wasm32-unknown-unknown \
  -C opt-level=3 -C panic=abort -C strip=symbols -C linker=wasm-ld \
  "$@" wasm/photo.rs -o public/local/photo.wasm
