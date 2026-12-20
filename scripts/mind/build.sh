#!/usr/bin/env bash
# Build the capture-only CLI in an empty scratch directory, leaving the engine untouched.
set -eu
engine=${1:?path to Paradox Engine v0.8.2}
out=${2:?new build directory}
mkdir "$out"
cp -R "$engine/csrc" "$engine/Makefile" "$out/"
mv "$out/csrc/runtime/runner.cu" "$out/csrc/runtime/paradox-runner.inc"
cp "$(dirname "$0")/capture.cu" "$out/csrc/runtime/runner.cu"
make -C "$out" -j4 PARADOX_BACKEND=hip PARADOX_ARCH=gfx1030 all
