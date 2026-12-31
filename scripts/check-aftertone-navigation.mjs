import assert from "node:assert/strict";

export async function checkAftertoneNavigation(browser, origin) {
  const page = await browser.newPage({ viewport: { width: 700, height: 844 } });
  try {
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => {
      window.instrumentAudio = [];
      window.AudioContext = class extends AudioContext {
        constructor(...args) {
          super(...args);
          window.instrumentAudio.push(this);
        }
      };
    });
    const openLab = async () => {
      const link = page.locator('#noc-nav a[href="/experiments.html"]');
      if (!await link.isVisible()) await page.locator(".noc-menu").click();
      await link.click();
    };
    await page.goto(origin + "/tools.html");
    await openLab();
    const enter = () => page.locator('main a[href="/experiments/aftertone.html"]').first().click();
    await enter();
    const freq = page.locator("#tuning");
    const relay = page.locator("#relay");
    const trayRelay = page.locator("[data-exp-tray-relay]");
    const protocol = "https://drop.nocthoughts.com/llms.txt";
    assert.equal(await relay.getAttribute("href"), null);
    const initial = await freq.inputValue();
    await page.locator("#save").click();
    for (let i = 0; i < 4; i++) {
      await page.locator("#seek").click();
      await page.locator("#save").click();
    }
    assert.notEqual(await freq.inputValue(), initial);
    assert.equal(await relay.isHidden(), true);
    assert.equal(await trayRelay.isHidden(), true);
    await page.locator("[data-exp-tray-action]").click({ timeout: 5000 });
    assert.match(await page.locator("#notice").innerText(), /Return line connected/);
    for (const link of [relay, trayRelay]) {
      assert.equal(await link.isVisible(), true);
      assert.equal(await link.getAttribute("href"), protocol);
    }
    await page.locator("[data-exp-tray-action]").click();
    assert.equal(await relay.getAttribute("href"), null);
    assert.equal(await trayRelay.isHidden(), true);
    await page.locator("#reply").click();
    assert.equal(await relay.isVisible(), true);
    await page.locator("#seek").click();
    assert.equal(await relay.isHidden(), true);
    await page.locator("#sound").click();
    await page.waitForFunction(() => window.instrumentAudio[0]?.state === "running");
    await openLab();
    await page.waitForURL(origin + "/experiments.html");
    await page.waitForFunction(() => window.instrumentAudio[0]?.state === "closed");
    await page.locator("[data-theme-cycle]").click();
    await enter();
    assert.equal(await relay.isHidden(), true);
    await page.locator("#seek").click();
    assert.notEqual(await freq.inputValue(), initial);
    assert.equal(await page.locator("#sound").getAttribute("aria-pressed"), "false");
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
