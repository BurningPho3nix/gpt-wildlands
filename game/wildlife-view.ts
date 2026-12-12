import type { XZ } from "./world.ts";
import type { Frame } from "./simulation.ts";
import * as T from "three";
import { herdFactory, type Animal, type AnimalKit } from "./herd.ts";
import { elevation } from "./highlands.ts";

type Poses = Frame["poses"];

export function wildlifeView(scene: T.Scene, kit: AnimalKit) {
  let makeAnimal = herdFactory(kit);
  const active = new Map<number, { actor: Animal; poseTime: number }>(),
    pool = new Map<string, Animal[]>();
  const shade = new T.InstancedMesh(
    new T.PlaneGeometry(2.12, 1.04).rotateX(-Math.PI / 2),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `varying vec2 v;void main(){v=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 v;void main(){gl_FragColor=vec4(.036,.024,.016,.47*(1.-smoothstep(.0,.24,dot(v,v))));}`,
    }),
    64,
  );
  shade.frustumCulled = false;
  shade.count = 0;
  const shadowPose = new T.Object3D();

  scene.add(shade);
  let previous = -1;
  function paint({ time, actors }: Poses, visitor: XZ, reset = false) {
    if (!reset && time === previous) return;
    const live = new Set(actors.map((a) => a.id));
    const dt = Math.max(0, time - previous);
    previous = time;
    for (const [id, { actor }] of active) {
      if (!reset && live.has(id)) continue;
      scene.remove(actor);
      if (!pool.has(actor.name)) pool.set(actor.name, []);
      pool.get(actor.name)!.unshift(actor);
      active.delete(id);
    }
    let count = 0;
    for (const {
      id,
      name,
      scale,
      position,
      rotation,
      bound,
      speed,
      away,
    } of actors) {
      const fresh = !active.has(id);
      if (fresh) {
        const actor = pool.get(name)?.pop() ?? makeAnimal(scale, id, name);
        actor.scale.setScalar(scale);
        actor.userData.resetPose();
        active.set(id, { actor, poseTime: 0 });
        scene.add(actor);
      }
      const a = active.get(id)!,
        { actor } = a;
      const pos = actor.position.copy(position);
      actor.rotation.set(...rotation, "YXZ");
      actor.userData.bound = bound;
      const far = (pos.x - visitor.x) ** 2 + (pos.z - visitor.z) ** 2 > 32 ** 2;
      const model = actor.children[0],
        source = kit[name];
      model.geometry = far && source.distant ? source.distant : source.geometry;
      model.castShadow = !far;
      a.poseTime += dt;
      if (fresh || !far || a.poseTime >= 1 / 20) {
        actor.userData.pose(time, fresh ? 0 : a.poseTime, speed, away);
        a.poseTime = 0;
      }
      shadowPose.position.set(pos.x, elevation(pos.x, pos.z) + 0.018, pos.z);
      shadowPose.quaternion.copy(actor.quaternion);
      shadowPose.scale.copy(actor.scale);
      shadowPose.updateMatrix();
      if (count < shade.instanceMatrix.count)
        shade.setMatrixAt(count++, shadowPose.matrix);
    }
    shade.count = count;
    shade.instanceMatrix.needsUpdate = true;
  }
  function reskin(nextScene: T.Scene, nextKit: AnimalKit) {
    const factory = herdFactory(nextKit);
    // Keep every live skeleton, including planted feet and mid-flight hares.
    // Inactive models have no simulation state and are cheap to rebuild.
    pool.clear();
    // Detach the old renderer's GPU buffers and disposal listeners before
    // these objects move to the new context. The bones and transforms stay.
    shade.dispose();
    shade.geometry.dispose();
    shade.material.dispose();
    for (const { actor } of active.values()) {
      actor.children[0].skeleton.dispose();
      factory.dress(actor);
      nextScene.add(actor);
    }
    nextScene.add(shade);
    scene = nextScene;
    kit = nextKit;
    makeAnimal = factory;
  }
  return { paint, reskin };
}
