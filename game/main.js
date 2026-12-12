import { transferMenu } from "./transfer.js";
import {
  browserStorage,
  captureOuting,
  readOuting,
  saveOuting,
  restoreOuting,
} from "./save.js";
import { hiker } from "./hiker.js";
import { loadKit } from "./kit.js";
import { wildlife } from "./wildlife.js";
import { fieldMap } from "./map.js";

import { sites, elevation } from "./highlands.js";
import { profiles, initialPreset, settings, resolution } from "./quality.js";
import { placeCargo, cargoMesh, cast, targetCargo, carry } from "./cargo.js";
import { movement, campSpawn } from "./movement.js";
import * as T from "three";
import R from "@dimforge/rapier3d-compat";
import { V } from "./models.js";
import { valley } from "./valley.js";

import { surfaces } from "./surfaces.js";
const $ = (id) => document.getElementById(id);
function label(id, text) {
  const node = $(id);
  if (node.textContent !== text) node.textContent = text;
}
const camera = new T.PerspectiveCamera(70, 1, 0.055, 4100);
const scenery = {};

async function buildView(name, canvas) {
  const scene = new T.Scene();
  const quality = profiles[name];
  const [textures, kit, avatar] = await Promise.all([
    surfaces(scene, quality),
    loadKit(quality.detail),
    hiker(scene, quality),
  ]);
  textures.kit = kit;
  avatar.root.visible = false;
  const animate = valley(scene, world, R, textures, quality, scenery);
  // WebGL fixes MSAA at context creation. Prepare the replacement offscreen
  // so even changes to antialiasing can be applied without navigation.
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: quality.aa,
    powerPreference: "high-performance",
  });
  renderer.shadowMap.enabled = !!quality.shadows;
  renderer.shadowMap.type =
    quality.detail === 2 ? T.PCFSoftShadowMap : T.BasicShadowMap;
  renderer.outputColorSpace = T.SRGBColorSpace;
  const display = resolution(renderer, name);
  return {
    scene,
    canvas,
    renderer,
    display,
    quality,
    textures,
    avatar,
    animate,
  };
}
function release(view) {
  view.renderer.dispose();
  view.renderer.forceContextLoss();
}
await R.init();
const world = new R.World(V(0, -16, 0));
let view = await buildView(initialPreset, $("view"));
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
$("graphics").onclick = () => {
  $("options").hidden = false;
  document.querySelector("nav").hidden = true;
};
$("close").onclick = () => {
  $("options").hidden = true;
  document.querySelector("nav").hidden = false;
};
const dt = (world.timestep = 1 / 60);
const stick = V(),
  motion = movement(world, footstep);
const { player, capsule, velocity } = motion;
let chase = false;
const eye = V();
const animals = wildlife(view.scene, world, view.textures.kit);
const crates = placeCargo(world, view.scene, view.textures);
let running = false,
  started = !!saved;
let keys = new Set(),
  yaw = 0,
  pitch = 0,
  zoom = false,
  held = null;
const dir = V();
let audio;
function footstep(f, d, level, end) {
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
function sound(f, length, level = 0.05, end = f / 2) {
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
  held = null;
  yaw = pitch = 0;
  zoom = false;
  animals.reset();
  motion.reset();
  for (const [body, { start }] of crates) {
    body.setTranslation(start, true);
    body.setRotation(new T.Quaternion(), true);
    body.setLinvel(V(), true);
    body.setAngvel(V(), true);
  }
}
function save() {
  if (!running) return;
  const ok = saveOuting(
    storage,
    motion,
    { yaw, pitch, chase },
    crates,
    held,
    animals,
  );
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
  if (document.hidden) save();
});
function pause() {
  if (!running) return;
  save();
  running = false;
  keys.clear();
  zoom = false;
  $("map").hidden = true;
  $("menu").hidden = false;
  $("hud").hidden = true;
  $("play").textContent = "Resume";
  $("location").textContent =
    "Cedar Pass   /   " + nearestSite(player.translation());
}
function start() {
  if (!started) reset();
  audio ??= new AudioContext();
  audio.resume();
  view.display.reset();
  started = running = true;
  $("menu").hidden = true;
  $("hud").hidden = false;
  view.canvas.requestPointerLock()?.catch(pause);
}
$("help").onclick = () => {
  $("instructions").hidden = false;
  document.querySelector("nav").hidden = true;
};
$("back").onclick = () => {
  $("instructions").hidden = true;
  document.querySelector("nav").hidden = false;
};
$("play").onclick = start;
document.addEventListener("pointerlockchange", () => {
  if (!document.pointerLockElement) pause();
});
addEventListener("blur", () => {
  if (running) {
    document.exitPointerLock();
    pause();
  }
});
const ray = (length) =>
  cast(world, eye, camera.getWorldDirection(dir), capsule, length);
