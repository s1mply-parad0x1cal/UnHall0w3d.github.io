/*
 * EXP // 08 — Blood Arcade (NOC Thoughts Signal Lab)
 * Built with GPT-6.3 Astra · Blood 0.0.26 (pre-alpha) by Anomaly · MIT
 *
 * Runs the 4,833-byte, zero-import Blood 0.0.26 WebAssembly module alongside
 * the exact .blood source files compiled into it, adapted for Astro
 * <ClientRouter /> lifecycle cleanup and Aftertone Telemetry theming.
 */

import { BLOOD_SOURCES, BLOOD_VERSION, WASM_BASE64, WASM_BYTES } from "./bundle-data.mjs";

const WASM_KB_LABEL = `${(WASM_BYTES / 1000).toFixed(1)} KB`;

const WIN_KEY = "noc-thoughts.blood-arcade.v1";
const PARTICLE_GRID = 512 * 288;

const GAMES = [
  [
    "ticket",
    "The Last Ticket",
    "Property testing",
    "Ada holds seat A12 for 10 seconds. A stale timer can reopen a seat she already bought. The timer runs before purchases at second 10.",
    "Make both fans buy A12, then protect the sold seat with the same timing.",
    "Blood generated pairs of purchase times and reduced a failing example from (4, 14) to (0, 10). The presets replay these inputs. The counter checks every whole-second pair from 0 to 20. The test below checks who should receive a ticket after the fix."
  ],
  [
    "save",
    "The Corrupted Save",
    "Typed failures",
    "You’re saving level 8 over level 7. A power cut can interrupt any of the four sector writes. What will be left when the game restarts?",
    "Interrupt a direct write. Keep the same power cut and recover level 7 using a spare slot.",
    "The helper declares PowerLoss with fails. The caller catches it and reads the active slot. The model assumes the final slot switch is atomic. A separate Blood test injects an I/O error into SimFs and checks the previous file survives write_atomic. No real disk is touched by this scene."
  ],
  [
    "elevator",
    "The Elevator",
    "State exploration",
    "A four-floor elevator has eight ordinary states. Each floor can have open or closed doors. Find the ninth state, then make it unreachable.",
    "Trigger the alarm by moving with open doors. Engage the interlock and try the same move again.",
    "Blood starts at floor 1 with closed doors and tries four actions in every reachable state until no new state appears. Each bit records one state. The interlock removes the alarm from the reachable set while keeping all eight ordinary states. This is an exhaustive check of this small model."
  ],
  [
    "traffic",
    "Traffic Controller",
    "Task scheduling",
    "Two cars request the same intersection. Each needs four ticks to cross. Independent signals can give them both a green light.",
    "Find an overlap. Keep both arrival times and let a shared controller separate the cars.",
    "The browser runs a deterministic schedule model. The shared controller grants one slot at a time and breaks ties in favor of North. Blood tests all 169 arrival pairs. A separate test uses race and Tasks.Deterministic to exercise two concurrent sensor requests."
  ],
  [
    "particles",
    "A Million Particles",
    "Native + WebAssembly",
    "Every point in this spiral is projected by Blood into a 512 × 288 grid. Change the shape and see how long a frame takes on your device.",
    "Render one million particles. Keep the count at one million and change the arm twist.",
    "One Blood function fills a density map in WebAssembly memory. JavaScript colors that map. The timer measures a single call to the Blood function and excludes drawing. It varies by device and is not a comparative benchmark. The native test sums all bins to check that no particles went missing."
  ],
  [
    "server",
    "The Offline Server",
    "Typed effects",
    "The high-score service has gone offline just before the leaderboard loads. Can you show a saved score and then get the latest result?",
    "With the server down, enable the cache to recover a score. Reconnect to refresh it.",
    "A Scores service supplies the dependency declared by needs. Two layers provide a live response or an Offline failure. Both are local stand-ins. The same score function handles either outcome without opening a socket. Zero represents a missing score."
  ]
].map(([id, title, topic, intro, goal, learn], index) => ({
  id,
  title,
  topic,
  intro,
  goal,
  learn,
  index
}));

/* ------------------------------------------------------------------ */
/* Procedural pixel art (zero external fonts or raster dependencies)   */
/* ------------------------------------------------------------------ */

const GLYPHS = {
  A: "01110 11011 11011 11111 11011 11011 11011",
  B: "11110 11011 11011 11110 11011 11011 11110",
  C: "01111 11000 11000 11000 11000 11000 01111",
  D: "11110 11011 11011 11011 11011 11011 11110",
  E: "11111 11000 11000 11110 11000 11000 11111",
  L: "11000 11000 11000 11000 11000 11000 11111",
  O: "01110 11011 11011 11011 11011 11011 01110",
  R: "11110 11011 11011 11110 11100 11010 11011",
  1: "00100 01100 00100 00100 00100 00100 01110",
  2: "11110 00011 00011 01110 11000 11000 11111",
  3: "11110 00011 00011 01110 00011 00011 11110",
  4: "11011 11011 11011 11111 00011 00011 00011"
};

function lettering(c, word, x, y, color, scale = 1) {
  let cursor = x;
  for (const ch of word) {
    c.fillStyle = color;
    const rows = GLYPHS[ch]?.split(" ");
    if (rows) {
      rows.forEach((row, j) => {
        [...row].forEach((v, i) => {
          if (v === "1") c.fillRect(cursor + i * scale, y + j * scale, scale, scale);
        });
      });
    }
    cursor += 6 * scale;
  }
}

