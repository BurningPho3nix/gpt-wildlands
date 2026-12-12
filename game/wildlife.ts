import type { XZ } from "./world.ts";
import * as T from "three";
import R from "@dimforge/rapier3d-compat";
import { V } from "./models.ts";
import { elevation, radius } from "./highlands.ts";
import { localPopulation, type LocalResident } from "./habitats.ts";
import { species } from "./species.ts";

interface Active extends LocalResident {
  actor: T.Object3D;
  body: R.RigidBody;
  hare: boolean;
  clearance: R.Ball;
  fresh: boolean;
  speed: number;
  air: number;
  flee: number;
  remaining: number;
  course: number;
  check: number;
  rest: number;
  length: number;
  duration: number;
  away?: boolean;
}

const origin = V(),
  identity = new T.Quaternion(),
  probe = V(),
  direction = V();
const rand = (a: LocalResident) =>
  (a.seed = (a.seed * 16807) % 2147483647) / 2147483647;
const delta = (a: number, b: number) =>
  Math.atan2(Math.sin(a - b), Math.cos(a - b));
const limit = T.MathUtils.clamp;
const distance = (a: XZ, b: XZ) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;

// Test the width of the body along a proposed segment. Match the vertical
// component to the local grade so uphill slopes don't read as solid walls.
function clear(world: R.World, a: Active, yaw: number, length: number) {
  const pos = a.actor.position,
    dx = Math.cos(yaw),
    dz = -Math.sin(yaw);
  const x = pos.x + length * dx,
    z = pos.z + length * dz;
  if (Math.max(Math.abs(x), Math.abs(z)) > radius - 2) return false;
  const h = elevation(pos.x, pos.z),
    next = elevation(x, z);
  if (Math.abs(h - next) > length * 0.92 || (a.hare && next < 146))
    return false;
  probe.set(pos.x, h + 0.58 * a.scale, pos.z);
  direction.set(dx, (next - h) / length, dz);
  return !world.castShape(
    probe,
    identity,
    direction,
    a.clearance,
    0,
    length,
    true,
    undefined,
    undefined,
    undefined,
    a.body,
  );
}
function chooseCourse(a: Active) {
  const pos = a.actor.position;
  // Long independent legs, drifting back towards the home range at its edge.
  const range = a.hare ? 20 : 52;
  const back = distance(pos, a.home) > range ** 2;
  const yaw = back
    ? Math.atan2(pos.z - a.home.z, a.home.x - pos.x)
    : a.actor.rotation.y;
  a.course = yaw + (rand(a) - 0.5) * (back ? 1.1 : 3.7);
  a.remaining = a.hare ? 2 + rand(a) * 4 : 10 + rand(a) * 21;
  a.rest = a.hare ? 1.2 + rand(a) * 3.2 : 0.5 + rand(a) * 4;
  a.check = 0;
}

function advance(
  world: R.World,
  a: Active,
  visitor: T.Vector3Like,
  dt: number,
) {
  const { actor, hare, scale } = a,
    pos = actor.position;
  const d = distance(pos, visitor);
  if (
    d < (hare ? 3.5 : 4.2) ** 2 &&
    Math.abs(visitor.y - pos.y) < 4 &&
    a.flee < 0.75
  ) {
    a.flee = 2.6;
    a.course = Math.atan2(visitor.z - pos.z, pos.x - visitor.x);
    a.rest = a.check = 0;
    a.remaining = 12;
  }
  const away = a.flee > 0;
  a.flee = Math.max(0, a.flee - dt);
  a.rest = Math.max(0, a.rest - dt);
  a.check -= dt;
  if (a.air === 0 && a.remaining <= 0) chooseCourse(a);
  if (!a.rest && !a.air && a.check <= 0) {
    const length = (away ? 1.28 : 0.76) + scale * 0.72;
    const sign = rand(a) < 0.5 ? -1 : 1;
    let found = false;
    for (const offset of [0, 0.62, -0.62, 1.19, -1.19, 1.98, -1.98, Math.PI]) {
      const angle = a.course + sign * offset;
      if (clear(world, a, angle, length)) {
        a.course = angle;
        found = true;
        break;
      }
    }
    if (!found) {
      a.remaining = 0;
      a.rest = 0.45;
    }
    a.check = 0.17;
  }
  let travel = 0,
    lift = 0;
  if (!a.rest && !a.air) {
    const turn = delta(a.course, actor.rotation.y);
    const rate = (hare ? 8 : away ? 6 : 2.1) * dt;
    actor.rotation.y += limit(turn, -rate, rate);
    const aligned = Math.abs(turn) < 0.32;
    if (hare && aligned) {
      a.duration = away ? 0.31 : 0.42;
      a.length = away ? 1.03 : 0.56;
      a.air = a.duration;
    }
  }
  if (hare) {
    if (a.air > 0) {
      const step = Math.min(dt, a.air);
      travel = (a.length * step) / a.duration;
      a.air -= step;
      const t = 1 - a.air / a.duration;
      actor.userData.bound = t;
      lift = 4 * t * (1 - t) * (0.11 + a.length * 0.125);
      if (!a.air) {
        a.rest = away ? 0.065 : 0.22;
        a.check = 0;
      }
    }
  } else {
    const target = a.rest
      ? 0
      : (away ? Math.min(4.4, scale * 4.6) : species[a.name].speed) *
        Math.max(0, Math.cos(delta(a.course, actor.rotation.y))) ** 4;
    a.speed += limit(target - a.speed, -dt * 9, dt * (away ? 14 : 3));
    travel = a.speed * dt;
  }
  const yaw = actor.rotation.y,
    dx = Math.cos(yaw),
    dz = -Math.sin(yaw);
  pos.x += dx * travel;
  pos.z += dz * travel;
  a.remaining -= travel;
  pos.y = elevation(pos.x, pos.z) + lift;
  // Pitch the spine along the slope. The walking rig plants each foot
  // separately so short steps on uneven ground don't stretch the legs.
  const s = 0.45 * scale;
  const slope =
    (elevation(pos.x + dx * s, pos.z + dz * s) -
      elevation(pos.x - dx * s, pos.z - dz * s)) /
    (2 * s);
  actor.rotation.z = Math.atan(slope);
  const cross =
    (elevation(pos.x - dz * s, pos.z + dx * s) -
      elevation(pos.x + dz * s, pos.z - dx * s)) /
    (2 * s);
  actor.rotation.x = -Math.atan(cross);
  return away;
}

