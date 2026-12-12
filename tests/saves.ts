import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { chromium } from "playwright";
import { preview } from "vite";
import { browserOptions } from "./browser-options.ts";
import { validOuting, saveKey } from "../game/save.ts";

const server = await preview({ preview: { host: "127.0.0.1", port: 4176 } });
const profile = await mkdtemp(join(tmpdir(), "wildlands-saves-"));
const errors: string[] = [];
let context!: import("playwright").BrowserContext,
  page!: import("playwright").Page;
async function open(name = "source") {
  context = await chromium.launchPersistentContext(join(profile, name), {
    ...browserOptions,
    viewport: { width: 1024, height: 640 },
  });
  page = context.pages()[0];
  page.setDefaultTimeout(60000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(server.resolvedUrls!.local[0]);
  await page.waitForSelector("#play:enabled");
}
async function play(title: string) {
  assert.equal((await page.locator("#play").textContent())!, title);
  await page.click("#play");
  await page.waitForSelector("#hud");
}
const read = async () => {
  const data: unknown = await readRaw();
  assert.ok(validOuting(data));
  return data;
};
const readRaw = () =>
  page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) ?? "null"),
    saveKey,
  );
const location = () => page.locator("#status").textContent();
try {
  await open();
  assert.ok(await page.locator("#new-exploration").isHidden());
  await play("Explore");
  await page.keyboard.press("Shift+1");
  await page.keyboard.press("v");
  await page.evaluate(() =>
    window.dispatchEvent(
      new MouseEvent("mousemove", { movementX: 250, movementY: 120 }),
    ),
  );
  await page.keyboard.down("w");
  await page.waitForTimeout(1400);
  await page.keyboard.up("w");
  await page.waitForFunction(
    (key) => JSON.parse(localStorage.getItem(key) ?? "null")?.chase,
    saveKey,
  );
  const auto = await read();
  assert.ok(auto.position.x < -2800 && auto.position.z < -2348);
  assert.notEqual(auto.yaw, 0);
  assert.notEqual(auto.pitch, 0);
  const before = await location();
  const heading = (await page.locator("#bearing").textContent())!;
  // Close on a new heading before the next timer fires.
  await page.evaluate(() =>
    window.dispatchEvent(
      new MouseEvent("mousemove", { movementX: 130, movementY: 0 }),
    ),
  );
  await page.waitForFunction(
    (h) => document.querySelector<HTMLElement>("#bearing")!.textContent !== h,
    heading,
  );
  const lastHeading = (await page.locator("#bearing").textContent())!;
  await page.close();
  await context.close();
  await open();
  const saved = await read();
  assert.notEqual(saved.yaw, auto.yaw);
  assert.match(
    (await page.locator("#location").textContent())!,
    /Juniper hill/,
  );
  await page.screenshot({ path: "dist/continue.png" });
  const localData = () =>
    page.evaluate(() => JSON.stringify({ ...localStorage }));
  const sourceData = await localData();
  await page.click("#new-exploration");
  assert.match(
    (await page.locator("#transfer-status").textContent())!,
    /Juniper hill/,
  );
  await page.screenshot({ path: "dist/new.png" });
  await page.click("#cancel-transfer");
  assert.equal(await localData(), sourceData);
  await page.click("#transfer");
  await page.screenshot({ path: "dist/transfer.png" });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.click("#export-save"),
  ]);
  assert.match(download.suggestedFilename(), /^wildlands-.*\.json$/);
  const file = join(profile, "transfer.json");
  await download.saveAs(file);
  await page.click("#cancel-transfer");
  await play("Continue");
  await page.waitForFunction(
    () => document.querySelector<HTMLElement>("#status")!.textContent,
  );
  assert.equal(await location(), before);
  assert.equal((await page.locator("#bearing").textContent())!, lastHeading);
  await page.keyboard.press("Escape");
  await page.waitForSelector("#menu");
  const resumed = await read();
  assert.equal(resumed.chase, true);
  assert.equal(resumed.pitch, saved.pitch);
  assert.ok(
    Math.hypot(
      resumed.position.x - saved.position.x,
      resumed.position.z - saved.position.z,
    ) < 0.05,
  );
  assert.match((await page.locator("#save-status").textContent())!, /Saved/);
  await play("Resume");
  await page.keyboard.press("r");
  await page.waitForFunction(() =>
    document
      .querySelector<HTMLElement>("#status")!
      .textContent.startsWith("Base camp"),
  );
  await page.keyboard.press("Escape");
  await page.waitForSelector("#menu");
  assert.ok(Math.abs((await read()).position.x) < 0.001);
  await page.reload();
  await page.waitForSelector("#play:enabled");
  assert.match((await page.locator("#location").textContent())!, /Base camp/);
  await page.evaluate((key) => localStorage.setItem(key, "broken"), saveKey);
  await page.reload();
  await page.waitForSelector("#play:enabled");
  await play("Explore");
  await page.keyboard.press("Escape");
  await page.waitForSelector("#menu");
  assert.ok(Math.abs((await read()).position.x) < 0.001);
  await page.addInitScript(() =>
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new Error("storage disabled");
      },
    }),
  );
  await page.reload();
  await page.waitForSelector("#play:enabled");
  await play("Explore");
  await page.keyboard.press("Escape");
  await page.waitForSelector("#menu");
  assert.match(
    (await page.locator("#save-status").textContent())!,
    /Couldn’t save/,
  );
  await context.close();
  await open("destination");
  await page.click("#transfer");
  assert.ok(await page.locator("#export-save").isDisabled());
  await choose();
  assert.equal(
    (await page.locator("#transfer-title").textContent())!,
    "Import save?",
  );
  assert.equal(
    (await page.locator("#apply-save").textContent())!,
    "Confirm import",
  );
  await page.keyboard.press("Escape");
  assert.equal(await readRaw(), null);
  await play("Explore");
  await page.keyboard.press("8");
  await page.waitForFunction(() =>
    document
      .querySelector<HTMLElement>("#status")!
      .textContent.startsWith("Cedar grove"),
  );
  await page.keyboard.press("m");
  await page.waitForSelector("#map");
  await page.keyboard.press("Escape");
  await page.waitForSelector("#menu");
  const old = await read();
  await page.evaluate(() =>
    localStorage.setItem("wildlands.graphics", "potato"),
  );
  await page.click("#transfer");
  await page.setInputFiles("#save-file", {
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from("{}"),
  });
  await page.getByText("Invalid or unsupported", { exact: false }).waitFor();
  assert.deepEqual(await read(), old);
  async function choose() {
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      page.click("#import-save"),
    ]);
    await chooser.setFiles(file);
    await page.waitForSelector("#apply-save");
    assert.match(
      (await page.locator("#transfer-status").textContent())!,
      /Juniper hill/,
    );
  }
  const beforeImport = await localData();
  await choose();
  assert.equal(
    (await page.locator("#transfer-title").textContent())!,
    "Replace local save?",
  );
  assert.match(
    (await page.locator("#transfer-status").textContent())!,
    /Cedar grove/,
  );
  assert.equal(
    (await page.locator("#apply-save").textContent())!,
    "Replace save",
  );
  assert.equal(
    await page.evaluate(() => document.activeElement!.id),
    "cancel-transfer",
  );
  await page.click("#cancel-transfer");
  assert.equal(await localData(), beforeImport);
  assert.deepEqual(await read(), old);
  await page.click("#transfer");
  await choose();
  await page.screenshot({ path: "dist/import.png" });
  await page.evaluate((key) => {
    const outing: import("../game/save.ts").Outing = JSON.parse(
      localStorage.getItem(key) ?? "null",
    );
    outing.yaw = 1.2;
    localStorage.setItem(key, JSON.stringify(outing));
  }, saveKey);
  await page.click("#apply-save");
  assert.match(
    (await page.locator("#transfer-status").textContent())!,
    /local save changed/,
  );
  assert.equal((await read()).yaw, 1.2);
  await page.click("#apply-save");
  await page.waitForSelector("#transfers", { state: "hidden" });
  assert.deepEqual((await read()).position, saved.position);
  assert.equal(
    await page.evaluate(() => localStorage.getItem("wildlands.graphics")),
    "potato",
  );
  await play("Continue");
  await page.keyboard.press("m");
  await page.waitForSelector("#map");
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll(".site:not([hidden])")).some((s) =>
      s.textContent.includes("Juniper hill"),
    ),
  );
  assert.ok(
    !(await page.locator(".site:visible").allTextContents()).some((t) =>
      t.includes("Cedar grove"),
    ),
  );
  await page.reload();
  await page.waitForSelector("#play:enabled");
  assert.match(
    (await page.locator("#location").textContent())!,
    /Juniper hill/,
  );
  await page.click("#new-exploration");
  await page.getByRole("button", { name: "Start new exploration" }).click();
  await page.waitForSelector("#hud");
  await page.waitForFunction(() =>
    document
      .querySelector<HTMLElement>("#status")!
      .textContent.startsWith("Base camp"),
  );
  assert.equal((await page.locator("#bearing").textContent())!, "N  0°");
  await page.keyboard.press("m");
  await page.waitForSelector("#map");
  await page.waitForFunction(
    () => document.querySelectorAll(".site:not([hidden])").length === 1,
  );
  assert.match(
    (await page.locator(".site:visible").textContent())!,
    /Base camp/,
  );
  await page.keyboard.press("Escape");
  await page.waitForSelector("#menu");
  assert.equal((await read()).chase, false);
  assert.equal(
    await page.evaluate(() => localStorage.getItem("wildlands.graphics")),
    "potato",
  );
  await page.reload();
  await page.waitForSelector("#play:enabled");
  assert.match((await page.locator("#location").textContent())!, /Base camp/);
  assert.ok(await page.locator("#new-exploration").isVisible());
  assert.deepEqual(errors, []);
  console.log(
    "New exploration, clean map, cancellation and overwrite warnings passed",
  );
  console.log(
    "Save download, invalid import, cancellation, cross-profile map replacement and reload passed",
  );
  console.log(
    "Autosave, browser restart, resume, reset, invalid data and blocked storage passed",
  );
} finally {
  await context?.close();
  server.httpServer.close();
  await rm(profile, { recursive: true, force: true });
}
