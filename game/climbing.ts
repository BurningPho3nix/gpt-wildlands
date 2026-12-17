import type { Vector3, Vector3Like } from "three";
import R from "@dimforge/rapier3d-compat";
import { V } from "./models.ts";
import { footings, type PlaySound } from "./footsteps.ts";

export interface ClimbState {
  inward: Vector3Like;
  ledge?: Vector3Like | null;
  distance: number;
  reach: number;
  remaining?: number;
}

// Opt in solid rock, terrain and the lookout ladder. A cabin, tree, crate or
// animal can obstruct a climb, but cannot provide a handhold.
const surfaces = new WeakSet<R.Collider>();
export function climbable(collider: R.Collider) {
  surfaces.add(collider);
  return collider;
}

export function climbing(
  world: R.World,
  capsule: R.Collider,
  motor: R.KinematicCharacterController,
  sound: PlaySound,
) {
  const up = V(0, 1, 0),
    down = V(0, -1, 0);
  let reach = 0,
    inward: Vector3 | null,
    ledge: Vector3 | null | undefined,
    available: boolean,
    cooldown: number,
    distance: number,
    remaining: number;
  let waiting: boolean;
  let gripSurface: "rock" | "metal" = "rock";
  function reset() {
    waiting = false;
    gripSurface = "rock";
    inward = ledge = null;
    available = false;
    cooldown = distance = remaining = 0;
    motor.enableAutostep(0.32, 0.23, false);
    motor.enableSnapToGround(0.24);
  }
  reset();
  function cast(from: Vector3, dir: Vector3, range: number) {
    return world.castRayAndGetNormal(
      new R.Ray(from, dir),
      range,
      true,
      undefined,
      undefined,
      capsule,
    );
  }
  function face(pos: Vector3, dir: Vector3) {
    // The lower probe keeps contact while the upper body rises past a lip.
    for (const dy of [-0.49, 0.18]) {
      const hit = cast(pos.clone().addScaledVector(up, dy), dir, 1.04);
      if (
        hit &&
        surfaces.has(hit.collider) &&
        hit.normal.y < 0.8 &&
        hit.normal.y > -0.16 &&
        dir.dot(hit.normal) < -0.49
      )
        return hit;
    }
  }
  function landing(pos: Vector3, hit: R.RayColliderIntersection) {
    const target = pos
      .clone()
      .addScaledVector(inward!, hit.timeOfImpact + 0.49);
    target.y += 0.75;
    const floor = cast(target, down, 1.38);
    if (
      !floor ||
      floor.normal.y < 0.8 ||
      floor.collider.parent()?.isFixed() === false
    )
      return;
    target.y += 0.94 - floor.timeOfImpact;
    if (
      target.y <= pos.y ||
      world.intersectionWithShape(
        target,
        capsule.rotation(),
        capsule.shape,
        undefined,
        undefined,
        capsule,
      )
    )
      return;
    return target;
  }
  function move(pos: Vector3, delta: Vector3) {
    motor.computeColliderMovement(capsule, delta);
    const step = motor.computedMovement();
    const length = Math.hypot(step.x, step.y, step.z);
    const old = distance;
    distance += length;
    if (Math.floor(old / 0.86) !== Math.floor(distance / 0.86))
      sound(gripSurface, "climb", 0.42);
    return pos.add(step);
  }
  function update(
    pos: Vector3,
    yaw: number,
    vertical: number,
    side: number,
    grip: boolean,
    jump: boolean,
    dt: number,
    velocity: Vector3,
  ) {
    // On a restored wall the player has not had a chance to press F yet.
    if (waiting && !grip && !jump) return pos;
    waiting = false;
    cooldown -= dt;
    const direction = inward || V(-Math.sin(yaw), 0, -Math.cos(yaw));
    const hit = face(pos, direction);
    available = !!hit && cooldown <= 0;
    if (inward && jump) {
      velocity.copy(inward).multiplyScalar(-4.2);
      velocity.y = 5.1;
      reset();
      cooldown = 0.4;
      return;
    }
    if (!ledge && (!grip || !available)) {
      if (inward) reset();
      return;
    }
    if (!inward) {
      inward = direction;
      motor.disableSnapToGround();
      motor.disableAutostep();
    }
    velocity.setScalar(0);
    if (!ledge) {
      if (!hit) return;
      gripSurface = footings.get(hit.collider) === "metal" ? "metal" : "rock";
      reach = hit.timeOfImpact;
      const normal = V().copy(hit.normal);
      const horizontal = normal.clone().setY(0).normalize();
      inward.copy(horizontal).negate();
      if (vertical > 0) {
        ledge = landing(pos, hit);
        remaining = 1.35;
      }
      if (!ledge) {
        // Follow the plane of inclined faces, keeping a comfortable arm's
        // length between chest and rock. The motor resolves corners and roofs.
        const tangent = V().crossVectors(up, horizontal);
        const climb = V().crossVectors(normal, tangent);
        const correction = Math.max(
          -2,
          Math.min(2, (hit.timeOfImpact - 0.48) * 11),
        );
        const delta = climb
          .multiplyScalar(vertical * 1.65)
          .addScaledVector(tangent, side * 1.3)
          .addScaledVector(inward, correction);
        return move(pos, delta.multiplyScalar(dt));
      }
    }
    // Clear the rim vertically before moving the capsule over the ledge.
    const delta = ledge.clone().sub(pos);
    if (delta.y > 0.012) delta.set(0, delta.y, 0);
    const next = move(pos, delta.clampLength(0, dt * 2.35));
    remaining -= dt;
    if (next.distanceTo(ledge) < 0.02 || remaining <= 0) reset();
    return next;
  }
  return {
    update,
    reset,
    snapshot() {
      return inward ? { inward, distance, reach, ledge, remaining } : null;
    },
    restore(state: ClimbState) {
      inward = V().copy(state.inward);
      ledge = state.ledge ? V().copy(state.ledge) : null;
      distance = state.distance;
      reach = state.reach;
      remaining = ledge ? (state.remaining ?? 0) : 0;
      waiting = !ledge;
      motor.disableSnapToGround();
      motor.disableAutostep();
    },
    get waiting() {
      return waiting;
    },
    get active() {
      return !!inward;
    },
    get available() {
      return available;
    },
    get mantling() {
      return !!ledge;
    },
    get reach() {
      return reach;
    },
    get distance() {
      return distance;
    },
    get inward() {
      return inward;
    },
  };
}
