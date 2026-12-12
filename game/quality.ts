import type { WebGLRenderer } from "three";
import { browserStorage } from "./save.ts";

export interface Quality {
  pixels: number;
  shadows: number;
  mirror: number;
  grass: number;
  branches: number;
  treeRange: [number, number, number];
  aa: boolean;
  low?: boolean;
  detail: 0 | 1 | 2;
}
export type Preset = "potato" | "normal" | "get wrecked";
export const profiles: Record<Preset, Quality> = {
  potato: {
    pixels: 1280 * 720,
    shadows: 0,
    mirror: 640,
    grass: 800,
    branches: 9,
    treeRange: [17, 22, 76],
    aa: false,
    low: true,
    detail: 0,
  },
  normal: {
    pixels: 1920 * 1080,
    shadows: 1024,
    mirror: 896,
    grass: 8000,
    branches: 14,
    treeRange: [24, 45, 170],
    aa: false,
    detail: 1,
  },
  "get wrecked": {
    pixels: 2560 * 1440,
    shadows: 3072,
    mirror: 1536,
    grass: 24500,
    branches: 26,
    treeRange: [34, 76, 245],
    aa: true,
    detail: 2,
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
    if (quality.low) return;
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
