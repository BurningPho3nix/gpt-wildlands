import type { WebGLRenderer } from "three";
import { browserStorage } from "./save.ts";

export interface Quality {
  // Throughput relative to the Pi 5 for benchmark planning only.
  piMultiplier: number;
  pixels: number;
  shadows: number;
  mirror: number;
  campScatter: number;
  branches: number;
  treeRange: [number, number, number];
  aa: boolean;
  low?: boolean;
  ultra?: boolean;
  cinematic?: boolean;
  detail: 0 | 1 | 2;
}
export type Preset = "potato" | "normal" | "high" | "get wrecked";
export const profiles: Record<Preset, Quality> = {
  potato: {
    piMultiplier: 1,
    pixels: 1280 * 720,
    shadows: 0,
    mirror: 640,
    campScatter: 800,
    branches: 9,
    treeRange: [17, 22, 76],
    aa: false,
    low: true,
    detail: 0,
  },
  normal: {
    piMultiplier: 50,
    pixels: 2560 * 1440,
    shadows: 4096,
    mirror: 2048,
    campScatter: 28000,
    branches: 31,
    treeRange: [42, 94, 350],
    aa: true,
    detail: 2,
  },
  high: {
    piMultiplier: 400,
    pixels: 3840 * 2160,
    shadows: 6144,
    mirror: 3072,
    campScatter: 49000,
    branches: 46,
    treeRange: [65, 190, 1000],
    aa: true,
    detail: 2,
    ultra: true,
  },
  "get wrecked": {
    piMultiplier: 800,
    pixels: 3840 * 2160,
    shadows: 8192,
    mirror: 4096,
    campScatter: 74000,
    branches: 58,
    treeRange: [82, 240, 1350],
    aa: true,
    detail: 2,
    ultra: true,
    cinematic: true,
  },
};
export const isPreset = (name: unknown): name is Preset =>
  typeof name === "string" && Object.hasOwn(profiles, name);
let stored: string | null | undefined;
try {
  stored = browserStorage()?.getItem("wildlands.graphics");
} catch {
  // Start with the hardware default if the browser blocks storage.
}
export const initialPreset: Preset = isPreset(stored)
  ? stored
  : navigator.hardwareConcurrency <= 4
    ? "potato"
    : "normal";

export function settings(apply: (name: Preset) => Promise<void>) {
  let selected = initialPreset;
  const list = document.getElementById("presets")!;
  const status = document.getElementById("quality-status")!;
  const defaultStatus = status.textContent;
  const close = document.querySelector<HTMLButtonElement>("#close")!;
  const fullscreen = document.querySelector<HTMLInputElement>("#fullscreen")!;
  const syncFullscreen = () => {
    fullscreen.checked = !!document.fullscreenElement;
  };
  syncFullscreen();
  document.addEventListener("fullscreenchange", syncFullscreen);
  fullscreen.onchange = async () => {
    refresh(true);
    try {
      if (fullscreen.checked)
        await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
      status.textContent = defaultStatus;
    } catch {
      status.textContent = "The browser blocked the fullscreen change.";
    } finally {
      syncFullscreen();
      refresh();
      fullscreen.focus();
    }
  };
  function refresh(busy = false) {
    close.disabled = busy;
    fullscreen.disabled = busy || !document.fullscreenEnabled;
    for (const button of list.querySelectorAll("button")) {
      button.disabled = busy;
      button.setAttribute(
        "aria-pressed",
        String(button.textContent === selected),
      );
    }
  }
  for (const name of Object.keys(profiles) as Preset[]) {
    const button = document.createElement("button");
    button.textContent = name;
    button.onclick = async () => {
      if (name === selected) return;
      refresh(true);
      status.textContent = "Applying " + name + "…";
      try {
        await apply(name);
        selected = name;
        status.textContent = "Applied " + name + ". Your outing is unchanged.";
        try {
          localStorage.setItem("wildlands.graphics", name);
        } catch {
          status.textContent = "Applied for this session only.";
        }
      } catch (error) {
        console.warn("Preset change failed", error);
        status.textContent =
          "Couldn’t load " + name + ". Still using " + selected + ".";
      } finally {
        refresh();
        button.focus();
      }
    };
    list.append(button);
  }
  refresh();
}
export function resolution(
  renderer: Pick<WebGLRenderer, "setDrawingBufferSize">,
  preset: Preset,
) {
  const quality = profiles[preset];
  let scale = 1,
    frames = 0,
    last = 0,
    slow = 0,
    fast = 0;
  function resize() {
    const ratio = Math.min(
      devicePixelRatio,
      Math.sqrt(quality.pixels / (innerWidth * innerHeight)),
    );
    // setPixelRatio also resizes the backing buffer. Set all three values
    // together so a resolution change only allocates it once.
    renderer.setDrawingBufferSize(innerWidth, innerHeight, scale * ratio);
  }
  function update(now: number) {
    if (!last) {
      last = now;
      return;
    }
    frames++;
    if (now - last < 1000) return;
    const fps = (1000 * frames) / (now - last);
    document.getElementById("fps")!.textContent =
      preset + "  ·  " + Math.round(fps) + " FPS";
    last = now;
    frames = 0;
    if (quality.low || import.meta.env.MODE === "benchmark") return;
    slow = fps < 55 ? slow + 1 : 0;
    fast = fps > 59 ? fast + 1 : 0;
    const next =
      slow >= 2
        ? Math.max(0.8, scale - 0.1)
        : fast >= 8
          ? Math.min(1, scale + 0.05)
          : scale;
    if (next !== scale) {
      scale = next;
      slow = fast = 0;
      resize();
    }
  }
  return {
    update,
    resize,
    reset() {
      frames = last = slow = fast = 0;
    },
  };
}
