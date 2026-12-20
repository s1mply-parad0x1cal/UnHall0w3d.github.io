// Run after npm run build. Serve only the built site to an isolated browser.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import spec from "../public/assets/mind/qwen-run.mjs";
import t1 from "../public/assets/mind/qwen-t1.mjs";
import pll from "../public/assets/mind/qwen-pll.mjs";

const recordings = { spec, t1, pll };
for (const run of Object.values(recordings)) {
  assert.equal(run.source, "recorded");
  assert.equal(run.modelSha256, spec.modelSha256);
  assert.ok(run.tokens.length > 0 && run.tokens.length <= 140);
  assert.ok(run.tokens.every(({ t, bits, id }, i) => Number.isInteger(id) &&
    t > (run.tokens[i - 1]?.t ?? 0) && bits >= 0 && bits < 18));
}
const peak = Math.max(...Object.values(recordings).flatMap(run => run.tokens.map(t => t.bits)));
const bitScale = Math.ceil(peak);

const site = "https://mind.test";
const dist = path.resolve("dist");
const experiment = site + "/experiments/mind.html";
const browser = await chromium.launch({
  channel: existsSync(chromium.executablePath()) ? undefined : "chrome"
});
const errors = [];

async function openPage(width, height) {
  const page = await browser.newPage({
    viewport: { width, height },
    isMobile: width <= 540,
    hasTouch: width <= 540,
    reducedMotion: "reduce"
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => {
    const { origin, pathname } = new URL(route.request().url());
    const file = path.resolve(dist, pathname === "/" ? "index.html" : "." + pathname);
    if (origin !== site || !file.startsWith(dist + path.sep)) return route.abort();
    return route.fulfill({ path: file, contentType: file.endsWith(".mjs") ? "text/javascript" : undefined });
  });
  return page;
}

async function resize(page, width, height) {
  await page.setViewportSize({ width, height });
  // Mobile emulation applies the visual viewport and CSS breakpoints on
  // different frames. Wait for the new media query before measuring.
  await page.waitForFunction(w => matchMedia(`(width: ${w}px)`).matches && innerWidth === w, width, { timeout: 4000 });
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, "overflow at " + width);
}

async function checkLayout(page, width) {
  assert.ok(await page.locator(".af-lab-mini--feature").evaluate((card) => {
    const link = card.querySelector(".af-bento-card__cta").getBoundingClientRect();
    return link.bottom <= card.getBoundingClientRect().bottom && link.height > 0;
  }), "clipped launch link at " + width);
}

