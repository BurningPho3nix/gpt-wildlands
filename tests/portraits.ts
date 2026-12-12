import { writeFileSync } from "node:fs";
import { createServer } from "vite";
import { chromium } from "playwright";

declare global {
  interface Window {
    renderAnimal(detail: number): Promise<number>;
    walk(frame: number): string;
  }
}
const server = await createServer({
  server: { host: "127.0.0.1", port: 4192, hmr: false },
});
await server.listen();
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  channel: "chromium",
  args: [
    "--enable-gpu",
    "--use-gl=angle",
    "--use-angle=gles",
    "--ignore-gpu-blocklist",
    "--ozone-platform=x11",
  ],
});
try {
  const page = await browser.newPage({ viewport: { width: 720, height: 540 } });
  page.on("console", (m) => {
    if (m.type() === "error") console.error(m.text().slice(-800));
  });
  await page.route("**/favicon.ico", (r) => r.fulfill({ status: 204 }));
  await page.goto(server.resolvedUrls!.local[0] + "game/herd.ts");
  await page.evaluate(async () => {
    const T: typeof import("three") = await import(
      new URL("/node_modules/three/build/three.module.js", location.href).href
    );
    const { loadKit }: typeof import("../game/kit.ts") = await import(
      new URL("/game/kit.ts", location.href).href
    );
    const { species }: typeof import("../game/species.ts") = await import(
      new URL("/game/species.ts", location.href).href
    );
    const { herdFactory }: typeof import("../game/herd.ts") = await import(
      new URL("/game/herd.ts", location.href).href
    );
    document.body.innerHTML = "";
    document.body.style.margin = "0";
    const renderer = new T.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
    });
    document.body.appendChild(renderer.domElement);
    renderer.setSize(720, 540);
    const camera = new T.PerspectiveCamera(33, 4 / 3, 0.1, 20);

    window.renderAnimal = async (detail) => {
      camera.position.set(1.95, 1.52, 3.8);
      camera.lookAt(0.13, 1.11, 0);
      const scene = new T.Scene();
      scene.background = new T.Color(0x182732);
      const sun = new T.DirectionalLight(0xffedce, 3.2);
      sun.position.set(32, 48, 20);
      scene.add(sun, new T.HemisphereLight(0xfffaff, 0x9392ba, 1.14));
      const animal = herdFactory(await loadKit((detail % 3) as 0 | 1 | 2))(
        1,
        Math.floor(detail / 3),
        (Object.keys(species) as (keyof typeof species)[])[
          Math.floor(detail / 3)
        ],
      );
      scene.add(animal);
      for (let tick = 0; tick < 60; tick++) {
        animal.position.x = (tick - 59) / 60;
        animal.userData.pose(tick / 60, 1 / 60, 1, false);
      }
      window.walk = (frame) => {
        let x = frame / 30;
        if (animal.name === "arctic-hare") {
          const t = Math.min(1, (frame % 22) / 13);
          animal.userData.bound = t;
          animal.position.y = 0.54 * 4 * t * (1 - t);
          x = (Math.floor(frame / 22) + t) * 1.75;
        }
        animal.position.x = x;
        animal.userData.pose(x + 1, 1 / 30, 1, false);
        camera.position.set(x, 0.59, 3.42);
        camera.lookAt(x, 0.89, 0);
        renderer.render(scene, camera);
        return renderer.domElement.toDataURL("image/jpeg", 0.96).split(",")[1];
      };
      renderer.render(scene, camera);
      return renderer.info.render.triangles;
    };
  });
  if (process.env.WALK) {
    for (const i of [2, 5, 8, 11, 14, 17]) {
      await page.evaluate((i) => window.renderAnimal(i), i);
      for (let f = 0; f < 72; f++) {
        const data = await page.evaluate((f) => window.walk(f), f);
        writeFileSync(
          "dist/walk" + (Math.floor(i / 3) * 72 + f) + ".jpg",
          Buffer.from(data, "base64"),
        );
      }
    }
  } else
    for (let i = 0; i < 18; i++) {
      console.log(i, await page.evaluate((i) => window.renderAnimal(i), i));
      await page.screenshot({ path: "dist/animal" + i + ".png" });
    }
} finally {
  await browser.close();
  await server.close();
}
