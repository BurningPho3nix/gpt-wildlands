import type { Species } from "./species.ts";
import type { Model } from "./kit.ts";
import { compactSkin } from "./compact.ts";
import * as T from "three";
import { skin, animateBody } from "./stride.ts";
import { skinHare, animateHare } from "./hare.ts";
import { species } from "./species.ts";

export type AnimalKit = Record<
  Species,
  Pick<Model, "material" | "geometry"> & { distant?: T.BufferGeometry | null }
>;
export interface Animal extends T.Group {
  name: Species;
  children: [T.SkinnedMesh, ...T.Object3D[]];
  userData: {
    pose: (time: number, dt: number, speed: number, flee?: boolean) => void;
    resetPose: () => void;
    bound?: number;
  };
}

export function herdFactory(kit: AnimalKit) {
  for (const name of Object.keys(species) as Species[]) {
    const { geometry, material, distant } = kit[name];
    for (const g of [geometry, distant]) {
      if (!g) continue;
      if (name === "arctic-hare") skinHare(g);
      else skin(g, name);
    }
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
 float edge=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);
 outgoingLight+=edge*mix(vec3(.045,.13,.16),vec3(.39,.24,.1),smoothstep(-.4,.72,normal.y));
 #include <opaque_fragment>`,
      );
    };
  }
  function build(
    scale: number,
    i: number,
    name: Species = i % 2 ? "goat" : "sheep",
  ) {
    const actor = new T.Group() as Animal;
    actor.name = name;
    actor.rotation.order = "YXZ";
    const { geometry, material } = kit[name];
    if (name === "arctic-hare") animateHare(actor, geometry, material, i);
    else animateBody(actor, geometry, material, name, i);
    build.dress(actor);
    actor.scale.setScalar(scale);
    return actor;
  }
  build.dress = (actor: Animal) => {
    const { geometry, material } = kit[actor.name];
    const animal = actor.children[0];
    animal.geometry = geometry;
    animal.material =
      material instanceof T.MeshLambertMaterial
        ? compactSkin(animal, material.map)
        : material;
    // Three.js recomputes this lazily after a geometry swap.
    (animal as { boundingSphere: T.Sphere | null }).boundingSphere = null;
  };
  return build;
}