async function checkMind(width, height) {
  const page = await openPage(width, height);
  await page.goto(site);
  await page.locator("[data-mind-link]").scrollIntoViewIfNeeded();
  await page.waitForSelector("[data-signal-scope].is-mind-live");
  if (width === 390) {
    for (const w of [320, 360, 375, 390, 412, 430, 540, 640, 641, 768, 960, 1024, 390]) {
      await resize(page, w, height);
      await checkLayout(page, w);
    }
  } else await checkLayout(page, width);
  const phase = page.locator("[data-mind-phase]");
  assert.equal(await phase.textContent(), "MIND // STATIC");
  const link = page.locator("[data-mind-link]");
  await link.scrollIntoViewIfNeeded();
  const label = page.locator("[data-mind-preview]");
  assert.equal(await label.textContent(), "T1 slips · 1/3");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  for (const name of ["T1 slips · 1/3", "Spec decode · 2/3", "PLL haiku · 3/3", "T1 slips · 1/3"]) {
    await label.filter({ hasText: name }).waitFor({ timeout: 9000 });
    await phase.filter({ hasText: "DECAYING" }).waitFor({ timeout: 5000 });
    assert.equal(await label.textContent(), name);
  }
  // Switching panels during decay must cancel the pending advance.
  await page.locator('[data-scope-tab="scope"]').click();
  await page.waitForTimeout(3000);
  assert.equal(await label.textContent(), "T1 slips · 1/3");
  await page.locator('[data-scope-tab="mind"]').click();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await phase.filter({ hasText: "STATIC" }).waitFor();
  await link.click();
  await page.waitForURL(experiment);
  await page.waitForSelector("#mind-app.is-mind-live");
  if (width === 390) {
    for (const w of [320, 360, 375, 412, 430, 768, 960, 1024, 390]) {
      await resize(page, w, height);
    }
  }
  const select = key => page.locator(`[data-mind-preset="${key}"]`);
  const preset = select("t1");
  const count = page.locator("[data-mind-count]");
  const action = page.locator("[data-mind-transmit]:visible, [data-exp-tray-action]:visible");
  const recorded = page.getByRole("button", { name: "Real run replay" });
  const simulated = page.getByRole("button", { name: "Simulated", exact: true });
  const speed = page.locator("[data-mind-speed]");
  const bars = page.locator(".mind-entropy span");
  const input = page.locator("#mind-input");
  assert.equal(await action.count(), 1);
  assert.equal(await recorded.getAttribute("aria-pressed"), "true");
  assert.equal(await preset.getAttribute("aria-pressed"), "true");
  assert.equal(await count.textContent(), `${t1.tokens.length} TOKENS`);
  assert.equal(await page.locator("[data-mind-answer]").textContent(), t1.answer);
  assert.ok(await input.isHidden());
  await simulated.click();
  await preset.click();
  assert.equal(await count.textContent(), "87 TOKENS");
  assert.match(await page.locator("[data-mind-rate]").textContent(), /^TOKENS 87 · 0.0 TOK/);
  assert.equal(await page.locator(".mind-lifecycle .is-current").count(), 0);
  assert.ok(await page.locator(".mind-entropy").evaluate((chart) => {
    const tray = document.querySelector("[data-exp-tray]").getBoundingClientRect();
    const bounds = chart.getBoundingClientRect();
    const bars = [...chart.children];
    return bars.length === 87 && chart.scrollWidth <= chart.clientWidth &&
      bars.every(bar => bar.getBoundingClientRect().width > 0) &&
      bars.at(-1).getBoundingClientRect().right <= bounds.right &&
      bounds.bottom <= (tray.height ? tray.top : innerHeight);
  }), "chart should fit above the action and include the newest token");
  await page.locator("[data-theme-cycle]:visible").first().click();
  assert.equal(await count.textContent(), "87 TOKENS");
  assert.equal(await phase.textContent(), "MIND // STATIC");
  if (width > 960) {
    const stage = page.locator(".mind-stage");
    const normal = await stage.boundingBox();
    await page.locator("[data-mind-expand]").click();
    assert.ok((await stage.boundingBox()).width > normal.width);
    await page.keyboard.press("Escape");
    assert.equal((await stage.boundingBox()).width, normal.width);
  }
  const draft = await input.inputValue();
  await recorded.click();
  assert.equal(await recorded.getAttribute("aria-pressed"), "true");
  assert.ok(await input.isHidden() && await speed.isHidden());
  assert.equal(await count.textContent(), "0 TOKENS");
  assert.match(await action.textContent(), /Show run/);
  const checkRecording = async key => {
    const run = recordings[key];
    const length = run.tokens.length;
    const seconds = (run.tokens.at(-1).t / 1000).toFixed(2);
    await select(key).click();
    assert.equal(await select(key).getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator('[data-mind-preset][aria-pressed="true"]').count(), 1);
    assert.equal(await count.textContent(), "0 TOKENS");
    assert.equal(await bars.count(), 0);
    assert.equal(await page.locator("[data-mind-question]").textContent(), run.input);
    assert.equal(await page.locator("[data-mind-engine]").textContent(), run.engine);
    assert.equal(await page.locator("[data-mind-answer]").textContent(), run.answer);
    assert.equal(await page.locator("[data-mind-system]").textContent(), run.system);
    assert.equal(await page.locator("[data-mind-note]").textContent(),
      `Recorded locally · ${length} tokens in ${seconds} s`);
    assert.equal(await page.locator("[data-mind-chart-title]").textContent(), `Entropy · 0–${bitScale} bits`);
    await action.click();
    await count.filter({ hasText: `${length} TOKENS` }).waitFor();
    assert.ok((await page.locator("[data-mind-rate]").textContent()).startsWith(
      `TOKEN ${length}/${length} · t +${seconds} s`));
    assert.deepEqual(await bars.evaluateAll(nodes => nodes.map(n => [n.title, n.style.height])),
      run.tokens.map(t => [t.bits.toFixed(3) + " bits", Math.round(t.bits / bitScale * 100) + "%"]));
    assert.ok(await page.locator(".mind-entropy").evaluate(chart => {
      const tray = document.querySelector("[data-exp-tray]").getBoundingClientRect();
      return chart.scrollWidth <= chart.clientWidth &&
        chart.getBoundingClientRect().bottom <= (tray.height ? tray.top : innerHeight);
    }), "replay chart fits above the tray for " + key);
  };
  assert.equal(await preset.getAttribute("aria-pressed"), "true");
  for (const key of Object.keys(recordings)) await checkRecording(key);
  assert.equal(await phase.textContent(), "MIND // STATIC");
  if (width === 390) {
    for (const w of [320, 360, 412, 768, 960, 1024, 390]) await resize(page, w, height);
  }
  await simulated.click();
  assert.equal(await input.inputValue(), draft);
  assert.equal(await bars.count(), 0);
  await action.click();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.getByText("MIND // DORMANT", { exact: true }).filter({ visible: true }).first().waitFor();
  assert.equal(await count.textContent(), "87 TOKENS");
  await page.reload();
  await page.locator("[data-mind-source]").filter({ hasText: "QWEN · REPLAY" }).waitFor();
  assert.equal(await recorded.getAttribute("aria-pressed"), "true");
  assert.equal(await select("spec").getAttribute("aria-pressed"), "true");
  await count.filter({ hasText: `${spec.tokens.length} TOKENS` }).waitFor();
  assert.equal(await bars.count(), spec.tokens.length);
  await simulated.click();
  await preset.click();
  await page.waitForFunction(() => document.querySelector("[data-mind-count]").textContent === "87 TOKENS");
  assert.equal(await page.locator(".mind-entropy span").count(), 87);
  assert.equal(await page.locator("[data-mind-source]").textContent(), "SIMULATED");
  await page.locator("[data-mind-preset]").last().click();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await phase.filter({ hasText: "STATIC" }).waitFor();
  assert.equal(await count.textContent(), "94 TOKENS");
  assert.equal(await page.locator(".mind-entropy span").count(), 94);
  assert.match(await action.textContent(), /Transmit/);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await phase.filter({ hasText: "DORMANT" }).waitFor();
  await action.click();
  await page.waitForFunction(() => document.querySelectorAll(".mind-entropy span").length > 0);
  await action.click();
  assert.match(await action.textContent(), /Transmit/);
  await input.fill("Keep this draft");
  await action.click();
  await recorded.click();
  assert.equal(await bars.count(), 0);
  assert.match(await action.textContent(), /Play run/);
  assert.equal(await speed.inputValue(), "1");
  await speed.selectOption("0.25");
  await action.click();
  await bars.first().waitFor();
  assert.ok(await speed.isDisabled());
  assert.match(await action.textContent(), /Stop/);
  await action.click();
  const partial = await bars.count();
  assert.ok(partial > 0 && partial < spec.tokens.length);
  await action.click();
  await bars.first().waitFor();
  await select("t1").click();
  assert.equal(await count.textContent(), "0 TOKENS");
  assert.equal(await speed.inputValue(), "0.25");
  assert.match(await action.textContent(), /Play run/);
  await action.click();
  await bars.first().waitFor();
  await simulated.click();
  assert.equal(await input.inputValue(), "Keep this draft");
  await page.waitForTimeout(250);
  assert.equal(await bars.count(), 0);
  assert.equal(await count.textContent(), "0 TOKENS");
  await recorded.click();
  assert.equal(await select("t1").getAttribute("aria-pressed"), "true");
  await speed.selectOption("1");
  for (const key of Object.keys(recordings)) await checkRecording(key);
  assert.match(await action.textContent(), /Play run/);
  assert.ok(await speed.isEnabled());
  await simulated.click();
  await preset.click();
  await count.filter({ hasText: "87 TOKENS" }).waitFor();
  assert.equal(await bars.count(), 87);
  await page.locator("[data-mind-canvas]").evaluate((canvas) =>
    canvas.getContext("webgl2").getExtension("WEBGL_lose_context").loseContext()
  );
  await page.locator("[data-mind-fallback]").waitFor();
  await action.waitFor({ state: "hidden" });
  assert.ok(await page.locator(".mind-console").isHidden());
  await page.close();
  console.log("PASS Mind", width, height);
}

try {
  await checkMind(390, 844);
  await checkMind(1440, 900);
  const page = await openPage(390, 844);
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type === "webgl2" ? null : original.call(this, type, ...args);
    };
  });
  await page.goto(site);
  await page.locator("[data-mind-link]").click();
  await page.waitForURL(experiment);
  await page.locator("[data-mind-fallback]").waitFor();
  assert.ok(await page.locator("[data-exp-tray-action]").isHidden());
  assert.ok(await page.locator(".mind-console").isHidden());
  assert.ok(await page.locator(".af-exp-tray__back").isVisible());
  assert.deepEqual(errors, []);
  console.log("PASS Mind poster fallback and browser errors");
} finally {
  await browser.close();
}
