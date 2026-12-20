/*
 * MIND // full-view controller for /experiments/mind.html
 * Design: Gemini 4 Neon · Build: Claude Opus 5.5
 * Drives the shared engine at "full" quality from a labeled, simulated prompt
 * box. A recorded decode trace can replace simulateTrace() later (same format).
 */
import { createMind, readThemePalette, simulateTrace, playTrace } from "./mind-engine.mjs";

const HANDOFF_KEY = "noc-thoughts.mind-handoff";
const PHASE_LABEL = {
  dormant: "MIND // DORMANT",
  ingesting: "MIND // INGESTING",
  resolving: "MIND // RESOLVING",
  decaying: "MIND // DECAYING"
};
const MAX_BARS = 96;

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
  const transmitBtn = $("[data-mind-transmit]");
  const phaseEl = $("[data-mind-phase]");
  const envEl = $("[data-mind-env]");
  const rateEl = $("[data-mind-rate]");
  const countEl = $("[data-mind-count]");
  const glyphT = $("[data-mind-glyph-t]");
  const glyphL = $("[data-mind-glyph-l]");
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

  let trace = null;
  let tokenTimes = [];
  let lastHud = 0;
  let streaming = false;
  let introTimer = 0;
  let inView = true;
  const mountTime = performance.now();

  const setStreaming = (on) => {
    streaming = on;
    if (transmitBtn) {
      transmitBtn.dataset.streaming = String(on);
      transmitBtn.textContent = on ? "Stop ■" : "Transmit →";
    }
    if (trayStatus) trayStatus.dataset.streaming = String(on);
  };

  const pushBar = (e) => {
    if (!entropyEl) return;
    const bar = document.createElement("span");
    bar.style.height = `${Math.round(8 + e * 92)}%`;
    if (e >= 0.7) bar.className = "is-spike";
    entropyEl.appendChild(bar);
    while (entropyEl.childElementCount > MAX_BARS) entropyEl.firstElementChild?.remove();
  };

  const onFrame = (state, api) => {
    const now = performance.now();
    if (now - lastHud < 100) return;
    lastHud = now;
    const label = reduced.matches
      ? state.phase === "dormant" || state.phase === "decaying"
        ? "MIND // STATIC"
        : `${PHASE_LABEL[state.phase]} · STATIC`
      : PHASE_LABEL[state.phase] || "MIND // DORMANT";
    if (phaseEl && phaseEl.textContent !== label) phaseEl.textContent = label;
    if (trayStatus && trayStatus.textContent !== label) trayStatus.textContent = label;
    if (envEl) envEl.textContent = `E ${state.energy.toFixed(2)} · C ${state.coherence.toFixed(2)} · H ${state.entropy.toFixed(2)}`;
    tokenTimes = tokenTimes.filter((t) => now - t < 1000);
    if (rateEl) rateEl.textContent = `TOKENS ${state.tokens} · ${tokenTimes.length.toFixed(1)} TOK/S`;
    if (countEl) countEl.textContent = `${state.tokens} TOKENS`;
    if (glyphL) glyphL.textContent = `∇E ${state.energy.toFixed(2)}`;
    if (glyphT) glyphT.textContent = `t +${((now - mountTime) / 1000).toFixed(1)} s`;
    for (const li of lifecycle) li.classList.toggle("is-current", li.dataset.phase === state.phase);
    const proj = api.projectClusters();
    proj.forEach((p, i) => {
      const span = labels[i];
      if (!span) return;
      const lx = Math.min(90, Math.max(10, p.x * 100));
      const ly = Math.min(88, Math.max(12, p.y * 100));
      span.style.left = `${lx.toFixed(2)}%`;
      span.style.top = `${ly.toFixed(2)}%`;
      const text = `C${i + 1} // ${p.weight.toFixed(2)}`;
      if (span.textContent !== text) span.textContent = text;
      span.classList.toggle("is-active", p.weight > 0.3);
    });
  };

  const snapshot = readHandoff();
  const mind = createMind(canvas, {
    quality: "full",
    palette: readThemePalette(),
    snapshot,
    onFrame,
    onLost: () => {
      root.classList.remove("is-mind-live");
      if (fallbackEl) fallbackEl.hidden = false;
    }
  });

  if (!mind) {
    if (fallbackEl) fallbackEl.hidden = false;
    if (transmitBtn) transmitBtn.disabled = true;
    if (phaseEl) phaseEl.textContent = "MIND // OFFLINE";
    if (trayStatus) trayStatus.textContent = "MIND // WEBGL2 UNAVAILABLE";
    return () => controller.abort();
  }
  root.classList.add("is-mind-live");

  const syncPlayback = () => {
    if (reduced.matches) {
      clearTimeout(introTimer);
      if (trace) {
        trace.cancel({ silent: true });
        trace = null;
      }
      setStreaming(false);
      mind.stop();
      mind.renderStatic({ reduced: true, state: "resolving" });
      if (phaseEl) phaseEl.textContent = "MIND // STATIC";
      if (trayStatus) trayStatus.textContent = "MIND // STATIC";
      return;
    }
    if (inView && !document.hidden) mind.start();
    else mind.stop();
  };

  const transmit = (text) => {
    clearTimeout(introTimer);
    if (streaming && trace) {
      trace.cancel();
      trace = null;
      setStreaming(false);
      if (reduced.matches) mind.renderStatic({ reduced: true, state: "dormant" });
      return;
    }
    const prompt = String(text ?? input?.value ?? "").trim() || input?.placeholder || "mind";
    const t = simulateTrace(prompt);
    if (entropyEl) entropyEl.replaceChildren();
    if (reduced.matches) {
      // Static frames only: crystallize, chart the whole trace at once, then settle.
      mind.onInput(prompt, { stream: false });
      mind.renderStatic({ reduced: true, state: "resolving" });
      t.tokens.forEach((tok) => pushBar(tok.e));
      if (countEl) countEl.textContent = `${t.tokens.length} TOKENS`;
      if (phaseEl) phaseEl.textContent = "MIND // STATIC";
      if (trayStatus) trayStatus.textContent = "MIND // STATIC";
      return;
    }
    setStreaming(true);
    trace = playTrace(mind, t, {
      onToken: (tok) => {
        tokenTimes.push(performance.now());
        pushBar(tok.e);
      },
      onDone: () => {
        trace = null;
        setStreaming(false);
      }
    });
  };

  form?.addEventListener(
    "submit",
    (event) => {
      event.preventDefault();
      transmit(input?.value);
    },
    { signal }
  );

  input?.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        transmit(input.value);
      }
    },
    { signal }
  );

  root.querySelectorAll("[data-mind-preset]").forEach((btn) => {
    btn.addEventListener(
      "click",
      () => {
        if (input) input.value = btn.dataset.mindPreset || "";
        if (streaming && trace) {
          trace.cancel({ silent: true });
          trace = null;
          setStreaming(false);
        }
        transmit(btn.dataset.mindPreset);
      },
      { signal }
    );
  });

  document.addEventListener("mind:transmit", () => transmit(input?.value), { signal });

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
      if (reduced.matches) return;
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

  syncPlayback();

  // Arrive alive: a short intro stream (after the hero handoff decay, if any).
  if (!reduced.matches) {
    introTimer = window.setTimeout(() => {
      if (!streaming) {
        setStreaming(true);
        trace = playTrace(mind, simulateTrace("mind // first light", { maxTokens: 56 }), {
          onToken: (tok) => {
            tokenTimes.push(performance.now());
            pushBar(tok.e);
          },
          onDone: () => {
            trace = null;
            setStreaming(false);
          }
        });
      }
    }, snapshot ? 1400 : 700);
  }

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
