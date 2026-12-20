import spec from "./qwen-run.mjs";
import t1 from "./qwen-t1.mjs";
import pll from "./qwen-pll.mjs";

// A common scale keeps bar heights and pulse strengths comparable across runs.
const recordings = {
  t1: { ...t1, name: "T1 slips" },
  spec: { ...spec, name: "Spec decode" },
  pll: { ...pll, name: "PLL haiku" }
};
const peak = Math.max(...Object.values(recordings).flatMap(run => run.tokens.map(t => t.bits)));
export const bitScale = Math.max(1, Math.ceil(peak));
export const replays = Object.fromEntries(Object.entries(recordings).map(([key, run]) => [
  key, { ...run, key, tokens: run.tokens.map(t => ({ ...t, e: t.bits / bitScale })) }
]));
