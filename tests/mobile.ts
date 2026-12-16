import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview } from "vite";
import { saveKey, validOuting } from "../game/save.ts";
import { browserOptions } from "./browser-options.ts";

const server = await preview({ preview: { host: "127.0.0.1", port: 4178 } });
const browser = await chromium.launch(browserOptions);
try {
  const page = await browser.newPage({
    viewport: { width: 844, height: 390 },
    isMobile: true,
    hasTouch: true,
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(20000);
  await page.addInitScript(() => {
    localStorage.setItem("wildlands.graphics", "potato");
    HTMLCanvasElement.prototype.requestPointerLock = () => {
      throw Error("Touch play requested mouse lock");
    };
  });
  await page.goto(server.resolvedUrls!.local[0]);
  await page.waitForSelector("#play:enabled", { timeout: 90000 });
  const tap = (id: string) => page.tap("#" + id);
  const shot = (name: string) =>
    page.screenshot({ path: "dist/mobile-" + name + ".png" });
  const session = await page.context().newCDPSession(page);
  type Point = { id: number; x: number; y: number };
  const send = (
    type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
    ...touchPoints: Point[]
  ) => session.send("Input.dispatchTouchEvent", { type, touchPoints });
  const center = async (selector: string, id: number) => {
    const rect = await page.locator(selector).boundingBox();
    assert.ok(rect);
    return {
      id,
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
    };
  };
  await tap("help");
  await page.waitForSelector("#instructions .touch-only");
  await shot("help");
  await tap("back");
  await tap("play");
  await page.waitForSelector("#joystick");
  await shot("landscape");
  const stick = await center("#joystick", 1);
  const sprint = { ...stick, y: stick.y - 90 };
  const swipe = { id: 2, x: 470, y: 180 };
  await send("touchStart", stick, swipe);
  await send("touchMove", sprint, { ...swipe, x: swipe.x + 90 });
  await page.waitForSelector("#joystick.sprint");
  await page.waitForFunction(
    () => document.querySelector("#bearing")!.textContent !== "N  0°",
  );
  await page.waitForTimeout(600);
  await shot("sprint");
  await send("touchEnd", swipe);
  const crouch = await center("#touch-crouch", 3);
  await send("touchStart", sprint, crouch);
  await send("touchEnd", crouch);
  await page.waitForSelector("#touch-crouch[aria-pressed=true]");
  assert.ok(await page.locator("#joystick.sprint").isVisible());
  await send("touchCancel");
  await page.waitForSelector("#joystick.sprint", { state: "detached" });
  await tap("touch-view");
  await tap("touch-zoom");
  await page.waitForSelector("#touch-view[aria-pressed=true]");
  assert.equal(await page.getAttribute("#touch-zoom", "aria-pressed"), "true");
  await page.waitForTimeout(450);
  await tap("touch-pause");
  await page.waitForSelector("#menu");
  const saved: unknown = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!),
    saveKey,
  );
  assert.ok(validOuting(saved));
  assert.ok(
    saved.position.z < -0.5 && saved.yaw !== 0 && saved.chase && saved.crouched,
  );
  await shot("pause");
  await tap("play");
  await tap("touch-zoom");
  await tap("touch-crouch");
  await tap("touch-view");
  await tap("touch-map");
  await page.waitForSelector("#map");
  await shot("map");
  await tap("map-in");
  await page.waitForFunction(
    () => document.querySelector("#scale")!.textContent === "625 m",
  );
  await tap("map-out");
  await page.waitForFunction(
    () => document.querySelector("#scale")!.textContent === "1250 m",
  );
  await page.setViewportSize({ width: 568, height: 320 });
  await shot("compact-map");
  for (const id of ["map-in", "map-out", "travel", "map-close"]) {
    const rect = await page.locator("#" + id).boundingBox();
    assert.ok(
      rect &&
        rect.width >= 44 &&
        rect.height >= 44 &&
        rect.y >= 0 &&
        rect.y + rect.height <= 320,
      id,
    );
  }
  await tap("map-close");
  const held = await center("#joystick", 1);
  await send("touchStart", held);
  await send("touchMove", { ...held, y: held.y - 80 });
  await page.waitForSelector("#joystick.sprint");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForSelector("#joystick.sprint", { state: "detached" });
  await send("touchEnd");
  await page.waitForTimeout(500);
  await shot("portrait");
  await tap("touch-map");
  await shot("portrait-map");
  await page.selectOption("#travel", { label: "Meadow crag" });
  await page.waitForFunction(() =>
    document.querySelector("#status")!.textContent.startsWith("Meadow"),
  );
  const approach = await center("#joystick", 1);
  await send("touchStart", approach);
  await send("touchMove", { ...approach, y: approach.y - 46 });
  await page.waitForSelector("#touch-climb");
  await send("touchEnd");
  await tap("touch-climb");
  await page.getByText("Release", { exact: true }).waitFor();
  await shot("climb");
  await tap("touch-jump");
  await page.getByText("Release", { exact: true }).waitFor({ state: "hidden" });
  await tap("touch-map");
  await page.selectOption("#travel", { label: "Reset to camp" });
  await page.waitForFunction(() =>
    document.querySelector("#status")!.textContent.startsWith("Base camp"),
  );
  // Look down and left at the camp crates.
  await send("touchStart", { id: 1, x: 200, y: 380 });
  await send("touchMove", { id: 1, x: 145, y: 410 });
  await send("touchEnd");
  await tap("touch-carry");
  await page.getByText("Set down", { exact: true }).waitFor();
  await tap("touch-carry");
  await tap("touch-pause");
  await shot("portrait-menu");
  assert.deepEqual(errors, []);
  console.log(
    "Touch movement, look, sprint, cancellation, rotation, crouch, camera, pause, map, climbing, carry and reset passed",
  );
} finally {
  await browser.close();
  await server.close();
}
