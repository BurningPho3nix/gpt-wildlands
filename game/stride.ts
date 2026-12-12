import type { Animal } from "./herd.ts";
import { species, type Walker } from "./species.ts";
import * as T from "three";
import { V } from "./models.ts";
import { elevation } from "./highlands.ts";

const smooth = T.MathUtils.smoothstep;
// The front and rear leg envelopes differ across species.
export function skin(geometry: T.BufferGeometry, name: Walker) {
  if (geometry.attributes.skinIndex) return;
  const fox = name === "red-fox";
  const split = fox ? 0 : -0.18;
  const p = geometry.attributes.position,
    indices = [],
    weights = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const foot = (x > split ? 2 : 0) + (z > 0 ? 1 : 0);
    // Keep the beard, belly and chest out of the foreleg envelope.
    const beard = smooth(x, fox ? 0.53 : 0.5, fox ? 0.7 : 0.66);
    const tail = fox ? 1 - smooth(x, -0.65, -0.51) : 0;
    const flank =
      smooth(Math.abs(z), 0.016, 0.098) *
      smooth(Math.abs(x - split), 0.07, 0.23);
    const leg =
      (1 - tail) *
      (1 - beard) *
      (1 - smooth(y, 0.32, 0.82)) *
      (1 - smooth(y, 0.31, 0.52) * (1 - flank));
    const hoof = 1 - smooth(y, 0.073, 0.149);
    const lower = 1 - smooth(y, 0.25, 0.375);
    const neck = Math.max(
      beard,
      smooth(x + 0.49 * y, fox ? 0.93 : 0.83, fox ? 1.27 : 1.22) *
        smooth(y, 0.72, 1.08),
    );
    indices.push(
      tail > 0 ? 14 : 0,
      neck > 0 && !hoof ? 1 : 10 + foot,
      2 + foot * 2,
      3 + foot * 2,
    );
    weights.push(
      (1 - leg) * (1 - neck),
      leg * hoof + (1 - leg) * neck,
      leg * (lower - hoof),
      leg * (1 - lower),
    );
  }
  geometry.setAttribute("skinIndex", new T.Uint16BufferAttribute(indices, 4));
  geometry.setAttribute("skinWeight", new T.Float32BufferAttribute(weights, 4));
}

