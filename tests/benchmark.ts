import { isPreset, profiles } from "../game/quality.ts";
import { instrumentGpu } from "./gpu-stats.ts";
import { writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { preview } from "vite";

declare global {
  interface Window {
    completed: number;
    capture?: ((base64: string) => void) | null;
  }
}
const preset = process.argv[2] || "potato";
if (!isPreset(preset)) throw Error("Unknown graphics preset");
const server = await preview({ preview: { host: "127.0.0.1", port: 4177 } });
const { pixels, piMultiplier } = profiles[preset];
const width = Math.sqrt((pixels * 16) / 9);
console.log(
  `Pi 5 reference for 60 FPS at ${piMultiplier}× throughput: ${60 / piMultiplier} FPS`,
);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  headless: true,
  channel: "chromium",
  args: [
    "--enable-gpu",
    "--enable-gpu-compositing",
    "--enable-native-gpu-memory-buffers",
    "--disable-frame-rate-limit",
    "--disable-gpu-vsync",
    "--use-gl=angle",
    "--use-angle=gles",
    "--ignore-gpu-blocklist",
    "--ozone-platform=x11",
  ],
});
try {
  const session = await browser.newBrowserCDPSession();
  console.log((await session.send("SystemInfo.getInfo")).gpu.featureStatus);
  const page = await browser.newPage({
    viewport: { width, height: (width * 9) / 16 },
  });
  const metrics = await page.context().newCDPSession(page);
  await metrics.send("Performance.enable", { timeDomain: "threadTicks" });
  async function mainThreadTime() {
    const sample = await metrics.send("Performance.getMetrics");
    return sample.metrics.find((m) => m.name === "TaskDuration")!.value;
  }
  if (process.env.SINGLE_THREAD === "1")
    await page.addInitScript(() =>
      Object.defineProperty(navigator, "hardwareConcurrency", { value: 1 }),
    );
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 650));
  });
  await page.addInitScript(
    (name) => localStorage.setItem("wildlands.graphics", name),
    preset,
  );
  const profile = process.env.GPU_STATS === "1";
  if (profile) await page.addInitScript(instrumentGpu);
  // Track completed GPU submissions without forcing a framebuffer readback.
  await page.addInitScript(() => {
    const request = window.requestAnimationFrame.bind(window);
    const fences: WebGLSync[] = [];
    window.completed = 0;
    window.requestAnimationFrame = (callback) =>
      request(function pump(now) {
        const gl = document
          .querySelector<HTMLCanvasElement>("#view")
          ?.getContext("webgl2");
        while (
          gl &&
          fences.length &&
          gl.getSyncParameter(fences[0], gl.SYNC_STATUS) === gl.SIGNALED
        ) {
          gl.deleteSync(fences.shift()!);
          window.completed++;
        }
        if (fences.length >= 5) {
          setTimeout(() => request(pump), 1);
          return;
        }
        window.gpuStats?.begin(gl);
        callback(now);
        window.gpuStats?.end(gl);
        if (window.capture && gl) {
          window.capture(
            (gl.canvas as HTMLCanvasElement)
              .toDataURL("image/png")
              .split(",")[1],
          );
          window.capture = null;
        }
        if (gl && !document.querySelector<HTMLElement>("#hud")!.hidden) {
          fences.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!);
          gl.flush();
        }
      });
  });
  await page.goto(server.resolvedUrls!.local[0]);
  await page.waitForSelector("#play:enabled", { timeout: 120000 });
  console.log(
    await page.evaluate(() => {
      const gl = document.querySelector("canvas")!.getContext("webgl2")!;
      return gl.getParameter(
        gl.getExtension("WEBGL_debug_renderer_info")!.UNMASKED_RENDERER_WEBGL,
      );
    }),
  );
  console.log(
    "Active game workers",
    await Promise.all(
      page.workers().map((worker) => worker.evaluate(() => self.name)),
    ),
  );
  // Verify the starting resolution before adaptive scaling can take effect.
  const initial = await page
    .locator("#view")
    .evaluate(
      (canvas: HTMLCanvasElement) => canvas.width + "x" + canvas.height,
    );
  console.log(preset, "initial render size", initial);
  if (initial !== width + "x" + (width * 9) / 16)
    throw Error("Unexpected initial render size for " + preset);
  await page.click("#play");
  await page.waitForSelector("#hud");
  async function measure(name: string, seconds: number, reverse = false) {
    await page.waitForTimeout(2500);
    const sample = () =>
      page.evaluate(() => [
        window.completed,
        performance.now(),
        document.querySelector<HTMLCanvasElement>("#view")!.width,
        document.querySelector<HTMLCanvasElement>("#view")!.height,
      ]);
    if (profile) await page.evaluate(() => window.gpuStats!.start());
    const cpuStart = await mainThreadTime();
    const [start, t0] = await sample();
    const samples = [];
    let frames = start,
      last = t0;
    await page.keyboard.down("w");
    for (let i = 0; i < seconds; i++) {
      await page.waitForTimeout(1000);
      const [n, t, w, h] = await sample();
      samples.push({
        fps: +(((n - frames) * 1000) / (t - last)).toFixed(1),
        pixels: w + "x" + h,
      });
      frames = n;
      last = t;
      if (reverse && i + 1 === seconds / 2) {
        await page.keyboard.up("w");
        await page.keyboard.down("s");
      }
    }
    await page.keyboard.up(reverse ? "s" : "w");
    const cpu = 1000 * ((await mainThreadTime()) - cpuStart);
    console.log(
      name,
      "main thread CPU ms per completed frame",
      (cpu / (frames - start)).toFixed(2),
    );
    if (profile)
      console.log(
        name,
        "per submitted frame",
        await page.evaluate(() => window.gpuStats!.stop()),
      );
    const fps = ((frames - start) * 1000) / (last - t0);
    console.log(
      name,
      "GPU completed FPS",
      fps.toFixed(2),
      "frames",
      frames - start,
      samples,
    );
    // Read a fresh frame after sampling. A page screenshot can block while
    // Chromium is presenting an uncapped WebGL animation.
    const picture = await page.evaluate(
      () => new Promise<string>((resolve) => (window.capture = resolve)),
    );
    writeFileSync("dist/" + name + ".png", Buffer.from(picture, "base64"));
    if (errors.length) throw Error(errors.join("\n"));
  }
  // At the 200× reference rate eight seconds may include only two frames.
  // Allow at least a dozen completed frames at that rate on the Pi.
  await measure("bench", Math.max(8, 2 * Math.ceil(piMultiplier / 10)), true);
  if (process.env.ROUTES) {
    await page.keyboard.press("r");
    await page.keyboard.press("v");
    await measure("hike", 6, true);
    await page.keyboard.press("7");
    await page.keyboard.down("f");
    await measure("ascent", 6);
    await page.keyboard.up("f");
    await page.keyboard.press("v");
    await page.keyboard.press("2");
    await measure("ridge", 6, true);
    await page.keyboard.press("1");
    await page.evaluate(() => {
      for (let i = 0; i < 8; i++)
        window.dispatchEvent(new MouseEvent("mousemove", { movementX: 187 }));
    });
    await measure("reflection", 4, true);
    if (process.env.OUTER) {
      await page.keyboard.press("Shift+1");
      await measure("juniper", 6, true);
      await page.keyboard.press("Shift+2");
      await measure("granite", 6, true);
      await page.keyboard.press("Shift+3");
      await measure("fir", 6, true);
    }
  }
} finally {
  await browser.close();
  server.httpServer.close();
}
