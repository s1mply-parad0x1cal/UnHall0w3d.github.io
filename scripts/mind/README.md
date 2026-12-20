# Mind replay capture

The full instrument pairs each simulated preset with an offline Qwen3.5-9B
recording in `public/assets/mind/`.

| Preset | Capture key | Module | Output tokens | Last token |
| --- | --- | --- | ---: | ---: |
| T1 slips | t1 | qwen-t1.mjs | 81 | 1158.353 ms |
| Spec decode | spec | qwen-run.mjs | 110 | 1547.693 ms |
| PLL haiku | pll | qwen-pll.mjs | 17 | 370.749 ms |

The model answers are unedited, including the haiku's loose meter.
The homepage preview cycles through the recordings in table order at the
original speed, leaving 2.6 seconds after each run for the pulses to fade.
Opening Mind from the preview selects the displayed recording. Direct visits
start with Spec decode. Reduced motion shows a still frame and skips the cycle.
The Simulated option uses a seeded simulator for editable prompts. No visitor
input is sent to a model.

## Reproduce the capture

Use Paradox Engine v0.8.2 at `a818f1bce58389a3db84b6c11386ea227c48e6da`,
ROCm/HIP on gfx1030, Python 3.11+ and `tokenizers==0.23.3`. Supply the
Qwen3.5-9B-idp-v2-v0.5.1.pdx checkpoint and its tokenizer.json in the same
directory. The exporter checks both SHA-256 digests. From the site root run

```sh
engine="$HOME/Projects/paradox-engine"
model="$HOME/ai_models/paradox-engine/9b"
scratch=$(mktemp -d)
bash scripts/mind/build.sh "$engine" "$scratch/engine"
for preset in t1 spec pll; do
  file="qwen-$preset.mjs"
  if [ "$preset" = spec ]; then file=qwen-run.mjs; fi
  python3 -B scripts/mind/capture.py --preset "$preset" "$engine" "$model" "$scratch/engine" "$scratch/$file"
done
```

This builds a capture runner in a private copy of the engine sources. Inspect
each prompt, answer and trace before copying its module into
`public/assets/mind/`. Timings vary between runs. Refresh the table when
replacing a recording. Run
`npm run validate` and then `node scripts/verify-mind-playwright.mjs`.

## What the data measures

All three captures use greedy K=0 decoding with thinking disabled.
Each sample includes the chosen token
ID, elapsed milliseconds from the start of prefill through GPU readback,
and Shannon entropy in bits over the full next-token vocabulary. Model load,
tokenization and the end marker are excluded. The extra readback per step
makes these instrumented timings unsuitable for throughput benchmarks.

The capture runner checks the mapped argmax against each emitted ID and
computes entropy after generation with a unit-temperature softmax. Raw logits
stay in memory. All three charts share a scale from zero to the highest measured
entropy across the recordings, rounded up to a whole bit. Playback speed changes
wall time only. The ribbons, energy and cluster weights are artistic
interpretations of the signal.