export function animateBody(
  actor: Animal,
  geometry: T.BufferGeometry,
  material: T.Material,
  name: Walker,
  variant: number,
) {
  const animal = new T.SkinnedMesh(geometry, material);
  animal.castShadow = animal.receiveShadow = true;
  actor.add(animal);
  const fox = name === "red-fox";
  const bones = Array.from({ length: fox ? 15 : 14 }, () => new T.Bone());
  for (const bone of bones) animal.add(bone);
  if (fox) bones[14].position.set(-0.54, 0.63, 0);
  bones[1].position.set(fox ? 0.46 : 0.29, 1, 0);
  animal.updateMatrixWorld(true);
  animal.bind(new T.Skeleton(bones));
  const rest = species[name].feet;
  const feet = Array.from({ length: 4 }, (_, i) => ({
    rest: V(rest[i >> 1], 0, (i % 2 ? 1 : -1) * rest[2 + (i >> 1)]),
    plant: V(),
    start: V(),
    end: V(),
    swing: false,
  }));
  const target = V(),
    delta = V(),
    inverse = new T.Matrix4(),
    heading = V(),
    previous = V();
  let phase = 0,
    previousYaw = 0,
    ready = false;
  actor.userData.resetPose = () => {
    ready = false;
    phase = 0;
  };
  actor.userData.pose = (time, dt, speed, flee) => {
    const scale = actor.scale.x;
    const yaw = actor.rotation.y;
    const turn = ready ? yaw - previousYaw : 0;
    const distance = ready ? actor.position.distanceTo(previous) : 0;
    previous.copy(actor.position);
    previousYaw = yaw;
    const running = flee && speed > 2;
    const stride = running ? 1.38 : 0.68;
    const duty = running ? 0.32 : 0.61;
    // Turning in place moves the feet through an arc even when the centre stops.
    const travel = distance / scale + Math.abs(turn) * 0.86;
    phase = (phase + Math.max(travel / stride, dt * 0.63)) % 1;
    const active = travel > 0.0001;
    const nod = Math.sin(phase * 4 * Math.PI);
    const bob = active ? (running ? 0.04 : 0.013) * nod : 0;
    if (fox) {
      bones[14].rotation.y = 0.16 * Math.sin(time * 3 + variant);
      bones[14].rotation.z = -0.06 - 0.08 * Math.sin(phase * Math.PI * 2);
    }
    bones[0].position.y = bob;
    bones[1].position.y = 1 + bob;
    bones[1].rotation.z = flee
      ? 0.1
      : 0.028 * Math.sin(time * 1.83 + variant) -
        0.75 *
          Math.pow(Math.max(0, Math.sin(time * 0.67 + variant)), 4) *
          (1 - Math.min(speed, 1));
    bones[1].rotation.y = 0.105 * Math.sin(time * 0.93 + variant);
    // Foot placement only needs the actor transform. Update the skeleton
    // once, after assigning the new leg rotations below.
    actor.updateWorldMatrix(false, false);
    inverse.copy(actor.matrixWorld).invert();
    heading.set(Math.cos(yaw), 0, -Math.sin(yaw));
    for (let i = 0; i < 4; i++) {
      const foot = feet[i];
      const cycle =
        (phase + (running ? [0, 0.5, 0.5, 0] : [0, 0.5, 0.75, 0.25])[i]) % 1;
      target.copy(foot.rest).applyMatrix4(actor.matrixWorld);
      target.y = elevation(target.x, target.z);
      if (!ready) {
        foot.plant.copy(target);
        foot.swing = false;
      }
      const lifting = cycle >= duty;
      if (!lifting && foot.swing) {
        foot.plant.copy(foot.end);
        foot.swing = false;
      }
      if (lifting && !foot.swing && active) {
        foot.swing = true;
        foot.start.copy(foot.plant);
      }
      if (foot.swing) {
        foot.end
          .copy(target)
          .addScaledVector(
            heading,
            scale * stride * duty * 0.48 * Math.min(1, speed / 0.53),
          );
        foot.end.y = elevation(foot.end.x, foot.end.z);
        const t = Math.max(0, (cycle - duty) / (1 - duty));
        foot.plant.lerpVectors(foot.start, foot.end, t * t * (3 - 2 * t));
        foot.plant.y +=
          scale * (running ? 0.15 : 0.116) * Math.sin(Math.PI * t);
      }

      delta.copy(foot.plant).applyMatrix4(inverse).sub(foot.rest);
      if (flee)
        delta.y +=
          Math.max(
            0,
            actor.position.y - elevation(actor.position.x, actor.position.z),
          ) / scale;
      // Keep the pastern over the planted hoof. Rotate the shin as one
      // rigid segment, then carry its top into the thigh/shoulder.
      const lift = foot.swing
        ? Math.sin((Math.PI * (cycle - duty)) / (1 - duty))
        : 0;
      const flex = (i < 2 ? 0.24 : -0.4) * lift;
      const tilt = Math.atan2(delta.x, 0.64) + flex;
      const ankleX = foot.rest.x + delta.x;
      const ankleY = 0.11 + delta.y;
      const jointX = ankleX - 0.2 * Math.sin(tilt);
      const jointY = ankleY + 0.2 * Math.cos(tilt);
      pivot(
        bones[10 + i],
        foot.rest.x,
        0.11,
        ankleX,
        ankleY,
        delta.z,
        -0.15 * lift,
      );
      pivot(bones[2 + i * 2], foot.rest.x, 0.11, ankleX, ankleY, delta.z, tilt);
      const upper = Math.atan2(
        jointX - foot.rest.x,
        0.42 + bob - jointY + 0.31,
      );
      pivot(
        bones[3 + i * 2],
        foot.rest.x,
        0.31,
        jointX,
        jointY,
        delta.z,
        upper,
      );
    }
    ready = true;
    animal.updateMatrixWorld(true);
  };
}

// The skeleton binds in mesh coordinates. Map a rest pivot to its new
// location while rotating all vertices around that pivot.
export function pivot(
  bone: T.Bone,
  x: number,
  y: number,
  tx: number,
  ty: number,
  z: number,
  angle: number,
) {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  bone.rotation.z = angle;
  bone.position.set(tx - c * x + s * y, ty - s * x - c * y, z);
}
