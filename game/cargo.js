import R from "@dimforge/rapier3d-compat";
import { mesh, V, cargo } from "./models.js";
export function placeCargo(world, scene, textures) {
  const rd = R.RigidBodyDesc,
    cd = R.ColliderDesc;
  const crates = new Map();
  for (const [x, z, y, ball] of [
    [-2, -3, 0.5],
    [-3.1, -3, 0.5],
    [-3.1, -3, 1.4],
    [-2, -3, 1.4, true],
    [1.55, -2.8, 0.58, true],
    [-4.2, -14, 5.6],
    [10, -15, 0.6, true],
  ]) {
    const start = V(x, y, z),
      body = world.createRigidBody(
        rd
          .dynamic()
          .setTranslation(...start)
          .setCcdEnabled(true)
          .setAngularDamping(0.55),
      );
    world.createCollider(
      (ball ? cd.ball(0.51) : cd.cuboid(0.52, 0.43, 0.47))
        .setRestitution(ball ? 0.62 : 0.13)
        .setMass(ball ? 3 : 12),
      body,
    );
    const obj = cargoMesh(ball, textures);
    scene.add(obj);
    crates.set(body, { start, obj, ball });
  }
  return crates;
}
export function cast(world, origin, direction, capsule, length, filter) {
  return world.castRayAndGetNormal(
    new R.Ray(origin, direction),
    length,
    true,
    undefined,
    undefined,
    capsule,
    undefined,
    filter,
  );
}
export function targetCargo(crates, hit) {
  const target = hit?.collider.parent();
  return crates.has(target) ? target : null;
}
export function carry(held, eye, direction, velocity) {
  const offset = direction
    .clone()
    .multiplyScalar(2.15)
    .add(eye)
    .sub(held.translation());
  if (offset.length() > 3) return false;
  held.setLinvel(offset.multiplyScalar(13).add(velocity), true);
  return true;
}

export function cargoMesh(ball, textures) {
  const supply = textures.kit?.["sci-fi-supply-crate"];
  return !ball && supply
    ? mesh(supply.geometry, supply.material)
    : mesh(cargo(ball, textures.low), ball ? textures.rubber : textures.crate);
}
