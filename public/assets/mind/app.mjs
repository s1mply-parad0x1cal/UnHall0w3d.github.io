/*
 * MIND // full-view controller for /experiments/mind.html
 * Design: Gemini 4 Neon · Build: Claude Opus 5.5
 * Drives one renderer from either the local simulator or an offline decode.
 */
import { createMind, readThemePalette, simulateTrace, playTrace } from "./mind-engine.mjs";
import { replays, bitScale } from "./replays.mjs";

const HANDOFF_KEY = "noc-thoughts.mind-handoff";
const PHASE_LABEL = {
  static: "MIND // STATIC",
  dormant: "MIND // DORMANT",
  ingesting: "MIND // INGESTING",
  resolving: "MIND // RESOLVING",
  decaying: "MIND // DECAYING"
};
const MAX_BARS = 140;

function readHandoff() {
  try {
    const raw = sessionStorage.getItem(HANDOFF_KEY);
    sessionStorage.removeItem(HANDOFF_KEY);
    const snap = raw ? JSON.parse(raw) : null;
    if (snap && typeof snap.at === "number" && Date.now() - snap.at < 30000) return snap;
  } catch {
    /* best-effort */
  }
  return null;
}

function mountMind(root) {
  const $ = (sel) => root.querySelector(sel);
  const stage = $("[data-mind-stage]");
  const canvas = $("[data-mind-canvas]");
  const form = $("[data-mind-form]");
  const input = $("#mind-input");
  const modes = root.querySelectorAll("[data-mind-mode]");
  const speed = $("[data-mind-speed]");
  const note = $("[data-mind-note]");
  const simulationNote = "Your prompt stays in this tab. Timing and entropy are simulated.";
  const measured = $("[data-mind-measured]");
  const presetGroup = $(".mind-presets");
  const presets = presetGroup.querySelectorAll("[data-mind-preset]");
  const transmitBtn = $("[data-mind-transmit]");
  const phaseEl = $("[data-mind-phase]");
  const envEl = $("[data-mind-env]");
  const rateEl = $("[data-mind-rate]");
  const countEl = $("[data-mind-count]");
  const expandBtn = $("[data-mind-expand]");
  const sourceEl = $("[data-mind-source]");
  const driverEl = $("[data-mind-driver]");
  const entropyEl = $("[data-mind-entropy]");
  const labelsEl = $("[data-mind-labels]");
  const ticksEl = $("[data-mind-ticks]");
  const fallbackEl = $("[data-mind-fallback]");
  const trayStatus = root.querySelector("#mind-tray-status");
  const lifecycle = [...root.querySelectorAll(".mind-lifecycle li")];
  const controller = new AbortController();
  const { signal } = controller;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  // Edge ticks for the coordinate void (crisp SVG, never bloomed).
  if (ticksEl && !ticksEl.childElementCount) {
    const ns = "http://www.w3.org/2000/svg";
    const add = (x1, y1, x2, y2) => {
      const l = document.createElementNS(ns, "line");
      l.setAttribute("class", "mind-tick");
      l.setAttribute("x1", x1); l.setAttribute("y1", y1);
      l.setAttribute("x2", x2); l.setAttribute("y2", y2);
      ticksEl.appendChild(l);
    };
    for (let x = 100; x < 1600; x += 100) {
      const len = x % 400 === 0 ? 14 : 7;
      add(x, 0, x, len); add(x, 900, x, 900 - len);
      add(x, 446, x, 454);
    }
    for (let y = 75; y < 900; y += 75) {
      const len = y % 225 === 0 ? 14 : 7;
      add(0, y, len, y); add(1600, y, 1600 - len, y);
      add(796, y, 804, y);
    }
  }

  // Cluster labels (HTML so they stay crisp at any aspect ratio).
  const labels = Array.from({ length: 6 }, (_, i) => {
    const span = document.createElement("span");
    span.className = "mind-label";
    span.textContent = `C${i + 1}`;
    labelsEl?.appendChild(span);
    return span;
  });

  const snapshot = readHandoff();
  let recorded = true;
  let replay = Object.hasOwn(replays, snapshot?.preset) ? replays[snapshot.preset] : replays.spec;
  let trace = null;
  let tokenTimes = [];
  let lastHud = 0;
  let streaming = false;
  let introTimer = 0;
  let inView = true;
  let offline = false;
  let lastPhase = "";
  let currentTrace = null;

  const setStreaming = (on) => {
    streaming = on;
    const action = on ? "Stop ■" : recorded ? (reduced.matches ? "Show run →" : "Play run →") : "Transmit →";
    transmitBtn.dataset.streaming = String(on);
    transmitBtn.textContent = action;
    trayStatus.dataset.action = action;
    speed.disabled = on || reduced.matches;
    speed.closest("label").hidden = reduced.matches;
  };

  const pushBar = ({ e, bits }) => {
    if (!entropyEl) return;
    const bar = document.createElement("span");
    bar.style.height = `${Math.round(recorded ? e * 100 : 8 + e * 92)}%`;
    if (recorded) bar.title = `${bits.toFixed(3)} bits`;
    if (e >= 0.7) bar.className = "is-spike";
    entropyEl.appendChild(bar);
    while (entropyEl.childElementCount > MAX_BARS) entropyEl.firstElementChild?.remove();
  };

  const onFrame = (state, api) => {
    const now = performance.now();
    if (offline || (state.phase !== "static" && state.phase === lastPhase && now - lastHud < 100)) return;
    lastHud = now;
    lastPhase = state.phase;
    const label = PHASE_LABEL[state.phase];
    if (phaseEl.textContent !== label) phaseEl.textContent = label;
    if (trayStatus.textContent !== label) trayStatus.textContent = label;
    envEl.textContent = `Energy ${state.energy.toFixed(2)} · Coherence ${state.coherence.toFixed(2)} · Pulse ${state.entropy.toFixed(2)}`;
    tokenTimes = tokenTimes.filter((t) => now - t < 1000);
    const lastToken = currentTrace?.tokens[state.tokens - 1];
    const elapsed = ((lastToken?.t ?? 0) / 1000).toFixed(2);
    rateEl.textContent = recorded
      ? `TOKEN ${state.tokens}/${replay.tokens.length} · t +${elapsed} s${lastToken ? " · " + lastToken.bits.toFixed(3) + " bits" : ""}`
      : `TOKENS ${state.tokens} · ${tokenTimes.length.toFixed(1)} TOK/S · t +${elapsed} s`;
    countEl.textContent = state.tokens > MAX_BARS
      ? `LAST ${MAX_BARS} OF ${state.tokens}`
      : `${state.tokens} TOKENS`;
    for (const li of lifecycle) li.classList.toggle("is-current", li.dataset.phase === state.phase);
    api.projectClusters().forEach(({ weight }, i) => {
      const text = `C${i + 1} · ${weight.toFixed(2)}`;
      if (labels[i].textContent !== text) labels[i].textContent = text;
      labels[i].classList.toggle("is-active", weight > 0.3);
    });
  };

  const showPoster = () => {
    if (offline) return;
    offline = true;
    clearTimeout(introTimer);
    trace?.cancel({ silent: true });
    trace = null;
    setStreaming(false);
    root.classList.remove("is-mind-live", "is-expanded");
    fallbackEl.hidden = false;
    phaseEl.textContent = "MIND // OFFLINE";
    trayStatus.textContent = "MIND // WEBGL2 UNAVAILABLE";
    trayStatus.dataset.available = "false";
    sourceEl.textContent = "STATIC POSTER";
    form.querySelectorAll("button, textarea, select").forEach((control) => (control.disabled = true));
    controller.abort();
  };

  const mind = createMind(canvas, {
    quality: "full",
    palette: readThemePalette(),
    snapshot,
    onFrame,
    onLost: showPoster
  });
  if (!mind) {
    showPoster();
    return () => {};
  }
  root.classList.add("is-mind-live");
  trayStatus.dataset.available = "true";

  const showStill = () => {
    clearTimeout(introTimer);
    trace?.cancel();
    trace = null;
    setStreaming(false);
    tokenTimes = [];
    entropyEl.replaceChildren();
    currentTrace?.tokens.slice(-MAX_BARS).forEach(pushBar);
    mind.renderStatic({ reduced: true, state: "resolving", trace: currentTrace });
  };

  const syncPlayback = () => {
    if (offline) return;
    setStreaming(streaming);
    if (reduced.matches) {
      if (mind.getState().phase !== "static") showStill();
    } else if (inView && !document.hidden) mind.start();
    else mind.stop();
  };

  // Switching sources or recordings leaves the new selection ready to play.
  const resetSelection = ({ initial = false } = {}) => {
    clearTimeout(introTimer);
    trace?.cancel({ silent: true });
    trace = currentTrace = null;
    tokenTimes = [];
    entropyEl.replaceChildren();
    const source = recorded ? "recorded" : "simulated";
    for (const mode of modes) mode.setAttribute("aria-pressed", String(mode.dataset.mindMode === source));
    input.hidden = recorded;
    presetGroup.setAttribute("aria-label", recorded ? "Recorded prompts" : "Sample prompts");
    $("[data-mind-replay]").hidden = !recorded;
    $("[data-mind-output]").hidden = !recorded;
    measured.hidden = !recorded;
    driverEl.textContent = recorded ? "Recorded" : "Simulated";
    sourceEl.textContent = recorded ? "QWEN · REPLAY" : "SIMULATED";
    $("[data-mind-chart-title]").textContent = recorded ? `Entropy · 0–${bitScale} bits` : "Token entropy";
    for (const button of presets) {
      if (recorded) button.setAttribute("aria-pressed", String(replays[button.dataset.mindPreset] === replay));
      else button.removeAttribute("aria-pressed");
    }
    if (recorded) {
      $("[data-mind-engine]").textContent = replay.engine;
      $("[data-mind-question]").textContent = replay.input;
      $("[data-mind-answer]").textContent = replay.answer;
      $("[data-mind-system]").textContent = replay.system;
      measured.textContent = `${replay.backend} · ${replay.decode}
        · ${replay.promptTokens} prompt tokens · ${replay.tokens[0].t.toFixed(1)} ms to first token.
        Full vocabulary entropy at unit temperature. Timing includes GPU readback. Cluster weights are visual effects.`;
      const seconds = (replay.tokens.at(-1).t / 1000).toFixed(2);
      note.textContent = `Recorded locally · ${replay.tokens.length} tokens in ${seconds} s`;
    } else {
      note.textContent = simulationNote;
    }
    lastHud = -Infinity;
    setStreaming(false);
    if (!initial) mind.reset({ reduced: reduced.matches });
  };

  for (const button of modes) {
    button.addEventListener("click", () => {
      const next = button.dataset.mindMode === "recorded";
      if (next === recorded) return;
      recorded = next;
      resetSelection();
    }, { signal });
  }

  const runTrace = (next) => {
    clearTimeout(introTimer);
    trace?.cancel({ silent: true });
    currentTrace = next;
    // Reserve each bar's slot so previous samples stay put as new ones arrive.
    entropyEl.style.setProperty("--samples", String(Math.min(MAX_BARS, Math.max(1, next.tokens.length))));
    if (reduced.matches) {
      showStill();
      return;
    }
    tokenTimes = [];
    entropyEl.replaceChildren();
    lastHud = -Infinity;
    setStreaming(true);
    trace = playTrace(mind, next, {
      speed: recorded ? Number(speed.value) : 1,
      onToken: (tok) => {
        if (!recorded) tokenTimes.push(performance.now());
        pushBar(tok);
      },
      onDone: () => {
        trace = null;
        setStreaming(false);
        lastHud = -Infinity;
        // The chart can still be visible while the canvas loop is out of view.
        onFrame(mind.getState(), mind);
      }
    });
    onFrame(mind.getState(), mind);
  };

  const transmit = (restart = false) => {
    if (!restart && streaming && trace) {
      trace.cancel();
      trace = null;
      currentTrace = { ...currentTrace, tokens: currentTrace.tokens.slice(0, mind.getState().tokens) };
      setStreaming(false);
      lastHud = -Infinity;
      onFrame(mind.getState(), mind);
      return;
    }
    runTrace(recorded ? replay : simulateTrace(input.value.trim() || input.placeholder || "mind"));
    // A preset or the sticky tray can be reached with the field off screen.
    const rect = stage.getBoundingClientRect();
    if (rect.top < 60 || rect.bottom > window.innerHeight) {
      stage.scrollIntoView({ block: "start", behavior: "instant" });
    }
  };

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    transmit();
  }, { signal });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      transmit();
    }
  }, { signal });
  presets.forEach((btn) => {
    btn.addEventListener("click", () => {
      const preset = replays[btn.dataset.mindPreset];
      if (recorded) {
        if (preset === replay) return;
        replay = preset;
        resetSelection();
        return;
      }
      input.value = preset.input;
      transmit(true);
    }, { signal });
  });
  document.addEventListener("mind:transmit", () => transmit(), { signal });

  const expand = (enabled) => {
    root.classList.toggle("is-expanded", enabled);
    expandBtn.setAttribute("aria-expanded", String(enabled));
    expandBtn.textContent = enabled ? "Collapse ↙" : "Expand ↗";
    stage.scrollIntoView({ block: "start", behavior: "instant" });
  };
  expandBtn.addEventListener("click", () => expand(!root.classList.contains("is-expanded")), { signal });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && root.classList.contains("is-expanded")) expand(false);
  }, { signal });

  const pointerNorm = (event) => {
    const rect = stage.getBoundingClientRect();
    return [((event.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((event.clientY - rect.top) / rect.height) * 2];
  };
  stage?.addEventListener(
    "pointermove",
    (event) => {
      if (reduced.matches || event.pointerType === "touch") return;
      const [nx, ny] = pointerNorm(event);
      mind.setPointer(nx, ny);
    },
    { signal }
  );
  stage?.addEventListener("pointerleave", () => mind.setPointer(0, 0), { signal });
  stage?.addEventListener(
    "pointerdown",
    (event) => {
      if (reduced.matches || event.target.closest("button")) return;
      const [nx, ny] = pointerNorm(event);
      mind.poke(nx, ny);
    },
    { signal }
  );

  const observer =
    "IntersectionObserver" in window
      ? new IntersectionObserver((entries) => {
          inView = entries.some((e) => e.isIntersecting);
          syncPlayback();
        })
      : null;
  observer?.observe(stage);
  document.addEventListener("visibilitychange", syncPlayback, { signal });
  reduced.addEventListener("change", syncPlayback, { signal });
  document.addEventListener(
    "noc-theme-change",
    () => mind.setPalette(readThemePalette()),
    { signal }
  );
  document.addEventListener("astro:after-swap", () => mind.setPalette(readThemePalette()), { signal });

  resetSelection({ initial: true });
  // Keep the homepage pose during the transition, then replay the selected run once.
  if (reduced.matches) runTrace(replay);
  else introTimer = window.setTimeout(() => runTrace(replay), snapshot ? 1400 : 700);
  syncPlayback();

  return () => {
    clearTimeout(introTimer);
    trace?.cancel({ silent: true });
    trace = null;
    controller.abort();
    observer?.disconnect();
    mind.destroy();
    root.classList.remove("is-mind-live");
  };
}

let mountedRoot;
let unmount;
function enterMind() {
  const root = document.querySelector("[data-mind-app]");
  if (!root || mountedRoot === root) return;
  leaveMind();
  unmount = mountMind(root);
  mountedRoot = root;
}
function leaveMind() {
  unmount?.();
  mountedRoot = undefined;
  unmount = undefined;
}

// Astro reuses the evaluated module after replacing the experiment DOM.
if (!window.__nocMindLifecycleBound) {
  window.__nocMindLifecycleBound = true;
  document.addEventListener("astro:before-swap", leaveMind);
  document.addEventListener("astro:page-load", enterMind);
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", enterMind, { once: true });
else enterMind();
