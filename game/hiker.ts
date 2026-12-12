import type { Quality } from "./quality.ts";
import { compactSkin } from "./compact.ts";
import * as T from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import { V } from "./models.ts";

interface PoseInput {
  player: { translation(): T.Vector3Like };
  velocity: T.Vector3Like;
  stride: number;
  crouched: boolean;
  grounded: boolean;
  climb: {
    active: boolean;
    distance: number;
    inward?: T.Vector3Like | null;
    reach?: number;
  };
  groundAt(
    sample: T.Vector3,
  ): { timeOfImpact: number; normal: T.Vector3Like } | null | undefined;
}

const blend = T.MathUtils.smoothstep;

export async function hiker(
  scene: T.Scene,
  quality: Pick<Quality, "detail" | "low">,
) {
  const models = import.meta.glob<string>("../assets/hiker*.glb", {
    query: "?url",
    import: "default",
    eager: true,
  });
  const gltf = await new GLTFLoader().loadAsync(
    models["../assets/hiker" + quality.detail + ".glb"],
  );
  return rig(scene, gltf, quality);
}

// Solve a two-bone chain in model space. The pole keeps elbows behind the
// wrists and knees in front of the ankles even when a target is out of reach.
function reach(
  upper: T.Bone,
  lower: T.Bone,
  end: T.Bone,
  target: T.Vector3,
  pole: T.Vector3,
) {
  const base = upper.getWorldPosition(V());
  const a = lower.position.length() * 0.01,
    b = end.position.length() * 0.01;
  const axis = target.clone().sub(base);
  const d = T.MathUtils.clamp(
    axis.length(),
    Math.abs(a - b) + 0.002,
    a + b - 0.001,
  );
  axis.normalize();
  const along = (a * a - b * b + d * d) / (2 * d);
  const bend = pole.addScaledVector(axis, -pole.dot(axis)).normalize();
  const joint = base
    .clone()
    .addScaledVector(axis, along)
    .addScaledVector(bend, Math.sqrt(Math.max(0, a * a - along * along)));
  function point(bone: T.Bone, child: T.Bone, goal: T.Vector3) {
    const origin = bone.getWorldPosition(V());
    const from = child.getWorldPosition(V()).sub(origin).normalize();
    const turn = new T.Quaternion().setFromUnitVectors(
      from,
      goal.clone().sub(origin).normalize(),
    );
    const parent = bone.parent!.getWorldQuaternion(new T.Quaternion());
    bone.quaternion
      .premultiply(parent)
      .premultiply(turn)
      .premultiply(parent.invert());
  }
  point(upper, lower, joint);
  point(lower, end, base.addScaledVector(axis, d));
}

