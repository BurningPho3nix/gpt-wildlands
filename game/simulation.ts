import type { PlaySound } from "./footsteps.ts";
import type { InitialWorld } from "./world.ts";
import R from "@dimforge/rapier3d-compat";
import {
  type Vector3Like,
  type QuaternionLike,
  Euler,
  MathUtils,
  Quaternion,
} from "three";
import { V } from "./models.ts";
import { movement } from "./movement.ts";
import { sites, elevation } from "./highlands.ts";
import { installShapes, terrainContacts, treeContacts } from "./contacts.ts";
import { type Outing, captureOuting, restoreOuting } from "./save.ts";
import { wildlifeSimulation } from "./wildlife.ts";
import { placeCargo, cast, targetCargo, carry } from "./cargo.ts";

export type Action = "jump" | "pickup" | "reset" | number;
export interface TickInput {
  elapsed?: number;
  keys?: string[];
  stick?: Vector3Like;
  yaw?: number;
  pitch?: number;
  zoom?: boolean;
  chase?: boolean;
  actions?: Action[];
  load?: Outing | null;
  feet?: Vector3Like[];
}
export type Tick = Awaited<ReturnType<typeof simulation>>;
// Structured cloning preserves the coordinates, not Three.js vector methods.
type Snapshot<T> = T extends QuaternionLike
  ? QuaternionLike
  : T extends Vector3Like
    ? Vector3Like
    : T extends object
      ? { [K in keyof T]: Snapshot<T[K]> }
      : T;
export type Frame = Snapshot<ReturnType<Tick>>;
export type SimulationRequest = InitialWorld | TickInput;
export type SimulationReply = Frame | null | { error: string };

const dt = 1 / 60;
export async function simulation({ shapes, points }: InitialWorld) {
  await R.init();
  const world = new R.World(V(0, -16, 0));
  world.timestep = dt;
  installShapes(world, shapes);
  const terrain = terrainContacts(world),
    trees = treeContacts(world, points);
  const sounds: Parameters<PlaySound>[] = [];
  const motion = movement(world, (...args) => sounds.push(args));
  const { player, capsule, velocity } = motion;
  const animals = wildlifeSimulation(world);
  const crates = placeCargo(world);
  let held: R.RigidBody | null = null,
    acc = 0;
  const eye = V(),
    dir = V();

  function reset() {
    held = null;
    animals.reset();
    motion.reset();
    for (const [body, { start }] of crates) {
      body.setTranslation(start, true);
      body.setRotation(new Quaternion(), true);
      body.setLinvel(V(), true);
      body.setAngvel(V(), true);
    }
  }

  return function tick({
    elapsed = 0,
    keys = [],
    stick,
    yaw = 0,
    pitch = 0,
    zoom,
    chase,
    actions = [],
    load,
    feet = [],
  }: TickInput) {
    const down = (k: string) =>
      Number(!(held && k === "KeyF") && keys.includes(k));
    const pickup = () =>
      motion.climbing
        ? null
        : targetCargo(crates, cast(world, eye, dir, capsule, 4));
    dir.set(0, 0, -1).applyEuler(new Euler(pitch, yaw, 0, "YXZ"));
    if (load !== undefined) {
      acc = 0;
      if (load) held = restoreOuting(load, motion, crates, animals);
      else reset();
    }
    for (const action of actions) {
      if (action === "jump") motion.queueJump();
      else if (action === "pickup") held = held ? null : pickup();
      else if (action === "reset") reset();
      else {
        const [, x, z] = sites[action];
        const landing = action ? z + 4 : z;
        motion.reset();
        held = null;
        player.setTranslation(V(x, elevation(x, landing) + 1.4, landing), true);
      }
    }
    const before = player.translation();
    terrain(before);
    trees(before);
    // Refresh Rapier's query pipeline on arrival, before moving the capsule.
    if (
      load !== undefined ||
      actions.some((a) => a === "reset" || typeof a === "number")
    ) {
      animals.step(dt, before);
      world.step();
    }
    acc += Math.min(elapsed, 0.1);
    while (acc >= dt) {
      motion.advance(down, yaw, zoom, stick);
      if (held && !carry(held, eye, dir, velocity)) held = null;
      animals.step(dt, player.translation());
      world.step();
      acc -= dt;
    }
    const outing = captureOuting(motion, {}, crates, held, animals);
    const { position, crouched } = outing;
    eye.copy(position);
    eye.y += (crouched ? 0.39 : 0.74) + 0.023 * Math.sin(motion.stride);
    const lean =
      (crouched ? 0.34 : 0.17) * MathUtils.smoothstep(-pitch, 0.27, 1.31);
    if (!motion.climbing && lean > 0) {
      const forward = V(-Math.sin(yaw), 0, -Math.cos(yaw));
      const hit = cast(world, eye, forward, capsule, lean + 0.15);
      eye.addScaledVector(
        forward,
        hit ? Math.max(0, hit.timeOfImpact - 0.15) : lean,
      );
    }
    let distance = 0;
    if (chase && !zoom) {
      const behind = V(0, 0.085, 1)
        .applyEuler(new Euler(pitch, yaw, 0, "YXZ"))
        .normalize();
      const hit = cast(world, eye, behind, capsule, 3.8);
      distance = (hit?.timeOfImpact ?? 3.8) - 0.26;
    }
    // Recast the previous pose's ankle offsets at the new player position.
    const contacts = feet.map((offset) => {
      const hit = motion.groundAt(V().copy(position).add(offset));
      return hit && { timeOfImpact: hit.timeOfImpact, normal: hit.normal };
    });
    return {
      outing,
      eye,
      distance,
      contacts,
      sounds: sounds.splice(0),
      poses: animals.poses(),
      carrying: !!held,
      pickup: !held && !!pickup(),
      velocity,
      stride: motion.stride,
      canClimb: motion.canClimb,
      waiting: motion.climb.waiting,
    };
  };
}
