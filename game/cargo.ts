import type { Vector3, Vector3Like, Scene, Mesh } from "three";
import type { CargoTextures } from "./cargo-view.ts";
import R from "@dimforge/rapier3d-compat";
import { V } from "./models.ts";
import { cargoSites, cargoMesh } from "./cargo-view.ts";

export type Cargo = Map<
  R.RigidBody,
  { start: Vector3; obj?: Mesh; ball?: boolean }
>;
export function placeCargo(
  world: R.World,
  scene?: Scene,
  textures?: CargoTextures,
) {
  const rd = R.RigidBodyDesc,
    cd = R.ColliderDesc;
  const crates: Cargo = new Map();
  for (const [x, z, y, ball] of cargoSites) {
    const start = V(x, y, z),
      body = world.createRigidBody(
        rd
          .dynamic()
          .setTranslation(start.x, start.y, start.z)
          .setCcdEnabled(true)
          .setAngularDamping(0.55),
      );
    world.createCollider(
      (ball ? cd.ball(0.51) : cd.cuboid(0.52, 0.43, 0.47))
        .setRestitution(ball ? 0.62 : 0.13)
        .setMass(ball ? 3 : 12),
      body,
    );
    const obj = scene && cargoMesh(ball, textures ?? {});
    if (obj) scene?.add(obj);
    crates.set(body, { start, obj, ball });
  }
  return crates;
}
export function cast(
  world: R.World,
  origin: Vector3Like,
  direction: Vector3,
  capsule: R.Collider,
  length: number,
  filter?: (collider: R.Collider) => boolean,
) {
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
export function targetCargo(
  crates: Cargo,
  hit: R.RayColliderIntersection | null,
) {
  const target = hit?.collider.parent();
  return target && crates.has(target) ? target : null;
}
export function carry(
  held: R.RigidBody,
  eye: Vector3Like,
  direction: Vector3,
  velocity: Vector3Like,
) {
  const offset = direction
    .clone()
    .multiplyScalar(2.15)
    .add(eye)
    .sub(held.translation());
  if (offset.length() > 3) return false;
  held.setLinvel(offset.multiplyScalar(13).add(velocity), true);
  return true;
}
