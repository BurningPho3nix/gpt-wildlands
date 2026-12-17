import type R from "@dimforge/rapier3d-compat";
import type { Vector3Like } from "three";
import { trail } from "./trail.ts";

export type Surface = "grass" | "gravel" | "rock" | "snow" | "metal";
export type PlaySound = (
  surface: Surface,
  action: "step" | "climb" | "land" | "slide",
  strength: number,
) => void;

export const footings = new WeakMap<R.Collider, Surface>();

// Reuse the controller's contact normal and the terrain's path and elevation
// bands. This runs only on foot contact, independent of the visible mesh LOD.
export function footing(
  pos: Vector3Like,
  motor: R.KinematicCharacterController,
): Surface {
  let slope = 0;
  for (let i = 0; i < motor.numComputedCollisions(); i++) {
    const hit = motor.computedCollision(i);
    if (!hit?.collider || hit.normal1.y < 0.5) continue;
    const material = footings.get(hit.collider);
    if (material) return material;
    slope = 1 - hit.normal1.y;
    break;
  }
  const { x, y, z } = pos;
  const r = Math.max(Math.abs(x), Math.abs(z));
  if (r < 115 && Math.abs(x - trail(z)) < 1.75) return "gravel";
  const outer = Math.max(0, Math.min(1, (r - 1200) / 320));
  if (y > 140 + 18 * outer + slope * 145) return "snow";
  if (y > 82 + 32 * outer - slope * 65) return "rock";
  return "grass";
}
