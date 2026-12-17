import type { Action, Frame } from "./simulation.ts";
import type { XZ } from "./world.ts";
import { mainLayer } from "./visibility.ts";
import { campSpawn } from "./spawn.ts";
import { transferMenu } from "./transfer.ts";
import {
  type Outing,
  browserStorage,
  storeSnapshot,
  readOuting,
} from "./save.ts";
import { hiker } from "./hiker.ts";
import { loadKit } from "./kit.ts";
import { wildlifeView } from "./wildlife-view.ts";
import {
  type Scenery,
  workerBudget,
  sceneryPool,
  prepareScenery,
  startSimulation,
} from "./workers.ts";
import { fieldMap } from "./map.ts";
import { sites } from "./highlands.ts";
import {
  type Preset,
  profiles,
  initialPreset,
  settings,
  resolution,
} from "./quality.ts";
import { cargoSites, cargoMesh } from "./cargo-view.ts";
import * as T from "three";
import { V } from "./models.ts";
import { valley } from "./valley.ts";
import { surfaces } from "./surfaces.ts";
import { prepareOffline } from "./pwa.ts";
import { alpineOptics } from "./optics.ts";
import { touchControls } from "./touch.ts";

type View = Awaited<ReturnType<typeof buildView>>;

const $ = <E extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id)! as E;
function label(id: string, text: string) {
  const node = $(id);
  if (node.textContent !== text) node.textContent = text;
}
const camera = new T.PerspectiveCamera(70, 1, 0.055, 4100);
const scenery: Scenery = { shapes: [] };
const budget = workerBudget(navigator.hardwareConcurrency);
const jobs = sceneryPool(Math.max(0, budget - 1));

async function buildView(name: Preset, canvas: HTMLCanvasElement) {
  const scene = new T.Scene();
  const quality = profiles[name];
  const [materials, kit, avatar, prepared] = await Promise.all([
    surfaces(
      scene,
      quality,
      quality.ultra ? Promise.all([jobs("clouds"), jobs("ridges")]) : undefined,
    ),
    loadKit(quality.detail),
    hiker(scene, quality),
    prepareScenery(jobs, scenery, quality.detail),
  ]);
  const textures = { ...materials, kit };
  avatar.root.visible = false;
  const animate = valley(
    scene,
    textures,
    quality,
    scenery,
    prepared,
    jobs,
    () => {
      dirty = true;
    },
  );
  const cargo = cargoSites.map(([, , , ball]) => {
    const obj = cargoMesh(ball, textures);
    scene.add(obj);
    return obj;
  });
  // WebGL fixes MSAA at context creation. Prepare the replacement offscreen
  // so even changes to antialiasing can be applied without navigation.
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: quality.aa && !quality.ultra,
    powerPreference: "high-performance",
  });
  renderer.shadowMap.enabled = !!quality.shadows;
  renderer.shadowMap.type = quality.low ? T.BasicShadowMap : T.PCFShadowMap;
  renderer.outputColorSpace = T.SRGBColorSpace;
  const display = resolution(renderer, name);
  const optics = textures.light && alpineOptics(renderer, textures.light.sun);
  return {
    scene,
    canvas,
    renderer,
    display,
    optics,
    render() {
      if (optics) optics.render(scene, camera);
      else renderer.render(scene, camera);
    },
    quality,
    textures,
    cargo,
    avatar,
    animate,
  };
}
function release(view: View) {
  view.optics?.dispose();
  view.renderer.dispose();
  view.renderer.forceContextLoss();
}