export function rig(
  scene: T.Scene,
  { scene: model, animations }: Pick<GLTF, "scene" | "animations">,
  quality: Pick<Quality, "detail" | "low">,
) {
  const root = new T.Group();
  scene.add(root);
  root.add(model);
  const body = model.getObjectByName("char1");
  if (
    !(body instanceof T.SkinnedMesh) ||
    !(body.material instanceof T.MeshStandardMaterial)
  )
    throw Error("Invalid hiker rig");
  const original: T.MeshStandardMaterial = body.material;
  const bone = Object.fromEntries(body.skeleton.bones.map((b) => [b.name, b]));
  const surface = quality.low ? compactSkin(body, original.map) : original;
  if (quality.detail === 1) original.normalMap = null;
  body.material = surface;
  body.material.side = T.DoubleSide;
  body.castShadow = body.receiveShadow = true;
  body.frustumCulled = false;
  // The mirror and chase camera get the complete character. The eye camera
  // shares the same skeleton, omitting only triangles around the head.
  body.layers.set(2);
  const geo: T.BufferGeometry = body.geometry.clone(),
    p = geo.attributes.position;
  const indices: number[] = [];
  if (!geo.index) throw Error("Missing hiker mesh indices");
  for (let i = 0; i < geo.index.count; i += 3) {
    const a = geo.index.getX(i),
      b = geo.index.getX(i + 1),
      c = geo.index.getX(i + 2);
    if (Math.max(p.getY(a), p.getY(b), p.getY(c)) < 1.46) indices.push(a, b, c);
  }
  geo.setIndex(indices);
  // Only the eye view fades. Keep the chase and mirror material opaque,
  // and share the compact rig's live bone buffer rather than cloning it.
  const eyeMaterial = surface.clone();
  if (
    eyeMaterial instanceof T.ShaderMaterial &&
    surface instanceof T.ShaderMaterial
  )
    eyeMaterial.uniforms = {
      ...surface.uniforms,
      opacity: { value: 1 },
    };
  eyeMaterial.transparent = true;
  eyeMaterial.forceSinglePass = true;
  const torso = new T.SkinnedMesh(geo, eyeMaterial);
  torso.bind(body.skeleton, body.bindMatrix);
  torso.layers.set(1);
  torso.frustumCulled = false;
  torso.receiveShadow = true;
  body.parent!.add(torso);
  const contacts = new T.InstancedMesh(
    new T.PlaneGeometry(0.56, 0.75).rotateX(-Math.PI / 2),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `varying vec2 v; void main(){v=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 v; void main(){gl_FragColor=vec4(.025,.013,.01,.64*(1.-smoothstep(.0,.24,dot(v,v))));}`,
    }),
    2,
  );
  contacts.frustumCulled = false;
  contacts.count = 0;
  scene.add(contacts);
  const mark = new T.Object3D(),
    up = V(0, 1, 0);
  const mixer = new T.AnimationMixer(model);
  const walk = mixer
    .clipAction(T.AnimationClip.findByName(animations, "walk")!)
    .play();
  const run = mixer
    .clipAction(T.AnimationClip.findByName(animations, "run")!)
    .play();
  const rest = body.skeleton.bones.map(
    (b) => [b, b.position.clone(), b.quaternion.clone()] as const,
  );
  let phase = 0,
    previous = 0;
  function pose(
    motion: PoseInput,
    yaw: number,
    pitch: number,
    time: number,
    carrying?: boolean,
  ) {
    const { player, crouched, velocity, stride, climb, grounded } = motion;
    const pos = player.translation();
    contacts.count = 0;
    // Swinging sleeves and the crouched chest can cross the near plane.
    // Reveal the body by gaze alone, independent of stride and head bob.
    const reveal = climb.active
      ? 1
      : carrying && !crouched
        ? blend(-pitch, 0.18, 0.45)
        : blend(-pitch, 0.84, 1.05);
    eyeMaterial.opacity = reveal;
    if (eyeMaterial instanceof T.ShaderMaterial)
      eyeMaterial.uniforms.opacity.value = reveal;
    // The sun sees the full character on layer 2, even in first person.
    torso.visible = reveal > 0;
    eyeMaterial.colorWrite = eyeMaterial.depthWrite = reveal > 0;

    root.position.setScalar(0);
    root.rotation.set(0, 0, 0);
    const speed = Math.hypot(velocity.x, velocity.z);
    const sprint = blend(speed, 4.2, 6.8);
    const moving = grounded && !climb.active ? blend(speed, 0.05, 1.3) : 0;
    const step = Math.max(0, (stride - previous) / 3.25);
    previous = stride;
    const reverse = velocity.x * Math.sin(yaw) + velocity.z * Math.cos(yaw) > 0;
    phase = (phase + 1 + (reverse ? -step : step) / (2.04 + sprint * 1.14)) % 1;
    for (const [b, pos, q] of rest) {
      b.position.copy(pos);
      b.quaternion.copy(q);
    }
    walk.time = phase * walk.getClip().duration;
    run.time = phase * run.getClip().duration;
    walk.weight = moving * (1 - sprint);
    run.weight = moving * sprint;
    mixer.update(0);
    for (const [b, pos, q] of rest) {
      pos.copy(b.position);
      q.copy(b.quaternion);
    }
    // Idle breathing and gaze are applied after locomotion.
    bone.Spine01.rotation.x += 0.014 * Math.sin(time * 2.35);
    bone.neck.rotation.x -= pitch * 0.48;
    bone.Head.rotation.x -= pitch * 0.31;
    if (crouched) {
      bone.Hips.position.y -= 34;
      bone.Hips.position.z -= 13;
      bone.Spine02.rotation.x += 0.76;
      bone.neck.rotation.x -= 0.55;
    }
    if (climb.active) {
      bone.Hips.position.z -= 4;
      bone.Spine02.rotation.x += 0.13;
    }
    const heading = climb.active
      ? Math.atan2(climb.inward!.x, climb.inward!.z)
      : yaw + Math.PI;
    const facing = new T.Quaternion().setFromAxisAngle(up, heading);
    const origin = V(0, 0, -0.17).applyQuaternion(facing).add(pos);
    origin.y -= crouched ? 0.6 : 0.91;
    for (const side of [-1, 1]) {
      const prefix = side > 0 ? "Left" : "Right";
      const part = (name: string) => bone[prefix + name];
      const cycle = (climb.distance / 0.86 + (side > 0 ? 0.5 : 0)) % 1;
      const swing = blend(cycle, 0.55, 1);
      const lift = Math.sin(swing * Math.PI);
      const height = (swing - cycle) * 0.77;
      if (climb.active || carrying || moving < 1) {
        const hand = part("Hand");
        const target = climb.active
          ? V(
              0.225 * side,
              1.66 + height,
              Math.min(0.62, climb.reach!) + 0.04 - 0.12 * lift,
            )
          : carrying
            ? V(0.27 * side, 1.22, 0.55)
            : V(
                0.3 * side,
                crouched ? 0.73 : 0.91,
                crouched ? 0.39 : 0.135,
              ).lerp(hand.getWorldPosition(V()), moving);
        reach(
          part("Arm"),
          part("ForeArm"),
          hand,
          target,
          V(side * 0.56, -1, -0.55),
        );
      }
      if (crouched || climb.active || !grounded) {
        const foot = part("Foot"),
          original = foot.getWorldQuaternion(new T.Quaternion());
        const target = climb.active
          ? V(side * 0.165, 0.38 - height, 0.34 - 0.16 * lift)
          : crouched
            ? V(
                side * 0.18,
                0.15 +
                  0.075 *
                    moving *
                    Math.max(0, side * Math.sin(phase * Math.PI * 2)),
                0.09 + side * moving * 0.27 * Math.cos(phase * Math.PI * 2),
              )
            : V(side * 0.16, side > 0 ? 0.39 : 0.22, side > 0 ? 0.32 : -0.11);
        reach(part("UpLeg"), part("Leg"), foot, target, V(0.22 * side, 0, 1));
        foot.quaternion.copy(
          foot
            .parent!.getWorldQuaternion(new T.Quaternion())
            .invert()
            .multiply(original),
        );
      }
      if (grounded && !climb.active) {
        const foot = part("Foot");
        const ankle = foot.getWorldPosition(V());
        const sample = ankle.clone().applyQuaternion(facing).add(origin);
        sample.y = origin.y + 0.49;
        const surface = motion.groundAt(sample);
        if (!surface || surface.normal.y < 0.46) continue;
        const height = 0.49 - surface.timeOfImpact;
        if (Math.abs(height) > 0.012) {
          const rotation = foot.getWorldQuaternion(new T.Quaternion());
          ankle.y += T.MathUtils.clamp(height, -0.19, 0.28);
          reach(part("UpLeg"), part("Leg"), foot, ankle, V(side * 0.24, 0, 1));
          const normal = V()
            .copy(surface.normal)
            .applyQuaternion(facing.clone().invert());
          rotation.premultiply(
            new T.Quaternion().setFromUnitVectors(up, normal),
          );
          foot.quaternion.copy(
            foot
              .parent!.getWorldQuaternion(new T.Quaternion())
              .invert()
              .multiply(rotation),
          );
        }
        mark.position.copy(sample);
        mark.position.y = origin.y + height + 0.016;
        mark.quaternion.setFromUnitVectors(up, V().copy(surface.normal));
        mark.rotateY(heading);
        mark.translateZ(0.045);
        mark.scale.setScalar(
          T.MathUtils.clamp(1.2 - 2 * (ankle.y - height), 0.05, 1),
        );
        mark.updateMatrix();
        contacts.setMatrixAt(contacts.count++, mark.matrix);
      }
    }
    contacts.instanceMatrix.needsUpdate = true;
    root.quaternion.copy(facing);
    root.position.copy(origin);
    root.updateMatrixWorld(true);
  }
  return {
    root,
    pose,
    get gait() {
      return { phase, previous };
    },
    set gait(state) {
      phase = state.phase;
      previous = state.previous;
    },
  };
}