const pickup = () => !motion.climbing && targetCargo(crates, ray(4));
addEventListener("keydown", (e) => {
  if (!running || e.repeat) return;
  keys.add(e.code);
  if (e.code === "Escape") {
    document.exitPointerLock();
    pause();
  }
  if (e.code === "KeyV") chase = !chase;
  if (e.code === "KeyM") chart.toggle();
  if (e.code === "Space") motion.queueJump();
  if (e.code === "KeyR") reset();
  if (/^Digit[1-9]$/.test(e.code)) {
    const digit = Number(e.code.slice(5));
    const index = e.shiftKey && digit <= 4 ? 8 + digit : digit - 1;
    const [, x, z] = sites[index];
    $("map").hidden = true;
    motion.reset();
    held = null;
    pitch = 0;
    yaw = index && index < 6 ? Math.atan2(x, z) : 0;
    const landing = index ? z + 4 : z;
    player.setTranslation(V(x, elevation(x, landing) + 1.4, landing), true);
  }
  if (e.code === "KeyE") held = held ? null : pickup();
});
addEventListener("keyup", (e) => keys.delete(e.code));
addEventListener("mousemove", (e) => {
  if (
    !running ||
    document.pointerLockElement !== view.canvas ||
    Math.abs(e.movementX) + Math.abs(e.movementY) > 450
  )
    return;
  const sensitivity = zoom ? 0.00085 : 0.0021;
  yaw -= e.movementX * sensitivity;
  pitch = T.MathUtils.clamp(pitch - e.movementY * sensitivity, -1.47, 1.47);
});
function bindMouse(canvas) {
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

async function changeGraphics(name) {
  if (running) throw Error("Pause before changing presets");
  const next = await buildView(name, view.canvas.cloneNode(false));
  const pending = new Map();
  try {
    next.display.resize();
    next.animate(time, player.translation());
    next.avatar.root.visible = started;
    next.avatar.gait = view.avatar.gait;
    if (started) next.avatar.pose(motion, yaw, pitch, time, !!held);
    for (const [body, entry] of crates) {
      const obj = cargoMesh(entry.ball, next.textures);
      obj.position.copy(body.translation());
      obj.quaternion.copy(body.rotation());
      obj.visible = entry.obj.visible;
      next.scene.add(obj);
      pending.set(entry, obj);
    }
    animals.reskin(next.scene, next.textures.kit);
    next.renderer.render(next.scene, camera);
    if (next.renderer.getContext().isContextLost())
      throw Error("Graphics context unavailable");
  } catch (error) {
    animals.reskin(view.scene, view.textures.kit);
    release(next);
    throw error;
  }
  for (const [entry, obj] of pending) entry.obj = obj;
  bindMouse(next.canvas);
  const old = view;
  old.canvas.replaceWith(next.canvas);
  view = next;
  release(old);
  last = performance.now();
  dirty = true;
}
let previous = [],
  padKeys = new Set(),
  padZoom = false;
function controller(elapsed) {
  const gamepad = Array.from(navigator.getGamepads?.() ?? []).find(
    (p) => p?.mapping === "standard",
  );
  padKeys.clear();
  stick.setScalar(0);
  padZoom = false;
  if (!gamepad) {
    previous = [];
    return;
  }
  const buttons = gamepad.buttons.map((b) => b.pressed);
  const tapped = (i) => buttons[i] && !previous[i];
  const axis = (i) =>
    (Math.sign(gamepad.axes[i]) *
      Math.max(0, Math.abs(gamepad.axes[i]) - 0.15)) /
    0.85;
  stick.set(axis(0), 0, axis(1));
  padZoom = buttons[6];
  const speed = elapsed * (padZoom ? 1.14 : 2.7);
  yaw -= axis(2) * speed;
  pitch = T.MathUtils.clamp(pitch - axis(3) * speed, -1.47, 1.47);
  if (buttons[10]) padKeys.add("ShiftLeft");
  if (buttons[1]) padKeys.add("KeyC");
  if (tapped(0)) motion.queueJump();
  if (tapped(2)) held = held ? null : pickup();
  if (buttons[7]) padKeys.add("KeyF");
  if (buttons[0]) padKeys.add("Space");
  if (tapped(3)) chase = !chase;
  if (tapped(4)) chart.toggle();
  if (tapped(8)) reset();
  if (tapped(9)) {
    document.exitPointerLock();
    pause();
  }
  previous = buttons;
}
const down = (k) =>
  Number(!(held && k === "KeyF") && (keys.has(k) || padKeys.has(k)));
function step() {
  motion.advance(down, yaw, zoom || padZoom, stick);

  if (held) {
    if (!carry(held, eye, camera.getWorldDirection(dir), velocity)) held = null;
  }
  animals.step(dt, player.translation());
  world.step();
}
let last = performance.now(),
  acc = 0,
  time = 0;
function nearestSite(pos) {
  return sites.reduce(
    (best, [name, x, z]) => {
      const distance = Math.hypot(pos.x - x, pos.z - z);
      return distance < best[1] ? [name, distance] : best;
    },
    ["", Infinity],
  )[0];
}
function frame(now) {
  const { display, animate, quality, avatar, scene, renderer } = view;
  const elapsed = Math.max(0, Math.min(0.1, (now - last) / 1000));
  last = now;
  if (running) {
    controller(elapsed);
    display.update(now);
  }
  if (running || time === 0) {
    time += elapsed;
    animate(time, player.translation());
    if (!running && started) {
      // Build the restored terrain contacts before moving the character.
      // Keep the title preview still, even when resuming on a cliff.
      animals.step(dt, player.translation());
      world.step();
    } else {
      acc += elapsed;
      while (acc >= dt) {
        step();
        acc -= dt;
      }
    }
    const location = player.translation();
    for (const [body, { obj }] of crates) {
      obj.position.copy(body.translation());
      obj.visible =
        obj.position.distanceToSquared(location) <
        (quality.low ? 155 : 380) ** 2;
      obj.quaternion.copy(body.rotation());
    }
    camera.position.copy(location);
    if (!started) camera.position.z += 3;
    const { stride, crouched } = motion;
    camera.position.y += (crouched ? 0.39 : 0.74) + 0.023 * Math.sin(stride);
    if (!motion.climbing && started) {
      // Lean over the chest when looking down. Stop short of solid surfaces.
      const lean =
        (crouched ? 0.34 : 0.17) * T.MathUtils.smoothstep(-pitch, 0.27, 1.31);
      if (lean > 0) {
        const forward = V(-Math.sin(yaw), 0, -Math.cos(yaw));
        const hit = cast(world, camera.position, forward, capsule, lean + 0.15);
        camera.position.addScaledVector(
          forward,
          hit ? Math.max(0, hit.timeOfImpact - 0.15) : lean,
        );
      }
    }
    eye.copy(camera.position);
    avatar.root.visible = started;
    if (started) avatar.pose(motion, yaw, pitch, time, !!held);
    camera.rotation.set(started ? pitch : 0.088, yaw, 0, "YXZ");

    let external = false;
    if (chase && started && !(zoom || padZoom)) {
      const behind = V(0, 0.085, 1)
        .applyQuaternion(camera.quaternion)
        .normalize();
      const hit = cast(world, eye, behind, capsule, 3.8);
      const distance = (hit?.timeOfImpact ?? 3.8) - 0.26;
      if (distance > 0.85) {
        camera.position.addScaledVector(behind, distance);
        external = true;
      }
    }
    camera.layers.set(0);
    camera.layers.enable(3);
    camera.layers.enable(external ? 2 : 1);
    camera.fov +=
      ((zoom || padZoom ? 36 : 70) - camera.fov) *
      (1 - Math.exp(-elapsed * 16));
    camera.updateProjectionMatrix();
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
        motion.climbing
          ? motion.climb.waiting
            ? "Hold F to resume climbing   ·   Space to push off"
            : motion.mantling
              ? "Pulling up"
              : "W S  Climb   ·   A D  Traverse   ·   Space  Push off"
          : held
            ? "E  Set down"
            : motion.canClimb
              ? "Hold F  ·  Climb"
              : pickup()
                ? "E   Pick up"
                : "",
      );
      $("cursor").hidden = motion.climbing || (!held && !$("hint").textContent);
      label(
        "status",
        nearestSite(location) + "  ·  " + Math.round(eye.y + 1380) + " m",
      );
    }
    dirty = true;
  }
  if (dirty) {
    renderer.render(scene, camera);
    dirty = false;
  }
  requestAnimationFrame(frame);
}
function loadOuting(outing) {
  started = true;
  $("new-exploration").hidden = false;
  ({ yaw, pitch, chase } = outing);
  held = restoreOuting(outing, motion, crates, animals);
  label("location", "Cedar Pass   /   " + nearestSite(outing.position));
}
transferMenu({
  storage,
  nearestSite,
  hasOuting: () => started,
  capture() {
    return {
      outing: captureOuting(
        motion,
        { yaw, pitch, chase },
        crates,
        held,
        animals,
      ),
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
  load(outing, fresh) {
    chart.reload();
    loadOuting(outing);
    // Refresh the title preview with the same first frame as a local save.
    time = acc = 0;
    camera.fov = 70;
    if (fresh) {
      label("save-status", "");
      start();
    } else {
      label("play", "Continue");
      label("save-status", "Save imported");
    }
  },
});
if (saved) loadOuting(saved);
else reset();
frame(last + 17);
$("play").textContent = saved ? "Continue" : "Explore";
if (!storage)
  label("save-status", "Browser storage unavailable. Progress won’t be saved.");
$("play").disabled = false;
$("graphics").disabled = false;
$("transfer").disabled = false;