const initialView = buildView(initialPreset, $<HTMLCanvasElement>("view"));
const simulationReady = startSimulation(
  initialView.then(() => ({
    shapes: scenery.shapes!,
    points: scenery.points!,
  })),
  budget > 0,
);
let view = await initialView;
const simulate = await simulationReady;
scenery.shapes = null;
let dirty = true;
function resize() {
  dirty = true;
  view.display.resize();
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
resize();
addEventListener("resize", resize);
settings(changeGraphics);
const storage = browserStorage();
const saved = readOuting(storage);
const chart = fieldMap(storage);
const touch = touchControls({
  look(dx, dy) {
    const sensitivity =
      ((touch.zoom ? 0.4 : 1) * Math.PI) / Math.min(600, innerWidth * 0.75);
    look(dx, dy, sensitivity);
  },
  pause,
  map: toggleMap,
  magnify: chart.magnify,
  travel,
  view: () => {
    chase = !chase;
  },
  jump: () => actions.push("jump"),
  pickup: () => actions.push("pickup"),
});
$("graphics").onclick = () => {
  $("options").hidden = false;
  document.querySelector("nav")!.hidden = true;
};
$("close").onclick = () => {
  $("options").hidden = true;
  document.querySelector("nav")!.hidden = false;
};
const stick = V();
let chase = false;
const animals = wildlifeView(view.scene, view.textures.kit);
let running = false,
  started = !!saved;
const keys = new Set<string>(),
  actions: Action[] = [];
let yaw = 0,
  pitch = 0,
  zoom = false;
let state: Frame & { reset?: boolean },
  feet: T.Vector3[] = [],
  elapsedPending = 0,
  busy = false,
  generation = 0,
  loading = false;
function capture() {
  return { ...state.outing, yaw, pitch, chase };
}
function paintBodies(target: View, time: number) {
  const { outing, velocity, stride, contacts, carrying, poses } = state;
  const { position, climb, cargo } = outing;
  for (const [i, obj] of target.cargo.entries()) {
    obj.position.copy(cargo[i].position);
    obj.quaternion.copy(cargo[i].rotation);
    obj.visible =
      obj.position.distanceToSquared(position) <
      (target.quality.low ? 155 : 380) ** 2;
  }
  animals.paint(poses, position, state.reset);
  state.reset = false;
  target.avatar.root.visible = started;
  feet = [];
  if (started)
    target.avatar.pose(
      {
        player: { translation: () => position },
        velocity,
        stride,
        crouched: outing.crouched,
        grounded: outing.grounded,
        climb: { active: !!climb, distance: 0, ...climb },
        groundAt(sample) {
          feet.push(sample.clone().sub(position));
          return contacts[feet.length - 1];
        },
      },
      yaw,
      pitch,
      time,
      carrying,
    );
}
function advance(elapsed: number) {
  elapsedPending = Math.min(0.1, elapsedPending + elapsed);
  if (busy || loading) return;
  busy = true;
  const sent = generation;
  const input = {
    elapsed: elapsedPending,
    keys: [...keys, ...padKeys, ...touch.keys],
    stick,
    yaw,
    pitch,
    zoom: zoom || padZoom,
    chase,
    actions: actions.splice(0),
    feet,
  };
  elapsedPending = 0;
  const travel = input.actions.findLast(
    (action) => typeof action === "number" || action === "reset",
  );
  const destination = travel === "reset" ? 0 : travel;
  const preload =
    destination === undefined
      ? null
      : view.animate.preload({
          x: sites[destination][1],
          z: sites[destination][2] + (destination ? 4 : 0),
        });
  Promise.all([simulate(input), preload])
    .then(([next]) => {
      if (sent !== generation) return;
      state = next;
      state.reset = input.actions.includes("reset");
      if (running) for (const args of next.sounds) footstep(...args);
    })
    .finally(() => {
      busy = false;
    });
}
let audio: AudioContext | undefined;
function footstep(f: number, d: number, level: number, end: number) {
  if (!audio) return;
  const noise = audio.createBuffer(
    1,
    Math.floor(audio.sampleRate * 0.145),
    audio.sampleRate,
  );
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++)
    data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 3);
  const source = audio.createBufferSource(),
    filter = audio.createBiquadFilter(),
    gain = audio.createGain();
  source.buffer = noise;
  filter.frequency.value = 600 + Math.random() * 680;
  gain.gain.value = 0.29;
  source.connect(filter).connect(gain).connect(audio.destination);
  source.start();
  sound(f, d, level, end);
}
function sound(f: number, length: number, level = 0.05, end = f / 2) {
  if (!audio) return;
  const o = audio.createOscillator(),
    gain = audio.createGain(),
    now = audio.currentTime;
  o.type = "triangle";
  o.frequency.value = f;
  o.frequency.exponentialRampToValueAtTime(end, now + length);
  gain.gain.value = level;
  gain.gain.exponentialRampToValueAtTime(0.0001, now + length);
  o.connect(gain).connect(audio.destination);
  o.start();
  o.stop(now + length);
}
function reset() {
  touch.reset();
  yaw = pitch = 0;
  zoom = false;
  actions.push("reset");
}
function toggleMap() {
  touch.release();
  chart.toggle();
}
function travel(index: number) {
  $("map").hidden = true;
  if (index === -1) return reset();
  touch.reset();
  const [, x, z] = sites[index];
  actions.push(index);
  pitch = 0;
  yaw = index && index < 6 ? Math.atan2(x, z) : 0;
}
function save() {
  if (!running || loading) return;
  const ok = storeSnapshot(storage, capture());
  const mapped = chart.save();
  if (ok) $("new-exploration").hidden = false;
  label(
    "save-status",
    !ok
      ? "Couldn’t save. Check browser storage."
      : !mapped
        ? "Location saved. Map storage is full."
        : "Saved on this device",
  );
}
setInterval(save, 5000);
addEventListener("pagehide", save);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) pause();
});
function pause() {
  if (!running) return;
  save();
  running = false;
  touch.release();
  keys.clear();
  actions.length = elapsedPending = 0;
  zoom = false;
  $("map").hidden = true;
  $("menu").hidden = false;
  $("hud").hidden = true;
  $("play").textContent = "Resume";
  $("location").textContent =
    "Cedar Pass   /   " + nearestSite(state.outing.position);
}
function start() {
  audio ??= new AudioContext();
  audio.resume();
  view.display.reset();
  started = running = true;
  $("menu").hidden = true;
  $("hud").hidden = false;
  if (!touch.enabled) view.canvas.requestPointerLock()?.catch(pause);
}
$("help").onclick = () => {
  $("instructions").hidden = false;
  document.querySelector("nav")!.hidden = true;
};
$("back").onclick = () => {
  $("instructions").hidden = true;
  document.querySelector("nav")!.hidden = false;
};
$("play").onclick = start;
document.addEventListener("pointerlockchange", () => {
  if (!touch.enabled && !document.pointerLockElement) pause();
});
addEventListener("blur", () => {
  if (running) {
    if (touch.enabled && document.activeElement === $("travel")) return;
    document.exitPointerLock?.();
    pause();
  }
});
addEventListener("keydown", (e) => {
  if (!running || e.repeat) return;
  keys.add(e.code);
  if (e.code === "Escape") {
    document.exitPointerLock?.();
    pause();
  }
  if (e.code === "KeyV") chase = !chase;
  if (e.code === "KeyM") toggleMap();
  if (e.code === "Space") actions.push("jump");
  if (e.code === "KeyR") reset();
  if (/^Digit[1-9]$/.test(e.code)) {
    const digit = Number(e.code.slice(5));
    travel(e.shiftKey && digit <= 4 ? 8 + digit : digit - 1);
  }
  if (e.code === "KeyE") actions.push("pickup");
});
addEventListener("keyup", (e) => keys.delete(e.code));
function look(dx: number, dy: number, sensitivity: number) {
  yaw -= dx * sensitivity;
  pitch = T.MathUtils.clamp(pitch - dy * sensitivity, -1.47, 1.47);
}
addEventListener("mousemove", (e) => {
  if (
    !running ||
    document.pointerLockElement !== view.canvas ||
    Math.abs(e.movementX) + Math.abs(e.movementY) > 450
  )
    return;
  look(e.movementX, e.movementY, zoom ? 0.00085 : 0.0021);
});
function bindMouse(canvas: HTMLCanvasElement) {
  canvas.oncontextmenu = (e) => e.preventDefault();
  canvas.onmouseup = (e) => {
    if (e.button === 2) zoom = false;
  };
  canvas.onmousedown = (e) => {
    if (!running) return;
    if (e.button === 2) {
      zoom = true;
      return;
    }
  };
}
bindMouse(view.canvas);

