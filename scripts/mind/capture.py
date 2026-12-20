"""Export a fixed, public Qwen prompt as a replay. Requires tokenizers 0.23.3."""

import argparse
import hashlib
import json
import math
import subprocess
import tempfile
from pathlib import Path
from struct import pack

from tokenizers import Tokenizer

MODEL = "Qwen3.5-9B-idp-v2-v0.5.1.pdx"
MODEL_SHA = "effb8ac224083f5ec8b6b809819232eaba09cc15f99c792af3c16b55619bc541"
TOKENIZER_SHA = "5f9e4d4901a92b997e463c1f46055088b6cca5ca61a6522d1b9f64c4bb81cb42"
PRESETS = {
    "t1": (
        "Why would a T1 slip once every seventy-five seconds?",
        "In about 75 words, explain regular frame slips to a network engineer. "
        "Focus on clock drift, the elastic buffer and checking timing sources. "
        "Treat the cadence as a clue, not proof. Plain text, no calculations.",
    ),
    "spec": (
        "Explain speculative decoding to a network engineer.",
        "In about 85 words, explain how a small draft model proposes tokens and a larger target model verifies them in parallel. "
        "Describe what happens at the first rejected token. Use plain text. Avoid analogies.",
    ),
    "pll": (
        "Write a haiku about a PLL finally locking.",
        "Write only three lines of English poetry in a 5-7-5 syllable pattern. "
        "Evoke the moment a phase-locked loop settles into sync. No title or explanation.",
    ),
}


def checked(file, digest):
    with file.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != digest:
            raise ValueError(f"unexpected file digest for {file.name}")
    return file


def capture(engine, model_dir, scratch, preset):
    prompt, system = PRESETS[preset]
    model = checked(model_dir / MODEL, MODEL_SHA)
    tokenizer = Tokenizer.from_file(str(checked(model_dir / "tokenizer.json", TOKENIZER_SHA)))
    # Qwen3.5 single-turn chat format with thinking disabled.
    chat = (f"<|im_start|>system\n{system}<|im_end|>\n"
            f"<|im_start|>user\n{prompt}<|im_end|>\n"
            "<|im_start|>assistant\n<think>\n\n</think>\n\n")
    prompt_ids = tokenizer.encode(chat, add_special_tokens=False).ids
    end_ids = [str(tokenizer.token_to_id(t)) for t in ("<|im_end|>", "<|endoftext|>")]
    with tempfile.TemporaryDirectory() as folder:
        prompt_file = Path(folder) / "input.i32"
        prompt_file.write_bytes(pack(f"<{len(prompt_ids)}i", *prompt_ids))
        result = subprocess.run([
            scratch / "build/v0.8/hip-gfx1030/paradox-run", model,
            engine / "profiles/gfx1030.json", prompt_file, *end_ids
        ], text=True, check=True, stdout=subprocess.PIPE)

    tokens = []
    for line in result.stdout.splitlines():
        if not line.startswith("MIND "):
            continue
        _, token, timestamp, entropy = line.split()
        t, bits = round(float(timestamp), 3), float(entropy)
        if not (math.isfinite(t) and t > (tokens[-1]["t"] if tokens else 0) and 0 <= bits < 18):
            raise ValueError("invalid observation")
        tokens.append({"id": int(token), "t": t, "bits": bits})
    if not tokens:
        raise ValueError("no observations from capture runner")
    return {
        "version": 1, "source": "recorded", "model": MODEL, "modelSha256": MODEL_SHA,
        "engine": "Paradox Engine v0.8.2", "backend": "HIP gfx1030",
        "decode": "greedy, K=0, thinking disabled", "input": prompt,
        "system": system, "promptTokens": len(prompt_ids),
        "answer": tokenizer.decode([item["id"] for item in tokens], skip_special_tokens=False),
        "tokens": tokens,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--preset", choices=PRESETS, default="spec")
    for arg in ("engine", "model_dir", "scratch", "output"):
        parser.add_argument(arg, type=Path)
    args = parser.parse_args()
    recording = capture(args.engine, args.model_dir, args.scratch, args.preset)
    args.output.write_text("export default " + json.dumps(recording, ensure_ascii=False, indent=2) + ";\n", encoding="utf-8")
    print(len(recording["tokens"]), "tokens in", recording["tokens"][-1]["t"], "ms")
