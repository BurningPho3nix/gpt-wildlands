import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright";
import { preview } from "vite";
import { saveKey } from "../game/save.ts";
import { browserOptions } from "./browser-options.ts";

// Serve a second shell and worker version without rewriting the build on disk.
let publishUpdate = false;
const server = await preview({
  preview: { host: "127.0.0.1", port: 4177 },
  plugins: [
    {
      name: "test-update",
      configurePreviewServer(server) {
        server.middlewares.use((request, response, next) => {
          if (!publishUpdate) return next();
          if (request.url === "/sw.js") {
            response.setHeader("Content-Type", "text/javascript");
            response.end(
              readFileSync("dist/sw.js", "utf8").replace(
                '"version":"',
                '"version":"next-',
              ),
            );
          } else if (request.url === "/") {
            response.setHeader("Content-Type", "text/html");
            response.end(
              readFileSync("dist/index.html", "utf8").replace(
                "<body>",
                "<body data-updated>",
              ),
            );
          } else next();
        });
      },
    },
  ],
});
// Chromium disables installation in an incognito context.
const context = await chromium.launchPersistentContext("", {
  ...browserOptions,
  viewport: { width: 1024, height: 640 },
});
try {
  context.setDefaultTimeout(90000);
  const url = server.resolvedUrls!.local[0];
  const page = await context.newPage();
  await page.goto(url);
  await page.waitForSelector("#play:enabled");
  const client = await context.newCDPSession(page);
  const manifest = await client.send("Page.getAppManifest");
  assert.deepEqual(manifest.errors, []);
  assert.equal(manifest.url, url + "manifest.webmanifest");
  await page.waitForFunction(
    () =>
      navigator.serviceWorker.controller &&
      document.getElementById("offline")?.textContent === "Ready offline",
  );
  const { installabilityErrors } = await client.send(
    "Page.getInstallabilityErrors",
  );
  assert.deepEqual(installabilityErrors, []);
  const cached = await page.evaluate(async () => {
    const paths = [];
    for (const key of await caches.keys()) {
      const cache = await caches.open(key);
      for (const request of await cache.keys())
        paths.push(new URL(request.url).pathname);
    }
    return paths;
  });
  for (const file of readdirSync("dist/assets"))
    assert.ok(cached.includes("/assets/" + file), file);
  for (const file of readdirSync("public"))
    assert.ok(cached.includes("/" + file), file);
  console.log("Installable with", cached.length, "cached files");
  await page.screenshot({ path: "dist/pwa.png" });
  await page.click("#play");
  await page.waitForSelector("#hud");
  await page.keyboard.press("Escape");
  await page.waitForSelector("#new-exploration:visible");
  const saved = await page.evaluate(
    (key) => localStorage.getItem(key),
    saveKey,
  );
  assert.ok(saved);
  const second = await context.newPage();
  await second.goto(url);
  await second.waitForSelector("#play:enabled");
  await page.bringToFront();
  publishUpdate = true;
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    await registration.update();
  });
  const update = page.getByRole("button", { name: /Update ready/ });
  await update.waitFor();
  assert.equal(await page.locator("body[data-updated]").count(), 0);
  // The downloaded update should work even if the network drops before the click.
  await context.setOffline(true);
  await update.click();
  await page.waitForSelector("body[data-updated] #play:enabled");
  assert.equal(await page.innerText("#play"), "Continue");
  assert.equal(
    await page.evaluate((key) => localStorage.getItem(key), saveKey),
    saved,
  );
  assert.equal(await update.isVisible(), false);
  await second.getByRole("button", { name: /Update ready/ }).waitFor();
  assert.equal(await second.locator("body[data-updated]").count(), 0);
  await second.close();
  console.log(
    "Update button activated the new shell offline and preserved the save",
  );
  await page.close();

  // A new window must work with neither the network nor the HTTP cache.
  const offline = await context.newPage();
  const session = await context.newCDPSession(offline);
  await session.send("Network.clearBrowserCache");
  const response = await offline.goto(url);
  assert.ok(response?.fromServiceWorker());
  const icon = await offline
    .locator('link[rel="icon"]')
    .evaluate(async (link) => {
      const image = new Image();
      image.src = (link as HTMLLinkElement).href;
      await image.decode();
      return image.src;
    });
  assert.equal(icon, url + "icon.svg");
  await offline.waitForSelector("#play:enabled");
  assert.equal(await offline.innerText("#play"), "Continue");
  await offline.click("#graphics");
  const preset = offline.locator("#presets button[aria-pressed=false]").first();
  const name = await preset.innerText();
  await preset.click();
  await offline.waitForSelector("#close:enabled");
  assert.equal(
    await offline.innerText("#presets button[aria-pressed=true]"),
    name,
  );
  await offline.click("#close");
  await offline.click("#play");
  await offline.waitForSelector("#hud");
  await offline.keyboard.press("2");
  await offline.waitForFunction(() =>
    document.getElementById("status")?.textContent.startsWith("North summit"),
  );
  console.log("Offline launch, save, graphics switch and fast travel passed");
} finally {
  await context.close();
  await server.close();
}