async function changeGraphics(name: Preset) {
  if (running) throw Error("Pause before changing presets");
  const next = await buildView(
    name,
    view.canvas.cloneNode(false) as HTMLCanvasElement,
  );

  try {
    next.display.resize();
    await next.animate.preload(state.outing.position);
    next.animate(time, state.outing.position);
    next.avatar.gait = view.avatar.gait;
    paintBodies(next, time);
    animals.reskin(next.scene, next.textures.kit);
    next.render();
    if (next.renderer.getContext().isContextLost())
      throw Error("Graphics context unavailable");
  } catch (error) {
    animals.reskin(view.scene, view.textures.kit);
    release(next);
    throw error;
  }

  bindMouse(next.canvas);
  const old = view;
  old.canvas.replaceWith(next.canvas);
  view = next;
  release(old);
  last = performance.now();
  dirty = true;
}
let previous: boolean[] = [],
  padKeys = new Set<string>(),
  padZoom = false;
function controller(elapsed: number) {
  const gamepad = Array.from(navigator.getGamepads?.() ?? []).find(
    (p) => p?.mapping === "standard",
  );
  padKeys.clear();
  stick.set(touch.x, 0, touch.z);
  padZoom = touch.enabled && touch.zoom;
  if (!gamepad) {
    previous = [];
    return;
  }
  const buttons = gamepad.buttons.map((b) => b.pressed);
  const tapped = (i: number) => buttons[i] && !previous[i];
  const axis = (i: number) =>
    (Math.sign(gamepad.axes[i]) *
      Math.max(0, Math.abs(gamepad.axes[i]) - 0.15)) /
    0.85;
  stick.x += axis(0);
  stick.z += axis(1);
  padZoom ||= buttons[6];
  const speed = elapsed * (padZoom ? 1.14 : 2.7);
  yaw -= axis(2) * speed;
  pitch = T.MathUtils.clamp(pitch - axis(3) * speed, -1.47, 1.47);
  if (buttons[10]) padKeys.add("ShiftLeft");
  if (buttons[1]) padKeys.add("KeyC");
  if (tapped(0)) actions.push("jump");
  if (tapped(2)) actions.push("pickup");
  if (buttons[7]) padKeys.add("KeyF");
  if (buttons[0]) padKeys.add("Space");
  if (tapped(3)) chase = !chase;
  if (tapped(4)) toggleMap();
  if (tapped(8)) reset();
  if (tapped(9)) {
    document.exitPointerLock?.();
    pause();
  }
  previous = buttons;
}
let last = performance.now(),
  time = 0;