function drawLogo(canvas) {
  const c = canvas?.getContext("2d");
  if (!c) return;
  c.clearRect(0, 0, canvas.width, canvas.height);
  for (const [word, x, face, shadow] of [
    ["BLOOD", 10, "#faf6ff", "#8676ad"],
    ["ARCADE", 78, "#ff657c", "#a32859"]
  ]) {
    lettering(c, word, x, 4, shadow, 2);
    lettering(c, word, x, 1, face, 2);
    lettering(c, word, x, 0, face, 2);
  }
  for (const x of [3, 155]) {
    c.fillStyle = "#fecc78";
    c.fillRect(x, 5, 1, 7);
    c.fillRect(x - 2, 8, 5, 1);
  }
}

function drawMascot(canvas) {
  const c = canvas?.getContext("2d");
  if (!c) return;
  c.clearRect(0, 0, canvas.width, canvas.height);
  const rows = [
    "       rr",
    "      rrrr",
    "      rrrr",
    "     rrwrrr",
    "    rrwrrrrr",
    "   rrwrrrrrrr",
    "   rwrrrrrrrr",
    "  rrwrrrrrrrrr",
    "  rrrkkrrrkkrr",
    "  rrrkkrrrkkrr",
    "  rrrkkrrrkkrr",
    "  srrrrrrrrrrs",
    "   srrrrrrrrs",
    "    ssssssss",
    "    rr    rr",
    "   rrr    rrr"
  ];
  const colors = { r: "#ff536c", s: "#bc2952", w: "#ffd5c9", k: "#1b1024" };
  rows.forEach((row, y) => {
    [...row].forEach((v, x) => {
      if (v !== " ") {
        c.fillStyle = colors[v];
        c.fillRect(x, y, 1, 1);
      }
    });
  });
}

