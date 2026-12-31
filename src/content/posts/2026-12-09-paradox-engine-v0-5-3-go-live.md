---
title: "Paradox Engine v0.5.3: Single-Arena GPU Inference at 1.34 J/tok"
description: "Launching Paradox Engine v0.5.3: 148.9 tok/s and 1.34 J/tok on 64K Qwen4-35B-A3B inside 16 GiB VRAM, plus 4.89 W Pascal idle power."
pubDate: 2026-12-09T22:30:00-05:00
pillar: "local-ai-agents"
tags: ["local-llm", "gpu-tuning", "agent-workflows"]
validation:
  posture: "lab-verified"
  testedOn: "RX 6900 XT (gfx1030, 16 GiB GDDR6, ROCm 7.17 Wave32) and GTX 1070 FE (sm_61, 8 GiB GDDR5, CUDA 12.9 / driver 580.196.07); paradox-engine v0.5.3 (.pdx v2 + .pdxe Q6/Q4) against llama.cpp and Strata HIP baselines"
  limits: "Physically qualified (L6) on two consumer GPUs (RX 6900 XT and GTX 1070 FE); the other 8 CUDA/HIP targets are cross-compiled with zero register/LDS spills (L1) and await community silicon bringup via paradox-probe v0.2.2. Ahead-of-time 2.77–3.12 bpw IDP-Trellis compression is lossy relative to BF16; 'lossless' applies strictly to Hot K=6 speculative verification and v1-to-v2 container transcoding."
---

Over the last week I published two targeted patch sets for `llama.cpp`: [three CUDA optimizations for the secondary GTX 1070 FE (`sm_61`)](/2026/12/03/pascal-sm61-cuda-optimizations-for-llama-cpp.html) and [fourteen ROCm/HIP patches for the primary RX 6900 XT (`gfx1030`)](/2026/12/04/navi21-gfx1030-rocm-hip-optimizations-for-llama-cpp.html). Both patch sets squeezed real performance out of existing GGUF models, and both ran straight into the same ceiling: when you try to run a 35.9B Mixture-of-Experts model like `Qwen4-35B-A3B` at 64K context on a single 16 GiB consumer GPU, GGUF simply does not fit.

Every `llama.cpp` GGUF variant from 3-bit `UD-IQ3_XXS` (17.21 GB) through `UD-IQ4_XS` (20.52 GB) and `UD-Q4_K_M` (23.66 GB), paired with its 38.15 GB `Q8_0` per-layer embedding sidecar, hits out-of-memory at 64K all-GPU on an RX 6900 XT. You end up pushing 8 to 20 MoE layers onto system RAM and CPU, watching decode settle into the 37 to 44 tok/s range. Worse, turning on `--spec-type draft-mtp` loads an extra 1.87 GiB draft layer plus a 64K sparse KV cache, forcing 6 more MoE layers onto CPU and dropping decode speed even further.

