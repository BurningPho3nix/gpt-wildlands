import type { Vector3Like } from "three";
import { footing, type PlaySound } from "./footsteps.ts";
import type { PlayerState } from "./save.ts";
import { climbing } from "./climbing.ts";
import R from "@dimforge/rapier3d-compat";
import { V } from "./models.ts";
import { campSpawn } from "./spawn.ts";

export type Motion = ReturnType<typeof movement>;
export { campSpawn };
export function movement(world: R.World, sound: PlaySound = () => {}) {
  const cd = R.ColliderDesc,
    rd = R.RigidBodyDesc;
  const player = world.createRigidBody(
    rd.kinematicPositionBased().setTranslation(...campSpawn().toArray()),
  );
  const capsule = world.createCollider(cd.capsule(0.58, 0.31), player);
  const motor = world.createCharacterController(0.018);
  const climb = climbing(world, capsule, motor, sound);
  motor.setApplyImpulsesToDynamicBodies(true);
  motor.setCharacterMass(77);
  const velocity = V();
  let crouched = false,
    slide = 0,
    grace = 0,
    jump = 0,
    stride = 0,
    grounded = false;
  function reset() {
    climb.reset();
    velocity.setScalar(0);
    stride = slide = jump = grace = 0;
    crouched = grounded = false;
    capsule.setHalfHeight(0.58);
    player.setTranslation(campSpawn(), true);
  }
  function advance(
    down: (key: string) => number,
    yaw: number,
    zoom?: boolean,
    stick: Vector3Like = V(),
  ) {
    const dt = world.timestep;
    const pos = V().copy(player.translation());
    const input = V(down("KeyD") - down("KeyA"), 0, down("KeyS") - down("KeyW"))
      .add(stick)
      .clampLength(0, 1);
    const wasClimbing = climb.active;
    const next = climb.update(
      pos,
      yaw,
      -input.z,
      input.x,
      !!down("KeyF") && !crouched,
      jump > 0,
      dt,
      velocity,
    );
    if (wasClimbing || next) {
      grounded = false;
      grace = jump = slide = 0;
      if (next) {
        player.setNextKinematicTranslation(next);
        return;
      }
    }
    input.applyAxisAngle(V(0, 1, 0), yaw);
    const crouch = down("KeyC") || down("ControlLeft");
    if (crouch && !crouched) {
      if (grounded && velocity.length() > 5.7) {
        slide = 0.58;
        sound(footing(pos, motor), "slide", 0.52);
      }
      capsule.setHalfHeight(0.26);
      pos.y -= 0.32;
      crouched = true;
      player.setTranslation(pos, true);
    } else if (!crouch && crouched) {
      const high = pos.clone();
      high.y += 0.32;
      if (
        !world.intersectionWithShape(
          // Check only the headroom added when standing up. Contact with
          // the floor beneath the existing capsule must not block standing.
          high.clone().add(V(0, 0.26, 0)),
          player.rotation(),
          new R.Capsule(0.32, 0.31),
          undefined,
          undefined,
          capsule,
        )
      ) {
        capsule.setHalfHeight(0.58);
        pos.copy(high);
        player.setTranslation(pos, true);
        crouched = false;
        slide = 0;
      }
    }
    slide -= dt;
    const speed = crouched
      ? 2
      : zoom
        ? 2.45
        : down("ShiftLeft") || down("ShiftRight")
          ? 7
          : 4.15;
    if (slide > 0) {
      velocity.x *= 0.981;
      velocity.z *= 0.981;
    } else
      for (const a of ["x", "z"] as const)
        velocity[a] +=
          (input[a] * speed - velocity[a]) * (grounded ? 0.19 : 0.049);
    grace = grounded ? 0.1 : grace - dt;
    if (jump > 0 && grace > 0) {
      velocity.y = 6.3;
      grace = jump = 0;
    }
    jump -= dt;
    velocity.y -= dt * (velocity.y > 0 && !down("Space") ? 31 : 17);
    motor.computeColliderMovement(capsule, velocity.clone().multiplyScalar(dt));
    const move = motor.computedMovement();
    player.setNextKinematicTranslation(pos.add(move));
    const wasGrounded = grounded;
    grounded = motor.computedGrounded();
    if (grounded && !wasGrounded && velocity.y < -4.5) {
      sound(footing(pos, motor), "land", Math.min(1, -velocity.y / 8));
    } else if (grounded && slide <= 0) {
      // One full gait cycle is two steps. Lengthen the stride at speed and
      // count actual travel so pushing against a wall doesn't make noise.
      const distance = Math.hypot(move.x, move.z);
      const pace = distance / dt;
      const old = stride;
      stride += (Math.PI * distance) / (0.74 + 0.19 * pace);
      if (Math.round(old / Math.PI) !== Math.round(stride / Math.PI))
        sound(
          footing(pos, motor),
          "step",
          crouched ? 0.22 : Math.min(0.76, 0.23 + pace * 0.075),
        );
    }
    if (grounded && velocity.y < 0) velocity.y = 0;
    if (velocity.y > 0 && move.y <= 0.001) velocity.y = 0;
  }
  return {
    advance,
    reset,
    restore(saved: PlayerState) {
      reset();
      grounded = saved.grounded === true;
      crouched = saved.crouched;
      if (crouched) capsule.setHalfHeight(0.26);
      player.setTranslation(saved.position, true);
      if (saved.climb) climb.restore(saved.climb);
    },
    player,
    capsule,
    velocity,
    queueJump() {
      jump = 0.16;
    },
    groundAt(origin: Vector3Like) {
      return world.castRayAndGetNormal(
        new R.Ray(origin, V(0, -1, 0)),
        1,
        true,
        undefined,
        undefined,
        capsule,
      );
    },
    get grounded() {
      return grounded;
    },
    get climbing() {
      return climb.active;
    },
    get canClimb() {
      return climb.available && !crouched;
    },
    get mantling() {
      return climb.mantling;
    },
    get climb() {
      return climb;
    },
    get crouched() {
      return crouched;
    },
    get stride() {
      return stride;
    },
  };
}