function paintScene(canvas, id, s = {}) {
  const c = canvas?.getContext("2d");
  if (!c) return;
  const ink = "#131127";
  const white = "#fff2de";
  const red = "#ff5974";
  const cyan = "#67f6ff";
  const gold = "#ffcb6a";
  const mint = "#61edaf";
  let seed = 317;
  const rand = (n) => {
    seed = (seed * 16807) % 2147483647;
    return Math.floor((seed / 2147483647) * n);
  };
  const r = (x, y, w, h, color) => {
    c.fillStyle = color;
    c.fillRect(Math.round(x), Math.round(y), w, h);
  };
  const disc = (x, y, radius, color) => {
    for (let dy = -radius; dy <= radius; dy++) {
      const dx = Math.floor(Math.sqrt(radius * radius - dy * dy));
      r(x - dx, y + dy, 2 * dx + 1, 1, color);
    }
  };
  const star = (x, y, color = white) => {
    r(x, y - 2, 1, 5, color);
    r(x - 2, y, 5, 1, color);
  };
  const sky = (a, b) => {
    const g = c.createLinearGradient(0, 0, 0, 96);
    g.addColorStop(0, a);
    g.addColorStop(1, b);
    r(0, 0, 224, 96, g);
    for (let i = 0; i < 85; i++) r(rand(224), rand(80), 1, 1, i % 3 ? "#ffffff70" : white);
    for (let i = 0; i < 6; i++) star(rand(224), rand(70), "#ffffff9a");
  };
  const city = (y, color, light) => {
    for (let x = -2; x < 224; ) {
      const w = 8 + rand(14);
      const h = 10 + rand(30);
      r(x, y - h, w, h, color);
      if (rand(3) === 1) r(x + 4, y - h - 6, 1, 6, color);
      for (let j = 3; j < h - 2; j += 5) {
        for (let i = 2; i < w - 2; i += 4) {
          if (rand(3) === 0) r(x + i, y - h + j, 2, 2, light);
        }
      }
      x += w + 1;
    }
  };

  if (id === "ticket") {
    sky("#341a55", "#fe6470");
    for (const left of [true, false]) {
      for (let j = 0; j < 62; j++) {
        const dx = Math.floor(j * 0.54);
        r(left ? 24 + dx : 191 - dx, j, 9 + Math.floor(j * 0.5), 1, "#ff9cc529");
      }
    }
    for (let x = 0; x < 224; x += 5) {
      const h = rand(17) + 2;
      r(x, 78 - h, 4, h, "#9a366d");
    }
    const pass = (x, y, base, shade) => {
      r(x + 2, y + 4, 86, 40, ink);
      r(x, y, 86, 40, shade);
      r(x, y, 86, 36, base);
      for (let i = 0; i < 3; i++) {
        for (const side of [0, 1]) r(x + (side ? 82 + i : 0), y + 15 + i, 4 - i, 7 - i * 2, ink);
      }
      r(x + 6, y + 4, 50, 28, ink);
      r(x + 8, y + 6, 46, 24, base);
      lettering(c, "A12", x + 14, y + 11, ink, 2);
      for (let i = 0; i < 36; i += 5) r(x + 60, y + i, 1, 3, shade);
      for (let i = 0; i < 14; i += 3) r(x + 65 + i, y + 6, 1 + rand(2), 24, ink);
    };
    if (s.receipt === 0) pass(69, 24, "#aaa3c5", "#6c638d");
    else if (s.receipt === 1 || s.receipt === 2) pass(69, 24, s.receipt === 1 ? gold : cyan, "#7372ad");
    else {
      pass(52, 15, "#ff7885", "#b03663");
      pass(93, 38, gold, "#eb774c");
    }
    for (let x = -3; x < 230; x += 6) {
      const y = 81 + rand(9);
      r(x, y, 7, 16, ink);
      disc(x + 3, y - 2, 3, ink);
      if (rand(2)) {
        r(x - 1, y - 8, 2, 11, ink);
        r(x - 1, y - 14, 2, 6, rand(2) ? gold : cyan);
      }
    }
    star(45, 35);
    star(188, 26);
  } else if (id === "save") {
    sky("#251d55", "#aa5bbf");
    for (let j = 0; j < 2; j++) {
      for (let x = 0; x < 224; x += 2) {
        const y = 52 + j * 20 + Math.round(8 * Math.sin(x * 0.09 + j) + 5 * Math.sin(x * 0.18)) + rand(3);
        r(x, y, 2, 96 - y, j ? "#261d50" : "#603987");
      }
    }
    for (let x = 0; x < 224; x += 17) {
      for (let k = 0; k < 9; k++) r(x - k, 83 + k, k * 2 + 1, 2, "#171530");
    }
    const good = s.result === 5 || s.result === 4;
    const face = good ? "#75f8bf" : "#a999ff";
    const edge = good ? "#208389" : "#6153c8";
    r(77, 17, 70, 67, ink);
    r(80, 14, 61, 70, ink);
    r(80, 17, 64, 61, edge);
    r(80, 17, 60, 57, face);
    r(83, 17, 54, 2, white);
    r(92, 17, 39, 24, ink);
    r(97, 17, 32, 22, "#9fa6d5");
    r(98, 17, 27, 19, "#e7efff");
    r(115, 20, 8, 15, "#362d62");
    r(88, 47, 46, 30, ink);
    r(90, 49, 42, 27, white);
    r(90, 49, 42, 6, red);
    for (let j = 0; j < 4; j++) r(94 + j * 9, 60, 7, 10, j < (s.budget ?? 2) ? "#7654bd" : "#c6bddf");
    if (!good) {
      for (let i = 0; i < 14; i++) r(rand(89) + 64, 20 + rand(55), 4 + rand(18), 1 + rand(3), i % 2 ? red : cyan);
    }
    star(62, 50);
    star(160, 27);
  } else if (id === "elevator") {
    sky("#192956", "#ff927b");
    disc(168, 36, 19, gold);
    for (let j = 0; j < 4; j++) r(147, 39 + j * 4, 42, 1 + (j % 2), "#eb837e");
    city(85, "#593e79", "#ed97ac");
    city(96, "#241f4e", "#8175e9");
    const floor = s.floor ?? 2;
    const cy = 73 - 20 * floor;
    r(73, 0, 69, 96, ink);
    r(78, 0, 59, 96, "#463769");
    for (let j = 0; j < 4; j++) {
      const y = 73 - j * 20;
      r(80, y, 55, 19, ink);
      r(124, y + 2, 10, 14, "#282342");
      lettering(c, String(j + 1), 126, y + 5, j === floor ? gold : "#9d94bc");
    }
    for (let x = 90; x < 118; x += 7) r(x, 0, 1, cy, "#756894");
    const color = s.alarm ? red : gold;
    r(84, cy, 37, 19, color);
    r(86, cy + 2, 33, 17, "#8c495f");
    if (s.open ?? true) {
      r(91, cy + 2, 23, 17, "#ffe1a2");
      r(100, cy + 6, 5, 5, ink);
      r(99, cy + 12, 7, 7, ink);
    } else {
      r(86, cy + 3, 15, 16, "#cd8464");
      r(104, cy + 3, 15, 16, "#cd8464");
    }
    if (s.alarm) {
      r(66, cy + 4, 4, 9, red);
      r(66, cy + 15, 4, 3, red);
    }
  } else if (id === "traffic") {
    r(0, 0, 224, 96, "#246360");
    for (let i = 0; i < 70; i++) {
      const x = rand(224);
      const y = rand(96);
      disc(x, y, 5, ink);
      disc(x, y - 2, 4, "#2e9073");
      r(x - 2, y - 5, 4, 2, mint);
    }
    for (const [w, col] of [
      [46, "#8786ab"],
      [40, "#333353"],
      [36, "#282842"]
    ]) {
      r(112 - w / 2, 0, w, 96, col);
      r(0, 48 - w / 2, 224, w, col);
    }
    for (let x = 0; x < 224; x += 10) if (x < 86 || x > 131) r(x, 48, 6, 1, white);
    for (let y = 0; y < 96; y += 10) if (y < 24 || y > 68) r(112, y, 1, 6, white);
    for (let j = 0; j < 8; j++) {
      for (const side of [0, 1]) {
        r(83 + side * 52, 31 + j * 4, 5, 2, "#adabc5");
        r(95 + j * 4, 20 + side * 50, 2, 5, "#adabc5");
      }
    }
    const car = (x, y, vertical, col) => {
      c.save();
      c.translate(Math.round(x), Math.round(y));
      c.rotate(vertical ? Math.PI / 2 : Math.PI);
      r(-11, -6, 22, 12, ink);
      r(-10, -5, 20, 10, col);
      r(-6, -4, 12, 8, ink);
      r(-4, -4, 6, 8, col);
      r(8, -4, 2, 2, white);
      r(8, 2, 2, 2, white);
      c.restore();
    };
    car(105, s.ny ?? 20, true, cyan);
    car(s.ex ?? 147, 40, false, gold);
    for (const [x, y, go] of [
      [82, 12, s.ng],
      [137, 21, s.eg]
    ]) {
      r(x - 1, y - 1, 8, 7, ink);
      r(x + 1, y + 1, 4, 3, go ? mint : red);
    }
    if (s.hit) {
      disc(105, 40, 9, red);
      disc(105, 40, 6, gold);
      star(105, 40);
    }
  } else if (id === "server") {
    sky("#092541", "#25838d");
    city(85, "#174766", "#37a4ab");
    r(0, 78, 224, 18, "#102337");
    for (let x = -20; x < 250; x += 20) r(x, 85, 14, 1, "#2b496d");
    const col = s.online ? mint : red;
    for (const x of [36, 145]) {
      r(x - 2, 21, 46, 60, ink);
      r(x, 18, 39, 59, "#42778b");
      r(x + 2, 18, 35, 2, cyan);
      for (let j = 0; j < 4; j++) {
        const y = 23 + j * 13;
        r(x + 3, y, 33, 10, "#141e39");
        r(x + 5, y + 2, 14, 6, "#1d3553");
        for (let i = 0; i < 3; i++) r(x + 6 + i * 4, y + 3, 2, 4, "#568ca6");
        r(x + 23, y + 4, 4, 2, cyan);
        r(x + 29, y + 3, 3, 3, x === 36 ? mint : col);
      }
    }
    for (let x = 81; x < 144; x += 6) r(x, 49, 3, 2, col);
    disc(112, 49, 15, ink);
    disc(112, 49, 12, col);
    disc(112, 49, 10, ink);
    if (!s.online) {
      for (let j = 0; j < 10; j++) {
        r(106 + j, 43 + j, 3, 3, red);
        r(115 - j, 43 + j, 3, 3, red);
      }
    } else {
      for (let j = 0; j < 5; j++) r(105 + j, 48 + j, 3, 3, mint);
      for (let j = 0; j < 9; j++) r(109 + j, 52 - j, 3, 3, mint);
    }
  }
}

