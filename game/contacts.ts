import type { CollisionShape, Placement, XZ } from "./world.ts";
import R from "@dimforge/rapier3d-compat";
import { footings } from "./footsteps.ts";
import { climbable } from "./climbing.ts";
import {
  elevation,
  mountainShape,
  tileCentre,
  tileSize,
  radius,
} from "./highlands.ts";
import { streamedCells } from "./spatial.ts";
import { treeCell } from "./habitats.ts";

export function installShapes(world: R.World, shapes: CollisionShape[]) {
  for (const [type, args, position, surface] of shapes) {
    let descriptor;
    if (type === "trimesh") {
      const [vertices, index] = args;
      const indices = index
        ? new Uint32Array(index)
        : Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i);
      if (!(vertices instanceof Float32Array))
        throw Error("Expected float positions for a terrain collider");
      descriptor = R.ColliderDesc.trimesh(vertices, indices);
    } else if (type === "cuboid") descriptor = R.ColliderDesc.cuboid(...args);
    else if (type === "ball") descriptor = R.ColliderDesc.ball(...args);
    else descriptor = R.ColliderDesc.cylinder(...args);
    const collider = world.createCollider(
      descriptor.setTranslation(...position),
    );
    if (surface) climbable(collider);
    if (surface === "metal") footings.set(collider, "metal");
    if (surface === "rock" || type === "ball") footings.set(collider, "rock");
  }
}

// The four nearest tiles stay solid at full resolution, independent of graphics.
export function terrainContacts(
  world: R.World,
  colliders = new Map<string, R.Collider>(),
) {
  let prevX: number | undefined, prevZ: number | undefined;
  return (eye: XZ) => {
    const cx = tileCentre(eye.x, prevX),
      cz = tileCentre(eye.z, prevZ);
    if (cx === prevX && cz === prevZ) return;
    prevX = cx;
    prevZ = cz;
    const live = new Set<string>();
    for (const z of [cz - tileSize, cz])
      for (const x of [cx - tileSize, cx]) {
        if (x < -radius || x >= radius || z < -radius || z >= radius) continue;
        const key = x + "," + z;
        live.add(key);
        if (!colliders.has(key))
          colliders.set(
            key,
            climbable(
              world.createCollider(
                R.ColliderDesc.trimesh(...mountainShape(x, z)),
              ),
            ),
          );
      }
    for (const [key, collider] of colliders) {
      if (live.has(key)) continue;
      world.removeCollider(collider, false);
      colliders.delete(key);
    }
  };
}

export function treeContacts(world: R.World, points: Placement[]) {
  const cd = R.ColliderDesc;
  const outer = streamedCells(points, 100, treeCell);
  const activeTrees = new Map<Placement, R.Collider>();
  let tile = "";
  return function streamTrees(eye: XZ) {
    const key = Math.floor(eye.x / 30) + "," + Math.floor(eye.z / 30);
    if (tile === key) return;
    tile = key;
    const local = new Set(outer.nearby(eye.x, eye.z, 165));
    for (const tree of local) {
      const [x, z, s] = tree;

      if (!activeTrees.has(tree))
        activeTrees.set(
          tree,
          world.createCollider(
            cd
              .cylinder(3 * s, 0.23 * s)
              .setTranslation(x, elevation(x, z) + 3 * s, z),
          ),
        );
    }
    for (const tree of activeTrees.keys()) {
      if (!local.has(tree)) {
        world.removeCollider(activeTrees.get(tree)!, false);
        activeTrees.delete(tree);
      }
    }
  };
}