function nearestSite(pos: XZ) {
  let best = Infinity,
    closest = sites[0][0];
  for (const [name, x, z] of sites) {
    const distance = (pos.x - x) ** 2 + (pos.z - z) ** 2;
    if (distance < best) {
      best = distance;
      closest = name;
    }
  }
  return closest;
}
function frame(now: number) {
  const { display, animate } = view;
  const elapsed = Math.max(0, Math.min(0.1, (now - last) / 1000));
  last = now;
  if (running) {
    controller(elapsed);
    display.update(now);
  }
  if (!loading && (running || time === 0)) {
    time += elapsed;
    // Run physics for the next frame alongside this frame's graphics work.
    if (running) advance(elapsed);
    const { position: location, climb } = state.outing;
    animate(time, location);
    paintBodies(view, time);
    camera.position.copy(state.eye);
    if (!started) camera.position.z += 3;
    camera.rotation.set(started ? pitch : 0.088, yaw, 0, "YXZ");

    let external = false;
    if (chase && started && !(zoom || padZoom)) {
      const behind = V(0, 0.085, 1)
        .applyQuaternion(camera.quaternion)
        .normalize();
      const distance = state.distance;
      if (distance > 0.85) {
        camera.position.addScaledVector(behind, distance);
        external = true;
      }
    }
    camera.layers.set(0);
    camera.layers.enable(mainLayer);
    camera.layers.enable(external ? 2 : 1);
    const fov = zoom || padZoom ? 36 : 70;
    if (camera.fov !== fov) {
      camera.fov += (fov - camera.fov) * (1 - Math.exp(-elapsed * 16));
      if (Math.abs(fov - camera.fov) < 1e-8) camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    if (running) {
      chart.track(location);
      chart.show(location, yaw);
      const deg =
        Math.round(((((-yaw * 180) / Math.PI) % 360) + 360) % 360) % 360;
      label(
        "bearing",
        ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(deg / 45) % 8] +
          "  " +
          deg +
          "°",
      );
      label(
        "hint",
        touch.enabled
          ? touch.update(state, chase)
          : climb
            ? state.waiting
              ? "Hold F to resume climbing   ·   Space to push off"
              : climb.ledge
                ? "Pulling up"
                : "W S  Climb   ·   A D  Traverse   ·   Space  Push off"
            : state.carrying
              ? "E  Set down"
              : state.canClimb
                ? "Hold F  ·  Climb"
                : state.pickup
                  ? "E   Pick up"
                  : "",
      );
      const hideCursor =
        !!climb || !(state.carrying || state.pickup || state.canClimb);
      if ($("cursor").hidden !== hideCursor) $("cursor").hidden = hideCursor;
      label(
        "status",
        nearestSite(location) + "  ·  " + Math.round(state.eye.y + 1380) + " m",
      );
    }
    dirty = true;
  }
  if (dirty) {
    view.render();
    dirty = false;
  }
  requestAnimationFrame(frame);
}
async function loadOuting(outing: Outing | null) {
  touch.reset();
  const request = ++generation;
  loading = true;
  actions.length = elapsedPending = 0;
  feet = [];
  if (outing) {
    started = true;
    $("new-exploration").hidden = false;
    ({ yaw, pitch, chase } = outing);
    label("location", "Cedar Pass   /   " + nearestSite(outing.position));
  }
  const [next] = await Promise.all([
    simulate({ load: outing, yaw, pitch, chase }),
    view.animate.preload(outing?.position ?? campSpawn()),
  ]);
  if (request !== generation) return;
  state = next;
  state.reset = true;
  loading = false;
  time = 0;
  camera.fov = 70;
  camera.updateProjectionMatrix();
}
transferMenu({
  storage,
  nearestSite,
  hasOuting: () => started,
  capture() {
    return {
      outing: capture(),
      pages: chart.archive(),
    };
  },
  freshOuting() {
    return {
      position: campSpawn(),
      grounded: false,
      crouched: false,
      climb: null,
      yaw: 0,
      pitch: 0,
      chase: false,
      cargo: [],
      wildlife: {},
    };
  },
  async load(outing, fresh) {
    chart.reload();
    const ready = loadOuting(outing);
    // Keep pointer lock inside the click gesture for a new exploration.
    if (fresh) {
      label("save-status", "");
      start();
    } else {
      label("play", "Continue");
      label("save-status", "Save imported");
    }
    await ready;
  },
});
await loadOuting(saved);
last = performance.now();
frame(last + 17);
$("play").textContent = saved ? "Continue" : "Explore";
if (!storage)
  label("save-status", "Browser storage unavailable. Progress won’t be saved.");
$<HTMLButtonElement>("play").disabled = false;
$<HTMLButtonElement>("graphics").disabled = false;
$<HTMLButtonElement>("transfer").disabled = false;
if (import.meta.env.PROD) void prepareOffline();