function highlightBlood(source) {
  const frag = document.createDocumentFragment();
  const re =
    /(\/\/[^\n]*|"[^"\n]*"|\b(?:pub|priv|fn|struct|test|if|else|return|let|mut|fails|needs|layer|service|provide|assert|for|in|catch|fail|enum|race|try|break|continue)\b)/g;
  for (const chunk of source.split(re)) {
    if (!chunk) continue;
    if (chunk.startsWith("//") || chunk.startsWith('"') || /^\w+$/.test(chunk)) {
      const span = document.createElement("span");
      span.className = chunk.startsWith("//")
        ? "ba-tok-comment"
        : chunk.startsWith('"')
          ? "ba-tok-str"
          : "ba-tok-kw";
      span.textContent = chunk;
      frag.appendChild(span);
    } else {
      frag.appendChild(document.createTextNode(chunk));
    }
  }
  return frag;
}

/* ------------------------------------------------------------------ */
/* Compiled WebAssembly cache (compiled once per session)              */
/* ------------------------------------------------------------------ */

let cachedModule = null;
function getWasmModule() {
  if (!cachedModule) {
    const bytes = Uint8Array.from(atob(WASM_BASE64), (ch) => ch.charCodeAt(0));
    cachedModule = new WebAssembly.Module(bytes);
  }
  return cachedModule;
}

/* ------------------------------------------------------------------ */
/* Mount / unmount lifecycle for Astro <ClientRouter />                */
/* ------------------------------------------------------------------ */

