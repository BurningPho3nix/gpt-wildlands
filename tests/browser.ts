import { browserOptions } from "./browser-options.ts";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview } from "vite";

const server = await preview({ preview: { host: "127.0.0.1", port: 4175 } });
const browser = await chromium.launch(browserOptions);
try {
  // The corrupt-model test needs to intercept network requests before caching.
  const p = await browser.newPage({
    viewport: { width: 1024, height: 640 },
    serviceWorkers: "block",
  });
  const errors: string[] = [];
  p.on("console", (m) => {
    if (m.type() === "error") {
      errors.push(m.text());
      console.error(m.text().slice(0, 800));
    }
  });
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e);
  });
  p.setDefaultTimeout(90000);
  if (process.env.PRESET)
    await p.addInitScript(
      (name) => localStorage.setItem("wildlands.graphics", name),
      process.env.PRESET,
    );
  await p.goto(server.resolvedUrls!.local[0]);
  await p.waitForSelector("#play:enabled", { timeout: 120000 });
  const build = p.locator("#build");
  assert.ok(await build.isVisible());
  assert.match(await build.innerText(), /^(Commit [a-f0-9]{7}|Local build)$/i);
  const cores = await p.evaluate(() => navigator.hardwareConcurrency);
  const workers = await Promise.all(
    p.workers().map((worker) => worker.evaluate(() => self.name)),
  );
  assert.equal(
    workers.filter((name) => name === "Simulation").length,
    Number(cores > 1),
  );
  const sceneryCount = workers.filter((name) => name === "Scenery").length;
  assert.ok(sceneryCount <= Math.max(0, cores - 2));
  assert.ok(sceneryCount >= Math.min(2, Math.max(0, cores - 2)));
  console.log("Logical CPUs", cores, "active game workers", workers);
  assert.equal((await p.locator("#play").textContent())!, "Explore");
  await p.click("#graphics");
  assert.deepEqual(await p.locator("#presets button").allTextContents(), [
    "potato",
    "normal",
    "high",
    "get wrecked",
  ]);
  const fullscreen = p.getByRole("checkbox", { name: "Fullscreen" });
  assert.equal(await fullscreen.isChecked(), false);
  await fullscreen.check();
  await p.waitForFunction(
    () => document.fullscreenElement === document.documentElement,
  );
  await fullscreen.uncheck();
  await p.waitForFunction(() => !document.fullscreenElement);
  await fullscreen.check();
  await p.waitForFunction(() => !!document.fullscreenElement);
  await p.evaluate(() => document.exitFullscreen());
  await p.waitForSelector("#fullscreen:enabled:not(:checked)");
  await p.click("#close");
  const full = process.env.V3D && !process.env.QUICK && !process.env.PRESET;
  const timeOrigin = await p.evaluate(() => performance.timeOrigin);
  async function changePreset(name: import("../game/quality.ts").Preset) {
    await p.click("#graphics");
    const selected = p.locator("#presets button").filter({ hasText: name });
    if (name === "high" || name === "get wrecked") {
      // The alpine passes run after the scene has been multisampled. Check
      // the scene framebuffer while it is bound, not the presentation canvas.
      await p.evaluate(() => {
        const proto = WebGL2RenderingContext.prototype;
        const clear = proto.clear;
        proto.clear = function (mask) {
          if (
            mask & this.COLOR_BUFFER_BIT &&
            this.getParameter(this.SAMPLES) >= 4
          ) {
            (this.canvas as HTMLCanvasElement).dataset.msaa = "true";
            proto.clear = clear;
          }
          clear.call(this, mask);
        };
      });
    }
    await selected.click();
    await p.waitForSelector("#close:enabled");
    assert.equal(
      await selected.getAttribute("aria-pressed"),
      "true",
      (await p.locator("#quality-status").textContent())!,
    );
    assert.equal(await p.evaluate(() => performance.timeOrigin), timeOrigin);
    assert.equal(await p.locator("#view").count(), 1);
    assert.equal(
      await p.evaluate(
        () =>
          document
            .querySelector<HTMLCanvasElement>("#view")!
            .getContext("webgl2")!
            .getContextAttributes()!.antialias,
      ),
      name === "normal",
    );
    if (name === "high" || name === "get wrecked")
      assert.equal(await p.getAttribute("#view", "data-msaa"), "true");
    await p.click("#close");
    console.log("Applied without navigation", name);
  }
  if (full) {
    await changePreset("normal");
    await p.screenshot({ path: "dist/normal.png" });
    await changePreset("potato");
    // A corrupt model must leave the active renderer and saved preset intact.
    await p.route(
      "**/hiker2*.glb",
      (route) => route.fulfill({ body: "invalid model" }),
      { times: 1 },
    );
    await p.click("#graphics");
    await p.getByRole("button", { name: "normal" }).click();
    await p.waitForSelector("#close:enabled");
    assert.match(
      (await p.locator("#quality-status").textContent())!,
      /Still using potato/,
    );
    assert.equal(
      await p.evaluate(() => localStorage.getItem("wildlands.graphics")),
      "potato",
    );
    await p.click("#close");
  }
  await p.screenshot({ path: "dist/title.png" });
  assert.equal(await p.locator("#race").count(), 0);
  await p.click("#help");
  await p.waitForSelector("#instructions");
  await p.click("#back");
  await p.click("#play");
  await p.waitForSelector("#hud", { timeout: 60000 });
  assert.ok(await p.locator("#touch").isHidden());
  assert.ok(await build.isVisible());
  await p.waitForTimeout(1200);
  await p.screenshot({ path: "dist/play.png" });
  assert.match((await p.locator("#status").textContent())!, /Base camp/);
  assert.equal((await p.locator("#bearing").textContent())!, "N  0°");
  await p.keyboard.press("v");
  await p.waitForTimeout(500);
  await p.screenshot({ path: "dist/body.png" });
  await p.keyboard.down("c");
  await p.waitForTimeout(500);
  await p.screenshot({ path: "dist/crouch.png" });
  await p.keyboard.up("c");
  await p.keyboard.press("v");
  const look = (x: number, y: number, count: number) =>
    p.evaluate(
      ([movementX, movementY, count]) => {
        for (let i = 0; i < count; i++)
          window.dispatchEvent(
            new MouseEvent("mousemove", { movementX, movementY }),
          );
      },
      [x, y, count],
    );
  await look(0, 150, 5);
  await p.waitForTimeout(500);
  await p.screenshot({ path: "dist/boots.png" });
  await p.keyboard.down("c");
  await p.waitForTimeout(300);
  await p.screenshot({ path: "dist/knees.png" });
  await p.keyboard.up("c");
  await p.keyboard.press("r");
  await look(187, 0, 8);
  await p.waitForFunction(() =>
    document
      .querySelector<HTMLElement>("#bearing")!
      .textContent.includes("180"),
  );
  await p.keyboard.down("w");
  await p.waitForTimeout(1040);
  await p.keyboard.up("w");
  await p.waitForTimeout(450);
  await p.screenshot({ path: "dist/mirror.png" });
  await p.keyboard.press("r");
  await p.mouse.down();
  await p.mouse.up();
  await p.waitForTimeout(150);
  await p.keyboard.press("Escape");
  await p.waitForSelector("#menu");
  assert.equal((await p.locator("#play").textContent())!, "Resume");
  await p.waitForTimeout(1400);
  await p.click("#play");
  await p.waitForSelector("#hud");
  await p.keyboard.press("m");
  await p.waitForSelector("#map");
  assert.ok(await p.locator("#travel").isHidden());
  const explored = () =>
    p.evaluate(() => {
      const c = document
        .querySelector<HTMLCanvasElement>("#chart")!
        .getContext("2d")!;
      return [
        [2500, 2500],
        [2575, 2485],
        [2535, 2492],
        [13, 13],
      ].map(([x, y]) => c.getImageData(x, y, 1, 1).data[3]);
    });
  await p.waitForFunction(
    () => document.querySelector<HTMLElement>("#coverage")!.textContent,
  );
  assert.deepEqual(await explored(), [255, 0, 0, 0]);
  assert.equal(await p.locator(".site:visible").count(), 1);
  await p.screenshot({ path: "dist/map.png" });
  await p.keyboard.press("Equal");
  await p.waitForFunction(
    () =>
      document.querySelector<HTMLElement>("#scale")!.textContent === "625 m",
  );
  for (let i = 0; i < 5; i++) await p.keyboard.press("Equal");
  await p.waitForFunction(
    () =>
      document.querySelector<HTMLElement>("#scale")!.textContent === "19.53 m",
  );
  await p.screenshot({ path: "dist/local-map.png" });
  await p.keyboard.press("7");
  await p.waitForFunction(() =>
    document
      .querySelector<HTMLElement>("#status")!
      .textContent.startsWith("Meadow"),
  );
  await p.keyboard.press("m");
  await p.waitForFunction(
    () =>
      document.querySelector<HTMLElement>("#scale")!.textContent === "1250 m",
  );
  assert.deepEqual(await explored(), [255, 255, 0, 0]);
  await p.screenshot({ path: "dist/travel-map.png" });
  await p.keyboard.press("m");
  await p.screenshot({ path: "dist/crag.png" });
  await p.keyboard.down("f");
  await p.keyboard.down("w");
  await p.waitForFunction(
    () =>
      document
        .querySelector<HTMLElement>("#hint")!
        .textContent.includes("Traverse"),
    null,
    { timeout: 10000 },
  );
  await p.keyboard.up("w");
  await p.screenshot({ path: "dist/grip.png" });
  await p.keyboard.press("v");
  await p.waitForTimeout(500);
  await p.screenshot({ path: "dist/climb.png" });
  await p.keyboard.press("v");
  await p.keyboard.down("w");
  await p.waitForFunction(
    () =>
      document
        .querySelector<HTMLElement>("#hint")!
        .textContent.includes("Pulling"),
    null,
    { timeout: 10000 },
  );
  await p.keyboard.up("w");
  await p.keyboard.up("f");
  await p.waitForFunction(
    () => !document.querySelector<HTMLElement>("#hint")!.textContent,
  );
  await p.mouse.move(512, 580);
  await p.waitForTimeout(600);
  await p.screenshot({ path: "dist/meadow.png" });
  for (const [key, name, photo] of [
    ["2", "North summit", "hares"],
    ["3", "Glacier pass"],
    ["4", "Wind ridge"],
    ["5", "South saddle"],
    ["6", "East spur"],
    ["8", "Cedar grove", "grove"],
    ["9", "Fox hollow", "fox"],
    ["Shift+1", "Juniper hill", "juniper"],
    ["Shift+2", "Granite crown", "crown"],
    ["Shift+3", "Fir shoulder", "fir"],
    ["Shift+4", "West divide", "divide"],
    ["1", "Base camp"],
  ]) {
    await p.keyboard.press(key);
    await p.waitForFunction(
      (label) =>
        document
          .querySelector<HTMLElement>("#status")!
          .textContent.startsWith(label),
      name,
    );
    await p.waitForTimeout(450);
    if (key === "2") await p.screenshot({ path: "dist/summit.png" });
    if (key.startsWith("Shift"))
      await p.screenshot({ path: "dist/" + photo + ".png" });
    else if (photo) {
      await look(0, 142, 1);
      await p.mouse.down({ button: "right" });
      await p.waitForTimeout(360);
      await p.screenshot({ path: "dist/" + photo + ".png" });
      await p.mouse.up({ button: "right" });
    }
  }
  if (full) {
    await p.keyboard.press("Shift+1");
    await p.waitForFunction(() =>
      document
        .querySelector<HTMLElement>("#status")!
        .textContent.startsWith("Juniper"),
    );
    await p.keyboard.press("v");
    await look(121, 23, 2);
    await p.waitForTimeout(800);
    const bearing = (await p.locator("#bearing").textContent())!;
    const location = (await p.locator("#status").textContent())!;
    assert.notEqual(bearing, "N  0°");
    for (const name of ["normal", "high", "get wrecked", "potato"] as const) {
      await p.keyboard.press("Escape");
      await p.waitForSelector("#menu");
      await changePreset(name);
      assert.equal((await p.locator("#play").textContent())!, "Resume");
      await p.click("#play");
      await p.waitForSelector("#hud");
      await p.waitForFunction(
        (label) =>
          document
            .querySelector<HTMLElement>("#fps")!
            .textContent.startsWith(label),
        name,
      );
      assert.equal((await p.locator("#status").textContent())!, location);
      assert.equal((await p.locator("#bearing").textContent())!, bearing);
      assert.equal(
        await p.evaluate(() => localStorage.getItem("wildlands.graphics")),
        name,
      );
      await p.screenshot({ path: "dist/switched-" + name + ".png" });
    }
    await p.keyboard.press("v");
    await p.keyboard.press("1");
    await p.waitForFunction(() =>
      document
        .querySelector<HTMLElement>("#status")!
        .textContent.startsWith("Base camp"),
    );
  }
  await p.keyboard.press("m");
  await p.waitForFunction(
    () => document.querySelectorAll(".site:not([hidden])").length === 13,
  );
  const saved = (await p.locator("#coverage").textContent())!;
  await p.reload();
  await p.waitForSelector("#play:enabled");
  assert.equal((await p.locator("#play").textContent())!, "Continue");
  await p.click("#play");
  await p.keyboard.press("m");
  await p.waitForFunction(
    () => document.querySelector<HTMLElement>("#coverage")!.textContent,
  );
  assert.equal((await p.locator("#coverage").textContent())!, saved);
  assert.deepEqual(await explored(), [255, 255, 0, 0]);
  await p.screenshot({ path: "dist/restored-map.png" });
  assert.deepEqual(errors, []);
  console.log("Menu, controls, exploration, camera and pause passed");
} finally {
  await browser.close();
  server.httpServer.close();
}
