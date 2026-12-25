#!/usr/bin/env bash
# Rebuilds src/games/valorant/reader.wasm. Needs git and Rust (https://rustup.rs).
set -euo pipefail
cd "$(dirname "$0")"

commit=25138e6acfc5f8af96849f84c0024b5e322dd6c5
if [ ! -d vendor/vrfkit ]; then
  # Work in a temporary folder, so a failed download or patch is not mistaken for a finished one.
  rm -rf vendor/partial
  git clone https://github.com/yakisoba0728/vrfkit vendor/partial
  git -C vendor/partial checkout --quiet "$commit"
  git -C vendor/partial apply "$PWD/vrfkit-browser.patch"
  mv vendor/partial vendor/vrfkit
fi

# Keep the paths of the computer that built it out of the file.
export RUSTFLAGS="--remap-path-prefix=$HOME=~ --remap-path-prefix=$PWD=."

rustup target add wasm32-unknown-unknown
cargo build --release --locked --target wasm32-unknown-unknown
cp "${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/release/valorant_reader.wasm" ../../src/games/valorant/reader.wasm
ls -l ../../src/games/valorant/reader.wasm