function mountBloodArcade(root) {
  const $ = (sel) => root.querySelector(sel);
  const appEl = $("[data-ba-app]");
  const meterEl = $("[data-ba-meter]");
  const scoreEl = $("[data-ba-score]");
  const resetBtn = $("[data-ba-reset]");
  const dropCanvas = $("[data-ba-drop]");
  const trayStatus = root.querySelector("#ba-tray-status");

  if (!appEl) return () => {};

  const originalTitle = document.title;
  const controller = new AbortController();
  const { signal } = controller;

  let api = null;
  let pointer = 0;
  let active = null;
  let frameId = 0;
  let onStopAnim = null;
  let resetArmed = false;
  let resetTimer = 0;

  const solved = new Set();
  try {
    const saved = JSON.parse(localStorage.getItem(WIN_KEY) || "[]");
    for (const id of saved) if (GAMES.some((g) => g.id === id)) solved.add(id);
  } catch {
    /* storage unavailable */
  }

  drawMascot(dropCanvas);

  const stopAnim = () => {
    if (frameId) {
      cancelAnimationFrame(frameId);
      frameId = 0;
    }
    onStopAnim?.();
    onStopAnim = null;
  };

  const disarmReset = () => {
    resetArmed = false;
    clearTimeout(resetTimer);
    if (resetBtn) {
      resetBtn.dataset.confirm = "false";
      resetBtn.textContent = "Reset progress";
      resetBtn.disabled = solved.size === 0;
    }
  };

  const syncTray = () => {
    if (!trayStatus) return;
    if (active) {
      const next = GAMES[(active.index + 1) % GAMES.length];
      const badge = solved.has(active.id) ? "CLEARED" : "ACTIVE";
      trayStatus.textContent = `0${active.index + 1} / 06 · ${active.title.toUpperCase()} · ${badge}`;
      trayStatus.dataset.actionLabel = `Next: 0${next.index + 1} →`;
      trayStatus.dataset.actionHash = `#${next.id}`;
    } else {
      const nextUnsolved = GAMES.find((g) => !solved.has(g.id)) || GAMES[0];
      trayStatus.textContent = `BLOOD ARCADE // ${solved.size} OF 6 CLEARED`;
      trayStatus.dataset.actionLabel =
        solved.size === 0
          ? "Start 01 →"
          : solved.size === GAMES.length
            ? "Replay 01 →"
            : `Continue 0${nextUnsolved.index + 1} →`;
      trayStatus.dataset.actionHash = `#${nextUnsolved.id}`;
    }
  };

  const renderProgress = () => {
    if (meterEl) {
      meterEl.innerHTML = GAMES.map((g) => `<i class="${solved.has(g.id) ? "is-done" : ""}"></i>`).join("");
    }
    if (scoreEl) scoreEl.textContent = `${solved.size} / 6 cleared`;
    if (resetBtn && !resetArmed) resetBtn.disabled = solved.size === 0;
    syncTray();
  };

  const renderGalaxy = (canvas, count, phase, twist) => {
    const start = performance.now();
    const rendered = api.particles(pointer, PARTICLE_GRID, count, phase, twist);
    const ms = performance.now() - start;
    if (rendered !== count) throw new Error("Invalid particle parameters");
    const bins = new Uint32Array(api.memory.buffer, pointer, PARTICLE_GRID);
    canvas.width = 512;
    canvas.height = 288;
    const ctx = canvas.getContext("2d");
    const image = ctx.createImageData(512, 288);
    for (let i = 0; i < PARTICLE_GRID; i++) {
      const t = Math.sqrt((bins[i] * 320000) / count);
      image.data[i * 4] = 20 + t * 52;
      image.data[i * 4 + 1] = 9 + t * 16 + Math.max(0, t - 3) * 32;
      image.data[i * 4 + 2] = 53 + Math.min(180, t * 72);
      image.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    return ms;
  };

  const renderHome = () => {
    appEl.innerHTML =
      `<div class="ba-banner">` +
      `<div class="ba-logo-stage"><canvas class="ba-logo-canvas" data-ba-logo width="159" height="18" role="img" aria-label="Blood Arcade"></canvas></div>` +
      `<p class="ba-banner__sub">${
        solved.size === GAMES.length
          ? "★ All six challenges cleared. Play again or inspect the Blood source."
          : `Learn Blood by breaking things. Six small models compiled from Blood ${BLOOD_VERSION} to ${WASM_KB_LABEL} of zero-import WebAssembly.`
      }</p>` +
      `</div>` +
      `<div class="ba-cards" data-ba-cards></div>`;

    drawLogo($("[data-ba-logo]"));
    const cardsEl = $("[data-ba-cards]");
    for (const g of GAMES) {
      const card = document.createElement("a");
      card.className = "ba-card";
      card.href = `#${g.id}`;
      const won = solved.has(g.id);
      card.innerHTML =
        `<div class="ba-card__art">` +
        `<canvas width="224" height="96" aria-hidden="true"></canvas>` +
        `<span class="ba-tag${won ? " is-done" : ""}">${won ? "✓ Clear" : `0${g.index + 1}`}</span>` +
        `</div>` +
        `<div class="ba-card__body">` +
        `<div><div class="ba-eyebrow">${g.topic}</div><h2>${g.title}</h2></div>` +
        `<span class="ba-arrow" aria-hidden="true">↗</span>` +
        `</div>`;
      cardsEl.appendChild(card);
      const canvas = card.querySelector("canvas");
      if (g.id === "particles") renderGalaxy(canvas, 250000, 480, 14);
      else paintScene(canvas, g.id);
    }
    syncTray();
  };

  const openLab = (g) => {
    const next = GAMES[(g.index + 1) % GAMES.length];
    appEl.innerHTML =
      `<nav class="ba-nav" aria-label="Challenge navigation">` +
      `<a href="#home">← All challenges</a>` +
      `<a href="#${next.id}">Next: ${next.title} →</a>` +
      `</nav>` +
      `<div class="ba-lab-head">` +
      `<p class="ba-eyebrow">0${g.index + 1} // ${g.topic}</p>` +
      `<h2 class="ba-lab-title">${g.title}</h2>` +
      `<p class="ba-problem">${g.intro}</p>` +
      `</div>` +
      `<div class="ba-lab">` +
      `<div class="ba-panel ba-panel--stage">` +
      `<canvas class="ba-scene" data-ba-scene width="224" height="96" aria-hidden="true"></canvas>` +
      `<div class="ba-status" aria-live="polite">` +
      `<div class="ba-readout" data-ba-readout></div>` +
      `<p class="ba-message" data-ba-message></p>` +
      `<div class="ba-extra" data-ba-extra></div>` +
      `</div>` +
      `</div>` +
      `<div class="ba-panel ba-controls" data-ba-controls>` +
      `<div class="ba-goal" data-ba-goal><b data-ba-flag>Your challenge</b>${g.goal}</div>` +
      `</div>` +
      `</div>` +
      `<details class="ba-details">` +
      `<summary>How it works · <code>${g.id}.blood</code></summary>` +
      `<p>${g.learn}</p>` +
      `<pre tabindex="0"><code data-ba-source></code></pre>` +
      `</details>`;

    const sceneCanvas = $("[data-ba-scene]");
    const readoutEl = $("[data-ba-readout]");
    const messageEl = $("[data-ba-message]");
    const extraEl = $("[data-ba-extra]");
    const goalEl = $("[data-ba-goal]");
    const flagEl = $("[data-ba-flag]");
    const sourceEl = $("[data-ba-source]");

    sourceEl.append(highlightBlood(BLOOD_SOURCES[g.id]));

    const markComplete = () => {
      if (!solved.has(g.id)) {
        solved.add(g.id);
        try {
          localStorage.setItem(WIN_KEY, JSON.stringify([...solved]));
        } catch {
          /* storage unavailable */
        }
        renderProgress();
      }
      goalEl.classList.add("is-done");
      flagEl.textContent =
        solved.size === GAMES.length ? "★ All six challenges cleared" : "✓ Challenge cleared";
    };

    const setHint = (msg) => {
      if (!solved.has(g.id)) flagEl.textContent = msg || "Your challenge";
    };

    const setStatus = (head, body) => {
      readoutEl.textContent = head;
      messageEl.textContent = body;
    };

    const addRange = (label, min, max, value, changed, unit = "", step = 1) => {
      const el = document.createElement("label");
      el.className = "ba-range";
      el.innerHTML =
        `<span class="ba-range__top"><span>${label}</span><output></output></span>` +
        `<input type="range" min="${min}" max="${max}" step="${step}" value="${value}" aria-label="${label}">`;
      const input = el.querySelector("input");
      const out = el.querySelector("output");
      const display = () => {
        out.value = Number(input.value).toLocaleString("en-US") + unit;
      };
      input.addEventListener("input", () => {
        display();
        changed();
      });
      display();
      goalEl.before(el);
      return {
        get val() {
          return Number(input.value);
        },
        set val(v) {
          input.value = String(v);
          display();
        }
      };
    };

    const addActions = (items) => {
      const row = document.createElement("div");
      row.className = "ba-actions";
      for (const [label, fn] of items) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "ba-btn";
        b.textContent = label;
        b.addEventListener("click", fn);
        row.appendChild(b);
      }
      goalEl.before(row);
      return row;
    };

    const addToggle = (label, left, right, update) => {
      const group = document.createElement("div");
      group.className = "ba-toggle";
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", label);
      group.innerHTML = `<div class="ba-control-name">${label}</div>`;
      goalEl.before(group);
      let selected = 0;
      const buttons = addActions([
        [left, () => set(0)],
        [right, () => set(1)]
      ]);
      group.appendChild(buttons);
      const syncBtns = () => {
        Array.from(buttons.children).forEach((b, i) => {
          b.className = "ba-choice";
          b.setAttribute("aria-pressed", String(i === selected));
        });
      };
      const set = (n) => {
        selected = n;
        syncBtns();
        update();
      };
      syncBtns();
      return () => selected;
    };

    if (solved.has(g.id)) markComplete();

    const labs = {
      ticket() {
        let failed = "";
        const a = addRange("Ada buys at", 0, 20, 4, draw, "s");
        const b = addRange("Bo buys at", 0, 20, 8, draw, "s");
        const fixed = addToggle("When the timer fires", "Always reopen", "Check hold", draw);
        const select = (x, y) => {
          a.val = x;
          b.val = y;
          draw();
        };
        addActions([
          ["Seed 2", () => select(4, 14)],
          ["Shrunk case", () => select(0, 10)],
          ["Tie", () => select(10, 10)]
        ]);
        function draw() {
          const key = `${a.val},${b.val}`;
          const result = api.receipts(a.val, b.val, fixed());
          paintScene(sceneCanvas, "ticket", { receipt: result });
          setStatus(
            ["No sale", "Ada gets A12", "Bo gets A12", "A12 sold twice"][result],
            [
              "Bo tried too early and Ada missed the deadline.",
              fixed()
                ? "The timer leaves a sold seat alone."
                : "The timer reopened A12 after Ada paid. Bo tried too early.",
              "Ada missed the deadline. Bo bought the released seat.",
              "The timer reopened a paid seat. Both fans have a receipt."
            ][result]
          );
          extraEl.textContent = `${api.oversales(fixed())} double sales in 441 timing pairs`;
          if (result === 3) failed = key;
          setHint(result === 3 ? "Double sale found · check the hold" : null);
          if (fixed() && failed === key && result === 1) markComplete();
        }
        draw();
      },
      save() {
        let failed = -1;
        const sectors = addRange("Sectors written before cutoff", 0, 4, 4, draw, " / 4");
        const staged = addToggle("Write method", "Direct write", "Spare slot", draw);
        addActions([
          [
            "Cut power now",
            () => {
              sectors.val = 0;
              draw();
            }
          ],
          [
            "Finish save",
            () => {
              sectors.val = 4;
              draw();
            }
          ]
        ]);
        function draw() {
          const result = api.save_game(sectors.val, staged());
          paintScene(sceneCanvas, "save", { budget: sectors.val, result });
          setStatus(
            result === 5 ? "Level 7 recovered" : result === 4 ? "Level 8 saved" : "Checkpoint corrupted",
            result === 5
              ? "Only the spare slot was interrupted. The original save still loads."
              : result === 4
                ? "All four sectors landed before power failed."
                : `The old save was erased. Only ${result} of 4 new sectors survived.`
          );
          if (result < 4) failed = sectors.val;
          setHint(result < 4 ? "Save lost · try the spare slot" : null);
          if (result === 5 && failed === sectors.val) markComplete();
        }
        draw();
      },
      elevator() {
        let state = 0;
        let alarmFloor = 0;
        let tripped = null;
        const lock = addToggle("Door interlock", "Off", "On", () => {
          state = 0;
          draw("Restarted on floor 1.");
        });
        addActions([
          ["Open", () => act(0)],
          ["Close", () => act(1)]
        ]);
        addActions([
          ["↑ Up", () => act(2)],
          ["↓ Down", () => act(3)],
          [
            "Restart",
            () => {
              state = 0;
              draw();
            }
          ]
        ]);
        function act(action) {
          const before = state;
          if (state === 8) return;
          state = api.elevator(before, action, lock());
          if (state === 8) {
            alarmFloor = before >> 1;
            tripped = [before, action];
          }
          setHint(state === 8 ? "Alarm triggered · try the interlock" : null);
          const blocked = lock() && before % 2 === 1 && action >= 2 && api.elevator(before, action, 0) === 8;
          if (blocked && tripped && tripped[0] === before && tripped[1] === action) markComplete();
          draw(
            blocked
              ? "Interlock blocked movement. Close the doors first."
              : before === state
                ? "No change at this floor."
                : ""
          );
        }
        function draw(note = "") {
          const floor = state === 8 ? alarmFloor : state >> 1;
          paintScene(sceneCanvas, "elevator", {
            floor,
            open: state === 8 || state % 2 === 1,
            alarm: state === 8
          });
          if (state !== 8) setHint();
          const mask = api.explore(lock());
          const total = mask.toString(2).split("1").length - 1;
          setStatus(
            state === 8 ? "Alarm · open-door motion" : `Floor ${floor + 1} · doors ${state % 2 ? "open" : "closed"}`,
            state === 8
              ? "Engage the interlock to restart. Repeat the move from the same floor."
              : note || "Try the door and direction controls."
          );
          extraEl.textContent = `${total} reachable states · alarm ${mask & 256 ? "reachable" : "unreachable"}`;
        }
        draw();
      },
      traffic() {
        let failed = "";
        let startTime = 0;
        const n = addRange("North arrives", 0, 12, 2, draw, " ticks");
        const e = addRange("East arrives", 0, 12, 7, draw, " ticks");
        const shared = addToggle("Signal control", "Independent", "Shared", draw);
        const clock = addRange("Replay tick", 0, 20, 4, () => {
          stopAnim();
          draw();
        });
        const playBtn = addActions([
          [
            "Play crossing",
            () => {
              if (frameId) {
                stopAnim();
                return;
              }
              startTime = performance.now();
              playBtn.textContent = "Pause";
              onStopAnim = () => {
                playBtn.textContent = "Play crossing";
              };
              const step = (now) => {
                clock.val = Math.min(20, Math.floor((now - startTime) / 220));
                draw();
                if (clock.val < 20) frameId = requestAnimationFrame(step);
                else stopAnim();
              };
              frameId = requestAnimationFrame(step);
            }
          ]
        ]).firstElementChild;
        function draw() {
          const pair = api.signal(n.val, e.val, shared());
          const a = pair % 100;
          const b = Math.floor(pair / 100) % 100;
          const hit = pair >= 10000;
          const t = clock.val;
          const ng = t >= a && t < a + 4;
          const eg = t >= b && t < b + 4;
          const ny = 12 + 14 * Math.max(0, t - a + 0.5);
          const ex = 133 - 14 * Math.max(0, t - b + 0.5);
          paintScene(sceneCanvas, "traffic", { ny, ex, ng, eg, hit: ng && eg });
          setStatus(
            hit ? "Conflicting greens" : "Clear crossing",
            `North has ticks ${a}–${a + 3}. East has ticks ${b}–${b + 3}. ${
              hit ? "Both enter the crossing." : "The crossing windows do not overlap."
            }`
          );
          extraEl.innerHTML =
            `<div class="ba-timing">` +
            `<div style="top:5px;background:#38c6b8;left:${a * 5}%;width:20%"></div>` +
            `<div style="top:21px;background:#e5a448;left:${b * 5}%;width:20%"></div>` +
            `<div style="top:0;height:100%;width:2px;background:#eceef2;left:min(99%,${t * 5}%)"></div>` +
            `</div>`;
          const key = `${n.val},${e.val}`;
          if (hit) failed = key;
          setHint(hit ? "Conflict found · switch to shared" : null);
          if (shared() && !hit && failed === key) markComplete();
        }
        draw();
      },
      particles() {
        let phase = 0;
        let last = 0;
        let million = false;
        const count = addRange("Particles", 50000, 1000000, 250000, draw, "", 50000);
        const twist = addRange("Arm twist", 0, 16, 12, draw);
        const buttons = addActions([
          [
            "Render 1M",
            () => {
              count.val = 1000000;
              draw();
            }
          ],
          [
            "Animate",
            () => {
              if (frameId) {
                stopAnim();
                return;
              }
              const animBtn = buttons.lastElementChild;
              animBtn.textContent = "Pause";
              onStopAnim = () => {
                animBtn.textContent = "Animate";
              };
              const step = (now) => {
                if (now - last > 50) {
                  last = now;
                  phase = (phase + 24) % 4096;
                  draw();
                }
                frameId = requestAnimationFrame(step);
              };
              frameId = requestAnimationFrame(step);
            }
          ]
        ]);
        sceneCanvas.style.aspectRatio = "16 / 9";
        sceneCanvas.style.imageRendering = "auto";
        function draw() {
          const elapsed = renderGalaxy(sceneCanvas, count.val, phase, twist.val);
          setStatus(
            `${count.val.toLocaleString("en-US")} particles`,
            `${elapsed.toFixed(2)} ms in WebAssembly for this frame, excluding color and display.`
          );
          setHint(count.val === 1000000 ? "One million · now change the twist" : null);
          if (count.val === 1000000) {
            if (million === false) million = twist.val;
            if (twist.val !== million) markComplete();
          }
        }
        draw();
      },
      server() {
        let restored = false;
        const online = addToggle("Score service", "Offline", "Online", draw);
        const cache = addToggle("Saved leaderboard", "Empty", "Use snapshot", draw);
        function draw() {
          const score = api.lookup_score(online(), cache() ? 7400 : 0);
          paintScene(sceneCanvas, "server", { online: Boolean(online()) });
          setStatus(
            score ? `${score.toLocaleString("en-US")} points` : "Leaderboard unavailable",
            online()
              ? "Live response from the local service. It takes priority over the cache."
              : score
                ? "Recovered yesterday’s score from the local snapshot."
                : "The service returned Offline. There is no saved score to show."
          );
          if (score === 7400) restored = true;
          setHint(score === 7400 ? "Score recovered · reconnect" : null);
          if (restored && score === 9800) markComplete();
        }
        draw();
      }
    };

    labs[g.id]();
    syncTray();
  };

  const route = (scrollToTop = false) => {
    stopAnim();
    disarmReset();
    active = GAMES.find((g) => g.id === location.hash.slice(1)) || null;
    document.title = active ? `${active.title} · Blood Arcade — NOC Thoughts` : originalTitle;
    if (active) openLab(active);
    else renderHome();
    if (scrollToTop) root.scrollIntoView({ block: "start" });
  };

  try {
    api = new WebAssembly.Instance(getWasmModule()).exports;
    api.__wasm_call_ctors?.();
    pointer = api.blood_alloc(PARTICLE_GRID * 4, 16);
    if (!pointer) throw new Error("Could not allocate the particle grid.");

    renderProgress();
    route(false);

    const navigateHash = (hash) => {
      const normalized = hash.startsWith("#") ? hash : `#${hash}`;
      if (location.hash === normalized) route(true);
      else location.hash = normalized;
    };

    root.addEventListener(
      "click",
      (event) => {
        const link = event.target?.closest?.('a[href^="#"]');
        if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        navigateHash(link.getAttribute("href") || "#home");
      },
      { signal }
    );

    window.addEventListener("hashchange", () => route(true), { signal });
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) stopAnim();
      },
      { signal }
    );
    document.addEventListener(
      "ba:tray-action",
      () => {
        const target = trayStatus?.dataset.actionHash;
        if (target) navigateHash(target);
      },
      { signal }
    );

    const verTrigger = $("[data-ba-ver-trigger]");
    const changelogEl = $("[data-ba-changelog]");
    if (verTrigger && changelogEl) {
      const syncChangelogState = () => {
        verTrigger.setAttribute("aria-expanded", String(changelogEl.open));
      };
      syncChangelogState();
      changelogEl.addEventListener("toggle", syncChangelogState, { signal });
      verTrigger.addEventListener(
        "click",
        () => {
          changelogEl.open = true;
          syncChangelogState();
          const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
          changelogEl.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "nearest" });
          changelogEl.querySelector("summary")?.focus({ preventScroll: true });
        },
        { signal }
      );
    }

    resetBtn?.addEventListener(
      "click",
      () => {
        if (solved.size === 0) return;
        if (!resetArmed) {
          resetArmed = true;
          resetBtn.dataset.confirm = "true";
          resetBtn.textContent = "Confirm reset?";
          resetTimer = window.setTimeout(disarmReset, 4000);
          return;
        }
        solved.clear();
        try {
          localStorage.removeItem(WIN_KEY);
        } catch {
          /* storage unavailable */
        }
        disarmReset();
        renderProgress();
        route(false);
      },
      { signal }
    );
  } catch (err) {
    appEl.innerHTML =
      `<p class="ba-error">Blood Arcade could not initialize WebAssembly in this browser. Enable JavaScript and WebAssembly to run the compiled Blood ${BLOOD_VERSION} modules.</p>`;
    console.error("Blood Arcade init failed:", err);
  }

  return () => {
    stopAnim();
    clearTimeout(resetTimer);
    controller.abort();
    document.title = originalTitle;
    if (api && pointer) {
      try {
        api.blood_free(pointer, PARTICLE_GRID * 4);
      } catch {
        /* best-effort cleanup */
      }
      pointer = 0;
    }
  };
}

let mountedRoot;
let unmount;
function enterBloodArcade() {
  const root = document.querySelector("[data-blood-arcade]");
  if (!root || mountedRoot === root) return;
  leaveBloodArcade();
  unmount = mountBloodArcade(root);
  mountedRoot = root;
}
function leaveBloodArcade() {
  unmount?.();
  mountedRoot = undefined;
  unmount = undefined;
}

if (!window.__nocBloodArcadeLifecycleBound) {
  window.__nocBloodArcadeLifecycleBound = true;
  document.addEventListener("astro:before-swap", leaveBloodArcade);
  document.addEventListener("astro:page-load", enterBloodArcade);
}
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", enterBloodArcade, { once: true });
} else {
  enterBloodArcade();
}
