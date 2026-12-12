import { compactSkin } from "./compact.js";
import * as T from "three";
import { skin, animateBody } from "./stride.js";
import { skinHare, animateHare } from "./hare.js";
import { species } from "./species.js";

export function herdFactory(kit) {
  for (const name of Object.keys(species)) {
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
  function build(scale, i, name = i % 2 ? "goat" : "sheep") {
    const actor = new T.Group();
    actor.name = name;
    actor.rotation.order = "YXZ";
    const { geometry, material } = kit[name];
    if (name === "arctic-hare") animateHare(actor, geometry, material, i);
    else animateBody(actor, geometry, material, name, i);
    build.dress(actor);
    actor.scale.setScalar(scale);
    return actor;
  }
  build.dress = (actor) => {
    const { geometry, material } = kit[actor.name];
    const animal = actor.children[0];
    animal.geometry = geometry;
    animal.material = material.isMeshLambertMaterial
      ? compactSkin(animal, material.map)
      : material;
    animal.boundingSphere = null;
  };
  return build;
}