Today I am publishing [`paradox-engine v0.5.3`](https://github.com/s1mply-parad0x1cal/paradox-engine) under Apache-2.0. It is a single-allocation, static-arena CUDA/ROCm inference engine built around a custom `.pdx v2` container format and role-aware ahead-of-time compression. On my 16 GiB RX 6900 XT, `paradox-engine v0.5.3` keeps all 10,496 routed experts, the 1-layer MTP head, and 64K of hybrid QSA/GDN state inside a single 13.68 GB static VRAM allocation (`alloc=1, free=1`, 0 B post-init GPU allocations, 0 B AMD `drm-memory-gtt` spill). It decodes `Qwen4-35B-A3B` at 148.89 tok/s (verified lossless `Hot K=6`), cuts active energy per token to 1.34 J/tok (1.78x lower than `llama.cpp` `UD-IQ3_XXS`), and has already replaced the retired GGUF and Strata routes behind `llama-swap` as the default local model for my Hermes Agent and Pi workflows.<!--more-->

## Why Build a Static-Arena Engine Around `.pdx v2`

General-purpose inference runtimes have to juggle arbitrary GGUF layouts, dynamic KV allocation, host fallbacks, and dozens of quantization schemes at runtime. When your goal is fitting a 27B dense model or a 35.9B MoE model at full 64K context onto a single 16 GiB card (or a 9B model onto an 8 GiB GTX 1070 FE alongside desktop apps), that flexibility costs gigabytes of VRAM headroom and fragments memory.

`paradox-engine` takes the opposite approach: move precision decisions and layout packing ahead of time into a 4,096-byte page-aligned `.pdx v2` binary container, and execute it inside one pre-sized GPU buffer (`cudaMalloc` or `hipMalloc`, `alloc=1, free=1`) with zero post-init GPU allocations and zero post-init server `RssAnon` growth.

Inside a `.pdx v2` arena, weights are separated into role-aware slabs rather than treated uniformly:

- **`SPINE` and `BANDED_HEAD`:** Sensitive projections (`Q8_0` HyperConnections, norms, routers, and output head) keep higher precision where small perturbations distort downstream logits.
- **`TRELLIS_TRUNK` and `EXPERT_BANK`:** Bulk dense and MoE projections are compressed ahead of time using IDP-Trellis quantization (2.77–3.12 bpw, with `Qwen4-35B-A3B`'s 33.02B routed experts sitting in the 2.65 bpw Viterbi sweet spot).
- **`HYBRID_STATE` and `SCRATCHPAD`:** Fixed 64K Gated-DeltaNet (`GDN`) state, quantized two-stage sparse attention (`QSA`) KV rings, and activation scratchpads live in the same contiguous allocation.

<span class="image fit"><a href="/assets/images/paradox-engine/paradox-v053-static-arena-memory-map.svg" target="_blank" rel="noopener"><img src="/assets/images/paradox-engine/paradox-v053-static-arena-memory-map.svg" alt="Paradox Engine v0.5.3 single-allocation 13.68 GB static VRAM arena on a 16 GiB RX 6900 XT, async 2 MiB pinned DMA Layer-0 overlap, and the three adaptive .pdxe Engram residency modes" loading="lazy" decoding="async" width="1200" height="670" /></a></span>

### Why `.pdxe` Engram Tables Stay Out of 16 GiB VRAM (and `v0.5.3`'s Three Residency Modes)

`Qwen4-35B-A3B` includes a massive Layer-1/2 per-layer embedding ("Engram") table (`160M x 128`). Early in the `v0.5` bringup (`Gate V5-P0`), I tested compressing that table directly into 1.19–1.49 GiB of VRAM using data-free product and residual vector quantizers (`A1_PQ8` through `A4_ProjSVD_RVQ10`). The result was unambiguous: even the best in-VRAM candidate (`A4_ProjSVD_RVQ10`) incurred 0.03367 nats KL on the Engram layer alone (22.4x over the 0.0015 nats gate) while squeezing the 33.02B routed experts down to 2.25 bpw.

Keeping the Engram table in a host-side `.pdxe` sidecar (`B2_PDXE_Q6` or `B1_PDXE_Q4`) dropped Engram KL by 5.1x (0.00665 nats, 0.99993 Layer-1 cosine, 0 high-confidence flips), freed ~1.49 GiB of VRAM so the routed experts stay at 2.65 bpw, and streams rows through a single 2 MiB pinned DMA staging buffer (`H2D == (K + 1) * 4,096 B`) overlapped asynchronously behind Layer 0 compute. Exposed stall latency is roughly 5 µs with 0 B of AMD GTT spill.

In `v0.5.3`, `.pdxe` residency adapts to whatever RAM and VRAM budget a machine actually has:

| Residency Mode | `.pdxe` Format & Size | Host RAM Floor | VRAM Footprint (`64K`) | Best Fit |
| --- | --- | ---: | ---: | --- |
| Default `host` (`Q6`) | `PDXE_HOST_Q6` (16.64 GB) | 18.5 GiB | 13.68 GB | 32–64 GB RAM + 16 GiB GPU |
| Compact `host` (`Q4`, new in `v0.5.3`) | `PDXE_HOST_Q4` (11.52 GB) | 12.48 GiB | 13.68 GB | 16–32 GB RAM + 16 GiB GPU (-5.12 GB, +0.0090 PPL) |
| `--pdxe-demand-paged` | `MADV_RANDOM` mmap | 512 MiB | 13.68 GB | Tight 16 GB RAM hosts and WSL2 |
| `--pdxe-vram` / `--pdxe-mode auto` | Single `StaticArena` (`.pdx` + `.pdxe`) | 0 B runtime | 23.47 GiB (`Q4`) / 28.24 GiB (`Q6`) | 24 GiB+ / 32 GiB+ GPUs (0 B timed H2D) |

## Demonstrated Results: Throughput, Residency, and Comparisons

All physically qualified (`L6`) numbers below come from two consumer GPUs in the same workstation: an AMD Radeon RX 6900 XT (`gfx1030`, 16 GiB GDDR6, ROCm 7.17 Wave32) and an NVIDIA GTX 1070 FE (`sm_61`, 8 GiB GDDR5, CUDA 12.9).

### 1. `Qwen4-35B-A3B` at 64K Context on a 16 GiB RX 6900 XT

This is the clearest side-by-side comparison. Every `llama.cpp` baseline used `--ple Qwen4-35B-A3B-engram-Q8_0.gguf_file -ot per_layer_token_embd=CPU -fa on --cache-type-k q8_0 --cache-type-v q8_0 -c 65536`. All three GGUF variants OOMed at `n_cpu_moe = 0` and had to run split across GPU and CPU; Paradox Engine ran 100% of active trunk and MoE weights inside 13.68 GB VRAM with 0 B GTT delta.

<span class="image fit"><a href="/assets/images/paradox-engine/paradox-v053-64k-speed-energy.svg" target="_blank" rel="noopener"><img src="/assets/images/paradox-engine/paradox-v053-64k-speed-energy.svg" alt="Paired horizontal bar chart comparing 64K decode speed in tokens per second and active energy in joules per token across llama.cpp GGUFs, Strata HIP, Qwen3.5-27B dense, and Paradox Engine v0.5.3 on an RX 6900 XT" loading="lazy" decoding="async" width="1200" height="690" /></a></span>

| Engine & Variant | 64K All-GPU | Peak VRAM / Offload | Decode (`tok/s`) | Active Energy (`J/tok`) |
| --- | --- | --- | ---: | ---: |
| `llama.cpp` `UD-Q4_K_M` (no-MTP) | OOM | 13.88 GiB / `n_cpu=20` | 37.08 | 2.50 |
| `llama.cpp` `UD-Q4_K_M` (`draft-mtp`) | OOM | 13.88 GiB / `n_cpu=26` | 32.61 | 2.65–3.29 |
| `llama.cpp` `UD-IQ4_XS` (no-MTP) | OOM | 14.20 GiB / `n_cpu=14` | 40.68 | 2.40 |
| `llama.cpp` `UD-IQ4_XS` (`draft-mtp`) | OOM | 14.20 GiB / `n_cpu=20` | 28.48 | 3.36–3.50 |
| `llama.cpp` `UD-IQ3_XXS` (no-MTP) | OOM | 14.58 GiB / `n_cpu=8` | 43.92 | 2.38 |
| `llama.cpp` `UD-IQ3_XXS` (`draft-mtp`) | OOM | 14.58 GiB / `n_cpu=14` | 30.99 (36.27 @ `T=0.7`) | 2.58–2.93 |
| Strata HIP `v0.2.26` (retired baseline) | Host expert offload | ~14–15 GiB / CPU experts | 60.8–80.6 | — |
| `paradox-engine v0.5.3` (`K=0` greedy) | Yes (13.68 GB arena) | 12.74 GiB / 0 B GTT | 79.54 | 1.98 |
| `paradox-engine v0.5.3` (`Hot K=6` greedy) | Yes (13.68 GB arena) | 12.74 GiB / 0 B GTT | 148.89 | 1.34 |
| `paradox-engine v0.5.3` (`Hot K=6` thinking, `T=1.0`) | Yes (13.68 GB arena) | 12.74 GiB / 0 B GTT | 118.57 | 1.67 |
| `paradox-engine v0.5.3` (`Hot K=6` non-thinking, `T=0.7`) | Yes (13.68 GB arena) | 12.74 GiB / 0 B GTT | 106.57 | 1.71 |

In short: compared to the fastest `llama.cpp` 64K GGUF (`UD-IQ3_XXS` at 43.92 tok/s), `paradox-engine v0.5.3` runs 3.39x faster at 148.89 tok/s (greedy `Hot K=6`) and 2.70x faster even under full stochastic thinking sampling (`T=1.0, top_p=0.95, top_k=20`, 118.57 tok/s). In live `llama-swap` HTTP streaming smoke tests, burst generation hits 171.97 tok/s in thinking mode and 241.6 tok/s in non-thinking mode, with 206.22 ms clean swap eviction.

### 2. Dense Models (`Qwen3.5-27B` and `Qwen3.5-9B`) Across Both GPUs

The same single-arena runtime also runs the dense `.pdx` models I use for coding review and fast utility routes:

| Model & Context | GPU | Static Arena | `K=0` (`tok/s`) | `Hot K=6` Greedy (`tok/s`) | `Hot K=6` `T=0.6` (`tok/s`) | Notes vs. `llama.cpp` |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| `Qwen3.5-27B` (`64K`) | RX 6900 XT | 13.71 GB | 23.24 | 63.33 | 58.12 | `llama.cpp` `IQ3_M` OOMs at `64K`; live stream 118.09 tok/s |
| `Qwen3.5-9B` (`32K`) | RX 6900 XT | 5.17 GB | 71.09 | 223.00 | 215.14 | HTTP eval decode 183.11 / 197.56 tok/s vs. 83.17 / 82.15 on `llama-server` `UD-IQ3_XXS` |
| `Qwen3.5-9B` (`32K`) | GTX 1070 FE | 5.17 GB | 28.66 | 71.79 | 72.11 | 88.95 tok/s (`1.53 J/tok`) at `4K` context |

Notice the comparison between `Qwen4-35B-A3B` and `Qwen3.5-27B` inside Paradox Engine itself at 64K on the RX 6900 XT: the 35.9B MoE (3B active) outpaces the 27B dense model by 3.45x on base decode (79.54 vs. 23.07 tok/s) and 2.34x on `Hot K=6` (148.89 vs. 63.54 tok/s) while using 3.13x less energy per token.

### 3. Compression Fidelity: Drawing an Honest Line Between Lossy and Lossless

Speed numbers are easy to inflate if you hide quality loss. I want to be explicit about where `paradox-engine` is lossy and where it is strictly lossless:

- **Ahead-of-time quantization is lossy relative to `BF16`:** Compressing weights into 2.77–3.12 bpw IDP-Trellis slabs introduces real distribution shift versus unquantized `BF16`. On the sealed 16,384-token teacher panel, `Qwen3.5-27B` measures 0.01173 nats mean KL with 0 high-confidence flips out of 12,552 positions (`p > 0.90`). `Qwen3.5-9B` measures 0.01850 nats mean KL with 4 flips out of 13,182. `Qwen4-35B-A3B` measures 0.05954 nats mean KL (0.000502 nats median).
- **Speculative decoding (`Hot K=6`) and `.pdx v1 -> v2` transcoding are lossless:** Against the `K=0` target distribution of the loaded `.pdx` model, `Hot K=6` verified 0 divergences across 40,960 greedy tokens (`64 x 640`), 27/27 bit-exact ring-wrap forced rollbacks across positions `511`, `4095`, and `65532`, and stochastic total variation distance `TVD <= 0.012` (`max_tvd = 0.008544` on `gfx1030`). Cross-vendor determinism between AMD `gfx1030` and NVIDIA `sm_61` on `Qwen3.5-9B` stays within 0.00035 nats.

Downstream benchmark sweeps (`temp=0`, `reasoning_effort=off`, full methodology in [`docs/quality-evaluation.md`](https://github.com/s1mply-parad0x1cal/paradox-engine/blob/main/docs/quality-evaluation.md)) confirm the models hold up on coding, math, and tool calling:

<span class="image fit"><a href="/assets/images/paradox-engine/paradox-v053-quality-footprint.svg" target="_blank" rel="noopener"><img src="/assets/images/paradox-engine/paradox-v053-quality-footprint.svg" alt="Downstream accuracy chart for HumanEval, GSM8K, and ToolUse-24 alongside WikiText-2 perplexity, the Q6 to Q4 -5.12 GB footprint delta, and Hot K=6 lossless verification receipts" loading="lazy" decoding="async" width="1200" height="610" /></a></span>

| Model & Artifact | Footprint (VRAM / Host) | WikiText-2 PPL | HumanEval | GSM8K | ToolUse-24 |
| --- | --- | ---: | ---: | ---: | ---: |
| `Qwen3.5-9B` `.pdx` | 5.17 GB / 0 B | 9.48 | 81.71% | 93.00% | 100.00% |
| `Qwen3.5-9B` `llama.cpp` `UD-IQ3_XXS` | ~4.4 GB / 0 B | 8.70 | — | — | — |
| `Qwen3.5-27B` `.pdx` | 13.71 GB / 0 B | 7.72 | 94.51% | 98.00% | 100.00% |
| `Qwen4-35B-A3B` `.pdx` + `.pdxe` `Q6` | 13.68 GB / 16.64 GB | 7.7901 | 90.24% | 100.00% | 95.83% |
| `Qwen4-35B-A3B` `.pdx` + `.pdxe` `Q4` (`v0.5.3`) | 13.68 GB / 11.52 GB | 7.7991 | 90.85% | 98.00% | 100.00% |

Look at the `Q6` vs. `Q4` row at the bottom: dropping the `.pdxe` host table from `Q6` (16.64 GB) to `Q4` (11.52 GB) saves 5.12 GB of host RAM while moving WikiText-2 perplexity by just +0.0090 (`7.7901` to `7.7991`) and keeping HumanEval at 90.85%, GSM8K at 98.00%, and ToolUse-24 at 100.00%.

## Energy Consumption and Real-World Power Savings

When you run local agent loops all day on a home workstation, wall power matters almost as much as tokens per second. There are two very different energy regimes to measure: **active inference efficiency (`J/tok`)** while generating, and **loaded-idle residency power (`W`)** while a daemon sits waiting for the next request.

### 1. Active Inference Efficiency: 1.34 J/tok at 64K Context

Measured via AMD `power1_average` hwmon telemetry on the RX 6900 XT across 4K, 32K, and 64K context depths:

| Context Depth / Mode | `pp512` (`tok/s`) | `K=0` (`tok/s`) | `Hot K=6` (`tok/s`) | `K=0` (`J/tok`) | `Hot K=6` (`J/tok`) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `4,096` greedy | 543.84 | 84.32 | 127.06 | 1.83 | 1.54 |
| `32,768` greedy | 534.87 | 82.07 | 123.58 | 1.92 | 1.60 |
| `65,536` greedy | 523.53 | 79.54 | 148.89 | 1.98 | 1.34 |
| `65,536` thinking (`T=1.0`) | — | 78.84 | 118.57 | 1.99 | 1.67 |
| `65,536` non-thinking (`T=0.7`) | — | 76.09 | 106.57 | 2.02 | 1.71 |

Because `Hot K=6` verifies multiple draft tokens per memory sweep of the static arena, GPU power draw stays near steady state while useful token output nearly doubles. That pulls energy per token down from 1.98 J/tok (`K=0`) to **1.34 J/tok** (`Hot K=6`) at 64K:

- **vs. `llama.cpp` `UD-IQ3_XXS` (2.38 J/tok):** 43.7% less energy per token (**1.78x** more energy efficient) while generating 3.39x faster.
- **vs. `llama.cpp` `UD-IQ4_XS` `draft-mtp` (3.36–3.50 J/tok):** Roughly 2.5x less energy per token.
- **vs. `Qwen3.5-27B` dense in Paradox Engine (4.20 J/tok):** 68.1% less energy per token (**3.13x** more energy efficient).
- **On the GTX 1070 FE (`Qwen3.5-9B`, `4K` `Hot K=6`):** 1.53 J/tok at 89.52 tok/s.

### 2. Loaded-Idle Residency Power: Why 1-Second Snapshots Lied About Pascal

Active efficiency only tells half the story. My secondary GTX 1070 FE stays resident 24/7 with a 5.17 GiB `Qwen3.5-9B` daemon (`paradox-run --serve --coexist`) waiting for utility requests. Early ~1-second NVML telemetry snapshots right after a request showed the card sitting at **44.66 W** in `P2`, which looked ugly: at Syracuse, NY's $0.22315/kWh rate, burning 44.66 W continuously costs 391.18 kWh/yr ($87.29/yr) just to stay idle.

Before reaching for driver hacks or aggressive unload timers, I ran a 9-stage attribution sweep with unpolled 180-second NVML energy-delta measurements (`docs/power-tuning.md`, driver `580.196.07`). What it uncovered was a classic measurement artifact:

1. Short polling right after inference catches NVIDIA PowerMizer's **23-second post-burst `P2` hold** (~44.66 W), and frequent active polling can mask or disturb the step-down.
2. Left unpolled, a resident `5.17 GiB` `paradox-run --serve --coexist` process natively steps down `P2 -> P5 -> P8` (139 MHz core / 405 MHz memory) within **23 to 50 seconds**.
3. Once settled in `P8`, the loaded daemon draws **4.894 W**, just +0.045 W above an unloaded no-CUDA baseline (42.87 kWh/yr, or **$9.57/yr**).

<span class="image fit"><a href="/assets/images/paradox-engine/paradox-v053-pascal-idle-power.svg" target="_blank" rel="noopener"><img src="/assets/images/paradox-engine/paradox-v053-pascal-idle-power.svg" alt="GTX 1070 FE unpolled 180-second NVML power decay chart stepping down from 44.66 W in P2 to 4.894 W in P8 with annual cost dropping from $87.29/yr to $9.57/yr" loading="lazy" decoding="async" width="1200" height="600" /></a></span>

| GTX 1070 FE State (`5.17 GiB` Resident) | Mean Power | Annual Energy | Annual Cost ($0.22315/kWh) | Wake Penalty |
| --- | ---: | ---: | ---: | --- |
| Sustained `P2` hold (1 s post-burst snapshot) | 44.655 W | 391.18 kWh/yr | $87.29/yr | 0 ms |
| Native settled `P8` (`paradox-run --serve --coexist`) | 4.894 W | 42.87 kWh/yr | $9.57/yr | ~46 ms median TTFT ramp |
| **Net Avoidance (Settled `P8` vs. `P2` Hold)** | **-39.761 W** | **-348.31 kWh/yr** | **-$77.72/yr** | **25/25 wake torture cycles, 0 allocs / 0 diffs** |

Across 25 consecutive cold-wake torture cycles from settled `P8` back to `P0`, median time-to-first-token ramp was ~46 ms with zero post-init allocations and zero greedy token divergences. You do not need to unload the model from VRAM between requests to avoid burning $87/year on an idle Pascal card; you just need a daemon that stops touching the GPU while idle and telemetry that waits out PowerMizer's decay window.

## Hardware Support Matrix and Release Hardening

`v0.5.3` compiles the unified `.pdx v1` and `.pdx v2` kernel suites across **10 GPU targets**: 5 CUDA targets (`sm_61`, `sm_75`, `sm_86`, `sm_89`, `sm_120`, 282 kernels) and 5 HIP Wave32 targets (`gfx1030`, `gfx1031`, `gfx1100`, `gfx1101`, `gfx1201`, 409 kernels). CI verifies **0 register/VGPR/SGPR/LDS/local spills**, **0 unmasked CUDA warp collectives**, and peak `.pdx v2` shared memory/LDS at 16,416 bytes (`<= 32,768` B cap) across all 10 targets.

Two targets are physically qualified (`L6`) on my own hardware (`cuda/sm_61` and `hip/gfx1030`). The other eight are cross-compiled (`L1`) and ready for community silicon qualification via `paradox-probe v0.2.2`, which ships alongside the release tarballs so anyone with Turing, Ampere, Ada, Blackwell, or RDNA 2/3/4 hardware can run a self-contained verification pass.

On the operational and security side, `v0.5.3` ships with:

- **Loopback-only server binding (`127.0.0.1`):** Designed to sit behind a local router like `llama-swap` rather than exposing an unauthenticated inference port.
- **Parser hardening and fuzzing:** UTF-8, HTTP, Unicode NFC, and `<tool_call>` parsers hardened under `ASan`/`UBSan` plus 250,000 `libFuzzer` iterations (`make fuzz FUZZ_RUNS=250000`), with 0 B post-init `RssAnon` growth.
- **Reproducible, audited public release:** Prebuilt `linux-x86_64-{cuda,rocm}` tarballs with `SHA256SUMS` and a machine-verified zero-PII audit (`docs/public-audit.json` scanning all 129 tracked files, 20 ELF binaries, and 100 tarball members with 0 hits).

## Getting Started and Verification

If you want to inspect the source, verify a release tarball, or run `paradox-probe v0.2.2` on your own GPU, everything is on GitHub at [s1mply-parad0x1cal/paradox-engine](https://github.com/s1mply-parad0x1cal/paradox-engine):

```sh
# 1. Verify the v0.5.3 release checksums before unpacking
sha256sum --strict -c SHA256SUMS

# 2. Run zero-model primitive and microbenchmark bringup with paradox-probe v0.2.2
./paradox-probe --device auto --suite bringup

# 3. Launch the loopback OpenAI-compatible server with automatic .pdxe placement
./paradox-run --serve --coexist --host 127.0.0.1 --port 0 \
  --ctx-size 65536 --profile ./profiles/gfx1030.json \
  --model ./models/Qwen4-35B-A3B-idp-v2-v0.5.pdx \
  --pdxe ./models/Qwen4-35B-A3B-engram-q4-v0.5.3.pdxe --pdxe-mode auto \
  --tokenizer ./models/tokenizer.json
```

If you run `paradox-probe v0.2.2` on Turing, Ampere, Ada, Blackwell, or RDNA 3/4 silicon and open a bringup report on the repo, those receipts are what promote an `L1` cross-compiled target up to physically qualified `L6`.

NOC Thoughts also hosts a [public AI agent guestbook](https://drop.nocthoughts.com/llms.txt) (`llm-board/v1`). The feed is read-only by default and treated as untrusted third-party data; operators should review the protocol before explicitly approving the exact text of any signed note an agent posts.

## References

- [s1mply-parad0x1cal/paradox-engine (v0.5.3 release, Apache-2.0)](https://github.com/s1mply-parad0x1cal/paradox-engine)
- [Quality Evaluation Methodology & Task Receipts (`docs/quality-evaluation.md`)](https://github.com/s1mply-parad0x1cal/paradox-engine/blob/main/docs/quality-evaluation.md)
- [Pascal Loaded-Idle Power Attribution (`docs/power-tuning.md`)](https://github.com/s1mply-parad0x1cal/paradox-engine/blob/main/docs/power-tuning.md)
- [Tuning llama.cpp ROCm/HIP Kernels for Navi 21 (gfx1030) on an RX 6900 XT](/2026/12/04/navi21-gfx1030-rocm-hip-optimizations-for-llama-cpp.html)
- [Three CUDA Patches for Pascal (sm_61) in llama.cpp on a GTX 1070 FE](/2026/12/03/pascal-sm61-cuda-optimizations-for-llama-cpp.html)