export function wildlifeSimulation(world: R.World) {
  const active = new Map<number, Active>();
  let residents: ReturnType<typeof localPopulation>,
    time: number,
    last = V();
  function wake(a: LocalResident) {
    const { name, scale, id } = a;
    const actor = new T.Object3D();

    actor.position.set(a.x, elevation(a.x, a.z), a.z);
    actor.rotation.set(0, a.heading, 0, "YXZ");

    const hare = name === "arctic-hare";
    const body = world.createRigidBody(
      R.RigidBodyDesc.kinematicPositionBased()
        .setTranslation(actor.position.x, actor.position.y, actor.position.z)
        .setRotation(actor.quaternion),
    );
    world.createCollider(
      R.ColliderDesc.cuboid(
        0.55 * scale,
        0.33 * scale,
        0.23 * scale,
      ).setTranslation(0, (hare ? 0.51 : 0.83) * scale, 0),
      body,
    );
    const awake = Object.assign(a, {
      actor,
      length: 0,
      duration: 0,
      body,
      hare,
      clearance: new R.Ball(0.36 * scale),

      fresh: true,
      speed: 0,
      air: 0,
      flee: 0,
      remaining: hare ? 3 : 12 + rand(a) * 16,
      course: a.heading,
      check: 0,
      rest: hare ? 1 + rand(a) * 2 : 0,
    });
    active.set(id, awake);
  }
  function sleep(a: Active) {
    const { actor } = a;
    a.x = actor.position.x;
    a.z = actor.position.z;
    a.heading = actor.rotation.y;

    world.removeRigidBody(a.body);

    active.delete(a.id);
    Object.assign(a, { actor: null, body: null });
  }
  function stream(visitor: T.Vector3Like) {
    last.copy(visitor);
    for (const a of active.values())
      if (distance(a.actor.position, visitor) > 113 ** 2) sleep(a);
    for (const a of residents(visitor)) {
      if (active.has(a.id) || distance(a, visitor) > 98 ** 2) continue;
      wake(a);
    }
  }
  // Outer cell IDs depend on visit order. Home coordinates are stable
  // across sessions, and only the active neighbours need to be saved.
  const homeKey = (a: LocalResident) => a.home.x + "," + a.home.z;
  function snapshot(): Record<string, [number, number, number]> {
    return Object.fromEntries(
      Array.from(active.values(), (a) => [
        homeKey(a),
        [a.actor.position.x, a.actor.position.z, a.actor.rotation.y] as [
          number,
          number,
          number,
        ],
      ]),
    );
  }
  function reset(
    visitor: T.Vector3Like = origin,
    saved?: Record<string, unknown>,
  ) {
    for (const a of [...active.values()].reverse()) sleep(a);
    residents = localPopulation();
    time = 0;

    if (saved) {
      for (const a of residents(visitor)) {
        const pose = saved[homeKey(a)];
        if (
          !Array.isArray(pose) ||
          pose.length !== 3 ||
          !pose.every(Number.isFinite)
        )
          continue;
        const [x, z, heading] = pose;
        if (
          Math.max(Math.abs(x), Math.abs(z)) >= radius ||
          distance(a.home, { x, z }) > 120 ** 2
        )
          continue;
        Object.assign(a, { x, z, heading });
      }
    }
    stream(visitor);
  }
  reset();

  function step(dt: number, visitor: T.Vector3Like = origin) {
    time += dt;
    if (distance(visitor, last) > 7 ** 2) stream(visitor);

    for (const a of active.values()) {
      const { actor, body } = a,
        pos = actor.position;
      if (a.fresh) {
        // The procedural forest can put a trunk on a proposed starting spot.
        // Look for a free patch before the first pose, excluding this animal.
        for (let i = 0; i < 18; i++) {
          probe.copy(pos);
          probe.y += 0.58 * a.scale;
          if (
            !world.intersectionWithShape(
              probe,
              identity,
              a.clearance,
              undefined,
              undefined,
              undefined,
              body,
            )
          )
            break;
          const radius = 1 + i * 0.36;
          pos.x = a.x + Math.cos(i * 2.4) * radius;
          pos.z = a.z + Math.sin(i * 2.4) * radius;
          pos.y = elevation(pos.x, pos.z);
        }
        body.setTranslation(pos, true);
      }
      a.fresh = false;
      a.away = advance(world, a, visitor, dt);
      body.setNextKinematicTranslation(pos);
      body.setNextKinematicRotation(actor.quaternion);
    }
  }

  function poses() {
    return {
      time,
      actors: Array.from(
        active.values(),
        ({ id, name, scale, actor, speed, away }) => {
          const { x, y, z } = actor.rotation;
          return {
            id,
            name,
            scale,
            position: actor.position,
            rotation: [x, y, z] as [number, number, number],
            speed,
            away,
            bound: actor.userData.bound as number | undefined,
          };
        },
      ),
    };
  }
  return { step, reset, snapshot, poses };
}
